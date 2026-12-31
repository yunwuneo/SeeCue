/**
 * Portable `.newmeet` backup package schema, validation rules, and pure JS helpers.
 * Zero `node:*` imports — safe for Node.js API routes and future mobile WebView runtimes.
 */

import { z } from "zod";
import { APP_BUILD, APP_VERSION } from "@/lib/app-version";
import { CURRENT_SCHEMA_VERSION } from "@/db/schema-sql";
import type { BackupManifest, RuntimePlatform } from "@/types/domain";

export const BACKUP_FORMAT_VERSION = 1 as const;
export const BACKUP_APP_VERSION = APP_VERSION;
export const BACKUP_APP_BUILD = APP_BUILD;
export const BACKUP_CURRENT_SCHEMA_VERSION = CURRENT_SCHEMA_VERSION;

export const APP_SETTINGS_ALLOWLIST = [
  "social_media_analysis",
  "ui_preferences",
] as const;

export type AllowedAppSettingKey = (typeof APP_SETTINGS_ALLOWLIST)[number];

export const APP_SETTINGS_ALLOWLIST_SET: ReadonlySet<string> = new Set(
  APP_SETTINGS_ALLOWLIST
);

/**
 * All 15 user tables in strict FK topological order for export & insert.
 */
export const BACKUP_TABLES_IN_ORDER = [
  "self_profiles",
  "self_style_samples",
  "app_settings",
  "contacts",
  "contact_traits",
  "media_assets",
  "chat_sessions",
  "chat_messages",
  "memory_facts",
  "episodic_lessons",
  "profile_change_proposals",
  "simulations",
  "social_snapshots",
  "agent_conversations",
  "agent_messages",
] as const;

export type BackupTableName = (typeof BACKUP_TABLES_IN_ORDER)[number];

/**
 * Reverse dependency order for clearing tables before restore.
 */
export const BACKUP_TABLES_REVERSE_ORDER: readonly BackupTableName[] = [
  ...BACKUP_TABLES_IN_ORDER,
].reverse();

export const BACKUP_LIMITS = {
  MAX_ARCHIVE_BYTES: 500 * 1024 * 1024, // 500 MB
  MAX_UNCOMPRESSED_BYTES: 1024 * 1024 * 1024, // 1 GB
  MAX_ENTRIES: 5000,
  MAX_COMPRESSION_RATIO: 100,
  RATIO_CHECK_MIN_BYTES: 1024,
  MAX_MANIFEST_BYTES: 2 * 1024 * 1024, // 2 MB
  MAX_DATABASE_BYTES: 100 * 1024 * 1024, // 100 MB
  MAX_MEDIA_FILE_BYTES: 50 * 1024 * 1024, // 50 MB
} as const;

export interface BackupSizeLimits {
  maxArchiveBytes?: number;
  maxExtractedBytes?: number;
}

export function assertSafeBackupJson(
  root: unknown,
  code: "invalid_manifest" | "invalid_database"
): void {
  const pending: unknown[] = [root];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== "object") continue;
    for (const [key, child] of Object.entries(value)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        throw new BackupError(400, "备份含有不安全的 JSON 属性", code);
      }
      if (child && typeof child === "object") pending.push(child);
    }
  }
}

export const ALLOWED_MEDIA_ENTRY_RE =
  /^media\/([a-f0-9]{16,64})\.(jpg|jpeg|png|webp|gif)$/i;

export const ALLOWED_MEDIA_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
]);

export type BackupErrorCode =
  | "newer_version"
  | "invalid_archive"
  | "zip_slip"
  | "zip_bomb"
  | "unexpected_entry"
  | "duplicate_entry"
  | "checksum_mismatch"
  | "invalid_media"
  | "invalid_manifest"
  | "invalid_database"
  | "fk_violation"
  | "too_large"
  | "busy";

export class BackupError extends Error {
  statusCode: number;
  code: BackupErrorCode;

  constructor(statusCode: number, message: string, code: BackupErrorCode) {
    super(message);
    this.name = "BackupError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new BackupError(
      500,
      "当前运行环境缺少 Web Crypto SHA-256 支持",
      "invalid_archive"
    );
  }
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const digest = await subtle.digest("SHA-256", buffer);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export interface DetectedRasterInfo {
  mime: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  ext: "jpg" | "png" | "webp" | "gif";
}

/**
 * Pure JS binary magic byte verification for safe raster image formats.
 * Explicitly rejects SVG, HTML, scripts, and unknown binary payloads.
 */
