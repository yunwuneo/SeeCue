/**
 * Native shell chrome bridge for Tauri desktop (macOS 26 NSGlassEffectView)
 * and mobile (iOS 26 UIGlassEffect floating tab bar).
 * Zero `node:*` imports — safe no-op on Web, Windows, Android, and older OS versions.
 */

import { getClientRuntimePlatform, isMobileLocalRuntime } from "@/lib/api-client";
import type { ThemeMode } from "@/lib/theme";

export type NativeShellPlatform = "macos" | "windows" | "ios" | "android" | "web";
export type NativeGlassMode = "macos" | "ios" | "none";
export type NativeNavTab = "agent" | "cue" | "contact" | "self" | "settings";

export interface NativeShellInfo {
  platform: NativeShellPlatform;
  nativeGlass: NativeGlassMode;
  osMajor: number;
}

export interface NativeBottomNavState {
  visible: boolean;
  activeTab: NativeNavTab;
  hasPendingProposals: boolean;
  needsKey: boolean;
}

const VALID_NATIVE_NAV_TABS = new Set<NativeNavTab>([
  "agent",
  "cue",
  "contact",
  "self",
  "settings",
]);

function isNativeGlassMode(value: unknown): value is NativeGlassMode {
  return value === "macos" || value === "ios" || value === "none";
}

function readDatasetGlassFallback(): NativeGlassMode {
  if (typeof document === "undefined") {
    return "none";
  }
  const attr = document.documentElement?.dataset?.nativeGlass;
  return isNativeGlassMode(attr) ? attr : "none";
}

export function getNativeShell(): NativeShellInfo {
  if (typeof window !== "undefined") {
    const injected = window.__NEWMEET_NATIVE_SHELL__;
    if (injected && typeof injected === "object") {
      const nativeGlass = isNativeGlassMode(injected.nativeGlass)
        ? injected.nativeGlass
        : readDatasetGlassFallback();
      const platform: NativeShellPlatform =
        injected.platform === "macos" ||
        injected.platform === "windows" ||
        injected.platform === "ios" ||
        injected.platform === "android" ||
        injected.platform === "web"
          ? injected.platform
          : "web";
      const osMajor =
        typeof injected.osMajor === "number" && Number.isFinite(injected.osMajor)
          ? injected.osMajor
          : 0;
      return { platform, nativeGlass, osMajor };
    }
  }

  const fallbackGlass = readDatasetGlassFallback();
  return {
    platform:
      fallbackGlass === "macos"
        ? "macos"
        : fallbackGlass === "ios"
          ? "ios"
          : "web",
    nativeGlass: fallbackGlass,
    osMajor: 0,
  };
}

export function getNativeGlassMode(): NativeGlassMode {
  return getNativeShell().nativeGlass;
}

export function syncNativeAppearance(mode: ThemeMode): void {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return;
  }

  const isMobile = isMobileLocalRuntime();
  if (!isMobile) {
    void import("@tauri-apps/api/core")
      .then(({ invoke }) => invoke("desktop_set_appearance", { mode }))
      .catch(() => {
        // Ignore when running on platforms/builds without this desktop command
      });
    return;
  }

  if (getClientRuntimePlatform() === "ios") {
    // Matches social-collector Rust command convention: `{ request: ... }`
    void import("@tauri-apps/api/core")
      .then(({ invoke }) =>
        invoke("plugin:social-collector|set_appearance", {
          request: { mode },
        })
      )
      .catch(() => {
        // Ignore when running on plugin builds without this command
      });
  }
}

export function syncNativeBottomNav(state: NativeBottomNavState): void {
  if (
    getNativeGlassMode() !== "ios" ||
    typeof window === "undefined" ||
    !("__TAURI_INTERNALS__" in window)
  ) {
    return;
  }

  // Matches social-collector Rust command convention: `{ request: ... }`
  void import("@tauri-apps/api/core")
    .then(({ invoke }) =>
      invoke("plugin:social-collector|sync_native_chrome", {
        request: state,
      })
    )
    .catch(() => {
      // Ignore when running on plugin builds without this command
    });
}

export function listenNativeNavSelect(
  handler: (tab: NativeNavTab) => void
): () => void {
  if (
    getNativeGlassMode() !== "ios" ||
    typeof window === "undefined" ||
    !("__TAURI_INTERNALS__" in window)
  ) {
    return () => {};
  }

  let disposed = false;
  let unlistenFn: (() => void) | null = null;

  void import("@tauri-apps/api/core")
    .then(({ addPluginListener }) =>
      addPluginListener<{ tab?: unknown } | string>(
        "social-collector",
        "native-nav-select",
        (payload) => {
          if (disposed) return;
          const rawTab =
            typeof payload === "string"
              ? payload
              : payload && typeof payload === "object"
                ? payload.tab
                : null;
          if (
            typeof rawTab === "string" &&
            VALID_NATIVE_NAV_TABS.has(rawTab as NativeNavTab)
          ) {
            handler(rawTab as NativeNavTab);
          }
        }
      )
    )
    .then((listener) => {
      if (disposed) {
        void listener.unregister();
        return;
      }
      unlistenFn = () => {
        void listener.unregister();
      };
    })
    .catch(() => {
      // Ignore if plugin event bridge is unavailable
    });

  return () => {
    disposed = true;
    if (unlistenFn) {
      unlistenFn();
      unlistenFn = null;
    }
  };
}
