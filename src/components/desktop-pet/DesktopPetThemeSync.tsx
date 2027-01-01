"use client";

import { useEffect } from "react";
import {
  listenPetEvent,
  PET_EVENTS,
  type PetSyncPayload,
} from "@/lib/desktop-pet-bridge";
import {
  applyThemeDocument,
  readStoredThemeMode,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ThemeMode,
} from "@/lib/theme";

const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

function applyPetWindowTheme(mode: ThemeMode): void {
  const resolved = resolveTheme(mode);
  const el = document.documentElement;
  el.classList.toggle("dark", resolved === "dark");
  el.style.colorScheme = resolved;
  el.dataset.themeMode = mode;
  el.dataset.theme = resolved;
}

export function DesktopPetThemeSync({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const syncFromStorage = () => {
      const mode = readStoredThemeMode();
      applyPetWindowTheme(mode);
    };

    syncFromStorage();

    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia(DARK_MEDIA_QUERY)
        : null;

    const handleMedia = () => {
      const current = readStoredThemeMode();
      if (current === "system") {
        applyPetWindowTheme(current);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        syncFromStorage();
      }
    };

    mq?.addEventListener("change", handleMedia);
    window.addEventListener("storage", handleStorage);

    let active = true;
    let unlisten: (() => void) | null = null;
    void listenPetEvent<PetSyncPayload>(PET_EVENTS.sync, (msg) => {
      if (!active || !msg || msg.kind !== "theme_changed") return;
      const rawMode =
        msg.payload && typeof msg.payload === "object"
          ? (msg.payload as { mode?: unknown }).mode
          : msg.payload;
      if (isThemeMode(rawMode)) {
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, rawMode);
        } catch {
          // ignore
        }
        applyThemeDocument(rawMode, resolveTheme(rawMode));
        document.documentElement.dataset.theme = resolveTheme(rawMode);
      } else {
        syncFromStorage();
      }
    }).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      unlisten = fn;
    });

    return () => {
      active = false;
      mq?.removeEventListener("change", handleMedia);
      window.removeEventListener("storage", handleStorage);
      unlisten?.();
    };
  }, []);

  return <>{children}</>;
}