export function detectSafeRasterMagic(
  bytes: Uint8Array
): DetectedRasterInfo | null {
  if (!bytes || bytes.byteLength < 6) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mime: "image/gif", ext: "gif" };
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }

  return null;
}

export function isExtensionCompatibleWithDetected(
  ext: string,
  detected: DetectedRasterInfo
): boolean {
  const normalized = ext.trim().toLowerCase().replace(/^\./, "");
  if (detected.ext === "jpg") {
    return normalized === "jpg" || normalized === "jpeg";
  }
  return normalized === detected.ext;
}

export function normalizeMediaEntryPath(rawPath: string): string | null {
  const match = ALLOWED_MEDIA_ENTRY_RE.exec(rawPath);
  if (!match) return null;
  const hash = match[1]!.toLowerCase();
  const ext = match[2]!.toLowerCase();
  return `media/${hash}.${ext}`;
}

export function extractSafeMediaBasename(rawFilePath: string): string | null {
  if (!rawFilePath || typeof rawFilePath !== "string") return null;
  const normalized = rawFilePath.replace(/\\/g, "/");
  if (normalized.includes("..") || normalized.includes("\0")) return null;
  const parts = normalized.split("/");
  const base = parts[parts.length - 1] ?? "";
  if (!base) return null;
  const lower = base.toLowerCase();
  if (!/^[a-f0-9]{16,64}\.(jpg|jpeg|png|webp|gif)$/.test(lower)) {
    return null;
  }
  return lower;
}

const nullableString = z.string().nullable().default(null);
const nullableInt = z.number().int().finite().nullable().default(null);
const finiteInt = z.number().int().finite();

export const SelfProfileRowSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  surface_style: z.string(),
  core_persona: z.string(),
  anti_patterns: z.string(),
  life_profile: nullableString,
  updated_at: finiteInt,
});

export const SelfStyleSampleRowSchema = z.object({
  id: z.string().min(1),
  profile_id: z.string().min(1),
  scenario_tag: z.string(),
  context_prompt: z.string(),
  my_actual_reply: z.string(),
  why_it_works: nullableString,
  created_at: finiteInt,
});

export const AppSettingRowSchema = z.object({
  key: z.enum(APP_SETTINGS_ALLOWLIST),
  value_json: z.string(),
  updated_at: finiteInt,
});

export const ContactRowSchema = z.object({
  id: z.string().min(1),
  nickname: z.string(),
  avatar_asset_id: nullableString,
  relationship_stage: z.string(),
  current_goal: nullableString,
  summary_note: nullableString,
  created_at: finiteInt,
  updated_at: finiteInt,
});

export const ContactTraitRowSchema = z.object({
  id: z.string().min(1),
  contact_id: z.string().min(1),
  category: z.string(),
  trait_key: z.string(),
  trait_value: z.string(),
  source_type: z.string(),
  confidence: z.string(),
  status: z.string(),
  evidence_ref: nullableString,
  supersedes_trait_id: nullableString,
  created_at: finiteInt,
  updated_at: finiteInt,
});

export const MediaAssetRowSchema = z.object({
  id: z.string().min(1),
  contact_id: nullableString,
  asset_type: z.string(),
  file_path: z.string(),
  sha256: z.string(),
  vlm_raw_json: nullableString,
  created_at: finiteInt,
});

export const ChatSessionRowSchema = z.object({
  id: z.string().min(1),
  contact_id: z.string().min(1),
  source: z.string(),
  title: nullableString,
  summary: nullableString,
  mood_arc: nullableString,
  occurred_at: nullableInt,
  extraction_status: z.string(),
  created_at: finiteInt,
});

export const ChatMessageRowSchema = z.object({
  id: z.string().min(1),
  session_id: z.string().min(1),
  contact_id: z.string().min(1),
  sender: z.string(),
  msg_type: z.string(),
  content: z.string(),
  quoted_content: nullableString,
  seq_order: finiteInt,
  sent_at_label: nullableString,
});

export const MemoryFactRowSchema = z.object({
  id: z.string().min(1),
  contact_id: z.string().min(1),
  category: z.string(),
  fact_text: z.string(),
  importance: finiteInt,
  is_active: finiteInt,
  source_session_id: nullableString,
  created_at: finiteInt,
});

