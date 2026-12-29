"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Monitor,
  Moon,
  Plus,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import { apiFetch, getClientRuntimePlatform } from "@/lib/api-client";
import {
  type AppSettingsSnapshot,
  type ContactBundle,
  type ContactRecord,
  type RelationshipStage,
  type RuntimePlatform,
  type SaveQuickCueResponse,
  type SimulationRecord,
  type SocialMediaAnalysisSettings,
} from "@/types/domain";
import {
  AGENT_DATA_INVALIDATED_EVENT,
  NAVIGATE_EVENT,
  notifySelfProfileUpdated,
  START_TOUR_EVENT,
  type AboutTabKey,
  type AgentDataInvalidatedDetail,
  type AppView,
  type NavigateDetail,
  type RelationDrawerTab,
} from "@/lib/app-nav";
import type { SimulationMode } from "@/types/domain";
import {
  APP_SETTINGS_UPDATED_EVENT,
  normalizeSettingsSectionId,
  OPEN_QUICK_KEY_EVENT,
  OPEN_SETTINGS_EVENT,
  type OpenSettingsEventDetail,
  type SettingsSectionId,
} from "@/lib/settings-nav";
import { cn } from "@/lib/cn";
import {
  getNativeGlassMode,
  listenNativeNavSelect,
  syncNativeBottomNav,
  type NativeGlassMode,
  type NativeNavTab,
} from "@/lib/native-chrome";
import { shouldAutoStartOnboarding } from "@/lib/onboarding";
import { type ThemeMode } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";
import type { GuideActionLink } from "@/content/user-guide";
import { Button, ConfirmModal } from "./ui";
import {
  getOverlayStackSize,
  hasOpenOverlay,
  subscribeOverlayStack,
} from "./ui/overlay-stack";
import { NewContactModal } from "./NewContactModal";
import { SelfProfileView } from "./SelfProfileView";
import { EnvSettingsView } from "./settings/EnvSettingsView";
import { QuickKeyModal } from "./settings/QuickKeyModal";
import { GuideView } from "./guide/GuideView";
import { AboutView } from "./about/AboutView";
import { OnboardingTour } from "./onboarding/OnboardingTour";
import { CueStage } from "./cue/CueStage";
import { AgentStage } from "./agent/AgentStage";
import { RelationDrawer } from "./relation/RelationDrawer";
import { DesktopSidebar } from "./shell/DesktopSidebar";
import { MobileBottomNav } from "./shell/MobileBottomNav";
import { MobileContactsList } from "./shell/MobileContactsList";

declare global {
  interface Window {
    __newMeetHandleBack?: () => boolean;
  }
}

interface HealthInfo {
  ok: boolean;
  runtime?: {
    platform: RuntimePlatform;
  };
  ai: {
    deepseekConfigured: boolean;
    chatModel: string;
    reasonerModel: string;
    visionConfigured: boolean;
    visionModel: string;
  };
}

const NEXT_THEME_MODE: Record<ThemeMode, ThemeMode> = {
  system: "light",
  light: "dark",
  dark: "system",
};

const THEME_LABEL_MAP: Record<ThemeMode, string> = {
  system: "主题：跟随系统（点击切浅色）",
  light: "主题：浅色（点击切深色）",
  dark: "主题：深色（点击跟随系统）",
};

const THEME_ICON_MAP: Record<ThemeMode, LucideIcon> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

function normalizeView(view: AppView | string): AppView {
  if (view === "home" || view === "ask") return "agent";
  return view as AppView;
}

const VIEW_HISTORY_LIMIT = 20;

