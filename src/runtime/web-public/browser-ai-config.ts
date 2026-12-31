import { z } from "zod";
import { AiConfigError } from "@/lib/ai/client";
import { parseExternalHttpUrl } from "@/lib/external-url";
import {
  DEFAULT_CHAT_MODEL,
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_VISION_MODEL,
  PLACEHOLDER_DEEPSEEK_KEY,
  RuntimeConfigError,
  type OpenAiClientConfig,
  type RuntimeConfigProvider,
} from "@/lib/runtime-config";
import type {
  AiRuntimeStatus, EnvConnectionTestResponse, EnvConnectionTestTargetResult,
  EnvPlainFieldState, EnvSecretFieldState, EnvSecretKey, EnvSettingsResponse,
  EnvSettingsUpdatePayload, RuntimeStorageSummary,
} from "@/types/domain";
import { BrowserStorageError, browserStorageError } from "./browser-idb";
import { PUBLIC_BROWSER_STATUS } from "./public-social-host";

const CONFIG_KEY = "seecue:public-web:ai-config:v1";
const SECRET_KEYS = ["DEEPSEEK_API_KEY", "VISION_API_KEY"] as const;
type Target = "deepseek" | "vision";
const VALUE_DEFAULTS = {
  DEEPSEEK_BASE_URL: DEFAULT_DEEPSEEK_BASE_URL,
  DEEPSEEK_CHAT_MODEL: DEFAULT_CHAT_MODEL,
  DEEPSEEK_REASONER_MODEL: DEFAULT_CHAT_MODEL,
  DEEPSEEK_VISION_MODEL: DEFAULT_VISION_MODEL,
  VISION_BASE_URL: "",
  VISION_MODEL: "",
};
type ValueKey = keyof typeof VALUE_DEFAULTS;
const VALUE_KEYS = Object.keys(VALUE_DEFAULTS) as ValueKey[];
const CORS_MESSAGE =
  "浏览器无法连接 AI 服务。请确认地址可访问、没有跳转，并允许本站的跨域请求（CORS），包括 Authorization 和 Content-Type 请求头。也可以试用 DeepSeek 官方 API、SeeCue App 或自托管版。";
const MODEL_RE = /^[^\u0000-\u001f\u007f-\u009f]{1,200}$/u;

class BrowserAiNetworkError extends Error {}

function validateEndpoint(raw: string): URL {
  const url = parseExternalHttpUrl(raw);
  const rawLoopback = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]+)?(?:\/|$)/i.test(raw);
  if (!url || /[?#]/.test(raw) ||
      (url.protocol === "http:" && (!rawLoopback || !["localhost", "127.0.0.1"].includes(url.hostname)))) {
    throw new RuntimeConfigError("请输入有效的 HTTPS 服务地址，不含账户、查询或片段。HTTP 仅支持 localhost 和 127.0.0.1。");
  }
  return url;
}

function validateApiKey(key: string): string {
  // The browser Headers API accepts bytes and trims whitespace. Validate the original value first.
  if (!/^[!-~]{1,4096}$/.test(key) || key === PLACEHOLDER_DEEPSEEK_KEY) {
    throw new RuntimeConfigError("请输入真实的 API Key。密钥中不能包含空格、换行或其他特殊空白字符。");
  }
  return key;
}

const SecretUpdate = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("keep") }).strict(),
  z.object({ mode: z.literal("clear") }).strict(),
  z.object({ mode: z.literal("set"), value: z.string() }).strict(),
]);
const ValueUpdate = z.string().max(2048).nullable().optional();
const UpdateSchema = z.object({
  secrets: z.object({
    DEEPSEEK_API_KEY: SecretUpdate.optional(),
    VISION_API_KEY: SecretUpdate.optional(),
  }).strict().optional(),
  values: z.object({
    DEEPSEEK_BASE_URL: ValueUpdate,
    DEEPSEEK_CHAT_MODEL: ValueUpdate,
    DEEPSEEK_REASONER_MODEL: ValueUpdate,
    DEEPSEEK_VISION_MODEL: ValueUpdate,
    VISION_BASE_URL: ValueUpdate,
    VISION_MODEL: ValueUpdate,
  }).strict().optional(),
}).strict();

interface BrowserAiConfig {
  secrets: Partial<Record<EnvSecretKey, string>>;
  values: Partial<Record<ValueKey, string>>;
}

