import { invoke } from "@tauri-apps/api/core";
import {
  RuntimeConfigError,
  type OpenAiClientConfig,
  type RuntimeConfigProvider,
} from "@/lib/runtime-config";
import type {
  AiRuntimeStatus,
  EnvConnectionTestResponse,
  EnvSettingsUpdatePayload,
} from "@/types/domain";

const RUST_INJECTED_KEY_PLACEHOLDER = "__RUST_INJECTED__";

export interface RustPublicConfigResponse {
  secrets: {
    DEEPSEEK_API_KEY: {
      configured: boolean;
      maskedValue: string | null;
      isPlaceholder: boolean;
    };
    VISION_API_KEY: {
      configured: boolean;
      maskedValue: string | null;
      isPlaceholder: boolean;
    };
  };
  values: {
    DEEPSEEK_BASE_URL: string;
    DEEPSEEK_CHAT_MODEL: string;
    DEEPSEEK_REASONER_MODEL: string;
    DEEPSEEK_VISION_MODEL: string;
    VISION_BASE_URL: string;
    VISION_MODEL: string;
  };
  aiStatus: AiRuntimeStatus;
  configFileExists: boolean;
}

interface RustAiProxyResponse {
  status: number;
  contentType: string;
  body: string;
}

const DEFAULT_STATUS: AiRuntimeStatus = {
  deepseekConfigured: false,
  deepseekBaseUrl: "https://api.deepseek.com",
  chatModel: "deepseek-chat",
  reasonerModel: "deepseek-chat",
  visionConfigured: false,
  visionBaseUrl: "https://api.deepseek.com",
  visionModel: "deepseek-flash",
};

let cachedAiStatus: AiRuntimeStatus = { ...DEFAULT_STATUS };

export async function refreshMobileAiStatus(): Promise<AiRuntimeStatus> {
  const status = await invoke<AiRuntimeStatus>("mobile_config_get_ai_status");
  cachedAiStatus = status;
  return status;
}

export function getCachedMobileAiStatus(): AiRuntimeStatus {
  return cachedAiStatus;
}

export async function getMobilePublicConfig(): Promise<RustPublicConfigResponse> {
  const res = await invoke<RustPublicConfigResponse>("mobile_config_get_public");
  cachedAiStatus = res.aiStatus;
  return res;
}

export async function updateMobileConfig(
  payload: EnvSettingsUpdatePayload
): Promise<RustPublicConfigResponse> {
  const res = await invoke<RustPublicConfigResponse>("mobile_config_update", {
    payload: {
      secrets: payload.secrets
        ? {
            ...(payload.secrets.DEEPSEEK_API_KEY
              ? { DEEPSEEK_API_KEY: payload.secrets.DEEPSEEK_API_KEY }
              : {}),
            ...(payload.secrets.VISION_API_KEY
              ? { VISION_API_KEY: payload.secrets.VISION_API_KEY }
              : {}),
          }
        : undefined,
      values: payload.values
        ? {
            ...(payload.values.DEEPSEEK_BASE_URL !== undefined
              ? { DEEPSEEK_BASE_URL: payload.values.DEEPSEEK_BASE_URL }
              : {}),
            ...(payload.values.DEEPSEEK_CHAT_MODEL !== undefined
              ? { DEEPSEEK_CHAT_MODEL: payload.values.DEEPSEEK_CHAT_MODEL }
              : {}),
            ...(payload.values.DEEPSEEK_REASONER_MODEL !== undefined
              ? { DEEPSEEK_REASONER_MODEL: payload.values.DEEPSEEK_REASONER_MODEL }
              : {}),
            ...(payload.values.DEEPSEEK_VISION_MODEL !== undefined
              ? { DEEPSEEK_VISION_MODEL: payload.values.DEEPSEEK_VISION_MODEL }
              : {}),
            ...(payload.values.VISION_BASE_URL !== undefined
              ? { VISION_BASE_URL: payload.values.VISION_BASE_URL }
              : {}),
            ...(payload.values.VISION_MODEL !== undefined
              ? { VISION_MODEL: payload.values.VISION_MODEL }
              : {}),
          }
        : undefined,
    },
  });
  cachedAiStatus = res.aiStatus;
  return res;
}

