import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getDb, getUploadDir } from "./index";
import { DEFAULT_SELF_PROFILE_SEED } from "./schema";
import { getAiStatus } from "@/lib/ai/client";
import { isAllowedPlatformUrl } from "@/lib/social/url-client";
import {
  normalizeLessonRuleFingerprint,
  parseSandboxInputContext,
} from "@/lib/simulation-utils";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  AiRuntimeStatus,
  CachedSocialItemVisualInsight,
  ChatMessageRecord,
  ChatSessionRecord,
  ConfidenceLevel,
  ContactRecord,
  ContactTraitRecord,
  CorePersona,
  EpisodicLessonRecord,
  MediaAssetRecord,
  MemoryFactRecord,
  OverviewActivityItem,
  OverviewActivityKind,
  OverviewContactSummary,
  OverviewPendingProposal,
  ProfileChangeProposalRecord,
  ProposalAction,
  ProposalPayload,
  RelationshipStage,
  SelfLifeProfile,
  SelfProfileRecord,
  SimulationFeedback,
  SimulationMode,
  SimulationOutput,
  SimulationRecord,
  SocialCapturedMediaRef,
  SocialCollectOwnerType,
  SocialItemMediaMeta,
  SocialItemMediaType,
  SocialMediaCaptureStatus,
  SocialMediaAnalysisSettings,
  SocialMediaSelectionReason,
  SocialPlatform,
  SocialProfileInfo,
  SocialSectionItem,
  SocialSectionKey,
  SocialSectionResult,
  SocialSnapshotRecord,
  SocialSnapshotSummary,
  SocialSourceSection,
  StyleSampleRecord,
  SurfaceStyle,
  TraitCategory,
  TraitEvidenceRef,
  TraitSourceType,
  TraitStatus,
  VisualAnalysisStats,
  WorkspaceOverview,
} from "@/types/domain";

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

// ==========================================
// 1. Self Profile & Few-Shot Style Samples
// ==========================================

export const EMPTY_SELF_LIFE_PROFILE: SelfLifeProfile = {
  interests: [],
  lifestyle: "",
  appearanceAndStyle: "",
  publicExpressionStyle: "",
  publicImpression: "",
  valueHighlights: [],
  selfBioSummary: "",
};

function normalizeStringList(raw: unknown, maxItems: number, maxLen = 60): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const clipped = trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
    const key = clipped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clipped);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeClippedString(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export function normalizeSelfLifeProfile(raw: unknown): SelfLifeProfile {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const rawSource =
    obj.sourceSummary &&
    typeof obj.sourceSummary === "object" &&
    !Array.isArray(obj.sourceSummary)
      ? (obj.sourceSummary as Record<string, unknown>)
      : null;

  const lastMergedAt =
    rawSource && typeof rawSource.lastMergedAt === "number" && Number.isFinite(rawSource.lastMergedAt)
      ? rawSource.lastMergedAt
      : undefined;
  const mergedSnapshotIds = rawSource
    ? normalizeStringList(rawSource.mergedSnapshotIds, 50, 80)
    : [];

  const sourceSummary =
    lastMergedAt !== undefined || mergedSnapshotIds.length > 0
      ? {
          ...(lastMergedAt !== undefined ? { lastMergedAt } : {}),
          ...(mergedSnapshotIds.length > 0 ? { mergedSnapshotIds } : {}),
        }
      : undefined;

  return {
    interests: normalizeStringList(obj.interests, 12, 60),
    lifestyle: normalizeClippedString(obj.lifestyle, 200),
    appearanceAndStyle: normalizeClippedString(obj.appearanceAndStyle, 200),
    publicExpressionStyle: normalizeClippedString(obj.publicExpressionStyle, 160),
    publicImpression: normalizeClippedString(obj.publicImpression, 200),
    valueHighlights: normalizeStringList(obj.valueHighlights, 8, 80),
    selfBioSummary: normalizeClippedString(obj.selfBioSummary, 120),
    ...(sourceSummary ? { sourceSummary } : {}),
  };
}

function parseSelfLifeProfileColumn(raw: unknown): SelfLifeProfile {
  if (typeof raw !== "string" || !raw.trim()) {
    return normalizeSelfLifeProfile(null);
  }
  try {
    return normalizeSelfLifeProfile(JSON.parse(raw));
  } catch {
    return normalizeSelfLifeProfile(null);
  }
}

export function getSelfProfile(profileId = "default"): SelfProfileRecord {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM self_profiles WHERE id = ?")
    .get(profileId) as Record<string, unknown> | undefined;

  if (!row) {
    const fallback = db
      .prepare("SELECT * FROM self_profiles LIMIT 1")
      .get() as Record<string, unknown>;
    return mapSelfProfile(fallback);
  }
  return mapSelfProfile(row);
}

function mapSelfProfile(row: Record<string, unknown>): SelfProfileRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    surfaceStyle: JSON.parse(String(row.surface_style)) as SurfaceStyle,
    corePersona: JSON.parse(String(row.core_persona)) as CorePersona,
    antiPatterns: JSON.parse(String(row.anti_patterns)) as string[],
    lifeProfile: parseSelfLifeProfileColumn(row.life_profile),
    updatedAt: Number(row.updated_at),
  };
}

export function upsertSelfProfile(input: {
  id?: string;
  name: string;
  surfaceStyle: SurfaceStyle;
  corePersona: CorePersona;
  antiPatterns: string[];
  lifeProfile?: SelfLifeProfile;
}): SelfProfileRecord {
  const db = getDb();
  const id = input.id || "default";
  const now = Date.now();
  let resolvedLifeProfile: SelfLifeProfile;
  if (input.lifeProfile !== undefined) {
    resolvedLifeProfile = normalizeSelfLifeProfile(input.lifeProfile);
  } else {
    const existingRow = db
      .prepare("SELECT life_profile FROM self_profiles WHERE id = ?")
      .get(id) as { life_profile?: string | null } | undefined;
    resolvedLifeProfile = parseSelfLifeProfileColumn(existingRow?.life_profile);
  }

  db.prepare(
    `INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, life_profile, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       surface_style = excluded.surface_style,
       core_persona = excluded.core_persona,
       anti_patterns = excluded.anti_patterns,
       life_profile = excluded.life_profile,
       updated_at = excluded.updated_at`
  ).run(
    id,
    input.name,
    JSON.stringify(input.surfaceStyle),
    JSON.stringify(input.corePersona),
    JSON.stringify(input.antiPatterns),
    JSON.stringify(resolvedLifeProfile),
    now
  );
  return getSelfProfile(id);
}

// ==========================================
// 1b. App Settings (SQLite-backed)
// ==========================================

const SOCIAL_MEDIA_ANALYSIS_SETTINGS_KEY = "social_media_analysis";

export const DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS: SocialMediaAnalysisSettings = {
  enabled: true,
  maxItemsPerSnapshot: 4,
  maxImagesPerItem: 2,
  enableVideoFrameCapture: true,
  maxFramesPerVideo: 3,
  useAiSelection: true,
};

export const MAX_TOTAL_ASSETS_PER_SNAPSHOT = 24;

export const SocialMediaAnalysisSettingsSchema = z.object({
  enabled: z.boolean(),
  maxItemsPerSnapshot: z.number().int().min(0).max(10),
  maxImagesPerItem: z.number().int().min(1).max(4),
  enableVideoFrameCapture: z.boolean(),
  maxFramesPerVideo: z.number().int().min(1).max(4),
  useAiSelection: z.boolean(),
});

export const AppSettingsUpdateSchema = z
  .object({
    socialMediaAnalysis: SocialMediaAnalysisSettingsSchema.partial().strict(),
  })
  .strict();

function normalizeSocialMediaAnalysisSettings(
  raw: unknown
): SocialMediaAnalysisSettings {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const clampInt = (val: unknown, fallback: number, min: number, max: number): number => {
    if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(val)));
  };
  return {
    enabled:
      typeof obj.enabled === "boolean"
        ? obj.enabled
        : DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS.enabled,
    maxItemsPerSnapshot: clampInt(
      obj.maxItemsPerSnapshot,
      DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS.maxItemsPerSnapshot,
      0,
      10
    ),
    maxImagesPerItem: clampInt(
      obj.maxImagesPerItem,
      DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS.maxImagesPerItem,
      1,
      4
    ),
    enableVideoFrameCapture:
      typeof obj.enableVideoFrameCapture === "boolean"
        ? obj.enableVideoFrameCapture
        : DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS.enableVideoFrameCapture,
    maxFramesPerVideo: clampInt(
      obj.maxFramesPerVideo,
      DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS.maxFramesPerVideo,
      1,
      4
    ),
    useAiSelection:
      typeof obj.useAiSelection === "boolean"
        ? obj.useAiSelection
        : DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS.useAiSelection,
  };
}

export function getSocialMediaAnalysisSettings(): {
  settings: SocialMediaAnalysisSettings;
  updatedAt: number | null;
} {
  const db = getDb();
  const row = db
    .prepare("SELECT value_json, updated_at FROM app_settings WHERE key = ?")
    .get(SOCIAL_MEDIA_ANALYSIS_SETTINGS_KEY) as
    | { value_json: string; updated_at: number }
    | undefined;

  if (!row) {
    return {
      settings: { ...DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS },
      updatedAt: null,
    };
  }

  try {
    const parsed = JSON.parse(String(row.value_json));
    return {
      settings: normalizeSocialMediaAnalysisSettings(parsed),
      updatedAt: Number(row.updated_at),
    };
  } catch {
    return {
      settings: { ...DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS },
      updatedAt: Number(row.updated_at),
    };
  }
}

export function updateSocialMediaAnalysisSettings(
  patch: Partial<SocialMediaAnalysisSettings>
): { settings: SocialMediaAnalysisSettings; updatedAt: number } {
  const db = getDb();
  const current = getSocialMediaAnalysisSettings().settings;
  const validatedPatch = SocialMediaAnalysisSettingsSchema.partial().strict().parse(patch);
  const next = SocialMediaAnalysisSettingsSchema.parse({
    ...current,
    ...validatedPatch,
  });
  const now = Date.now();
  db.prepare(
    `INSERT INTO app_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`
  ).run(SOCIAL_MEDIA_ANALYSIS_SETTINGS_KEY, JSON.stringify(next), now);
  return { settings: next, updatedAt: now };
}

export function listStyleSamples(profileId = "default"): StyleSampleRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM self_style_samples WHERE profile_id = ? ORDER BY created_at DESC"
    )
    .all(profileId) as Record<string, unknown>[];

  return rows.map((row) => ({
    id: String(row.id),
    profileId: String(row.profile_id),
    scenarioTag: String(row.scenario_tag),
    contextPrompt: String(row.context_prompt),
    myActualReply: String(row.my_actual_reply),
    whyItWorks: row.why_it_works ? String(row.why_it_works) : null,
    createdAt: Number(row.created_at),
  }));
}

