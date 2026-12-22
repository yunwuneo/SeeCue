"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_THEME_MODE,
  THEME_CHANGED_EVENT,
  THEME_STORAGE_KEY,
  applyTheme,
  applyThemeDocument,
  readStoredThemeMode,
  resolveTheme,
  type ResolvedTheme,
  type ThemeChangedEventDetail,
  type ThemeMode,
} from "./theme";

const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

export interface UseThemeResult {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  mounted: boolean;
  setTheme: (nextMode: ThemeMode) => void;
}

export function useTheme(): UseThemeResult {
  const [mode, setMode] = useState<ThemeMode>(DEFAULT_THEME_MODE);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>("light");
  const [mounted, setMounted] = useState(false);
  const modeRef = useRef<ThemeMode>(DEFAULT_THEME_MODE);

  useEffect(() => {
    const syncFromStorage = () => {
      const storedMode = readStoredThemeMode();
      const resolved = resolveTheme(storedMode);
      modeRef.current = storedMode;
      applyThemeDocument(storedMode, resolved);
      setMode(storedMode);
      setResolvedTheme(resolved);
    };

    syncFromStorage();
    setMounted(true);

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia(DARK_MEDIA_QUERY)
        : null;

    const handleMediaChange = () => {
      const currentMode = modeRef.current;
      if (currentMode !== "system") return;
      const resolved = resolveTheme(currentMode);
      applyThemeDocument(currentMode, resolved);
      setResolvedTheme(resolved);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
      syncFromStorage();
    };

    const handleThemeChanged = (event: Event) => {
      const customEvent = event as CustomEvent<ThemeChangedEventDetail | undefined>;
      const detail = customEvent.detail;
      if (detail && (detail.mode === "light" || detail.mode === "dark" || detail.mode === "system")) {
        modeRef.current = detail.mode;
        setMode(detail.mode);
        setResolvedTheme(detail.resolved);
        return;
      }
      syncFromStorage();
    };

    if (mediaQuery) {
      mediaQuery.addEventListener("change", handleMediaChange);
    }
    window.addEventListener("storage", handleStorage);
    window.addEventListener(THEME_CHANGED_EVENT, handleThemeChanged);

    return () => {
      if (mediaQuery) {
        mediaQuery.removeEventListener("change", handleMediaChange);
      }
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(THEME_CHANGED_EVENT, handleThemeChanged);
    };
  }, []);

  const setTheme = useCallback((nextMode: ThemeMode) => {
    modeRef.current = nextMode;
    const resolved = applyTheme(nextMode);
    setMode(nextMode);
    setResolvedTheme(resolved);
  }, []);

  return { mode, resolvedTheme, mounted, setTheme };
}
