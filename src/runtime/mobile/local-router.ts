import { z, ZodError } from "zod";
import { getDefaultDbAdapter, getDefaultMediaStoreAdapter } from "@/db/adapter";
import {
  AppSettingsUpdateSchema,
  commitSocialSnapshotBuildTransaction,
  createChatSessionWithMessages,
  createContact,
  createContactTrait,
  createEpisodicLessonIdempotent,
  createMemoryFacts,
  createStyleSample,
  deleteContact,
  deleteContactTrait,
  deleteEpisodicLesson,
  deleteMemoryFact,
  deleteStyleSample,
  getAppSettingsSnapshot,
  getContactById,
  getPrivacyLockPublicState,
  getSelfProfile,
  getSelfSocialSnapshotById,
  getSimulationById,
  getSocialSnapshotById,
  getWorkspaceOverview,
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
  resetWorkspaceDatabase,
  resolveProposal,
  saveMediaAsset,
  updateContact,
  updateContactTrait,
  updatePrivacyLockConfig,
  UpdatePrivacyLockSchema,
  updateSelfSocialSnapshotSummary,
  updateSimulationFeedback,
  updateSocialMediaAnalysisSettings,
  updateUiPreferences,
  upsertSelfProfile,
  verifyPrivacyLockPin,
} from "@/db/repositories";
import {
  AiConfigError,
  getAiStatus,
  isAbortError,
  isSameOriginUrl,
} from "@/lib/ai/client";
import {
  analyzeSnapshotSelectedMedia,
  archiveSimulationToMemory,
  distillSelfProfileFromChats,
  distillSelfProfileFromSocial,
  extractColdStartProfile,
  extractMemoryFromSession,
  parseChatToMessages,
  runSimulationWorkflow,
} from "@/lib/ai/workflows";
import { buildBackupArchive } from "@/lib/backup/exporter";
import { importBackupArchive, inspectBackupArchive } from "@/lib/backup/importer";
import { BACKUP_LIMITS, BackupError } from "@/lib/backup/schema";
import { MEMORY_LIMITS, SIMULATE_LIMITS } from "@/lib/simulation-utils";
import { parseSocialInput } from "@/lib/social/url-client";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  EnvSettingsResponse,
  EnvSettingsUpdatePayload,
  SelfSocialFusionDraft,
  SocialProfileCollection,
  SocialSectionKey,
  SocialSectionResult,
  SocialSnapshotSummary,
  TraitEvidenceRef,
} from "@/types/domain";
import { syncAndroidPrivacyScreen } from "@/lib/privacy-lock";
import { mobileSocialCollector } from "./android-collector";
import { BackupLockBusyError, withBackupLock } from "./backup-bridge";
import {
  getMobilePublicConfig,
  resetMobileConfig,
  testMobileAiConnection,
  updateMobileConfig,
  type RustPublicConfigResponse,
} from "./tauri-ai-fetch";
import {
  createMobilePreRestoreBackup,
  getMobileStorageStats,
} from "./tauri-sqlite";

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

export function detectMobilePlatform(): "android" | "ios" {
  if (typeof navigator !== "undefined") {
    const ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/i.test(ua)) {
      return "ios";
    }
  }
  return "android";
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