export function AppShell() {
  const { mode: themeMode, mounted: themeMounted, setTheme } = useTheme();
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [healthLoaded, setHealthLoaded] = useState(false);
  const [deepDivePolicy, setDeepDivePolicy] =
    useState<SocialMediaAnalysisSettings | null>(null);
  const [debugMode, setDebugMode] = useState(false);
  const [lastBackupExportAt, setLastBackupExportAt] = useState<string | null>(null);
  const [runtimePlatform, setRuntimePlatform] = useState<RuntimePlatform>(() =>
    getClientRuntimePlatform()
  );

  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [activeView, setActiveView] = useState<AppView>("agent");
  const viewHistoryRef = useRef<AppView[]>([]);
  const [settingsFocus, setSettingsFocus] = useState<SettingsSectionId | null>(null);
  const [settingsMobileInDetail, setSettingsMobileInDetail] = useState(false);
  const [settingsMobilePopSignal, setSettingsMobilePopSignal] = useState(0);
  const settingsDirtyRef = useRef(false);
  const activeViewRef = useRef<AppView>(activeView);
  activeViewRef.current = activeView;
  const settingsMobileInDetailRef = useRef(settingsMobileInDetail);
  settingsMobileInDetailRef.current = settingsMobileInDetail;

  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const selectedContactIdRef = useRef<string | null>(selectedContactId);
  selectedContactIdRef.current = selectedContactId;
  const [mobileContactsListOpen, setMobileContactsListOpen] = useState(true);
  const mobileContactsListOpenRef = useRef(mobileContactsListOpen);
  mobileContactsListOpenRef.current = mobileContactsListOpen;

  // Relation drawer state
  const [relationDrawerOpen, setRelationDrawerOpen] = useState(false);
  const relationDrawerOpenRef = useRef(relationDrawerOpen);
  relationDrawerOpenRef.current = relationDrawerOpen;
  const [relationDrawerTab, setRelationDrawerTab] = useState<RelationDrawerTab>("profile");
  const [drawerActiveSimId, setDrawerActiveSimId] = useState<string | null>(null);
  const [drawerSelectedSimId, setDrawerSelectedSimId] = useState<string | null>(null);
  const [drawerSelectedSimSignal, setDrawerSelectedSimSignal] = useState(0);
  const [pendingSavedSim, setPendingSavedSim] = useState<SimulationRecord | null>(null);

  const [bundle, setBundle] = useState<ContactBundle | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(false);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const bundleReqSeqRef = useRef(0);
  const bundleCompletedSeqRef = useRef(0);
  const loadingBundleRef = useRef(false);
  const [openProposalsSignal, setOpenProposalsSignal] = useState(0);
  const pendingOpenProposalsRef = useRef<string | null>(null);
  const pendingSelectSimRef = useRef<{
    contactId: string;
    simId: string;
    seqAtSet: number;
    refreshTriggered?: boolean;
  } | null>(null);
  const pendingCueModeRef = useRef<{ contactId: string; mode: SimulationMode } | null>(
    null
  );
  const pendingOpenSocialCollectorRef = useRef<string | null>(null);
  const [deepLinkNonce, setDeepLinkNonce] = useState(0);
  const [backupGeneration, setBackupGeneration] = useState(0);
  const [openSocialCollectorSignal, setOpenSocialCollectorSignal] = useState(0);
  const [quickCueRequestedMode, setQuickCueRequestedMode] =
    useState<SimulationMode | null>(null);
  const [quickCueRequestedModeSignal, setQuickCueRequestedModeSignal] =
    useState(0);
  const [contactRequestedMode, setContactRequestedMode] =
    useState<SimulationMode | null>(null);
  const [contactRequestedModeSignal, setContactRequestedModeSignal] =
    useState(0);
  const [agentRequestedConversationId, setAgentRequestedConversationId] =
    useState<string | null>(null);
  const [agentRequestedConversationSignal, setAgentRequestedConversationSignal] =
    useState(0);

  // Guide, About & Tour states
  const [guideSectionId, setGuideSectionId] = useState<string | null>(null);
  const [aboutTab, setAboutTab] = useState<AboutTabKey>("about");
  const [tourOpen, setTourOpen] = useState(false);
  const autoTourCheckedRef = useRef(false);

  // QuickKeyModal & global toast
  const [quickKeyOpen, setQuickKeyOpen] = useState(false);
  const [globalToast, setGlobalToast] = useState<string | null>(null);
  const globalToastTimerRef = useRef<number | null>(null);

  // Soft keyboard detection for mobile bottom nav hiding
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  // Native OS 26 Liquid Glass shell coordination
  const [nativeGlass, setNativeGlass] = useState<NativeGlassMode>("none");
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);

  // Guard against re-entering our own NAVIGATE_EVENT listener
  const dispatchingNavEventRef = useRef(false);

  // Modals
  const [newContactOpen, setNewContactOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ContactRecord | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const pendingLeaveActionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (globalToastTimerRef.current) {
        window.clearTimeout(globalToastTimerRef.current);
      }
    };
  }, []);

  const showGlobalToast = useCallback((message: string) => {
    setGlobalToast(message);
    if (globalToastTimerRef.current) {
      window.clearTimeout(globalToastTimerRef.current);
    }
    globalToastTimerRef.current = window.setTimeout(() => {
      setGlobalToast(null);
      globalToastTimerRef.current = null;
    }, 2800);
  }, []);

  // Detect soft keyboard via visualViewport shrink > 25%
  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    let baselineHeight = Math.max(window.innerHeight, vv.height);
    let lastWidth = window.innerWidth;

    const handleResize = () => {
      if (Math.abs(window.innerWidth - lastWidth) > 50) {
        lastWidth = window.innerWidth;
        baselineHeight = Math.max(window.innerHeight, vv.height);
      } else if (window.innerHeight > baselineHeight) {
        baselineHeight = window.innerHeight;
      }
      const shrinkRatio =
        baselineHeight > 0 ? (baselineHeight - vv.height) / baselineHeight : 0;
      setKeyboardOpen(shrinkRatio > 0.25);
    };

    vv.addEventListener("resize", handleResize);
    window.addEventListener("resize", handleResize);
    return () => {
      vv.removeEventListener("resize", handleResize);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  // Sync soft keyboard state onto documentElement for iOS safe-area CSS inset handling
  useEffect(() => {
    const rootEl = document.documentElement;
    rootEl.dataset.keyboard = keyboardOpen ? "open" : "closed";
    return () => {
      delete rootEl.dataset.keyboard;
    };
  }, [keyboardOpen]);

  // Detect native glass shell & track overlay/composer/viewport state for iOS 26 floating tab bar
  useEffect(() => {
    const syncGlassMode = () => {
      setNativeGlass(getNativeGlassMode());
    };
    syncGlassMode();
    setOverlayOpen(hasOpenOverlay());
    const unsubOverlay = subscribeOverlayStack(() => {
      setOverlayOpen(hasOpenOverlay());
    });
    const handleComposerFocus = (event: Event) => {
      const custom = event as CustomEvent<{
        focused?: boolean;
        source?: "agent" | "cue";
      }>;
      const source = custom.detail?.source;
      const view = activeViewRef.current;
      if (source === "agent" && view !== "agent" && view !== "home") return;
      if (source === "cue" && view !== "cue") return;
      setComposerFocused(Boolean(custom.detail?.focused));
    };
    const mql = window.matchMedia("(max-width: 767px)");
    const syncViewport = () => {
      setIsMobileViewport(mql.matches);
    };
    syncViewport();
    mql.addEventListener("change", syncViewport);
    window.addEventListener("seecue:native-shell-ready", syncGlassMode);
    window.addEventListener("seecue:composer-focus", handleComposerFocus);
    return () => {
      unsubOverlay();
      mql.removeEventListener("change", syncViewport);
      window.removeEventListener("seecue:native-shell-ready", syncGlassMode);
      window.removeEventListener("seecue:composer-focus", handleComposerFocus);
    };
  }, []);

  const fetchContacts = useCallback(async (): Promise<ContactRecord[]> => {
    const res = await apiFetch("/api/contacts");
    const data = await res.json();
    const list: ContactRecord[] = data.contacts || [];
    setContacts(list);
    setSelectedContactId((prev) => {
      if (prev && list.some((c) => c.id === prev)) return prev;
      return list[0]?.id || null;
    });
    return list;
  }, []);

  const fetchBundle = useCallback(async (contactId: string) => {
    const seq = ++bundleReqSeqRef.current;
    loadingBundleRef.current = true;
    setLoadingBundle(true);
    setBundleError(null);
    try {
      const res = await apiFetch(`/api/contacts/${contactId}`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "联系人数据加载失败");
      }
      const data: ContactBundle = await res.json();
      if (
        bundleReqSeqRef.current !== seq ||
        selectedContactIdRef.current !== contactId
      ) {
        return;
      }
      setBundle(data);
      setBundleError(null);
    } catch (err) {
      if (
        bundleReqSeqRef.current !== seq ||
        selectedContactIdRef.current !== contactId
      ) {
        return;
      }
      setPendingSavedSim((prev) =>
        prev && prev.contactId === contactId ? null : prev
      );
      setBundleError(
        err instanceof Error && err.message ? err.message : "联系人数据加载失败"
      );
    } finally {
      if (bundleReqSeqRef.current === seq) {
        bundleCompletedSeqRef.current = seq;
        loadingBundleRef.current = false;
        setLoadingBundle(false);
      }
    }
  }, []);

  const applyAppSettingsSnapshot = useCallback((appData: AppSettingsSnapshot) => {
    setDeepDivePolicy(appData.socialMediaAnalysis);
    setDebugMode(Boolean(appData.debugMode));
    setLastBackupExportAt(appData.lastBackupExportAt ?? null);
    if (appData.runtime?.platform) {
      setRuntimePlatform(appData.runtime.platform);
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const [healthRes, appRes] = await Promise.all([
        apiFetch("/api/health", { cache: "no-store" }),
        apiFetch("/api/settings/app", { cache: "no-store" }),
      ]);
      if (healthRes.ok) {
        const data = (await healthRes.json()) as HealthInfo;
        setHealth(data);
        if (data.runtime?.platform) {
          setRuntimePlatform(data.runtime.platform);
        }
      }
      if (appRes.ok) {
        const appData = (await appRes.json()) as AppSettingsSnapshot;
        applyAppSettingsSnapshot(appData);
      }
    } catch {
      // ignore transient health poll errors
    } finally {
      setHealthLoaded(true);
    }
  }, [applyAppSettingsSnapshot]);

  const refreshAppSettings = useCallback(async () => {
    try {
      const res = await apiFetch("/api/settings/app", { cache: "no-store" });
      if (!res.ok) return;
      const appData = (await res.json()) as AppSettingsSnapshot;
      applyAppSettingsSnapshot(appData);
    } catch {
      // ignore transient poll errors
    }
  }, [applyAppSettingsSnapshot]);

  const emitNavigateEvent = useCallback((detail: NavigateDetail) => {
    if (typeof window === "undefined") return;
    dispatchingNavEventRef.current = true;
    try {
      window.dispatchEvent(new CustomEvent<NavigateDetail>(NAVIGATE_EVENT, { detail }));
    } finally {
      dispatchingNavEventRef.current = false;
    }
  }, []);

  const runWithSettingsGuard = useCallback((action: () => void) => {
    if (activeViewRef.current === "settings" && settingsDirtyRef.current) {
      pendingLeaveActionRef.current = action;
      setLeaveConfirmOpen(true);
      return;
    }
    action();
  }, []);

  const pushViewHistory = useCallback((view: AppView) => {
    const normalized = normalizeView(view);
    const stack = viewHistoryRef.current;
    if (stack[stack.length - 1] === normalized) return;
    stack.push(normalized);
    if (stack.length > VIEW_HISTORY_LIMIT) {
      stack.splice(0, stack.length - VIEW_HISTORY_LIMIT);
    }
  }, []);

  const popViewHistory = useCallback((): AppView => {
    const current = normalizeView(activeViewRef.current);
    const stack = viewHistoryRef.current;
    while (stack.length > 0 && stack[stack.length - 1] === current) {
      stack.pop();
    }
    return stack.pop() ?? "agent";
  }, []);

  const openSettingsView = useCallback(
    (section?: SettingsSectionId, isBack = false) => {
      if (!isBack && activeViewRef.current !== "settings") {
        pushViewHistory(activeViewRef.current);
      }
      setRelationDrawerOpen(false);
      pendingOpenProposalsRef.current = null;
      pendingSelectSimRef.current = null;
      pendingCueModeRef.current = null;
      pendingOpenSocialCollectorRef.current = null;
      if (section) {
        setSettingsFocus(normalizeSettingsSectionId(section));
        setSettingsMobileInDetail(true);
      } else {
        setSettingsFocus(null);
        setSettingsMobileInDetail(false);
      }
      setActiveView("settings");
    },
    [pushViewHistory]
  );

  const navigateTo = useCallback(
    (rawDetail: NavigateDetail, options?: { fromEvent?: boolean; isBack?: boolean }) => {
      const normalizedView = normalizeView(rawDetail.view);
      const detail: NavigateDetail = { ...rawDetail, view: normalizedView };

      if (detail.view === "settings") {
        openSettingsView(detail.settingsSection, options?.isBack);
        return;
      }

      runWithSettingsGuard(() => {
        const prevView = normalizeView(activeViewRef.current);
        const prevContactId = selectedContactIdRef.current;

        if (!options?.isBack && prevView !== detail.view) {
          pushViewHistory(prevView);
        }

        if (detail.view === "agent") {
          setRelationDrawerOpen(false);
          pendingOpenProposalsRef.current = null;
          pendingSelectSimRef.current = null;
          pendingCueModeRef.current = null;
          pendingOpenSocialCollectorRef.current = null;
          if (detail.conversationId) {
            setAgentRequestedConversationId(detail.conversationId);
            setAgentRequestedConversationSignal((n) => n + 1);
          }
          setActiveView("agent");
        } else if (detail.view === "cue") {
          setRelationDrawerOpen(false);
          pendingOpenProposalsRef.current = null;
          pendingSelectSimRef.current = null;
          pendingCueModeRef.current = null;
          pendingOpenSocialCollectorRef.current = null;
          if (detail.cueMode) {
            setQuickCueRequestedMode(detail.cueMode);
            setQuickCueRequestedModeSignal((n) => n + 1);
          }
          setActiveView("cue");
        } else if (detail.view === "self") {
          setRelationDrawerOpen(false);
          pendingOpenProposalsRef.current = null;
          pendingSelectSimRef.current = null;
          pendingCueModeRef.current = null;
          pendingOpenSocialCollectorRef.current = null;
          setActiveView("self");
        } else if (detail.view === "guide") {
          setRelationDrawerOpen(false);
          pendingOpenProposalsRef.current = null;
          pendingSelectSimRef.current = null;
          pendingCueModeRef.current = null;
          pendingOpenSocialCollectorRef.current = null;
          setGuideSectionId(detail.guideSection ?? null);
          setActiveView("guide");
        } else if (detail.view === "about") {
          setRelationDrawerOpen(false);
          pendingOpenProposalsRef.current = null;
          pendingSelectSimRef.current = null;
          pendingCueModeRef.current = null;
          pendingOpenSocialCollectorRef.current = null;
          setAboutTab(detail.aboutTab ?? "about");
          setActiveView("about");
        } else if (detail.view === "contact") {
          if (detail.contactId) {
            if (
              pendingOpenProposalsRef.current &&
              pendingOpenProposalsRef.current !== detail.contactId
            ) {
              pendingOpenProposalsRef.current = null;
            }
            if (
              pendingSelectSimRef.current &&
              pendingSelectSimRef.current.contactId !== detail.contactId
            ) {
              pendingSelectSimRef.current = null;
            }
            if (
              pendingCueModeRef.current &&
              pendingCueModeRef.current.contactId !== detail.contactId
            ) {
              pendingCueModeRef.current = null;
            }
            if (
              pendingOpenSocialCollectorRef.current &&
              pendingOpenSocialCollectorRef.current !== detail.contactId
            ) {
              pendingOpenSocialCollectorRef.current = null;
            }
            if (detail.contactId !== prevContactId) {
              setRelationDrawerOpen(false);
            }
            setSelectedContactId(detail.contactId);
            setMobileContactsListOpen(false);

            let hasDeferredDeepLink = false;
            if (detail.openProposals) {
              pendingOpenProposalsRef.current = detail.contactId;
              hasDeferredDeepLink = true;
            }
            if (detail.simulationId) {
              pendingSelectSimRef.current = {
                contactId: detail.contactId,
                simId: detail.simulationId,
                seqAtSet: bundleReqSeqRef.current,
              };
              hasDeferredDeepLink = true;
            }
            if (detail.cueMode) {
              pendingCueModeRef.current = {
                contactId: detail.contactId,
                mode: detail.cueMode,
              };
              hasDeferredDeepLink = true;
            }
            if (detail.openSocialCollector) {
              pendingOpenSocialCollectorRef.current = detail.contactId;
              hasDeferredDeepLink = true;
            }
            if (hasDeferredDeepLink) {
              setDeepLinkNonce((n) => n + 1);
            }
          } else {
            setRelationDrawerOpen(false);
            setMobileContactsListOpen(true);
            pendingOpenProposalsRef.current = null;
            pendingSelectSimRef.current = null;
            pendingCueModeRef.current = null;
            pendingOpenSocialCollectorRef.current = null;
          }

          if (detail.openSocialCollector || detail.openProposals) {
            setRelationDrawerTab("profile");
            setRelationDrawerOpen(true);
          } else if (detail.openRelationDrawer) {
            setRelationDrawerTab(detail.relationTab ?? "profile");
            setRelationDrawerOpen(true);
          } else if (detail.contactTab === "profile") {
            setRelationDrawerTab("profile");
            setRelationDrawerOpen(true);
          } else if (detail.contactTab === "memory") {
            setRelationDrawerTab("memory");
            setRelationDrawerOpen(true);
          } else if (detail.relationTab) {
            setRelationDrawerTab(detail.relationTab);
            setRelationDrawerOpen(true);
          }

          setActiveView("contact");
        }

        const isCrossView =
          prevView !== detail.view ||
          (detail.view === "contact" &&
            Boolean(detail.contactId) &&
            detail.contactId !== prevContactId);
        if (!options?.fromEvent && isCrossView) {
          emitNavigateEvent(detail);
        }
      });
    },
    [openSettingsView, runWithSettingsGuard, emitNavigateEvent, pushViewHistory]
  );

  const handleBackFromHistory = useCallback(() => {
    runWithSettingsGuard(() => {
      const target = popViewHistory();
      navigateTo({ view: target }, { isBack: true });
    });
  }, [runWithSettingsGuard, popViewHistory, navigateTo]);

  const handleReplayTour = useCallback(() => {
    runWithSettingsGuard(() => {
      autoTourCheckedRef.current = true;
      setRelationDrawerOpen(false);
      pendingOpenProposalsRef.current = null;
      pendingSelectSimRef.current = null;
      pendingCueModeRef.current = null;
      pendingOpenSocialCollectorRef.current = null;
      if (activeViewRef.current !== "agent") {
        setActiveView("agent");
        emitNavigateEvent({ view: "agent" });
      }
      setTourOpen(true);
    });
  }, [runWithSettingsGuard, emitNavigateEvent]);

  const handleSettingsFocusHandled = useCallback(() => {
    setSettingsFocus(null);
  }, []);

  const handleSettingsDirtyChange = useCallback((dirty: boolean) => {
    settingsDirtyRef.current = dirty;
  }, []);

  const handleCycleTheme = useCallback(() => {
    setTheme(NEXT_THEME_MODE[themeMode]);
  }, [setTheme, themeMode]);

  const handleBackupChanged = useCallback(
    async (kind: "export" | "import" = "import") => {
      if (kind === "export") {
        await refreshHealth();
        return;
      }
      await refreshHealth();
      await fetchContacts();
      notifySelfProfileUpdated();
      setBackupGeneration((n) => n + 1);
      if (selectedContactIdRef.current) {
        await fetchBundle(selectedContactIdRef.current);
      }
    },
    [refreshHealth, fetchContacts, fetchBundle]
  );

  useEffect(() => {
    void refreshHealth();
    void fetchContacts();
  }, [refreshHealth, fetchContacts]);

  useEffect(() => {
    if (activeView === "contact" && selectedContactId) {
      void fetchBundle(selectedContactId);
    } else if (!selectedContactId) {
      bundleReqSeqRef.current += 1;
      bundleCompletedSeqRef.current = bundleReqSeqRef.current;
      loadingBundleRef.current = false;
      setLoadingBundle(false);
      setBundle(null);
      setBundleError(null);
    }
  }, [activeView, selectedContactId, fetchBundle]);

  // Clear pendingSavedSim when switching to another contact
  useEffect(() => {
    setPendingSavedSim((prev) =>
      prev && prev.contactId !== selectedContactId ? null : prev
    );
  }, [selectedContactId]);

  // Clear pendingSavedSim once refreshed bundle contains it
  useEffect(() => {
    if (
      pendingSavedSim &&
      bundle &&
      bundle.contact.id === pendingSavedSim.contactId &&
      bundle.simulations.some((s) => s.id === pendingSavedSim.id)
    ) {
      setPendingSavedSim(null);
    }
  }, [pendingSavedSim, bundle]);

  // Global keyboard shortcut: Ctrl/Cmd + ] toggles RelationDrawer in contact mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "]") {
        if (activeViewRef.current !== "contact" || !selectedContactIdRef.current) {
          return;
        }
        if (
          hasOpenOverlay() &&
          (!relationDrawerOpenRef.current || getOverlayStackSize() > 1)
        ) {
          return;
        }
        e.preventDefault();
        setRelationDrawerOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Global navigation, settings & quick-key event listeners
  useEffect(() => {
    const handleOpenSettings = (event: Event) => {
      const custom = event as CustomEvent<OpenSettingsEventDetail>;
      const section = custom.detail?.section ?? undefined;
      openSettingsView(section);
    };
    const handleOpenQuickKey = () => {
      setQuickKeyOpen(true);
    };
    const handleAppSettings = () => {
      void refreshAppSettings();
    };
    const handleNavigate = (event: Event) => {
      if (dispatchingNavEventRef.current) return;
      const custom = event as CustomEvent<NavigateDetail>;
      if (!custom.detail?.view) return;
      navigateTo(custom.detail, { fromEvent: true });
    };
    const handleStartTour = () => {
      handleReplayTour();
    };
    const handleAgentDataInvalidated = (event: Event) => {
      const custom = event as CustomEvent<AgentDataInvalidatedDetail>;
      const scopes = custom.detail?.scopes;
      if (!Array.isArray(scopes) || scopes.length === 0) return;
      const affectedIds = custom.detail?.affectedContactIds;

      if (scopes.includes("contacts")) {
        void fetchContacts().then((list) => {
          const currId = selectedContactIdRef.current;
          if (currId && !list.some((c) => c.id === currId)) {
            setRelationDrawerOpen(false);
            setBundle(null);
            setBundleError(null);
            setPendingSavedSim((prev) =>
              prev && prev.contactId === currId ? null : prev
            );
            setSelectedContactId(list[0]?.id ?? null);
            if (!list.length) {
              setMobileContactsListOpen(true);
            }
          }
        });
      }

      if (scopes.includes("contact_bundle")) {
        const currId = selectedContactIdRef.current;
        if (
          currId &&
          (!affectedIds || affectedIds.length === 0 || affectedIds.includes(currId))
        ) {
          void fetchBundle(currId);
        }
      }

      if (scopes.includes("self")) {
        notifySelfProfileUpdated();
      }

      if (scopes.includes("settings")) {
        void refreshHealth();
        void refreshAppSettings();
      }
    };

    window.addEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
    window.addEventListener(OPEN_QUICK_KEY_EVENT, handleOpenQuickKey);
    window.addEventListener(APP_SETTINGS_UPDATED_EVENT, handleAppSettings);
    window.addEventListener(NAVIGATE_EVENT, handleNavigate);
    window.addEventListener(START_TOUR_EVENT, handleStartTour);
    window.addEventListener(AGENT_DATA_INVALIDATED_EVENT, handleAgentDataInvalidated);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
      window.removeEventListener(OPEN_QUICK_KEY_EVENT, handleOpenQuickKey);
      window.removeEventListener(APP_SETTINGS_UPDATED_EVENT, handleAppSettings);
      window.removeEventListener(NAVIGATE_EVENT, handleNavigate);
      window.removeEventListener(START_TOUR_EVENT, handleStartTour);
      window.removeEventListener(AGENT_DATA_INVALIDATED_EVENT, handleAgentDataInvalidated);
    };
  }, [
    openSettingsView,
    refreshAppSettings,
    refreshHealth,
    fetchContacts,
    fetchBundle,
    navigateTo,
    handleReplayTour,
  ]);

  // Global Android hardware-back handler hook (precise LIFO stack)
  useEffect(() => {
    window.__newMeetHandleBack = () => {
      if (hasOpenOverlay()) {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
        );
        return true;
      }
      const isMobileViewport =
        typeof window !== "undefined" &&
        window.matchMedia("(max-width: 767px)").matches;
      const view = activeViewRef.current;
      if (view === "settings") {
        if (isMobileViewport && settingsMobileInDetailRef.current) {
          setSettingsMobilePopSignal((n) => n + 1);
          return true;
        }
        handleBackFromHistory();
        return true;
      }
      if (isMobileViewport && view === "contact" && !mobileContactsListOpenRef.current) {
        setMobileContactsListOpen(true);
        return true;
      }
      if (view === "guide" || view === "about") {
        handleBackFromHistory();
        return true;
      }
      if (view !== "agent" && view !== "home") {
        handleBackFromHistory();
        return true;
      }
      return false;
    };
    return () => {
      delete window.__newMeetHandleBack;
    };
  }, [handleBackFromHistory]);

  // Auto-start onboarding tour once on first visit when AgentStage is ready
  useEffect(() => {
    if (
      autoTourCheckedRef.current ||
      !healthLoaded ||
      activeView !== "agent" ||
      settingsDirtyRef.current
    ) {
      return;
    }
    if (!shouldAutoStartOnboarding()) {
      autoTourCheckedRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      if (autoTourCheckedRef.current) return;
      if (
        activeViewRef.current !== "agent" ||
        hasOpenOverlay() ||
        settingsDirtyRef.current ||
        !shouldAutoStartOnboarding()
      ) {
        return;
      }
      autoTourCheckedRef.current = true;
      setTourOpen(true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [healthLoaded, activeView]);

  const handleRefreshActive = useCallback(async () => {
    const targetId = selectedContactIdRef.current;
    await fetchContacts();
    if (targetId && selectedContactIdRef.current === targetId) {
      await fetchBundle(targetId);
    }
  }, [fetchContacts, fetchBundle]);

  const handleContactCreated = useCallback(
    async (contact: ContactRecord) => {
      await fetchContacts();
      navigateTo({
        view: "contact",
        contactId: contact.id,
        openRelationDrawer: true,
        relationTab: "profile",
      });
    },
    [fetchContacts, navigateTo]
  );

  const handleQuickCueSaved = useCallback(
    async (res: SaveQuickCueResponse) => {
      setPendingSavedSim(res.simulation);
      setSelectedContactId(res.contact.id);
      setMobileContactsListOpen(false);
      setRelationDrawerOpen(false);
      setActiveView("contact");
      emitNavigateEvent({ view: "contact", contactId: res.contact.id });
      showGlobalToast(
        res.createdContact
          ? `已新建「${res.contact.nickname}」并存好这次提词`
          : `已归入「${res.contact.nickname}」名下`
      );
      try {
        await fetchContacts();
      } catch {
        // ignore transient contacts refresh errors
      }
    },
    [emitNavigateEvent, showGlobalToast, fetchContacts]
  );

  const activeBundle =
    bundle && selectedContactId && bundle.contact.id === selectedContactId
      ? bundle
      : null;

  useEffect(() => {
    const targetId = pendingOpenProposalsRef.current;
    if (!targetId) return;
    if (
      activeView === "contact" &&
      relationDrawerOpen &&
      relationDrawerTab === "profile" &&
      activeBundle?.contact.id === targetId
    ) {
      pendingOpenProposalsRef.current = null;
      setOpenProposalsSignal((n) => n + 1);
    }
  }, [
    activeView,
    relationDrawerOpen,
    relationDrawerTab,
    activeBundle?.contact.id,
    deepLinkNonce,
  ]);

  useEffect(() => {
    const pendingSim = pendingSelectSimRef.current;
    if (!pendingSim) return;
    if (activeView !== "contact" || activeBundle?.contact.id !== pendingSim.contactId) {
      return;
    }
    const found = activeBundle.simulations.some(
      (s) => s.id === pendingSim.simId
    );
    if (found) {
      pendingSelectSimRef.current = null;
      setDrawerSelectedSimId(pendingSim.simId);
      setDrawerSelectedSimSignal((n) => n + 1);
      return;
    }
    if (!loadingBundle && !loadingBundleRef.current) {
      if (bundleCompletedSeqRef.current > pendingSim.seqAtSet) {
        pendingSelectSimRef.current = null;
      } else if (!pendingSim.refreshTriggered) {
        pendingSim.refreshTriggered = true;
        void fetchBundle(pendingSim.contactId);
      }
    }
  }, [
    activeView,
    activeBundle?.contact.id,
    activeBundle?.simulations,
    loadingBundle,
    fetchBundle,
    deepLinkNonce,
  ]);

  useEffect(() => {
    const pendingMode = pendingCueModeRef.current;
    if (!pendingMode) return;
    if (activeView === "contact" && activeBundle?.contact.id === pendingMode.contactId) {
      pendingCueModeRef.current = null;
      setContactRequestedMode(pendingMode.mode);
      setContactRequestedModeSignal((n) => n + 1);
    }
  }, [activeView, activeBundle?.contact.id, deepLinkNonce]);

  useEffect(() => {
    const targetId = pendingOpenSocialCollectorRef.current;
    if (!targetId) return;
    if (
      activeView === "contact" &&
      relationDrawerOpen &&
      relationDrawerTab === "profile" &&
      activeBundle?.contact.id === targetId
    ) {
      pendingOpenSocialCollectorRef.current = null;
      setOpenSocialCollectorSignal((n) => n + 1);
    }
  }, [
    activeView,
    relationDrawerOpen,
    relationDrawerTab,
    activeBundle?.contact.id,
    deepLinkNonce,
  ]);

  const handleUpdateStage = async (stage: RelationshipStage) => {
    if (!activeBundle) return;
    await apiFetch(`/api/contacts/${activeBundle.contact.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ relationshipStage: stage }),
    });
    await handleRefreshActive();
  };

  const handleConfirmDeleteContact = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    const res = await apiFetch(`/api/contacts/${id}`, { method: "DELETE" });
    if (!res.ok) return;
    setDeleteTarget(null);
    setRelationDrawerOpen(false);
    setPendingSavedSim((prev) => (prev && prev.contactId === id ? null : prev));
    if (selectedContactIdRef.current === id) {
      setSelectedContactId(null);
      setBundle(null);
      setBundleError(null);
      setMobileContactsListOpen(true);
    }
    const remaining = await fetchContacts();
    if (remaining.length === 0 && activeViewRef.current === "contact") {
      navigateTo({ view: "cue" });
    }
  };

  const handleOpenRelationDrawer = useCallback((tab?: RelationDrawerTab) => {
    if (tab) {
      setRelationDrawerTab(tab);
    }
    setRelationDrawerOpen(true);
  }, []);

  const handleOpenProposals = useCallback(() => {
    setRelationDrawerTab("profile");
    setRelationDrawerOpen(true);
    setOpenProposalsSignal((n) => n + 1);
  }, []);

  const handleGuideAction = useCallback(
    (action: GuideActionLink) => {
      if (action.triggerTour) {
        handleReplayTour();
        return;
      }
      navigateTo({
        view: action.target,
        settingsSection: action.settingsSection,
        aboutTab: action.aboutTab,
      });
    },
    [handleReplayTour, navigateTo]
  );

  const visionConfigured = Boolean(health?.ai?.visionConfigured);
  const deepseekConfigured = Boolean(health?.ai?.deepseekConfigured);
  const needsKey = healthLoaded && !deepseekConfigured;
  const hasAnyPendingProposals = contacts.some(
    (c) => (c.pendingProposalsCount || 0) > 0
  );

  const themeIcon = themeMounted ? THEME_ICON_MAP[themeMode] : Monitor;
  const themeLabel = themeMounted ? THEME_LABEL_MAP[themeMode] : "切换主题";

  // Bottom nav visible ONLY on root mobile screens & when keyboard is closed
  const isMobileRootScreen =
    activeView === "agent" ||
    activeView === "cue" ||
    activeView === "home" ||
    activeView === "self" ||
    (activeView === "contact" && mobileContactsListOpen) ||
    (activeView === "settings" && !settingsMobileInDetail);
  const showMobileBottomNav = isMobileRootScreen && !keyboardOpen;
  const nativeBottomNavVisible =
    isMobileViewport && showMobileBottomNav && !overlayOpen && !composerFocused;
  const nativeActiveTab: NativeNavTab =
    activeView === "cue"
      ? "cue"
      : activeView === "contact"
        ? "contact"
        : activeView === "self"
          ? "self"
          : activeView === "settings"
            ? "settings"
            : "agent";

  // Reset composer focus whenever switching views so focus state never bleeds across tabs
  useEffect(() => {
    setComposerFocused(false);
  }, [activeView]);

  // Sync iOS 26 native glass bottom tab bar visibility & active tab
  useEffect(() => {
    if (nativeGlass !== "ios") {
      return;
    }
    const rootEl = document.documentElement;
    rootEl.dataset.nativeBottomNav = nativeBottomNavVisible ? "active" : "hidden";
    syncNativeBottomNav({
      visible: nativeBottomNavVisible,
      activeTab: nativeActiveTab,
      hasPendingProposals: hasAnyPendingProposals,
      needsKey,
    });
  }, [
    nativeGlass,
    nativeBottomNavVisible,
    nativeActiveTab,
    hasAnyPendingProposals,
    needsKey,
  ]);

  useEffect(() => {
    if (nativeGlass !== "ios") {
      return;
    }
    return () => {
      delete document.documentElement.dataset.nativeBottomNav;
    };
  }, [nativeGlass]);

  // Listen for iOS 26 native glass bottom tab bar selection events
  useEffect(() => {
    if (nativeGlass !== "ios") {
      return;
    }
    return listenNativeNavSelect((tab) => {
      if (tab === "settings") {
        setSettingsMobileInDetail(false);
        navigateTo({ view: "settings" });
        return;
      }
      navigateTo({ view: tab });
    });
  }, [nativeGlass, navigateTo]);

  return (
    <div
      data-shell-root
      className="flex h-screen supports-[height:100dvh]:h-dvh w-screen flex-col overflow-hidden bg-canvas text-fg md:flex-row"
    >
      {/* Desktop Minimalist Left Sidebar */}
      <DesktopSidebar
        contacts={contacts}
        activeView={activeView}
        selectedContactId={selectedContactId}
        deepseekConfigured={deepseekConfigured}
        healthLoaded={healthLoaded}
        themeIcon={themeIcon}
        themeLabel={themeLabel}
        onCycleTheme={handleCycleTheme}
        onNavigate={navigateTo}
        onOpenNewContact={() => setNewContactOpen(true)}
        onReplayTour={handleReplayTour}
      />

      {/* Main Single-Screen Workspace */}
      <main
        data-shell-main
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-canvas pt-safe px-safe md:pt-0 md:px-0",
          !showMobileBottomNav &&
            !keyboardOpen &&
            (activeView === "guide" || activeView === "about") &&
            "max-md:pb-safe"
        )}
      >
        {/* Keep-alive: Ask SeeCue Agent Stage */}
        <div
          className={
            activeView === "agent" || activeView === "home"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          <AgentStage
            contacts={contacts}
            deepseekConfigured={deepseekConfigured}
            visionConfigured={visionConfigured}
            healthLoaded={healthLoaded}
            runtimePlatform={runtimePlatform}
            isVisible={activeView === "agent" || activeView === "home"}
            backupGeneration={backupGeneration}
            requestedConversationId={agentRequestedConversationId}
            requestedConversationSignal={agentRequestedConversationSignal}
            onNavigate={navigateTo}
            onQuickCueSaved={handleQuickCueSaved}
          />
        </div>

        {/* Keep-alive: Quick Cue Flash Stage */}
        <div
          className={
            activeView === "cue"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          <CueStage
            key="quick-cue"
            contact={null}
            contacts={contacts}
            visionConfigured={visionConfigured}
            deepseekConfigured={deepseekConfigured}
            onSelectContact={(id) =>
              navigateTo({ view: "contact", contactId: id })
            }
            onOpenSelf={() => navigateTo({ view: "self" })}
            onQuickCueSaved={handleQuickCueSaved}
            requestedMode={quickCueRequestedMode}
            requestedModeSignal={quickCueRequestedModeSignal}
          />
        </div>

        {activeView === "guide" && (
          <GuideView
            initialSectionId={guideSectionId}
            onBack={handleBackFromHistory}
            onReplayTour={handleReplayTour}
            onNavigateAction={handleGuideAction}
          />
        )}

        {activeView === "about" && (
          <AboutView
            initialTab={aboutTab}
            onBack={handleBackFromHistory}
            onOpenGuide={() => navigateTo({ view: "guide" })}
            onReplayTour={handleReplayTour}
            onOpenSettings={(section) =>
              navigateTo({ view: "settings", settingsSection: section })
            }
          />
        )}

        {activeView === "settings" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <EnvSettingsView
              focusSection={settingsFocus}
              onFocusHandled={handleSettingsFocusHandled}
              onSaved={refreshHealth}
              onDirtyChange={handleSettingsDirtyChange}
              onBack={handleBackFromHistory}
              runtimePlatform={runtimePlatform}
              debugMode={debugMode}
              lastBackupExportAt={lastBackupExportAt}
              onAppSettingsChanged={applyAppSettingsSnapshot}
              onBackupChanged={handleBackupChanged}
              onOpenGuide={() => navigateTo({ view: "guide" })}
              onOpenAbout={() => navigateTo({ view: "about" })}
              onReplayTour={handleReplayTour}
              onMobileDetailChange={setSettingsMobileInDetail}
              mobilePopSignal={settingsMobilePopSignal}
            />
          </div>
        )}

        {/* Keep-alive: Self Style */}
        <div
          className={
            activeView === "self"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          <SelfProfileView
            isVisible={activeView === "self"}
            backupGeneration={backupGeneration}
            deepDivePolicy={deepDivePolicy}
            visionConfigured={visionConfigured}
            debugMode={debugMode}
            runtimePlatform={runtimePlatform}
            onSelectContact={(id) =>
              navigateTo({
                view: "contact",
                contactId: id,
                openRelationDrawer: true,
                relationTab: "profile",
              })
            }
          />
        </div>

        {/* Keep-alive: Contact Mode (Mobile List + CueStage Detail) */}
        <div
          className={
            activeView === "contact"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          {mobileContactsListOpen && (
            <MobileContactsList
              contacts={contacts}
              onSelectContact={(id) => {
                setSelectedContactId(id);
                setMobileContactsListOpen(false);
              }}
              onOpenNewContact={() => setNewContactOpen(true)}
            />
          )}

          <div
            className={cn(
              "min-h-0 flex-1 flex-col overflow-hidden",
              mobileContactsListOpen ? "hidden md:flex" : "flex"
            )}
          >
            {!selectedContactId ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
                <h1 className="text-base font-medium text-fg-secondary">
                  还没给常聊的人建档
                </h1>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    variant="primary"
                    icon={Plus}
                    onClick={() => setNewContactOpen(true)}
                  >
                    新建联系人
                  </Button>
                  <Button variant="ghost" onClick={() => navigateTo({ view: "cue" })}>
                    先用闪回提词
                  </Button>
                </div>
              </div>
            ) : !activeBundle && !bundleError ? (
              <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-[13px] text-fg-subtle">
                <Loader2
                  className="size-4 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>加载中…</span>
              </div>
            ) : !activeBundle && bundleError && selectedContactId ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <p className="text-sm text-fg-secondary">联系人资料没加载出来</p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => void fetchBundle(selectedContactId)}
                  >
                    再试一次
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="md:hidden"
                    onClick={() => setMobileContactsListOpen(true)}
                  >
                    返回列表
                  </Button>
                </div>
              </div>
            ) : activeBundle ? (
              <CueStage
                key={`contact-${activeBundle.contact.id}`}
                contact={activeBundle.contact}
                contacts={contacts}
                simulations={activeBundle.simulations}
                lessons={activeBundle.lessons}
                traitsCount={
                  activeBundle.traits.filter(
                    (t) => t.status === "verified" || t.status === "hypothesis"
                  ).length
                }
                factsCount={activeBundle.facts.filter((f) => f.isActive).length}
                proposalsCount={activeBundle.proposals.length}
                visionConfigured={visionConfigured}
                deepseekConfigured={deepseekConfigured}
                onRefresh={handleRefreshActive}
                onOpenRelationDrawer={handleOpenRelationDrawer}
                onOpenSelf={() => navigateTo({ view: "self" })}
                onBackToContacts={() => setMobileContactsListOpen(true)}
                onUpdateStage={handleUpdateStage}
                onDeleteContact={() => setDeleteTarget(activeBundle.contact)}
                pendingSavedSim={pendingSavedSim}
                selectedSimIdFromDrawer={drawerSelectedSimId}
                selectedSimSignal={drawerSelectedSimSignal}
                onActiveSimChange={setDrawerActiveSimId}
                requestedMode={contactRequestedMode}
                requestedModeSignal={contactRequestedModeSignal}
              />
            ) : null}
          </div>
        </div>
      </main>

      {/* Mobile Fixed 5-Item Bottom Navigation Bar (hidden on iOS 26 native glass shell) */}
      {showMobileBottomNav && nativeGlass !== "ios" && (
        <MobileBottomNav
          activeView={activeView}
          hasAnyPendingProposals={hasAnyPendingProposals}
          needsKey={needsKey}
          onSelectAgent={() => navigateTo({ view: "agent" })}
          onSelectCue={() => navigateTo({ view: "cue" })}
          onSelectContacts={() => navigateTo({ view: "contact" })}
          onSelectSelf={() => navigateTo({ view: "self" })}
          onSelectSettings={() => {
            setSettingsMobileInDetail(false);
            navigateTo({ view: "settings" });
          }}
        />
      )}

      {/* Relation Drawer (Profile / Memory / History) */}
      <RelationDrawer
        open={relationDrawerOpen && activeView === "contact" && Boolean(activeBundle)}
        onClose={() => setRelationDrawerOpen(false)}
        activeTab={relationDrawerTab}
        onTabChange={setRelationDrawerTab}
        bundle={activeBundle}
        activeSimId={drawerActiveSimId}
        onSelectSim={(sim) => {
          setDrawerSelectedSimId(sim.id);
          setDrawerSelectedSimSignal((n) => n + 1);
        }}
        deepDivePolicy={deepDivePolicy}
        visionConfigured={visionConfigured}
        deepseekConfigured={deepseekConfigured}
        debugMode={debugMode}
        runtimePlatform={runtimePlatform}
        onRefresh={handleRefreshActive}
        onSelectContact={(id) => {
          setRelationDrawerOpen(false);
          navigateTo({ view: "contact", contactId: id });
        }}
        onSelectSelf={() => {
          setRelationDrawerOpen(false);
          navigateTo({ view: "self" });
        }}
        openProposalsSignal={openProposalsSignal}
        openSocialCollectorSignal={openSocialCollectorSignal}
        onOpenProposals={handleOpenProposals}
      />

      {/* Global Toast */}
      {globalToast && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "fixed left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-xl border border-line-strong bg-elevated px-3.5 py-2 text-xs text-fg shadow-[0_6px_24px_rgb(28_22_18/0.08)] md:bottom-5 md:left-auto md:right-5 md:translate-x-0",
            nativeGlass === "ios" && nativeBottomNavVisible
              ? "bottom-[calc(var(--nm-native-bottom-inset)+8px)]"
              : showMobileBottomNav
                ? "bottom-[calc(env(safe-area-inset-bottom)+4.5rem)]"
                : "bottom-[calc(env(safe-area-inset-bottom)+1rem)]"
          )}
        >
          <CheckCircle2
            className="size-3.5 shrink-0 text-success-fg"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{globalToast}</span>
          <button
            type="button"
            onClick={() => setGlobalToast(null)}
            aria-label="关闭提示"
            className="text-fg-subtle hover:text-fg"
          >
            <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Quick AI Key Modal */}
      <QuickKeyModal
        open={quickKeyOpen}
        onClose={() => setQuickKeyOpen(false)}
        onConnected={async (msg) => {
          await refreshHealth();
          showGlobalToast(msg);
        }}
      />

      {/* Modals & Onboarding */}
      <NewContactModal
        open={newContactOpen}
        onClose={() => setNewContactOpen(false)}
        onCreated={handleContactCreated}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteContact}
        title={deleteTarget ? `删除「${deleteTarget.nickname}」？` : "删除联系人"}
        description="关于 TA 的印象、记忆和提词记录会一起删掉，无法恢复。"
        confirmLabel="删除"
        tone="danger"
      />

      <ConfirmModal
        open={leaveConfirmOpen}
        onCancel={() => {
          pendingLeaveActionRef.current = null;
          setLeaveConfirmOpen(false);
        }}
        onConfirm={() => {
          const action = pendingLeaveActionRef.current;
          pendingLeaveActionRef.current = null;
          settingsDirtyRef.current = false;
          setLeaveConfirmOpen(false);
          action?.();
        }}
        title="还有没保存的设置"
        description="现在离开的话，刚改的内容不会保存，确定离开吗？"
        confirmLabel="放弃并离开"
        tone="danger"
      />

      <OnboardingTour open={tourOpen} onClose={() => setTourOpen(false)} />
    </div>
  );
}
