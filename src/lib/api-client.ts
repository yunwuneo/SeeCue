/**
 * Unified frontend API & media asset transport layer.
 * Public Web and native mobile runtimes dispatch `/api/*` through the local router.
 * Self-hosted Web and desktop runtimes dispatch to their HTTP API.
 */

import {
  requestAiConsentSingleFlight,
  requestPrivacyPolicySingleFlight,
  type AiConsentPromptRequest,
  type PrivacyPolicyPromptRequest,
} from "@/lib/compliance-client";
import type { ComplianceErrorPayload, RuntimeDeploymentMode, RuntimePlatform } from "@/types/domain";

export type MobileApiHandler = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

export const MEDIA_ASSET_URLS_REVOKED_EVENT = "seecue:media-urls-revoked";

export type MediaUrlResolver = (assetId: string) => string;

interface LocalRuntimeBridge {
  handler: MobileApiHandler;
  mediaUrlResolver: MediaUrlResolver;
  platform: RuntimePlatform;
  deploymentMode: RuntimeDeploymentMode;
  mediaBlobLoader?: (assetId: string) => Promise<string | null>;
  revokeCachedMediaUrls?: () => void;
}

declare const __NEWMEET_RUNTIME__: string | undefined;
export const IS_PUBLIC_WEB_BUILD = typeof __NEWMEET_RUNTIME__ !== "undefined" && __NEWMEET_RUNTIME__ === "web-public";
let publicWebRuntimeMarked = false;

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
  var __newMeetMobileApiBridge: LocalRuntimeBridge | undefined;
}

export function isMobilePlatform(platform?: RuntimePlatform | null): boolean {
  return platform === "android" || platform === "ios";
}

export function registerMobileApiHandler(
  handler: MobileApiHandler,
  mediaUrlResolver: MediaUrlResolver,
  platform: "android" | "ios"
): void {
  registerLocalApiHandler({ handler, mediaUrlResolver, platform, deploymentMode: "mobile" });
}

export function registerLocalApiHandler(options: LocalRuntimeBridge): void {
  globalThis.__newMeetMobileApiBridge = options;
}

export function markPublicWebRuntime(): void {
  publicWebRuntimeMarked = true;
}

export function isPublicWebRuntime(): boolean {
  return publicWebRuntimeMarked ||
    IS_PUBLIC_WEB_BUILD ||
    globalThis.__newMeetMobileApiBridge?.deploymentMode === "public-web";
}

export function isMobileLocalRuntime(): boolean {
  const bridge = globalThis.__newMeetMobileApiBridge;
  return !isPublicWebRuntime() && bridge?.deploymentMode === "mobile" &&
    isMobilePlatform(bridge.platform);
}

export function getRuntimeDeploymentMode(): RuntimeDeploymentMode {
  if (isPublicWebRuntime()) return "public-web";
  return globalThis.__newMeetMobileApiBridge?.deploymentMode ??
    (getClientRuntimePlatform() === "desktop" ? "desktop" : "self-hosted");
}

export function getClientRuntimePlatform(): RuntimePlatform {
  if (IS_PUBLIC_WEB_BUILD || isPublicWebRuntime()) return "web";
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
  if (input.startsWith("/api/")) {
    if (isPublicWebRuntime()) {
      if (bridge?.deploymentMode === "public-web") return bridge.handler(input, init);
      return new Response(JSON.stringify({ error: "浏览器工作区正在启动，请稍后重试。" }), {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    if (bridge) return bridge.handler(input, init);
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

export async function loadMediaAssetUrl(assetId: string): Promise<string | null> {
  if (isPublicWebRuntime()) {
    return (await globalThis.__newMeetMobileApiBridge?.mediaBlobLoader?.(assetId)) ?? null;
  }
  return resolveMediaAssetUrl(assetId);
}

export function revokeCachedMediaUrls(): void {
  globalThis.__newMeetMobileApiBridge?.revokeCachedMediaUrls?.();
}
