/**
 * Unified frontend API & media asset transport layer.
 * Zero `node:*` imports — routes `/api/*` requests to `window.fetch` on Web/Desktop
 * or to the registered local mobile handler inside Android/iOS WebViews.
 */

import {
  requestAiConsentSingleFlight,
  requestPrivacyPolicySingleFlight,
  type AiConsentPromptRequest,
  type PrivacyPolicyPromptRequest,
} from "@/lib/compliance-client";
import type { ComplianceErrorPayload, RuntimePlatform } from "@/types/domain";

export type MobileApiHandler = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

export type MediaUrlResolver = (assetId: string) => string;

interface MobileRuntimeBridge {
  handler: MobileApiHandler;
  mediaUrlResolver: MediaUrlResolver;
  platform: "android" | "ios";
}

declare global {
  interface Window {
    __NEWMEET_DESKTOP__?: boolean;
    __NEWMEET_MOBILE_OS__?: "android" | "ios";
    __NEWMEET_NATIVE_SHELL__?: {
      platform: "macos" | "windows" | "ios" | "android" | "web";
      nativeGlass: "macos" | "ios" | "none";
      osMajor: number;
    };
    __TAURI_INTERNALS__?: unknown;
  }
  var __newMeetMobileApiBridge: MobileRuntimeBridge | undefined;
}

export function isMobilePlatform(platform?: RuntimePlatform | null): boolean {
  return platform === "android" || platform === "ios";
}

export function registerMobileApiHandler(
  handler: MobileApiHandler,
  mediaUrlResolver: MediaUrlResolver,
  platform: "android" | "ios"
): void {
  globalThis.__newMeetMobileApiBridge = {
    handler,
    mediaUrlResolver,
    platform,
  };
}

export function isMobileLocalRuntime(): boolean {
  return Boolean(globalThis.__newMeetMobileApiBridge);
}

export function getClientRuntimePlatform(): RuntimePlatform {
  const bridge = globalThis.__newMeetMobileApiBridge;
  if (bridge) {
    return bridge.platform;
  }
  if (typeof window !== "undefined") {
    if (window.__NEWMEET_DESKTOP__ || "__TAURI_INTERNALS__" in window) {
      return "desktop";
    }
  }
  return "web";
}

export async function rawApiFetch(
  input: string,
  init?: RequestInit
): Promise<Response> {
  const bridge = globalThis.__newMeetMobileApiBridge;
  if (bridge && input.startsWith("/api/")) {
    return bridge.handler(input, init);
  }
  if (typeof window !== "undefined" && typeof window.fetch === "function") {
    return window.fetch(input, init);
  }
  return globalThis.fetch(input, init);
}

function isReadableStreamBody(body: BodyInit | null | undefined): boolean {
  if (!body || typeof ReadableStream === "undefined") return false;
  return body instanceof ReadableStream;
}

export async function apiFetch(
  input: string,
  init?: RequestInit
): Promise<Response> {
  let privacyRetried = false;
  let aiConsentRetried = false;

  while (true) {
    const response = await rawApiFetch(input, init);

    const canIntercept =
      response.status === 428 &&
      input.startsWith("/api/") &&
      !input.startsWith("/api/settings/compliance") &&
      !isReadableStreamBody(init?.body) &&
      !init?.signal?.aborted;

    if (!canIntercept) {
      return response;
    }

    let payload: Partial<ComplianceErrorPayload> | null = null;
    try {
      payload = (await response.clone().json()) as Partial<ComplianceErrorPayload>;
    } catch {
      return response;
    }

    if (!payload || typeof payload !== "object") {
      return response;
    }

    let approved = false;
    if (payload.code === "privacy_policy_required") {
      if (privacyRetried) {
        return response;
      }
      privacyRetried = true;
      const req: PrivacyPolicyPromptRequest = {
        code: "privacy_policy_required",
        error:
          typeof payload.error === "string"
            ? payload.error
            : "请先阅读并同意隐私政策后再继续。",
        requiredVersion:
          typeof payload.requiredVersion === "number" ? payload.requiredVersion : 1,
      };
      approved = await requestPrivacyPolicySingleFlight(req, init?.signal);
    } else if (payload.code === "ai_consent_required") {
      if (aiConsentRetried) {
        return response;
      }
      aiConsentRetried = true;
      const req: AiConsentPromptRequest = {
        code: "ai_consent_required",
        error:
          typeof payload.error === "string"
            ? payload.error
            : "请先确认允许将相关内容发送至已配置的 AI 服务处理。",
        reason: payload.reason,
        requiredVersion:
          typeof payload.requiredVersion === "number" ? payload.requiredVersion : 1,
        missingOrigins: Array.isArray(payload.missingOrigins)
          ? payload.missingOrigins.filter((v): v is string => typeof v === "string")
          : [],
        endpoints: Array.isArray(payload.endpoints) ? payload.endpoints : [],
      };
      approved = await requestAiConsentSingleFlight(req, init?.signal);
    } else {
      return response;
    }

    if (!approved || init?.signal?.aborted) {
      return response;
    }
  }
}

export function resolveMediaAssetUrl(assetId: string): string {
  const bridge = globalThis.__newMeetMobileApiBridge;
  if (bridge) {
    return bridge.mediaUrlResolver(assetId);
  }
  return `/api/media-assets/${encodeURIComponent(assetId)}`;
}
