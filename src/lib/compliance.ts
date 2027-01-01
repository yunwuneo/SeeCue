/**
 * Pure TypeScript privacy & AI consent compliance core.
 * ZERO `node:*` imports and ZERO imports from `@/db/repositories` (prevents circular deps).
 * Safe for Web (Node.js), Windows Desktop sidecar, and Android static SPA.
 */

import { z } from "zod";
import { getDefaultDbAdapter, hasDefaultDbAdapter } from "@/db/adapter";
import {
  DEFAULT_DEEPSEEK_BASE_URL,
  getRuntimeAiConfig,
  normalizeAiOrigin,
} from "@/lib/runtime-config";
import {
  COMPLIANCE_SETTINGS_KEY,
  CURRENT_AI_CONSENT_VERSION,
  CURRENT_PRIVACY_POLICY_VERSION,
  CURRENT_SOCIAL_COLLECT_NOTICE_VERSION,
  DESKTOP_CAPTURE_CONSENT_VERSION,
  type AiConsentEndpointInfo,
  type AiConsentRequiredReason,
  type AuthorizedAiEndpointInfo,
  type ComplianceConsentRecord,
  type ComplianceStatusSummary,
} from "@/types/domain";

export {
  COMPLIANCE_SETTINGS_KEY,
  CURRENT_AI_CONSENT_VERSION,
  CURRENT_PRIVACY_POLICY_VERSION,
  CURRENT_SOCIAL_COLLECT_NOTICE_VERSION,
  DESKTOP_CAPTURE_CONSENT_VERSION,
};

export type AiConsentTarget = "deepseek" | "vision";

export class PrivacyPolicyRequiredError extends Error {
  readonly statusCode = 428;
  readonly code = "privacy_policy_required" as const;
  readonly requiredVersion: number;

  constructor(
    message = "请先阅读并同意隐私政策后再继续使用此功能。",
    requiredVersion = CURRENT_PRIVACY_POLICY_VERSION
  ) {
    super(message);
    this.name = "PrivacyPolicyRequiredError";
    this.requiredVersion = requiredVersion;
  }
}

export class AiConsentRequiredError extends Error {
  readonly statusCode = 428;
  readonly code = "ai_consent_required" as const;
  readonly reason: AiConsentRequiredReason;
  readonly requiredVersion: number;
  readonly missingOrigins: string[];
  readonly endpoints: AiConsentEndpointInfo[];

  constructor(params: {
    message?: string;
    reason: AiConsentRequiredReason;
    requiredVersion?: number;
    missingOrigins: string[];
    endpoints: AiConsentEndpointInfo[];
  }) {
    super(
      params.message ||
        "即将把相关内容发送至已配置的 AI 服务进行处理，请先确认并授权。"
    );
    this.name = "AiConsentRequiredError";
    this.reason = params.reason;
    this.requiredVersion = params.requiredVersion ?? CURRENT_AI_CONSENT_VERSION;
    this.missingOrigins = params.missingOrigins;
    this.endpoints = params.endpoints;
  }
}

export function isComplianceError(
  err: unknown
): err is PrivacyPolicyRequiredError | AiConsentRequiredError {
  return (
    err instanceof PrivacyPolicyRequiredError ||
    err instanceof AiConsentRequiredError
  );
}

const DEFAULT_OFFICIAL_ORIGIN =
  normalizeAiOrigin(DEFAULT_DEEPSEEK_BASE_URL) ?? "https://api.deepseek.com";

const ComplianceConsentRecordSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  policyVersion: z.number().int().finite().nullable().default(null),
  privacyPolicyAcceptedAt: z.number().finite().nullable().default(null),
  privacyPolicyDeclinedAt: z.number().finite().nullable().default(null),
  aiConsentVersion: z.number().int().finite().nullable().default(null),
  aiConsentGrantedAt: z.number().finite().nullable().default(null),
  aiConsentedOrigins: z.array(z.string()).default([]),
  aiConsentedOriginTimestamps: z.record(z.string(), z.number().finite()).optional(),
  aiConsentRevokedAt: z.number().finite().nullable().default(null),
  socialCollectNoticeVersion: z.number().int().finite().nullable().default(null),
  socialCollectNoticeAcceptedAt: z.number().finite().nullable().default(null),
  desktopCaptureConsentVersion: z.number().int().finite().default(0),
  desktopCaptureConsentedAt: z.string().nullable().default(null),
  desktopCaptureRevokedAt: z.string().nullable().default(null),
  updatedAt: z.number().finite().default(0),
});

export function createEmptyComplianceConsent(): ComplianceConsentRecord {
  return {
    schemaVersion: 1,
    policyVersion: null,
    privacyPolicyAcceptedAt: null,
    privacyPolicyDeclinedAt: null,
    aiConsentVersion: null,
    aiConsentGrantedAt: null,
    aiConsentedOrigins: [],
    aiConsentedOriginTimestamps: {},
    aiConsentRevokedAt: null,
    socialCollectNoticeVersion: null,
    socialCollectNoticeAcceptedAt: null,
    desktopCaptureConsentVersion: 0,
    desktopCaptureConsentedAt: null,
    desktopCaptureRevokedAt: null,
    updatedAt: 0,
  };
}

function normalizeOriginList(rawOrigins: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawOrigins) {
    const normalized = normalizeAiOrigin(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

function normalizeOriginTimestamps(
  raw: Record<string, number> | undefined,
  allowedOrigins: ReadonlySet<string>
): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    const normalized = normalizeAiOrigin(k);
    if (!normalized || !allowedOrigins.has(normalized)) continue;
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      out[normalized] = v;
    }
  }
  return out;
}

