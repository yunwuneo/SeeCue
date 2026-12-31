import type {
  AgentCoachHandoffDraft,
  AgentInvalidatedScope,
} from "@/lib/agent/types";
import type { SimulationMode } from "@/types/domain";
import type { SettingsSectionId } from "./settings-nav";

export type AppView =
  | "agent"
  | "home"
  | "cue"
  | "self"
  | "contact"
  | "guide"
  | "about"
  | "settings";
export type ContactTabKey = "workbench" | "profile" | "memory";
export type RelationDrawerTab = "profile" | "memory" | "history";
export type AboutTabKey = "about" | "privacy" | "terms";

export interface NavigateDetail {
  view: AppView;
  contactId?: string;
  contactTab?: ContactTabKey;
  openRelationDrawer?: boolean;
  relationTab?: RelationDrawerTab;
  settingsSection?: SettingsSectionId;
  guideSection?: string;
  aboutTab?: AboutTabKey;
  conversationId?: string;
  simulationId?: string;
  openProposals?: boolean;
  cueMode?: SimulationMode;
  openSocialCollector?: boolean;
  agentFocusContactId?: string;
  agentCoachHandoff?: AgentCoachHandoffDraft;
}

export interface AgentDataInvalidatedDetail {
  scopes: AgentInvalidatedScope[];
  affectedContactIds?: string[];
}

export const NAVIGATE_EVENT = "newmeet:navigate";
export const START_TOUR_EVENT = "newmeet:start-tour";
export const AGENT_DATA_INVALIDATED_EVENT = "newmeet:agent-data-invalidated";
export const SELF_PROFILE_UPDATED_EVENT = "newmeet:self-profile-updated";

export function navigateApp(detail: NavigateDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<NavigateDetail>(NAVIGATE_EVENT, { detail }));
}

export function startOnboardingTour(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(START_TOUR_EVENT));
}

export function notifyAgentDataInvalidated(
  detail: AgentDataInvalidatedDetail
): void {
  if (typeof window === "undefined") return;
  if (!detail.scopes || detail.scopes.length === 0) return;
  window.dispatchEvent(
    new CustomEvent<AgentDataInvalidatedDetail>(AGENT_DATA_INVALIDATED_EVENT, {
      detail,
    })
  );
}

export function notifySelfProfileUpdated(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SELF_PROFILE_UPDATED_EVENT));
}