export function createStyleSample(input: {
  profileId?: string;
  scenarioTag: string;
  contextPrompt: string;
  myActualReply: string;
  whyItWorks?: string;
}): StyleSampleRecord {
  const db = getDb();
  const id = newId("smp");
  const now = Date.now();
  const profileId = input.profileId || "default";
  db.prepare(
    `INSERT INTO self_style_samples (id, profile_id, scenario_tag, context_prompt, my_actual_reply, why_it_works, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    profileId,
    input.scenarioTag,
    input.contextPrompt,
    input.myActualReply,
    input.whyItWorks || null,
    now
  );
  return {
    id,
    profileId,
    scenarioTag: input.scenarioTag,
    contextPrompt: input.contextPrompt,
    myActualReply: input.myActualReply,
    whyItWorks: input.whyItWorks || null,
    createdAt: now,
  };
}

export function deleteStyleSample(id: string): void {
  const db = getDb();
  db.prepare("DELETE FROM self_style_samples WHERE id = ?").run(id);
}

// ==========================================
// 2. Contacts & Atomic Traits
// ==========================================

export function listContacts(): ContactRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*,
         (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
         (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
         (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status IN ('hypothesis', 'verified')) AS traits_count
       FROM contacts c
       ORDER BY c.updated_at DESC`
    )
    .all() as Record<string, unknown>[];

  return rows.map(mapContact);
}

export function getContactById(id: string): ContactRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT c.*,
         (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
         (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
         (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status IN ('hypothesis', 'verified')) AS traits_count
       FROM contacts c
       WHERE c.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  return row ? mapContact(row) : null;
}

function mapContact(row: Record<string, unknown>): ContactRecord {
  return {
    id: String(row.id),
    nickname: String(row.nickname),
    avatarAssetId: row.avatar_asset_id ? String(row.avatar_asset_id) : null,
    relationshipStage: String(row.relationship_stage) as RelationshipStage,
    currentGoal: row.current_goal ? String(row.current_goal) : null,
    summaryNote: row.summary_note ? String(row.summary_note) : null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    pendingProposalsCount: Number(row.pending_proposals_count ?? 0),
    sessionsCount: Number(row.sessions_count ?? 0),
    traitsCount: Number(row.traits_count ?? 0),
  };
}

export function createContact(input: {
  nickname: string;
  relationshipStage?: RelationshipStage;
  currentGoal?: string;
  summaryNote?: string;
}): ContactRecord {
  const db = getDb();
  const id = newId("cnt");
  const now = Date.now();
  db.prepare(
    `INSERT INTO contacts (id, nickname, relationship_stage, current_goal, summary_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.nickname.trim(),
    input.relationshipStage || "initial",
    input.currentGoal?.trim() || null,
    input.summaryNote?.trim() || null,
    now,
    now
  );
  return getContactById(id)!;
}

export function updateContact(
  id: string,
  patch: Partial<{
    nickname: string;
    relationshipStage: RelationshipStage;
    currentGoal: string | null;
    summaryNote: string | null;
  }>
): ContactRecord | null {
  const existing = getContactById(id);
  if (!existing) return null;
  const db = getDb();
  const now = Date.now();
  db.prepare(
    `UPDATE contacts
     SET nickname = ?, relationship_stage = ?, current_goal = ?, summary_note = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    patch.nickname !== undefined ? patch.nickname.trim() : existing.nickname,
    patch.relationshipStage ?? existing.relationshipStage,
    patch.currentGoal !== undefined ? patch.currentGoal : existing.currentGoal,
    patch.summaryNote !== undefined ? patch.summaryNote : existing.summaryNote,
    now,
    id
  );
  return getContactById(id);
}

export function deleteContact(id: string): void {
  const db = getDb();
  db.prepare("DELETE FROM contacts WHERE id = ?").run(id);
}

export function listContactTraits(contactId: string): ContactTraitRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM contact_traits
       WHERE contact_id = ?
       ORDER BY
         CASE status WHEN 'verified' THEN 1 WHEN 'hypothesis' THEN 2 WHEN 'contradicted' THEN 3 ELSE 4 END,
         CASE confidence WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
         updated_at DESC`
    )
    .all(contactId) as Record<string, unknown>[];

  return rows.map(mapTrait);
}

function mapTrait(row: Record<string, unknown>): ContactTraitRecord {
  return {
    id: String(row.id),
    contactId: String(row.contact_id),
    category: String(row.category) as TraitCategory,
    traitKey: String(row.trait_key),
    traitValue: String(row.trait_value),
    sourceType: String(row.source_type) as TraitSourceType,
    confidence: String(row.confidence) as ConfidenceLevel,
    status: String(row.status) as TraitStatus,
    evidenceRef: row.evidence_ref ? String(row.evidence_ref) : null,
    supersedesTraitId: row.supersedes_trait_id ? String(row.supersedes_trait_id) : null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export function createContactTrait(input: {
  contactId: string;
  category: TraitCategory;
  traitKey: string;
  traitValue: string;
  sourceType: TraitSourceType;
  confidence: ConfidenceLevel;
  status: TraitStatus;
  evidenceRef?: string | null;
  supersedesTraitId?: string | null;
}): ContactTraitRecord {
  const db = getDb();
  const id = newId("trt");
  const now = Date.now();
  db.prepare(
    `INSERT INTO contact_traits
     (id, contact_id, category, trait_key, trait_value, source_type, confidence, status, evidence_ref, supersedes_trait_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.contactId,
    input.category,
    input.traitKey,
    input.traitValue,
    input.sourceType,
    input.confidence,
    input.status,
    input.evidenceRef || null,
    input.supersedesTraitId || null,
    now,
    now
  );
  db.prepare("UPDATE contacts SET updated_at = ? WHERE id = ?").run(now, input.contactId);
  const row = db.prepare("SELECT * FROM contact_traits WHERE id = ?").get(id) as Record<string, unknown>;
  return mapTrait(row);
}