export interface MobileAiTestTargetOverride {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface MobileAiTestOptions {
  verifyQuota?: boolean;
  overrides?: {
    deepseek?: MobileAiTestTargetOverride;
    vision?: MobileAiTestTargetOverride;
  };
}

export async function testMobileAiConnection(
  target: "deepseek" | "vision" | "all",
  options?: MobileAiTestOptions
): Promise<EnvConnectionTestResponse> {
  return invoke<EnvConnectionTestResponse>("mobile_ai_test_connection", {
    request: {
      target,
      ...(options?.verifyQuota !== undefined
        ? { verifyQuota: options.verifyQuota }
        : {}),
      ...(options?.overrides ? { overrides: options.overrides } : {}),
    },
  });
}

export async function resetMobileConfig(): Promise<RustPublicConfigResponse> {
  const res = await invoke<RustPublicConfigResponse>("mobile_config_reset");
  cachedAiStatus = res.aiStatus;
  return res;
}

function createProxyFetch(
  target: "deepseek" | "vision",
  configuredBaseUrl: string
): typeof globalThis.fetch {
  const normalizedBase = configuredBaseUrl.trim().replace(/\/+$/, "");

  return async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const method = (
      init?.method ??
      (input instanceof Request ? input.method : "POST")
    ).toUpperCase();

    let path = "/chat/completions";
    if (rawUrl.startsWith(normalizedBase)) {
      path = rawUrl.slice(normalizedBase.length) || "/";
    } else {
      try {
        const parsed = new URL(rawUrl);
        path = `${parsed.pathname}${parsed.search}`;
      } catch {
        path = rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`;
      }
    }
    if (!path.startsWith("/")) {
      path = `/${path}`;
    }

    let bodyStr: string | null = null;
    if (init?.body !== undefined && init.body !== null) {
      if (typeof init.body === "string") {
        bodyStr = init.body;
      } else {
        bodyStr = await new Response(init.body).text();
      }
    } else if (input instanceof Request && method !== "GET" && method !== "HEAD") {
      const clonedText = await input.clone().text();
      if (clonedText) bodyStr = clonedText;
    }

    const signal =
      init?.signal ?? (input instanceof Request ? input.signal : undefined);

    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const requestId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const proxyRes = await new Promise<RustAiProxyResponse>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        if (signal && onAbort) {
          signal.removeEventListener("abort", onAbort);
        }
      };
      const onAbort = signal
        ? () => {
            if (settled) return;
            settled = true;
            cleanup();
            void invoke("mobile_ai_proxy_cancel", { requestId }).catch(() => {});
            reject(new DOMException("Aborted", "AbortError"));
          }
        : null;

      if (signal && onAbort) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }

      invoke<RustAiProxyResponse>("mobile_ai_proxy_request", {
        request: {
          target,
          path,
          method,
          body: bodyStr,
          requestId,
        },
      }).then(
        (res) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(res);
        },
        (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          const msg =
            typeof err === "string"
              ? err
              : err instanceof Error
                ? err.message
                : String(err);
          if (msg.startsWith("ABORTED:")) {
            reject(new DOMException("Aborted", "AbortError"));
          } else {
            reject(err);
          }
        }
      );
    });

    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    return new Response(proxyRes.body, {
      status: proxyRes.status,
      headers: {
        "Content-Type": proxyRes.contentType || "application/json",
      },
    });
  };
}

export function createMobileRuntimeConfigProvider(): RuntimeConfigProvider {
  return {
    getAiStatus(): AiRuntimeStatus {
      return cachedAiStatus;
    },

    getOpenAiClientConfig(target: "deepseek" | "vision"): OpenAiClientConfig {
      const status = cachedAiStatus;
      if (target === "deepseek") {
        if (!status.deepseekConfigured) {
          throw new RuntimeConfigError(
            "还没填写 AI 钥匙，填好后即可继续使用。",
            400
          );
        }
        return {
          apiKey: RUST_INJECTED_KEY_PLACEHOLDER,
          baseURL: status.deepseekBaseUrl,
          model: status.chatModel,
          fetch: createProxyFetch("deepseek", status.deepseekBaseUrl),
          dangerouslyAllowBrowser: true,
        };
      }

      if (!status.visionConfigured) {
        throw new RuntimeConfigError(
          "还没填写看图服务所需的 AI 钥匙，填好后即可识别截图。",
          400
        );
      }

      return {
        apiKey: RUST_INJECTED_KEY_PLACEHOLDER,
        baseURL: status.visionBaseUrl,
        model: status.visionModel,
        fetch: createProxyFetch("vision", status.visionBaseUrl),
        dangerouslyAllowBrowser: true,
      };
    },
  };
}
