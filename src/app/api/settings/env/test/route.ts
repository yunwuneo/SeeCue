import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAiStatus, isSameOriginUrl } from "@/lib/ai/client";
import {
  isAllowedHttpPlaintextHost,
  isBlockedIpAddress,
  isBlockedMetadataHostname,
} from "@/lib/env-config";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed, isWebEnvEditEnabled } from "@/lib/settings-guard";
import type {
  EnvConnectionTestErrorCode,
  EnvConnectionTestResponse,
  EnvConnectionTestTargetResult,
} from "@/types/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const TEST_COOLDOWN_MS = 1500;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_MODELS_BODY_BYTES = 512 * 1024;
const MAX_ERROR_BODY_BYTES = 8 * 1024;
const PLACEHOLDER_DEEPSEEK_KEY = "sk-your-deepseek-api-key";
const OFFICIAL_DEEPSEEK_ORIGIN = "https://api.deepseek.com";
const BALANCE_ERROR_RE = /insufficient_balance|insufficient_quota|balance/i;

const TargetOverrideSchema = z
  .object({
    apiKey: z.string().max(512).optional(),
    baseUrl: z.string().max(512).optional(),
    model: z.string().max(128).optional(),
  })
  .strict();

const TestRequestSchema = z
  .object({
    target: z.enum(["deepseek", "vision", "all"]).default("all"),
    verifyQuota: z.boolean().optional(),
    overrides: z
      .object({
        deepseek: TargetOverrideSchema.optional(),
        vision: TargetOverrideSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

interface EnvTestGuardState {
  inFlight: boolean;
  lastRunAt: number;
}

declare global {
  var __newMeetEnvTestGuard: EnvTestGuardState | undefined;
}

function getTestGuardState(): EnvTestGuardState {
  if (!globalThis.__newMeetEnvTestGuard) {
    globalThis.__newMeetEnvTestGuard = {
      inFlight: false,
      lastRunAt: 0,
    };
  }
  return globalThis.__newMeetEnvTestGuard;
}

function tryGetOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

async function assertTargetHostAllowedForTest(
  rawBaseUrl: string
): Promise<{ ok: true; normalizedBase: string } | { ok: false; message: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawBaseUrl.trim());
  } catch {
    return { ok: false, message: "服务地址格式不正确，请检查是否完整。" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, message: "服务地址仅支持 https:// 或本地 http://。" };
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { ok: false, message: "服务地址不能包含账号密码或多余参数。" };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedMetadataHostname(hostname)) {
    return {
      ok: false,
      message: "这个服务地址不可用，请换成安全的 HTTPS 地址。",
    };
  }

  if (parsed.protocol === "http:" && !isAllowedHttpPlaintextHost(hostname)) {
    return {
      ok: false,
      message: "公网服务地址必须使用加密的 https:// 连接。",
    };
  }

  if (isIP(hostname) === 0) {
    let records: Array<{ address: string; family: number }>;
    try {
      records = await lookup(hostname, { all: true, verbatim: true });
    } catch {
      return {
        ok: false,
        message: "无法解析这个服务地址，请检查网络或地址拼写。",
      };
    }
    if (!records || records.length === 0) {
      return {
        ok: false,
        message: "无法解析这个服务地址，请检查地址拼写。",
      };
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return {
          ok: false,
          message: "这个服务地址不可用，请换成安全的 HTTPS 地址。",
        };
      }
      if (
        parsed.protocol === "http:" &&
        !isAllowedHttpPlaintextHost(rec.address)
      ) {
        return {
          ok: false,
          message: "公网服务地址必须使用加密的 https:// 连接。",
        };
      }
    }
  }

  return { ok: true, normalizedBase: rawBaseUrl.trim().replace(/\/+$/, "") };
}

async function readBoundedText(
  response: Response,
  maxBytes: number
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - total;
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        break;
      }
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      throw err;
    }
  }
  if (chunks.length === 0) return "";
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
}