function readConfig(): BrowserAiConfig {
  const result: BrowserAiConfig = { secrets: {}, values: {} };
  let raw: string | null;
  try {
    raw = localStorage.getItem(CONFIG_KEY);
  } catch {
    throw new BrowserStorageError("浏览器无法读取 AI 设置，请允许本站保存本地数据。");
  }
  if (!raw) return result;
  try {
    const parsed = JSON.parse(raw);
    for (const key of VALUE_KEYS) {
      const value = parsed?.values?.[key];
      if (typeof value !== "string" || !value) continue;
      if (key.endsWith("_BASE_URL")) {
        validateEndpoint(value);
      } else if (!MODEL_RE.test(value)) {
        continue;
      }
      result.values[key] = value;
    }
    for (const key of SECRET_KEYS) {
      const value = parsed?.secrets?.[key];
      if (typeof value === "string") result.secrets[key] = validateApiKey(value);
    }
    return result;
  } catch {
    // Invalid values from localStorage never authorize a request.
    return { secrets: {}, values: {} };
  }
}

function getStatus({ values, secrets }: BrowserAiConfig): AiRuntimeStatus {
  const deepseekBaseUrl = values.DEEPSEEK_BASE_URL || DEFAULT_DEEPSEEK_BASE_URL;
  const visionBaseUrl = values.VISION_BASE_URL || deepseekBaseUrl;
  const chatModel = values.DEEPSEEK_CHAT_MODEL || DEFAULT_CHAT_MODEL;
  const sameOrigin = new URL(visionBaseUrl).origin === new URL(deepseekBaseUrl).origin;
  const officialVision = new URL(visionBaseUrl).origin === new URL(DEFAULT_DEEPSEEK_BASE_URL).origin;
  return {
    deepseekBaseUrl,
    chatModel,
    reasonerModel: values.DEEPSEEK_REASONER_MODEL || chatModel,
    deepseekConfigured: Boolean(secrets.DEEPSEEK_API_KEY),
    visionBaseUrl,
    visionModel: values.VISION_MODEL || values.DEEPSEEK_VISION_MODEL || (officialVision ? DEFAULT_VISION_MODEL : chatModel),
    visionConfigured: Boolean(secrets.VISION_API_KEY || (sameOrigin && secrets.DEEPSEEK_API_KEY)),
  };
}

function configFor(target: Target, config: BrowserAiConfig) {
  const status = getStatus(config);
  const vision = target === "vision";
  const base = validateEndpoint(vision ? status.visionBaseUrl : status.deepseekBaseUrl);
  const reuseDeepseek = vision && !config.secrets.VISION_API_KEY &&
    base.origin === validateEndpoint(status.deepseekBaseUrl).origin;
  return {
    baseURL: base.href.replace(/\/+$/, ""),
    model: vision ? status.visionModel : status.chatModel,
    apiKey: config.secrets[vision && !reuseDeepseek ? "VISION_API_KEY" : "DEEPSEEK_API_KEY"],
    reuseDeepseek,
  };
}

export async function clearBrowserAiKeys(): Promise<void> {
  try {
    localStorage.removeItem(CONFIG_KEY);
  } catch {
    throw new BrowserStorageError("无法清除浏览器保存的 AI 设置，请检查站点存储权限。");
  }
}

export async function updateBrowserAiConfig(payload: EnvSettingsUpdatePayload): Promise<EnvSettingsResponse> {
  const update = UpdateSchema.parse(payload);
  const prev = readConfig();
  const next: BrowserAiConfig = { secrets: { ...prev.secrets }, values: { ...prev.values } };
  const updatedKeys: NonNullable<EnvSettingsResponse["updatedKeys"]> = [];
  for (const key of VALUE_KEYS) {
    const value = update.values?.[key];
    if (value === undefined) continue;
    if (value === null || value === "") delete next.values[key];
    else if (key.endsWith("_BASE_URL")) next.values[key] = validateEndpoint(value).href.replace(/\/+$/, "");
    else {
      if (!MODEL_RE.test(value) || !value.trim()) throw new RuntimeConfigError("请输入有效的模型名。");
      next.values[key] = value.trim();
    }
    updatedKeys.push(key);
  }
  const before = getStatus(prev);
  const after = getStatus(next);
  for (const key of SECRET_KEYS) {
    const change = update.secrets?.[key];
    if (change?.mode === "clear") delete next.secrets[key];
    else if (change?.mode === "set") next.secrets[key] = validateApiKey(change.value);
    else if (prev.secrets[key]) {
      const [oldUrl, newUrl] = key === "VISION_API_KEY"
        ? [before.visionBaseUrl, after.visionBaseUrl]
        : [before.deepseekBaseUrl, after.deepseekBaseUrl];
      if (validateEndpoint(oldUrl).origin !== validateEndpoint(newUrl).origin) {
        throw new RuntimeConfigError(
          `服务地址的来源已变更，请重新输入或清除对应的 ${key === "VISION_API_KEY" ? "看图" : "主服务"} API Key。`,
          400,
          "api_key_required_on_base_url_change"
        );
      }
    }
    if (change && change.mode !== "keep") updatedKeys.push(key);
  }
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  } catch (error) {
    const wrapped = browserStorageError(error);
    if (wrapped instanceof BrowserStorageError) throw wrapped;
    throw new BrowserStorageError("无法保存 AI 设置，请允许本站保存本地数据。");
  }
  return { ...await buildPublicWebEnvSettingsResponse(), updatedKeys };
}

