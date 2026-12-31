import { z } from "zod";
import {
  getDefaultDbAdapter,
  getDefaultMediaStoreAdapter,
  type DbAdapter,
} from "./adapter";
import { DEFAULT_SELF_PROFILE_SEED } from "./schema-sql";
import { getAiStatus } from "@/lib/ai/client";
import { getComplianceStatusSummary } from "@/lib/compliance";
import { base64ToBytes, newEntityId } from "@/lib/bytes";
import { isAllowedPlatformUrl } from "@/lib/social/url-client";
import {
  normalizeLessonRuleFingerprint,
  parseSandboxInputContext,
} from "@/lib/simulation-utils";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  AgentConversationRecord,
  AgentConversationSummary,
  AgentMessageAttachment,
  AgentMessageRole,
  AgentMessageStatus,
  AgentMessageStoredRecord,
  AiRuntimeStatus,
  AppSettingsSnapshot,
  CachedSocialArchiveBatchDigest,
  CachedSocialItemVisualInsight,
  ChatMessageRecord,
  ChatSessionRecord,
  CoachSimulationOutput,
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
  RuntimeInfo,
  SandboxSimulationOutput,
  SelfLifeProfile,
  SelfProfileRecord,
  SimulationFeedback,
  SimulationMode,
  SimulationOutput,
  SimulationRecord,
  SocialArchiveDigestCache,
  SocialArchiveDigestStats,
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
  return newEntityId(prefix);
}

function getDbAdapter(): DbAdapter {
  return getDefaultDbAdapter();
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

async function getSelfProfileWithDb(
  db: DbAdapter,
  profileId = "default"
): Promise<SelfProfileRecord> {
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM self_profiles WHERE id = ?",
    [profileId]
  );

  if (!row) {
    const fallback = await db.get<Record<string, unknown>>(
      "SELECT * FROM self_profiles LIMIT 1"
    );
    if (!fallback) {
      return {
        id: DEFAULT_SELF_PROFILE_SEED.id,
        name: DEFAULT_SELF_PROFILE_SEED.name,
        surfaceStyle: {
          ...DEFAULT_SELF_PROFILE_SEED.surfaceStyle,
          catchphrases: [...DEFAULT_SELF_PROFILE_SEED.surfaceStyle.catchphrases],
        },
        corePersona: { ...DEFAULT_SELF_PROFILE_SEED.corePersona },
        antiPatterns: [...DEFAULT_SELF_PROFILE_SEED.antiPatterns],
        lifeProfile: normalizeSelfLifeProfile(null),
        updatedAt: Date.now(),
      };
    }
    return mapSelfProfile(fallback);
  }
  return mapSelfProfile(row);
}

export async function getSelfProfile(
  profileId = "default"
): Promise<SelfProfileRecord> {
  return getSelfProfileWithDb(getDbAdapter(), profileId);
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

export async function applySelfProfileWithDb(
  db: DbAdapter,
  input: {
    id?: string;
    name: string;
    surfaceStyle: SurfaceStyle;
    corePersona: CorePersona;
    antiPatterns: string[];
    lifeProfile?: SelfLifeProfile;
  }
): Promise<SelfProfileRecord> {
  const id = input.id || "default";
  const now = Date.now();
  let resolvedLifeProfile: SelfLifeProfile;
  if (input.lifeProfile !== undefined) {
    resolvedLifeProfile = normalizeSelfLifeProfile(input.lifeProfile);
  } else {
    const existingRow = await db.get<{ life_profile?: string | null }>(
      "SELECT life_profile FROM self_profiles WHERE id = ?",
      [id]
    );
    resolvedLifeProfile = parseSelfLifeProfileColumn(existingRow?.life_profile);
  }

  await db.run(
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
      id,
      input.name,
      JSON.stringify(input.surfaceStyle),
      JSON.stringify(input.corePersona),
      JSON.stringify(input.antiPatterns),
      JSON.stringify(resolvedLifeProfile),
      now,
    ]
  );
  return getSelfProfileWithDb(db, id);
}

export async function upsertSelfProfile(input: {
  id?: string;
  name: string;
  surfaceStyle: SurfaceStyle;
  corePersona: CorePersona;
  antiPatterns: string[];
  lifeProfile?: SelfLifeProfile;
}): Promise<SelfProfileRecord> {
  return applySelfProfileWithDb(getDbAdapter(), input);
}

// ==========================================
// 1b. App Settings (SQLite-backed)
// ==========================================

const SOCIAL_MEDIA_ANALYSIS_SETTINGS_KEY = "social_media_analysis";
const UI_PREFERENCES_SETTINGS_KEY = "ui_preferences";

export interface UiPreferences {
  debugMode: boolean;
  lastBackupExportAt: string | null;
}

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  debugMode: false,
  lastBackupExportAt: null,
};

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
    socialMediaAnalysis: SocialMediaAnalysisSettingsSchema.partial().strict().optional(),
    debugMode: z.boolean().optional(),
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

export async function getSocialMediaAnalysisSettings(): Promise<{
  settings: SocialMediaAnalysisSettings;
  updatedAt: number | null;
}> {
  const db = getDbAdapter();
  const row = await db.get<{ value_json: string; updated_at: number }>(
    "SELECT value_json, updated_at FROM app_settings WHERE key = ?",
    [SOCIAL_MEDIA_ANALYSIS_SETTINGS_KEY]
  );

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

export async function updateSocialMediaAnalysisSettings(
  patch: Partial<SocialMediaAnalysisSettings>
): Promise<{ settings: SocialMediaAnalysisSettings; updatedAt: number }> {
  const db = getDbAdapter();
  const current = (await getSocialMediaAnalysisSettings()).settings;
  const validatedPatch = SocialMediaAnalysisSettingsSchema.partial().strict().parse(patch);
  const next = SocialMediaAnalysisSettingsSchema.parse({
    ...current,
    ...validatedPatch,
  });
  const now = Date.now();
  await db.run(
    `INSERT INTO app_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`,
    [SOCIAL_MEDIA_ANALYSIS_SETTINGS_KEY, JSON.stringify(next), now]
  );
  return { settings: next, updatedAt: now };
}

export async function getUiPreferences(): Promise<UiPreferences> {
  const db = getDbAdapter();
  const row = await db.get<{ value_json: string; updated_at: number }>(
    "SELECT value_json, updated_at FROM app_settings WHERE key = ?",
    [UI_PREFERENCES_SETTINGS_KEY]
  );

  if (!row) {
    return { ...DEFAULT_UI_PREFERENCES };
  }

  try {
    const parsed = JSON.parse(String(row.value_json)) as Record<string, unknown>;
    return {
      debugMode:
        typeof parsed?.debugMode === "boolean"
          ? parsed.debugMode
          : DEFAULT_UI_PREFERENCES.debugMode,
      lastBackupExportAt:
        typeof parsed?.lastBackupExportAt === "string" && parsed.lastBackupExportAt.trim()
          ? parsed.lastBackupExportAt
          : null,
    };
  } catch {
    return { ...DEFAULT_UI_PREFERENCES };
  }
}

export async function updateUiPreferences(patch: {
  debugMode?: boolean;
  lastBackupExportAt?: string | null;
}): Promise<UiPreferences> {
  const db = getDbAdapter();
  const current = await getUiPreferences();
  const next: UiPreferences = {
    debugMode:
      typeof patch.debugMode === "boolean" ? patch.debugMode : current.debugMode,
    lastBackupExportAt:
      patch.lastBackupExportAt !== undefined
        ? patch.lastBackupExportAt
        : current.lastBackupExportAt,
  };
  const now = Date.now();
  await db.run(
    `INSERT INTO app_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`,
    [UI_PREFERENCES_SETTINGS_KEY, JSON.stringify(next), now]
  );
  return next;
}

export async function getAppSettingsSnapshot(
  runtime?: RuntimeInfo
): Promise<AppSettingsSnapshot> {
  const { settings, updatedAt } = await getSocialMediaAnalysisSettings();
  const { debugMode, lastBackupExportAt } = await getUiPreferences();
  const aiStatus = getAiStatus();
  const compliance = await getComplianceStatusSummary();
  return {
    socialMediaAnalysis: settings,
    debugMode,
    lastBackupExportAt,
    defaults: DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS,
    aiVisionAvailable: aiStatus.visionConfigured,
    visionModel: aiStatus.visionModel,
    updatedAt,
    ...(runtime ? { runtime } : {}),
    compliance,
  };
}

export async function listStyleSamples(
  profileId = "default"
): Promise<StyleSampleRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    "SELECT * FROM self_style_samples WHERE profile_id = ? ORDER BY created_at DESC",
    [profileId]
  );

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

export async function createStyleSampleWithDb(
  db: DbAdapter,
  input: {
    profileId?: string;
    scenarioTag: string;
    contextPrompt: string;
    myActualReply: string;
    whyItWorks?: string;
  }
): Promise<StyleSampleRecord> {
  const id = newId("smp");
  const now = Date.now();
  const profileId = input.profileId || "default";
  await db.run(
    `INSERT INTO self_style_samples (id, profile_id, scenario_tag, context_prompt, my_actual_reply, why_it_works, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      profileId,
      input.scenarioTag,
      input.contextPrompt,
      input.myActualReply,
      input.whyItWorks || null,
      now,
    ]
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

export async function createStyleSample(input: {
  profileId?: string;
  scenarioTag: string;
  contextPrompt: string;
  myActualReply: string;
  whyItWorks?: string;
}): Promise<StyleSampleRecord> {
  return createStyleSampleWithDb(getDbAdapter(), input);
}

export async function deleteStyleSample(id: string): Promise<void> {
  const db = getDbAdapter();
  await db.run("DELETE FROM self_style_samples WHERE id = ?", [id]);
}

// ==========================================
// 2. Contacts & Atomic Traits
// ==========================================

export async function listContacts(): Promise<ContactRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
       (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
       (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status IN ('hypothesis', 'verified')) AS traits_count
     FROM contacts c
     ORDER BY c.updated_at DESC`
  );

  return rows.map(mapContact);
}

export async function getContactById(id: string): Promise<ContactRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
       (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
       (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status IN ('hypothesis', 'verified')) AS traits_count
     FROM contacts c
     WHERE c.id = ?`,
    [id]
  );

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

export async function createContact(input: {
  nickname: string;
  relationshipStage?: RelationshipStage;
  currentGoal?: string;
  summaryNote?: string;
}): Promise<ContactRecord> {
  const db = getDbAdapter();
  const id = newId("cnt");
  const now = Date.now();
  await db.run(
    `INSERT INTO contacts (id, nickname, relationship_stage, current_goal, summary_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.nickname.trim(),
      input.relationshipStage || "initial",
      input.currentGoal?.trim() || null,
      input.summaryNote?.trim() || null,
      now,
      now,
    ]
  );
  const created = await getContactById(id);
  return created!;
}

