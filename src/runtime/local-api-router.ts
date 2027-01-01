import { z, ZodError } from "zod";
import { getDefaultDbAdapter, getDefaultMediaStoreAdapter } from "@/db/adapter";
import {
  AppSettingsUpdateSchema,
  createAgentConversation,
  createChatSessionWithMessages,
  createContact,
  createContactTrait,
  createEpisodicLessonIdempotent,
  createMemoryFacts,
  createStyleSample,
  deleteAgentConversation,
  deleteContact,
  deleteContactTrait,
  deleteEpisodicLesson,
  deleteMemoryFact,
  deleteStyleSample,
  getAgentConversationById,
  getAppSettingsSnapshot,
  getContactById,
  getMediaAssetById,
  getSelfProfile,
  getSelfSocialSnapshotById,
  getSocialSnapshotForOwner,
  getWorkspaceOverview,
  listAgentConversations,
  listAgentMessages,
  listChatSessions,
  listContacts,
  listContactTraits,
  listEpisodicLessons,
  listMemoryFacts,
  listProposals,
  listSelfSocialSnapshots,
  listSimulations,
  listSocialSnapshots,
  listStyleSamples,
  resolveProposal,
  saveMediaAsset,
  saveQuickCueToContact,
  updateAgentConversation,
  updateContact,
  updateContactTrait,
  updateSelfSocialSnapshotSummary,
  updateSimulationFeedback,
  updateSocialMediaAnalysisSettings,
  updateUiPreferences,
  upsertSelfProfile,
} from "@/db/repositories";
import {
  AgentConfirmError,
  executeAgentConfirmation,
} from "@/lib/agent/confirm";
import {
  abortAllActiveAgentRuns,
  abortConversationRun,
  beginAgentMaintenance,
  createAgentTurnNdjsonResponse,
  endAgentMaintenance,
  hasActiveAgentRuns,
  isConversationBusy,
} from "@/lib/agent/engine";
import {
  hydrateAgentMessage,
  type AgentHostAdapter,
  type AgentHostSocialCollectStatusResult,
} from "@/lib/agent/types";
import type { MobileApiHandler } from "@/lib/api-client";
import { AiConfigError, getAiStatus } from "@/lib/ai/client";
import {
  AIMemoryApplyRequestSchema,
  AIMemoryImportError,
  AIMemoryParseRequestSchema,
  applyExternalAIMemory,
  parseExternalAIMemory,
} from "@/lib/ai-memory-import";
import {
  AiConsentRequiredError,
  PrivacyPolicyRequiredError,
  acceptDesktopCaptureConsent,
  acceptPrivacyPolicy,
  acceptSocialCollectNotice,
  assertAiConsentForTargets,
  assertPrivacyPolicyAccepted,
  declinePrivacyPolicy,
  getComplianceStatusSummary,
  grantAiConsent,
  revokeAiConsent,
  revokeDesktopCaptureConsent,
  revokePrivacyPolicy,
} from "@/lib/compliance";
import {
  CoachHandoffDraftSchema,
  QuickCueRequestSchema,
  SaveQuickCueRequestSchema,
  SimulateRequestSchema,
} from "@/lib/ai/schemas";
import {
  distillSelfProfileFromChats,
  extractColdStartProfile,
  extractMemoryFromSession,
  parseChatToMessages,
  runQuickCueWorkflow,
  runSimulationWorkflow,
} from "@/lib/ai/workflows";
import { buildBackupArchive } from "@/lib/backup/exporter";
import { importBackupArchive, inspectBackupArchive } from "@/lib/backup/importer";
import { BACKUP_LIMITS, BackupError, detectSafeRasterMagic, isExtensionCompatibleWithDetected, type BackupSizeLimits } from "@/lib/backup/schema";
import {
  resetDatabaseForLocalReset,
  ResetLocalDataRequestSchema,
  type ResetLocalDataResponse,
} from "@/lib/local-reset";
import { MEMORY_LIMITS, SandboxDraftMissingError } from "@/lib/simulation-utils";
import {
  SnapshotBuildError,
  buildContactSocialSnapshotProfile,
  buildSelfSocialSnapshotProfile,
} from "@/lib/social/snapshot-builder";
import { parseSocialInput } from "@/lib/social/url-client";
import type {
  EnvConnectionTestResponse,
  EnvSettingsResponse,
  EnvSettingsUpdatePayload,
  RuntimeDeploymentMode,
  RuntimePlatform,
  SelfSocialFusionDraft,
  SocialBrowserRuntimeStatus,
  SocialCollectJobState,
  SocialCollectOwnerType,
  SocialPlatform,
  SocialSectionKey,
  SocialSnapshotSummary,
} from "@/types/domain";
import type { SocialSessionLoginResponse, SocialSessionsStatusResponse } from "@/lib/social/session-hints";

type SocialSessionAction =
  | { type: "login"; platform: SocialPlatform }
  | { type: "close" }
  | { type: "clear"; platform: SocialPlatform | "all" };

export interface LocalApiRouterHost {
  platform: RuntimePlatform;
  deploymentMode: RuntimeDeploymentMode;
  settings: {
    read(): Promise<EnvSettingsResponse>;
    update(payload: EnvSettingsUpdatePayload): Promise<EnvSettingsResponse>;
    test(target: "deepseek" | "vision" | "all", signal?: AbortSignal): Promise<EnvConnectionTestResponse>;
    clearKeys(): Promise<void>;
  };
  storage: {
    getStatus(): Promise<{ dbPath?: string; usageBytes?: number; quotaBytes?: number; label?: string }>;
    compact(): Promise<void>;
    clearMedia(): Promise<number | void>;
    clearSafetyBackups(): Promise<number | void>;
    createPreRestoreBackup?(): Promise<string | null>;
    onDataChanged?(event: "reset" | "restore"): void;
  };
  social: {
    supported: boolean;
    agentHost: AgentHostAdapter;
    getStatus(contactId?: string, jobId?: string, ownerType?: SocialCollectOwnerType): Promise<AgentHostSocialCollectStatusResult>;
    startJob(params: {
      ownerType: SocialCollectOwnerType;
      contactId?: string;
      contactNickname?: string;
      selfProfileId?: string;
      ownerLabel?: string;
      inputText: string;
      selectedIndex?: number;
      sections?: Partial<Record<SocialSectionKey, boolean>>;
      maxItemsPerSection?: number | null;
      forceVisible?: boolean;
    }): Promise<SocialCollectJobState>;
    action(jobId: string, action: string, ownerId: string, ownerType: SocialCollectOwnerType): Promise<SocialCollectJobState>;
    closeBrowser(): Promise<{ closed: boolean; browser: SocialBrowserRuntimeStatus }>;
    openDebugBrowser(url?: string): Promise<{ browser: SocialBrowserRuntimeStatus; url: string }>;
    getSessions(): Promise<SocialSessionsStatusResponse>;
    sessionAction(action: SocialSessionAction): Promise<SocialSessionsStatusResponse | SocialSessionLoginResponse>;
    clearAllSessions(): Promise<void>;
  };
  backupLimits?: BackupSizeLimits;
  sanitizeErrorMessage?(err: unknown): string;
}

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

class LocalHttpError extends Error {
  statusCode: number;
  code?: string;
  details?: unknown;

  constructor(
    statusCode: number,
    message: string,
    code?: string,
    details?: unknown
  ) {
    super(message);
    this.name = "LocalHttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: HeadersInit
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...NO_STORE_HEADERS,
      ...(extraHeaders ?? {}),
    },
  });
}