function makeFetch(target: Target, baseURL: string, key: string, sdk: boolean): typeof fetch {
  return async (input, init) => {
    const live = configFor(target, readConfig());
    const base = validateEndpoint(baseURL);
    const requestUrl = validateEndpoint(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const apiKey = validateApiKey(key);
    if (requestUrl.origin !== base.origin || validateEndpoint(live.baseURL).origin !== base.origin ||
        live.apiKey !== apiKey) {
      throw new RuntimeConfigError("AI 连接设置已更新，请重新发起请求。", 409);
    }
    const request = new Request(input, init);
    const headers = new Headers({ Authorization: `Bearer ${apiKey}` });
    for (const name of ["Accept", "Content-Type"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    let response: Response;
    try {
      response = await globalThis.fetch(request, {
        headers,
        mode: "cors",
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    } catch (error) {
      if (request.signal.aborted) throw request.signal.reason;
      if (error instanceof TypeError) throw new BrowserAiNetworkError(CORS_MESSAGE);
      throw error;
    }
    if (sdk && response.status >= 400) {
      // Preserve signals used for compatibility retries without relaying arbitrary upstream text.
      const detail = [400, 404, 422, 501].includes(response.status)
        ? await readResponseTextBounded(response, 16 * 1024)
        : "";
      const signals = detail.toLowerCase().match(/response_format|json_object|temperature|tools?|function|unsupported|not support/g);
      if (!detail) void response.body?.cancel().catch(() => {});
      return new Response(JSON.stringify({ error: {
        message: `AI 服务返回 HTTP ${response.status}${signals ? ` (${[...new Set(signals)].join(", ")})` : ""}`,
      } }), { status: response.status, headers: { "Content-Type": "application/json" } });
    }
    return response;
  };
}

async function readResponseTextBounded(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      text += decoder.decode(slice, { stream: true });
      total += slice.byteLength;
      if (value.byteLength > remaining) break;
    }
    text += decoder.decode();
  } catch {
    // Ignore body read failures on error responses
  } finally {
    void reader.cancel().catch(() => {});
  }
  return text;
}

export class BrowserRuntimeConfigProvider implements RuntimeConfigProvider {
  getAiStatus(): AiRuntimeStatus {
    return getStatus(readConfig());
  }

  getOpenAiClientConfig(target: Target): OpenAiClientConfig {
    const { baseURL, model, apiKey } = configFor(target, readConfig());
    if (!apiKey) {
      throw new RuntimeConfigError(target === "vision"
        ? "请在「设置 → AI 连接」填写看图 API Key，也可以改贴文字。"
        : "请在「设置 → AI 连接」填写 API Key 后重试。");
    }
    return {
      apiKey: validateApiKey(apiKey),
      baseURL,
      model,
      dangerouslyAllowBrowser: true,
      fetch: makeFetch(target, baseURL, apiKey, true),
    };
  }
}

export async function getBrowserStorageSummary(): Promise<RuntimeStorageSummary> {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  return { kind: "browser", usageBytes: estimate?.usage, quotaBytes: estimate?.quota, label: "浏览器本地存储" };
}

export async function buildPublicWebEnvSettingsResponse(): Promise<EnvSettingsResponse> {
  const config = readConfig();
  const ai = getStatus(config);
  const effective: Record<ValueKey, string> = {
    DEEPSEEK_BASE_URL: ai.deepseekBaseUrl,
    DEEPSEEK_CHAT_MODEL: ai.chatModel,
    DEEPSEEK_REASONER_MODEL: ai.reasonerModel,
    DEEPSEEK_VISION_MODEL: ai.visionModel,
    VISION_BASE_URL: ai.visionBaseUrl,
    VISION_MODEL: ai.visionModel,
  };
  const secretState = (key: EnvSecretKey): EnvSecretFieldState => ({
    configured: Boolean(config.secrets[key]),
    maskedValue: config.secrets[key] ? "••••••••" : null,
    isPlaceholder: false,
    source: config.secrets[key] ? "browser" : "default",
  });
  const values = Object.fromEntries(VALUE_KEYS.map((key): [ValueKey, EnvPlainFieldState] => [key, {
    value: config.values[key] ?? "",
    effectiveValue: effective[key],
    defaultValue: VALUE_DEFAULTS[key],
    source: config.values[key] ? "browser" : "default",
  }])) as Record<ValueKey, EnvPlainFieldState>;
  const storage = await getBrowserStorageSummary();
  return {
    targetFileExists: false,
    editable: true,
    accessContext: {
      isBrowserLocal: true,
      isLoopbackHost: ["localhost", "127.0.0.1"].includes(location.hostname),
    },
    deploymentMode: "public-web",
    storage,
    runtime: { platform: "web", deploymentMode: "public-web", storage },
    secrets: { DEEPSEEK_API_KEY: secretState("DEEPSEEK_API_KEY"), VISION_API_KEY: secretState("VISION_API_KEY") },
    values,
    aiStatus: ai,
    browserStatus: PUBLIC_BROWSER_STATUS,
    warnings: [],
    requiresRestart: false,
    restartReasons: [],
    requiresBrowserRestart: false,
    browserRestartReasons: [],
  };
}

function httpMessage(status: number): string {
  if (status === 401 || status === 403) return "AI 服务拒绝认证。请核对密钥和模型的访问权限。";
  if (status === 404) return "AI 服务找不到此模型或接口。请核对服务地址和模型名。";
  if (status === 429) return "AI 服务限流，请稍候重试，或检查服务商的额度。";
  return `AI 服务返回 HTTP ${status}，请检查服务设置或稍后重试。`;
}

export function sanitizePublicWebError(error: unknown): string {
  let current = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth += 1, current = current.cause) {
    if (current instanceof BrowserAiNetworkError) return CORS_MESSAGE;
    if (current instanceof BrowserStorageError || current instanceof RuntimeConfigError || current instanceof AiConfigError) {
      return current.message;
    }
    if (current.name === "APIConnectionTimeoutError" || current.name === "TimeoutError") {
      return "连接 AI 服务超时，请稍后重试。";
    }
    if ("status" in current && typeof current.status === "number" && current.status >= 400 && current.status <= 599) {
      return httpMessage(current.status);
    }
  }
  return "浏览器工作区处理请求失败，请重试。";
}

export async function testBrowserAiConnection(target: Target | "all", signal?: AbortSignal): Promise<EnvConnectionTestResponse> {
  const config = readConfig();
  const test = async (service: Target): Promise<EnvConnectionTestTargetResult> => {
    const { baseURL, model, apiKey, reuseDeepseek } = configFor(service, config);
    const base = { configured: Boolean(apiKey), baseUrl: baseURL, model, ...(reuseDeepseek ? { reusedDeepseek: true } : {}) };
    if (!apiKey) return { ...base, ok: false, errorCode: "not_configured", message: "请先填写并保存 API Key。" };
    const timeout = AbortSignal.timeout(8000);
    const probeSignal = signal ? AbortSignal.any([timeout, signal]) : timeout;
    const doFetch = makeFetch(service, baseURL, apiKey, false);
    const startedAt = performance.now();
    let method: "models" | "chat_completion" = "models";
    try {
      let response = await doFetch(`${baseURL}/models`, { signal: probeSignal });
      if ([404, 405, 501].includes(response.status)) {
        void response.body?.cancel().catch(() => {});
        method = "chat_completion";
        response = await doFetch(`${baseURL}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, max_tokens: 4, messages: [{ role: "user", content: "Hi" }] }),
          signal: probeSignal,
        });
      }
      const latencyMs = Math.round(performance.now() - startedAt);
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        return { ...base, ok: false, method, latencyMs,
          errorCode: response.status === 401 || response.status === 403 ? "auth_failed" :
            response.status === 404 ? "model_not_found" : "upstream_error",
          message: httpMessage(response.status),
        };
      }
      let modelFoundInList: boolean | null = null;
      if (method === "models") {
        let body: { data?: Array<{ id?: string }> };
        try {
          body = await response.json();
        } catch {
          probeSignal.throwIfAborted();
          return { ...base, ok: false, method, latencyMs, errorCode: "upstream_error", message: "模型列表格式有误，请核对 OpenAI 兼容接口地址。" };
        }
        if (!Array.isArray(body?.data)) {
          return { ...base, ok: false, method, latencyMs, errorCode: "upstream_error", message: "模型列表格式有误，请核对 OpenAI 兼容接口地址。" };
        }
        modelFoundInList = body.data.some((item) => item?.id === model);
      } else {
        void response.body?.cancel().catch(() => {});
      }
      return { ...base, ok: true, method, latencyMs, modelFoundInList,
        message: modelFoundInList === false ? "连接成功，但模型列表未列出当前模型，请核对模型名。" : "连接成功。",
      };
    } catch (error) {
      signal?.throwIfAborted();
      if (timeout.aborted) return { ...base, ok: false, method, errorCode: "timeout", message: "连接超过 8 秒，请检查地址和网络后重试。" };
      return { ...base, ok: false, method, errorCode: "network_error", message: sanitizePublicWebError(error) };
    }
  };
  if (target === "all") {
    const [deepseek, vision] = await Promise.all([test("deepseek"), test("vision")]);
    return { deepseek, vision };
  }
  return { [target]: await test(target) };
}