export async function updateContact(
  id: string,
  patch: Partial<{
    nickname: string;
    relationshipStage: RelationshipStage;
    currentGoal: string | null;
    summaryNote: string | null;
  }>
): Promise<ContactRecord | null> {
  const existing = await getContactById(id);
  if (!existing) return null;
  const db = getDbAdapter();
  const now = Date.now();
  await db.run(
    `UPDATE contacts
     SET nickname = ?, relationship_stage = ?, current_goal = ?, summary_note = ?, updated_at = ?
     WHERE id = ?`,
    [
      patch.nickname !== undefined ? patch.nickname.trim() : existing.nickname,
      patch.relationshipStage ?? existing.relationshipStage,
      patch.currentGoal !== undefined ? patch.currentGoal : existing.currentGoal,
      patch.summaryNote !== undefined ? patch.summaryNote : existing.summaryNote,
      now,
      id,
    ]
  );
  return getContactById(id);
}

export async function deleteContactWithDb(
  db: DbAdapter,
  id: string
): Promise<boolean> {
  const res = await db.run("DELETE FROM contacts WHERE id = ?", [id]);
  return Number(res.changes ?? 0) > 0;
}

export async function deleteContact(id: string): Promise<void> {
  await deleteContactWithDb(getDbAdapter(), id);
}

export async function getContactDeletionImpact(contactId: string): Promise<{
  traits: number;
  sessions: number;
  facts: number;
  lessons: number;
  proposals: number;
  simulations: number;
  socialSnapshots: number;
}> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    `SELECT
      (SELECT COUNT(*) FROM contact_traits WHERE contact_id = ?) AS traits,
      (SELECT COUNT(*) FROM chat_sessions WHERE contact_id = ?) AS sessions,
      (SELECT COUNT(*) FROM memory_facts WHERE contact_id = ?) AS facts,
      (SELECT COUNT(*) FROM episodic_lessons WHERE contact_id = ?) AS lessons,
      (SELECT COUNT(*) FROM profile_change_proposals WHERE contact_id = ?) AS proposals,
      (SELECT COUNT(*) FROM simulations WHERE contact_id = ?) AS simulations,
      (SELECT COUNT(*) FROM social_snapshots WHERE owner_type = 'contact' AND contact_id = ?) AS social_snapshots`,
    [contactId, contactId, contactId, contactId, contactId, contactId, contactId]
  );
  return {
    traits: Number(row?.traits ?? 0),
    sessions: Number(row?.sessions ?? 0),
    facts: Number(row?.facts ?? 0),
    lessons: Number(row?.lessons ?? 0),
    proposals: Number(row?.proposals ?? 0),
    simulations: Number(row?.simulations ?? 0),
    socialSnapshots: Number(row?.social_snapshots ?? 0),
  };
}

export async function listContactTraits(
  contactId: string
): Promise<ContactTraitRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM contact_traits
     WHERE contact_id = ?
     ORDER BY
       CASE status WHEN 'verified' THEN 1 WHEN 'hypothesis' THEN 2 WHEN 'contradicted' THEN 3 ELSE 4 END,
       CASE confidence WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
       updated_at DESC`,
    [contactId]
  );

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

async function createContactTraitWithDb(
  db: DbAdapter,
  input: {
    contactId: string;
    category: TraitCategory;
    traitKey: string;
    traitValue: string;
    sourceType: TraitSourceType;
    confidence: ConfidenceLevel;
    status: TraitStatus;
    evidenceRef?: string | null;
    supersedesTraitId?: string | null;
  }
): Promise<ContactTraitRecord> {
  const id = newId("trt");
  const now = Date.now();
  await db.run(
    `INSERT INTO contact_traits
     (id, contact_id, category, trait_key, trait_value, source_type, confidence, status, evidence_ref, supersedes_trait_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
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
      now,
    ]
  );
  await db.run("UPDATE contacts SET updated_at = ? WHERE id = ?", [
    now,
    input.contactId,
  ]);
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM contact_traits WHERE id = ?",
    [id]
  );
  return mapTrait(row!);
}

export async function createContactTrait(input: {
  contactId: string;
  category: TraitCategory;
  traitKey: string;
  traitValue: string;
  sourceType: TraitSourceType;
  confidence: ConfidenceLevel;
  status: TraitStatus;
  evidenceRef?: string | null;
  supersedesTraitId?: string | null;
}): Promise<ContactTraitRecord> {
  return createContactTraitWithDb(getDbAdapter(), input);
}

async function updateContactTraitWithDb(
  db: DbAdapter,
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
): Promise<ContactTraitRecord | null> {
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM contact_traits WHERE id = ?",
    [id]
  );
  if (!row) return null;
  const existing = mapTrait(row);
  const now = Date.now();
  await db.run(
    `UPDATE contact_traits
     SET category = ?, trait_key = ?, trait_value = ?, confidence = ?, status = ?, source_type = ?, evidence_ref = ?, updated_at = ?
     WHERE id = ?`,
    [
      patch.category ?? existing.category,
      patch.traitKey ?? existing.traitKey,
      patch.traitValue ?? existing.traitValue,
      patch.confidence ?? existing.confidence,
      patch.status ?? existing.status,
      patch.sourceType ?? existing.sourceType,
      patch.evidenceRef !== undefined ? patch.evidenceRef : existing.evidenceRef,
      now,
      id,
    ]
  );
  const updated = await db.get<Record<string, unknown>>(
    "SELECT * FROM contact_traits WHERE id = ?",
    [id]
  );
  return mapTrait(updated!);
}

export async function getContactTraitById(
  id: string
): Promise<ContactTraitRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM contact_traits WHERE id = ?",
    [id]
  );
  return row ? mapTrait(row) : null;
}

export async function updateContactTraitForContact(
  contactId: string,
  traitId: string,
  patch: Partial<{
    category: TraitCategory;
    traitKey: string;
    traitValue: string;
    confidence: ConfidenceLevel;
    status: TraitStatus;
    sourceType: TraitSourceType;
    evidenceRef: string | null;
  }>
): Promise<ContactTraitRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM contact_traits WHERE id = ? AND contact_id = ?",
    [traitId, contactId]
  );
  if (!row) return null;
  const existing = mapTrait(row);
  const now = Date.now();
  await db.run(
    `UPDATE contact_traits
     SET category = ?, trait_key = ?, trait_value = ?, confidence = ?, status = ?, source_type = ?, evidence_ref = ?, updated_at = ?
     WHERE id = ? AND contact_id = ?`,
    [
      patch.category ?? existing.category,
      patch.traitKey ?? existing.traitKey,
      patch.traitValue ?? existing.traitValue,
      patch.confidence ?? existing.confidence,
      patch.status ?? existing.status,
      patch.sourceType ?? existing.sourceType,
      patch.evidenceRef !== undefined ? patch.evidenceRef : existing.evidenceRef,
      now,
      traitId,
      contactId,
    ]
  );
  const updated = await db.get<Record<string, unknown>>(
    "SELECT * FROM contact_traits WHERE id = ? AND contact_id = ?",
    [traitId, contactId]
  );
  return updated ? mapTrait(updated) : null;
}

export async function updateContactTrait(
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
): Promise<ContactTraitRecord | null> {
  return updateContactTraitWithDb(getDbAdapter(), id, patch);
}

export async function deleteContactTraitForContact(
  contactId: string,
  traitId: string
): Promise<boolean> {
  const db = getDbAdapter();
  const res = await db.run(
    "DELETE FROM contact_traits WHERE id = ? AND contact_id = ?",
    [traitId, contactId]
  );
  return Number(res.changes ?? 0) > 0;
}

export async function deleteContactTrait(id: string): Promise<void> {
  const db = getDbAdapter();
  await db.run("DELETE FROM contact_traits WHERE id = ?", [id]);
}

// ==========================================
// 3. Profile Change Proposals (Human-in-the-loop Diff)
// ==========================================