async function readBoundedJson(response: Response): Promise<unknown | null> {
  const contentType = response.headers.get("content-type")?.toLowerCase() || "";
  if (!contentType.includes("json")) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const text = await readBoundedText(response, MAX_MODELS_BODY_BYTES);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function readErrorDetails(response: Response): Promise<string> {
  try {
    const raw = await readBoundedText(response, MAX_ERROR_BODY_BYTES);
    if (!raw) return "";
    try {
      const parsed = JSON.parse(raw) as {
        error?: { code?: unknown; type?: unknown; message?: unknown } | string;
        code?: unknown;
        type?: unknown;
        message?: unknown;
      };
      const parts: string[] = [];
      if (parsed.error && typeof parsed.error === "object") {
        if (typeof parsed.error.code === "string") parts.push(parsed.error.code);
        if (typeof parsed.error.type === "string") parts.push(parsed.error.type);
        if (typeof parsed.error.message === "string")
          parts.push(parsed.error.message);
      } else if (typeof parsed.error === "string") {
        parts.push(parsed.error);
      }
      if (typeof parsed.code === "string") parts.push(parsed.code);
      if (typeof parsed.type === "string") parts.push(parsed.type);
      if (typeof parsed.message === "string") parts.push(parsed.message);
      return parts.join(" ") || raw;
    } catch {
      return raw;
    }
  } catch {
    return "";
  }
}

function classifyHttpError(
  status: number,
  errorDetails: string,
  options: { isChatCompletion: boolean }
): { errorCode: EnvConnectionTestErrorCode; message: string } {
  const hasBalanceHint = BALANCE_ERROR_RE.test(errorDetails);
  if (
    status === 402 ||
    ((status === 400 || status === 403 || status === 429) && hasBalanceHint)
  ) {
    return {
      errorCode: "insufficient_balance",
      message: "账户余额不足，请到服务商处充值后再试",
    };
  }
  if (status === 401 || status === 403) {
    return {
      errorCode: "auth_failed",
      message: "钥匙不对，请检查是否复制完整",
    };
  }
  if (status === 429) {
    return {
      errorCode: "rate_limited",
      message: "服务请求太频繁，稍后再试",
    };
  }
  if (options.isChatCompletion && status === 404) {
    return {
      errorCode: "model_not_found",
      message: "没找到对应的模型名称，请检查模型设置",
    };
  }
  return {
    errorCode: "upstream_error",
    message: "服务暂时没回应，稍后再试",
  };
}

function classifyFetchError(err: unknown): {
  errorCode: "timeout" | "network_error";
  message: string;
} {
  if (
    err instanceof Error &&
    (err.name === "TimeoutError" || err.name === "AbortError")
  ) {
    return {
      errorCode: "timeout",
      message: "连接超时，请检查网络后再试",
    };
  }
  return {
    errorCode: "network_error",
    message: "连不上服务，请检查网络后再试",
  };
}

async function probeOpenAiCompatibleEndpoint(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  verifyQuota?: boolean;
  skipQuotaProbe?: boolean;
  reusedDeepseek?: boolean;
}): Promise<EnvConnectionTestTargetResult> {
  const extra =
    params.reusedDeepseek !== undefined
      ? { reusedDeepseek: params.reusedDeepseek }
      : {};

  const hostCheck = await assertTargetHostAllowedForTest(params.baseUrl);
  if (!hostCheck.ok) {
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      errorCode: "blocked_host",
      message: hostCheck.message,
      ...extra,
    };
  }

  const normalizedBase = hostCheck.normalizedBase;
  const shouldVerifyQuota = Boolean(params.verifyQuota && !params.skipQuotaProbe);
  const isOfficialDeepSeek =
    tryGetOrigin(normalizedBase) === OFFICIAL_DEEPSEEK_ORIGIN;
  let quotaVerified = Boolean(params.skipQuotaProbe);

  // Step 0: Official DeepSeek zero-token balance check when verifyQuota is enabled
  if (shouldVerifyQuota && isOfficialDeepSeek) {
    const balanceStartedAt = Date.now();
    let balanceResp: Response;
    try {
      balanceResp = await fetch(`${normalizedBase}/user/balance`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          Accept: "application/json",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const classified = classifyFetchError(err);
      return {
        configured: true,
        ok: false,
        baseUrl: params.baseUrl,
        model: params.model,
        method: "models",
        latencyMs: Date.now() - balanceStartedAt,
        ...classified,
        ...extra,
      };
    }

    if (balanceResp.status >= 300 && balanceResp.status < 400) {
      await balanceResp.body?.cancel().catch(() => {});
      return {
        configured: true,
        ok: false,
        baseUrl: params.baseUrl,
        model: params.model,
        method: "models",
        latencyMs: Date.now() - balanceStartedAt,
        errorCode: "redirect_blocked",
        message: "连不上服务，请检查网络后再试",
        ...extra,
      };
    }

    if (balanceResp.ok) {
      const balanceJson = await readBoundedJson(balanceResp).catch(() => null);
      const isAvailable =
        balanceJson && typeof balanceJson === "object"
          ? (balanceJson as { is_available?: unknown }).is_available
          : undefined;
      if (isAvailable === false) {
        return {
          configured: true,
          ok: false,
          baseUrl: params.baseUrl,
          model: params.model,
          method: "models",
          latencyMs: Date.now() - balanceStartedAt,
          errorCode: "insufficient_balance",
          message: "账户余额不足，请到服务商处充值后再试",
          ...extra,
        };
      }
      quotaVerified = true;
    } else if (balanceResp.status !== 404 && balanceResp.status !== 405) {
      const errDetails = await readErrorDetails(balanceResp);
      const classified = classifyHttpError(balanceResp.status, errDetails, {
        isChatCompletion: false,
      });
      return {
        configured: true,
        ok: false,
        baseUrl: params.baseUrl,
        model: params.model,
        method: "models",
        latencyMs: Date.now() - balanceStartedAt,
        ...classified,
        ...extra,
      };
    } else {
      await balanceResp.body?.cancel().catch(() => {});
    }
  }

  // Step 1: zero-token GET /models probe
  const startedAt = Date.now();
  const modelsUrl = `${normalizedBase}/models`;
  let modelsResp: Response;
  try {
    modelsResp = await fetch(modelsUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        Accept: "application/json",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const classified = classifyFetchError(err);
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "models",
      latencyMs: Date.now() - startedAt,
      ...classified,
      ...extra,
    };
  }

  if (modelsResp.status >= 300 && modelsResp.status < 400) {
    await modelsResp.body?.cancel().catch(() => {});
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "models",
      latencyMs: Date.now() - startedAt,
      errorCode: "redirect_blocked",
      message: "连不上服务，请检查网络后再试",
      ...extra,
    };
  }

  let modelsLatencyMs = Date.now() - startedAt;
  let modelFoundInList: boolean | null = null;
  let modelsOk = false;

  if (modelsResp.ok) {
    modelsOk = true;
    let json: unknown | null;
    try {
      json = await readBoundedJson(modelsResp);
    } catch (err) {
      const classified = classifyFetchError(err);
      return {
        configured: true,
        ok: false,
        baseUrl: params.baseUrl,
        model: params.model,
        method: "models",
        latencyMs: Date.now() - startedAt,
        ...classified,
        ...extra,
      };
    }
    modelsLatencyMs = Date.now() - startedAt;
    if (
      json &&
      typeof json === "object" &&
      Array.isArray((json as { data?: unknown }).data)
    ) {
      const list = (json as { data: unknown[] }).data;
      if (list.length > 0) {
        modelFoundInList = list.some(
          (item) =>
            Boolean(item) &&
            typeof item === "object" &&
            (item as { id?: unknown }).id === params.model
        );
      }
    }

    // Return immediately if quota doesn't need a follow-up chat completion probe
    if (!shouldVerifyQuota || quotaVerified) {
      return {
        configured: true,
        ok: true,
        baseUrl: params.baseUrl,
        model: params.model,
        method: "models",
        latencyMs: modelsLatencyMs,
        modelFoundInList,
        message:
          modelFoundInList === false
            ? `连接成功，但模型列表里没看到 ${params.model}。`
            : "连接成功",
        ...extra,
      };
    }
  } else if (
    modelsResp.status !== 404 &&
    modelsResp.status !== 405 &&
    modelsResp.status !== 501
  ) {
    const errDetails = await readErrorDetails(modelsResp);
    const classified = classifyHttpError(modelsResp.status, errDetails, {
      isChatCompletion: false,
    });
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "models",
      latencyMs: Date.now() - startedAt,
      ...classified,
      ...extra,
    };
  } else {
    await modelsResp.body?.cancel().catch(() => {});
    if (quotaVerified) {
      return {
        configured: true,
        ok: true,
        baseUrl: params.baseUrl,
        model: params.model,
        method: "models",
        latencyMs: Date.now() - startedAt,
        modelFoundInList: null,
        message: "连接成功",
        ...extra,
      };
    }
  }

  // Step 2: minimal POST /chat/completions probe (fallback for /models 404/405/501 or non-official verifyQuota)
  const chatStartedAt = Date.now();
  const chatUrl = `${normalizedBase}/chat/completions`;
  let chatResp: Response;
  try {
    chatResp = await fetch(chatUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model: params.model,
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 16,
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const classified = classifyFetchError(err);
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "chat_completion",
      latencyMs: Date.now() - chatStartedAt,
      ...classified,
      ...extra,
    };
  }

  const chatLatencyMs = Date.now() - chatStartedAt;

  if (chatResp.status >= 300 && chatResp.status < 400) {
    await chatResp.body?.cancel().catch(() => {});
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "chat_completion",
      latencyMs: chatLatencyMs,
      errorCode: "redirect_blocked",
      message: "连不上服务，请检查网络后再试",
      ...extra,
    };
  }

  if (!chatResp.ok) {
    const errDetails = await readErrorDetails(chatResp);
    const classified = classifyHttpError(chatResp.status, errDetails, {
      isChatCompletion: true,
    });
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "chat_completion",
      latencyMs: chatLatencyMs,
      ...classified,
      ...extra,
    };
  }

  await chatResp.body?.cancel().catch(() => {});

  return {
    configured: true,
    ok: true,
    baseUrl: params.baseUrl,
    model: params.model,
    method: "chat_completion",
    latencyMs: modelsOk ? modelsLatencyMs + chatLatencyMs : chatLatencyMs,
    modelFoundInList,
    message: "连接成功",
    ...extra,
  };
}

