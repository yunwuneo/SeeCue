/**
 * Windows Tauri v2 desktop pet IPC bridge & event subscriptions.
 * Zero `node:*` imports — safe to import from Web, Android, and Public Web bundles.
 * All calls degrade gracefully outside the Windows Tauri desktop shell.
 */

import type { QuickCueResultData, SimulationMode } from "@/types/domain";

export type PetOrbMood = "idle" | "observing" | "thinking" | "alert";

export type PetCaptureSource = "screen" | "clipboard";

export interface PetStateSnapshot {
  visible: boolean;
  hotkeyRegistered: boolean;
  hotkeyLabel: string;
  panelOpen: boolean;
  hasCapture: boolean;
  captureId: string | null;
  captureSource: PetCaptureSource | null;
  frontmostApp: string | null;
  mood: PetOrbMood;
  analyzingInBackground: boolean;
  privacyLocked: boolean;
}

export interface PetCapturePayload {
  captureId: string;
  source: PetCaptureSource;
  frontmostApp: string | null;
  width: number;
  height: number;
  capturedAt: number;
}

export interface PetOrbMoodPayload {
  mood: PetOrbMood;
  analyzingInBackground: boolean;
}

export interface ConsentContextPayload {
  readOnly: boolean;
  pendingSummon: boolean;
  reason: string;
}

export interface PetSyncPayload {
  kind: string;
  payload?: unknown;
}

export interface PetPanelHiddenPayload {
  clearedCapture?: boolean;
}

export interface PetConsentRevokedPayload {
  reason?: string;
}

export interface PetCaptureErrorPayload {
  message?: string;
}

export type DesktopPetMainHandoff =
  | { type: "open_settings_privacy" }
  | { type: "open_settings_ai" }
  | {
      type: "open_quick_cue_result";
      result: QuickCueResultData;
    }
  | {
      type: "open_contact_simulation";
      contactId: string;
      simulationId: string;
      mode: SimulationMode;
    };

export const PET_EVENTS = {
  stateChanged: "seecue://pet-state-changed",
  captured: "seecue://pet-captured",
  orbMood: "seecue://pet-orb-mood",
  consentRevoked: "seecue://pet-consent-revoked",
  consentContext: "seecue://pet-consent-context",
  mainHandoff: "seecue://pet-main-handoff",
  sync: "seecue://pet-sync",
  panelHidden: "seecue://pet-panel-hidden",
  outsideClick: "seecue://pet-outside-click",
  captureError: "seecue://pet-capture-error",
} as const;

export const DEFAULT_PET_STATE: PetStateSnapshot = {
  visible: false,
  hotkeyRegistered: false,
  hotkeyLabel: "Alt+Shift+C",
  panelOpen: false,
  hasCapture: false,
  captureId: null,
  captureSource: null,
  frontmostApp: null,
  mood: "idle",
  analyzingInBackground: false,
  privacyLocked: false,
};

export function isWindowsDesktopShell(): boolean {
  if (typeof window === "undefined") return false;
  const hasTauri = "__TAURI_INTERNALS__" in window;
  if (!hasTauri) return false;
  const nativeShell = window.__NEWMEET_NATIVE_SHELL__;
  if (nativeShell) {
    return nativeShell.platform === "windows";
  }
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  return /Windows/i.test(ua);
}

