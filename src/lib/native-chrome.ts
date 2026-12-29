/**
 * Native shell appearance bridge for Tauri desktop (Windows).
 * Zero `node:*` imports — safe no-op on Web and Android.
 */

import { isMobileLocalRuntime } from "@/lib/api-client";
import type { ThemeMode } from "@/lib/theme";

export function syncNativeAppearance(mode: ThemeMode): void {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return;
  }

  if (isMobileLocalRuntime()) {
    return;
  }

  void import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke("desktop_set_appearance", { mode }))
    .catch(() => {
      // Ignore when running on platforms/builds without this desktop command
    });
}