export async function POST(request: Request) {
  let acquired = false;
  const guard = getTestGuardState();

  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求格式不正确。", "invalid_json");
    }

    const { target, verifyQuota, overrides } = TestRequestSchema.parse(body);

    if (overrides !== undefined && !isWebEnvEditEnabled()) {
      throw new AppHttpError(
        403,
        "当前环境已禁止修改配置，不能使用自定义服务地址或钥匙进行测试。",
        "env_edit_disabled"
      );
    }

    const now = Date.now();
    if (guard.inFlight || now - guard.lastRunAt < TEST_COOLDOWN_MS) {
      throw new AppHttpError(
        429,
        "点得太快了，请稍后再试。",
        "rate_limited"
      );
    }
    guard.inFlight = true;
    guard.lastRunAt = now;
    acquired = true;

    const status = getAiStatus();
    const rawSavedDsKey = process.env.DEEPSEEK_API_KEY?.trim() || "";
    const savedDsKey =
      rawSavedDsKey && rawSavedDsKey !== PLACEHOLDER_DEEPSEEK_KEY
        ? rawSavedDsKey
        : "";
    const rawSavedVisionKey = process.env.VISION_API_KEY?.trim() || "";
    const savedVisionKey =
      rawSavedVisionKey && rawSavedVisionKey !== PLACEHOLDER_DEEPSEEK_KEY
        ? rawSavedVisionKey
        : "";

    const dsOverride = overrides?.deepseek;
    const visionOverride = overrides?.vision;

    const dsOverrideBase = dsOverride?.baseUrl?.trim() || "";
    const dsOverrideKeyRaw = dsOverride?.apiKey?.trim() || "";
    const dsOverrideKey =
      dsOverrideKeyRaw && dsOverrideKeyRaw !== PLACEHOLDER_DEEPSEEK_KEY
        ? dsOverrideKeyRaw
        : "";
    const effectiveDsBase = dsOverrideBase || status.deepseekBaseUrl;
    const effectiveDsModel = dsOverride?.model?.trim() || status.chatModel;
    const dsOriginChanged =
      Boolean(dsOverrideBase) &&
      !isSameOriginUrl(effectiveDsBase, status.deepseekBaseUrl);

    const effectiveDsKey = dsOverrideKey
      ? dsOverrideKey
      : dsOriginChanged
        ? ""
        : savedDsKey;

    const result: EnvConnectionTestResponse = {};

    if (target === "deepseek" || target === "all") {
      if (!effectiveDsKey) {
        result.deepseek = {
          configured: false,
          ok: false,
          baseUrl: effectiveDsBase,
          model: effectiveDsModel,
          errorCode: "not_configured",
          message: dsOriginChanged
            ? "更换服务地址后请填写对应的 AI 钥匙"
            : "还没填写 AI 钥匙",
        };
      } else {
        result.deepseek = await probeOpenAiCompatibleEndpoint({
          baseUrl: effectiveDsBase,
          apiKey: effectiveDsKey,
          model: effectiveDsModel,
          verifyQuota,
        });
      }
    }

    if (target === "vision" || target === "all") {
      const visionOverrideBase = visionOverride?.baseUrl?.trim() || "";
      const visionOverrideKeyRaw = visionOverride?.apiKey?.trim() || "";
      const visionOverrideKey =
        visionOverrideKeyRaw && visionOverrideKeyRaw !== PLACEHOLDER_DEEPSEEK_KEY
          ? visionOverrideKeyRaw
          : "";
      const hasSavedVisionBase = Boolean(process.env.VISION_BASE_URL?.trim());
      const effectiveVisionBase =
        visionOverrideBase ||
        (dsOverrideBase && !hasSavedVisionBase
          ? effectiveDsBase
          : status.visionBaseUrl);
      const effectiveVisionModel =
        visionOverride?.model?.trim() || status.visionModel;

      const visionOriginChanged = !isSameOriginUrl(
        effectiveVisionBase,
        status.visionBaseUrl
      );
      const sameOriginWithEffectiveDs = isSameOriginUrl(
        effectiveVisionBase,
        effectiveDsBase
      );

      let reusedDeepseek = false;
      let effectiveVisionKey = "";
      if (visionOverrideKey) {
        effectiveVisionKey = visionOverrideKey;
      } else if (!visionOriginChanged && savedVisionKey) {
        effectiveVisionKey = savedVisionKey;
      } else if (sameOriginWithEffectiveDs && effectiveDsKey) {
        effectiveVisionKey = effectiveDsKey;
        reusedDeepseek = true;
      }

      if (!effectiveVisionKey) {
        result.vision = {
          configured: false,
          ok: false,
          baseUrl: effectiveVisionBase,
          model: effectiveVisionModel,
          reusedDeepseek: false,
          errorCode: "not_configured",
          message:
            visionOriginChanged || (!sameOriginWithEffectiveDs && Boolean(effectiveDsKey))
              ? "更换服务地址后请填写对应的 AI 钥匙"
              : "还没填写看图服务所需的 AI 钥匙",
        };
      } else if (
        reusedDeepseek &&
        result.deepseek &&
        !result.deepseek.ok &&
        (result.deepseek.errorCode === "auth_failed" ||
          result.deepseek.errorCode === "insufficient_balance" ||
          result.deepseek.errorCode === "rate_limited")
      ) {
        result.vision = {
          ...result.deepseek,
          baseUrl: effectiveVisionBase,
          model: effectiveVisionModel,
          reusedDeepseek: true,
        };
      } else {
        const skipQuotaProbe = Boolean(
          verifyQuota && reusedDeepseek && result.deepseek?.ok
        );
        result.vision = await probeOpenAiCompatibleEndpoint({
          baseUrl: effectiveVisionBase,
          apiKey: effectiveVisionKey,
          model: effectiveVisionModel,
          verifyQuota,
          skipQuotaProbe,
          reusedDeepseek,
        });
      }
    }

    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  } finally {
    if (acquired) {
      guard.inFlight = false;
    }
  }
}
