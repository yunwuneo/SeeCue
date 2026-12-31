/**
 * Runtime configuration provider abstraction with zero `node:*` imports.
 * Allows Node.js to read `process.env` while future Tauri / Mobile builds can
 * inject Rust-backed credential storage and custom fetch transport.
 */

import type { AiRuntimeStatus } from "@/types/domain";

export const PLACEHOLDER_DEEPSEEK_KEY = "sk-your-deepseek-api-key";
export const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
export const DEFAULT_CHAT_MODEL = "deepseek-flash";
export const DEFAULT_REASONER_MODEL = "deepseek-flash";
export const DEFAULT_VISION_MODEL = "deepseek-flash";

export interface OpenAiClientConfig {
  apiKey: string;
  baseURL: string;
  model: string;
  fetch?: typeof globalThis.fetch;
  dangerouslyAllowBrowser?: boolean;
}

export interface RuntimeConfigProvider {
  getAiStatus(): AiRuntimeStatus;
  getOpenAiClientConfig(target: "deepseek" | "vision"): OpenAiClientConfig;
  getFetch?(): typeof globalThis.fetch | undefined;
}

export function normalizeAiOrigin(rawUrl: string): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== "http:" && protocol !== "https:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    let hostname = parsed.hostname.toLowerCase();
    if (!hostname) return null;
    if (hostname.includes(":") && !hostname.startsWith("[")) {
      hostname = `[${hostname}]`;
    }
    const rawPort = parsed.port;
    const isDefaultPort =
      !rawPort ||
      (protocol === "https:" && rawPort === "443") ||
      (protocol === "http:" && rawPort === "80");
    return isDefaultPort
      ? `${protocol}//${hostname}`
      : `${protocol}//${hostname}:${rawPort}`;
  } catch {
    return null;
  }
}

export function isSameOriginUrl(urlA: string, urlB: string): boolean {
  const originA = normalizeAiOrigin(urlA);
  const originB = normalizeAiOrigin(urlB);
  if (!originA || !originB) return false;
  return originA === originB;
}

export function createNodeEnvConfigProvider(): RuntimeConfigProvider {
  const readEnv = (key: string): string => {
    if (typeof process === "undefined" || !process.env) return "";
    return process.env[key]?.trim() || "";
  };

  const computeStatus = (): AiRuntimeStatus => {
    const dsKey = readEnv("DEEPSEEK_API_KEY");
    const hasDsKey = Boolean(dsKey && dsKey !== PLACEHOLDER_DEEPSEEK_KEY);
    const deepseekBaseUrl =
      readEnv("DEEPSEEK_BASE_URL") || DEFAULT_DEEPSEEK_BASE_URL;

    const rawVisionKey = readEnv("VISION_API_KEY");
    const customVisionKey =
      rawVisionKey && rawVisionKey !== PLACEHOLDER_DEEPSEEK_KEY
        ? rawVisionKey
        : "";
    const visionBaseUrl = readEnv("VISION_BASE_URL") || deepseekBaseUrl;
    const visionSameOrigin = isSameOriginUrl(visionBaseUrl, deepseekBaseUrl);
    const visionConfigured = Boolean(
      customVisionKey || (visionSameOrigin && hasDsKey)
    );
    const chatModel = readEnv("DEEPSEEK_CHAT_MODEL") || DEFAULT_CHAT_MODEL;
    const isOfficialDeepSeekVision = isSameOriginUrl(
      visionBaseUrl,
      DEFAULT_DEEPSEEK_BASE_URL
    );
    const visionModel =
      readEnv("VISION_MODEL") ||
      readEnv("DEEPSEEK_VISION_MODEL") ||
      (isOfficialDeepSeekVision ? DEFAULT_VISION_MODEL : chatModel);

    return {
      deepseekConfigured: hasDsKey,
      deepseekBaseUrl,
      chatModel,
      reasonerModel: chatModel,
      visionConfigured,
      visionBaseUrl,
      visionModel,
    };
  };

  return {
    getAiStatus: computeStatus,
    getOpenAiClientConfig(target: "deepseek" | "vision"): OpenAiClientConfig {
      const status = computeStatus();
      const dsKey = readEnv("DEEPSEEK_API_KEY");

      if (target === "deepseek") {
        if (!status.deepseekConfigured) {
          throw new RuntimeConfigError(
            "还没连上 AI，请先前往「设置 → AI 连接」填写 API Key，保存后即可使用。",
            400
          );
        }
        return {
          apiKey: dsKey,
          baseURL: status.deepseekBaseUrl,
          model: status.chatModel,
        };
      }

      const rawVisionKey = readEnv("VISION_API_KEY");
      const customVisionKey =
        rawVisionKey && rawVisionKey !== PLACEHOLDER_DEEPSEEK_KEY
          ? rawVisionKey
          : "";
      const visionSameOrigin = isSameOriginUrl(
        status.visionBaseUrl,
        status.deepseekBaseUrl
      );

      let apiKey = customVisionKey;
      if (!apiKey) {
        if (!visionSameOrigin) {
          throw new RuntimeConfigError(
            "看图服务和主服务地址不一致，请先前往「设置 → AI 连接」单独填写看图 API Key，或改贴文字。",
            400
          );
        }
        apiKey = status.deepseekConfigured ? dsKey : "";
      }

      if (!apiKey) {
        throw new RuntimeConfigError(
          "还不能直接读截图，请先前往「设置 → AI 连接」开启看图服务，或改贴文字。",
          400
        );
      }

      return {
        apiKey,
        baseURL: status.visionBaseUrl,
        model: status.visionModel,
      };
    },
  };
}

export class RuntimeConfigError extends Error {
  statusCode: number;
  code?: string;
  constructor(message: string, statusCode = 400, code?: string) {
    super(message);
    this.name = "RuntimeConfigError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

declare global {
  var __newMeetRuntimeConfigProvider: RuntimeConfigProvider | undefined;
}

export function setRuntimeConfigProvider(
  provider: RuntimeConfigProvider
): void {
  globalThis.__newMeetRuntimeConfigProvider = provider;
}

declare const __NEWMEET_RUNTIME__: string | undefined;

export function getRuntimeConfigProvider(): RuntimeConfigProvider {
  if (!globalThis.__newMeetRuntimeConfigProvider) {
    if (typeof __NEWMEET_RUNTIME__ !== "undefined" && __NEWMEET_RUNTIME__ === "web-public") {
      throw new RuntimeConfigError("浏览器工作区正在启动，请稍后重试。", 503);
    }
    globalThis.__newMeetRuntimeConfigProvider = createNodeEnvConfigProvider();
  }
  return globalThis.__newMeetRuntimeConfigProvider;
}

export function getRuntimeAiConfig(): AiRuntimeStatus {
  return getRuntimeConfigProvider().getAiStatus();
}
