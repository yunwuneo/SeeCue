/**
 * Single-transaction atomic append-only merger for external AI memory imports.
 * IMPORTANT: Never call top-level `repositories.ts` helpers inside `db.transaction`;
 * exclusively use `tx.get` / `tx.all` / `tx.run` to avoid FIFO deadlock.
 * Zero `node:*` dependencies.
 */

import type { DbAdapter } from "@/db/adapter";
import { DEFAULT_SELF_PROFILE_SEED } from "@/db/schema-sql";
import { newEntityId } from "@/lib/bytes";
import { normalizeLessonRuleFingerprint } from "@/lib/simulation-utils";
import type { CorePersona, SelfLifeProfile, SurfaceStyle } from "@/types/domain";
import {
  AI_MEMORY_LIMITS,
  AIMemoryImportError,
  normalizeAIMemoryPayload,
  normalizeCompareKey,
  normalizeFactKey,
  type AIMemoryApplyContactSelection,
  type AIMemoryApplyResult,
  type AIMemoryApplySelfSelection,
} from "./schema";

function stringArraysEqual(actual: readonly string[], expected: readonly string[]): boolean {
  if (actual.length !== expected.length) return false;
  return expected.every((item, idx) => actual[idx]?.trim() === item);
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((s) => s.trim());
}

function parseSurfaceStyle(raw: unknown): SurfaceStyle {
  const obj = parseJsonObject(raw);
  return {
    sentenceLength: typeof obj.sentenceLength === "string" ? obj.sentenceLength : "",
    punctuationHabit: typeof obj.punctuationHabit === "string" ? obj.punctuationHabit : "",
    catchphrases: parseStringArray(obj.catchphrases),
    emojiHabit: typeof obj.emojiHabit === "string" ? obj.emojiHabit : "",
    chunkingHabit: typeof obj.chunkingHabit === "string" ? obj.chunkingHabit : "",
  };
}

function parseCorePersona(raw: unknown): CorePersona {
  const obj = parseJsonObject(raw);
  return {
    humorStyle: typeof obj.humorStyle === "string" ? obj.humorStyle : "",
    expressionBoundary: typeof obj.expressionBoundary === "string" ? obj.expressionBoundary : "",
    socialVibe: typeof obj.socialVibe === "string" ? obj.socialVibe : "",
  };
}

function parseAntiPatterns(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    return parseStringArray(JSON.parse(raw));
  } catch {
    return [];
  }
}

function parseLifeProfile(raw: unknown): SelfLifeProfile {
  const obj = parseJsonObject(raw);
  const rawSource =
    obj.sourceSummary && typeof obj.sourceSummary === "object" && !Array.isArray(obj.sourceSummary)
      ? (obj.sourceSummary as SelfLifeProfile["sourceSummary"])
      : undefined;
  return {
    interests: parseStringArray(obj.interests).slice(0, AI_MEMORY_LIMITS.interestsMaxItems),
    lifestyle: typeof obj.lifestyle === "string" ? obj.lifestyle.trim().slice(0, AI_MEMORY_LIMITS.lifestyleMaxLen) : "",
    appearanceAndStyle:
      typeof obj.appearanceAndStyle === "string"
        ? obj.appearanceAndStyle.trim().slice(0, AI_MEMORY_LIMITS.appearanceAndStyleMaxLen)
        : "",
    publicExpressionStyle:
      typeof obj.publicExpressionStyle === "string"
        ? obj.publicExpressionStyle.trim().slice(0, AI_MEMORY_LIMITS.publicExpressionStyleMaxLen)
        : "",
    publicImpression:
      typeof obj.publicImpression === "string"
        ? obj.publicImpression.trim().slice(0, AI_MEMORY_LIMITS.publicImpressionMaxLen)
        : "",
    valueHighlights: parseStringArray(obj.valueHighlights).slice(0, AI_MEMORY_LIMITS.valueHighlightsMaxItems),
    selfBioSummary:
      typeof obj.selfBioSummary === "string"
        ? obj.selfBioSummary.trim().slice(0, AI_MEMORY_LIMITS.selfBioSummaryMaxLen)
        : "",
    ...(rawSource ? { sourceSummary: rawSource } : {}),
  };
}

