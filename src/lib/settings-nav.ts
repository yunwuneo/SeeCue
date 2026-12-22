export type SettingsSectionId =
  | "deepseek"
  | "vision"
  | "browser"
  | "social"
  | "storage";

export const OPEN_SETTINGS_EVENT = "newmeet:open-settings";
export const APP_SETTINGS_UPDATED_EVENT = "newmeet:app-settings-updated";

export interface OpenSettingsEventDetail {
  section: SettingsSectionId | null;
}

export function openSettings(section?: SettingsSectionId): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<OpenSettingsEventDetail>(OPEN_SETTINGS_EVENT, {
      detail: { section: section ?? null },
    })
  );
}