function parseIpv4Octets(hostname: string): [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const c = Number(match[3]);
  const d = Number(match[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return null;
  return [a, b, c, d];
}

function isLocalOrLanIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  // 127.0.0.0/8 loopback
  if (a === 127) return true;
  // 10.0.0.0/8 private
  if (a === 10) return true;
  // 192.168.0.0/16 private
  if (a === 192 && b === 168) return true;
  // 172.16.0.0/12 private
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isLocalOrLanOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    const rawHost = parsed.hostname
      .replace(/^\[|\]$/g, "")
      .replace(/\.+$/, "")
      .toLowerCase();
    if (
      rawHost === "localhost" ||
      rawHost === "127.0.0.1" ||
      rawHost === "::1" ||
      rawHost.endsWith(".local")
    ) {
      return true;
    }
    const ipv4 = parseIpv4Octets(rawHost);
    if (ipv4) {
      return isLocalOrLanIpv4(ipv4);
    }
    // IPv4-mapped IPv6 like ::ffff:192.168.1.10 or hex form ::ffff:c0a8:010a
    if (rawHost.startsWith("::ffff:")) {
      const rest = rawHost.slice("::ffff:".length);
      const mappedV4 = parseIpv4Octets(rest);
      if (mappedV4) return isLocalOrLanIpv4(mappedV4);
      const hexParts = rest.split(":");
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0] || "", 16);
        const lo = Number.parseInt(hexParts[1] || "", 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo) && hi <= 0xffff && lo <= 0xffff) {
          return isLocalOrLanIpv4([
            (hi >> 8) & 0xff,
            hi & 0xff,
            (lo >> 8) & 0xff,
            lo & 0xff,
          ]);
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function classifyAiOrigin(origin: string): {
  providerLabel: string;
  isDefaultOfficial: boolean;
  isLocalOrLan: boolean;
  crossBorderRisk: boolean;
} {
  const normalized = normalizeAiOrigin(origin) ?? origin.trim().toLowerCase();
  const isDefaultOfficial = normalized === DEFAULT_OFFICIAL_ORIGIN;
  if (isDefaultOfficial) {
    return {
      providerLabel: "DeepSeek 官方",
      isDefaultOfficial: true,
      isLocalOrLan: false,
      crossBorderRisk: false,
    };
  }
  const isLocalOrLan = isLocalOrLanOrigin(normalized);
  if (isLocalOrLan) {
    return {
      providerLabel: "本机/局域网自建服务",
      isDefaultOfficial: false,
      isLocalOrLan: true,
      crossBorderRisk: false,
    };
  }
  return {
    providerLabel: "自定义第三方服务",
    isDefaultOfficial: false,
    isLocalOrLan: false,
    crossBorderRisk: true,
  };
}

export function resolveConfiguredAiEndpoints(
  targets?: AiConsentTarget[]
): AiConsentEndpointInfo[] {
  const status = getRuntimeAiConfig();
  const includeTargets: AiConsentTarget[] = targets
    ? Array.from(new Set(targets))
    : status.visionConfigured ||
        normalizeAiOrigin(status.visionBaseUrl) ===
          normalizeAiOrigin(status.deepseekBaseUrl)
      ? ["deepseek", "vision"]
      : ["deepseek"];

  const byOrigin = new Map<string, AiConsentEndpointInfo>();

  const addEndpoint = (
    rawBaseUrl: string,
    role: "chat" | "vision",
    model: string
  ) => {
    const trimmedUrl = rawBaseUrl.trim();
    let normalized: string;
    if (trimmedUrl.length > 0) {
      const parsed = normalizeAiOrigin(trimmedUrl);
      if (!parsed) {
        throw new Error(
          "AI 服务地址格式无效，请检查设置（不允许包含账号密码或非 http/https 协议）。"
        );
      }
      normalized = parsed;
    } else {
      normalized =
        normalizeAiOrigin(DEFAULT_DEEPSEEK_BASE_URL) ??
        "https://api.deepseek.com";
    }
    const existing = byOrigin.get(normalized);
    if (existing) {
      if (!existing.roles.includes(role)) {
        existing.roles.push(role);
      }
      const trimmedModel = model.trim();
      if (trimmedModel && !existing.models.includes(trimmedModel)) {
        existing.models.push(trimmedModel);
      }
      return;
    }
    const meta = classifyAiOrigin(normalized);
    const trimmedModel = model.trim();
    byOrigin.set(normalized, {
      origin: normalized,
      roles: [role],
      models: trimmedModel ? [trimmedModel] : [],
      ...meta,
    });
  };

  for (const target of includeTargets) {
    if (target === "deepseek") {
      addEndpoint(
        status.deepseekBaseUrl || DEFAULT_DEEPSEEK_BASE_URL,
        "chat",
        status.chatModel
      );
    } else if (target === "vision") {
      addEndpoint(
        status.visionBaseUrl || status.deepseekBaseUrl || DEFAULT_DEEPSEEK_BASE_URL,
        "vision",
        status.visionModel
      );
    }
  }

  return Array.from(byOrigin.values());
}

export async function loadComplianceConsent(): Promise<ComplianceConsentRecord> {
  if (!hasDefaultDbAdapter()) {
    return createEmptyComplianceConsent();
  }
  const db = getDefaultDbAdapter();
  const row = await db.get<{ value_json?: string; updated_at?: number }>(
    "SELECT value_json, updated_at FROM app_settings WHERE key = ?",
    [COMPLIANCE_SETTINGS_KEY]
  );
  if (!row || typeof row.value_json !== "string" || !row.value_json.trim()) {
    return createEmptyComplianceConsent();
  }
  try {
    const raw = JSON.parse(row.value_json) as unknown;
    const parsed = ComplianceConsentRecordSchema.safeParse(raw);
    if (!parsed.success) {
      return createEmptyComplianceConsent();
    }
    const normalizedOrigins = normalizeOriginList(parsed.data.aiConsentedOrigins);
    const allowedSet = new Set(normalizedOrigins);
    const timestamps = normalizeOriginTimestamps(
      parsed.data.aiConsentedOriginTimestamps,
      allowedSet
    );
    return {
      ...parsed.data,
      aiConsentedOrigins: normalizedOrigins,
      aiConsentedOriginTimestamps: timestamps,
      updatedAt:
        parsed.data.updatedAt > 0
          ? parsed.data.updatedAt
          : Number(row.updated_at ?? 0),
    };
  } catch {
    return createEmptyComplianceConsent();
  }
}

export async function saveComplianceConsent(
  record: ComplianceConsentRecord
): Promise<ComplianceConsentRecord> {
  const normalizedOrigins = normalizeOriginList(record.aiConsentedOrigins);
  const allowedSet = new Set(normalizedOrigins);
  const next: ComplianceConsentRecord = {
    schemaVersion: 1,
    policyVersion: record.policyVersion,
    privacyPolicyAcceptedAt: record.privacyPolicyAcceptedAt,
    privacyPolicyDeclinedAt: record.privacyPolicyDeclinedAt,
    aiConsentVersion: record.aiConsentVersion,
    aiConsentGrantedAt: record.aiConsentGrantedAt,
    aiConsentedOrigins: normalizedOrigins,
    aiConsentedOriginTimestamps: normalizeOriginTimestamps(
      record.aiConsentedOriginTimestamps,
      allowedSet
    ),
    aiConsentRevokedAt: record.aiConsentRevokedAt,
    socialCollectNoticeVersion: record.socialCollectNoticeVersion,
    socialCollectNoticeAcceptedAt: record.socialCollectNoticeAcceptedAt,
    desktopCaptureConsentVersion: record.desktopCaptureConsentVersion ?? 0,
    desktopCaptureConsentedAt: record.desktopCaptureConsentedAt ?? null,
    desktopCaptureRevokedAt: record.desktopCaptureRevokedAt ?? null,
    updatedAt: record.updatedAt > 0 ? record.updatedAt : Date.now(),
  };

  const db = getDefaultDbAdapter();
  await db.run(
    `INSERT INTO app_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`,
    [COMPLIANCE_SETTINGS_KEY, JSON.stringify(next), next.updatedAt]
  );
  return next;
}

function isPrivacyAccepted(consent: ComplianceConsentRecord): boolean {
  return (
    consent.privacyPolicyAcceptedAt !== null &&
    consent.policyVersion !== null &&
    consent.policyVersion >= CURRENT_PRIVACY_POLICY_VERSION
  );
}

export function isDesktopCaptureConsented(
  consent: ComplianceConsentRecord
): boolean {
  return (
    consent.desktopCaptureConsentVersion >= DESKTOP_CAPTURE_CONSENT_VERSION &&
    Boolean(consent.desktopCaptureConsentedAt) &&
    !consent.desktopCaptureRevokedAt
  );
}

function isSocialNoticeAccepted(consent: ComplianceConsentRecord): boolean {
  return (
    consent.socialCollectNoticeAcceptedAt !== null &&
    consent.socialCollectNoticeVersion !== null &&
    consent.socialCollectNoticeVersion >= CURRENT_SOCIAL_COLLECT_NOTICE_VERSION
  );
}

function evaluateAiConsent(
  consent: ComplianceConsentRecord,
  endpoints: AiConsentEndpointInfo[]
): {
  granted: boolean;
  reason?: AiConsentRequiredReason;
  missingOrigins: string[];
  requiredEndpoints: AiConsentEndpointInfo[];
} {
  const allOrigins = endpoints.map((e) => e.origin);
  const consentedSet = new Set(normalizeOriginList(consent.aiConsentedOrigins));

  if (consent.aiConsentRevokedAt !== null && consent.aiConsentGrantedAt === null) {
    return {
      granted: false,
      reason: "revoked",
      missingOrigins: allOrigins,
      requiredEndpoints: endpoints,
    };
  }
  if (consent.aiConsentGrantedAt === null || consent.aiConsentVersion === null) {
    return {
      granted: false,
      reason: "never_granted",
      missingOrigins: allOrigins,
      requiredEndpoints: endpoints,
    };
  }
  if (consent.aiConsentVersion < CURRENT_AI_CONSENT_VERSION) {
    return {
      granted: false,
      reason: "version_outdated",
      missingOrigins: allOrigins,
      requiredEndpoints: endpoints,
    };
  }

  const missingEndpoints = endpoints.filter((e) => !consentedSet.has(e.origin));
  if (missingEndpoints.length > 0) {
    return {
      granted: false,
      reason: "new_origin",
      missingOrigins: missingEndpoints.map((e) => e.origin),
      requiredEndpoints: missingEndpoints,
    };
  }

  return {
    granted: true,
    missingOrigins: [],
    requiredEndpoints: [],
  };
}

export async function getComplianceStatusSummary(): Promise<ComplianceStatusSummary> {
  const consent = await loadComplianceConsent();
  const privacyPolicyAccepted = isPrivacyAccepted(consent);
  const privacyPolicyDeclined =
    !privacyPolicyAccepted && consent.privacyPolicyDeclinedAt !== null;
  const socialCollectNoticeAccepted = isSocialNoticeAccepted(consent);
  const desktopCaptureConsented =
    privacyPolicyAccepted && isDesktopCaptureConsented(consent);

  let configuredEndpoints: AiConsentEndpointInfo[] = [];
  let endpointResolveFailed = false;
  try {
    configuredEndpoints = resolveConfiguredAiEndpoints();
  } catch {
    configuredEndpoints = [];
    endpointResolveFailed = true;
  }

  const aiEval = endpointResolveFailed
    ? {
        granted: false,
        missingOrigins: [] as string[],
        requiredEndpoints: [] as AiConsentEndpointInfo[],
      }
    : evaluateAiConsent(consent, configuredEndpoints);
  const aiConsentState: ComplianceStatusSummary["aiConsentState"] =
    !privacyPolicyAccepted
      ? "privacy_required"
      : endpointResolveFailed
        ? "needs_consent"
        : aiEval.granted
          ? "granted"
          : "needs_consent";

  const authorizedEndpoints: AuthorizedAiEndpointInfo[] =
    consent.aiConsentedOrigins.map((origin) => {
      const meta = classifyAiOrigin(origin);
      const consentedAt =
        consent.aiConsentedOriginTimestamps?.[origin] ??
        consent.aiConsentGrantedAt ??
        null;
      return {
        origin,
        providerLabel: meta.providerLabel,
        isDefaultOfficial: meta.isDefaultOfficial,
        consentedAt,
      };
    });

  return {
    consent,
    requiredVersions: {
      privacyPolicy: CURRENT_PRIVACY_POLICY_VERSION,
      aiConsent: CURRENT_AI_CONSENT_VERSION,
      socialCollectNotice: CURRENT_SOCIAL_COLLECT_NOTICE_VERSION,
      desktopCaptureConsent: DESKTOP_CAPTURE_CONSENT_VERSION,
    },
    privacyPolicyAccepted,
    privacyPolicyDeclined,
    socialCollectNoticeAccepted,
    desktopCaptureConsented,
    aiConsentState,
    configuredEndpoints,
    missingOrigins: aiEval.missingOrigins,
    authorizedEndpoints,
  };
}

export async function assertPrivacyPolicyAccepted(): Promise<ComplianceConsentRecord> {
  const consent = await loadComplianceConsent();
  if (!isPrivacyAccepted(consent)) {
    throw new PrivacyPolicyRequiredError(
      "请先阅读并同意隐私政策后再继续使用此功能。",
      CURRENT_PRIVACY_POLICY_VERSION
    );
  }
  return consent;
}

export async function hasValidAiConsentForTargets(
  targets: AiConsentTarget[]
): Promise<boolean> {
  const consent = await loadComplianceConsent();
  if (!isPrivacyAccepted(consent)) {
    return false;
  }
  const endpoints = resolveConfiguredAiEndpoints(targets);
  if (endpoints.length === 0) return false;
  return evaluateAiConsent(consent, endpoints).granted;
}

export async function assertAiConsentForTargets(
  targets: AiConsentTarget[]
): Promise<ComplianceConsentRecord> {
  const consent = await assertPrivacyPolicyAccepted();
  const endpoints = resolveConfiguredAiEndpoints(targets);
  const evaluation = evaluateAiConsent(consent, endpoints);
  if (!evaluation.granted) {
    const reason = evaluation.reason ?? "never_granted";
    const reasonMessage =
      reason === "revoked"
        ? "你已撤回 AI 数据传输授权，如需继续使用 AI 功能请重新确认。"
        : reason === "version_outdated"
          ? "AI 数据传输授权说明已更新，请重新阅读并确认后继续。"
          : reason === "new_origin"
            ? "检测到新的 AI 服务地址尚未授权，请确认后继续发送数据。"
            : "使用 AI 功能前，请确认允许将相关内容发送至已配置的 AI 服务处理。";
    throw new AiConsentRequiredError({
      message: reasonMessage,
      reason,
      requiredVersion: CURRENT_AI_CONSENT_VERSION,
      missingOrigins: evaluation.missingOrigins,
      endpoints: evaluation.requiredEndpoints,
    });
  }
  return consent;
}

export async function acceptPrivacyPolicy(
  version: number = CURRENT_PRIVACY_POLICY_VERSION
): Promise<ComplianceConsentRecord> {
  const current = await loadComplianceConsent();
  const now = Date.now();
  const nextVersion = Math.max(version, CURRENT_PRIVACY_POLICY_VERSION);
  return saveComplianceConsent({
    ...current,
    policyVersion: nextVersion,
    privacyPolicyAcceptedAt: now,
    privacyPolicyDeclinedAt: null,
    updatedAt: now,
  });
}

export async function declinePrivacyPolicy(): Promise<ComplianceConsentRecord> {
  const current = await loadComplianceConsent();
  const now = Date.now();
  return saveComplianceConsent({
    schemaVersion: 1,
    policyVersion: null,
    privacyPolicyAcceptedAt: null,
    privacyPolicyDeclinedAt: now,
    aiConsentVersion: null,
    aiConsentGrantedAt: null,
    aiConsentedOrigins: [],
    aiConsentedOriginTimestamps: {},
    aiConsentRevokedAt:
      current.aiConsentGrantedAt !== null ? now : current.aiConsentRevokedAt,
    socialCollectNoticeVersion: null,
    socialCollectNoticeAcceptedAt: null,
    desktopCaptureConsentVersion: 0,
    desktopCaptureConsentedAt: null,
    desktopCaptureRevokedAt:
      current.desktopCaptureConsentedAt !== null
        ? new Date(now).toISOString()
        : current.desktopCaptureRevokedAt,
    updatedAt: now,
  });
}

export async function grantAiConsent(
  version: number = CURRENT_AI_CONSENT_VERSION,
  origins: string[]
): Promise<ComplianceConsentRecord> {
  const current = await assertPrivacyPolicyAccepted();
  const normalizedOrigins = normalizeOriginList(origins);
  if (normalizedOrigins.length === 0) {
    throw new Error("至少需要指定一个有效的 AI 服务地址进行授权。");
  }
  const now = Date.now();
  const merged = normalizeOriginList([
    ...current.aiConsentedOrigins,
    ...normalizedOrigins,
  ]);
  const timestamps: Record<string, number> = {
    ...(current.aiConsentedOriginTimestamps ?? {}),
  };
  for (const origin of normalizedOrigins) {
    timestamps[origin] = now;
  }
  const nextVersion = Math.max(version, CURRENT_AI_CONSENT_VERSION);
  return saveComplianceConsent({
    ...current,
    aiConsentVersion: nextVersion,
    aiConsentGrantedAt: now,
    aiConsentedOrigins: merged,
    aiConsentedOriginTimestamps: timestamps,
    aiConsentRevokedAt: null,
    updatedAt: now,
  });
}

export async function revokeAiConsent(
  origins?: string[]
): Promise<ComplianceConsentRecord> {
  const current = await loadComplianceConsent();
  const now = Date.now();
  if (!origins || origins.length === 0) {
    return saveComplianceConsent({
      ...current,
      aiConsentVersion: null,
      aiConsentGrantedAt: null,
      aiConsentedOrigins: [],
      aiConsentedOriginTimestamps: {},
      aiConsentRevokedAt: now,
      updatedAt: now,
    });
  }

  const removeSet = new Set(normalizeOriginList(origins));
  const remaining = current.aiConsentedOrigins.filter(
    (origin) => !removeSet.has(origin)
  );
  const nextTimestamps: Record<string, number> = {};
  for (const origin of remaining) {
    const ts = current.aiConsentedOriginTimestamps?.[origin];
    if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
      nextTimestamps[origin] = ts;
    }
  }

  if (remaining.length === 0) {
    return saveComplianceConsent({
      ...current,
      aiConsentVersion: null,
      aiConsentGrantedAt: null,
      aiConsentedOrigins: [],
      aiConsentedOriginTimestamps: {},
      aiConsentRevokedAt: now,
      updatedAt: now,
    });
  }

  return saveComplianceConsent({
    ...current,
    aiConsentedOrigins: remaining,
    aiConsentedOriginTimestamps: nextTimestamps,
    updatedAt: now,
  });
}