function checkSelfStyleCustomized(
  surface: SurfaceStyle,
  core: CorePersona,
  antiPatterns: string[],
  samplesCount: number
): boolean {
  if (samplesCount > 0) return true;
  const ds = DEFAULT_SELF_PROFILE_SEED.surfaceStyle;
  if (
    surface.sentenceLength.trim() !== ds.sentenceLength ||
    surface.punctuationHabit.trim() !== ds.punctuationHabit ||
    surface.emojiHabit.trim() !== ds.emojiHabit ||
    surface.chunkingHabit.trim() !== ds.chunkingHabit ||
    !stringArraysEqual(surface.catchphrases, ds.catchphrases)
  ) {
    return true;
  }
  const dc = DEFAULT_SELF_PROFILE_SEED.corePersona;
  if (
    core.humorStyle.trim() !== dc.humorStyle ||
    core.expressionBoundary.trim() !== dc.expressionBoundary ||
    core.socialVibe.trim() !== dc.socialVibe
  ) {
    return true;
  }
  if (!stringArraysEqual(antiPatterns, DEFAULT_SELF_PROFILE_SEED.antiPatterns)) {
    return true;
  }
  return false;
}

function appendUniqueStrings(
  existing: string[],
  incoming: string[],
  maxItems: number,
  maxLen: number
): { next: string[]; added: number; skipped: number } {
  const next = [...existing];
  const seen = new Set(existing.map((s) => normalizeCompareKey(s)));
  let added = 0;
  let skipped = 0;

  for (const item of incoming) {
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = normalizeCompareKey(trimmed);
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    if (next.length >= maxItems) break;
    seen.add(key);
    next.push(trimmed);
    added += 1;
  }

  return { next, added, skipped };
}

function fillScalarIfAllowed(
  current: string,
  incoming: string,
  seedValue: string | null,
  maxLen: number
): { value: string; changed: boolean } {
  const cleanedIncoming = incoming.trim().slice(0, maxLen);
  if (!cleanedIncoming) return { value: current, changed: false };
  const trimmedCurrent = current.trim();
  const canFill = trimmedCurrent === "" || (seedValue !== null && trimmedCurrent === seedValue);
  if (!canFill || cleanedIncoming === trimmedCurrent) {
    return { value: current, changed: false };
  }
  return { value: cleanedIncoming, changed: true };
}

interface LiveContactState {
  id: string;
  currentGoal: string;
  summaryNote: string;
  dirty: boolean;
  traitKeys: Set<string>;
  factKeys: Set<string>;
  lessonKeys: Set<string>;
}

function buildEvidenceSnippet(sourceAi: string | undefined, evidence: string): string {
  const origin = sourceAi?.trim() || "其他 AI";
  const prefix = `来自外部 AI 记忆导入（${origin}）`;
  const trimmedEvidence = evidence.trim();
  const combined = trimmedEvidence ? `${prefix}：${trimmedEvidence}` : prefix;
  return combined.length > AI_MEMORY_LIMITS.traitEvidenceSnippetMaxLen
    ? combined.slice(0, AI_MEMORY_LIMITS.traitEvidenceSnippetMaxLen)
    : combined;
}