export const EpisodicLessonRowSchema = z.object({
  id: z.string().min(1),
  contact_id: z.string().min(1),
  polarity: z.string(),
  scenario_tag: z.string(),
  trigger_action: z.string(),
  target_reaction: z.string(),
  actionable_rule: z.string(),
  evidence_count: finiteInt,
  source_session_id: nullableString,
  created_at: finiteInt,
});

export const ProfileChangeProposalRowSchema = z.object({
  id: z.string().min(1),
  contact_id: z.string().min(1),
  source_session_id: nullableString,
  action: z.string(),
  target_trait_id: nullableString,
  proposed_payload: z.string(),
  reasoning: z.string(),
  status: z.string(),
  created_at: finiteInt,
});

export const SimulationRowSchema = z.object({
  id: z.string().min(1),
  contact_id: z.string().min(1),
  mode: z.string(),
  stage_snapshot: z.string(),
  user_goal: nullableString,
  input_context: z.string(),
  retrieved_refs: nullableString,
  output_json: z.string(),
  selected_option_idx: nullableInt,
  user_feedback: nullableString,
  feedback_note: nullableString,
  created_at: finiteInt,
});

export const SocialSnapshotRowSchema = z
  .object({
    id: z.string().min(1),
    owner_type: z.enum(["contact", "self"]).default("contact"),
    contact_id: nullableString,
    self_profile_id: nullableString,
    platform: z.string(),
    source_url: z.string(),
    resolved_url: z.string(),
    profile_json: z.string(),
    sections_json: z.string(),
    summary_json: nullableString,
    visual_insights_json: nullableString,
    archive_digest_json: nullableString,
    screenshot_asset_id: nullableString,
    status: z.string(),
    created_at: finiteInt,
    updated_at: finiteInt,
  })
  .superRefine((row, ctx) => {
    if (row.owner_type === "contact") {
      if (!row.contact_id || row.self_profile_id !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "social_snapshots 当 owner_type='contact' 时，contact_id 必须非空且 self_profile_id 必须为 null",
        });
      }
    } else if (row.owner_type === "self") {
      if (row.contact_id !== null || !row.self_profile_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "social_snapshots 当 owner_type='self' 时，self_profile_id 必须非空且 contact_id 必须为 null",
        });
      }
    }
  });

export const AgentConversationRowSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  last_contact_id: nullableString,
  pinned: z.union([z.literal(0), z.literal(1)]),
  created_at: finiteInt,
  updated_at: finiteInt,
});

export const AgentMessageRowSchema = z.object({
  id: z.string().min(1),
  conversation_id: z.string().min(1),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
  status: z.enum(["streaming", "completed", "aborted", "error"]),
  attachments_json: nullableString,
  tool_calls_json: nullableString,
  artifacts_json: nullableString,
  links_json: nullableString,
  error_message: nullableString,
  created_at: finiteInt,
  updated_at: finiteInt,
});

export const BackupTablesSchema = z.object({
  self_profiles: z.array(SelfProfileRowSchema),
  self_style_samples: z.array(SelfStyleSampleRowSchema),
  app_settings: z.array(AppSettingRowSchema),
  contacts: z.array(ContactRowSchema),
  contact_traits: z.array(ContactTraitRowSchema),
  media_assets: z.array(MediaAssetRowSchema),
  chat_sessions: z.array(ChatSessionRowSchema),
  chat_messages: z.array(ChatMessageRowSchema),
  memory_facts: z.array(MemoryFactRowSchema),
  episodic_lessons: z.array(EpisodicLessonRowSchema),
  profile_change_proposals: z.array(ProfileChangeProposalRowSchema),
  simulations: z.array(SimulationRowSchema),
  social_snapshots: z.array(SocialSnapshotRowSchema),
  agent_conversations: z.array(AgentConversationRowSchema).default([]),
  agent_messages: z.array(AgentMessageRowSchema).default([]),
});

export type BackupDatabaseTables = z.infer<typeof BackupTablesSchema>;

export const BackupDatabaseDumpSchema = z.object({
  formatVersion: z.literal(BACKUP_FORMAT_VERSION),
  schemaVersion: z.number().int().min(1),
  tables: BackupTablesSchema,
});

export type BackupDatabaseDump = z.infer<typeof BackupDatabaseDumpSchema>;

const RuntimePlatformSchema = z.enum(["web", "desktop", "android", "ios"]);
const Sha256HexSchema = z.string().regex(/^[a-f0-9]{64}$/i);