function handleLocalError(err: unknown): Response {
  if (isAbortError(err)) {
    throw new DOMException("Aborted", "AbortError");
  }
  if (err instanceof LocalHttpError) {
    return jsonResponse(
      {
        error: err.message,
        ...(err.code !== undefined ? { code: err.code } : {}),
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      err.statusCode
    );
  }
  if (err instanceof BackupLockBusyError) {
    return jsonResponse(
      { error: err.message, code: err.code },
      err.statusCode
    );
  }
  if (err instanceof BackupError) {
    return jsonResponse(
      { error: err.message, code: err.code },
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
        details: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      400
    );
  }
  if (err && typeof err === "object" && "statusCode" in err) {
    const maybe = err as { statusCode?: unknown; message?: unknown; code?: unknown };
    if (typeof maybe.statusCode === "number" && typeof maybe.message === "string") {
      return jsonResponse(
        {
          error: maybe.message,
          ...(typeof maybe.code === "string" ? { code: maybe.code } : {}),
        },
        maybe.statusCode
      );
    }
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
  console.error("[Mobile Local Router Error]", err);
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

function decodeHeaderPassword(headers?: HeadersInit): string | null {
  if (!headers) return null;
  const h = new Headers(headers);
  const raw = h.get("x-newmeet-backup-password");
  if (!raw) return null;
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return raw.length > 0 ? raw : null;
  }
}

async function readBackupPayload(
  init?: RequestInit
): Promise<{ bytes: Uint8Array; password: string | null }> {
  if (!init?.body) {
    throw new LocalHttpError(400, "上传的备份文件为空", "invalid_archive");
  }

  let bytes: Uint8Array;
  let password: string | null = decodeHeaderPassword(init.headers);
  if (init.body instanceof FormData) {
    const file = init.body.get("file");
    if (!(file instanceof File)) {
      throw new LocalHttpError(
        400,
        "请在表单字段 file 中上传 .newmeet 或 .zip 备份文件",
        "invalid_archive"
      );
    }
    const pwdField = init.body.get("password");
    if (typeof pwdField === "string" && pwdField.length > 0) {
      password = pwdField;
    }
    if (file.size > BACKUP_LIMITS.MAX_ARCHIVE_BYTES) {
      throw new LocalHttpError(413, "备份文件过大", "too_large");
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  } else if (init.body instanceof Uint8Array) {
    bytes = init.body;
  } else if (init.body instanceof ArrayBuffer) {
    bytes = new Uint8Array(init.body);
  } else {
    bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
  }

  if (bytes.byteLength === 0) {
    throw new LocalHttpError(400, "上传的备份文件为空", "invalid_archive");
  }
  if (bytes.byteLength > BACKUP_LIMITS.MAX_ARCHIVE_BYTES) {
    throw new LocalHttpError(413, "备份文件过大", "too_large");
  }
  return { bytes, password };
}

function buildEnvSettingsResponse(
  cfg: RustPublicConfigResponse,
  updatedKeys?: EnvSettingsResponse["updatedKeys"]
): EnvSettingsResponse {
  const platform = detectMobilePlatform();
  const browserStatus = mobileSocialCollector.getBrowserStatus();
  const ai = cfg.aiStatus;
  const warnings: string[] = [];

  if (cfg.secrets.DEEPSEEK_API_KEY.isPlaceholder) {
    warnings.push(
      "AI 钥匙当前仍是示例文字，请替换为你的真实钥匙。"
    );
  }
  if (cfg.secrets.VISION_API_KEY.isPlaceholder) {
    warnings.push(
      "看图钥匙当前仍是示例文字，请替换为你的真实钥匙。"
    );
  }
  if (
    !cfg.secrets.VISION_API_KEY.configured &&
    !isSameOriginUrl(ai.visionBaseUrl, ai.deepseekBaseUrl)
  ) {
    warnings.push(
      "看图服务和主服务地址不同，请为看图服务单独填写 AI 钥匙。"
    );
  }

  return {
    targetFile: "config.json",
    targetFileExists: cfg.configFileExists,
    editable: true,
    accessContext: { isLoopbackHost: true },
    runtime: { platform },
    dataRootDir: "app_data",
    secrets: {
      DEEPSEEK_API_KEY: {
        configured: cfg.secrets.DEEPSEEK_API_KEY.configured,
        maskedValue: cfg.secrets.DEEPSEEK_API_KEY.maskedValue,
        isPlaceholder: cfg.secrets.DEEPSEEK_API_KEY.isPlaceholder,
        source: cfg.secrets.DEEPSEEK_API_KEY.configured ? "env.local" : "default",
      },
      VISION_API_KEY: {
        configured: cfg.secrets.VISION_API_KEY.configured,
        maskedValue: cfg.secrets.VISION_API_KEY.maskedValue,
        isPlaceholder: cfg.secrets.VISION_API_KEY.isPlaceholder,
        source: cfg.secrets.VISION_API_KEY.configured ? "env.local" : "default",
      },
    },
    values: {
      DEEPSEEK_BASE_URL: {
        value: cfg.values.DEEPSEEK_BASE_URL,
        effectiveValue: ai.deepseekBaseUrl,
        defaultValue: "https://api.deepseek.com",
        source: cfg.values.DEEPSEEK_BASE_URL ? "env.local" : "default",
      },
      DEEPSEEK_CHAT_MODEL: {
        value: cfg.values.DEEPSEEK_CHAT_MODEL,
        effectiveValue: ai.chatModel,
        defaultValue: "deepseek-chat",
        source: cfg.values.DEEPSEEK_CHAT_MODEL ? "env.local" : "default",
      },
      DEEPSEEK_REASONER_MODEL: {
        value: cfg.values.DEEPSEEK_REASONER_MODEL,
        effectiveValue: ai.reasonerModel,
        defaultValue: "deepseek-chat",
        source: cfg.values.DEEPSEEK_REASONER_MODEL ? "env.local" : "default",
      },
      DEEPSEEK_VISION_MODEL: {
        value: cfg.values.DEEPSEEK_VISION_MODEL,
        effectiveValue: ai.visionModel,
        defaultValue: "deepseek-flash",
        source: cfg.values.DEEPSEEK_VISION_MODEL ? "env.local" : "default",
      },
      VISION_BASE_URL: {
        value: cfg.values.VISION_BASE_URL,
        effectiveValue: ai.visionBaseUrl,
        defaultValue: "",
        source: cfg.values.VISION_BASE_URL ? "env.local" : "default",
      },
      VISION_MODEL: {
        value: cfg.values.VISION_MODEL,
        effectiveValue: ai.visionModel,
        defaultValue: "",
        source: cfg.values.VISION_MODEL ? "env.local" : "default",
      },
      DATABASE_PATH: {
        value: "",
        effectiveValue: "app_data/social-crm.db",
        defaultValue: "app_data/social-crm.db",
        source: "default",
      },
      UPLOAD_DIR: {
        value: "",
        effectiveValue: "app_data/uploads",
        defaultValue: "app_data/uploads",
        source: "default",
      },
      SOCIAL_BROWSER_EXECUTABLE_PATH: {
        value: "",
        effectiveValue: "",
        defaultValue: "",
        source: "default",
      },
      SOCIAL_BROWSER_DATA_DIR: {
        value: "",
        effectiveValue: "app_data/social-webview",
        defaultValue: "app_data/social-webview",
        source: "default",
      },
    },
    aiStatus: ai,
    browserStatus,
    resolvedPaths: {
      databasePath: "app_data/social-crm.db",
      activeDatabasePath: "app_data/social-crm.db",
      uploadDir: "app_data/uploads",
      socialBrowserDataDir: "app_data/social-webview",
    },
    requiresRestart: false,
    restartReasons: [],
    requiresBrowserRestart: false,
    browserRestartReasons: [],
    warnings,
    ...(updatedKeys ? { updatedKeys } : {}),
  };
}

function formatExportFilename(isoTimestamp: string): string {
  const datePart = isoTimestamp.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return `newmeet-backup-${datePart}.newmeet`;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `newmeet-backup-${y}-${m}-${d}.newmeet`;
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
  nickname: z.string().min(1).optional(),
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
      templateConfirmedAt: z.number().finite().optional(),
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

const DistillSchema = z
  .object({
    rawChatText: z.string().max(12000, "聊天记录最多支持 12000 字").optional(),
    imageDataUrls: z
      .array(
        z
          .string()
          .refine((s) => s.startsWith("data:image/"), "截图格式不正确，请重新上传")
      )
      .max(6, "最多上传 6 张聊天截图")
      .optional(),
  })
  .refine(
    (d) =>
      (d.rawChatText?.trim().length ?? 0) >= 20 ||
      (d.imageDataUrls?.length ?? 0) >= 1,
    {
      message: "请至少粘贴 20 字以上的聊天记录，或上传 1 张聊天截图",
    }
  );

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

const SimulateRequestSchema = z.object({
  contactId: z.string().trim().min(1),
  mode: z.enum(["coach", "sandbox", "postmortem"]),
  userGoal: z.string().max(SIMULATE_LIMITS.userGoal).optional(),
  inputContext: z.string().max(SIMULATE_LIMITS.inputContext).default(""),
  draftMessage: z.string().max(SIMULATE_LIMITS.draftMessage).optional(),
  stageOverride: z
    .enum(["initial", "warming", "flirting", "cooling", "dating", "work", "friend"])
    .optional(),
  imageDataUrls: z.array(z.string().min(1)).max(4).optional(),
  baseSimulationId: z.string().trim().min(1).optional(),
  refinementPreset: z
    .enum([
      "shorter",
      "relaxed",
      "less_polite",
      "different_angle",
      "restrained_rewrite",
    ])
    .optional(),
  refinementNote: z.string().max(200).optional(),
  archiveToMemory: z.boolean().optional(),
});

const ArchiveSimulationSchema = z.object({
  simulationId: z.string().trim().min(1),
  title: z.string().max(80).optional(),
  runExtraction: z.boolean().default(true),
  includePostmortemLessons: z.boolean().default(true),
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

const EnvTestTargetOverrideSchema = z
  .object({
    apiKey: z.string().max(512).optional(),
    baseUrl: z.string().max(512).optional(),
    model: z.string().max(128).optional(),
  })
  .strict();

const EnvTestSchema = z
  .object({
    target: z.enum(["deepseek", "vision", "all"]).default("all"),
    verifyQuota: z.boolean().optional(),
    overrides: z
      .object({
        deepseek: EnvTestTargetOverrideSchema.optional(),
        vision: EnvTestTargetOverrideSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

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
  excludedItemIds: z.array(z.string()).max(200).optional(),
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
  excludedItemIds: z.array(z.string()).max(200).optional(),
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
  ]),
  contactId: z.string().min(1).optional(),
  ownerType: z.enum(["contact", "self"]).optional(),
});

const OpenDebugSchema = z
  .object({
    url: z.string().max(1000).optional(),
  })
  .optional();

// ==========================================
// Main Mobile Local API Router
// ==========================================

export async function handleMobileApiRequest(
  input: string,
  init?: RequestInit
): Promise<Response> {
  try {
    const signal = init?.signal ?? undefined;
    assertNotAborted(signal);

    const method = (init?.method || "GET").toUpperCase();
    const url = new URL(input, "http://newmeet.local");
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const platform = detectMobilePlatform();

    // GET /api/health
    if (pathname === "/api/health" && method === "GET") {
      const db = getDefaultDbAdapter();
      const [row, storage] = await Promise.all([
        db.get<{ cnt: number }>("SELECT COUNT(*) as cnt FROM contacts"),
        getMobileStorageStats(),
      ]);
      assertNotAborted(signal);
      return jsonResponse({
        ok: true,
        dbPath: "app_data/social-crm.db",
        dbRestartRequired: false,
        contactsCount: Number(row?.cnt ?? 0),
        storageUsedBytes: storage.usedBytes,
        ai: getAiStatus(),
        runtime: { platform },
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
          listSimulations(id, 15),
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
        await mobileSocialCollector.cancelContactJobs(id);
        const result = await deleteContact(id);
        return jsonResponse({ ok: true, ...result });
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
      const extracted = await extractColdStartProfile({
        contactNickname: contact.nickname,
        rawText: parsed.rawText,
        imageDataUrls: parsed.imageDataUrls,
        signal,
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

    // POST /api/contacts/:id/archive-simulation
    const archiveSimMatch = pathname.match(
      /^\/api\/contacts\/([^/]+)\/archive-simulation$/
    );
    if (archiveSimMatch && method === "POST") {
      const id = decodeURIComponent(archiveSimMatch[1]);
      const contact = await getContactById(id);
      if (!contact) {
        return jsonResponse({ error: "联系人不存在" }, 404);
      }
      const parsed = ArchiveSimulationSchema.parse(await readJsonBody(init));
      const simulation = await getSimulationById(parsed.simulationId);
      if (!simulation || simulation.contactId !== contact.id) {
        return jsonResponse(
          { error: "参谋记录不存在或不属于该联系人", code: "simulation_not_found" },
          404
        );
      }
      const result = await archiveSimulationToMemory({
        contactId: contact.id,
        contactNickname: contact.nickname,
        simulation,
        title: parsed.title,
        runExtraction: parsed.runExtraction,
        includePostmortemLessons: parsed.includePostmortemLessons,
        signal,
      });
      assertNotAborted(signal);
      return jsonResponse(
        {
          alreadyArchived: result.alreadyArchived,
          session: result.session,
          messagesCount: result.messagesCount,
          reusedParsedMessages: result.reusedParsedMessages,
          extraction: result.extraction,
          postmortemLessonsAdded: result.postmortemLessonsAdded,
          extractionError: result.extractionError,
          simulation: result.simulation ?? simulation,
        },
        200
      );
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
      const parsed = DistillSchema.parse(await readJsonBody(init));
      const trimmedText = parsed.rawChatText?.trim() || "";
      const images = parsed.imageDataUrls || [];
      let source: "text" | "screenshot" | "mixed" = "text";
      let transcript = trimmedText;
      let parsedTranscript: string | undefined;
      let selfMessageCount: number | undefined;
      let totalMessageCount: number | undefined;

      if (images.length > 0) {
        const ocr = await parseChatToMessages({
          contactNickname: "对方",
          imageDataUrls: images,
          signal,
        });
        assertNotAborted(signal);
        totalMessageCount = ocr.messages.length;
        selfMessageCount = ocr.messages.filter((m) => m.sender === "self").length;
        if (!trimmedText && selfMessageCount === 0) {
          throw new LocalHttpError(
            400,
            "截图里没有识别到你发出的消息（右侧气泡），请换一张包含你回复的截图",
            "no_self_messages"
          );
        }
        const formatted = ocr.messages
          .filter((m) => m.sender !== "system")
          .map((m) => `${m.sender === "self" ? "我" : "对方"}：${m.content}`)
          .join("\n");
        parsedTranscript = formatted;
        if (trimmedText) {
          source = "mixed";
          transcript = `【粘贴的聊天记录】\n${trimmedText}\n\n【从截图识别的聊天记录】\n${formatted}`;
        } else {
          source = "screenshot";
          transcript = formatted;
        }
      }

      const result = await distillSelfProfileFromChats(transcript, signal);
      assertNotAborted(signal);
      return jsonResponse({
        distilled: result,
        source,
        ...(parsedTranscript !== undefined ? { parsedTranscript } : {}),
        ...(selfMessageCount !== undefined ? { selfMessageCount } : {}),
        ...(totalMessageCount !== undefined ? { totalMessageCount } : {}),
      });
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
      const result = await parseChatToMessages({
        contactNickname: contact.nickname,
        rawText: parsed.rawText,
        imageDataUrls: parsed.imageDataUrls,
        signal,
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
            signal,
          });
        } catch (err) {
          if (signal?.aborted || isAbortError(err)) {
            throw err;
          }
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

    // /api/simulate
    if (pathname === "/api/simulate") {
      if (method === "POST") {
        const parsed = SimulateRequestSchema.parse(await readJsonBody(init));
        const contact = await getContactById(parsed.contactId);
        if (!contact) {
          return jsonResponse({ error: "联系人不存在" }, 404);
        }
        if (parsed.mode === "postmortem" && parsed.refinementPreset) {
          return jsonResponse(
            { error: "复盘模式暂不支持微调重写" },
            400
          );
        }
        let baseSimulation = undefined;
        if (parsed.baseSimulationId) {
          const found = await getSimulationById(parsed.baseSimulationId);
          if (!found || found.contactId !== parsed.contactId) {
            return jsonResponse(
              { error: "未找到对应的历史推演记录" },
              404
            );
          }
          if (found.mode !== parsed.mode) {
            return jsonResponse(
              { error: "微调记录与当前推演模式不一致" },
              400
            );
          }
          baseSimulation = found;
        }
        const hasDraft = Boolean(parsed.draftMessage?.trim());
        const hasInputContext = Boolean(parsed.inputContext.trim());
        const hasImages = Boolean(
          parsed.imageDataUrls && parsed.imageDataUrls.length > 0
        );
        const hasBase = Boolean(baseSimulation);
        if (parsed.mode !== "sandbox" && hasDraft) {
          return jsonResponse(
            { error: "仅草稿排雷模式支持 draftMessage 字段" },
            400
          );
        }
        if (parsed.mode === "sandbox") {
          if (!hasDraft && !hasInputContext && !hasBase) {
            return jsonResponse(
              { error: "请填写你打算发出去的草稿内容" },
              400
            );
          }
        } else if (!hasInputContext && !hasImages && !hasBase) {
          return jsonResponse(
            { error: "请输入聊天记录或粘贴对话截图" },
            400
          );
        }
        const runResult = await runSimulationWorkflow({
          ...parsed,
          baseSimulation,
          signal,
        });
        assertNotAborted(signal);
        let simulation = runResult.simulation;
        let archiveResult:
          | {
              ok: true;
              alreadyArchived: boolean;
              sessionId: string;
              messagesCount: number;
              factsCount: number;
              lessonsCount: number;
              proposalsCount: number;
              extractionError: string | null;
            }
          | { ok: false; error: string }
          | undefined;

        if (parsed.mode === "postmortem" && parsed.archiveToMemory === true) {
          try {
            const archived = await archiveSimulationToMemory({
              contactId: contact.id,
              contactNickname: contact.nickname,
              simulation,
              title: runResult.inferredTitle,
              runExtraction: true,
              includePostmortemLessons: true,
              inMemoryParsedMessages: runResult.parsedMessages,
              signal,
            });
            if (archived.simulation) {
              simulation = archived.simulation;
            }
            archiveResult = {
              ok: true,
              alreadyArchived: archived.alreadyArchived,
              sessionId: archived.session.id,
              messagesCount: archived.messagesCount,
              factsCount: archived.extraction?.facts.length ?? 0,
              lessonsCount:
                (archived.extraction?.lessons.length ?? 0) +
                archived.postmortemLessonsAdded,
              proposalsCount: archived.extraction?.proposals.length ?? 0,
              extractionError: archived.extractionError,
            };
          } catch (archErr) {
            if (signal?.aborted || isAbortError(archErr)) {
              throw archErr;
            }
            archiveResult = {
              ok: false,
              error:
                archErr instanceof Error
                  ? archErr.message
                  : "复盘已生成，但自动归档记忆失败",
            };
          }
        }

        return jsonResponse(
          {
            simulation,
            ...(archiveResult !== undefined ? { archiveResult } : {}),
          },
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
        const cfg = await getMobilePublicConfig();
        return jsonResponse(buildEnvSettingsResponse(cfg));
      }
      if (method === "PUT") {
        const raw = (await readJsonBody(init)) as EnvSettingsUpdatePayload;
        const cfg = await updateMobileConfig(raw);
        const updatedKeys: EnvSettingsResponse["updatedKeys"] = [];
        if (raw.secrets) {
          if (raw.secrets.DEEPSEEK_API_KEY && raw.secrets.DEEPSEEK_API_KEY.mode !== "keep") {
            updatedKeys.push("DEEPSEEK_API_KEY");
          }
          if (raw.secrets.VISION_API_KEY && raw.secrets.VISION_API_KEY.mode !== "keep") {
            updatedKeys.push("VISION_API_KEY");
          }
        }
        if (raw.values) {
          for (const key of Object.keys(raw.values) as Array<keyof typeof raw.values>) {
            if (raw.values[key] !== undefined) {
              updatedKeys.push(key);
            }
          }
        }
        return jsonResponse(buildEnvSettingsResponse(cfg, updatedKeys));
      }
    }

    // POST /api/settings/env/test
    if (pathname === "/api/settings/env/test" && method === "POST") {
      const { target, verifyQuota, overrides } = EnvTestSchema.parse(
        await readJsonBody(init)
      );
      const res = await testMobileAiConnection(target, {
        verifyQuota,
        overrides,
      });
      return jsonResponse(res);
    }

    // /api/settings/lock
    if (pathname === "/api/settings/lock") {
      if (method === "GET") {
        const state = await getPrivacyLockPublicState();
        return jsonResponse(state);
      }
      if (method === "PUT") {
        const parsed = UpdatePrivacyLockSchema.parse(await readJsonBody(init));
        const res = await updatePrivacyLockConfig(parsed);
        if (!res.ok) {
          return jsonResponse(
            {
              error: res.error,
              code: res.code,
              ...(res.lockoutUntil !== undefined
                ? { lockoutUntil: res.lockoutUntil }
                : {}),
              ...(res.failedAttempts !== undefined
                ? { failedAttempts: res.failedAttempts }
                : {}),
            },
            res.status
          );
        }
        return jsonResponse(res.state);
      }
    }

    // POST /api/settings/lock/verify
    if (pathname === "/api/settings/lock/verify" && method === "POST") {
      const { pin } = z.object({ pin: z.string() }).strict().parse(await readJsonBody(init));
      const res = await verifyPrivacyLockPin(pin);
      return jsonResponse(
        {
          ok: res.ok,
          failedAttempts: res.failedAttempts,
          lockoutUntil: res.lockoutUntil,
          ...(res.code ? { code: res.code } : {}),
          ...(res.error ? { error: res.error } : {}),
        },
        res.status
      );
    }

    // POST /api/settings/reset
    if (pathname === "/api/settings/reset" && method === "POST") {
      const ResetSchema = z
        .object({
          confirmPhrase: z.literal("DELETE_ALL_DATA"),
          clearApiKeys: z.boolean().default(false),
          clearSocialSession: z.boolean().default(true),
        })
        .strict();
      const parsed = ResetSchema.parse(await readJsonBody(init));

      const result = await withBackupLock(async () => {
        const warnings: string[] = [];
        let clearedSocialSession = false;
        let clearedApiKeys = false;

        if (parsed.clearSocialSession) {
          try {
            mobileSocialCollector.clearAllJobs();
            await mobileSocialCollector.closeBrowser();
            const invokeFn = (
              window as unknown as {
                __TAURI_INTERNALS__?: {
                  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
                };
              }
            ).__TAURI_INTERNALS__?.invoke;
            if (typeof invokeFn === "function") {
              await invokeFn("plugin:social-collector|clear_session", {
                request: {},
              });
            }
            clearedSocialSession = true;
          } catch (err) {
            warnings.push(
              `清理社媒会话时出错：${err instanceof Error ? err.message : String(err)}`
            );
          }
        }

        await resetWorkspaceDatabase();
        await syncAndroidPrivacyScreen(true);

        const mediaRes = await getDefaultMediaStoreAdapter().clearAllFiles();

        if (parsed.clearApiKeys) {
          await resetMobileConfig();
          clearedApiKeys = true;
        }

        return {
          ok: true,
          clearedAt: new Date().toISOString(),
          deletedMediaFiles: mediaRes.deletedFiles,
          deletedBackupFiles: 0,
          clearedSocialSession,
          clearedApiKeys,
          ...(warnings.length > 0 ? { warnings } : {}),
        };
      });

      return jsonResponse(result, 200);
    }

    // GET & POST /api/backup/export
    if (pathname === "/api/backup/export" && (method === "GET" || method === "POST")) {
      let includeMediaAssets = true;
      let password: string | undefined;

      if (method === "GET") {
        const includeMediaParam = url.searchParams.get("includeMedia");
        includeMediaAssets =
          includeMediaParam === null
            ? true
            : includeMediaParam !== "0" &&
              includeMediaParam.toLowerCase() !== "false";
      } else {
        const parsed = z
          .object({
            includeMedia: z.boolean().optional(),
            password: z.string().optional(),
          })
          .strict()
          .parse(await readJsonBody(init));
        includeMediaAssets = parsed.includeMedia !== false;
        password =
          typeof parsed.password === "string" && parsed.password.length > 0
            ? parsed.password
            : undefined;
      }

      const { archiveBytes, manifest, skippedMediaCount, encrypted } =
        await withBackupLock(async () => {
          const result = await buildBackupArchive({
            db: getDefaultDbAdapter(),
            mediaStore: getDefaultMediaStoreAdapter(),
            sourcePlatform: platform,
            includeMediaAssets,
            password,
          });
          await updateUiPreferences({
            lastBackupExportAt: result.manifest.exportedAt,
          });
          return result;
        });

      const filename = formatExportFilename(manifest.exportedAt);
      const statsHeader = JSON.stringify({
        exportedAt: manifest.exportedAt,
        schemaVersion: manifest.schemaVersion,
        appVersion: manifest.appVersion,
        includeMediaAssets: manifest.includeMediaAssets,
        encrypted,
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
      const { bytes, password } = await readBackupPayload(init);
      try {
        const result = await inspectBackupArchive(bytes, {
          db: getDefaultDbAdapter(),
          password,
        });
        return jsonResponse(result, 200);
      } catch (err) {
        if (
          err instanceof BackupError &&
          (err.code === "password_required" || err.code === "invalid_password")
        ) {
          return jsonResponse(
            {
              valid: false,
              encrypted: true,
              code: err.code,
              error: err.message,
            },
            401
          );
        }
        throw err;
      }
    }

    // POST /api/backup/import
    if (pathname === "/api/backup/import" && method === "POST") {
      const { bytes, password } = await readBackupPayload(init);
      try {
        const result = await withBackupLock(() =>
          importBackupArchive(bytes, {
            db: getDefaultDbAdapter(),
            mediaStore: getDefaultMediaStoreAdapter(),
            password,
            createPreRestoreBackup: createMobilePreRestoreBackup,
          })
        );
        return jsonResponse(result, 200);
      } catch (err) {
        if (
          err instanceof BackupError &&
          (err.code === "password_required" || err.code === "invalid_password")
        ) {
          return jsonResponse(
            {
              valid: false,
              encrypted: true,
              code: err.code,
              error: err.message,
            },
            401
          );
        }
        throw err;
      }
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
      await mobileSocialCollector.refreshBrowserStatus();
      return jsonResponse(
        mobileSocialCollector.getStatus(contactId, jobId, ownerType)
      );
    }

    // POST /api/contacts/:id/social-collect
    const contactCollectMatch = pathname.match(
      /^\/api\/contacts\/([^/]+)\/social-collect$/
    );
    if (contactCollectMatch && method === "POST") {
      const id = decodeURIComponent(contactCollectMatch[1]);
      const contact = await getContactById(id);
      if (!contact) {
        throw new LocalHttpError(404, "联系人不存在", "contact_not_found");
      }
      const parsed = StartSocialCollectSchema.parse(await readJsonBody(init));
      const job = await mobileSocialCollector.startJob({
        ownerType: "contact",
        contactId: contact.id,
        contactNickname: contact.nickname,
        inputText: parsed.inputText,
        selectedIndex: parsed.selectedIndex,
        sections: parsed.sections,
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
      const contact = await getContactById(id);
      if (!contact) {
        throw new LocalHttpError(404, "联系人不存在", "contact_not_found");
      }
      const parsed = BuildSocialProfileSchema.parse(await readJsonBody(init));
      const snapshot = await getSocialSnapshotById(parsed.snapshotId);
      if (!snapshot || snapshot.contactId !== contact.id) {
        throw new LocalHttpError(
          404,
          "采集快照不存在或不属于该联系人",
          "snapshot_not_found"
        );
      }

      const includeSections: Record<SocialSectionKey, boolean> = {
        posts: parsed.includeSections?.posts ?? true,
        recommends:
          snapshot.platform === "douyin"
            ? (parsed.includeSections?.recommends ?? true)
            : false,
        likes: parsed.includeSections?.likes ?? true,
        favorites: parsed.includeSections?.favorites ?? true,
      };
      const excludedSet = new Set(parsed.excludedItemIds || []);

      const filteredSections = {
        posts: includeSections.posts
          ? {
              ...snapshot.sections.posts,
              items: snapshot.sections.posts.items.filter(
                (it) => !excludedSet.has(it.id)
              ),
            }
          : {
              key: "posts" as const,
              status: "skipped" as const,
              statusMessage: "建档时未勾选",
              items: [],
            },
        recommends: includeSections.recommends
          ? {
              ...snapshot.sections.recommends,
              items: snapshot.sections.recommends.items.filter(
                (it) => !excludedSet.has(it.id)
              ),
            }
          : snapshot.platform !== "douyin"
            ? {
                key: "recommends" as const,
                status: "unsupported" as const,
                items: [],
              }
            : {
                key: "recommends" as const,
                status: "skipped" as const,
                statusMessage: "建档时未勾选",
                items: [],
              },
        likes: includeSections.likes
          ? {
              ...snapshot.sections.likes,
              items: snapshot.sections.likes.items.filter(
                (it) => !excludedSet.has(it.id)
              ),
            }
          : {
              key: "likes" as const,
              status: "skipped" as const,
              statusMessage: "建档时未勾选",
              items: [],
            },
        favorites: includeSections.favorites
          ? {
              ...snapshot.sections.favorites,
              items: snapshot.sections.favorites.items.filter(
                (it) => !excludedSet.has(it.id)
              ),
            }
          : {
              key: "favorites" as const,
              status: "skipped" as const,
              statusMessage: "建档时未勾选",
              items: [],
            },
      };

      const p = snapshot.profile;
      const hasProfileInfo = Boolean(
        p.nickname?.trim() ||
          p.handle?.trim() ||
          p.bio?.trim() ||
          p.ipLocation?.trim() ||
          p.verifiedText?.trim() ||
          p.tags.length > 0 ||
          p.stats.length > 0
      );
      const totalItems =
        filteredSections.posts.items.length +
        filteredSections.recommends.items.length +
        filteredSections.likes.items.length +
        filteredSections.favorites.items.length;
      const supplementaryNote = parsed.supplementaryNote?.trim() || undefined;
      if (!hasProfileInfo && totalItems === 0 && !supplementaryNote) {
        throw new LocalHttpError(
          400,
          "当前选中的主页资料、内容条目与补充备注均为空，请至少保留一项后再生成画像。",
          "empty_input"
        );
      }

      const existingTraitKeys = (await listContactTraits(contact.id))
        .filter((t) => {
          if (t.status !== "hypothesis" && t.status !== "verified") return false;
          if (
            parsed.replaceExistingForSnapshot &&
            t.status === "hypothesis" &&
            t.sourceType === "cold_start_social" &&
            t.evidenceRef
          ) {
            try {
              const ref = JSON.parse(t.evidenceRef) as TraitEvidenceRef;
              if (ref && typeof ref === "object" && ref.snapshotId === snapshot.id) {
                return false;
              }
            } catch {
              // Keep malformed evidenceRef
            }
          }
          return true;
        })
        .map((t) => t.traitKey);

      const socialCollection: SocialProfileCollection = {
        platform: snapshot.platform,
        inputUrl: snapshot.sourceUrl,
        resolvedUrl: snapshot.resolvedUrl,
        collectedAt: snapshot.createdAt,
        profile: snapshot.profile,
        sections: filteredSections,
      };
      const includedSectionKeys = ALL_SOCIAL_SECTION_KEYS.filter(
        (k) => includeSections[k]
      );
      const itemsById = new Map<string, { assetIds: string[] }>();
      for (const key of includedSectionKeys) {
        for (const it of filteredSections[key].items) {
          itemsById.set(it.id, {
            assetIds: it.media?.capturedAssetIds || [],
          });
        }
      }

      const { visualInsights, stats: visualAnalysisStats } =
        await analyzeSnapshotSelectedMedia({
          snapshot,
          includedSections: new Set(includedSectionKeys),
          excludedItemIds: excludedSet,
          signal,
        });
      const extracted = await extractColdStartProfile({
        contactNickname: contact.nickname,
        socialCollection,
        visualInsights,
        supplementaryNote,
        existingTraitKeys,
        signal,
      });
      assertNotAborted(signal);

      const selectedTraits = extracted.traits.slice(0, 8);
      const commitResult = await commitSocialSnapshotBuildTransaction({
        contactId: contact.id,
        snapshotId: snapshot.id,
        replaceExistingForSnapshot: parsed.replaceExistingForSnapshot,
        traits: selectedTraits.map((trait) => {
          const citedIds = trait.itemIds || [];
          const assetIds =
            citedIds.length > 0
              ? Array.from(
                  new Set(
                    citedIds.flatMap(
                      (itemId) => itemsById.get(itemId)?.assetIds || []
                    )
                  )
                ).slice(0, 4)
              : [];
          return {
            category: trait.category,
            traitKey: trait.traitKey,
            traitValue: trait.traitValue,
            sourceSection:
              snapshot.platform !== "douyin" && trait.sourceSection === "recommends"
                ? "mixed"
                : (trait.sourceSection ?? "mixed"),
            evidenceSnippet: trait.evidenceSnippet,
            ...(assetIds.length > 0 ? { assetIds } : {}),
          };
        }),
        personaCautionNote: extracted.personaCautionNote,
        suggestedIcebreakers: extracted.suggestedIcebreakers,
        includedSections: includedSectionKeys,
        supplementaryNote,
        summaryKind: "contact_cold_start",
        visualAnalysisStats,
      });

      return jsonResponse({
        snapshot: commitResult.snapshot,
        createdTraits: commitResult.createdTraits,
        createdTraitIds: commitResult.createdTraitIds,
        personaCautionNote: extracted.personaCautionNote,
        suggestedIcebreakers: extracted.suggestedIcebreakers,
        visualAnalysisStats,
      });
    }

    // POST /api/self-profile/social-collect
    if (pathname === "/api/self-profile/social-collect" && method === "POST") {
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

      const job = await mobileSocialCollector.startJob({
        ownerType: "self",
        selfProfileId: "default",
        ownerLabel: "我的画像",
        inputText,
        selectedIndex: parsed.selectedIndex,
        sections,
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
      const snapshot = await getSelfSocialSnapshotById(
        parsed.snapshotId,
        "default"
      );
      if (!snapshot) {
        throw new LocalHttpError(
          404,
          "本人社媒采集快照不存在",
          "snapshot_not_found"
        );
      }
      const currentProfile = await getSelfProfile("default");
      const excludedItemIds = new Set(parsed.excludedItemIds || []);
      const includeFlags: Record<SocialSectionKey, boolean> = {
        posts: parsed.includeSections?.posts ?? true,
        recommends:
          snapshot.platform === "douyin"
            ? (parsed.includeSections?.recommends ?? true)
            : false,
        likes: parsed.includeSections?.likes ?? true,
        favorites: parsed.includeSections?.favorites ?? true,
      };
      const filteredSections: Partial<
        Record<SocialSectionKey, SocialSectionResult>
      > = {};
      const includedSectionSet = new Set<SocialSectionKey>();
      let totalItems = 0;

      for (const key of ALL_SOCIAL_SECTION_KEYS) {
        if (key === "recommends" && snapshot.platform !== "douyin") {
          filteredSections[key] = { key, status: "unsupported", items: [] };
          continue;
        }
        if (!includeFlags[key]) {
          filteredSections[key] = {
            key,
            status: "skipped",
            statusMessage: "建档时未勾选",
            items: [],
          };
          continue;
        }
        includedSectionSet.add(key);
        const sec = snapshot.sections[key];
        const items = (sec?.items || []).filter(
          (it) => !excludedItemIds.has(it.id)
        );
        totalItems += items.length;
        filteredSections[key] = { ...sec, key, items };
      }

      const p = snapshot.profile;
      const hasProfileInfo = Boolean(
        p.nickname?.trim() ||
          p.bio?.trim() ||
          p.tags.length > 0 ||
          p.ipLocation?.trim() ||
          p.handle?.trim() ||
          p.verifiedText?.trim() ||
          p.stats.length > 0
      );
      if (totalItems === 0 && !hasProfileInfo) {
        throw new LocalHttpError(
          400,
          "至少需要保留 1 条作品或具备主页基础资料后再生成自身画像融合草案。",
          "empty_input"
        );
      }

      const { visualInsights, stats: visualAnalysisStats } =
        await analyzeSnapshotSelectedMedia({
          snapshot,
          includedSections: includedSectionSet,
          excludedItemIds,
          signal,
        });
      const fusionDraft = await distillSelfProfileFromSocial({
        currentProfile,
        snapshot,
        filteredSections,
        visualInsights,
        visualAnalysisStats,
        signal,
      });
      assertNotAborted(signal);

      const includedSections = ALL_SOCIAL_SECTION_KEYS.filter((key) => {
        if (!includedSectionSet.has(key)) return false;
        const sec = filteredSections[key];
        return Boolean(
          sec &&
            (sec.items.length > 0 ||
              sec.status === "collected" ||
              sec.status === "partial")
        );
      });
      const nextSummary: SocialSnapshotSummary = {
        summaryKind: "self_merge",
        personaCautionNote: fusionDraft.personaSummaryNote,
        suggestedIcebreakers: [],
        createdTraitIds: [],
        builtAt: fusionDraft.generatedAt,
        includedSections,
        selfFusion: fusionDraft,
        visualAnalysisStats,
      };
      const updatedSnapshot =
        (await updateSelfSocialSnapshotSummary(
          snapshot.id,
          nextSummary,
          "built"
        )) || snapshot;

      return jsonResponse({
        snapshot: updatedSnapshot,
        fusionDraft,
        visualAnalysisStats,
      });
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
      const job = await mobileSocialCollector.performAction(
        jobId,
        parsed.action,
        ownerId,
        ownerType
      );
      return jsonResponse({ job });
    }

    // POST /api/social-collect/browser/close
    if (pathname === "/api/social-collect/browser/close" && method === "POST") {
      const result = await mobileSocialCollector.closeBrowser();
      return jsonResponse(result);
    }

    // POST /api/social-collect/browser/open-debug
    if (
      pathname === "/api/social-collect/browser/open-debug" &&
      method === "POST"
    ) {
      const parsed = OpenDebugSchema.parse(await readOptionalJsonBody(init));
      const result = await mobileSocialCollector.openDebugBrowser(parsed?.url);
      return jsonResponse(result);
    }

    return jsonResponse({ error: `未找到本地接口：${method} ${pathname}` }, 404);
  } catch (err) {
    return handleLocalError(err);
  }
}
