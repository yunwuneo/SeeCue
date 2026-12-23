import type { SettingsSectionId } from "./settings-nav";

export type AppView = "home" | "cue" | "self" | "contact" | "guide" | "about" | "settings";
export type ContactTabKey = "workbench" | "profile" | "memory";
export type RelationDrawerTab = "profile" | "memory" | "history";
export type AboutTabKey = "about" | "privacy";

export interface NavigateDetail {
  view: AppView;
  contactId?: string;
  contactTab?: ContactTabKey;
  openRelationDrawer?: boolean;
  relationTab?: RelationDrawerTab;
  settingsSection?: SettingsSectionId;
  guideSection?: string;
  aboutTab?: AboutTabKey;
}

export const NAVIGATE_EVENT = "newmeet:navigate";
export const START_TOUR_EVENT = "newmeet:start-tour";

export function navigateApp(detail: NavigateDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<NavigateDetail>(NAVIGATE_EVENT, { detail }));
}

export function startOnboardingTour(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(START_TOUR_EVENT));
}