export const BackupManifestSchema = z.object({
  formatVersion: z.literal(BACKUP_FORMAT_VERSION),
  schemaVersion: z.number().int().min(1),
  appVersion: z.string().min(1).max(64),
  appBuild: z.preprocess(
    (v) => (v === null ? undefined : v),
    z.string().min(1).max(32).optional()
  ),
  sourcePlatform: RuntimePlatformSchema as z.ZodType<RuntimePlatform>,
  exportedAt: z.string().min(1).max(64),
  includeMediaAssets: z.boolean(),
  counts: z.record(z.string(), z.number().int().min(0)),
  totalMediaBytes: z.number().int().min(0),
  mediaCount: z.number().int().min(0),
  databaseSha256: Sha256HexSchema,
  mediaChecksums: z.record(z.string(), Sha256HexSchema),
}) as z.ZodType<BackupManifest>;

export const TABLE_COLUMNS: Record<BackupTableName, readonly string[]> = {
  self_profiles: [
    "id",
    "name",
    "surface_style",
    "core_persona",
    "anti_patterns",
    "life_profile",
    "updated_at",
  ],
  self_style_samples: [
    "id",
    "profile_id",
    "scenario_tag",
    "context_prompt",
    "my_actual_reply",
    "why_it_works",
    "created_at",
  ],
  app_settings: ["key", "value_json", "updated_at"],
  contacts: [
    "id",
    "nickname",
    "avatar_asset_id",
    "relationship_stage",
    "current_goal",
    "summary_note",
    "created_at",
    "updated_at",
  ],
  contact_traits: [
    "id",
    "contact_id",
    "category",
    "trait_key",
    "trait_value",
    "source_type",
    "confidence",
    "status",
    "evidence_ref",
    "supersedes_trait_id",
    "created_at",
    "updated_at",
  ],
  media_assets: [
    "id",
    "contact_id",
    "asset_type",
    "file_path",
    "sha256",
    "vlm_raw_json",
    "created_at",
  ],
  chat_sessions: [
    "id",
    "contact_id",
    "source",
    "title",
    "summary",
    "mood_arc",
    "occurred_at",
    "extraction_status",
    "created_at",
  ],
  chat_messages: [
    "id",
    "session_id",
    "contact_id",
    "sender",
    "msg_type",
    "content",
    "quoted_content",
    "seq_order",
    "sent_at_label",
  ],
  memory_facts: [
    "id",
    "contact_id",
    "category",
    "fact_text",
    "importance",
    "is_active",
    "source_session_id",
    "created_at",
  ],
  episodic_lessons: [
    "id",
    "contact_id",
    "polarity",
    "scenario_tag",
    "trigger_action",
    "target_reaction",
    "actionable_rule",
    "evidence_count",
    "source_session_id",
    "created_at",
  ],
  profile_change_proposals: [
    "id",
    "contact_id",
    "source_session_id",
    "action",
    "target_trait_id",
    "proposed_payload",
    "reasoning",
    "status",
    "created_at",
  ],
  simulations: [
    "id",
    "contact_id",
    "mode",
    "stage_snapshot",
    "user_goal",
    "input_context",
    "retrieved_refs",
    "output_json",
    "selected_option_idx",
    "user_feedback",
    "feedback_note",
    "created_at",
  ],
  social_snapshots: [
    "id",
    "owner_type",
    "contact_id",
    "self_profile_id",
    "platform",
    "source_url",
    "resolved_url",
    "profile_json",
    "sections_json",
    "summary_json",
    "visual_insights_json",
    "archive_digest_json",
    "screenshot_asset_id",
    "status",
    "created_at",
    "updated_at",
  ],
  agent_conversations: [
    "id",
    "title",
    "last_contact_id",
    "pinned",
    "created_at",
    "updated_at",
  ],
  agent_messages: [
    "id",
    "conversation_id",
    "role",
    "content",
    "status",
    "attachments_json",
    "tool_calls_json",
    "artifacts_json",
    "links_json",
    "error_message",
    "created_at",
    "updated_at",
  ],
};

export function computeBackupCounts(
  tables: BackupDatabaseTables
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const table of BACKUP_TABLES_IN_ORDER) {
    counts[table] = tables[table].length;
  }
  counts.records =
    tables.chat_sessions.length +
    tables.chat_messages.length +
    tables.memory_facts.length +
    tables.episodic_lessons.length +
    tables.profile_change_proposals.length +
    tables.simulations.length +
    tables.social_snapshots.length +
    tables.agent_conversations.length +
    tables.agent_messages.length;
  return counts;
}