export async function revokePrivacyPolicy(): Promise<ComplianceConsentRecord> {
  const current = await loadComplianceConsent();
  const now = Date.now();
  return saveComplianceConsent({
    schemaVersion: 1,
    policyVersion: null,
    privacyPolicyAcceptedAt: null,
    privacyPolicyDeclinedAt: now,
    aiConsentVersion: null,
    aiConsentGrantedAt: null,
    aiConsentedOrigins: [],
    aiConsentedOriginTimestamps: {},
    aiConsentRevokedAt:
      current.aiConsentGrantedAt !== null ? now : current.aiConsentRevokedAt,
    socialCollectNoticeVersion: null,
    socialCollectNoticeAcceptedAt: null,
    desktopCaptureConsentVersion: 0,
    desktopCaptureConsentedAt: null,
    desktopCaptureRevokedAt:
      current.desktopCaptureConsentedAt !== null
        ? new Date(now).toISOString()
        : current.desktopCaptureRevokedAt,
    updatedAt: now,
  });
}

export async function acceptSocialCollectNotice(
  version: number = CURRENT_SOCIAL_COLLECT_NOTICE_VERSION
): Promise<ComplianceConsentRecord> {
  const current = await assertPrivacyPolicyAccepted();
  const now = Date.now();
  const nextVersion = Math.max(version, CURRENT_SOCIAL_COLLECT_NOTICE_VERSION);
  return saveComplianceConsent({
    ...current,
    socialCollectNoticeVersion: nextVersion,
    socialCollectNoticeAcceptedAt: now,
    updatedAt: now,
  });
}

export async function acceptDesktopCaptureConsent(): Promise<ComplianceConsentRecord> {
  const current = await assertPrivacyPolicyAccepted();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  return saveComplianceConsent({
    ...current,
    desktopCaptureConsentVersion: DESKTOP_CAPTURE_CONSENT_VERSION,
    desktopCaptureConsentedAt: nowIso,
    desktopCaptureRevokedAt: null,
    updatedAt: nowMs,
  });
}

export async function revokeDesktopCaptureConsent(): Promise<ComplianceConsentRecord> {
  const current = await loadComplianceConsent();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  return saveComplianceConsent({
    ...current,
    desktopCaptureConsentVersion: 0,
    desktopCaptureConsentedAt: null,
    desktopCaptureRevokedAt: nowIso,
    updatedAt: nowMs,
  });
}