export async function applyExternalAIMemory(params: {
  db: DbAdapter;
  rawPayload: unknown;
  selfSelection: AIMemoryApplySelfSelection;
  contactSelections: AIMemoryApplyContactSelection[];
}): Promise<AIMemoryApplyResult> {
  const { payload } = normalizeAIMemoryPayload(params.rawPayload);

  const selectedSelfKeys = Boolean(
    params.selfSelection.surfaceStyle ||
      params.selfSelection.corePersona ||
      params.selfSelection.antiPatterns ||
      params.selfSelection.lifeProfile ||
      params.selfSelection.styleSamples
  );

  // Deduplicate contact selections by index (last wins)
  const selectionByIndex = new Map<number, AIMemoryApplyContactSelection>();
  for (const sel of params.contactSelections) {
    if (sel.index < 0 || sel.index >= payload.contacts.length) continue;
    selectionByIndex.set(sel.index, sel);
  }

  if (!selectedSelfKeys && selectionByIndex.size === 0) {
    throw new AIMemoryImportError(
      400,
      "nothing_selected",
      "请至少选择一项要导入的内容。"
    );
  }

  const now = Date.now();
  let selfUpdated = false;
  let selfFieldsFilled = 0;
  let styleSamplesAdded = 0;
  let contactsCreated = 0;
  let contactsMerged = 0;
  let traitsAdded = 0;
  let factsAdded = 0;
  let lessonsAdded = 0;
  let duplicatesSkipped = 0;
  const affectedContactIds = new Set<string>();

  await params.db.transaction(async (tx) => {
    // ==========================================
    // 1. Self Profile & Style Samples
    // ==========================================
    if (selectedSelfKeys) {
      let profileRow = await tx.get<Record<string, unknown>>(
        "SELECT * FROM self_profiles WHERE id = ?",
        ["default"]
      );
      if (!profileRow) {
        profileRow = await tx.get<Record<string, unknown>>(
          "SELECT * FROM self_profiles LIMIT 1"
        );
      }

      let profileId = profileRow ? String(profileRow.id) : DEFAULT_SELF_PROFILE_SEED.id;
      let profileName = profileRow ? String(profileRow.name) : DEFAULT_SELF_PROFILE_SEED.name;
      let surface = profileRow
        ? parseSurfaceStyle(profileRow.surface_style)
        : {
            ...DEFAULT_SELF_PROFILE_SEED.surfaceStyle,
            catchphrases: [...DEFAULT_SELF_PROFILE_SEED.surfaceStyle.catchphrases],
          };
      let core = profileRow
        ? parseCorePersona(profileRow.core_persona)
        : { ...DEFAULT_SELF_PROFILE_SEED.corePersona };
      let antiPatterns = profileRow
        ? parseAntiPatterns(profileRow.anti_patterns)
        : [...DEFAULT_SELF_PROFILE_SEED.antiPatterns];
      let lifeProfile = profileRow
        ? parseLifeProfile(profileRow.life_profile)
        : parseLifeProfile(null);

      const sampleCountRow = await tx.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM self_style_samples WHERE profile_id = ?",
        [profileId]
      );
      const samplesCount = Number(sampleCountRow?.cnt ?? 0);
      const isCustomized = checkSelfStyleCustomized(surface, core, antiPatterns, samplesCount);

      let profileDirty = !profileRow;
      const incomingSelf = payload.selfProfile;

      if (params.selfSelection.surfaceStyle) {
        const ds = DEFAULT_SELF_PROFILE_SEED.surfaceStyle;
        const rLen = fillScalarIfAllowed(
          surface.sentenceLength,
          incomingSelf.surfaceStyle.sentenceLength,
          isCustomized ? null : ds.sentenceLength,
          AI_MEMORY_LIMITS.scalarMaxLen
        );
        if (rLen.changed) {
          surface.sentenceLength = rLen.value;
          selfFieldsFilled += 1;
          profileDirty = true;
        }

        const rPunc = fillScalarIfAllowed(
          surface.punctuationHabit,
          incomingSelf.surfaceStyle.punctuationHabit,
          isCustomized ? null : ds.punctuationHabit,
          AI_MEMORY_LIMITS.scalarMaxLen
        );
        if (rPunc.changed) {
          surface.punctuationHabit = rPunc.value;
          selfFieldsFilled += 1;
          profileDirty = true;
        }

        const rEmoji = fillScalarIfAllowed(
          surface.emojiHabit,
          incomingSelf.surfaceStyle.emojiHabit,
          isCustomized ? null : ds.emojiHabit,
          AI_MEMORY_LIMITS.scalarMaxLen
        );
        if (rEmoji.changed) {
          surface.emojiHabit = rEmoji.value;
          selfFieldsFilled += 1;
          profileDirty = true;
        }

        const rChunk = fillScalarIfAllowed(
          surface.chunkingHabit,
          incomingSelf.surfaceStyle.chunkingHabit,
          isCustomized ? null : ds.chunkingHabit,
          AI_MEMORY_LIMITS.scalarMaxLen
        );
        if (rChunk.changed) {
          surface.chunkingHabit = rChunk.value;
          selfFieldsFilled += 1;
          profileDirty = true;
        }

        if (incomingSelf.surfaceStyle.catchphrases.length > 0) {
          if (
            !isCustomized &&
            stringArraysEqual(surface.catchphrases, ds.catchphrases)
          ) {
            surface.catchphrases = incomingSelf.surfaceStyle.catchphrases.slice(
              0,
              AI_MEMORY_LIMITS.catchphrasesMaxItems
            );
            selfFieldsFilled += 1;
            profileDirty = true;
          } else {
            const merged = appendUniqueStrings(
              surface.catchphrases,
              incomingSelf.surfaceStyle.catchphrases,
              AI_MEMORY_LIMITS.catchphrasesMaxItems,
              AI_MEMORY_LIMITS.catchphraseMaxLen
            );
            duplicatesSkipped += merged.skipped;
            if (merged.added > 0) {
              surface.catchphrases = merged.next;
              selfFieldsFilled += 1;
              profileDirty = true;
            }
          }
        }
      }

      if (params.selfSelection.corePersona) {
        const dc = DEFAULT_SELF_PROFILE_SEED.corePersona;
        const rHumor = fillScalarIfAllowed(
          core.humorStyle,
          incomingSelf.corePersona.humorStyle,
          isCustomized ? null : dc.humorStyle,
          AI_MEMORY_LIMITS.scalarMaxLen
        );
        if (rHumor.changed) {
          core.humorStyle = rHumor.value;
          selfFieldsFilled += 1;
          profileDirty = true;
        }

        const rBound = fillScalarIfAllowed(
          core.expressionBoundary,
          incomingSelf.corePersona.expressionBoundary,
          isCustomized ? null : dc.expressionBoundary,
          AI_MEMORY_LIMITS.scalarMaxLen
        );
        if (rBound.changed) {
          core.expressionBoundary = rBound.value;
          selfFieldsFilled += 1;
          profileDirty = true;
        }

        const rVibe = fillScalarIfAllowed(
          core.socialVibe,
          incomingSelf.corePersona.socialVibe,
          isCustomized ? null : dc.socialVibe,
          AI_MEMORY_LIMITS.scalarMaxLen
        );
        if (rVibe.changed) {
          core.socialVibe = rVibe.value;
          selfFieldsFilled += 1;
          profileDirty = true;
        }
      }

      if (params.selfSelection.antiPatterns && incomingSelf.antiPatterns.length > 0) {
        const merged = appendUniqueStrings(
          antiPatterns,
          incomingSelf.antiPatterns,
          AI_MEMORY_LIMITS.antiPatternsMaxItems,
          AI_MEMORY_LIMITS.antiPatternMaxLen
        );
        duplicatesSkipped += merged.skipped;
        if (merged.added > 0) {
          antiPatterns = merged.next;
          selfFieldsFilled += 1;
          profileDirty = true;
        }
      }

      if (params.selfSelection.lifeProfile) {
        const lp = incomingSelf.lifeProfile;
        if (lp.interests.length > 0) {
          const merged = appendUniqueStrings(
            lifeProfile.interests,
            lp.interests,
            AI_MEMORY_LIMITS.interestsMaxItems,
            AI_MEMORY_LIMITS.interestMaxLen
          );
          duplicatesSkipped += merged.skipped;
          if (merged.added > 0) {
            lifeProfile.interests = merged.next;
            selfFieldsFilled += 1;
            profileDirty = true;
          }
        }
        if (lp.valueHighlights.length > 0) {
          const merged = appendUniqueStrings(
            lifeProfile.valueHighlights,
            lp.valueHighlights,
            AI_MEMORY_LIMITS.valueHighlightsMaxItems,
            AI_MEMORY_LIMITS.valueHighlightMaxLen
          );
          duplicatesSkipped += merged.skipped;
          if (merged.added > 0) {
            lifeProfile.valueHighlights = merged.next;
            selfFieldsFilled += 1;
            profileDirty = true;
          }
        }

        const scalarFields: Array<
          ["lifestyle" | "appearanceAndStyle" | "publicExpressionStyle" | "publicImpression" | "selfBioSummary", number]
        > = [
          ["lifestyle", AI_MEMORY_LIMITS.lifestyleMaxLen],
          ["appearanceAndStyle", AI_MEMORY_LIMITS.appearanceAndStyleMaxLen],
          ["publicExpressionStyle", AI_MEMORY_LIMITS.publicExpressionStyleMaxLen],
          ["publicImpression", AI_MEMORY_LIMITS.publicImpressionMaxLen],
          ["selfBioSummary", AI_MEMORY_LIMITS.selfBioSummaryMaxLen],
        ];
        for (const [key, maxLen] of scalarFields) {
          const filled = fillScalarIfAllowed(lifeProfile[key], lp[key], null, maxLen);
          if (filled.changed) {
            lifeProfile[key] = filled.value;
            selfFieldsFilled += 1;
            profileDirty = true;
          }
        }
      }

      if (profileDirty) {
        await tx.run(
          `INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, life_profile, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             surface_style = excluded.surface_style,
             core_persona = excluded.core_persona,
             anti_patterns = excluded.anti_patterns,
             life_profile = excluded.life_profile,
             updated_at = excluded.updated_at`,
          [
            profileId,
            profileName,
            JSON.stringify(surface),
            JSON.stringify(core),
            JSON.stringify(antiPatterns),
            JSON.stringify(lifeProfile),
            now,
          ]
        );
        selfUpdated = true;
      }

      if (params.selfSelection.styleSamples && incomingSelf.styleSamples.length > 0) {
        const existingSamples = await tx.all<{
          context_prompt: string;
          my_actual_reply: string;
        }>(
          "SELECT context_prompt, my_actual_reply FROM self_style_samples WHERE profile_id = ?",
          [profileId]
        );
        const sampleKeys = new Set<string>(
          existingSamples.map(
            (r) =>
              `${normalizeCompareKey(String(r.context_prompt))}::${normalizeCompareKey(String(r.my_actual_reply))}`
          )
        );

        for (const s of incomingSelf.styleSamples) {
          const key = `${normalizeCompareKey(s.contextPrompt)}::${normalizeCompareKey(s.myActualReply)}`;
          if (sampleKeys.has(key)) {
            duplicatesSkipped += 1;
            continue;
          }
          sampleKeys.add(key);
          await tx.run(
            `INSERT INTO self_style_samples
             (id, profile_id, scenario_tag, context_prompt, my_actual_reply, why_it_works, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              newEntityId("smp"),
              profileId,
              s.scenarioTag,
              s.contextPrompt,
              s.myActualReply,
              s.whyItWorks || null,
              now,
            ]
          );
          styleSamplesAdded += 1;
          selfUpdated = true;
        }
      }
    }

    // ==========================================
    // 2. Contacts (Create / Merge + Append Children)
    // ==========================================
    const liveContacts = new Map<string, LiveContactState>();
    const mergedTargetIds = new Set<string>();

    const loadTargetContactState = async (targetId: string): Promise<LiveContactState> => {
      const cached = liveContacts.get(targetId);
      if (cached) return cached;

      const row = await tx.get<{
        id: string;
        current_goal: string | null;
        summary_note: string | null;
      }>(
        "SELECT id, current_goal, summary_note FROM contacts WHERE id = ?",
        [targetId]
      );
      if (!row) {
        throw new AIMemoryImportError(
          404,
          "target_contact_not_found",
          "要合并的联系人不存在或已被删除，请重新解析后再试。"
        );
      }

      const traitRows = await tx.all<{
        category: string;
        trait_key: string;
        trait_value: string;
      }>(
        "SELECT category, trait_key, trait_value FROM contact_traits WHERE contact_id = ? AND status != 'archived'",
        [targetId]
      );
      const traitKeys = new Set<string>(
        traitRows.map(
          (r) =>
            `${String(r.category)}::${normalizeCompareKey(String(r.trait_key))}::${normalizeCompareKey(String(r.trait_value))}`
        )
      );

      // Deduplicate against ALL existing facts, including is_active = 0
      const factRows = await tx.all<{ fact_text: string }>(
        "SELECT fact_text FROM memory_facts WHERE contact_id = ?",
        [targetId]
      );
      const factKeys = new Set<string>(
        factRows
          .map((r) => normalizeFactKey(String(r.fact_text)))
          .filter(Boolean)
      );

      const lessonRows = await tx.all<{
        polarity: string;
        actionable_rule: string;
      }>(
        "SELECT polarity, actionable_rule FROM episodic_lessons WHERE contact_id = ?",
        [targetId]
      );
      const lessonKeys = new Set<string>(
        lessonRows.map((r) =>
          normalizeLessonRuleFingerprint(
            r.polarity === "negative" ? "negative" : "positive",
            String(r.actionable_rule)
          )
        )
      );

      const state: LiveContactState = {
        id: targetId,
        currentGoal: row.current_goal ? String(row.current_goal) : "",
        summaryNote: row.summary_note ? String(row.summary_note) : "",
        dirty: false,
        traitKeys,
        factKeys,
        lessonKeys,
      };
      liveContacts.set(targetId, state);
      return state;
    };

    for (const sel of selectionByIndex.values()) {
      const incoming = payload.contacts[sel.index];
      if (!incoming) continue;

      let state: LiveContactState;
      let isNewContact = false;

      if (sel.mode === "merge") {
        if (!sel.targetContactId?.trim()) {
          throw new AIMemoryImportError(
            404,
            "target_contact_not_found",
            "合并目标联系人不存在，请重新选择。"
          );
        }
        state = await loadTargetContactState(sel.targetContactId.trim());
        if (!mergedTargetIds.has(state.id)) {
          mergedTargetIds.add(state.id);
          contactsMerged += 1;
        }
        // Only fill empty fields on merge; never overwrite relationship_stage
        let scalarUpdated = false;
        if (!state.currentGoal.trim() && incoming.currentGoal.trim()) {
          state.currentGoal = incoming.currentGoal.trim();
          scalarUpdated = true;
        }
        if (!state.summaryNote.trim() && incoming.summaryNote.trim()) {
          state.summaryNote = incoming.summaryNote.trim();
          scalarUpdated = true;
        }
        if (scalarUpdated) {
          await tx.run(
            "UPDATE contacts SET current_goal = ?, summary_note = ?, updated_at = ? WHERE id = ?",
            [state.currentGoal || null, state.summaryNote || null, now, state.id]
          );
          state.dirty = false;
        }
      } else {
        const newId = newEntityId("cnt");
        await tx.run(
          `INSERT INTO contacts
           (id, nickname, avatar_asset_id, relationship_stage, current_goal, summary_note, created_at, updated_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`,
          [
            newId,
            incoming.nickname,
            incoming.relationshipStage,
            incoming.currentGoal || null,
            incoming.summaryNote || null,
            now,
            now,
          ]
        );
        isNewContact = true;
        contactsCreated += 1;
        state = {
          id: newId,
          currentGoal: incoming.currentGoal,
          summaryNote: incoming.summaryNote,
          dirty: false,
          traitKeys: new Set(),
          factKeys: new Set(),
          lessonKeys: new Set(),
        };
        liveContacts.set(newId, state);
      }

      affectedContactIds.add(state.id);

      // Traits
      for (const t of incoming.traits) {
        const key = `${t.category}::${normalizeCompareKey(t.traitKey)}::${normalizeCompareKey(t.traitValue)}`;
        if (state.traitKeys.has(key)) {
          duplicatesSkipped += 1;
          continue;
        }
        state.traitKeys.add(key);
        const evidenceRef = JSON.stringify({
          sourceSection: "manual",
          snippet: buildEvidenceSnippet(payload.sourceAi, t.evidence),
        });
        await tx.run(
          `INSERT INTO contact_traits
           (id, contact_id, category, trait_key, trait_value, source_type, confidence, status, evidence_ref, supersedes_trait_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'user_manual', 'medium', 'hypothesis', ?, NULL, ?, ?)`,
          [
            newEntityId("trt"),
            state.id,
            t.category,
            t.traitKey,
            t.traitValue,
            evidenceRef,
            now,
            now,
          ]
        );
        traitsAdded += 1;
        state.dirty = true;
      }

      // Memory Facts
      for (const f of incoming.memoryFacts) {
        const key = normalizeFactKey(f.factText);
        if (!key || state.factKeys.has(key)) {
          duplicatesSkipped += 1;
          continue;
        }
        state.factKeys.add(key);
        await tx.run(
          `INSERT INTO memory_facts
           (id, contact_id, category, fact_text, importance, is_active, source_session_id, created_at)
           VALUES (?, ?, ?, ?, ?, 1, NULL, ?)`,
          [
            newEntityId("fct"),
            state.id,
            f.category,
            f.factText,
            f.importance,
            now,
          ]
        );
        factsAdded += 1;
        state.dirty = true;
      }

      // Episodic Lessons
      for (const l of incoming.episodicLessons) {
        const key = normalizeLessonRuleFingerprint(l.polarity, l.actionableRule);
        if (state.lessonKeys.has(key)) {
          duplicatesSkipped += 1;
          continue;
        }
        state.lessonKeys.add(key);
        await tx.run(
          `INSERT INTO episodic_lessons
           (id, contact_id, polarity, scenario_tag, trigger_action, target_reaction, actionable_rule, evidence_count, source_session_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
          [
            newEntityId("lsn"),
            state.id,
            l.polarity,
            l.scenarioTag,
            l.triggerAction,
            l.targetReaction,
            l.actionableRule,
            now,
          ]
        );
        lessonsAdded += 1;
        state.dirty = true;
      }

      if (!isNewContact && state.dirty) {
        await tx.run("UPDATE contacts SET updated_at = ? WHERE id = ?", [
          now,
          state.id,
        ]);
        state.dirty = false;
      }
    }
  });

  return {
    selfUpdated,
    selfFieldsFilled,
    styleSamplesAdded,
    contactsCreated,
    contactsMerged,
    traitsAdded,
    factsAdded,
    lessonsAdded,
    duplicatesSkipped,
    affectedContactIds: Array.from(affectedContactIds),
  };
}
