import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAiStatus, isSameOriginUrl } from "@/lib/ai/client";
import { assertPrivacyPolicyAccepted } from "@/lib/compliance";
import {
  isAllowedHttpPlaintextHost,
  isBlockedIpAddress,
  isBlockedMetadataHostname,
} from "@/lib/env-config";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";
import type {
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
const PLACEHOLDER_DEEPSEEK_KEY = "sk-your-deepseek-api-key";

const TestRequestSchema = z
  .object({
    target: z.enum(["deepseek", "vision", "all"]).default("all"),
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

async function assertTargetHostAllowedForTest(
  rawBaseUrl: string
): Promise<{ ok: true; normalizedBase: string } | { ok: false; message: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawBaseUrl.trim());
  } catch {
    return { ok: false, message: "接口地址不是合法的 URL。" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, message: "接口地址仅支持 HTTP/HTTPS 协议。" };
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { ok: false, message: "接口地址不允许包含凭据、查询参数或 hash 片段。" };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedMetadataHostname(hostname)) {
    return {
      ok: false,
      message: "已拦截对元数据、链路本地或未指定地址的连接测试。",
    };
  }

  if (parsed.protocol === "http:" && !isAllowedHttpPlaintextHost(hostname)) {
    return {
      ok: false,
      message: "公网地址禁止使用明文 HTTP 连接测试，请改用 HTTPS。",
    };
  }

  // Literal IP: already checked by isBlockedMetadataHostname above
  if (isIP(hostname) === 0) {
    let records: Array<{ address: string; family: number }>;
    try {
      records = await lookup(hostname, { all: true, verbatim: true });
    } catch {
      return {
        ok: false,
        message: "域名解析失败，无法连接到目标服务器。",
      };
    }
    if (!records || records.length === 0) {
      return {
        ok: false,
        message: "未能解析目标域名地址。",
      };
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return {
          ok: false,
          message: "目标域名解析到了被禁止的链路本地、元数据、未指定或多播地址，已拦截。",
        };
      }
      if (
        parsed.protocol === "http:" &&
        !isAllowedHttpPlaintextHost(rec.address)
      ) {
        return {
          ok: false,
          message: "明文 HTTP 目标域名解析到了公网地址，为防止 API Key 明文泄露已拦截，请改用 HTTPS。",
        };
      }
    }
  }

  return { ok: true, normalizedBase: rawBaseUrl.trim().replace(/\/+$/, "") };
}

async function readBoundedJson(response: Response): Promise<unknown | null> {
  const contentType = response.headers.get("content-type")?.toLowerCase() || "";
  if (!contentType.includes("json")) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MODELS_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      throw err;
    }
    return null;
  }

  try {
    const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return JSON.parse(merged.toString("utf8"));
  } catch {
    return null;
  }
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
      message: "连接测试超时（超过 8 秒）。",
    };
  }
  return {
    errorCode: "network_error",
    message: "网络请求失败，请检查网络连通性或接口地址。",
  };
}