function handleLocalError(err: unknown, sanitize?: (err: unknown) => string): Response {
  if (err instanceof PrivacyPolicyRequiredError) {
    return jsonResponse(
      {
        error: err.message,
        code: err.code,
        requiredVersion: err.requiredVersion,
      },
      err.statusCode
    );
  }
  if (err instanceof AiConsentRequiredError) {
    return jsonResponse(
      {
        error: err.message,
        code: err.code,
        reason: err.reason,
        requiredVersion: err.requiredVersion,
        missingOrigins: err.missingOrigins,
        endpoints: err.endpoints,
      },
      err.statusCode
    );
  }
  if (err instanceof SandboxDraftMissingError) {
    return jsonResponse(
      {
        error: err.message,
        code: err.code,
        parsedTranscript: err.parsedTranscript,
      },
      err.statusCode
    );
  }
  if (err instanceof LocalHttpError) {
    return jsonResponse(
      {
        error: err.message,
        ...(err.code !== undefined ? { code: err.code } : {}),
        ...(!sanitize && err.details !== undefined ? { details: err.details } : {}),
      },
      err.statusCode
    );
  }
  if (err instanceof AgentConfirmError) {
    return jsonResponse(
      { error: err.message, code: err.code },
      err.statusCode
    );
  }
  if (err instanceof SnapshotBuildError) {
    return jsonResponse(
      { error: err.message, code: err.code },
      err.statusCode
    );
  }
  if (err instanceof BackupError) {
    return jsonResponse(
      { error: sanitize ? "无法处理此备份，请检查文件后重试。" : err.message, code: err.code },
      err.statusCode
    );
  }
  if (err instanceof AiConfigError) {
    return jsonResponse({ error: err.message }, err.statusCode);
  }
  if (err instanceof ZodError) {
    return jsonResponse(
      {
        error: "请求参数校验失败",
        ...(!sanitize ? { details: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`) } : {}),
      },
      400
    );
  }
  if (err && typeof err === "object" && "statusCode" in err) {
    const maybe = err as { statusCode?: unknown; message?: unknown; code?: unknown };
    if (typeof maybe.statusCode === "number" && typeof maybe.message === "string") {
      return jsonResponse(
        {
          error: sanitize ? sanitize(err) : maybe.message,
          ...(typeof maybe.code === "string" ? { code: maybe.code } : {}),
        },
        maybe.statusCode
      );
    }
  }
  if (sanitize) {
    const status = err instanceof Error && "status" in err ? err.status : undefined;
    return jsonResponse(
      { error: sanitize(err) },
      typeof status === "number" && status >= 400 && status <= 599 ? status : 500
    );
  }
  const message =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : "本地处理失败";

  if (message.startsWith("VALIDATION_ERROR:")) {
    const rest = message.slice("VALIDATION_ERROR:".length);
    const sepIdx = rest.indexOf(":");
    const hasCode = sepIdx > 0 && /^[a-z0-9_]+$/i.test(rest.slice(0, sepIdx));
    const code = hasCode ? rest.slice(0, sepIdx) : "validation_error";
    const text = (hasCode ? rest.slice(sepIdx + 1) : rest).trim();
    return jsonResponse({ error: text, code }, 400);
  }
  if (message.startsWith("CONFIG_ERROR:")) {
    const rest = message.slice("CONFIG_ERROR:".length);
    const sepIdx = rest.indexOf(":");
    const hasCode = sepIdx > 0 && /^[a-z0-9_]+$/i.test(rest.slice(0, sepIdx));
    const code = hasCode ? rest.slice(0, sepIdx) : "config_error";
    const text = (hasCode ? rest.slice(sepIdx + 1) : rest).trim();
    return jsonResponse({ error: text, code }, 400);
  }
  if (message.startsWith("RATE_LIMITED:")) {
    const rest = message.slice("RATE_LIMITED:".length);
    const sepIdx = rest.indexOf(":");
    let retryAfterMs: number | undefined;
    let text = rest.trim();
    if (sepIdx > 0 && /^\d+$/.test(rest.slice(0, sepIdx).trim())) {
      retryAfterMs = Number(rest.slice(0, sepIdx).trim());
      text = rest.slice(sepIdx + 1).trim();
    }
    return jsonResponse(
      {
        error: text,
        code: "rate_limited",
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      },
      429
    );
  }
  console.error("[Local API Router Error]", err);
  return jsonResponse({ error: message }, 500);
}

function assertNotAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

async function readJsonBody(init?: RequestInit): Promise<unknown> {
  if (!init?.body) {
    throw new LocalHttpError(400, "请求体不能为空。", "invalid_json");
  }
  if (typeof init.body === "string") {
    try {
      return JSON.parse(init.body);
    } catch {
      throw new LocalHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }
  }
  try {
    const text = await new Response(init.body).text();
    return JSON.parse(text);
  } catch {
    throw new LocalHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
  }
}

async function readOptionalJsonBody(init?: RequestInit): Promise<unknown> {
  if (!init?.body) return undefined;
  const text =
    typeof init.body === "string"
      ? init.body
      : await new Response(init.body).text();
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new LocalHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
  }
}

async function readBackupBytes(init: RequestInit | undefined, maxArchiveBytes: number): Promise<Uint8Array> {
  if (!init?.body) {
    throw new LocalHttpError(400, "上传的备份文件为空", "invalid_archive");
  }

  let bytes: Uint8Array;
  if (init.body instanceof FormData) {
    const file = init.body.get("file");
    if (!(file instanceof File)) {
      throw new LocalHttpError(
        400,
        "请在表单字段 file 中上传 .seecue（兼容 .newmeet / .zip）备份文件",
        "invalid_archive"
      );
    }
    if (file.size > maxArchiveBytes) {
      throw new LocalHttpError(413, "备份文件过大", "too_large");
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  } else if (init.body instanceof Uint8Array) {
    bytes = init.body;
  } else if (init.body instanceof ArrayBuffer) {
    bytes = new Uint8Array(init.body);
  } else {
    if (init.body instanceof Blob && init.body.size > maxArchiveBytes) {
      throw new LocalHttpError(413, "备份文件过大", "too_large");
    }
    const reader = new Response(init.body).body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxArchiveBytes) {
          await reader.cancel().catch(() => {});
          throw new LocalHttpError(413, "备份文件过大", "too_large");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  }

  if (bytes.byteLength === 0) {
    throw new LocalHttpError(400, "上传的备份文件为空", "invalid_archive");
  }
  if (bytes.byteLength > maxArchiveBytes) {
    throw new LocalHttpError(413, "备份文件过大", "too_large");
  }
  return bytes;
}

let maintenanceLockActive = false;
async function withMaintenanceLock<T>(
  fn: () => Promise<T>,
  options?: { busyMessage?: string; busyCode?: string }
): Promise<T> {
  if (maintenanceLockActive) {
    throw new LocalHttpError(
      409,
      options?.busyMessage || "正在执行数据维护任务（备份、恢复或清除），请稍候再试。",
      options?.busyCode || "reset_busy"
    );
  }
  maintenanceLockActive = true;
  try {
    return await fn();
  } finally {
    maintenanceLockActive = false;
  }
}

function withBackupLock<T>(fn: () => Promise<T>): Promise<T> {
  return withMaintenanceLock(fn, {
    busyMessage: "正在执行备份导出或恢复任务，请稍候再试。",
    busyCode: "backup_busy",
  });
}


function formatExportFilename(isoTimestamp: string): string {
  const datePart = isoTimestamp.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return `seecue-backup-${datePart}.seecue`;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `seecue-backup-${y}-${m}-${d}.seecue`;
}

// ==========================================
// Validation Schemas (matching Next.js API routes)
// ==========================================

const CreateContactSchema = z.object({
  nickname: z.string().min(1, "请填写对方昵称或代号"),
  relationshipStage: z
    .enum(["initial", "warming", "flirting", "cooling", "dating", "work", "friend"])
    .optional(),
  currentGoal: z.string().optional(),
  summaryNote: z.string().optional(),
});

const UpdateContactSchema = z.object({
  nickname: z.string().trim().min(1).optional(),
  relationshipStage: z
    .enum(["initial", "warming", "flirting", "cooling", "dating", "work", "friend"])
    .optional(),
  currentGoal: z.string().nullable().optional(),
  summaryNote: z.string().nullable().optional(),
});

const ColdStartSchema = z.object({
  rawText: z.string().optional(),
  imageDataUrls: z.array(z.string()).max(6).optional(),
  assetType: z.enum(["social_profile", "moments"]).default("moments"),
});

const CreateTraitSchema = z.object({
  category: z.enum([
    "interest",
    "aesthetic",
    "personality",
    "comm_style",
    "boundary",
    "background",
  ]),
  traitKey: z.string().min(1),
  traitValue: z.string().min(1),
  sourceType: z
    .enum(["cold_start_social", "real_chat", "user_manual"])
    .default("user_manual"),
  confidence: z.enum(["low", "medium", "high"]).default("medium"),
  status: z
    .enum(["hypothesis", "verified", "contradicted", "archived"])
    .default("verified"),
});

const PatchTraitSchema = z.object({
  traitId: z.string().min(1),
  traitKey: z.string().min(1).optional(),
  traitValue: z.string().min(1).optional(),
  confidence: z.enum(["low", "medium", "high"]).optional(),
  status: z
    .enum(["hypothesis", "verified", "contradicted", "archived"])
    .optional(),
});

const AddMemorySchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("fact"),
    category: z.enum(["preference", "event", "schedule", "person", "taboo"]),
    factText: z.string().trim().min(1).max(MEMORY_LIMITS.factText),
    importance: z.number().int().min(1).max(5).default(3),
  }),
  z.object({
    type: z.literal("lesson"),
    polarity: z.enum(["positive", "negative"]),
    scenarioTag: z.string().trim().min(1).max(MEMORY_LIMITS.scenarioTag),
    triggerAction: z.string().trim().min(1).max(MEMORY_LIMITS.triggerAction),
    targetReaction: z.string().trim().min(1).max(MEMORY_LIMITS.targetReaction),
    actionableRule: z.string().trim().min(1).max(MEMORY_LIMITS.actionableRule),
  }),
]);

const ResolveProposalSchema = z.object({
  proposalId: z.string().min(1),
  decision: z.enum(["accepted", "rejected"]),
});

const SelfLifeProfileSchema = z.object({
  interests: z.array(z.string().max(60)).max(12),
  lifestyle: z.string().max(200),
  appearanceAndStyle: z.string().max(200),
  publicExpressionStyle: z.string().max(160),
  publicImpression: z.string().max(200),
  valueHighlights: z.array(z.string().max(80)).max(8),
  selfBioSummary: z.string().max(120),
  sourceSummary: z
    .object({
      lastMergedAt: z.number().finite().optional(),
      mergedSnapshotIds: z.array(z.string().max(80)).max(50).optional(),
    })
    .optional(),
});

const UpdateSelfProfileSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  surfaceStyle: z.object({
    sentenceLength: z.string(),
    punctuationHabit: z.string(),
    catchphrases: z.array(z.string()),
    emojiHabit: z.string(),
    chunkingHabit: z.string(),
  }),
  corePersona: z.object({
    humorStyle: z.string(),
    expressionBoundary: z.string(),
    socialVibe: z.string(),
  }),
  antiPatterns: z.array(z.string()),
  lifeProfile: SelfLifeProfileSchema.optional(),
});

const DistillSchema = z.object({
  rawChatText: z.string().min(20, "请至少粘贴 20 字以上的历史聊天记录以便提取风格"),
});

const CreateSampleSchema = z.object({
  scenarioTag: z.string().min(1),
  contextPrompt: z.string().min(1),
  myActualReply: z.string().min(1),
  whyItWorks: z.string().optional(),
});

const PatchSelfSocialSnapshotSchema = z.object({
  fusionStatus: z.enum(["pending", "merged", "dismissed"]),
  mergedCount: z.number().int().min(0).max(100).optional(),
});

const ParseChatSchema = z.object({
  contactId: z.string().min(1),
  rawText: z.string().optional(),
  imageDataUrls: z.array(z.string()).max(6).optional(),
});

const CommitIngestSchema = z.object({
  contactId: z.string().min(1),
  source: z.enum(["screenshot", "text_paste", "csv"]).default("text_paste"),
  title: z.string().optional(),
  runExtraction: z.boolean().default(true),
  messages: z
    .array(
      z.object({
        sender: z.enum(["self", "target", "system"]),
        msgType: z.enum(["text", "sticker", "image_desc", "quote"]).default("text"),
        content: z.string().min(1),
        quotedContent: z.string().nullable().optional(),
        sentAtLabel: z.string().nullable().optional(),
      })
    )
    .min(1, "至少需要 1 条消息才能归档"),
});

const FeedbackSchema = z.object({
  simulationId: z.string().min(1),
  selectedOptionIdx: z.number().int().min(0).max(5).nullable().optional(),
  userFeedback: z
    .enum(["adopted", "ooc", "too_cringey", "worked", "backfired"])
    .nullable()
    .optional(),
  feedbackNote: z.string().nullable().optional(),
});

const EnvTestSchema = z
  .object({
    target: z.enum(["deepseek", "vision", "all"]).default("all"),
  })
  .strict();

const ComplianceActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("accept_privacy_policy"),
      version: z.number().int().min(1).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("decline_privacy_policy"),
    })
    .strict(),
  z
    .object({
      action: z.literal("grant_ai_consent"),
      version: z.number().int().min(1).optional(),
      origins: z.array(z.string().min(1)).min(1, "至少需要指定一个 AI 服务地址"),
    })
    .strict(),
  z
    .object({
      action: z.literal("revoke_ai_consent"),
      origins: z.array(z.string().min(1)).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("revoke_privacy_policy"),
    })
    .strict(),
  z
    .object({
      action: z.literal("accept_social_collect_notice"),
      version: z.number().int().min(1).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("accept_desktop_capture"),
    })
    .strict(),
  z
    .object({
      action: z.literal("revoke_desktop_capture"),
    })
    .strict(),
]);

const MaxItemsPerSectionSchema = z
  .number()
  .int()
  .positive()
  .refine(Number.isSafeInteger, "必须是安全正整数")
  .nullable()
  .optional();

const BuildSocialProfileSchema = z.object({
  snapshotId: z.string().min(1),
  includeSections: z
    .object({
      posts: z.boolean().default(true),
      recommends: z.boolean().default(true),
      likes: z.boolean().default(true),
      favorites: z.boolean().default(true),
    })
    .optional(),
  excludedItemIds: z.array(z.string().max(120)).max(50_000).optional(),
  supplementaryNote: z.string().max(4000).optional(),
  replaceExistingForSnapshot: z.boolean().default(false),
});

const BuildSelfSocialSchema = z.object({
  snapshotId: z.string().min(1),
  includeSections: z
    .object({
      posts: z.boolean().optional(),
      recommends: z.boolean().optional(),
      likes: z.boolean().optional(),
      favorites: z.boolean().optional(),
    })
    .optional(),
  excludedItemIds: z.array(z.string().max(120)).max(50_000).optional(),
});

const StartSocialCollectSchema = z.object({
  inputText: z.string().min(1, "请粘贴社交媒体主页链接或分享口令").max(4000),
  selectedIndex: z.number().int().min(0).max(20).optional(),
  sections: z
    .object({
      posts: z.boolean().optional(),
      recommends: z.boolean().optional(),
      likes: z.boolean().optional(),
      favorites: z.boolean().optional(),
    })
    .optional(),
  maxItemsPerSection: MaxItemsPerSectionSchema,
  forceVisible: z.boolean().optional(),
});

const SelfSocialCollectSchema = z
  .object({
    url: z.string().min(1).max(4000).optional(),
    inputText: z.string().min(1).max(4000).optional(),
    platform: z.enum(["douyin", "xiaohongshu", "weibo"]).optional(),
    selectedIndex: z.number().int().min(0).max(20).optional(),
    sections: z
      .union([
        z.array(z.enum(["posts", "recommends", "likes", "favorites"])),
        z.object({
          posts: z.boolean().optional(),
          recommends: z.boolean().optional(),
          likes: z.boolean().optional(),
          favorites: z.boolean().optional(),
        }),
      ])
      .optional(),
    maxItemsPerSection: MaxItemsPerSectionSchema,
    forceVisible: z.boolean().optional(),
  })
  .refine((data) => Boolean(data.url?.trim() || data.inputText?.trim()), {
    message: "请粘贴你的社交媒体主页链接（如抖音、小红书或微博主页）",
  });

const SocialActionSchema = z.object({
  action: z.enum([
    "open_visible",
    "resume",
    "capture_current",
    "cancel",
    "skip_deep_dive",
    "finish_early",
  ]),
  contactId: z.string().min(1).optional(),
  ownerType: z.enum(["contact", "self"]).optional(),
});

const OpenDebugSchema = z
  .object({
    url: z.string().max(1000).optional(),
  })
  .optional();

const CreateAgentConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(80).optional(),
    lastContactId: z.string().trim().min(1).nullable().optional(),
  })
  .optional();

const PatchAgentConversationSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  pinned: z.boolean().optional(),
  lastContactId: z.string().trim().min(1).nullable().optional(),
});

const SendAgentMessageSchema = z.object({
  content: z.string().max(8000).default(""),
  imageDataUrls: z.array(z.string().min(1)).max(4).optional(),
  activeContactId: z.string().trim().min(1).optional(),
  handoffContext: CoachHandoffDraftSchema.optional(),
});

const AgentConfirmSchema = z.object({
  messageId: z.string().trim().min(1),
  confirmationId: z.string().trim().min(1),
  decision: z.enum(["confirm", "cancel"]),
});

// ==========================================
// Local API Router
// ==========================================

export function createLocalApiRouter(host: LocalApiRouterHost): MobileApiHandler {
  const { platform, deploymentMode, settings, storage, social, backupLimits, sanitizeErrorMessage } = host;
  const maxArchiveBytes = backupLimits?.maxArchiveBytes ?? BACKUP_LIMITS.MAX_ARCHIVE_BYTES;
  const runtime = deploymentMode === "public-web" ? { platform, deploymentMode } : { platform };
  const handleLocalApiRequest: MobileApiHandler = async (input, init) => {
    try {
      const signal = init?.signal ?? undefined;
      assertNotAborted(signal);

      const method = (init?.method || "GET").toUpperCase();
      const url = new URL(input, "http://newmeet.local");
      const pathname = url.pathname.replace(/\/+$/, "") || "/";

      // GET /api/health
      if (pathname === "/api/health" && method === "GET") {
        const db = getDefaultDbAdapter();
        const [row, status] = await Promise.all([
          db.get<{ cnt: number }>("SELECT COUNT(*) as cnt FROM contacts"),
          storage.getStatus(),
        ]);
        assertNotAborted(signal);
        return jsonResponse({
          ok: true,
          dbPath: status.dbPath,
          dbRestartRequired: false,
          contactsCount: Number(row?.cnt ?? 0),
          storageUsedBytes: status.usageBytes,
          ...(deploymentMode === "public-web" ? {
            deploymentMode,
            storage: { kind: "browser", usageBytes: status.usageBytes, quotaBytes: status.quotaBytes, label: status.label },
          } : {}),
          ai: getAiStatus(),
          runtime,
        });
      }

      const mediaMatch = pathname.match(/^\/api\/media-assets\/([^/]+)$/);
      if (mediaMatch && method === "GET") {
        const id = mediaMatch[1];
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
          throw new LocalHttpError(400, "无效的图片编号", "invalid_media_id");
        }
        const asset = await getMediaAssetById(id);
        const bytes = asset?.filePath
          ? await getDefaultMediaStoreAdapter().readBuffer(asset.filePath).catch(() => null)
          : null;
        if (!asset || !bytes) {
          throw new LocalHttpError(404, "图片文件不存在", "media_not_found");
        }
        const raster = detectSafeRasterMagic(bytes);
        const ext = asset.filePath.split(".").at(-1) ?? "";
        if (!raster || !isExtensionCompatibleWithDetected(ext, raster)) {
          throw new LocalHttpError(415, "不支持的图片格式", "invalid_media");
        }
        return new Response(new Uint8Array(bytes), {
          headers: {
            ...NO_STORE_HEADERS,
            "Content-Type": raster.mime,
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      // GET /api/overview
      if (pathname === "/api/overview" && method === "GET") {
        const ai = getAiStatus();
        const overview = await getWorkspaceOverview(ai);
        assertNotAborted(signal);
        return jsonResponse(overview);
      }

      // /api/contacts
      if (pathname === "/api/contacts") {
        if (method === "GET") {
          const contacts = await listContacts();
          return jsonResponse({ contacts });
        }
        if (method === "POST") {
          const parsed = CreateContactSchema.parse(await readJsonBody(init));
          const contact = await createContact(parsed);
          return jsonResponse({ contact }, 201);
        }
      }

      // /api/contacts/:id
      const contactMatch = pathname.match(/^\/api\/contacts\/([^/]+)$/);
      if (contactMatch) {
        const id = decodeURIComponent(contactMatch[1]);
        if (method === "GET") {
          const contact = await getContactById(id);
          if (!contact) {
            return jsonResponse({ error: "联系人不存在" }, 404);
          }
          const [
            traits,
            proposals,
            sessions,
            facts,
            lessons,
            simulations,
            socialSnapshots,
          ] = await Promise.all([
            listContactTraits(id),
            listProposals(id, "pending"),
            listChatSessions(id),
            listMemoryFacts(id),
            listEpisodicLessons(id),
            listSimulations(id, 50),
            listSocialSnapshots(id, 5),
          ]);
          return jsonResponse({
            contact,
            traits,
            proposals,
            sessions,
            facts,
            lessons,
            simulations,
            socialSnapshots,
          });
        }
        if (method === "PATCH") {
          const parsed = UpdateContactSchema.parse(await readJsonBody(init));
          const contact = await updateContact(id, parsed);
          if (!contact) {
            return jsonResponse({ error: "联系人不存在" }, 404);
          }
          return jsonResponse({ contact });
        }
        if (method === "DELETE") {
          await deleteContact(id);
          return jsonResponse({ ok: true });
        }
      }

      // POST /api/contacts/:id/cold-start
      const coldStartMatch = pathname.match(/^\/api\/contacts\/([^/]+)\/cold-start$/);
      if (coldStartMatch && method === "POST") {
        const id = decodeURIComponent(coldStartMatch[1]);
        const contact = await getContactById(id);
        if (!contact) {
          return jsonResponse({ error: "联系人不存在" }, 404);
        }
        const parsed = ColdStartSchema.parse(await readJsonBody(init));
        if (
          !parsed.rawText?.trim() &&
          (!parsed.imageDataUrls || parsed.imageDataUrls.length === 0)
        ) {
          return jsonResponse(
            { error: "请粘贴公开简介/朋友圈文案，或上传/粘贴截图" },
            400
          );
        }
        const hasImages = Boolean(
          parsed.imageDataUrls && parsed.imageDataUrls.length > 0
        );
        await assertAiConsentForTargets(
          hasImages ? ["deepseek", "vision"] : ["deepseek"]
        );
        const extracted = await extractColdStartProfile({
          contactNickname: contact.nickname,
          rawText: parsed.rawText,
          imageDataUrls: parsed.imageDataUrls,
        });
        assertNotAborted(signal);

        const savedAssetIds: string[] = [];
        if (parsed.imageDataUrls?.length) {
          for (const dataUrl of parsed.imageDataUrls) {
            const asset = await saveMediaAsset({
              contactId: id,
              assetType: parsed.assetType,
              dataUrl,
              vlmRawJson: JSON.stringify(extracted),
            });
            savedAssetIds.push(asset.id);
          }
        }
        const createdTraits = [];
        for (const t of extracted.traits) {
          createdTraits.push(
            await createContactTrait({
              contactId: id,
              category: t.category,
              traitKey: t.traitKey,
              traitValue: t.traitValue,
              sourceType: "cold_start_social",
              confidence: "low",
              status: "hypothesis",
              evidenceRef: JSON.stringify({
                assetIds: savedAssetIds,
                snippet: t.evidenceSnippet,
              }),
            })
          );
        }
        return jsonResponse({
          traits: createdTraits,
          personaCautionNote: extracted.personaCautionNote,
          suggestedIcebreakers: extracted.suggestedIcebreakers,
        });
      }

      // /api/contacts/:id/traits
      const traitsMatch = pathname.match(/^\/api\/contacts\/([^/]+)\/traits$/);
      if (traitsMatch) {
        const id = decodeURIComponent(traitsMatch[1]);
        if (method === "POST") {
          const parsed = CreateTraitSchema.parse(await readJsonBody(init));
          const trait = await createContactTrait({ contactId: id, ...parsed });
          return jsonResponse({ trait }, 201);
        }
        if (method === "PATCH") {
          const { traitId, ...patch } = PatchTraitSchema.parse(
            await readJsonBody(init)
          );
          const trait = await updateContactTrait(traitId, patch);
          if (!trait) {
            return jsonResponse({ error: "画像条目不存在" }, 404);
          }
          return jsonResponse({ trait });
        }
        if (method === "DELETE") {
          const traitId = url.searchParams.get("traitId");
          if (!traitId) {
            return jsonResponse({ error: "缺少 traitId" }, 400);
          }
          await deleteContactTrait(traitId);
          return jsonResponse({ ok: true });
        }
      }

      // /api/contacts/:id/memory
      const memoryMatch = pathname.match(/^\/api\/contacts\/([^/]+)\/memory$/);
      if (memoryMatch) {
        const id = decodeURIComponent(memoryMatch[1]);
        if (method === "POST") {
          if (!(await getContactById(id))) {
            return jsonResponse({ error: "联系人不存在" }, 404);
          }
          const parsed = AddMemorySchema.parse(await readJsonBody(init));
          if (parsed.type === "fact") {
            const [fact] = await createMemoryFacts([
              {
                contactId: id,
                category: parsed.category,
                factText: parsed.factText,
                importance: parsed.importance,
              },
            ]);
            return jsonResponse({ fact }, 201);
          }
          const { lesson, deduplicated } = await createEpisodicLessonIdempotent({
            contactId: id,
            polarity: parsed.polarity,
            scenarioTag: parsed.scenarioTag,
            triggerAction: parsed.triggerAction,
            targetReaction: parsed.targetReaction,
            actionableRule: parsed.actionableRule,
          });
          return jsonResponse(
            { lesson, deduplicated },
            deduplicated ? 200 : 201
          );
        }
        if (method === "DELETE") {
          const type = url.searchParams.get("type");
          const itemId = url.searchParams.get("itemId");
          if (!type || !itemId) {
            return jsonResponse({ error: "缺少 type 或 itemId 参数" }, 400);
          }
          if (type === "fact") {
            await deleteMemoryFact(itemId, id);
          } else if (type === "lesson") {
            await deleteEpisodicLesson(itemId, id);
          } else {
            return jsonResponse({ error: "无效的 type 参数" }, 400);
          }
          return jsonResponse({ ok: true });
        }
      }

      // POST /api/contacts/:id/proposals
      const proposalsMatch = pathname.match(/^\/api\/contacts\/([^/]+)\/proposals$/);
      if (proposalsMatch && method === "POST") {
        const { proposalId, decision } = ResolveProposalSchema.parse(
          await readJsonBody(init)
        );
        const resolved = await resolveProposal(proposalId, decision);
        if (!resolved) {
          return jsonResponse({ error: "提案不存在" }, 404);
        }
        return jsonResponse({ proposal: resolved });
      }

      // /api/self-profile
      if (pathname === "/api/self-profile") {
        if (method === "GET") {
          const profile = await getSelfProfile("default");
          const [samples, socialSnapshots] = await Promise.all([
            listStyleSamples(profile.id),
            listSelfSocialSnapshots(profile.id, 10),
          ]);
          return jsonResponse({ profile, samples, socialSnapshots });
        }
        if (method === "PUT") {
          const parsed = UpdateSelfProfileSchema.parse(await readJsonBody(init));
          const profile = await upsertSelfProfile(parsed);
          const [samples, socialSnapshots] = await Promise.all([
            listStyleSamples(profile.id),
            listSelfSocialSnapshots(profile.id, 10),
          ]);
          return jsonResponse({ profile, samples, socialSnapshots });
        }
      }

      // POST /api/self-profile/distill
      if (pathname === "/api/self-profile/distill" && method === "POST") {
        const { rawChatText } = DistillSchema.parse(await readJsonBody(init));
        await assertAiConsentForTargets(["deepseek"]);
        const result = await distillSelfProfileFromChats(rawChatText);
        assertNotAborted(signal);
        return jsonResponse({ distilled: result });
      }

      // /api/self-profile/samples
      if (pathname === "/api/self-profile/samples") {
        if (method === "POST") {
          const parsed = CreateSampleSchema.parse(await readJsonBody(init));
          const sample = await createStyleSample(parsed);
          return jsonResponse({ sample }, 201);
        }
        if (method === "DELETE") {
          const id = url.searchParams.get("id");
          if (!id) {
            return jsonResponse({ error: "缺少 id 参数" }, 400);
          }
          await deleteStyleSample(id);
          return jsonResponse({ ok: true });
        }
      }

      // PATCH /api/self-profile/social-collect/snapshots/:snapshotId
      const selfSnapshotMatch = pathname.match(
        /^\/api\/self-profile\/social-collect\/snapshots\/([^/]+)$/
      );
      if (selfSnapshotMatch && method === "PATCH") {
        const snapshotId = decodeURIComponent(selfSnapshotMatch[1]);
        const parsed = PatchSelfSocialSnapshotSchema.parse(await readJsonBody(init));
        const snapshot = await getSelfSocialSnapshotById(snapshotId, "default");
        if (!snapshot || !snapshot.summary?.selfFusion) {
          throw new LocalHttpError(
            404,
            "本人社媒快照或融合草案不存在",
            "fusion_draft_not_found"
          );
        }
        const nextFusion: SelfSocialFusionDraft = {
          ...snapshot.summary.selfFusion,
          status: parsed.fusionStatus,
          ...(parsed.fusionStatus === "merged"
            ? {
                mergedAt: Date.now(),
                ...(parsed.mergedCount !== undefined
                  ? { mergedCount: parsed.mergedCount }
                  : {}),
              }
            : {}),
        };
        const nextSummary: SocialSnapshotSummary = {
          ...snapshot.summary,
          selfFusion: nextFusion,
        };
        const updatedSnapshot = await updateSelfSocialSnapshotSummary(
          snapshot.id,
          nextSummary
        );
        if (!updatedSnapshot) {
          throw new LocalHttpError(404, "本人社媒快照不存在", "snapshot_not_found");
        }
        return jsonResponse({ snapshot: updatedSnapshot });
      }

      // POST /api/ingest/parse
      if (pathname === "/api/ingest/parse" && method === "POST") {
        const parsed = ParseChatSchema.parse(await readJsonBody(init));
        const contact = await getContactById(parsed.contactId);
        if (!contact) {
          return jsonResponse({ error: "联系人不存在" }, 404);
        }
        if (
          !parsed.rawText?.trim() &&
          (!parsed.imageDataUrls || parsed.imageDataUrls.length === 0)
        ) {
          return jsonResponse({ error: "请粘贴聊天文本或上传聊天截图" }, 400);
        }
        const hasImages = Boolean(
          parsed.imageDataUrls && parsed.imageDataUrls.length > 0
        );
        await assertAiConsentForTargets(
          hasImages ? ["deepseek", "vision"] : ["deepseek"]
        );
        const result = await parseChatToMessages({
          contactNickname: contact.nickname,
          rawText: parsed.rawText,
          imageDataUrls: parsed.imageDataUrls,
        });
        assertNotAborted(signal);
        if (parsed.imageDataUrls?.length) {
          for (const dataUrl of parsed.imageDataUrls) {
            await saveMediaAsset({
              contactId: contact.id,
              assetType: "chat_screenshot",
              dataUrl,
              vlmRawJson: JSON.stringify(result),
            });
          }
        }
        return jsonResponse({
          inferredTitle: result.inferredTitle,
          messages: result.messages,
          source: parsed.imageDataUrls?.length ? "screenshot" : "text_paste",
        });
      }

      // POST /api/ingest/commit
      if (pathname === "/api/ingest/commit" && method === "POST") {
        const parsed = CommitIngestSchema.parse(await readJsonBody(init));
        const contact = await getContactById(parsed.contactId);
        if (!contact) {
          return jsonResponse({ error: "联系人不存在" }, 404);
        }
        if (parsed.runExtraction) {
          await assertAiConsentForTargets(["deepseek"]);
        }
        const { session, messages } = await createChatSessionWithMessages({
          contactId: contact.id,
          source: parsed.source,
          title: parsed.title || null,
          messages: parsed.messages,
        });
        let extraction = null;
        let extractionError: string | null = null;
        if (parsed.runExtraction) {
          try {
            extraction = await extractMemoryFromSession({
              contactId: contact.id,
              contactNickname: contact.nickname,
              sessionId: session.id,
              messages,
            });
          } catch (err) {
            extractionError =
              err instanceof Error
                ? err.message
                : "自动记忆抽取失败（对话本身已安全保存）";
          }
        }
        return jsonResponse(
          {
            session,
            messagesCount: messages.length,
            extraction,
            extractionError,
          },
          201
        );
      }

      // POST /api/quick-cue
      if (pathname === "/api/quick-cue" && method === "POST") {
        const parsed = QuickCueRequestSchema.parse(await readJsonBody(init));
        const hasImages = Boolean(
          parsed.imageDataUrls && parsed.imageDataUrls.length > 0
        );
        await assertAiConsentForTargets(
          hasImages ? ["deepseek", "vision"] : ["deepseek"]
        );
        const quickCue = await runQuickCueWorkflow({
          ...parsed,
          signal,
        });
        assertNotAborted(signal);
        return jsonResponse({ quickCue }, 200);
      }

      // POST /api/quick-cue/save
      if (pathname === "/api/quick-cue/save" && method === "POST") {
        const parsed = SaveQuickCueRequestSchema.parse(await readJsonBody(init));
        try {
          const result = await saveQuickCueToContact(parsed);
          assertNotAborted(signal);
          return jsonResponse(result, 201);
        } catch (err) {
          if (err instanceof Error && err.message === "contact_not_found") {
            return jsonResponse({ error: "联系人不存在" }, 404);
          }
          if (err instanceof Error && err.message === "invalid_refinement_chain") {
            return jsonResponse({ error: "版本链存在自引用或循环引用" }, 400);
          }
          throw err;
        }
      }

      // /api/simulate
      if (pathname === "/api/simulate") {
        if (method === "POST") {
          const parsed = SimulateRequestSchema.parse(await readJsonBody(init));
          if (!(await getContactById(parsed.contactId))) {
            return jsonResponse({ error: "联系人不存在" }, 404);
          }
          const hasDraft = Boolean(parsed.draftMessage?.trim());
          const hasInputContext = Boolean(parsed.inputContext.trim());
          const hasImages = Boolean(
            parsed.imageDataUrls && parsed.imageDataUrls.length > 0
          );
          const isRefine = Boolean(parsed.refinement);
          if (isRefine) {
            if (parsed.mode !== "coach") {
              return jsonResponse(
                { error: "仅帮我回模式支持原地微调" },
                400
              );
            }
            if (hasDraft) {
              return jsonResponse(
                { error: "微调请求不能同时携带 draftMessage" },
                400
              );
            }
            if (hasImages) {
              return jsonResponse(
                { error: "微调请求不支持重新附带截图" },
                400
              );
            }
          } else {
            if (parsed.mode !== "sandbox" && hasDraft) {
              return jsonResponse(
                { error: "仅发前看看模式支持 draftMessage 字段" },
                400
              );
            }
            if (parsed.mode === "sandbox") {
              if (!hasDraft && !hasInputContext && !hasImages) {
                return jsonResponse(
                  { error: "请填写你打算发出去的草稿内容" },
                  400
                );
              }
            } else if (!hasInputContext && !hasImages) {
              return jsonResponse(
                { error: "请输入聊天记录或粘贴对话截图" },
                400
              );
            }
          }
          await assertAiConsentForTargets(
            hasImages ? ["deepseek", "vision"] : ["deepseek"]
          );
          let detectedDraft: string | null = null;
          const simulation = await runSimulationWorkflow({
            ...parsed,
            signal,
            onDraftDetected: (draft) => {
              detectedDraft = draft;
            },
          });
          assertNotAborted(signal);
          return jsonResponse(
            detectedDraft ? { simulation, detectedDraft } : { simulation },
            201
          );
        }
        if (method === "PATCH") {
          const { simulationId, ...patch } = FeedbackSchema.parse(
            await readJsonBody(init)
          );
          await updateSimulationFeedback(simulationId, patch);
          return jsonResponse({ ok: true });
        }
      }

      // /api/settings/app
      if (pathname === "/api/settings/app") {
        if (method === "GET") {
          const snapshot = await getAppSettingsSnapshot({ platform });
          return jsonResponse(snapshot);
        }
        if (method === "PUT") {
          const parsed = AppSettingsUpdateSchema.parse(await readJsonBody(init));
          if (parsed.socialMediaAnalysis !== undefined) {
            await updateSocialMediaAnalysisSettings(parsed.socialMediaAnalysis);
          }
          if (parsed.debugMode !== undefined) {
            await updateUiPreferences({ debugMode: parsed.debugMode });
          }
          const snapshot = await getAppSettingsSnapshot({ platform });
          return jsonResponse(snapshot);
        }
      }

      // /api/settings/env
      if (pathname === "/api/settings/env") {
        if (method === "GET") {
          return jsonResponse(await settings.read());
        }
        if (method === "PUT") {
          return jsonResponse(await settings.update((await readJsonBody(init)) as EnvSettingsUpdatePayload));
        }
      }

      if (deploymentMode === "public-web" && pathname === "/api/settings/env/keys" && method === "DELETE") {
        await settings.clearKeys();
        return jsonResponse(await settings.read());
      }

      // GET/POST /api/settings/compliance
      if (pathname === "/api/settings/compliance") {
        if (method === "GET") {
          const summary = await getComplianceStatusSummary();
          return jsonResponse(summary);
        }
        if (method === "POST") {
          const parsed = ComplianceActionSchema.parse(await readJsonBody(init));
          switch (parsed.action) {
            case "accept_privacy_policy":
              await acceptPrivacyPolicy(parsed.version);
              break;
            case "decline_privacy_policy":
              await abortAllActiveAgentRuns({ forRestore: false });
              await declinePrivacyPolicy();
              break;
            case "grant_ai_consent":
              await grantAiConsent(parsed.version, parsed.origins);
              break;
            case "revoke_ai_consent":
              await abortAllActiveAgentRuns({ forRestore: false });
              await revokeAiConsent(parsed.origins);
              break;
            case "revoke_privacy_policy":
              await abortAllActiveAgentRuns({ forRestore: false });
              await revokePrivacyPolicy();
              break;
            case "accept_social_collect_notice":
              await acceptSocialCollectNotice(parsed.version);
              break;
            case "accept_desktop_capture":
              try {
                await acceptDesktopCaptureConsent();
              } catch (err) {
                if (err instanceof PrivacyPolicyRequiredError) {
                  throw new LocalHttpError(400, err.message, err.code, {
                    requiredVersion: err.requiredVersion,
                  });
                }
                throw err;
              }
              break;
            case "revoke_desktop_capture":
              await revokeDesktopCaptureConsent();
              break;
          }
          const summary = await getComplianceStatusSummary();
          return jsonResponse(summary);
        }
      }

      // POST /api/settings/env/test
      if (pathname === "/api/settings/env/test" && method === "POST") {
        await assertPrivacyPolicyAccepted();
        const { target } = EnvTestSchema.parse(await readJsonBody(init));
        const res = await settings.test(target, signal);
        return jsonResponse(res);
      }

      // POST /api/settings/reset-local-data
      if (pathname === "/api/settings/reset-local-data" && method === "POST") {
        const parsedReset = ResetLocalDataRequestSchema.safeParse(
          await readJsonBody(init)
        );
        if (!parsedReset.success) {
          throw new LocalHttpError(
            400,
            "确认参数不正确，请重新输入确认词后再试。",
            "invalid_confirmation"
          );
        }

        const result = await withMaintenanceLock<ResetLocalDataResponse>(
          async () => {
            const warnings: string[] = [];
            let uploadsDeletedCount = 0;
            let backupsDeletedCount = 0;
            let apiKeysCleared = false;
            let socialSessionsCleared = false;

            beginAgentMaintenance();
            try {
              // 1. Drain active Agent runs and close social WebView
              await abortAllActiveAgentRuns();
              await social.closeBrowser().catch(() => {});

              const db = getDefaultDbAdapter();

              // 2. Single-transaction wipe of 15 tables + FTS5 + blank self seed + FK check
              await resetDatabaseForLocalReset(db, {
                preserveDesktopMigrationMark: !parsedReset.data.clearApiKeys,
              });

              storage.onDataChanged?.("reset");

              // 3. Compact storage outside the reset transaction.
              await storage.compact();

              // 4. Safe cleanup of uploads/ and pre-restore/pre-icloud-sync backups
              try {
                uploadsDeletedCount = (await storage.clearMedia()) ?? 0;
              } catch (err) {
                warnings.push(
                  !sanitizeErrorMessage && err instanceof Error
                    ? `图片目录清理未完成：${err.message}`
                    : "图片目录清理未完成。"
                );
              }
              try {
                backupsDeletedCount = (await storage.clearSafetyBackups()) ?? 0;
              } catch (err) {
                warnings.push(
                  !sanitizeErrorMessage && err instanceof Error
                    ? `自动备份清理未完成：${err.message}`
                    : "自动备份清理未完成。"
                );
              }

              // 5. Optional: clear mobile config.json & cached AI status
              if (parsedReset.data.clearApiKeys) {
                await settings.clearKeys();
                apiKeysCleared = true;
              }

              // 6. Optional: clear social platform cookies & allowlisted WebStorage
              if (parsedReset.data.clearSocialSessions && social.supported) {
                try {
                  await social.clearAllSessions();
                  socialSessionsCleared = true;
                } catch (err) {
                  warnings.push(
                    !sanitizeErrorMessage && err instanceof Error
                      ? `社交平台登录态清理未完成：${err.message}`
                      : "社交平台登录态清理未完成。"
                  );
                }
              }

              return {
                ok: true,
                resetAt: new Date().toISOString(),
                cleared: {
                  database: true,
                  uploadsDeletedCount,
                  backupsDeletedCount,
                  apiKeysCleared,
                  socialSessionsCleared,
                },
                warnings,
              };
            } finally {
              endAgentMaintenance();
            }
          },
          {
            busyMessage: "正在执行备份、恢复或清除任务，请稍候再试。",
            busyCode: "reset_busy",
          }
        );

        return jsonResponse(result, 200);
      }

      // GET /api/backup/export
      if (pathname === "/api/backup/export" && method === "GET") {
        const includeMediaParam = url.searchParams.get("includeMedia");
        const includeMediaAssets =
          includeMediaParam === null
            ? true
            : includeMediaParam !== "0" &&
              includeMediaParam.toLowerCase() !== "false";

        const { archiveBytes, manifest, skippedMediaCount } = await withBackupLock(
          async () => {
            const result = await buildBackupArchive({
              db: getDefaultDbAdapter(),
              mediaStore: getDefaultMediaStoreAdapter(),
              sourcePlatform: platform,
              includeMediaAssets,
            });
            await updateUiPreferences({
              lastBackupExportAt: result.manifest.exportedAt,
            });
            return result;
          }
        );

        const filename = formatExportFilename(manifest.exportedAt);
        const statsHeader = JSON.stringify({
          exportedAt: manifest.exportedAt,
          schemaVersion: manifest.schemaVersion,
          appVersion: manifest.appVersion,
          appBuild: manifest.appBuild,
          includeMediaAssets: manifest.includeMediaAssets,
          contacts: manifest.counts.contacts ?? 0,
          records: manifest.counts.records ?? 0,
          mediaCount: manifest.mediaCount,
          totalMediaBytes: manifest.totalMediaBytes,
          skippedMediaCount,
          archiveBytes: archiveBytes.byteLength,
        });

        const bodyBuffer = archiveBytes.buffer.slice(
          archiveBytes.byteOffset,
          archiveBytes.byteOffset + archiveBytes.byteLength
        ) as ArrayBuffer;

        return new Response(bodyBuffer, {
          status: 200,
          headers: {
            ...NO_STORE_HEADERS,
            "Content-Type": "application/octet-stream",
            "Content-Disposition": `attachment; filename="${filename}"`,
            "Content-Length": String(archiveBytes.byteLength),
            "X-Content-Type-Options": "nosniff",
            "X-NewMeet-Backup-Stats": encodeURIComponent(statsHeader),
          },
        });
      }

      // POST /api/backup/inspect
      if (pathname === "/api/backup/inspect" && method === "POST") {
        const bytes = await readBackupBytes(init, maxArchiveBytes);
        const result = await inspectBackupArchive(bytes, {
          limits: backupLimits,
          db: getDefaultDbAdapter(),
        });
        return jsonResponse(result, 200);
      }

      // POST /api/backup/import
      if (pathname === "/api/backup/import" && method === "POST") {
        const bytes = await readBackupBytes(init, maxArchiveBytes);
        const result = await withBackupLock(async () => {
          beginAgentMaintenance();
          try {
            const imported = await importBackupArchive(bytes, {
              db: getDefaultDbAdapter(),
              mediaStore: getDefaultMediaStoreAdapter(),
              createPreRestoreBackup: storage.createPreRestoreBackup,
              limits: backupLimits,
            });
            storage.onDataChanged?.("restore");
            return imported;
          } finally {
            endAgentMaintenance();
          }
        });
        return jsonResponse(result, 200);
      }

      // POST /api/ai-memory-import/parse
      if (pathname === "/api/ai-memory-import/parse" && method === "POST") {
        const parsed = AIMemoryParseRequestSchema.parse(await readJsonBody(init));
        try {
          const result = await parseExternalAIMemory({
            db: getDefaultDbAdapter(),
            rawText: parsed.rawText,
            allowAiFallback: parsed.allowAiFallback,
            signal: init?.signal ?? undefined,
          });
          return jsonResponse(result, 200);
        } catch (err) {
          if (err instanceof AIMemoryImportError) {
            throw new LocalHttpError(err.statusCode, err.message, err.code);
          }
          throw err;
        }
      }

      // POST /api/ai-memory-import/apply
      if (pathname === "/api/ai-memory-import/apply" && method === "POST") {
        const parsed = AIMemoryApplyRequestSchema.parse(await readJsonBody(init));
        const result = await withMaintenanceLock(
          async () => {
            try {
              return await applyExternalAIMemory({
                db: getDefaultDbAdapter(),
                rawPayload: parsed.payload,
                selfSelection: parsed.selfSelection,
                contactSelections: parsed.contactSelections,
              });
            } catch (err) {
              if (err instanceof AIMemoryImportError) {
                throw new LocalHttpError(err.statusCode, err.message, err.code);
              }
              throw err;
            }
          },
          {
            busyMessage: "正在处理备份、恢复或清除数据，请稍候再导入。",
            busyCode: "maintenance_busy",
          }
        );
        return jsonResponse(result, 200);
      }

      // GET /api/social-collect/snapshots/:snapshotId
      const snapshotDetailMatch = pathname.match(
        /^\/api\/social-collect\/snapshots\/([^/]+)$/
      );
      if (snapshotDetailMatch && method === "GET") {
        const snapshotId = decodeURIComponent(snapshotDetailMatch[1]);
        const rawOwnerType = url.searchParams.get("ownerType")?.trim();
        let ownerType: "contact" | "self" = "contact";
        if (rawOwnerType) {
          if (rawOwnerType !== "contact" && rawOwnerType !== "self") {
            throw new LocalHttpError(
              400,
              "无效的 ownerType 参数",
              "invalid_owner_type"
            );
          }
          ownerType = rawOwnerType;
        }
        const contactId = url.searchParams.get("contactId")?.trim() || undefined;
        const ownerId =
          ownerType === "self" ? contactId || "default" : contactId;
        if (!ownerId) {
          throw new LocalHttpError(400, "缺少 contactId 参数", "missing_contact_id");
        }
        const snapshot = await getSocialSnapshotForOwner({
          snapshotId,
          ownerType,
          ownerId,
        });
        if (!snapshot) {
          throw new LocalHttpError(
            404,
            "采集快照不存在或无权访问",
            "snapshot_not_found"
          );
        }
        return jsonResponse({ snapshot });
      }

      // GET /api/social-collect/status
      if (pathname === "/api/social-collect/status" && method === "GET") {
        const rawOwnerType = url.searchParams.get("ownerType")?.trim();
        let ownerType: "contact" | "self" = "contact";
        if (rawOwnerType) {
          if (rawOwnerType !== "contact" && rawOwnerType !== "self") {
            throw new LocalHttpError(
              400,
              "无效的 ownerType 参数",
              "invalid_owner_type"
            );
          }
          ownerType = rawOwnerType;
        }
        const contactId = url.searchParams.get("contactId")?.trim() || undefined;
        const jobId = url.searchParams.get("jobId")?.trim() || undefined;
        return jsonResponse(await social.getStatus(contactId, jobId, ownerType));
      }

      // POST /api/contacts/:id/social-collect
      const contactCollectMatch = pathname.match(
        /^\/api\/contacts\/([^/]+)\/social-collect$/
      );
      if (contactCollectMatch && method === "POST") {
        await assertPrivacyPolicyAccepted();
        const id = decodeURIComponent(contactCollectMatch[1]);
        const contact = await getContactById(id);
        if (!contact) {
          throw new LocalHttpError(404, "联系人不存在", "contact_not_found");
        }
        const parsed = StartSocialCollectSchema.parse(await readJsonBody(init));
        const job = await social.startJob({
          ownerType: "contact",
          contactId: contact.id,
          contactNickname: contact.nickname,
          inputText: parsed.inputText,
          selectedIndex: parsed.selectedIndex,
          sections: parsed.sections,
          maxItemsPerSection: parsed.maxItemsPerSection,
          forceVisible: parsed.forceVisible,
        });
        return jsonResponse({ job }, 202);
      }

      // POST /api/contacts/:id/social-collect/build
      const contactBuildMatch = pathname.match(
        /^\/api\/contacts\/([^/]+)\/social-collect\/build$/
      );
      if (contactBuildMatch && method === "POST") {
        const id = decodeURIComponent(contactBuildMatch[1]);
        const parsed = BuildSocialProfileSchema.parse(await readJsonBody(init));
        const result = await buildContactSocialSnapshotProfile({
          contactId: id,
          snapshotId: parsed.snapshotId,
          includeSections: parsed.includeSections,
          excludedItemIds: parsed.excludedItemIds,
          supplementaryNote: parsed.supplementaryNote,
          replaceExistingForSnapshot: parsed.replaceExistingForSnapshot,
          signal,
        });
        return jsonResponse(result);
      }

      // POST /api/self-profile/social-collect
      if (pathname === "/api/self-profile/social-collect" && method === "POST") {
        await assertPrivacyPolicyAccepted();
        const parsed = SelfSocialCollectSchema.parse(await readJsonBody(init));
        const inputText = (parsed.url ?? parsed.inputText ?? "").trim();
        const urlCheck = parseSocialInput(inputText, parsed.selectedIndex ?? 0);
        if (!urlCheck.parsed) {
          throw new LocalHttpError(
            400,
            urlCheck.error || "无效的社交媒体主页链接",
            "invalid_url"
          );
        }
        if (parsed.platform && urlCheck.parsed.platform !== parsed.platform) {
          throw new LocalHttpError(
            400,
            `链接识别为 ${urlCheck.parsed.platform}，与所选平台 ${parsed.platform} 不一致`,
            "platform_mismatch"
          );
        }
        const sections: Record<SocialSectionKey, boolean> = Array.isArray(
          parsed.sections
        )
          ? {
              posts: parsed.sections.includes("posts"),
              recommends: parsed.sections.includes("recommends"),
              likes: parsed.sections.includes("likes"),
              favorites: parsed.sections.includes("favorites"),
            }
          : {
              posts: parsed.sections?.posts ?? true,
              recommends: parsed.sections?.recommends ?? false,
              likes: parsed.sections?.likes ?? false,
              favorites: parsed.sections?.favorites ?? false,
            };

        const job = await social.startJob({
          ownerType: "self",
          selfProfileId: "default",
          ownerLabel: "我的画像",
          inputText,
          selectedIndex: parsed.selectedIndex,
          sections,
          maxItemsPerSection: parsed.maxItemsPerSection,
          forceVisible: parsed.forceVisible,
        });
        return jsonResponse({ job }, 202);
      }

      // POST /api/self-profile/social-collect/build
      if (
        pathname === "/api/self-profile/social-collect/build" &&
        method === "POST"
      ) {
        const parsed = BuildSelfSocialSchema.parse(await readJsonBody(init));
        const result = await buildSelfSocialSnapshotProfile({
          snapshotId: parsed.snapshotId,
          selfProfileId: "default",
          includeSections: parsed.includeSections,
          excludedItemIds: parsed.excludedItemIds,
          signal,
        });
        return jsonResponse(result);
      }

      // POST /api/social-collect/:jobId/action
      const jobActionMatch = pathname.match(
        /^\/api\/social-collect\/([^/]+)\/action$/
      );
      if (jobActionMatch && method === "POST") {
        const jobId = decodeURIComponent(jobActionMatch[1]);
        const parsed = SocialActionSchema.parse(await readJsonBody(init));
        const ownerType = parsed.ownerType ?? "contact";
        const ownerId =
          ownerType === "self" ? parsed.contactId || "default" : parsed.contactId;
        if (!ownerId) {
          throw new LocalHttpError(400, "缺少 contactId 参数", "missing_contact_id");
        }
        const job = await social.action(
          jobId,
          parsed.action,
          ownerId,
          ownerType
        );
        return jsonResponse({ job });
      }

      // POST /api/social-collect/browser/close
      if (pathname === "/api/social-collect/browser/close" && method === "POST") {
        const result = await social.closeBrowser();
        return jsonResponse(result);
      }

      // POST /api/social-collect/browser/open-debug
      if (
        pathname === "/api/social-collect/browser/open-debug" &&
        method === "POST"
      ) {
        await assertPrivacyPolicyAccepted();
        const parsed = OpenDebugSchema.parse(await readOptionalJsonBody(init));
        const result = await social.openDebugBrowser(parsed?.url);
        return jsonResponse(result);
      }

      // GET /api/social-collect/sessions
      if (pathname === "/api/social-collect/sessions" && method === "GET") {
        const result = await social.getSessions();
        return jsonResponse(result);
      }

      // POST /api/social-collect/sessions/login
      if (
        pathname === "/api/social-collect/sessions/login" &&
        method === "POST"
      ) {
        await assertPrivacyPolicyAccepted();
        const parsed = z
          .object({ platform: z.enum(["douyin", "xiaohongshu", "weibo"]) })
          .strict()
          .parse(await readJsonBody(init));
        const result = await social.sessionAction({ type: "login", platform: parsed.platform });
        return jsonResponse(result);
      }

      // POST /api/social-collect/sessions/close
      if (
        pathname === "/api/social-collect/sessions/close" &&
        method === "POST"
      ) {
        const result = await social.sessionAction({ type: "close" });
        return jsonResponse(result);
      }

      // POST /api/social-collect/sessions/clear
      if (
        pathname === "/api/social-collect/sessions/clear" &&
        method === "POST"
      ) {
        const parsed = z
          .object({
            platform: z.enum(["douyin", "xiaohongshu", "weibo", "all"]),
          })
          .strict()
          .parse(await readJsonBody(init));
        const result = await social.sessionAction({ type: "clear", platform: parsed.platform });
        return jsonResponse(result);
      }

      // ==========================================
      // Agent Conversations & Messages (7 endpoints)
      // ==========================================

      // GET/POST /api/agent/conversations
      if (pathname === "/api/agent/conversations") {
        if (method === "GET") {
          const rawLimit = url.searchParams.get("limit");
          const limit =
            rawLimit && /^\d+$/.test(rawLimit) ? Number(rawLimit) : 50;
          const conversations = await listAgentConversations(limit);
          return jsonResponse({ conversations });
        }
        if (method === "POST") {
          const parsed = CreateAgentConversationSchema.parse(
            await readOptionalJsonBody(init)
          );
          if (parsed?.lastContactId) {
            const contact = await getContactById(parsed.lastContactId);
            if (!contact) {
              throw new LocalHttpError(
                404,
                "指定的联系人不存在",
                "contact_not_found"
              );
            }
          }
          const conversation = await createAgentConversation({
            title: parsed?.title,
            lastContactId: parsed?.lastContactId ?? null,
          });
          return jsonResponse({ conversation }, 201);
        }
      }

      // POST /api/agent/conversations/:id/messages (NDJSON stream)
      const agentMessagesMatch = pathname.match(
        /^\/api\/agent\/conversations\/([^/]+)\/messages$/
      );
      if (agentMessagesMatch && method === "POST") {
        const id = decodeURIComponent(agentMessagesMatch[1]);
        const parsed = SendAgentMessageSchema.parse(await readJsonBody(init));
        return await createAgentTurnNdjsonResponse({
          conversationId: id,
          content: parsed.content,
          imageDataUrls: parsed.imageDataUrls,
          activeContactId: parsed.activeContactId,
          handoffContext: parsed.handoffContext,
          host: social.agentHost,
          signal,
        });
      }

      // POST /api/agent/conversations/:id/confirm
      const agentConfirmMatch = pathname.match(
        /^\/api\/agent\/conversations\/([^/]+)\/confirm$/
      );
      if (agentConfirmMatch && method === "POST") {
        const id = decodeURIComponent(agentConfirmMatch[1]);
        const parsed = AgentConfirmSchema.parse(await readJsonBody(init));
        const result = await executeAgentConfirmation({
          conversationId: id,
          messageId: parsed.messageId,
          confirmationId: parsed.confirmationId,
          decision: parsed.decision,
        });
        return jsonResponse(result);
      }

      // GET/PATCH/DELETE /api/agent/conversations/:id
      const agentConvMatch = pathname.match(
        /^\/api\/agent\/conversations\/([^/]+)$/
      );
      if (agentConvMatch) {
        const id = decodeURIComponent(agentConvMatch[1]);
        if (method === "GET") {
          const conversation = await getAgentConversationById(id);
          if (!conversation) {
            throw new LocalHttpError(404, "对话不存在", "conversation_not_found");
          }
          const storedMessages = await listAgentMessages(id);
          return jsonResponse({
            conversation,
            messages: storedMessages.map(hydrateAgentMessage),
            busy: isConversationBusy(id),
          });
        }
        if (method === "PATCH") {
          const parsed = PatchAgentConversationSchema.parse(
            await readJsonBody(init)
          );
          if (parsed.lastContactId) {
            const contact = await getContactById(parsed.lastContactId);
            if (!contact) {
              throw new LocalHttpError(
                404,
                "指定的联系人不存在",
                "contact_not_found"
              );
            }
          }
          const updated = await updateAgentConversation(id, parsed);
          if (!updated) {
            throw new LocalHttpError(404, "对话不存在", "conversation_not_found");
          }
          return jsonResponse({ conversation: updated });
        }
        if (method === "DELETE") {
          abortConversationRun(id);
          const deleted = await deleteAgentConversation(id);
          if (!deleted) {
            throw new LocalHttpError(404, "对话不存在", "conversation_not_found");
          }
          return jsonResponse({ ok: true, id });
        }
      }

      return jsonResponse({ error: sanitizeErrorMessage ? "未找到本地接口" : `未找到本地接口：${method} ${pathname}` }, 404);
    } catch (err) {
      return handleLocalError(err, sanitizeErrorMessage);
    }
  };

  if (deploymentMode !== "public-web") return handleLocalApiRequest;

  let writesInFlight = 0;
  let maintainingWorkspace = false;
  return async (input, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const path = new URL(input, "http://newmeet.local").pathname.replace(/\/+$/, "");
    const isExport = method === "GET" && path === "/api/backup/export";
    const isMaintenance =
      isExport ||
      (method === "POST" &&
        (path === "/api/backup/import" ||
          path === "/api/settings/reset-local-data" ||
          path === "/api/ai-memory-import/apply"));
    const isReadOnlyPost =
      method === "POST" &&
      (path === "/api/settings/env/test" ||
        path === "/api/backup/inspect" ||
        path === "/api/ai-memory-import/parse");
    const writes = method !== "GET" && method !== "HEAD" && !isReadOnlyPost;
    if (!isMaintenance && !writes) return handleLocalApiRequest(input, init);
    if (
      maintainingWorkspace ||
      (isMaintenance && writesInFlight > 0) ||
      (isExport && hasActiveAgentRuns())
    ) {
      return jsonResponse({
        error: "正在处理另一项数据操作，请稍后重试。",
        code: path.startsWith("/api/backup/")
          ? "backup_busy"
          : path === "/api/ai-memory-import/apply"
            ? "maintenance_busy"
            : "reset_busy",
      }, 409);
    }
    if (isMaintenance) maintainingWorkspace = true;
    else writesInFlight += 1;
    try {
      return await handleLocalApiRequest(input, init);
    } finally {
      if (isMaintenance) maintainingWorkspace = false;
      else writesInFlight -= 1;
    }
  };
}