export function updateContactTrait(
  id: string,
  patch: Partial<{
    category: TraitCategory;
    traitKey: string;
    traitValue: string;
    confidence: ConfidenceLevel;
    status: TraitStatus;
    sourceType: TraitSourceType;
    evidenceRef: string | null;
  }>
): ContactTraitRecord | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM contact_traits WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  const existing = mapTrait(row);
  const now = Date.now();
  db.prepare(
    `UPDATE contact_traits
     SET category = ?, trait_key = ?, trait_value = ?, confidence = ?, status = ?, source_type = ?, evidence_ref = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    patch.category ?? existing.category,
    patch.traitKey ?? existing.traitKey,
    patch.traitValue ?? existing.traitValue,
    patch.confidence ?? existing.confidence,
    patch.status ?? existing.status,
    patch.sourceType ?? existing.sourceType,
    patch.evidenceRef !== undefined ? patch.evidenceRef : existing.evidenceRef,
    now,
    id
  );
  const updated = db.prepare("SELECT * FROM contact_traits WHERE id = ?").get(id) as Record<string, unknown>;
  return mapTrait(updated);
}

export function deleteContactTrait(id: string): void {
  const db = getDb();
  db.prepare("DELETE FROM contact_traits WHERE id = ?").run(id);
}

// ==========================================
// 3. Profile Change Proposals (Human-in-the-loop Diff)
// ==========================================

export function listProposals(
  contactId: string,
  status: "pending" | "all" = "pending"
): ProfileChangeProposalRecord[] {
  const db = getDb();
  const sql =
    status === "pending"
      ? "SELECT * FROM profile_change_proposals WHERE contact_id = ? AND status = 'pending' ORDER BY created_at DESC"
      : "SELECT * FROM profile_change_proposals WHERE contact_id = ? ORDER BY created_at DESC";
  const rows = db.prepare(sql).all(contactId) as Record<string, unknown>[];
  return rows.map(mapProposal);
}

function mapProposal(row: Record<string, unknown>): ProfileChangeProposalRecord {
  return {
    id: String(row.id),
    contactId: String(row.contact_id),
    sourceSessionId: row.source_session_id ? String(row.source_session_id) : null,
    action: String(row.action) as ProfileChangeProposalRecord["action"],
    targetTraitId: row.target_trait_id ? String(row.target_trait_id) : null,
    proposedPayload: JSON.parse(String(row.proposed_payload)) as ProposalPayload,
    reasoning: String(row.reasoning),
    status: String(row.status) as ProfileChangeProposalRecord["status"],
    createdAt: Number(row.created_at),
  };
}

export function createProposal(input: {
  contactId: string;
  sourceSessionId?: string | null;
  action: "add" | "verify" | "override" | "contradict";
  targetTraitId?: string | null;
  proposedPayload: ProposalPayload;
  reasoning: string;
}): ProfileChangeProposalRecord {
  const db = getDb();
  const id = newId("prp");
  const now = Date.now();
  db.prepare(
    `INSERT INTO profile_change_proposals
     (id, contact_id, source_session_id, action, target_trait_id, proposed_payload, reasoning, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(
    id,
    input.contactId,
    input.sourceSessionId || null,
    input.action,
    input.targetTraitId || null,
    JSON.stringify(input.proposedPayload),
    input.reasoning,
    now
  );
  const row = db
    .prepare("SELECT * FROM profile_change_proposals WHERE id = ?")
    .get(id) as Record<string, unknown>;
  return mapProposal(row);
}

export function resolveProposal(
  proposalId: string,
  decision: "accepted" | "rejected"
): ProfileChangeProposalRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM profile_change_proposals WHERE id = ?")
    .get(proposalId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const proposal = mapProposal(row);
  if (proposal.status !== "pending") return proposal;

  db.exec("BEGIN");
  try {
    if (decision === "accepted") {
      const payload = proposal.proposedPayload;
      const evidenceRef = JSON.stringify({
        sessionId: proposal.sourceSessionId,
        snippet: payload.evidenceSnippet || proposal.reasoning,
      });

      if (proposal.action === "add") {
        createContactTrait({
          contactId: proposal.contactId,
          category: payload.category,
          traitKey: payload.traitKey,
          traitValue: payload.traitValue,
          sourceType: "real_chat",
          confidence: payload.confidence,
          status: payload.status || "verified",
          evidenceRef,
        });
      } else if (proposal.action === "verify" && proposal.targetTraitId) {
        updateContactTrait(proposal.targetTraitId, {
          traitValue: payload.traitValue,
          confidence: payload.confidence === "low" ? "medium" : payload.confidence,
          status: "verified",
          sourceType: "real_chat",
          evidenceRef,
        });
      } else if (
        (proposal.action === "override" || proposal.action === "contradict") &&
        proposal.targetTraitId
      ) {
        // Mark old hypothesis as contradicted and create a new verified trait pointing to it
        updateContactTrait(proposal.targetTraitId, {
          status: "contradicted",
        });
        if (proposal.action === "override") {
          createContactTrait({
            contactId: proposal.contactId,
            category: payload.category,
            traitKey: payload.traitKey,
            traitValue: payload.traitValue,
            sourceType: "real_chat",
            confidence: payload.confidence,
            status: "verified",
            evidenceRef,
            supersedesTraitId: proposal.targetTraitId,
          });
        }
      }
    }

    db.prepare(
      "UPDATE profile_change_proposals SET status = ? WHERE id = ?"
    ).run(decision, proposalId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const updated = db
    .prepare("SELECT * FROM profile_change_proposals WHERE id = ?")
    .get(proposalId) as Record<string, unknown>;
  return mapProposal(updated);
}

// ==========================================
// 4. Media Assets (Local Disk + SQLite Index)
// ==========================================

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const EXT_TO_IMAGE_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function toStoredMediaPath(fullPath: string): string {
  const cwd = path.resolve(process.cwd());
  const rel = path.relative(cwd, path.resolve(fullPath));
  const isInsideCwd =
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel);
  return isInsideCwd ? rel : fullPath;
}

function mapMediaAsset(row: Record<string, unknown>): MediaAssetRecord {
  return {
    id: String(row.id),
    contactId: row.contact_id ? String(row.contact_id) : null,
    assetType: String(row.asset_type) as MediaAssetRecord["assetType"],
    filePath: String(row.file_path),
    sha256: String(row.sha256),
    vlmRawJson: row.vlm_raw_json ? String(row.vlm_raw_json) : null,
    createdAt: Number(row.created_at),
  };
}

export function saveMediaAssetBuffer(input: {
  contactId?: string | null;
  assetType: MediaAssetRecord["assetType"];
  buffer: Buffer;
  mimeType: string;
  extractedSummary?: string;
}): MediaAssetRecord {
  const db = getDb();
  const normalizedMime = input.mimeType.split(";")[0]?.trim().toLowerCase() || "";
  const ext = ALLOWED_IMAGE_MIME_TO_EXT[normalizedMime];
  if (!ext) {
    throw new Error(`Unsupported media asset mimeType: ${input.mimeType}`);
  }
  const sha256 = crypto.createHash("sha256").update(input.buffer).digest("hex");
  const uploadDir = getUploadDir();
  const fileName = `${sha256.slice(0, 16)}.${ext}`;
  const fullPath = path.join(uploadDir, fileName);
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, input.buffer);
  }

  const id = newId("img");
  const now = Date.now();
  const storedPath = toStoredMediaPath(fullPath);
  const vlmRawJson = input.extractedSummary ?? null;
  db.prepare(
    `INSERT INTO media_assets (id, contact_id, asset_type, file_path, sha256, vlm_raw_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.contactId || null,
    input.assetType,
    storedPath,
    sha256,
    vlmRawJson,
    now
  );

  return {
    id,
    contactId: input.contactId || null,
    assetType: input.assetType,
    filePath: storedPath,
    sha256,
    vlmRawJson,
    createdAt: now,
  };
}

export function saveMediaAsset(input: {
  contactId?: string | null;
  assetType: MediaAssetRecord["assetType"];
  dataUrl: string;
  vlmRawJson?: string | null;
}): MediaAssetRecord {
  const db = getDb();
  const match = input.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  const ext = match ? match[1].split("/")[1].replace("jpeg", "jpg") : "png";
  const base64Body = match ? match[2] : input.dataUrl;
  const buf = Buffer.from(base64Body, "base64");
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");

  const uploadDir = getUploadDir();
  const fileName = `${sha256.slice(0, 16)}.${ext}`;
  const fullPath = path.join(uploadDir, fileName);
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, buf);
  }

  const id = newId("img");
  const now = Date.now();
  const relativePath = toStoredMediaPath(fullPath);
  db.prepare(
    `INSERT INTO media_assets (id, contact_id, asset_type, file_path, sha256, vlm_raw_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.contactId || null,
    input.assetType,
    relativePath,
    sha256,
    input.vlmRawJson || null,
    now
  );

  return {
    id,
    contactId: input.contactId || null,
    assetType: input.assetType,
    filePath: relativePath,
    sha256,
    vlmRawJson: input.vlmRawJson || null,
    createdAt: now,
  };
}

export function getMediaAssetById(assetId: string): MediaAssetRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM media_assets WHERE id = ?")
    .get(assetId) as Record<string, unknown> | undefined;
  return row ? mapMediaAsset(row) : null;
}

export function resolveMediaAssetSafePath(asset: MediaAssetRecord): string | null {
  if (!asset.filePath || typeof asset.filePath !== "string") return null;
  const uploadDir = getUploadDir();
  if (!fs.existsSync(uploadDir)) return null;

  const candidate = path.isAbsolute(asset.filePath)
    ? path.resolve(asset.filePath)
    : path.resolve(process.cwd(), asset.filePath);
  if (!fs.existsSync(candidate)) return null;

  let realUploadDir: string;
  let realCandidate: string;
  try {
    realUploadDir = fs.realpathSync(uploadDir);
    realCandidate = fs.realpathSync(candidate);
  } catch {
    return null;
  }

  const rel = path.relative(realUploadDir, realCandidate);
  const isInside =
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel);
  if (!isInside) return null;

  try {
    const stat = fs.statSync(realCandidate);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }
  return realCandidate;
}

