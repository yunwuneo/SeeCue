import { syncNativeAppearance } from "./native-chrome";

export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "newmeet:theme";
export const DEFAULT_THEME_MODE: ThemeMode = "system";
export const THEME_CHANGED_EVENT = "newmeet:theme-changed";

export interface ThemeChangedEventDetail {
  mode: ThemeMode;
  resolved: ResolvedTheme;
}

const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

/**
 * Inline script executed synchronously in <head> to prevent FOUC on first paint.
 * Keep this module free of "use client" so Server Components (layout.tsx) can import it.
 */
export const THEME_INIT_SCRIPT = `(function(){var m="${DEFAULT_THEME_MODE}";try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");if(s==="light"||s==="dark"||s==="system")m=s;}catch(e){}try{var d=m==="dark"||(m==="system"&&window.matchMedia&&window.matchMedia("${DARK_MEDIA_QUERY}").matches);var r=d?"dark":"light";var el=document.documentElement;el.classList.toggle("dark",d);el.style.colorScheme=r;el.dataset.themeMode=m;}catch(e){}try{var ti=window.__TAURI_INTERNALS__;if(ti&&typeof ti.invoke==="function"){var ns=window.__NEWMEET_NATIVE_SHELL__;var ua=(navigator&&navigator.userAgent)||"";var isIos=window.__NEWMEET_MOBILE_OS__==="ios"||(ns&&ns.platform==="ios")||/iPhone|iPad|iPod/i.test(ua);var isAndroid=window.__NEWMEET_MOBILE_OS__==="android"||(ns&&ns.platform==="android")||/Android/i.test(ua);var p=isIos&&!window.__NEWMEET_DESKTOP__?ti.invoke("plugin:social-collector|set_appearance",{request:{mode:m}}):(!isAndroid?ti.invoke("desktop_set_appearance",{mode:m}):null);if(p&&typeof p.catch==="function")p.catch(function(){});}}catch(e){}})();`;

function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

export function readStoredThemeMode(): ThemeMode {
  if (typeof window === "undefined") {
    return DEFAULT_THEME_MODE;
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeMode(raw) ? raw : DEFAULT_THEME_MODE;
  } catch {
    return DEFAULT_THEME_MODE;
  }
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === "light" || mode === "dark") {
    return mode;
  }
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? "dark" : "light";
}

export function applyThemeDocument(mode: ThemeMode, resolved: ResolvedTheme): void {
  if (typeof document === "undefined") {
    return;
  }
  const el = document.documentElement;
  el.classList.toggle("dark", resolved === "dark");
  el.style.colorScheme = resolved;
  el.dataset.themeMode = mode;
  syncNativeAppearance(mode);
}

export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Ignore storage access errors (e.g., restricted/private mode)
    }
    applyThemeDocument(mode, resolved);
    window.dispatchEvent(
      new CustomEvent<ThemeChangedEventDetail>(THEME_CHANGED_EVENT, {
        detail: { mode, resolved },
      })
    );
  }
  return resolved;
}