async function probeOpenAiCompatibleEndpoint(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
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

  const startedAt = Date.now();
  const modelsUrl = `${hostCheck.normalizedBase}/models`;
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
      message: "接口返回了重定向响应，出于安全考虑已拦截跟随。",
      ...extra,
    };
  }

  if (modelsResp.status === 401 || modelsResp.status === 403) {
    await modelsResp.body?.cancel().catch(() => {});
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "models",
      latencyMs: Date.now() - startedAt,
      errorCode: "auth_failed",
      message: `鉴权失败（HTTP ${modelsResp.status}），请检查 API Key 是否正确且有效。`,
      ...extra,
    };
  }

  if (modelsResp.ok) {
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
    const latencyMs = Date.now() - startedAt;
    let modelFoundInList: boolean | null = null;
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

    if (modelFoundInList === false) {
      return {
        configured: true,
        ok: true,
        baseUrl: params.baseUrl,
        model: params.model,
        method: "models",
        latencyMs,
        modelFoundInList: false,
        message: `接口连接与鉴权成功，但模型列表未显式包含 ${params.model}（部分兼容代理或视觉模型可能不列在 /models 中）。`,
        ...extra,
      };
    }

    return {
      configured: true,
      ok: true,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "models",
      latencyMs,
      modelFoundInList,
      message:
        modelFoundInList === true
          ? `连接成功，鉴权通过且已找到模型 ${params.model}（零 Token 探测）。`
          : "连接与鉴权成功（零 Token 探测，未返回可核对的模型列表）。",
      ...extra,
    };
  }

  // Fallback to minimal chat completion probe when /models is unsupported
  if (
    modelsResp.status !== 404 &&
    modelsResp.status !== 405 &&
    modelsResp.status !== 501
  ) {
    await modelsResp.body?.cancel().catch(() => {});
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "models",
      latencyMs: Date.now() - startedAt,
      errorCode: "upstream_error",
      message: `上游接口返回异常状态（HTTP ${modelsResp.status}）。`,
      ...extra,
    };
  }

  await modelsResp.body?.cancel().catch(() => {});

  const chatStartedAt = Date.now();
  const chatUrl = `${hostCheck.normalizedBase}/chat/completions`;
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
        max_tokens: 64,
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
  await chatResp.body?.cancel().catch(() => {});

  if (chatResp.status >= 300 && chatResp.status < 400) {
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "chat_completion",
      latencyMs: chatLatencyMs,
      errorCode: "redirect_blocked",
      message: "接口返回了重定向响应，出于安全考虑已拦截跟随。",
      ...extra,
    };
  }

  if (chatResp.status === 401 || chatResp.status === 403) {
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "chat_completion",
      latencyMs: chatLatencyMs,
      errorCode: "auth_failed",
      message: `鉴权失败（HTTP ${chatResp.status}），请检查 API Key 是否正确且有效。`,
      ...extra,
    };
  }

  if (chatResp.status === 404) {
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "chat_completion",
      latencyMs: chatLatencyMs,
      errorCode: "model_not_found",
      message: `模型或接口路径不存在（HTTP 404）：${params.model}。`,
      ...extra,
    };
  }

  if (!chatResp.ok) {
    return {
      configured: true,
      ok: false,
      baseUrl: params.baseUrl,
      model: params.model,
      method: "chat_completion",
      latencyMs: chatLatencyMs,
      errorCode: "upstream_error",
      message: `上游接口返回异常状态（HTTP ${chatResp.status}）。`,
      ...extra,
    };
  }

  return {
    configured: true,
    ok: true,
    baseUrl: params.baseUrl,
    model: params.model,
    method: "chat_completion",
    latencyMs: chatLatencyMs,
    modelFoundInList: null,
    message: `连接成功，已通过最小化对话探测验证模型 ${params.model}。`,
    ...extra,
  };
}

export async function POST(request: Request) {
  let acquired = false;
  const guard = getTestGuardState();

  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    await assertPrivacyPolicyAccepted();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }

    const { target } = TestRequestSchema.parse(body);

    const now = Date.now();
    if (guard.inFlight || now - guard.lastRunAt < TEST_COOLDOWN_MS) {
      throw new AppHttpError(
        429,
        "连接测试请求过于频繁，请稍候再试。",
        "rate_limited"
      );
    }
    guard.inFlight = true;
    guard.lastRunAt = now;
    acquired = true;

    const status = getAiStatus();
    const rawDsKey = process.env.DEEPSEEK_API_KEY?.trim() || "";
    const hasDsKey = Boolean(rawDsKey && rawDsKey !== PLACEHOLDER_DEEPSEEK_KEY);
    const rawVisionKey = process.env.VISION_API_KEY?.trim() || "";
    const customVisionKey =
      rawVisionKey && rawVisionKey !== PLACEHOLDER_DEEPSEEK_KEY
        ? rawVisionKey
        : "";

    const result: EnvConnectionTestResponse = {};

    if (target === "deepseek" || target === "all") {
      if (!hasDsKey) {
        result.deepseek = {
          configured: false,
          ok: false,
          baseUrl: status.deepseekBaseUrl,
          model: status.chatModel,
          errorCode: "not_configured",
          message: "未配置有效的 DEEPSEEK_API_KEY。",
        };
      } else {
        result.deepseek = await probeOpenAiCompatibleEndpoint({
          baseUrl: status.deepseekBaseUrl,
          apiKey: rawDsKey,
          model: status.chatModel,
        });
      }
    }

    if (target === "vision" || target === "all") {
      const sameOrigin = isSameOriginUrl(
        status.visionBaseUrl,
        status.deepseekBaseUrl
      );
      const reusedDeepseek = !customVisionKey && sameOrigin && hasDsKey;
      const visionApiKey = customVisionKey || (reusedDeepseek ? rawDsKey : "");

      if (!visionApiKey) {
        result.vision = {
          configured: false,
          ok: false,
          baseUrl: status.visionBaseUrl,
          model: status.visionModel,
          reusedDeepseek: false,
          errorCode: "not_configured",
          message:
            !sameOrigin && hasDsKey
              ? "VISION_BASE_URL 与 DEEPSEEK_BASE_URL 不同源，已禁止复用 DEEPSEEK_API_KEY，请单独配置 VISION_API_KEY。"
              : "未配置视觉模型所需的 API Key。",
        };
      } else {
        result.vision = await probeOpenAiCompatibleEndpoint({
          baseUrl: status.visionBaseUrl,
          apiKey: visionApiKey,
          model: status.visionModel,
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