export function readMediaAssetAsDataUrl(assetId: string): string | null {
  const asset = getMediaAssetById(assetId);
  if (!asset) return null;
  const safePath = resolveMediaAssetSafePath(asset);
  if (!safePath) return null;
  const ext = path.extname(safePath).toLowerCase();
  const mime = EXT_TO_IMAGE_MIME[ext];
  if (!mime) return null;
  try {
    const buf = fs.readFileSync(safePath);
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

// ==========================================
// 5. Chat Sessions & Messages
// ==========================================

export function createChatSessionWithMessages(input: {
  contactId: string;
  source: "screenshot" | "text_paste" | "csv";
  title?: string | null;
  summary?: string | null;
  moodArc?: string | null;
  occurredAt?: number | null;
  messages: Array<{
    sender: "self" | "target" | "system";
    msgType?: "text" | "sticker" | "image_desc" | "quote";
    content: string;
    quotedContent?: string | null;
    sentAtLabel?: string | null;
  }>;
}): { session: ChatSessionRecord; messages: ChatMessageRecord[] } {
  const db = getDb();
  const sessionId = newId("ses");
  const now = Date.now();

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO chat_sessions
       (id, contact_id, source, title, summary, mood_arc, occurred_at, extraction_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    ).run(
      sessionId,
      input.contactId,
      input.source,
      input.title || null,
      input.summary || null,
      input.moodArc || null,
      input.occurredAt || now,
      now
    );

    const insertMsg = db.prepare(
      `INSERT INTO chat_messages
       (id, session_id, contact_id, sender, msg_type, content, quoted_content, seq_order, sent_at_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const savedMessages: ChatMessageRecord[] = input.messages.map((m, idx) => {
      const msgId = newId("msg");
      const msgType = m.msgType || "text";
      insertMsg.run(
        msgId,
        sessionId,
        input.contactId,
        m.sender,
        msgType,
        m.content,
        m.quotedContent || null,
        idx + 1,
        m.sentAtLabel || null
      );
      return {
        id: msgId,
        sessionId,
        contactId: input.contactId,
        sender: m.sender,
        msgType,
        content: m.content,
        quotedContent: m.quotedContent || null,
        seqOrder: idx + 1,
        sentAtLabel: m.sentAtLabel || null,
      };
    });

    db.prepare("UPDATE contacts SET updated_at = ? WHERE id = ?").run(now, input.contactId);
    db.exec("COMMIT");

    return {
      session: {
        id: sessionId,
        contactId: input.contactId,
        source: input.source,
        title: input.title || null,
        summary: input.summary || null,
        moodArc: input.moodArc || null,
        occurredAt: input.occurredAt || now,
        extractionStatus: "pending",
        createdAt: now,
        messageCount: savedMessages.length,
      },
      messages: savedMessages,
    };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function updateSessionExtraction(
  sessionId: string,
  patch: {
    title?: string;
    summary?: string;
    moodArc?: string;
    extractionStatus: "pending" | "done" | "failed";
  }
): void {
  const db = getDb();
  db.prepare(
    `UPDATE chat_sessions
     SET title = COALESCE(?, title),
         summary = COALESCE(?, summary),
         mood_arc = COALESCE(?, mood_arc),
         extraction_status = ?
     WHERE id = ?`
  ).run(
    patch.title ?? null,
    patch.summary ?? null,
    patch.moodArc ?? null,
    patch.extractionStatus,
    sessionId
  );
}

export function listChatSessions(contactId: string): ChatSessionRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT s.*,
         (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id) AS message_count
       FROM chat_sessions s
       WHERE s.contact_id = ?
       ORDER BY s.created_at DESC`
    )
    .all(contactId) as Record<string, unknown>[];

  return rows.map((row) => ({
    id: String(row.id),
    contactId: String(row.contact_id),
    source: String(row.source) as ChatSessionRecord["source"],
    title: row.title ? String(row.title) : null,
    summary: row.summary ? String(row.summary) : null,
    moodArc: row.mood_arc ? String(row.mood_arc) : null,
    occurredAt: row.occurred_at ? Number(row.occurred_at) : null,
    extractionStatus: String(row.extraction_status) as ChatSessionRecord["extractionStatus"],
    createdAt: Number(row.created_at),
    messageCount: Number(row.message_count ?? 0),
  }));
}

export function getRecentMessages(contactId: string, limit = 16): ChatMessageRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT m.*
       FROM chat_messages m
       JOIN chat_sessions s ON s.id = m.session_id
       WHERE m.contact_id = ?
       ORDER BY s.created_at DESC, m.seq_order DESC
       LIMIT ?`
    )
    .all(contactId, limit) as Record<string, unknown>[];

  return rows
    .reverse()
    .map((row) => ({
      id: String(row.id),
      sessionId: String(row.session_id),
      contactId: String(row.contact_id),
      sender: String(row.sender) as ChatMessageRecord["sender"],
      msgType: String(row.msg_type) as ChatMessageRecord["msgType"],
      content: String(row.content),
      quotedContent: row.quoted_content ? String(row.quoted_content) : null,
      seqOrder: Number(row.seq_order),
      sentAtLabel: row.sent_at_label ? String(row.sent_at_label) : null,
    }));
}

// ==========================================
// 6. Memory Facts (with Hybrid FTS5 + Substring Recall)
// ==========================================

export function createMemoryFacts(
  items: Array<{
    contactId: string;
    category: MemoryFactRecord["category"];
    factText: string;
    importance?: number;
    sourceSessionId?: string | null;
  }>
): MemoryFactRecord[] {
  const db = getDb();
  const now = Date.now();
  const stmt = db.prepare(
    `INSERT INTO memory_facts
     (id, contact_id, category, fact_text, importance, is_active, source_session_id, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  );

  return items.map((item) => {
    const id = newId("fct");
    const importance = Math.min(5, Math.max(1, item.importance ?? 3));
    stmt.run(
      id,
      item.contactId,
      item.category,
      item.factText,
      importance,
      item.sourceSessionId || null,
      now
    );
    return {
      id,
      contactId: item.contactId,
      category: item.category,
      factText: item.factText,
      importance,
      isActive: true,
      sourceSessionId: item.sourceSessionId || null,
      createdAt: now,
    };
  });
}

export function listMemoryFacts(contactId: string): MemoryFactRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM memory_facts
       WHERE contact_id = ?
       ORDER BY is_active DESC, importance DESC, created_at DESC`
    )
    .all(contactId) as Record<string, unknown>[];

  return rows.map(mapFact);
}

function mapFact(row: Record<string, unknown>): MemoryFactRecord {
  return {
    id: String(row.id),
    contactId: String(row.contact_id),
    category: String(row.category) as MemoryFactRecord["category"],
    factText: String(row.fact_text),
    importance: Number(row.importance),
    isActive: Number(row.is_active) === 1,
    sourceSessionId: row.source_session_id ? String(row.source_session_id) : null,
    createdAt: Number(row.created_at),
  };
}

export function deleteMemoryFact(id: string, contactId?: string): void {
  const db = getDb();
  if (contactId) {
    db.prepare("DELETE FROM memory_facts WHERE id = ? AND contact_id = ?").run(
      id,
      contactId
    );
    return;
  }
  db.prepare("DELETE FROM memory_facts WHERE id = ?").run(id);
}

/**
 * Hybrid recall for Chinese + English social facts:
 * 1) SQLite FTS5 trigram match for 3+ char chunks
 * 2) 2-char CJK / alphanumeric token overlap scoring
 * 3) Always includes top high-importance active facts (e.g. taboos / core preferences)
 */
export function searchRelevantFacts(
  contactId: string,
  queryText: string,
  limit = 8
): MemoryFactRecord[] {
  const db = getDb();
  const allActive = db
    .prepare(
      `SELECT * FROM memory_facts
       WHERE contact_id = ? AND is_active = 1
       ORDER BY importance DESC, created_at DESC
       LIMIT 120`
    )
    .all(contactId) as Record<string, unknown>[];

  const facts = allActive.map(mapFact);
  if (facts.length <= limit) return facts;

  // FTS5 trigram hits
  const ftsHitIds = new Set<string>();
  const cleaned = queryText.replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
  const segments = cleaned.split(/\s+/).filter((s) => s.length >= 3).slice(0, 6);
  for (const seg of segments) {
    try {
      const ftsRows = db
        .prepare(
          `SELECT fact_id FROM memory_facts_fts
           WHERE contact_id = ? AND memory_facts_fts MATCH ?
           LIMIT 10`
        )
        .all(contactId, `"${seg.replace(/"/g, "")}"`) as Array<{ fact_id: string }>;
      for (const r of ftsRows) ftsHitIds.add(String(r.fact_id));
    } catch {
      // Ignore invalid FTS query syntax safely
    }
  }

  // Extract 2-char CJK bigrams + word tokens for short Chinese words (e.g. "猫", "咖啡", "周末")
  const tokens = new Set<string>();
  const cjkRuns = queryText.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length - 1; i++) {
      tokens.add(run.slice(i, i + 2));
    }
  }
  const latinWords = queryText.toLowerCase().match(/[a-z0-9]{2,}/g) || [];
  for (const w of latinWords) tokens.add(w);

  const scored = facts.map((fact) => {
    let score = fact.importance * 1.5;
    if (fact.category === "taboo") score += 4;
    if (ftsHitIds.has(fact.id)) score += 6;
    const lowerText = fact.factText.toLowerCase();
    for (const tk of tokens) {
      if (lowerText.includes(tk)) score += 2.5;
    }
    return { fact, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.fact);
}

// ==========================================
// 7. Episodic Lessons (Positive / Negative Playbook)
// ==========================================

export function createEpisodicLessons(
  items: Array<{
    contactId: string;
    polarity: "positive" | "negative";
    scenarioTag: string;
    triggerAction: string;
    targetReaction: string;
    actionableRule: string;
    sourceSessionId?: string | null;
  }>
): EpisodicLessonRecord[] {
  const db = getDb();
  const now = Date.now();
  const stmt = db.prepare(
    `INSERT INTO episodic_lessons
     (id, contact_id, polarity, scenario_tag, trigger_action, target_reaction, actionable_rule, evidence_count, source_session_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  );

  return items.map((item) => {
    const id = newId("lsn");
    stmt.run(
      id,
      item.contactId,
      item.polarity,
      item.scenarioTag,
      item.triggerAction,
      item.targetReaction,
      item.actionableRule,
      item.sourceSessionId || null,
      now
    );
    return {
      id,
      contactId: item.contactId,
      polarity: item.polarity,
      scenarioTag: item.scenarioTag,
      triggerAction: item.triggerAction,
      targetReaction: item.targetReaction,
      actionableRule: item.actionableRule,
      evidenceCount: 1,
      sourceSessionId: item.sourceSessionId || null,
      createdAt: now,
    };
  });
}

export function listEpisodicLessons(contactId: string): EpisodicLessonRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM episodic_lessons
       WHERE contact_id = ?
       ORDER BY polarity ASC, evidence_count DESC, created_at DESC`
    )
    .all(contactId) as Record<string, unknown>[];

  return rows.map(mapLesson);
}

function mapLesson(row: Record<string, unknown>): EpisodicLessonRecord {
  return {
    id: String(row.id),
    contactId: String(row.contact_id),
    polarity: String(row.polarity) as "positive" | "negative",
    scenarioTag: String(row.scenario_tag),
    triggerAction: String(row.trigger_action),
    targetReaction: String(row.target_reaction),
    actionableRule: String(row.actionable_rule),
    evidenceCount: Number(row.evidence_count),
    sourceSessionId: row.source_session_id ? String(row.source_session_id) : null,
    createdAt: Number(row.created_at),
  };
}

export function getTopLessonsForContext(
  contactId: string,
  maxNegative = 6,
  maxPositive = 6
): { negative: EpisodicLessonRecord[]; positive: EpisodicLessonRecord[] } {
  const db = getDb();
  const negRows = db
    .prepare(
      `SELECT * FROM episodic_lessons
       WHERE contact_id = ? AND polarity = 'negative'
       ORDER BY evidence_count DESC, created_at DESC
       LIMIT ?`
    )
    .all(contactId, maxNegative) as Record<string, unknown>[];

  const posRows = db
    .prepare(
      `SELECT * FROM episodic_lessons
       WHERE contact_id = ? AND polarity = 'positive'
       ORDER BY evidence_count DESC, created_at DESC
       LIMIT ?`
    )
    .all(contactId, maxPositive) as Record<string, unknown>[];

  return {
    negative: negRows.map(mapLesson),
    positive: posRows.map(mapLesson),
  };
}

export function createEpisodicLessonIdempotent(input: {
  contactId: string;
  polarity: "positive" | "negative";
  scenarioTag: string;
  triggerAction: string;
  targetReaction: string;
  actionableRule: string;
  sourceSessionId?: string | null;
}): { lesson: EpisodicLessonRecord; deduplicated: boolean } {
  const db = getDb();
  const fingerprint = normalizeLessonRuleFingerprint(
    input.polarity,
    input.actionableRule
  );
  const existingRows = db
    .prepare(
      `SELECT * FROM episodic_lessons
       WHERE contact_id = ? AND polarity = ?
       ORDER BY created_at DESC`
    )
    .all(input.contactId, input.polarity) as Record<string, unknown>[];

  for (const row of existingRows) {
    const existing = mapLesson(row);
    if (
      normalizeLessonRuleFingerprint(existing.polarity, existing.actionableRule) ===
      fingerprint
    ) {
      return { lesson: existing, deduplicated: true };
    }
  }

  const id = newId("lsn");
  const now = Date.now();
  db.prepare(
    `INSERT INTO episodic_lessons
     (id, contact_id, polarity, scenario_tag, trigger_action, target_reaction, actionable_rule, evidence_count, source_session_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    id,
    input.contactId,
    input.polarity,
    input.scenarioTag,
    input.triggerAction,
    input.targetReaction,
    input.actionableRule,
    input.sourceSessionId || null,
    now
  );
  db.prepare("UPDATE contacts SET updated_at = ? WHERE id = ?").run(
    now,
    input.contactId
  );

  return {
    lesson: {
      id,
      contactId: input.contactId,
      polarity: input.polarity,
      scenarioTag: input.scenarioTag,
      triggerAction: input.triggerAction,
      targetReaction: input.targetReaction,
      actionableRule: input.actionableRule,
      evidenceCount: 1,
      sourceSessionId: input.sourceSessionId || null,
      createdAt: now,
    },
    deduplicated: false,
  };
}

export function deleteEpisodicLesson(id: string, contactId?: string): void {
  const db = getDb();
  if (contactId) {
    db.prepare(
      "DELETE FROM episodic_lessons WHERE id = ? AND contact_id = ?"
    ).run(id, contactId);
    return;
  }
  db.prepare("DELETE FROM episodic_lessons WHERE id = ?").run(id);
}

// ==========================================
// 8. Simulations & Feedback
// ==========================================

export function createSimulation(input: {
  contactId: string;
  mode: SimulationMode;
  stageSnapshot: string;
  userGoal?: string | null;
  inputContext: string;
  retrievedRefs: SimulationRecord["retrievedRefs"];
  outputJson: SimulationOutput;
}): SimulationRecord {
  const db = getDb();
  const id = newId("sim");
  const now = Date.now();
  db.prepare(
    `INSERT INTO simulations
     (id, contact_id, mode, stage_snapshot, user_goal, input_context, retrieved_refs, output_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.contactId,
    input.mode,
    input.stageSnapshot,
    input.userGoal || null,
    input.inputContext,
    input.retrievedRefs ? JSON.stringify(input.retrievedRefs) : null,
    JSON.stringify(input.outputJson),
    now
  );

  return {
    id,
    contactId: input.contactId,
    mode: input.mode,
    stageSnapshot: input.stageSnapshot,
    userGoal: input.userGoal || null,
    inputContext: input.inputContext,
    retrievedRefs: input.retrievedRefs,
    outputJson: input.outputJson,
    selectedOptionIdx: null,
    userFeedback: null,
    feedbackNote: null,
    createdAt: now,
  };
}

export function listSimulations(contactId: string, limit = 15): SimulationRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM simulations
       WHERE contact_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(contactId, limit) as Record<string, unknown>[];

  return rows.map((row) => ({
    id: String(row.id),
    contactId: String(row.contact_id),
    mode: String(row.mode) as SimulationMode,
    stageSnapshot: String(row.stage_snapshot),
    userGoal: row.user_goal ? String(row.user_goal) : null,
    inputContext: String(row.input_context),
    retrievedRefs: row.retrieved_refs ? JSON.parse(String(row.retrieved_refs)) : null,
    outputJson: JSON.parse(String(row.output_json)) as SimulationOutput,
    selectedOptionIdx:
      row.selected_option_idx !== null && row.selected_option_idx !== undefined
        ? Number(row.selected_option_idx)
        : null,
    userFeedback: row.user_feedback
      ? (String(row.user_feedback) as SimulationFeedback)
      : null,
    feedbackNote: row.feedback_note ? String(row.feedback_note) : null,
    createdAt: Number(row.created_at),
  }));
}

export function updateSimulationFeedback(
  id: string,
  patch: {
    selectedOptionIdx?: number | null;
    userFeedback?: SimulationFeedback | null;
    feedbackNote?: string | null;
  }
): void {
  const sets: string[] = [];
  const params: Array<string | number | null> = [];

  if (patch.selectedOptionIdx !== undefined) {
    sets.push("selected_option_idx = ?");
    params.push(patch.selectedOptionIdx);
  }
  if (patch.userFeedback !== undefined) {
    sets.push("user_feedback = ?");
    params.push(patch.userFeedback);
  }
  if (patch.feedbackNote !== undefined) {
    sets.push("feedback_note = ?");
    params.push(patch.feedbackNote);
  }

  if (sets.length === 0) return;

  const db = getDb();
  params.push(id);
  db.prepare(`UPDATE simulations SET ${sets.join(", ")} WHERE id = ?`).run(
    ...params
  );
}

// ==========================================
// 9. Social Snapshots & Snapshot Trait Cleanup
// ==========================================

const SOCIAL_SECTION_KEYS: SocialSectionKey[] = ALL_SOCIAL_SECTION_KEYS;
const MAX_SNAPSHOT_ITEMS_PER_SECTION = 25;
const MAX_SNAPSHOT_ITEM_TEXT = 300;
const MAX_SNAPSHOT_ITEM_TITLE = 120;

function stripBase64DataUrl(val: string): string {
  return val.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, "[image omitted]");
}

