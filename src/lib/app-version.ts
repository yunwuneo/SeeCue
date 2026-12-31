/**
 * Shared application version metadata & formatting helpers.
 * Zero `node:*` imports — safe for Next.js Client/Server and Android Vite WebView.
 */

import versionMeta from "../../version.json";

declare const __SEECUE_APP_VERSION__: string | undefined;
declare const __SEECUE_APP_BUILD__: string | undefined;
declare const __NEWMEET_RUNTIME__: string | undefined;

function cleanString(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value).trim();
  }
  if (typeof value === "string") {
    return value.trim();
  }
  return "";
}

function resolveInjectedVersion(): string {
  if (typeof __SEECUE_APP_VERSION__ !== "undefined") {
    const viteVersion = cleanString(__SEECUE_APP_VERSION__);
    if (viteVersion) return viteVersion;
  }
  if (typeof process !== "undefined" && process.env) {
    const nextVersion = cleanString(process.env.NEXT_PUBLIC_APP_VERSION);
    if (nextVersion) return nextVersion;
  }
  return cleanString(versionMeta.version);
}

function resolveInjectedBuild(): string {
  if (typeof __SEECUE_APP_BUILD__ !== "undefined") {
    const viteBuild = cleanString(__SEECUE_APP_BUILD__);
    if (viteBuild) return viteBuild;
  }
  if (typeof process !== "undefined" && process.env) {
    const nextBuild = cleanString(process.env.NEXT_PUBLIC_APP_BUILD);
    if (nextBuild) return nextBuild;
  }
  return cleanString(versionMeta.build);
}

export const APP_VERSION: string = resolveInjectedVersion();
export const APP_BUILD: string = resolveInjectedBuild();

function inferPlatformLabel(): string {
  if (typeof __NEWMEET_RUNTIME__ !== "undefined" && __NEWMEET_RUNTIME__ === "web-public") return "Web";
  const g = globalThis as {
    __newMeetMobileApiBridge?: { platform?: string };
  };
  if (g.__newMeetMobileApiBridge?.platform === "android") {
    return "Android";
  }
  if (g.__newMeetMobileApiBridge?.platform === "ios") {
    return "iOS";
  }
  if (typeof __NEWMEET_RUNTIME__ !== "undefined" && __NEWMEET_RUNTIME__ === "mobile") {
    return "Android";
  }
  if (typeof window !== "undefined") {
    const win = window as Window & {
      __NEWMEET_DESKTOP__?: boolean;
      __NEWMEET_MOBILE_OS__?: "android" | "ios";
      __NEWMEET_NATIVE_SHELL__?: { platform?: string };
      __TAURI_INTERNALS__?: unknown;
    };
    if (win.__NEWMEET_MOBILE_OS__ === "android") return "Android";
    if (win.__NEWMEET_MOBILE_OS__ === "ios") return "iOS";
    const shellPlatform = win.__NEWMEET_NATIVE_SHELL__?.platform;
    if (shellPlatform === "android") return "Android";
    if (shellPlatform === "ios") return "iOS";
    if (shellPlatform === "macos") return "macOS";
    if (shellPlatform === "windows") return "Windows";
    if (win.__NEWMEET_DESKTOP__ || "__TAURI_INTERNALS__" in win) {
      return "Windows";
    }
  }
  return "Web";
}

export function formatVersionCompact(
  version: string = APP_VERSION,
  build: string | null = APP_BUILD
): string {
  const v = cleanString(version).replace(/^v/i, "") || APP_VERSION;
  const b = cleanString(build);
  return b ? `v${v} (${b})` : `v${v}`;
}

export function formatVersionFull(
  version: string = APP_VERSION,
  build: string | null = APP_BUILD,
  withBrand = false
): string {
  const v = cleanString(version).replace(/^v/i, "") || APP_VERSION;
  const b = cleanString(build);
  const core = b ? `v${v} · Build ${b}` : `v${v}`;
  return withBrand ? `SeeCue ${core}` : core;
}

export function formatVersionClipboard(platformLabel?: string): string {
  const label = cleanString(platformLabel) || inferPlatformLabel();
  const base = APP_BUILD
    ? `SeeCue v${APP_VERSION} (Build ${APP_BUILD})`
    : `SeeCue v${APP_VERSION}`;
  return label ? `${base} · ${label}` : base;
}

export const APP_VERSION_COMPACT = formatVersionCompact(APP_VERSION, APP_BUILD);
export const APP_VERSION_FULL = formatVersionFull(APP_VERSION, APP_BUILD, false);
export const APP_VERSION_BRAND_FULL = formatVersionFull(APP_VERSION, APP_BUILD, true);
