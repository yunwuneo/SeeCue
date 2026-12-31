import { isMobileLocalRuntime } from "@/lib/api-client";
import type { ThemeMode } from "@/lib/theme";

declare const __NEWMEET_RUNTIME__: string | undefined;

export function syncNativeAppearance(mode: ThemeMode): void {
  if (typeof __NEWMEET_RUNTIME__ !== "undefined" && __NEWMEET_RUNTIME__ === "web-public") return;
  if (typeof window === "undefined" || isMobileLocalRuntime()) return;
  const native = window.__TAURI_INTERNALS__ as {
    invoke?: (command: string, args: { mode: ThemeMode }) => Promise<unknown>;
  } | undefined;
  void native?.invoke?.("desktop_set_appearance", { mode }).catch(() => {});
}
