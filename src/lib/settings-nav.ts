export type SettingsSectionId = "ai" | "collector" | "data" | "advanced";

export type LegacySettingsSectionId =
  | "deepseek"
  | "vision"
  | "browser"
  | "social"
  | "storage";

export type AnySettingsSectionId = SettingsSectionId | LegacySettingsSectionId;

export function normalizeSettingsSectionId(
  id?: string | null
): SettingsSectionId {
  switch (id) {
    case "ai":
    case "deepseek":
    case "vision":
      return "ai";
    case "collector":
    case "browser":
    case "social":
      return "collector";
    case "data":
      return "data";
    case "advanced":
    case "storage":
      return "advanced";
    default:
      return "ai";
  }
}

export const OPEN_SETTINGS_EVENT = "newmeet:open-settings";
export const APP_SETTINGS_UPDATED_EVENT = "newmeet:app-settings-updated";
export const OPEN_QUICK_KEY_EVENT = "newmeet:open-quick-key";

export interface OpenSettingsEventDetail {
  section: SettingsSectionId | null;
}

export interface OpenQuickKeyEventDetail {
  reason?: string;
}

export function openSettings(section?: AnySettingsSectionId): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<OpenSettingsEventDetail>(OPEN_SETTINGS_EVENT, {
      detail: { section: section ? normalizeSettingsSectionId(section) : null },
    })
  );
}

export function openQuickKeyModal(options?: OpenQuickKeyEventDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<OpenQuickKeyEventDetail>(OPEN_QUICK_KEY_EVENT, {
      detail: { reason: options?.reason },
    })
  );
}
