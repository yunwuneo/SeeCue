/**
 * Unified frontend API & media asset transport layer.
 * Zero `node:*` imports — routes `/api/*` requests to `window.fetch` on Web/Desktop
 * or to the registered local mobile handler inside Android/iOS WebViews.
 */

import type { RuntimePlatform } from "@/types/domain";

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

export async function apiFetch(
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

export function resolveMediaAssetUrl(assetId: string): string {
  const bridge = globalThis.__newMeetMobileApiBridge;
  if (bridge) {
    return bridge.mediaUrlResolver(assetId);
  }
  return `/api/media-assets/${encodeURIComponent(assetId)}`;
}