async function safeInvoke<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T | null> {
  if (!isWindowsDesktopShell()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

export async function listenPetEvent<T>(
  eventName: string,
  handler: (payload: T) => void
): Promise<() => void> {
  if (!isWindowsDesktopShell()) {
    return () => {};
  }
  const { listen } = await import("@tauri-apps/api/event");
  const unlisten = await listen<T>(eventName, (event) => {
    handler(event.payload);
  });
  return unlisten;
}

export async function petGetState(): Promise<PetStateSnapshot | null> {
  try {
    return await safeInvoke<PetStateSnapshot>("pet_get_state");
  } catch {
    return null;
  }
}

export async function petSetVisible(
  visible: boolean
): Promise<PetStateSnapshot | null> {
  return safeInvoke<PetStateSnapshot>("pet_set_visible", { visible });
}

export async function petToggleSummon(): Promise<PetCapturePayload | null> {
  return safeInvoke<PetCapturePayload | null>("pet_toggle_summon");
}

export async function petSummonCapture(): Promise<PetCapturePayload | null> {
  return safeInvoke<PetCapturePayload | null>("pet_summon_capture");
}

export async function petReadClipboardImage(): Promise<PetCapturePayload | null> {
  return safeInvoke<PetCapturePayload>("pet_read_clipboard_image");
}

export async function petTakeCapturedImageDataUrl(
  captureId: string
): Promise<string | null> {
  return safeInvoke<string>("pet_take_captured_image_data_url", { captureId });
}

export async function petClearCapture(): Promise<void> {
  try {
    await safeInvoke<void>("pet_clear_capture");
  } catch {
    // ignore outside desktop shell
  }
}

export async function petHidePanel(): Promise<void> {
  try {
    await safeInvoke<void>("pet_hide_panel");
  } catch {
    // ignore outside desktop shell
  }
}

export async function petResizePanel(contentHeight: number): Promise<void> {
  const clamped = Math.max(120, Math.min(760, Math.round(contentHeight)));
  try {
    await safeInvoke<void>("pet_resize_panel", { contentHeight: clamped });
  } catch {
    // ignore outside desktop shell
  }
}

export async function petSetPanelFocusable(focusable: boolean): Promise<void> {
  try {
    await safeInvoke<void>("pet_set_panel_focusable", { focusable });
  } catch {
    // ignore outside desktop shell
  }
}

export async function petSetOrbMood(
  mood: PetOrbMood,
  analyzingInBackground = false
): Promise<void> {
  try {
    await safeInvoke<void>("pet_set_orb_mood", { mood, analyzingInBackground });
  } catch {
    // ignore outside desktop shell
  }
}

export async function petBeginOrbDrag(): Promise<void> {
  try {
    await safeInvoke<void>("pet_begin_orb_drag");
  } catch {
    // ignore
  }
}

export async function petMoveOrbDrag(): Promise<void> {
  try {
    await safeInvoke<void>("pet_move_orb_drag", {});
  } catch {
    // ignore
  }
}

export async function petEndOrbDrag(): Promise<void> {
  try {
    await safeInvoke<void>("pet_end_orb_drag");
  } catch {
    // ignore
  }
}

export async function petOpenConsentWindow(
  readOnly: boolean,
  pendingSummon: boolean
): Promise<void> {
  await safeInvoke<void>("pet_open_consent_window", {
    readOnly,
    pendingSummon,
  });
}

export async function petGetConsentContext(): Promise<ConsentContextPayload | null> {
  try {
    return await safeInvoke<ConsentContextPayload>("pet_get_consent_context");
  } catch {
    return null;
  }
}

export async function petFinishConsent(accepted: boolean): Promise<void> {
  try {
    await safeInvoke<void>("pet_finish_consent", { accepted });
  } catch {
    // ignore
  }
}

export async function petRevokeDesktopCapture(
  clearAll = false,
  reason?: string
): Promise<void> {
  try {
    await safeInvoke<void>("pet_revoke_desktop_capture", {
      clearAll,
      reason: reason ?? null,
    });
  } catch {
    // ignore
  }
}

export async function petOpenMainWindow(
  handoff?: DesktopPetMainHandoff
): Promise<void> {
  try {
    await safeInvoke<void>("pet_open_main_window", {
      handoff: handoff ?? null,
    });
  } catch {
    // ignore
  }
}

export async function petConsumeMainHandoff(): Promise<DesktopPetMainHandoff | null> {
  try {
    return await safeInvoke<DesktopPetMainHandoff | null>(
      "pet_consume_main_handoff"
    );
  } catch {
    return null;
  }
}

export async function petBroadcastSync(
  kind: string,
  payload?: unknown
): Promise<void> {
  try {
    await safeInvoke<void>("pet_broadcast_sync", {
      kind,
      payload: payload ?? null,
    });
  } catch {
    // ignore
  }
}

export async function petShowOrbContextMenu(): Promise<void> {
  try {
    await safeInvoke<void>("pet_show_orb_context_menu");
  } catch {
    // ignore
  }
}

export async function petSetPrivacyLocked(locked: boolean): Promise<void> {
  try {
    await safeInvoke<void>("pet_set_privacy_locked", { locked });
  } catch {
    // ignore
  }
}

export async function petSetOutsideDismiss(enabled: boolean): Promise<void> {
  try {
    await safeInvoke<void>("pet_set_outside_dismiss", { enabled });
  } catch {
    // ignore
  }
}