function truncateText(val: string | undefined, maxLen: number): string | undefined {
  if (val === undefined) return undefined;
  const cleaned = stripBase64DataUrl(val).trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

function sanitizeSocialProfile(profile: SocialProfileInfo): SocialProfileInfo {
  return {
    nickname: truncateText(profile.nickname, 80),
    handle: truncateText(profile.handle, 80),
    uid: truncateText(profile.uid, 120),
    bio: truncateText(profile.bio, 500),
    ipLocation: truncateText(profile.ipLocation, 60),
    gender: truncateText(profile.gender, 20),
    verifiedText: truncateText(profile.verifiedText, 120),
    stats: (profile.stats || []).slice(0, 10).map((s) => ({
      label: truncateText(s.label, 30) || "",
      value: truncateText(s.value, 30) || "",
    })).filter((s) => s.label && s.value),
    tags: (profile.tags || [])
      .map((t) => truncateText(t, 40))
      .filter((t): t is string => Boolean(t))
      .slice(0, 15),
  };
}

const VALID_MEDIA_TYPES = new Set<SocialItemMediaType>([
  "text",
  "image",
  "image_set",
  "video",
]);
const VALID_SELECTION_REASONS = new Set<SocialMediaSelectionReason>([
  "high_value",
  "low_text_info",
]);
const VALID_CAPTURE_STATUSES = new Set<SocialMediaCaptureStatus>([
  "not_selected",
  "captured",
  "degraded_cover_only",
  "failed",
]);
const VALID_CAPTURED_MEDIA_KINDS = new Set<SocialCapturedMediaRef["kind"]>([
  "image",
  "cover",
  "video_frame",
]);
const SAFE_ASSET_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

function sanitizeAssetId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_ASSET_ID_RE.test(trimmed)) return null;
  return trimmed;
}

function sanitizeSocialItemMedia(
  media: SocialItemMediaMeta | undefined
): SocialItemMediaMeta | undefined {
  if (!media || typeof media !== "object") return undefined;
  const mediaType = VALID_MEDIA_TYPES.has(media.mediaType)
    ? media.mediaType
    : "text";
  const captureStatus = VALID_CAPTURE_STATUSES.has(media.captureStatus)
    ? media.captureStatus
    : "not_selected";
  const selectionReason =
    media.selectionReason && VALID_SELECTION_REASONS.has(media.selectionReason)
      ? media.selectionReason
      : undefined;
  const selectionReasons = Array.isArray(media.selectionReasons)
    ? Array.from(
        new Set(
          media.selectionReasons.filter((r): r is SocialMediaSelectionReason =>
            VALID_SELECTION_REASONS.has(r)
          )
        )
      )
    : undefined;
  const selectionNote = truncateText(media.selectionNote, 200);
  const captureError = truncateText(media.captureError, 200);

  const capturedAssetIds = Array.isArray(media.capturedAssetIds)
    ? Array.from(
        new Set(
          media.capturedAssetIds
            .map((id) => sanitizeAssetId(id))
            .filter((id): id is string => Boolean(id))
        )
      ).slice(0, 12)
    : [];

  const capturedMedia: SocialCapturedMediaRef[] | undefined = Array.isArray(
    media.capturedMedia
  )
    ? media.capturedMedia
        .map((entry): SocialCapturedMediaRef | null => {
          if (!entry || typeof entry !== "object") return null;
          const assetId = sanitizeAssetId(entry.assetId);
          if (!assetId || !VALID_CAPTURED_MEDIA_KINDS.has(entry.kind)) {
            return null;
          }
          const timestampSec =
            typeof entry.timestampSec === "number" &&
            Number.isFinite(entry.timestampSec) &&
            entry.timestampSec >= 0
              ? entry.timestampSec
              : undefined;
          return {
            assetId,
            kind: entry.kind,
            ...(timestampSec !== undefined ? { timestampSec } : {}),
          };
        })
        .filter((e): e is SocialCapturedMediaRef => Boolean(e))
        .slice(0, 12)
    : undefined;

  const imageCount =
    typeof media.imageCount === "number" &&
    Number.isFinite(media.imageCount) &&
    media.imageCount >= 0
      ? Math.trunc(media.imageCount)
      : undefined;
  const durationSec =
    typeof media.durationSec === "number" &&
    Number.isFinite(media.durationSec) &&
    media.durationSec >= 0
      ? media.durationSec
      : undefined;

  return {
    mediaType,
    ...(imageCount !== undefined ? { imageCount } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    ...(typeof media.isPinned === "boolean" ? { isPinned: media.isPinned } : {}),
    selectedForDeepDive: Boolean(media.selectedForDeepDive),
    ...(selectionReason ? { selectionReason } : {}),
    ...(selectionReasons && selectionReasons.length > 0
      ? { selectionReasons }
      : {}),
    ...(selectionNote ? { selectionNote } : {}),
    captureStatus,
    capturedAssetIds,
    ...(capturedMedia && capturedMedia.length > 0 ? { capturedMedia } : {}),
    ...(captureError ? { captureError } : {}),
  };
}

function sanitizeSocialItem(
  item: SocialSectionItem,
  platform: SocialPlatform
): SocialSectionItem {
  const safeText = truncateText(item.text, MAX_SNAPSHOT_ITEM_TEXT) || "";
  const safeTitle = truncateText(item.title, MAX_SNAPSHOT_ITEM_TITLE);
  const safeUrl =
    item.url && isAllowedPlatformUrl(item.url, platform)
      ? item.url.slice(0, 400)
      : undefined;
  const safeMedia = sanitizeSocialItemMedia(item.media);
  return {
    id: truncateText(item.id, 80) || newId("sit"),
    ...(safeTitle ? { title: safeTitle } : {}),
    text: safeText,
    ...(item.publishedAt ? { publishedAt: truncateText(item.publishedAt, 40) } : {}),
    ...(item.likesText ? { likesText: truncateText(item.likesText, 30) } : {}),
    tags: (item.tags || [])
      .map((t) => truncateText(t, 30))
      .filter((t): t is string => Boolean(t))
      .slice(0, 10),
    ...(item.isRepost ? { isRepost: true } : {}),
    ...(safeUrl ? { url: safeUrl } : {}),
    ...(safeMedia ? { media: safeMedia } : {}),
  };
}

function getMissingSectionFallbackStatus(
  key: SocialSectionKey,
  platform: SocialPlatform
): "skipped" | "unsupported" {
  if (key === "recommends" && platform !== "douyin") {
    return "unsupported";
  }
  return "skipped";
}

function sanitizeSocialSections(
  sections: Partial<Record<SocialSectionKey, SocialSectionResult>>,
  platform: SocialPlatform
): Record<SocialSectionKey, SocialSectionResult> {
  const out = {} as Record<SocialSectionKey, SocialSectionResult>;
  for (const key of SOCIAL_SECTION_KEYS) {
    const raw = sections[key];
    if (!raw) {
      out[key] = {
        key,
        status: getMissingSectionFallbackStatus(key, platform),
        items: [],
      };
      continue;
    }
    const items = (raw.items || [])
      .slice(0, MAX_SNAPSHOT_ITEMS_PER_SECTION)
      .map((item) => sanitizeSocialItem(item, platform))
      .filter(
        (item) =>
          item.text ||
          item.title ||
          Boolean(item.media && item.media.mediaType !== "text")
      );
    out[key] = {
      key,
      status: raw.status,
      ...(raw.statusMessage
        ? { statusMessage: truncateText(raw.statusMessage, 240) }
        : {}),
      items,
    };
  }
  return out;
}

function parseVisualInsightsColumn(
  raw: unknown
): Record<string, CachedSocialItemVisualInsight> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, CachedSocialItemVisualInsight>;
  } catch {
    return {};
  }
}

