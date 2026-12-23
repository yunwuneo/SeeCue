/**
 * Runtime configuration provider abstraction with zero `node:*` imports.
 * Allows Node.js to read `process.env` while future Tauri / Mobile builds can
 * inject Rust-backed credential storage and custom fetch transport.
 */

import type { AiRuntimeStatus } from "@/types/domain";

export const PLACEHOLDER_DEEPSEEK_KEY = "sk-your-deepseek-api-key";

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

function tryGetUrlOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isSameOriginUrl(urlA: string, urlB: string): boolean {
  const originA = tryGetUrlOrigin(urlA);
  const originB = tryGetUrlOrigin(urlB);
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
      readEnv("DEEPSEEK_BASE_URL") || "https://api.deepseek.com";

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
    const visionModel =
      readEnv("VISION_MODEL") ||
      readEnv("DEEPSEEK_VISION_MODEL") ||
      "deepseek-flash";

    return {
      deepseekConfigured: hasDsKey,
      deepseekBaseUrl,
      chatModel: readEnv("DEEPSEEK_CHAT_MODEL") || "deepseek-chat",
      reasonerModel: readEnv("DEEPSEEK_REASONER_MODEL") || "deepseek-chat",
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
            "还没连上 AI，请先前往「设置 → AI 连接」填入你的 AI 钥匙，保存后即可使用。",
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
            "看图服务和主 AI 服务地址不一致，为保护你的钥匙安全，请先前往「设置 → AI 连接」单独填写看图服务的钥匙，或改贴文字。",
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
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "RuntimeConfigError";
    this.statusCode = statusCode;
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

export function getRuntimeConfigProvider(): RuntimeConfigProvider {
  if (!globalThis.__newMeetRuntimeConfigProvider) {
    globalThis.__newMeetRuntimeConfigProvider = createNodeEnvConfigProvider();
  }
  return globalThis.__newMeetRuntimeConfigProvider;
}