export async function listProposals(
  contactId: string,
  status: "pending" | "all" = "pending"
): Promise<ProfileChangeProposalRecord[]> {
  const db = getDbAdapter();
  const sql =
    status === "pending"
      ? "SELECT * FROM profile_change_proposals WHERE contact_id = ? AND status = 'pending' ORDER BY created_at DESC"
      : "SELECT * FROM profile_change_proposals WHERE contact_id = ? ORDER BY created_at DESC";
  const rows = await db.all<Record<string, unknown>>(sql, [contactId]);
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

export async function createProposal(input: {
  contactId: string;
  sourceSessionId?: string | null;
  action: "add" | "verify" | "override" | "contradict";
  targetTraitId?: string | null;
  proposedPayload: ProposalPayload;
  reasoning: string;
}): Promise<ProfileChangeProposalRecord> {
  const db = getDbAdapter();
  const id = newId("prp");
  const now = Date.now();
  await db.run(
    `INSERT INTO profile_change_proposals
     (id, contact_id, source_session_id, action, target_trait_id, proposed_payload, reasoning, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [
      id,
      input.contactId,
      input.sourceSessionId || null,
      input.action,
      input.targetTraitId || null,
      JSON.stringify(input.proposedPayload),
      input.reasoning,
      now,
    ]
  );
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM profile_change_proposals WHERE id = ?",
    [id]
  );
  return mapProposal(row!);
}

export async function getProposalById(
  id: string
): Promise<ProfileChangeProposalRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM profile_change_proposals WHERE id = ?",
    [id]
  );
  return row ? mapProposal(row) : null;
}

export async function resolveProposal(
  proposalId: string,
  decision: "accepted" | "rejected"
): Promise<ProfileChangeProposalRecord | null> {
  const db = getDbAdapter();
  return db.transaction(async (tx) => {
    const row = await tx.get<Record<string, unknown>>(
      "SELECT * FROM profile_change_proposals WHERE id = ?",
      [proposalId]
    );
    if (!row) return null;

    const proposal = mapProposal(row);
    if (proposal.status !== "pending") return proposal;

    if (decision === "accepted") {
      const payload = proposal.proposedPayload;
      const evidenceRef = JSON.stringify({
        sessionId: proposal.sourceSessionId,
        snippet: payload.evidenceSnippet || proposal.reasoning,
      });

      if (proposal.action === "add") {
        await createContactTraitWithDb(tx, {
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
        await updateContactTraitWithDb(tx, proposal.targetTraitId, {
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
        await updateContactTraitWithDb(tx, proposal.targetTraitId, {
          status: "contradicted",
        });
        if (proposal.action === "override") {
          await createContactTraitWithDb(tx, {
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

    await tx.run(
      "UPDATE profile_change_proposals SET status = ? WHERE id = ?",
      [decision, proposalId]
    );

    const updated = await tx.get<Record<string, unknown>>(
      "SELECT * FROM profile_change_proposals WHERE id = ?",
      [proposalId]
    );
    return mapProposal(updated!);
  });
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

function getExtFromPath(filePath: string): string {
  const clean = filePath.split("?")[0]?.split("#")[0] || "";
  const idx = clean.lastIndexOf(".");
  return idx >= 0 ? clean.slice(idx).toLowerCase() : "";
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

export async function saveMediaAssetBuffer(input: {
  contactId?: string | null;
  assetType: MediaAssetRecord["assetType"];
  buffer: Uint8Array;
  mimeType: string;
  extractedSummary?: string;
}): Promise<MediaAssetRecord> {
  const db = getDbAdapter();
  const mediaStore = getDefaultMediaStoreAdapter();
  const normalizedMime = input.mimeType.split(";")[0]?.trim().toLowerCase() || "";
  const ext = ALLOWED_IMAGE_MIME_TO_EXT[normalizedMime];
  if (!ext) {
    throw new Error(`Unsupported media asset mimeType: ${input.mimeType}`);
  }
  const saved = await mediaStore.saveBuffer({
    buffer: input.buffer,
    mimeType: normalizedMime,
    ext,
  });

  const id = newId("img");
  const now = Date.now();
  const vlmRawJson = input.extractedSummary ?? null;
  await db.run(
    `INSERT INTO media_assets (id, contact_id, asset_type, file_path, sha256, vlm_raw_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.contactId || null,
      input.assetType,
      saved.filePath,
      saved.sha256,
      vlmRawJson,
      now,
    ]
  );

  return {
    id,
    contactId: input.contactId || null,
    assetType: input.assetType,
    filePath: saved.filePath,
    sha256: saved.sha256,
    vlmRawJson,
    createdAt: now,
  };
}

export async function saveMediaAsset(input: {
  contactId?: string | null;
  assetType: MediaAssetRecord["assetType"];
  dataUrl: string;
  vlmRawJson?: string | null;
}): Promise<MediaAssetRecord> {
  const db = getDbAdapter();
  const mediaStore = getDefaultMediaStoreAdapter();
  const match = input.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  const rawMime = match ? match[1].toLowerCase() : "image/png";
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const ext = mimeType.split("/")[1].replace("jpeg", "jpg");
  const base64Body = match ? match[2] : input.dataUrl;
  const bytes = base64ToBytes(base64Body);
  const saved = await mediaStore.saveBuffer({
    buffer: bytes,
    mimeType,
    ext,
  });

  const id = newId("img");
  const now = Date.now();
  await db.run(
    `INSERT INTO media_assets (id, contact_id, asset_type, file_path, sha256, vlm_raw_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.contactId || null,
      input.assetType,
      saved.filePath,
      saved.sha256,
      input.vlmRawJson || null,
      now,
    ]
  );

  return {
    id,
    contactId: input.contactId || null,
    assetType: input.assetType,
    filePath: saved.filePath,
    sha256: saved.sha256,
    vlmRawJson: input.vlmRawJson || null,
    createdAt: now,
  };
}

export async function getMediaAssetById(
  assetId: string
): Promise<MediaAssetRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM media_assets WHERE id = ?",
    [assetId]
  );
  return row ? mapMediaAsset(row) : null;
}

export async function getMediaAssetsByIds(
  ids: string[]
): Promise<MediaAssetRecord[]> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return [];
  const db = getDbAdapter();
  const placeholders = uniqueIds.map(() => "?").join(", ");
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM media_assets WHERE id IN (${placeholders})`,
    uniqueIds
  );
  const byId = new Map<string, MediaAssetRecord>();
  for (const row of rows) {
    const asset = mapMediaAsset(row);
    byId.set(asset.id, asset);
  }
  return uniqueIds
    .map((id) => byId.get(id))
    .filter((a): a is MediaAssetRecord => Boolean(a));
}

export async function updateMediaAssetVlmRaw(
  id: string,
  vlmRawJson: string
): Promise<void> {
  const db = getDbAdapter();
  await db.run("UPDATE media_assets SET vlm_raw_json = ? WHERE id = ?", [
    vlmRawJson,
    id,
  ]);
}

export async function readMediaAssetAsDataUrl(
  assetId: string
): Promise<string | null> {
  const asset = await getMediaAssetById(assetId);
  if (!asset) return null;
  const ext = getExtFromPath(asset.filePath);
  const mime = EXT_TO_IMAGE_MIME[ext];
  if (!mime) return null;
  try {
    return await getDefaultMediaStoreAdapter().readAsDataUrl(asset.filePath, mime);
  } catch {
    return null;
  }
}

// ==========================================
// 5. Chat Sessions & Messages
// ==========================================

export async function createChatSessionWithMessages(input: {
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
}): Promise<{ session: ChatSessionRecord; messages: ChatMessageRecord[] }> {
  const db = getDbAdapter();
  const sessionId = newId("ses");
  const now = Date.now();

  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO chat_sessions
       (id, contact_id, source, title, summary, mood_arc, occurred_at, extraction_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [
        sessionId,
        input.contactId,
        input.source,
        input.title || null,
        input.summary || null,
        input.moodArc || null,
        input.occurredAt || now,
        now,
      ]
    );

    const savedMessages: ChatMessageRecord[] = [];
    for (let idx = 0; idx < input.messages.length; idx++) {
      const m = input.messages[idx];
      const msgId = newId("msg");
      const msgType = m.msgType || "text";
      await tx.run(
        `INSERT INTO chat_messages
         (id, session_id, contact_id, sender, msg_type, content, quoted_content, seq_order, sent_at_label)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          msgId,
          sessionId,
          input.contactId,
          m.sender,
          msgType,
          m.content,
          m.quotedContent || null,
          idx + 1,
          m.sentAtLabel || null,
        ]
      );
      savedMessages.push({
        id: msgId,
        sessionId,
        contactId: input.contactId,
        sender: m.sender,
        msgType,
        content: m.content,
        quotedContent: m.quotedContent || null,
        seqOrder: idx + 1,
        sentAtLabel: m.sentAtLabel || null,
      });
    }

    await tx.run("UPDATE contacts SET updated_at = ? WHERE id = ?", [
      now,
      input.contactId,
    ]);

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
  });
}

export async function updateSessionExtraction(
  sessionId: string,
  patch: {
    title?: string;
    summary?: string;
    moodArc?: string;
    extractionStatus: "pending" | "done" | "failed";
  }
): Promise<void> {
  const db = getDbAdapter();
  await db.run(
    `UPDATE chat_sessions
     SET title = COALESCE(?, title),
         summary = COALESCE(?, summary),
         mood_arc = COALESCE(?, mood_arc),
         extraction_status = ?
     WHERE id = ?`,
    [
      patch.title ?? null,
      patch.summary ?? null,
      patch.moodArc ?? null,
      patch.extractionStatus,
      sessionId,
    ]
  );
}

export async function listChatSessions(
  contactId: string
): Promise<ChatSessionRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT s.*,
       (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id) AS message_count
     FROM chat_sessions s
     WHERE s.contact_id = ?
     ORDER BY s.created_at DESC`,
    [contactId]
  );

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

function mapChatMessage(row: Record<string, unknown>): ChatMessageRecord {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    contactId: String(row.contact_id),
    sender: String(row.sender) as ChatMessageRecord["sender"],
    msgType: String(row.msg_type) as ChatMessageRecord["msgType"],
    content: String(row.content),
    quotedContent: row.quoted_content ? String(row.quoted_content) : null,
    seqOrder: Number(row.seq_order),
    sentAtLabel: row.sent_at_label ? String(row.sent_at_label) : null,
  };
}

function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function getRecentMessages(
  contactId: string,
  limit = 16
): Promise<ChatMessageRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT m.*
     FROM chat_messages m
     JOIN chat_sessions s ON s.id = m.session_id
     WHERE m.contact_id = ?
     ORDER BY s.created_at DESC, m.seq_order DESC
     LIMIT ?`,
    [contactId, limit]
  );

  return rows.reverse().map(mapChatMessage);
}

export async function searchContactChatMessages(
  contactId: string,
  query: string,
  limit = 20
): Promise<Array<ChatMessageRecord & { sessionTitle: string | null }>> {
  const db = getDbAdapter();
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  const trimmed = query.trim();

  if (!trimmed) {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT m.*, s.title AS session_title
       FROM chat_messages m
       JOIN chat_sessions s ON s.id = m.session_id
       WHERE m.contact_id = ?
       ORDER BY s.created_at DESC, m.seq_order DESC
       LIMIT ?`,
      [contactId, safeLimit]
    );
    return rows.map((row) => ({
      ...mapChatMessage(row),
      sessionTitle: row.session_title ? String(row.session_title) : null,
    }));
  }

  const tokens = Array.from(
    new Set(
      trimmed
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).slice(0, 6);

  const exactPattern = `%${escapeSqlLikePattern(trimmed)}%`;
  const tokenClauses = tokens.map(() => "m.content LIKE ? ESCAPE '\\'");
  const tokenParams = tokens.map((tk) => `%${escapeSqlLikePattern(tk)}%`);

  const rows = await db.all<Record<string, unknown>>(
    `SELECT m.*, s.title AS session_title,
       CASE WHEN m.content LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END AS exact_match
     FROM chat_messages m
     JOIN chat_sessions s ON s.id = m.session_id
     WHERE m.contact_id = ?
       AND (m.content LIKE ? ESCAPE '\\' OR ${tokenClauses.join(" OR ")})
     ORDER BY exact_match DESC, s.created_at DESC, m.seq_order DESC
     LIMIT ?`,
    [exactPattern, contactId, exactPattern, ...tokenParams, safeLimit]
  );

  return rows.map((row) => ({
    ...mapChatMessage(row),
    sessionTitle: row.session_title ? String(row.session_title) : null,
  }));
}

// ==========================================
// 6. Memory Facts (with Hybrid FTS5 + Substring Recall)
// ==========================================