function mapSocialSnapshot(row: Record<string, unknown>): SocialSnapshotRecord {
  const platform = String(row.platform) as SocialPlatform;
  const ownerType: SocialCollectOwnerType =
    row.owner_type === "self" ? "self" : "contact";
  const contactId =
    row.contact_id !== null && row.contact_id !== undefined
      ? String(row.contact_id)
      : null;
  const selfProfileId =
    row.self_profile_id !== null && row.self_profile_id !== undefined
      ? String(row.self_profile_id)
      : null;
  const profile = JSON.parse(String(row.profile_json)) as SocialProfileInfo;
  const rawSections = JSON.parse(
    String(row.sections_json)
  ) as Partial<Record<SocialSectionKey, SocialSectionResult>>;
  const sections = {} as Record<SocialSectionKey, SocialSectionResult>;
  for (const key of SOCIAL_SECTION_KEYS) {
    const existing = rawSections?.[key];
    sections[key] = existing
      ? {
          ...existing,
          key,
          items: Array.isArray(existing.items) ? existing.items : [],
        }
      : {
          key,
          status: getMissingSectionFallbackStatus(key, platform),
          items: [],
        };
  }
  const summary = row.summary_json
    ? (JSON.parse(String(row.summary_json)) as SocialSnapshotSummary)
    : null;
  const visualInsights = parseVisualInsightsColumn(row.visual_insights_json);
  return {
    id: String(row.id),
    ownerType,
    contactId,
    selfProfileId,
    platform,
    sourceUrl: String(row.source_url),
    resolvedUrl: String(row.resolved_url),
    profile,
    sections,
    summary,
    visualInsights,
    status: String(row.status) as SocialSnapshotRecord["status"],
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export function createSocialSnapshot(input: {
  ownerType?: SocialCollectOwnerType;
  contactId?: string | null;
  selfProfileId?: string | null;
  platform: SocialPlatform;
  sourceUrl: string;
  resolvedUrl: string;
  profile: SocialProfileInfo;
  sections: Record<SocialSectionKey, SocialSectionResult>;
  status?: "collected" | "partial";
  screenshotAssetId?: string | null;
  visualInsights?: Record<string, CachedSocialItemVisualInsight>;
}): SocialSnapshotRecord {
  const db = getDb();
  const id = newId("snp");
  const now = Date.now();
  const ownerType: SocialCollectOwnerType = input.ownerType ?? "contact";
  let contactId: string | null = null;
  let selfProfileId: string | null = null;

  if (ownerType === "self") {
    selfProfileId = input.selfProfileId?.trim() || "default";
    contactId = null;
  } else {
    contactId = input.contactId?.trim() || null;
    if (!contactId) {
      throw new Error("contactId is required when ownerType is 'contact'");
    }
    selfProfileId = null;
  }

  const safeProfile = sanitizeSocialProfile(input.profile);
  const safeSections = sanitizeSocialSections(input.sections, input.platform);
  const visualInsightsJson =
    input.visualInsights && Object.keys(input.visualInsights).length > 0
      ? JSON.stringify(input.visualInsights)
      : null;

  const computedStatus: "collected" | "partial" =
    input.status ??
    (SOCIAL_SECTION_KEYS.some((k) => {
      const st = safeSections[k].status;
      return st === "partial" || st === "failed" || st === "login_required";
    })
      ? "partial"
      : "collected");

  db.prepare(
    `INSERT INTO social_snapshots
     (id, owner_type, contact_id, self_profile_id, platform, source_url, resolved_url, profile_json, sections_json, summary_json, visual_insights_json, screenshot_asset_id, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerType,
    contactId,
    selfProfileId,
    input.platform,
    input.sourceUrl.slice(0, 1000),
    input.resolvedUrl.slice(0, 1000),
    JSON.stringify(safeProfile),
    JSON.stringify(safeSections),
    visualInsightsJson,
    input.screenshotAssetId || null,
    computedStatus,
    now,
    now
  );

  if (ownerType === "contact" && contactId) {
    db.prepare("UPDATE contacts SET updated_at = ? WHERE id = ?").run(now, contactId);
  } else if (ownerType === "self" && selfProfileId) {
    db.prepare("UPDATE self_profiles SET updated_at = ? WHERE id = ?").run(now, selfProfileId);
  }

  const row = db
    .prepare("SELECT * FROM social_snapshots WHERE id = ?")
    .get(id) as Record<string, unknown>;
  return mapSocialSnapshot(row);
}

export function getSocialSnapshotById(id: string): SocialSnapshotRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM social_snapshots WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapSocialSnapshot(row) : null;
}

export function listSocialSnapshots(
  contactId: string,
  limit = 5
): SocialSnapshotRecord[] {
  const db = getDb();
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT * FROM social_snapshots
       WHERE owner_type = 'contact' AND contact_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(contactId, safeLimit) as Record<string, unknown>[];
  return rows.map(mapSocialSnapshot);
}

export function listSelfSocialSnapshots(
  selfProfileId = "default",
  limit = 10
): SocialSnapshotRecord[] {
  const db = getDb();
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT * FROM social_snapshots
       WHERE owner_type = 'self' AND self_profile_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(selfProfileId, safeLimit) as Record<string, unknown>[];
  return rows.map(mapSocialSnapshot);
}

export function getSelfSocialSnapshotById(
  snapshotId: string,
  selfProfileId = "default"
): SocialSnapshotRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM social_snapshots
       WHERE id = ? AND owner_type = 'self' AND self_profile_id = ?`
    )
    .get(snapshotId, selfProfileId) as Record<string, unknown> | undefined;
  return row ? mapSocialSnapshot(row) : null;
}

export function updateSocialSnapshotVisualInsights(
  snapshotId: string,
  insights: Record<string, CachedSocialItemVisualInsight>
): void {
  const db = getDb();
  const now = Date.now();
  db.prepare(
    `UPDATE social_snapshots
     SET visual_insights_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(JSON.stringify(insights), now, snapshotId);
}

export function upsertSocialSnapshotVisualInsight(
  snapshotId: string,
  itemId: string,
  entry: CachedSocialItemVisualInsight
): void {
  const db = getDb();
  const now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare("SELECT visual_insights_json FROM social_snapshots WHERE id = ?")
      .get(snapshotId) as { visual_insights_json?: unknown } | undefined;
    if (!row) {
      db.exec("COMMIT");
      return;
    }
    const existing = parseVisualInsightsColumn(row.visual_insights_json);
    const merged: Record<string, CachedSocialItemVisualInsight> = {
      ...existing,
      [itemId]: entry,
    };
    db.prepare(
      `UPDATE social_snapshots
       SET visual_insights_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(JSON.stringify(merged), now, snapshotId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function updateSelfSocialSnapshotSummary(
  snapshotId: string,
  summary: SocialSnapshotSummary,
  status?: SocialSnapshotRecord["status"]
): SocialSnapshotRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM social_snapshots WHERE id = ? AND owner_type = 'self'")
    .get(snapshotId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const existing = mapSocialSnapshot(row);
  const now = Date.now();
  const nextStatus = status ?? existing.status;
  db.prepare(
    `UPDATE social_snapshots
     SET summary_json = ?, status = ?, updated_at = ?
     WHERE id = ? AND owner_type = 'self'`
  ).run(JSON.stringify(summary), nextStatus, now, snapshotId);
  if (existing.selfProfileId) {
    db.prepare("UPDATE self_profiles SET updated_at = ? WHERE id = ?").run(
      now,
      existing.selfProfileId
    );
  }
  return getSocialSnapshotById(snapshotId);
}

export function updateSocialSnapshotBuildResult(
  id: string,
  summary: SocialSnapshotSummary
): SocialSnapshotRecord | null {
  const db = getDb();
  const existing = getSocialSnapshotById(id);
  if (!existing || existing.ownerType !== "contact" || !existing.contactId) {
    return null;
  }
  const now = Date.now();
  db.prepare(
    `UPDATE social_snapshots
     SET summary_json = ?, status = 'built', updated_at = ?
     WHERE id = ? AND owner_type = 'contact'`
  ).run(JSON.stringify(summary), now, id);
  db.prepare("UPDATE contacts SET updated_at = ? WHERE id = ?").run(
    now,
    existing.contactId
  );
  return getSocialSnapshotById(id);
}

export function deleteHypothesisTraitsBySnapshotId(
  contactId: string,
  snapshotId: string
): number {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, evidence_ref FROM contact_traits
       WHERE contact_id = ?
         AND status = 'hypothesis'
         AND source_type = 'cold_start_social'`
    )
    .all(contactId) as Array<{ id: string; evidence_ref: string | null }>;

  const toDelete: string[] = [];
  for (const row of rows) {
    if (!row.evidence_ref) continue;
    try {
      const ref = JSON.parse(row.evidence_ref) as TraitEvidenceRef;
      if (ref && typeof ref === "object" && ref.snapshotId === snapshotId) {
        toDelete.push(String(row.id));
      }
    } catch {
      // Ignore malformed legacy evidence_ref
    }
  }

  if (toDelete.length === 0) return 0;

  const delStmt = db.prepare(
    `DELETE FROM contact_traits
     WHERE id = ?
       AND contact_id = ?
       AND status = 'hypothesis'
       AND source_type = 'cold_start_social'`
  );
  let deleted = 0;
  db.exec("BEGIN");
  try {
    for (const id of toDelete) {
      const result = delStmt.run(id, contactId);
      deleted += Number(result.changes ?? 0);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return deleted;
}

export function commitSocialSnapshotBuildTransaction(input: {
  contactId: string;
  snapshotId: string;
  replaceExistingForSnapshot: boolean;
  traits: Array<{
    category: TraitCategory;
    traitKey: string;
    traitValue: string;
    sourceSection: SocialSourceSection;
    evidenceSnippet?: string;
    assetIds?: string[];
  }>;
  personaCautionNote: string;
  suggestedIcebreakers: SocialSnapshotSummary["suggestedIcebreakers"];
  includedSections: SocialSectionKey[];
  supplementaryNote?: string;
  summaryKind?: SocialSnapshotSummary["summaryKind"];
  visualAnalysisStats?: VisualAnalysisStats;
}): {
  snapshot: SocialSnapshotRecord;
  createdTraits: ContactTraitRecord[];
  createdTraitIds: string[];
  deletedCount: number;
} {
  const db = getDb();
  const now = Date.now();

  db.exec("BEGIN");
  try {
    const snapRow = db
      .prepare(
        "SELECT * FROM social_snapshots WHERE id = ? AND owner_type = 'contact' AND contact_id = ?"
      )
      .get(input.snapshotId, input.contactId) as Record<string, unknown> | undefined;
    if (!snapRow) {
      throw new Error("snapshot_not_found");
    }
    const snapshotMeta = mapSocialSnapshot(snapRow);

    let deletedCount = 0;
    if (input.replaceExistingForSnapshot) {
      const existingRows = db
        .prepare(
          `SELECT id, evidence_ref FROM contact_traits
           WHERE contact_id = ?
             AND status = 'hypothesis'
             AND source_type = 'cold_start_social'`
        )
        .all(input.contactId) as Array<{ id: string; evidence_ref: string | null }>;

      const toDelete: string[] = [];
      for (const row of existingRows) {
        if (!row.evidence_ref) continue;
        try {
          const ref = JSON.parse(row.evidence_ref) as TraitEvidenceRef;
          if (ref && typeof ref === "object" && ref.snapshotId === input.snapshotId) {
            toDelete.push(String(row.id));
          }
        } catch {
          // Ignore malformed legacy evidence_ref
        }
      }

      if (toDelete.length > 0) {
        const delStmt = db.prepare(
          `DELETE FROM contact_traits
           WHERE id = ?
             AND contact_id = ?
             AND status = 'hypothesis'
             AND source_type = 'cold_start_social'`
        );
        for (const id of toDelete) {
          const result = delStmt.run(id, input.contactId);
          deletedCount += Number(result.changes ?? 0);
        }
      }
    }

    const insertTraitStmt = db.prepare(
      `INSERT INTO contact_traits
       (id, contact_id, category, trait_key, trait_value, source_type, confidence, status, evidence_ref, supersedes_trait_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'cold_start_social', 'low', 'hypothesis', ?, NULL, ?, ?)`
    );

    const createdTraits: ContactTraitRecord[] = [];
    for (const trait of input.traits.slice(0, 8)) {
      const traitId = newId("trt");
      const safeAssetIds = Array.isArray(trait.assetIds)
        ? Array.from(
            new Set(
              trait.assetIds
                .map((id) => sanitizeAssetId(id))
                .filter((id): id is string => Boolean(id))
            )
          ).slice(0, 4)
        : [];
      const evidenceRef: TraitEvidenceRef = {
        snapshotId: input.snapshotId,
        platform: snapshotMeta.platform,
        sourceSection: trait.sourceSection,
        ...(trait.evidenceSnippet ? { snippet: trait.evidenceSnippet } : {}),
        ...(safeAssetIds.length > 0 ? { assetIds: safeAssetIds } : {}),
      };
      const evidenceRefStr = JSON.stringify(evidenceRef);
      insertTraitStmt.run(
        traitId,
        input.contactId,
        trait.category,
        trait.traitKey,
        trait.traitValue,
        evidenceRefStr,
        now,
        now
      );
      createdTraits.push({
        id: traitId,
        contactId: input.contactId,
        category: trait.category,
        traitKey: trait.traitKey,
        traitValue: trait.traitValue,
        sourceType: "cold_start_social",
        confidence: "low",
        status: "hypothesis",
        evidenceRef: evidenceRefStr,
        supersedesTraitId: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    const createdTraitIds = createdTraits.map((t) => t.id);
    const summary: SocialSnapshotSummary = {
      ...(input.summaryKind ? { summaryKind: input.summaryKind } : {}),
      personaCautionNote: input.personaCautionNote,
      suggestedIcebreakers: input.suggestedIcebreakers,
      createdTraitIds,
      builtAt: now,
      includedSections: input.includedSections,
      ...(input.supplementaryNote ? { supplementaryNote: input.supplementaryNote } : {}),
      ...(input.visualAnalysisStats
        ? { visualAnalysisStats: input.visualAnalysisStats }
        : {}),
    };

    db.prepare(
      `UPDATE social_snapshots
       SET summary_json = ?, status = 'built', updated_at = ?
       WHERE id = ? AND owner_type = 'contact' AND contact_id = ?`
    ).run(JSON.stringify(summary), now, input.snapshotId, input.contactId);

    db.prepare("UPDATE contacts SET updated_at = ? WHERE id = ?").run(
      now,
      input.contactId
    );

    const updatedRow = db
      .prepare(
        "SELECT * FROM social_snapshots WHERE id = ? AND owner_type = 'contact' AND contact_id = ?"
      )
      .get(input.snapshotId, input.contactId) as Record<string, unknown>;

    db.exec("COMMIT");

    return {
      snapshot: mapSocialSnapshot(updatedRow),
      createdTraits,
      createdTraitIds,
      deletedCount,
    };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// ==========================================
// 7. Workspace Overview (Landing Dashboard)
// ==========================================

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const OVERVIEW_SIMULATION_TITLES: Record<SimulationMode, string> = {
  coach: "实战参谋",
  sandbox: "草稿排雷",
  postmortem: "对话复盘",
};

const OVERVIEW_PLATFORM_LABELS: Record<SocialPlatform, string> = {
  douyin: "抖音",
  xiaohongshu: "小红书",
  weibo: "微博",
};

const OVERVIEW_CHAT_SOURCE_LABELS: Record<string, string> = {
  screenshot: "截图导入",
  text_paste: "文本粘贴",
  csv: "CSV 导入",
};

const OVERVIEW_SNAPSHOT_STATUS_LABELS: Record<string, string> = {
  built: "已完成画像构建",
  partial: "部分分区已采集",
  collected: "已完成主页采集",
};

function truncateOverviewSummary(raw: string, maxLen = 80): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function safeJsonParseObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function extractTraitKeyFromPayload(raw: unknown): string | null {
  const obj = safeJsonParseObject(raw);
  if (!obj || typeof obj.traitKey !== "string") return null;
  const trimmed = obj.traitKey.trim();
  return trimmed || null;
}

function stringArraysEqual(actual: unknown, expected: readonly string[]): boolean {
  if (!Array.isArray(actual) || actual.length !== expected.length) return false;
  return expected.every(
    (item, idx) => typeof actual[idx] === "string" && actual[idx].trim() === item
  );
}

function hasSelfLifeProfileContent(lifeProfile: SelfLifeProfile): boolean {
  return (
    lifeProfile.interests.length > 0 ||
    lifeProfile.valueHighlights.length > 0 ||
    lifeProfile.lifestyle.length > 0 ||
    lifeProfile.appearanceAndStyle.length > 0 ||
    lifeProfile.publicExpressionStyle.length > 0 ||
    lifeProfile.publicImpression.length > 0 ||
    lifeProfile.selfBioSummary.length > 0
  );
}

function isSelfProfileSeedDeviated(row: Record<string, unknown>): boolean {
  if (String(row.name ?? "").trim() !== DEFAULT_SELF_PROFILE_SEED.name) {
    return true;
  }

  const surface = safeJsonParseObject(row.surface_style);
  const defaultSurface = DEFAULT_SELF_PROFILE_SEED.surfaceStyle;
  if (
    !surface ||
    String(surface.sentenceLength ?? "").trim() !== defaultSurface.sentenceLength ||
    String(surface.punctuationHabit ?? "").trim() !== defaultSurface.punctuationHabit ||
    String(surface.emojiHabit ?? "").trim() !== defaultSurface.emojiHabit ||
    String(surface.chunkingHabit ?? "").trim() !== defaultSurface.chunkingHabit ||
    !stringArraysEqual(surface.catchphrases, defaultSurface.catchphrases)
  ) {
    return true;
  }

  const core = safeJsonParseObject(row.core_persona);
  const defaultCore = DEFAULT_SELF_PROFILE_SEED.corePersona;
  if (
    !core ||
    String(core.humorStyle ?? "").trim() !== defaultCore.humorStyle ||
    String(core.expressionBoundary ?? "").trim() !== defaultCore.expressionBoundary ||
    String(core.socialVibe ?? "").trim() !== defaultCore.socialVibe
  ) {
    return true;
  }

  let antiPatterns: unknown = null;
  if (typeof row.anti_patterns === "string" && row.anti_patterns.trim()) {
    try {
      antiPatterns = JSON.parse(row.anti_patterns);
    } catch {
      return true;
    }
  }
  if (!stringArraysEqual(antiPatterns, DEFAULT_SELF_PROFILE_SEED.antiPatterns)) {
    return true;
  }

  return false;
}

function extractSimulationPreview(
  mode: SimulationMode,
  rawInputContext: string | undefined,
  fallbackGoal: string
): string {
  const safeGoal = fallbackGoal.trim();
  if (mode === "sandbox") {
    if (rawInputContext) {
      const parsed = parseSandboxInputContext(rawInputContext);
      const draft = parsed.draftMessage.trim();
      const ctx = parsed.chatContext.trim();
      if (draft) return truncateOverviewSummary(draft, 80);
      if (ctx) return truncateOverviewSummary(ctx, 80);
    }
    return truncateOverviewSummary(safeGoal || "发前草稿排雷推演", 80);
  }
  if (safeGoal) return truncateOverviewSummary(safeGoal, 80);
  if (rawInputContext) {
    const trimmed = rawInputContext.trim();
    if (trimmed) return truncateOverviewSummary(trimmed, 80);
  }
  return mode === "postmortem" ? "对话复盘分析" : "实战回复参谋";
}

export function getWorkspaceOverview(aiOverride?: AiRuntimeStatus): WorkspaceOverview {
  const db = getDb();
  const now = Date.now();
  const sevenDaysAgo = now - SEVEN_DAYS_MS;
  const ai = aiOverride ?? getAiStatus();

  const selfRow = (db
    .prepare("SELECT * FROM self_profiles WHERE id = 'default' LIMIT 1")
    .get() ??
    db.prepare("SELECT * FROM self_profiles LIMIT 1").get()) as
    | Record<string, unknown>
    | undefined;
  const selfProfileId = selfRow ? String(selfRow.id) : "default";
  const selfLifeProfile = parseSelfLifeProfileColumn(selfRow?.life_profile);

  const statsRow = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM contacts) AS contacts_count,
        (SELECT COUNT(*) FROM simulations) AS simulations_total,
        (SELECT COUNT(*) FROM simulations WHERE created_at >= ?) AS simulations_last_7_days,
        (SELECT COUNT(*) FROM profile_change_proposals WHERE status = 'pending') AS pending_proposals_count,
        (SELECT COUNT(*) FROM contact_traits WHERE status = 'verified') AS traits_verified_count,
        (SELECT COUNT(*) FROM contact_traits WHERE status = 'hypothesis') AS traits_hypothesis_count,
        (SELECT COUNT(*) FROM memory_facts WHERE is_active = 1) AS memory_facts_active_count,
        (SELECT COUNT(*) FROM episodic_lessons) AS episodic_lessons_count,
        (SELECT COUNT(*) FROM chat_sessions) AS chat_sessions_count,
        (SELECT COUNT(*) FROM self_style_samples) AS style_samples_count,
        (SELECT COUNT(*) FROM self_style_samples WHERE profile_id = ?) AS self_style_sample_count,
        (SELECT COUNT(*) FROM social_snapshots WHERE owner_type = 'self' AND self_profile_id = ?) AS self_social_snapshot_count`
    )
    .get(sevenDaysAgo, selfProfileId, selfProfileId) as Record<string, unknown>;

  const contactsCount = Number(statsRow?.contacts_count ?? 0);
  const simulationsTotal = Number(statsRow?.simulations_total ?? 0);
  const selfStyleSampleCount = Number(statsRow?.self_style_sample_count ?? 0);
  const selfSocialSnapshotCount = Number(statsRow?.self_social_snapshot_count ?? 0);

  const selfProfileCustomized = Boolean(
    selfStyleSampleCount > 0 ||
      selfSocialSnapshotCount > 0 ||
      hasSelfLifeProfileContent(selfLifeProfile) ||
      (selfRow && isSelfProfileSeedDeviated(selfRow))
  );

  const pendingProposalRows = db
    .prepare(
      `SELECT
        p.id,
        p.contact_id,
        c.nickname AS contact_nickname,
        c.relationship_stage,
        p.action,
        p.proposed_payload,
        p.reasoning,
        p.created_at
      FROM profile_change_proposals p
      JOIN contacts c ON c.id = p.contact_id
      WHERE p.status = 'pending'
      ORDER BY p.created_at DESC
      LIMIT 5`
    )
    .all() as Record<string, unknown>[];

  const pendingProposals: OverviewPendingProposal[] = pendingProposalRows.map((row) => {
    const rawTraitKey = extractTraitKeyFromPayload(row.proposed_payload);
    return {
      id: String(row.id),
      contactId: String(row.contact_id),
      contactNickname: String(row.contact_nickname),
      relationshipStage: String(row.relationship_stage) as RelationshipStage,
      action: String(row.action) as ProposalAction,
      traitKey: rawTraitKey ? truncateOverviewSummary(rawTraitKey, 60) : null,
      reasoning: truncateOverviewSummary(String(row.reasoning ?? ""), 120),
      createdAt: Number(row.created_at),
    };
  });

  const recentContactRows = db
    .prepare(
      `SELECT
        c.id,
        c.nickname,
        c.relationship_stage,
        c.updated_at,
        (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
        (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
        (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status IN ('hypothesis', 'verified')) AS traits_count,
        MAX(
          c.updated_at,
          COALESCE((SELECT MAX(sim.created_at) FROM simulations sim WHERE sim.contact_id = c.id), 0),
          COALESCE((SELECT MAX(cs.created_at) FROM chat_sessions cs WHERE cs.contact_id = c.id), 0)
        ) AS last_activity_at
      FROM contacts c
      ORDER BY last_activity_at DESC, c.updated_at DESC
      LIMIT 6`
    )
    .all() as Record<string, unknown>[];

  const recentContacts: OverviewContactSummary[] = recentContactRows.map((row) => ({
    id: String(row.id),
    nickname: String(row.nickname),
    relationshipStage: String(row.relationship_stage) as RelationshipStage,
    pendingProposalsCount: Number(row.pending_proposals_count ?? 0),
    sessionsCount: Number(row.sessions_count ?? 0),
    traitsCount: Number(row.traits_count ?? 0),
    lastActivityAt: Number(row.last_activity_at ?? row.updated_at),
  }));

  const activityRows = db
    .prepare(
      `SELECT * FROM (
        SELECT * FROM (
          SELECT
            s.id AS id,
            'simulation' AS kind,
            'contact' AS owner_type,
            s.contact_id AS contact_id,
            c.nickname AS contact_nickname,
            s.mode AS subtype,
            COALESCE(s.user_goal, '') AS preview,
            s.mode AS meta,
            s.created_at AS created_at
          FROM simulations s
          JOIN contacts c ON c.id = s.contact_id
          ORDER BY s.created_at DESC
          LIMIT 12
        )
        UNION ALL
        SELECT * FROM (
          SELECT
            cs.id AS id,
            'chat_session' AS kind,
            'contact' AS owner_type,
            cs.contact_id AS contact_id,
            c.nickname AS contact_nickname,
            cs.source AS subtype,
            COALESCE(NULLIF(TRIM(cs.summary), ''), NULLIF(TRIM(cs.title), ''), '') AS preview,
            cs.source AS meta,
            cs.created_at AS created_at
          FROM chat_sessions cs
          JOIN contacts c ON c.id = cs.contact_id
          ORDER BY cs.created_at DESC
          LIMIT 12
        )
        UNION ALL
        SELECT * FROM (
          SELECT
            p.id AS id,
            'proposal' AS kind,
            'contact' AS owner_type,
            p.contact_id AS contact_id,
            c.nickname AS contact_nickname,
            p.status AS subtype,
            p.reasoning AS preview,
            p.action AS meta,
            p.created_at AS created_at
          FROM profile_change_proposals p
          JOIN contacts c ON c.id = p.contact_id
          ORDER BY p.created_at DESC
          LIMIT 12
        )
        UNION ALL
        SELECT * FROM (
          SELECT
            sn.id AS id,
            'social_snapshot' AS kind,
            sn.owner_type AS owner_type,
            sn.contact_id AS contact_id,
            c.nickname AS contact_nickname,
            sn.status AS subtype,
            '' AS preview,
            sn.platform AS meta,
            sn.created_at AS created_at
          FROM social_snapshots sn
          LEFT JOIN contacts c ON c.id = sn.contact_id
          ORDER BY sn.created_at DESC
          LIMIT 12
        )
      )
      ORDER BY created_at DESC
      LIMIT 12`
    )
    .all() as Record<string, unknown>[];

  const simulationIds = activityRows
    .filter((row) => String(row.kind) === "simulation")
    .map((row) => String(row.id));

  const simulationContextMap = new Map<string, { mode: SimulationMode; inputContext: string }>();
  if (simulationIds.length > 0) {
    const placeholders = simulationIds.map(() => "?").join(", ");
    const simRows = db
      .prepare(
        `SELECT id, mode, input_context FROM simulations WHERE id IN (${placeholders})`
      )
      .all(...simulationIds) as Array<{
      id: string;
      mode: string;
      input_context: string;
    }>;
    for (const sim of simRows) {
      simulationContextMap.set(String(sim.id), {
        mode: String(sim.mode) as SimulationMode,
        inputContext: String(sim.input_context ?? ""),
      });
    }
  }

  const recentActivities: OverviewActivityItem[] = activityRows.map((row) => {
    const id = String(row.id);
    const kind = String(row.kind) as OverviewActivityKind;
    const ownerType: "contact" | "self" =
      String(row.owner_type) === "self" ? "self" : "contact";
    const contactId =
      ownerType === "self" || row.contact_id == null ? null : String(row.contact_id);
    const contactNickname =
      ownerType === "self" || row.contact_nickname == null
        ? null
        : String(row.contact_nickname);
    const subtype = String(row.subtype ?? "");
    const rawPreview = String(row.preview ?? "");
    const rawMeta = String(row.meta ?? "");
    const createdAt = Number(row.created_at);

    if (kind === "simulation") {
      const simDetail = simulationContextMap.get(id);
      const mode = (simDetail?.mode ?? subtype) as SimulationMode;
      const title = OVERVIEW_SIMULATION_TITLES[mode] ?? "策略推演";
      const summary = extractSimulationPreview(mode, simDetail?.inputContext, rawPreview);
      return {
        id,
        kind,
        ownerType,
        contactId,
        contactNickname,
        title,
        summary,
        meta: mode,
        createdAt,
      };
    }

    if (kind === "chat_session") {
      const sourceLabel = OVERVIEW_CHAT_SOURCE_LABELS[subtype] ?? subtype;
      const summary = truncateOverviewSummary(
        rawPreview || (sourceLabel ? `通过${sourceLabel}新增对话记录` : "已导入对话记录"),
        80
      );
      return {
        id,
        kind,
        ownerType,
        contactId,
        contactNickname,
        title: "导入聊天记录",
        summary,
        meta: rawMeta || undefined,
        createdAt,
      };
    }

    if (kind === "proposal") {
      const title =
        subtype === "accepted"
          ? "画像更新已采纳"
          : subtype === "rejected"
            ? "画像更新已忽略"
            : "待确认画像更新";
      return {
        id,
        kind,
        ownerType,
        contactId,
        contactNickname,
        title,
        summary: truncateOverviewSummary(rawPreview || "检测到新的画像变更建议", 80),
        meta: rawMeta || undefined,
        createdAt,
      };
    }

    const platformLabel =
      OVERVIEW_PLATFORM_LABELS[rawMeta as SocialPlatform] ?? (rawMeta || "社交平台");
    const statusLabel = OVERVIEW_SNAPSHOT_STATUS_LABELS[subtype] ?? "主页快照已更新";
    const ownerLabel = ownerType === "self" ? "自身" : "对方";
    return {
      id,
      kind,
      ownerType,
      contactId,
      contactNickname,
      title: "主页采集完成",
      summary: truncateOverviewSummary(`${ownerLabel}${platformLabel}${statusLabel}`, 80),
      meta: platformLabel,
      createdAt,
    };
  });

  return {
    stats: {
      contactsCount,
      simulationsTotal,
      simulationsLast7Days: Number(statsRow?.simulations_last_7_days ?? 0),
      pendingProposalsCount: Number(statsRow?.pending_proposals_count ?? 0),
      traitsVerifiedCount: Number(statsRow?.traits_verified_count ?? 0),
      traitsHypothesisCount: Number(statsRow?.traits_hypothesis_count ?? 0),
      memoryFactsActiveCount: Number(statsRow?.memory_facts_active_count ?? 0),
      episodicLessonsCount: Number(statsRow?.episodic_lessons_count ?? 0),
      chatSessionsCount: Number(statsRow?.chat_sessions_count ?? 0),
      styleSamplesCount: Number(statsRow?.style_samples_count ?? 0),
    },
    readiness: {
      aiConfigured: ai.deepseekConfigured,
      visionConfigured: ai.visionConfigured,
      selfProfileCustomized,
      selfStyleSampleCount,
      selfSocialSnapshotCount,
      hasContacts: contactsCount > 0,
      hasSimulation: simulationsTotal > 0,
    },
    ai,
    pendingProposals,
    recentContacts,
    recentActivities,
    generatedAt: now,
  };
}