export async function createMemoryFacts(
  items: Array<{
    contactId: string;
    category: MemoryFactRecord["category"];
    factText: string;
    importance?: number;
    sourceSessionId?: string | null;
  }>
): Promise<MemoryFactRecord[]> {
  if (items.length === 0) return [];
  const db = getDbAdapter();
  const now = Date.now();
  const created: MemoryFactRecord[] = [];
  await db.transaction(async (tx) => {
    for (const item of items) {
      const id = newId("fct");
      const importance = Math.min(5, Math.max(1, item.importance ?? 3));
      await tx.run(
        `INSERT INTO memory_facts
         (id, contact_id, category, fact_text, importance, is_active, source_session_id, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          id,
          item.contactId,
          item.category,
          item.factText,
          importance,
          item.sourceSessionId || null,
          now,
        ]
      );
      created.push({
        id,
        contactId: item.contactId,
        category: item.category,
        factText: item.factText,
        importance,
        isActive: true,
        sourceSessionId: item.sourceSessionId || null,
        createdAt: now,
      });
    }
  });
  return created;
}

export async function listMemoryFacts(
  contactId: string
): Promise<MemoryFactRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM memory_facts
     WHERE contact_id = ?
     ORDER BY is_active DESC, importance DESC, created_at DESC`,
    [contactId]
  );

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

export async function deleteMemoryFact(
  id: string,
  contactId?: string
): Promise<void> {
  const db = getDbAdapter();
  if (contactId) {
    await db.run("DELETE FROM memory_facts WHERE id = ? AND contact_id = ?", [
      id,
      contactId,
    ]);
    return;
  }
  await db.run("DELETE FROM memory_facts WHERE id = ?", [id]);
}

/**
 * Hybrid recall for Chinese + English social facts:
 * 1) SQLite FTS5 trigram match for 3+ char chunks
 * 2) 2-char CJK / alphanumeric token overlap scoring
 * 3) Always includes top high-importance active facts (e.g. taboos / core preferences)
 */
export async function searchRelevantFacts(
  contactId: string,
  queryText: string,
  limit = 8
): Promise<MemoryFactRecord[]> {
  const db = getDbAdapter();
  const allActive = await db.all<Record<string, unknown>>(
    `SELECT * FROM memory_facts
     WHERE contact_id = ? AND is_active = 1
     ORDER BY importance DESC, created_at DESC
     LIMIT 120`,
    [contactId]
  );

  const facts = allActive.map(mapFact);
  if (facts.length <= limit) return facts;

  // FTS5 trigram hits
  const ftsHitIds = new Set<string>();
  const cleaned = queryText.replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
  const segments = cleaned.split(/\s+/).filter((s) => s.length >= 3).slice(0, 6);
  for (const seg of segments) {
    try {
      const ftsRows = await db.all<{ fact_id: string }>(
        `SELECT fact_id FROM memory_facts_fts
         WHERE contact_id = ? AND memory_facts_fts MATCH ?
         LIMIT 10`,
        [contactId, `"${seg.replace(/"/g, "")}"`]
      );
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

export async function searchRelevantFactsAcrossContacts(
  query: string,
  limit = 12
): Promise<Array<MemoryFactRecord & { contactNickname: string }>> {
  const db = getDbAdapter();
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  const trimmed = query.trim();

  if (!trimmed) {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT f.*, c.nickname AS contact_nickname
       FROM memory_facts f
       JOIN contacts c ON c.id = f.contact_id
       WHERE f.is_active = 1
       ORDER BY f.importance DESC, f.created_at DESC
       LIMIT ?`,
      [safeLimit]
    );
    return rows.map((row) => ({
      ...mapFact(row),
      contactNickname: String(row.contact_nickname),
    }));
  }

  // 1) Try FTS5 trigram match for 3+ char segments
  const cleaned = trimmed.replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
  const segments = cleaned.split(/\s+/).filter((s) => s.length >= 3).slice(0, 6);
  const ftsRowsById = new Map<string, MemoryFactRecord & { contactNickname: string }>();

  for (const seg of segments) {
    try {
      const ftsRows = await db.all<Record<string, unknown>>(
        `SELECT f.*, c.nickname AS contact_nickname
         FROM memory_facts_fts fts
         JOIN memory_facts f ON f.id = fts.fact_id
         JOIN contacts c ON c.id = f.contact_id
         WHERE f.is_active = 1
           AND memory_facts_fts MATCH ?
         ORDER BY f.importance DESC, f.created_at DESC
         LIMIT ?`,
        [`"${seg.replace(/"/g, "")}"`, safeLimit]
      );
      for (const row of ftsRows) {
        const mapped = {
          ...mapFact(row),
          contactNickname: String(row.contact_nickname),
        };
        ftsRowsById.set(mapped.id, mapped);
      }
    } catch {
      // Ignore invalid FTS query syntax safely and fall back to LIKE
    }
  }

  if (ftsRowsById.size > 0) {
    return Array.from(ftsRowsById.values())
      .sort((a, b) => {
        if (b.importance !== a.importance) return b.importance - a.importance;
        return b.createdAt - a.createdAt;
      })
      .slice(0, safeLimit);
  }

  // 2) Graceful fallback to LIKE query across fact_text and contact nickname
  const exactPattern = `%${escapeSqlLikePattern(trimmed)}%`;
  const tokens = Array.from(
    new Set(
      trimmed
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).slice(0, 6);
  const likeClauses = tokens.flatMap(() => [
    "f.fact_text LIKE ? ESCAPE '\\'",
    "c.nickname LIKE ? ESCAPE '\\'",
  ]);
  const likeParams = tokens.flatMap((tk) => {
    const p = `%${escapeSqlLikePattern(tk)}%`;
    return [p, p];
  });

  const rows = await db.all<Record<string, unknown>>(
    `SELECT f.*, c.nickname AS contact_nickname,
       CASE WHEN f.fact_text LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END AS exact_match
     FROM memory_facts f
     JOIN contacts c ON c.id = f.contact_id
     WHERE f.is_active = 1
       AND (f.fact_text LIKE ? ESCAPE '\\' OR c.nickname LIKE ? ESCAPE '\\' OR ${likeClauses.join(" OR ")})
     ORDER BY exact_match DESC, f.importance DESC, f.created_at DESC
     LIMIT ?`,
    [exactPattern, exactPattern, exactPattern, ...likeParams, safeLimit]
  );

  return rows.map((row) => ({
    ...mapFact(row),
    contactNickname: String(row.contact_nickname),
  }));
}

// ==========================================
// 7. Episodic Lessons (Positive / Negative Playbook)
// ==========================================

export async function createEpisodicLessons(
  items: Array<{
    contactId: string;
    polarity: "positive" | "negative";
    scenarioTag: string;
    triggerAction: string;
    targetReaction: string;
    actionableRule: string;
    sourceSessionId?: string | null;
  }>
): Promise<EpisodicLessonRecord[]> {
  if (items.length === 0) return [];
  const db = getDbAdapter();
  const now = Date.now();
  const created: EpisodicLessonRecord[] = [];
  await db.transaction(async (tx) => {
    for (const item of items) {
      const id = newId("lsn");
      await tx.run(
        `INSERT INTO episodic_lessons
         (id, contact_id, polarity, scenario_tag, trigger_action, target_reaction, actionable_rule, evidence_count, source_session_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          id,
          item.contactId,
          item.polarity,
          item.scenarioTag,
          item.triggerAction,
          item.targetReaction,
          item.actionableRule,
          item.sourceSessionId || null,
          now,
        ]
      );
      created.push({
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
      });
    }
  });
  return created;
}

export async function listEpisodicLessons(
  contactId: string
): Promise<EpisodicLessonRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM episodic_lessons
     WHERE contact_id = ?
     ORDER BY polarity ASC, evidence_count DESC, created_at DESC`,
    [contactId]
  );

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

export async function getTopLessonsForContext(
  contactId: string,
  maxNegative = 6,
  maxPositive = 6
): Promise<{ negative: EpisodicLessonRecord[]; positive: EpisodicLessonRecord[] }> {
  const db = getDbAdapter();
  const negRows = await db.all<Record<string, unknown>>(
    `SELECT * FROM episodic_lessons
     WHERE contact_id = ? AND polarity = 'negative'
     ORDER BY evidence_count DESC, created_at DESC
     LIMIT ?`,
    [contactId, maxNegative]
  );

  const posRows = await db.all<Record<string, unknown>>(
    `SELECT * FROM episodic_lessons
     WHERE contact_id = ? AND polarity = 'positive'
     ORDER BY evidence_count DESC, created_at DESC
     LIMIT ?`,
    [contactId, maxPositive]
  );

  return {
    negative: negRows.map(mapLesson),
    positive: posRows.map(mapLesson),
  };
}

export async function createEpisodicLessonIdempotent(input: {
  contactId: string;
  polarity: "positive" | "negative";
  scenarioTag: string;
  triggerAction: string;
  targetReaction: string;
  actionableRule: string;
  sourceSessionId?: string | null;
}): Promise<{ lesson: EpisodicLessonRecord; deduplicated: boolean }> {
  const db = getDbAdapter();
  const fingerprint = normalizeLessonRuleFingerprint(
    input.polarity,
    input.actionableRule
  );
  const existingRows = await db.all<Record<string, unknown>>(
    `SELECT * FROM episodic_lessons
     WHERE contact_id = ? AND polarity = ?
     ORDER BY created_at DESC`,
    [input.contactId, input.polarity]
  );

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
  await db.run(
    `INSERT INTO episodic_lessons
     (id, contact_id, polarity, scenario_tag, trigger_action, target_reaction, actionable_rule, evidence_count, source_session_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    [
      id,
      input.contactId,
      input.polarity,
      input.scenarioTag,
      input.triggerAction,
      input.targetReaction,
      input.actionableRule,
      input.sourceSessionId || null,
      now,
    ]
  );
  await db.run("UPDATE contacts SET updated_at = ? WHERE id = ?", [
    now,
    input.contactId,
  ]);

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

export async function getEpisodicLessonById(
  id: string
): Promise<EpisodicLessonRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM episodic_lessons WHERE id = ?",
    [id]
  );
  return row ? mapLesson(row) : null;
}

export async function deleteEpisodicLessonForContact(
  contactId: string,
  lessonId: string
): Promise<boolean> {
  const db = getDbAdapter();
  const res = await db.run(
    "DELETE FROM episodic_lessons WHERE id = ? AND contact_id = ?",
    [lessonId, contactId]
  );
  return Number(res.changes ?? 0) > 0;
}

export async function deleteEpisodicLesson(
  id: string,
  contactId?: string
): Promise<void> {
  const db = getDbAdapter();
  if (contactId) {
    await db.run(
      "DELETE FROM episodic_lessons WHERE id = ? AND contact_id = ?",
      [id, contactId]
    );
    return;
  }
  await db.run("DELETE FROM episodic_lessons WHERE id = ?", [id]);
}

// ==========================================
// 8. Simulations & Feedback
// ==========================================

export async function createSimulation(input: {
  contactId: string;
  mode: SimulationMode;
  stageSnapshot: string;
  userGoal?: string | null;
  inputContext: string;
  retrievedRefs: SimulationRecord["retrievedRefs"];
  outputJson: SimulationOutput;
}): Promise<SimulationRecord> {
  const db = getDbAdapter();
  const id = newId("sim");
  const now = Date.now();
  await db.run(
    `INSERT INTO simulations
     (id, contact_id, mode, stage_snapshot, user_goal, input_context, retrieved_refs, output_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.contactId,
      input.mode,
      input.stageSnapshot,
      input.userGoal || null,
      input.inputContext,
      input.retrievedRefs ? JSON.stringify(input.retrievedRefs) : null,
      JSON.stringify(input.outputJson),
      now,
    ]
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

function mapSimulation(row: Record<string, unknown>): SimulationRecord {
  return {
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
  };
}

export async function getSimulationById(
  id: string
): Promise<SimulationRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM simulations WHERE id = ?",
    [id]
  );
  return row ? mapSimulation(row) : null;
}

export async function listSimulationThread(
  contactId: string,
  rootSimulationId: string
): Promise<SimulationRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM simulations
     WHERE contact_id = ?
       AND (id = ? OR json_extract(output_json, '$.refinement.rootSimulationId') = ?)
     ORDER BY
       COALESCE(CAST(json_extract(output_json, '$.refinement.version') AS INTEGER), 1) ASC,
       created_at ASC,
       id ASC`,
    [contactId, rootSimulationId, rootSimulationId]
  );

  return rows.map(mapSimulation);
}

export async function listSimulations(
  contactId: string,
  limit = 15
): Promise<SimulationRecord[]> {
  const db = getDbAdapter();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM simulations
     WHERE contact_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [contactId, limit]
  );

  const sims = rows.map(mapSimulation);
  const rootIds = new Set<string>();
  for (const sim of sims) {
    if (sim.outputJson.mode === "coach") {
      rootIds.add(sim.outputJson.refinement?.rootSimulationId || sim.id);
    }
  }

  if (rootIds.size === 0) {
    return sims;
  }

  const byId = new Map<string, SimulationRecord>();
  for (const sim of sims) {
    byId.set(sim.id, sim);
  }

  const rootIdList = Array.from(rootIds);
  const placeholders = rootIdList.map(() => "?").join(", ");
  const extraRows = await db.all<Record<string, unknown>>(
    `SELECT * FROM simulations
     WHERE contact_id = ?
       AND (id IN (${placeholders}) OR json_extract(output_json, '$.refinement.rootSimulationId') IN (${placeholders}))`,
    [contactId, ...rootIdList, ...rootIdList]
  );
  for (const row of extraRows) {
    const mapped = mapSimulation(row);
    if (!byId.has(mapped.id)) {
      byId.set(mapped.id, mapped);
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return b.id.localeCompare(a.id);
  });
}

export async function updateSimulationFeedback(
  id: string,
  patch: {
    selectedOptionIdx?: number | null;
    userFeedback?: SimulationFeedback | null;
    feedbackNote?: string | null;
  }
): Promise<void> {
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

  const db = getDbAdapter();
  params.push(id);
  await db.run(`UPDATE simulations SET ${sets.join(", ")} WHERE id = ?`, params);
}

export async function updateSimulationFeedbackForContact(
  contactId: string,
  simulationId: string,
  patch: {
    selectedOptionIdx?: number | null;
    userFeedback?: SimulationFeedback | null;
    feedbackNote?: string | null;
  }
): Promise<SimulationRecord | null> {
  const db = getDbAdapter();
  const existing = await db.get<Record<string, unknown>>(
    "SELECT * FROM simulations WHERE id = ? AND contact_id = ?",
    [simulationId, contactId]
  );
  if (!existing) return null;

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

  if (sets.length === 0) {
    return mapSimulation(existing);
  }

  params.push(simulationId, contactId);
  await db.run(
    `UPDATE simulations SET ${sets.join(", ")} WHERE id = ? AND contact_id = ?`,
    params
  );

  const updated = await db.get<Record<string, unknown>>(
    "SELECT * FROM simulations WHERE id = ? AND contact_id = ?",
    [simulationId, contactId]
  );
  return updated ? mapSimulation(updated) : null;
}

export interface SaveQuickCueRefinementChainItem {
  localId: string;
  parentLocalId?: string | null;
  version: number;
  instruction?: string | null;
  outputJson: CoachSimulationOutput;
  createdAt?: number;
}

export interface SaveQuickCueInput {
  target:
    | { kind: "existing"; contactId: string }
    | {
        kind: "new";
        nickname: string;
        relationshipStage: RelationshipStage;
        currentGoal?: string;
      };
  mode: "coach" | "sandbox";
  stageSnapshot?: RelationshipStage | null;
  userGoal?: string | null;
  inputContext: string;
  outputJson: CoachSimulationOutput | SandboxSimulationOutput;
  userFeedback?: SimulationFeedback | null;
  refinementChain?: SaveQuickCueRefinementChainItem[];
  activeLocalId?: string;
}

export async function saveQuickCueToContact(input: SaveQuickCueInput): Promise<{
  contact: ContactRecord;
  simulation: SimulationRecord;
  simulations: SimulationRecord[];
  createdContact: boolean;
}> {
  const db = getDbAdapter();
  const baseCreatedAt = Date.now();

  return db.transaction(async (tx) => {
    let contactId: string;
    let createdContact: boolean;

    const hasChain = Boolean(
      input.mode === "coach" &&
        input.refinementChain &&
        input.refinementChain.length > 0
    );
    const contactUpdatedAt = hasChain
      ? baseCreatedAt + input.refinementChain!.length - 1
      : baseCreatedAt;

    if (input.target.kind === "existing") {
      const existingRow = await tx.get<{ id: string }>(
        "SELECT id FROM contacts WHERE id = ?",
        [input.target.contactId]
      );
      if (!existingRow) {
        throw new Error("contact_not_found");
      }
      contactId = String(existingRow.id);
      createdContact = false;
      await tx.run("UPDATE contacts SET updated_at = ? WHERE id = ?", [
        contactUpdatedAt,
        contactId,
      ]);
    } else {
      contactId = newId("cnt");
      createdContact = true;
      await tx.run(
        `INSERT INTO contacts (id, nickname, relationship_stage, current_goal, summary_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?)`,
        [
          contactId,
          input.target.nickname.trim(),
          input.target.relationshipStage || "initial",
          input.target.currentGoal?.trim() || null,
          baseCreatedAt,
          contactUpdatedAt,
        ]
      );
    }

    const contactRow = await tx.get<Record<string, unknown>>(
      `SELECT c.*,
         (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
         (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
         (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status IN ('hypothesis', 'verified')) AS traits_count
       FROM contacts c
       WHERE c.id = ?`,
      [contactId]
    );
    const contact = mapContact(contactRow!);

    const stageSnapshot = input.stageSnapshot || contact.relationshipStage;
    const normalizedGoal = input.userGoal?.trim() || null;
    const normalizedFeedback = input.userFeedback ?? null;

    if (hasChain) {
      const parentById = new Map<string, string | null>();
      for (const item of input.refinementChain!) {
        if (item.parentLocalId && item.parentLocalId === item.localId) {
          throw new Error("invalid_refinement_chain");
        }
        parentById.set(item.localId, item.parentLocalId ?? null);
      }
      for (const startId of parentById.keys()) {
        const visited = new Set<string>();
        let cursor: string | null | undefined = startId;
        while (cursor) {
          if (visited.has(cursor)) {
            throw new Error("invalid_refinement_chain");
          }
          visited.add(cursor);
          cursor = parentById.get(cursor) ?? null;
        }
      }

      const sorted = [...input.refinementChain!].sort((a, b) => {
        if (a.version !== b.version) return a.version - b.version;
        return (a.createdAt ?? 0) - (b.createdAt ?? 0);
      });

      const localToRealId = new Map<string, string>();
      for (const item of sorted) {
        localToRealId.set(item.localId, newId("sim"));
      }

      const rootItem =
        sorted.find((item) => item.version === 1) ??
        sorted.find((item) => !item.parentLocalId) ??
        sorted[0]!;
      const realRootId = localToRealId.get(rootItem.localId)!;

      const savedSimulations: SimulationRecord[] = [];
      let prevRealId = realRootId;

      for (let idx = 0; idx < sorted.length; idx++) {
        const item = sorted[idx]!;
        const realId = localToRealId.get(item.localId)!;
        const createdAt = baseCreatedAt + idx;
        const isActive = input.activeLocalId
          ? item.localId === input.activeLocalId
          : idx === sorted.length - 1;
        const itemFeedback = isActive ? normalizedFeedback : null;

        let normalizedOutput: CoachSimulationOutput;
        if (idx === 0 || item.version === 1) {
          const { refinement: _dropRefinement, ...rest } = item.outputJson;
          void _dropRefinement;
          normalizedOutput = {
            ...rest,
            mode: "coach",
          };
        } else {
          const mappedParentId =
            (item.parentLocalId && localToRealId.get(item.parentLocalId)) ||
            prevRealId ||
            realRootId;
          const instruction =
            item.instruction?.trim() ||
            item.outputJson.refinement?.instruction?.trim() ||
            item.outputJson.refinementSummary?.trim() ||
            "微调回复";
          normalizedOutput = {
            ...item.outputJson,
            mode: "coach",
            refinement: {
              rootSimulationId: realRootId,
              parentSimulationId: mappedParentId,
              instruction,
              version: item.version >= 2 ? item.version : idx + 1,
            },
          };
        }

        await tx.run(
          `INSERT INTO simulations
           (id, contact_id, mode, stage_snapshot, user_goal, input_context, retrieved_refs, output_json, user_feedback, created_at)
           VALUES (?, ?, 'coach', ?, ?, ?, NULL, ?, ?, ?)`,
          [
            realId,
            contactId,
            stageSnapshot,
            normalizedGoal,
            input.inputContext,
            JSON.stringify(normalizedOutput),
            itemFeedback,
            createdAt,
          ]
        );

        savedSimulations.push({
          id: realId,
          contactId,
          mode: "coach",
          stageSnapshot,
          userGoal: normalizedGoal,
          inputContext: input.inputContext,
          retrievedRefs: null,
          outputJson: normalizedOutput,
          selectedOptionIdx: null,
          userFeedback: itemFeedback,
          feedbackNote: null,
          createdAt,
        });
        prevRealId = realId;
      }

      const activeRealId = input.activeLocalId
        ? localToRealId.get(input.activeLocalId)
        : undefined;
      const activeSimulation =
        (activeRealId && savedSimulations.find((s) => s.id === activeRealId)) ||
        savedSimulations[savedSimulations.length - 1]!;

      return {
        contact,
        simulation: activeSimulation,
        simulations: savedSimulations,
        createdContact,
      };
    }

    const simId = newId("sim");
    await tx.run(
      `INSERT INTO simulations
       (id, contact_id, mode, stage_snapshot, user_goal, input_context, retrieved_refs, output_json, user_feedback, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      [
        simId,
        contactId,
        input.mode,
        stageSnapshot,
        normalizedGoal,
        input.inputContext,
        JSON.stringify(input.outputJson),
        normalizedFeedback,
        baseCreatedAt,
      ]
    );

    const simulation: SimulationRecord = {
      id: simId,
      contactId,
      mode: input.mode,
      stageSnapshot,
      userGoal: normalizedGoal,
      inputContext: input.inputContext,
      retrievedRefs: null,
      outputJson: input.outputJson,
      selectedOptionIdx: null,
      userFeedback: normalizedFeedback,
      feedbackNote: null,
      createdAt: baseCreatedAt,
    };

    return {
      contact,
      simulation,
      simulations: [simulation],
      createdContact,
    };
  });
}

// ==========================================
// 9. Social Snapshots & Snapshot Trait Cleanup
// ==========================================

const SOCIAL_SECTION_KEYS: SocialSectionKey[] = ALL_SOCIAL_SECTION_KEYS;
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

function parseArchiveDigestCacheColumn(
  raw: unknown
): SocialArchiveDigestCache | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      (parsed as { version?: unknown }).version !== 1
    ) {
      return null;
    }
    const rawEntries = (parsed as { entries?: unknown }).entries;
    if (!rawEntries || typeof rawEntries !== "object" || Array.isArray(rawEntries)) {
      return null;
    }
    const entries: Record<string, CachedSocialArchiveBatchDigest> = {};
    for (const [key, value] of Object.entries(rawEntries)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        continue;
      }
      const candidate = value as Partial<CachedSocialArchiveBatchDigest>;
      if (
        typeof candidate.cacheKey !== "string" ||
        typeof candidate.section !== "string" ||
        typeof candidate.model !== "string" ||
        typeof candidate.itemCount !== "number" ||
        typeof candidate.createdAt !== "number" ||
        !candidate.digest ||
        typeof candidate.digest !== "object" ||
        Array.isArray(candidate.digest)
      ) {
        continue;
      }
      entries[key] = candidate as CachedSocialArchiveBatchDigest;
    }
    return { version: 1, entries };
  } catch {
    return null;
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
  const archiveDigestCache = parseArchiveDigestCacheColumn(
    row.archive_digest_json
  );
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
    archiveDigestCache,
    status: String(row.status) as SocialSnapshotRecord["status"],
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export async function createSocialSnapshot(input: {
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
}): Promise<SocialSnapshotRecord> {
  const db = getDbAdapter();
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

  await db.run(
    `INSERT INTO social_snapshots
     (id, owner_type, contact_id, self_profile_id, platform, source_url, resolved_url, profile_json, sections_json, summary_json, visual_insights_json, screenshot_asset_id, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
    [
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
      now,
    ]
  );

  if (ownerType === "contact" && contactId) {
    await db.run("UPDATE contacts SET updated_at = ? WHERE id = ?", [
      now,
      contactId,
    ]);
  } else if (ownerType === "self" && selfProfileId) {
    await db.run("UPDATE self_profiles SET updated_at = ? WHERE id = ?", [
      now,
      selfProfileId,
    ]);
  }

  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM social_snapshots WHERE id = ?",
    [id]
  );
  return mapSocialSnapshot(row!);
}

export async function getSocialSnapshotById(
  id: string
): Promise<SocialSnapshotRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM social_snapshots WHERE id = ?",
    [id]
  );
  return row ? mapSocialSnapshot(row) : null;
}

export async function listSocialSnapshots(
  contactId: string,
  limit = 5
): Promise<SocialSnapshotRecord[]> {
  const db = getDbAdapter();
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM social_snapshots
     WHERE owner_type = 'contact' AND contact_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [contactId, safeLimit]
  );
  return rows.map(mapSocialSnapshot);
}

export async function listSelfSocialSnapshots(
  selfProfileId = "default",
  limit = 10
): Promise<SocialSnapshotRecord[]> {
  const db = getDbAdapter();
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM social_snapshots
     WHERE owner_type = 'self' AND self_profile_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [selfProfileId, safeLimit]
  );
  return rows.map(mapSocialSnapshot);
}

export async function getSelfSocialSnapshotById(
  snapshotId: string,
  selfProfileId = "default"
): Promise<SocialSnapshotRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    `SELECT * FROM social_snapshots
     WHERE id = ? AND owner_type = 'self' AND self_profile_id = ?`,
    [snapshotId, selfProfileId]
  );
  return row ? mapSocialSnapshot(row) : null;
}

export async function getSocialSnapshotForOwner(params: {
  snapshotId: string;
  ownerType: SocialCollectOwnerType;
  ownerId: string;
}): Promise<SocialSnapshotRecord | null> {
  const db = getDbAdapter();
  const row =
    params.ownerType === "self"
      ? await db.get<Record<string, unknown>>(
          `SELECT * FROM social_snapshots
           WHERE id = ? AND owner_type = 'self' AND self_profile_id = ?`,
          [params.snapshotId, params.ownerId]
        )
      : await db.get<Record<string, unknown>>(
          `SELECT * FROM social_snapshots
           WHERE id = ? AND owner_type = 'contact' AND contact_id = ?`,
          [params.snapshotId, params.ownerId]
        );
  return row ? mapSocialSnapshot(row) : null;
}

export async function upsertSocialSnapshotArchiveDigestBatch(
  snapshotId: string,
  entry: CachedSocialArchiveBatchDigest,
  maxEntries = 48
): Promise<void> {
  const db = getDbAdapter();
  const now = Date.now();
  const limit = Math.max(1, Math.floor(maxEntries));
  await db.transaction(async (tx) => {
    const row = await tx.get<{ archive_digest_json?: unknown }>(
      "SELECT archive_digest_json FROM social_snapshots WHERE id = ?",
      [snapshotId]
    );
    if (!row) {
      return;
    }
    const existing = parseArchiveDigestCacheColumn(row.archive_digest_json);
    const mergedEntries: Record<string, CachedSocialArchiveBatchDigest> = {
      ...(existing?.entries ?? {}),
      [entry.cacheKey]: entry,
    };
    const sorted = Object.entries(mergedEntries).sort((a, b) => {
      if (b[1].createdAt !== a[1].createdAt) {
        return b[1].createdAt - a[1].createdAt;
      }
      if (a[0] === entry.cacheKey) return -1;
      if (b[0] === entry.cacheKey) return 1;
      return 0;
    });
    const trimmed: Record<string, CachedSocialArchiveBatchDigest> = {};
    for (const [k, v] of sorted.slice(0, limit)) {
      trimmed[k] = v;
    }
    const nextCache: SocialArchiveDigestCache = {
      version: 1,
      entries: trimmed,
    };
    await tx.run(
      `UPDATE social_snapshots
       SET archive_digest_json = ?, updated_at = ?
       WHERE id = ?`,
      [JSON.stringify(nextCache), now, snapshotId]
    );
  });
}

export async function updateSocialSnapshotVisualInsights(
  snapshotId: string,
  insights: Record<string, CachedSocialItemVisualInsight>
): Promise<void> {
  const db = getDbAdapter();
  const now = Date.now();
  await db.run(
    `UPDATE social_snapshots
     SET visual_insights_json = ?, updated_at = ?
     WHERE id = ?`,
    [JSON.stringify(insights), now, snapshotId]
  );
}

export async function upsertSocialSnapshotVisualInsight(
  snapshotId: string,
  itemId: string,
  entry: CachedSocialItemVisualInsight
): Promise<void> {
  const db = getDbAdapter();
  const now = Date.now();
  await db.transaction(async (tx) => {
    const row = await tx.get<{ visual_insights_json?: unknown }>(
      "SELECT visual_insights_json FROM social_snapshots WHERE id = ?",
      [snapshotId]
    );
    if (!row) {
      return;
    }
    const existing = parseVisualInsightsColumn(row.visual_insights_json);
    const merged: Record<string, CachedSocialItemVisualInsight> = {
      ...existing,
      [itemId]: entry,
    };
    await tx.run(
      `UPDATE social_snapshots
       SET visual_insights_json = ?, updated_at = ?
       WHERE id = ?`,
      [JSON.stringify(merged), now, snapshotId]
    );
  });
}

export async function updateSelfSocialSnapshotSummary(
  snapshotId: string,
  summary: SocialSnapshotSummary,
  status?: SocialSnapshotRecord["status"]
): Promise<SocialSnapshotRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM social_snapshots WHERE id = ? AND owner_type = 'self'",
    [snapshotId]
  );
  if (!row) return null;
  const existing = mapSocialSnapshot(row);
  const now = Date.now();
  const nextStatus = status ?? existing.status;
  await db.run(
    `UPDATE social_snapshots
     SET summary_json = ?, status = ?, updated_at = ?
     WHERE id = ? AND owner_type = 'self'`,
    [JSON.stringify(summary), nextStatus, now, snapshotId]
  );
  if (existing.selfProfileId) {
    await db.run("UPDATE self_profiles SET updated_at = ? WHERE id = ?", [
      now,
      existing.selfProfileId,
    ]);
  }
  return getSocialSnapshotById(snapshotId);
}

export async function updateSocialSnapshotBuildResult(
  id: string,
  summary: SocialSnapshotSummary
): Promise<SocialSnapshotRecord | null> {
  const db = getDbAdapter();
  const existing = await getSocialSnapshotById(id);
  if (!existing || existing.ownerType !== "contact" || !existing.contactId) {
    return null;
  }
  const now = Date.now();
  await db.run(
    `UPDATE social_snapshots
     SET summary_json = ?, status = 'built', updated_at = ?
     WHERE id = ? AND owner_type = 'contact'`,
    [JSON.stringify(summary), now, id]
  );
  await db.run("UPDATE contacts SET updated_at = ? WHERE id = ?", [
    now,
    existing.contactId,
  ]);
  return getSocialSnapshotById(id);
}

export async function deleteHypothesisTraitsBySnapshotId(
  contactId: string,
  snapshotId: string
): Promise<number> {
  const db = getDbAdapter();
  const rows = await db.all<{ id: string; evidence_ref: string | null }>(
    `SELECT id, evidence_ref FROM contact_traits
     WHERE contact_id = ?
       AND status = 'hypothesis'
       AND source_type = 'cold_start_social'`,
    [contactId]
  );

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

  let deleted = 0;
  await db.transaction(async (tx) => {
    for (const id of toDelete) {
      const result = await tx.run(
        `DELETE FROM contact_traits
         WHERE id = ?
           AND contact_id = ?
           AND status = 'hypothesis'
           AND source_type = 'cold_start_social'`,
        [id, contactId]
      );
      deleted += Number(result.changes ?? 0);
    }
  });
  return deleted;
}

export async function commitSocialSnapshotBuildTransaction(input: {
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
  archiveDigestStats?: SocialArchiveDigestStats;
}): Promise<{
  snapshot: SocialSnapshotRecord;
  createdTraits: ContactTraitRecord[];
  createdTraitIds: string[];
  deletedCount: number;
}> {
  const db = getDbAdapter();
  const now = Date.now();

  return db.transaction(async (tx) => {
    const snapRow = await tx.get<Record<string, unknown>>(
      "SELECT * FROM social_snapshots WHERE id = ? AND owner_type = 'contact' AND contact_id = ?",
      [input.snapshotId, input.contactId]
    );
    if (!snapRow) {
      throw new Error("snapshot_not_found");
    }
    const snapshotMeta = mapSocialSnapshot(snapRow);

    let deletedCount = 0;
    if (input.replaceExistingForSnapshot) {
      const existingRows = await tx.all<{ id: string; evidence_ref: string | null }>(
        `SELECT id, evidence_ref FROM contact_traits
         WHERE contact_id = ?
           AND status = 'hypothesis'
           AND source_type = 'cold_start_social'`,
        [input.contactId]
      );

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
        for (const id of toDelete) {
          const result = await tx.run(
            `DELETE FROM contact_traits
             WHERE id = ?
               AND contact_id = ?
               AND status = 'hypothesis'
               AND source_type = 'cold_start_social'`,
            [id, input.contactId]
          );
          deletedCount += Number(result.changes ?? 0);
        }
      }
    }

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
      await tx.run(
        `INSERT INTO contact_traits
         (id, contact_id, category, trait_key, trait_value, source_type, confidence, status, evidence_ref, supersedes_trait_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'cold_start_social', 'low', 'hypothesis', ?, NULL, ?, ?)`,
        [
          traitId,
          input.contactId,
          trait.category,
          trait.traitKey,
          trait.traitValue,
          evidenceRefStr,
          now,
          now,
        ]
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
      ...(input.archiveDigestStats
        ? { archiveDigestStats: input.archiveDigestStats }
        : {}),
    };

    await tx.run(
      `UPDATE social_snapshots
       SET summary_json = ?, status = 'built', updated_at = ?
       WHERE id = ? AND owner_type = 'contact' AND contact_id = ?`,
      [JSON.stringify(summary), now, input.snapshotId, input.contactId]
    );

    await tx.run("UPDATE contacts SET updated_at = ? WHERE id = ?", [
      now,
      input.contactId,
    ]);

    const updatedRow = await tx.get<Record<string, unknown>>(
      "SELECT * FROM social_snapshots WHERE id = ? AND owner_type = 'contact' AND contact_id = ?",
      [input.snapshotId, input.contactId]
    );

    return {
      snapshot: mapSocialSnapshot(updatedRow!),
      createdTraits,
      createdTraitIds,
      deletedCount,
    };
  });
}

// ==========================================
// 7. Workspace Overview (Landing Dashboard)
// ==========================================

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const OVERVIEW_SIMULATION_TITLES: Record<SimulationMode, string> = {
  coach: "帮我回",
  sandbox: "发前看看",
  postmortem: "聊后复盘",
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

function isSelfStyleSeedDeviated(profile: SelfProfileRecord): boolean {
  const surface = profile.surfaceStyle;
  const defaultSurface = DEFAULT_SELF_PROFILE_SEED.surfaceStyle;
  if (
    !surface ||
    surface.sentenceLength.trim() !== defaultSurface.sentenceLength ||
    surface.punctuationHabit.trim() !== defaultSurface.punctuationHabit ||
    surface.emojiHabit.trim() !== defaultSurface.emojiHabit ||
    surface.chunkingHabit.trim() !== defaultSurface.chunkingHabit ||
    !stringArraysEqual(surface.catchphrases, defaultSurface.catchphrases)
  ) {
    return true;
  }

  const core = profile.corePersona;
  const defaultCore = DEFAULT_SELF_PROFILE_SEED.corePersona;
  if (
    !core ||
    core.humorStyle.trim() !== defaultCore.humorStyle ||
    core.expressionBoundary.trim() !== defaultCore.expressionBoundary ||
    core.socialVibe.trim() !== defaultCore.socialVibe
  ) {
    return true;
  }

  if (!stringArraysEqual(profile.antiPatterns, DEFAULT_SELF_PROFILE_SEED.antiPatterns)) {
    return true;
  }

  return false;
}

function isSelfProfileSeedDeviated(profile: SelfProfileRecord): boolean {
  if (profile.name.trim() !== DEFAULT_SELF_PROFILE_SEED.name) {
    return true;
  }
  return isSelfStyleSeedDeviated(profile);
}

export function isSelfStyleCustomized(
  profile: SelfProfileRecord,
  samplesCount: number
): boolean {
  return Boolean(samplesCount > 0 || isSelfStyleSeedDeviated(profile));
}

export function isSelfProfileCustomized(
  profile: SelfProfileRecord,
  samplesCount: number,
  selfSnapshotsCount = 0
): boolean {
  return Boolean(
    samplesCount > 0 ||
      selfSnapshotsCount > 0 ||
      hasSelfLifeProfileContent(profile.lifeProfile) ||
      isSelfProfileSeedDeviated(profile)
  );
}

function extractTraitKeyFromPayload(raw: unknown): string | null {
  const obj = safeJsonParseObject(raw);
  if (!obj || typeof obj.traitKey !== "string") return null;
  const trimmed = obj.traitKey.trim();
  return trimmed || null;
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
    return truncateOverviewSummary(safeGoal || "发前看看反应", 80);
  }
  if (safeGoal) return truncateOverviewSummary(safeGoal, 80);
  if (rawInputContext) {
    const trimmed = rawInputContext.trim();
    if (trimmed) return truncateOverviewSummary(trimmed, 80);
  }
  return mode === "postmortem" ? "聊后复盘" : "帮我回";
}

export async function getWorkspaceOverview(
  aiOverride?: AiRuntimeStatus
): Promise<WorkspaceOverview> {
  const db = getDbAdapter();
  const now = Date.now();
  const sevenDaysAgo = now - SEVEN_DAYS_MS;
  const ai = aiOverride ?? getAiStatus();

  const selfRow =
    (await db.get<Record<string, unknown>>(
      "SELECT * FROM self_profiles WHERE id = 'default' LIMIT 1"
    )) ??
    (await db.get<Record<string, unknown>>(
      "SELECT * FROM self_profiles LIMIT 1"
    ));
  const selfProfileId = selfRow ? String(selfRow.id) : "default";
  const selfLifeProfile = parseSelfLifeProfileColumn(selfRow?.life_profile);

  const statsRow = await db.get<Record<string, unknown>>(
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
      (SELECT COUNT(*) FROM social_snapshots WHERE owner_type = 'self' AND self_profile_id = ?) AS self_social_snapshot_count`,
    [sevenDaysAgo, selfProfileId, selfProfileId]
  );

  const contactsCount = Number(statsRow?.contacts_count ?? 0);
  const simulationsTotal = Number(statsRow?.simulations_total ?? 0);
  const selfStyleSampleCount = Number(statsRow?.self_style_sample_count ?? 0);
  const selfSocialSnapshotCount = Number(statsRow?.self_social_snapshot_count ?? 0);

  let selfProfileCustomized = false;
  if (selfRow) {
    try {
      const parsedSelf = mapSelfProfile(selfRow);
      selfProfileCustomized = isSelfProfileCustomized(
        parsedSelf,
        selfStyleSampleCount,
        selfSocialSnapshotCount
      );
    } catch {
      selfProfileCustomized = true;
    }
  } else {
    selfProfileCustomized = Boolean(
      selfStyleSampleCount > 0 ||
        selfSocialSnapshotCount > 0 ||
        hasSelfLifeProfileContent(selfLifeProfile)
    );
  }

  const pendingProposalRows = await db.all<Record<string, unknown>>(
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
  );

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

  const recentContactRows = await db.all<Record<string, unknown>>(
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
  );

  const recentContacts: OverviewContactSummary[] = recentContactRows.map((row) => ({
    id: String(row.id),
    nickname: String(row.nickname),
    relationshipStage: String(row.relationship_stage) as RelationshipStage,
    pendingProposalsCount: Number(row.pending_proposals_count ?? 0),
    sessionsCount: Number(row.sessions_count ?? 0),
    traitsCount: Number(row.traits_count ?? 0),
    lastActivityAt: Number(row.last_activity_at ?? row.updated_at),
  }));

  const activityRows = await db.all<Record<string, unknown>>(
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
  );

  const simulationIds = activityRows
    .filter((row) => String(row.kind) === "simulation")
    .map((row) => String(row.id));

  const simulationContextMap = new Map<string, { mode: SimulationMode; inputContext: string }>();
  if (simulationIds.length > 0) {
    const placeholders = simulationIds.map(() => "?").join(", ");
    const simRows = await db.all<{
      id: string;
      mode: string;
      input_context: string;
    }>(
      `SELECT id, mode, input_context FROM simulations WHERE id IN (${placeholders})`,
      simulationIds
    );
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

// ==========================================
// 10. Agent Conversations & Messages (Schema v4)
// ==========================================

function mapAgentConversation(
  row: Record<string, unknown>
): AgentConversationRecord {
  return {
    id: String(row.id),
    title: String(row.title ?? "新对话"),
    lastContactId:
      row.last_contact_id !== null && row.last_contact_id !== undefined
        ? String(row.last_contact_id)
        : null,
    pinned: Number(row.pinned ?? 0) === 1,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function parseAgentMessageAttachments(raw: unknown): AgentMessageAttachment[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: AgentMessageAttachment[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.assetId === "string" && typeof obj.mimeType === "string") {
        const assetId = obj.assetId.trim();
        const mimeType = obj.mimeType.trim();
        if (assetId && mimeType) {
          out.push({ assetId, mimeType });
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

function mapAgentMessage(
  row: Record<string, unknown>
): AgentMessageStoredRecord {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    role: String(row.role) as AgentMessageRole,
    content: String(row.content ?? ""),
    status: String(row.status ?? "completed") as AgentMessageStatus,
    attachments: parseAgentMessageAttachments(row.attachments_json),
    toolCallsJson:
      row.tool_calls_json !== null && row.tool_calls_json !== undefined
        ? String(row.tool_calls_json)
        : null,
    artifactsJson:
      row.artifacts_json !== null && row.artifacts_json !== undefined
        ? String(row.artifacts_json)
        : null,
    linksJson:
      row.links_json !== null && row.links_json !== undefined
        ? String(row.links_json)
        : null,
    errorMessage:
      row.error_message !== null && row.error_message !== undefined
        ? String(row.error_message)
        : null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export async function listAgentConversations(
  limit = 50
): Promise<AgentConversationSummary[]> {
  const db = getDbAdapter();
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  const rows = await db.all<Record<string, unknown>>(
    `SELECT
       ac.*,
       c.nickname AS last_contact_nickname,
       (SELECT COUNT(*) FROM agent_messages m WHERE m.conversation_id = ac.id) AS message_count,
       (
         SELECT m.content
         FROM agent_messages m
         WHERE m.conversation_id = ac.id AND TRIM(m.content) != ''
         ORDER BY m.created_at DESC, m.rowid DESC
         LIMIT 1
       ) AS last_message_preview
     FROM agent_conversations ac
     LEFT JOIN contacts c ON c.id = ac.last_contact_id
     ORDER BY ac.pinned DESC, ac.updated_at DESC
     LIMIT ?`,
    [safeLimit]
  );

  return rows.map((row) => {
    const rawPreview =
      typeof row.last_message_preview === "string"
        ? row.last_message_preview
        : "";
    const preview = rawPreview
      ? truncateOverviewSummary(rawPreview, 120)
      : null;
    return {
      ...mapAgentConversation(row),
      messageCount: Number(row.message_count ?? 0),
      lastMessagePreview: preview || null,
      lastContactNickname:
        row.last_contact_nickname !== null &&
        row.last_contact_nickname !== undefined
          ? String(row.last_contact_nickname)
          : null,
    };
  });
}

export async function getAgentConversationById(
  id: string
): Promise<AgentConversationRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM agent_conversations WHERE id = ?",
    [id]
  );
  return row ? mapAgentConversation(row) : null;
}

export async function createAgentConversation(input?: {
  title?: string;
  lastContactId?: string | null;
}): Promise<AgentConversationRecord> {
  const db = getDbAdapter();
  const id = newId("acv");
  const now = Date.now();
  const title = input?.title?.trim() || "新对话";
  const lastContactId = input?.lastContactId?.trim() || null;

  await db.run(
    `INSERT INTO agent_conversations (id, title, last_contact_id, pinned, created_at, updated_at)
     VALUES (?, ?, ?, 0, ?, ?)`,
    [id, title, lastContactId, now, now]
  );

  return {
    id,
    title,
    lastContactId,
    pinned: false,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateAgentConversation(
  id: string,
  patch: {
    title?: string;
    pinned?: boolean;
    lastContactId?: string | null;
  }
): Promise<AgentConversationRecord | null> {
  const db = getDbAdapter();
  const existingRow = await db.get<Record<string, unknown>>(
    "SELECT * FROM agent_conversations WHERE id = ?",
    [id]
  );
  if (!existingRow) return null;
  const existing = mapAgentConversation(existingRow);

  const nextTitle =
    patch.title !== undefined
      ? patch.title.trim() || existing.title
      : existing.title;
  const nextPinned =
    patch.pinned !== undefined ? patch.pinned : existing.pinned;
  const nextLastContactId =
    patch.lastContactId !== undefined
      ? patch.lastContactId
        ? patch.lastContactId.trim()
        : null
      : existing.lastContactId;
  const now = Date.now();

  await db.run(
    `UPDATE agent_conversations
     SET title = ?, last_contact_id = ?, pinned = ?, updated_at = ?
     WHERE id = ?`,
    [nextTitle, nextLastContactId, nextPinned ? 1 : 0, now, id]
  );

  return {
    ...existing,
    title: nextTitle,
    lastContactId: nextLastContactId,
    pinned: nextPinned,
    updatedAt: now,
  };
}

export async function deleteAgentConversation(id: string): Promise<boolean> {
  const db = getDbAdapter();
  const res = await db.run("DELETE FROM agent_conversations WHERE id = ?", [id]);
  return Number(res.changes ?? 0) > 0;
}

export async function deleteAgentMessage(id: string): Promise<boolean> {
  const db = getDbAdapter();
  const res = await db.run("DELETE FROM agent_messages WHERE id = ?", [id]);
  return Number(res.changes ?? 0) > 0;
}

export async function listAgentMessages(
  conversationId: string,
  limit?: number
): Promise<AgentMessageStoredRecord[]> {
  const db = getDbAdapter();
  if (typeof limit === "number" && Number.isFinite(limit) && limit > 0) {
    const safeLimit = Math.min(500, Math.max(1, Math.floor(limit)));
    const rows = await db.all<Record<string, unknown>>(
      `SELECT * FROM (
         SELECT *, rowid AS _rowid
         FROM agent_messages
         WHERE conversation_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?
       )
       ORDER BY created_at ASC, _rowid ASC`,
      [conversationId, safeLimit]
    );
    return rows.map(mapAgentMessage);
  }

  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM agent_messages
     WHERE conversation_id = ?
     ORDER BY created_at ASC, rowid ASC`,
    [conversationId]
  );
  return rows.map(mapAgentMessage);
}

export async function getAgentMessageById(
  id: string
): Promise<AgentMessageStoredRecord | null> {
  const db = getDbAdapter();
  const row = await db.get<Record<string, unknown>>(
    "SELECT * FROM agent_messages WHERE id = ?",
    [id]
  );
  return row ? mapAgentMessage(row) : null;
}

export async function createAgentMessage(input: {
  conversationId: string;
  role: AgentMessageRole;
  content: string;
  status?: AgentMessageStatus;
  attachments?: AgentMessageAttachment[];
  toolCallsJson?: string | null;
  artifactsJson?: string | null;
  linksJson?: string | null;
  errorMessage?: string | null;
  createdAt?: number;
}): Promise<AgentMessageStoredRecord> {
  const db = getDbAdapter();
  const id = newId("amsg");
  const now = Date.now();
  const createdAt =
    typeof input.createdAt === "number" && Number.isFinite(input.createdAt)
      ? Math.trunc(input.createdAt)
      : now;
  const updatedAt = Math.max(now, createdAt);
  const status: AgentMessageStatus = input.status ?? "completed";
  const attachments = input.attachments ?? [];
  const attachmentsJson =
    attachments.length > 0 ? JSON.stringify(attachments) : null;

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO agent_messages
       (id, conversation_id, role, content, status, attachments_json, tool_calls_json, artifacts_json, links_json, error_message, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.conversationId,
        input.role,
        input.content,
        status,
        attachmentsJson,
        input.toolCallsJson ?? null,
        input.artifactsJson ?? null,
        input.linksJson ?? null,
        input.errorMessage ?? null,
        createdAt,
        updatedAt,
      ]
    );
    await tx.run(
      `UPDATE agent_conversations
       SET updated_at = MAX(updated_at, ?)
       WHERE id = ?`,
      [updatedAt, input.conversationId]
    );
  });

  return {
    id,
    conversationId: input.conversationId,
    role: input.role,
    content: input.content,
    status,
    attachments,
    toolCallsJson: input.toolCallsJson ?? null,
    artifactsJson: input.artifactsJson ?? null,
    linksJson: input.linksJson ?? null,
    errorMessage: input.errorMessage ?? null,
    createdAt,
    updatedAt,
  };
}

export async function updateAgentMessageWithDb(
  db: DbAdapter,
  id: string,
  patch: {
    content?: string;
    status?: AgentMessageStatus;
    toolCallsJson?: string | null;
    artifactsJson?: string | null;
    linksJson?: string | null;
    errorMessage?: string | null;
  }
): Promise<AgentMessageStoredRecord | null> {
  const existingRow = await db.get<Record<string, unknown>>(
    "SELECT * FROM agent_messages WHERE id = ?",
    [id]
  );
  if (!existingRow) return null;
  const existing = mapAgentMessage(existingRow);

  const now = Date.now();
  const nextUpdatedAt = Math.max(now, existing.updatedAt);
  const nextContent =
    patch.content !== undefined ? patch.content : existing.content;
  const nextStatus =
    patch.status !== undefined ? patch.status : existing.status;
  const nextToolCallsJson =
    patch.toolCallsJson !== undefined
      ? patch.toolCallsJson
      : existing.toolCallsJson;
  const nextArtifactsJson =
    patch.artifactsJson !== undefined
      ? patch.artifactsJson
      : existing.artifactsJson;
  const nextLinksJson =
    patch.linksJson !== undefined ? patch.linksJson : existing.linksJson;
  const nextErrorMessage =
    patch.errorMessage !== undefined
      ? patch.errorMessage
      : existing.errorMessage;

  await db.run(
    `UPDATE agent_messages
     SET content = ?, status = ?, tool_calls_json = ?, artifacts_json = ?, links_json = ?, error_message = ?, updated_at = ?
     WHERE id = ?`,
    [
      nextContent,
      nextStatus,
      nextToolCallsJson,
      nextArtifactsJson,
      nextLinksJson,
      nextErrorMessage,
      nextUpdatedAt,
      id,
    ]
  );
  await db.run(
    `UPDATE agent_conversations
     SET updated_at = MAX(updated_at, ?)
     WHERE id = ?`,
    [nextUpdatedAt, existing.conversationId]
  );

  return {
    ...existing,
    content: nextContent,
    status: nextStatus,
    toolCallsJson: nextToolCallsJson,
    artifactsJson: nextArtifactsJson,
    linksJson: nextLinksJson,
    errorMessage: nextErrorMessage,
    updatedAt: nextUpdatedAt,
  };
}

export async function updateAgentMessage(
  id: string,
  patch: {
    content?: string;
    status?: AgentMessageStatus;
    toolCallsJson?: string | null;
    artifactsJson?: string | null;
    linksJson?: string | null;
    errorMessage?: string | null;
  }
): Promise<AgentMessageStoredRecord | null> {
  return updateAgentMessageWithDb(getDbAdapter(), id, patch);
}
