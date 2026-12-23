"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  EyeOff,
  LayoutGrid,
  Loader2,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings2,
  Shield,
  Sun,
  Trash2,
  UserCircle2,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { apiFetch, getClientRuntimePlatform } from "@/lib/api-client";
import {
  RELATIONSHIP_STAGES,
  type AppSettingsSnapshot,
  type ContactBundle,
  type ContactRecord,
  type RelationshipStage,
  type RuntimePlatform,
  type SocialMediaAnalysisSettings,
  type WorkspaceOverview,
} from "@/types/domain";
import {
  NAVIGATE_EVENT,
  START_TOUR_EVENT,
  type AboutTabKey,
  type AppView,
  type ContactTabKey,
  type NavigateDetail,
  type SelfTabKey,
} from "@/lib/app-nav";
import {
  APP_SETTINGS_UPDATED_EVENT,
  normalizeSettingsSectionId,
  OPEN_QUICK_KEY_EVENT,
  OPEN_SETTINGS_EVENT,
  openQuickKeyModal,
  type OpenQuickKeyEventDetail,
  type OpenSettingsEventDetail,
  type SettingsSectionId,
} from "@/lib/settings-nav";
import { cn } from "@/lib/cn";
import { shouldAutoStartOnboarding } from "@/lib/onboarding";
import { type ThemeMode } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";
import {
  applyPrivacyBlurAttribute,
  autoLockPolicyToMs,
  isSystemPickerGraceActive,
  readCachedLockEnabled,
  readCachedPrivacyBlur,
  syncAndroidPrivacyScreen,
  writeCachedLockEnabled,
  writeCachedPrivacyBlur,
  type PrivacyLockPublicState,
} from "@/lib/privacy-lock";
import { isMobileLocalRuntime } from "@/lib/api-client";
import type { GuideActionLink } from "@/content/user-guide";
import {
  ActionMenu,
  Button,
  ConfirmModal,
  IconButton,
  UnderlineTabs,
  type TabItem,
} from "./ui";
import { hasOpenOverlay } from "./ui/overlay-stack";
import { NewContactModal } from "./NewContactModal";
import { SelfProfileView } from "./SelfProfileView";
import { SimulationWorkbench } from "./SimulationWorkbench";
import { ContactProfileView } from "./ContactProfileView";
import { ContactMemoryView } from "./ContactMemoryView";
import { EnvSettingsView } from "./settings/EnvSettingsView";
import { QuickKeyModal } from "./settings/QuickKeyModal";
import { HomeOverviewView } from "./home/HomeOverviewView";
import { GuideView } from "./guide/GuideView";
import { AboutView } from "./about/AboutView";
import { OnboardingTour } from "./onboarding/OnboardingTour";
import { AppLockOverlay } from "./security/AppLockOverlay";
import { ErrorBoundary } from "./ErrorBoundary";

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
  system: "主题：跟随系统（点击切换为浅色）",
  light: "主题：浅色（点击切换为深色）",
  dark: "主题：深色（点击切换为跟随系统）",
};

const THEME_ICON_MAP: Record<ThemeMode, LucideIcon> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

interface SidebarContentProps {
  health: HealthInfo | null;
  contacts: ContactRecord[];
  activeView: AppView;
  selectedContactId: string | null;
  themeIcon: LucideIcon;
  themeLabel: string;
  privacyBlur: boolean;
  onTogglePrivacyBlur: () => void;
  onCycleTheme: () => void;
  onNavigate: (detail: NavigateDetail) => void;
  onOpenNewContact: () => void;
  onReplayTour: () => void;
  onOpenQuickKey: () => void;
}

function SidebarContent({
  health,
  contacts,
  activeView,
  selectedContactId,
  themeIcon,
  themeLabel,
  privacyBlur,
  onTogglePrivacyBlur,
  onCycleTheme,
  onNavigate,
  onOpenNewContact,
  onReplayTour,
  onOpenQuickKey,
}: SidebarContentProps) {
  const aiStatus = health?.ai;
  const statusLabel = !aiStatus
    ? ""
    : !aiStatus.deepseekConfigured
      ? "还没填写 AI 钥匙"
      : !aiStatus.visionConfigured
        ? "看图未就绪"
        : "AI 已连接";
  const statusDotClass = !aiStatus
    ? "bg-fg-subtle"
    : !aiStatus.deepseekConfigured || !aiStatus.visionConfigured
      ? "bg-warning-fg"
      : "bg-success-fg";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
        <button
          type="button"
          onClick={() => onNavigate({ view: "home" })}
          className="rounded-md text-sm font-semibold tracking-tight text-fg transition-colors hover:text-fg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
        >
          NewMeet
        </button>
        <div className="flex items-center gap-0.5">
          <IconButton
            icon={privacyBlur ? EyeOff : Eye}
            label={privacyBlur ? "关闭防窥模糊（Alt+P）" : "开启防窥模糊（Alt+P）"}
            size="sm"
            active={privacyBlur}
            aria-pressed={privacyBlur}
            onClick={onTogglePrivacyBlur}
          />
          <IconButton
            icon={themeIcon}
            label={themeLabel}
            size="sm"
            data-tour="sidebar-theme"
            onClick={onCycleTheme}
          />
          <IconButton
            icon={Settings2}
            label={
              aiStatus && !aiStatus.deepseekConfigured
                ? "设置（还没填写 AI 钥匙）"
                : "设置"
            }
            size="sm"
            data-tour="sidebar-settings"
            active={activeView === "settings"}
            dot={aiStatus && !aiStatus.deepseekConfigured ? "amber" : null}
            aria-current={activeView === "settings" ? "page" : undefined}
            onClick={() => onNavigate({ view: "settings" })}
          />
        </div>
      </div>

      {/* Primary Navigation */}
      <nav
        aria-label="主导航"
        className="shrink-0 space-y-0.5 border-b border-line px-2 py-2"
      >
        <button
          type="button"
          data-tour="nav-home"
          onClick={() => onNavigate({ view: "home" })}
          aria-current={activeView === "home" ? "page" : undefined}
          className={cn(
            "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
            activeView === "home"
              ? "bg-hover font-medium text-fg"
              : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
          )}
        >
          <LayoutGrid className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">概览</span>
        </button>

        <button
          type="button"
          data-tour="nav-self"
          onClick={() => onNavigate({ view: "self" })}
          aria-current={activeView === "self" ? "page" : undefined}
          className={cn(
            "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
            activeView === "self"
              ? "bg-hover font-medium text-fg"
              : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
          )}
        >
          <UserCircle2 className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">我的风格</span>
        </button>
      </nav>

      {/* Contacts Section */}
      <div className="flex min-h-0 flex-1 flex-col pt-2.5">
        <div className="flex shrink-0 items-center justify-between px-4 pb-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-fg-subtle">联系人</span>
            <span className="text-[11px] tabular-nums text-fg-subtle">
              {contacts.length}
            </span>
          </div>
          <IconButton
            icon={Plus}
            label="新建联系人"
            size="sm"
            data-tour="nav-new-contact"
            onClick={onOpenNewContact}
          />
        </div>

        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-1">
          {contacts.length === 0 ? (
            <p className="px-2.5 py-6 text-center text-xs text-fg-subtle">
              暂无联系人
            </p>
          ) : (
            contacts.map((c) => {
              const selected = activeView === "contact" && selectedContactId === c.id;
              const stageLabel =
                RELATIONSHIP_STAGES.find((s) => s.value === c.relationshipStage)?.label ||
                c.relationshipStage;
              const pendingCount = c.pendingProposalsCount || 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onNavigate({ view: "contact", contactId: c.id })}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                    selected
                      ? "bg-hover text-fg"
                      : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="nm-sensitive truncate text-[13px] font-medium leading-tight">
                      {c.nickname}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-fg-subtle">
                      {stageLabel}
                    </div>
                  </div>
                  {pendingCount > 0 && (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-warning-fg"
                      title="有待确认的印象变化"
                    >
                      <span
                        className="size-1.5 rounded-full bg-warning-fg"
                        aria-hidden="true"
                      />
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom Compact Utility Bar */}
      <div className="shrink-0 space-y-1 border-t border-line px-2.5 py-2">
        <button
          type="button"
          data-tour="sidebar-ai-status"
          onClick={() => {
            if (aiStatus && !aiStatus.deepseekConfigured) {
              onOpenQuickKey();
            } else {
              onNavigate({ view: "settings", settingsSection: "ai" });
            }
          }}
          className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
        >
          <span
            className={cn("size-1.5 shrink-0 rounded-full", statusDotClass)}
            aria-hidden="true"
          />
          <span className="truncate">{statusLabel || "检查连接状态"}</span>
        </button>

        <div
          data-tour="nav-guide"
          className="flex h-7 items-center justify-between gap-1"
        >
          <div className="flex min-w-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => onNavigate({ view: "guide" })}
              aria-current={activeView === "guide" ? "page" : undefined}
              className={cn(
                "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                activeView === "guide"
                  ? "bg-hover font-medium text-fg"
                  : "text-fg-muted hover:bg-hover hover:text-fg-secondary"
              )}
            >
              <BookOpen className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="whitespace-nowrap">使用文档</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ view: "about" })}
              title="关于与隐私"
              aria-label="关于与隐私"
              aria-current={activeView === "about" ? "page" : undefined}
              className={cn(
                "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                activeView === "about"
                  ? "bg-hover font-medium text-fg"
                  : "text-fg-muted hover:bg-hover hover:text-fg-secondary"
              )}
            >
              <Shield className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="whitespace-nowrap">关于</span>
            </button>
          </div>
          <IconButton
            icon={Compass}
            label="新手引导"
            size="sm"
            onClick={onReplayTour}
          />
        </div>
      </div>
    </div>
  );
}

export function AppShell() {
  const { mode: themeMode, mounted: themeMounted, setTheme } = useTheme();
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [deepDivePolicy, setDeepDivePolicy] =
    useState<SocialMediaAnalysisSettings | null>(null);
  const [debugMode, setDebugMode] = useState(false);
  const [lastBackupExportAt, setLastBackupExportAt] = useState<string | null>(null);
  const [runtimePlatform, setRuntimePlatform] = useState<RuntimePlatform>(() =>
    getClientRuntimePlatform()
  );

  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [contactSearch, setContactSearch] = useState("");
  const [activeView, setActiveView] = useState<AppView>("home");
  const [returnView, setReturnView] = useState<Exclude<AppView, "settings">>("home");
  const previousViewRef = useRef<Exclude<AppView, "settings">>("home");
  const subpageReturnViewRef = useRef<AppView>("home");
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

  const [contactTab, setContactTab] = useState<ContactTabKey>("workbench");
  const [selfTabRequest, setSelfTabRequest] = useState<{
    tab: SelfTabKey;
    nonce: number;
  } | null>(null);
  const selfTabNonceRef = useRef(0);
  const [bundle, setBundle] = useState<ContactBundle | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(false);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const bundleReqSeqRef = useRef(0);
  const [openProposalsSignal, setOpenProposalsSignal] = useState(0);
  const pendingOpenProposalsRef = useRef<string | null>(null);

  // Overview, Guide, About & Tour states
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewInitialized, setOverviewInitialized] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const overviewReqSeqRef = useRef(0);
  const [guideSectionId, setGuideSectionId] = useState<string | null>(null);
  const [aboutTab, setAboutTab] = useState<AboutTabKey>("about");
  const [tourOpen, setTourOpen] = useState(false);
  const autoTourCheckedRef = useRef(false);

  // QuickKeyModal & global toast
  const [quickKeyOpen, setQuickKeyOpen] = useState(false);
  const [quickKeyReason, setQuickKeyReason] = useState<string | undefined>(
    undefined
  );
  const [globalToast, setGlobalToast] = useState<string | null>(null);
  const globalToastTimerRef = useRef<number | null>(null);

  // Soft keyboard detection for mobile bottom nav hiding
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  // Privacy blur & App Lock state
  const [privacyBlur, setPrivacyBlur] = useState(false);
  const [lockState, setLockState] = useState<PrivacyLockPublicState | null>(null);
  const [lockReady, setLockReady] = useState(false);
  const [appLocked, setAppLocked] = useState<boolean>(false);
  const appLockedRef = useRef<boolean>(false);
  appLockedRef.current = appLocked;
  const lockStateRef = useRef<PrivacyLockPublicState | null>(null);
  lockStateRef.current = lockState;
  const hiddenAtRef = useRef<number | null>(null);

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

  const fetchOverview = useCallback(async () => {
    const seq = ++overviewReqSeqRef.current;
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const res = await apiFetch("/api/overview", { cache: "no-store" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "概览数据加载失败");
      }
      const data: WorkspaceOverview = await res.json();
      if (overviewReqSeqRef.current !== seq) return;
      setOverview(data);
      setOverviewError(null);
    } catch (err) {
      if (overviewReqSeqRef.current !== seq) return;
      setOverviewError(
        err instanceof Error && err.message ? err.message : "概览数据加载失败"
      );
    } finally {
      if (overviewReqSeqRef.current === seq) {
        setOverviewLoading(false);
        setOverviewInitialized(true);
      }
    }
  }, []);

  const fetchBundle = useCallback(async (contactId: string) => {
    const seq = ++bundleReqSeqRef.current;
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
      setBundleError(
        err instanceof Error && err.message ? err.message : "联系人数据加载失败"
      );
    } finally {
      if (bundleReqSeqRef.current === seq) {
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

  const openSettingsView = useCallback((section?: SettingsSectionId) => {
    if (activeViewRef.current !== "settings") {
      previousViewRef.current = activeViewRef.current;
      setReturnView(activeViewRef.current);
    }
    pendingOpenProposalsRef.current = null;
    if (section) {
      setSettingsFocus(normalizeSettingsSectionId(section));
      setSettingsMobileInDetail(true);
    } else {
      setSettingsFocus(null);
      setSettingsMobileInDetail(false);
    }
    setActiveView("settings");
  }, []);

  const navigateTo = useCallback(
    (detail: NavigateDetail, options?: { fromEvent?: boolean }) => {
      if (detail.view === "settings") {
        openSettingsView(detail.settingsSection);
        return;
      }

      runWithSettingsGuard(() => {
        const prevView = activeViewRef.current;
        const prevContactId = selectedContactIdRef.current;

        if (detail.view === "home") {
          pendingOpenProposalsRef.current = null;
          setActiveView("home");
        } else if (detail.view === "self") {
          pendingOpenProposalsRef.current = null;
          if (detail.selfTab) {
            selfTabNonceRef.current += 1;
            setSelfTabRequest({
              tab: detail.selfTab,
              nonce: selfTabNonceRef.current,
            });
          }
          setActiveView("self");
        } else if (detail.view === "guide") {
          pendingOpenProposalsRef.current = null;
          subpageReturnViewRef.current = prevView;
          setGuideSectionId(detail.guideSection ?? null);
          setActiveView("guide");
        } else if (detail.view === "about") {
          pendingOpenProposalsRef.current = null;
          subpageReturnViewRef.current = prevView;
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
            setSelectedContactId(detail.contactId);
            setMobileContactsListOpen(false);
          } else {
            setMobileContactsListOpen(true);
          }
          if (detail.contactTab) {
            setContactTab(detail.contactTab);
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
    [openSettingsView, runWithSettingsGuard, emitNavigateEvent]
  );

  const handleBackFromSettings = useCallback(() => {
    navigateTo({ view: returnView || "home" });
  }, [navigateTo, returnView]);

  const handleBackFromSubpage = useCallback(() => {
    navigateTo({ view: subpageReturnViewRef.current || "home" });
  }, [navigateTo]);

  const handleReplayTour = useCallback(() => {
    runWithSettingsGuard(() => {
      autoTourCheckedRef.current = true;
      pendingOpenProposalsRef.current = null;
      if (activeViewRef.current !== "home") {
        setActiveView("home");
        emitNavigateEvent({ view: "home" });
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

  const handleTogglePrivacyBlur = useCallback((next?: boolean) => {
    setPrivacyBlur((prev) => {
      const value = typeof next === "boolean" ? next : !prev;
      writeCachedPrivacyBlur(value);
      applyPrivacyBlurAttribute(value);
      return value;
    });
  }, []);

  const handleLockStateChange = useCallback((next: PrivacyLockPublicState) => {
    setLockState(next);
    lockStateRef.current = next;
    writeCachedLockEnabled(next.enabled);
    if (!next.enabled) {
      setAppLocked(false);
    }
    if (isMobileLocalRuntime()) {
      void syncAndroidPrivacyScreen(next.privacyScreenEnabled);
    }
  }, []);

  const handleLockNow = useCallback(() => {
    if (lockStateRef.current?.enabled) {
      setAppLocked(true);
    }
  }, []);

  // Initialize privacy blur & lock state on mount
  useEffect(() => {
    const cachedBlur = readCachedPrivacyBlur();
    setPrivacyBlur(cachedBlur);
    applyPrivacyBlurAttribute(cachedBlur);
    if (readCachedLockEnabled()) {
      setAppLocked(true);
    }

    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch("/api/settings/lock", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as PrivacyLockPublicState;
        if (cancelled) return;
        setLockState(data);
        lockStateRef.current = data;
        writeCachedLockEnabled(data.enabled);
        setAppLocked(Boolean(data.enabled));
        if (isMobileLocalRuntime()) {
          void syncAndroidPrivacyScreen(data.privacyScreenEnabled);
        }
      } catch {
        // Ignore transient fetch errors; keep anti-flash conservative
      } finally {
        if (!cancelled) {
          setLockReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Global Alt + P shortcut to toggle privacy blur mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat || appLockedRef.current) return;
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.code === "KeyP" || e.key.toLowerCase() === "p")
      ) {
        e.preventDefault();
        handleTogglePrivacyBlur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleTogglePrivacyBlur]);

  // Auto-lock on visibilitychange and Android appLifecycle events
  useEffect(() => {
    const markBackground = () => {
      if (isSystemPickerGraceActive()) return;
      if (hiddenAtRef.current === null) {
        hiddenAtRef.current = Date.now();
      }
    };

    const markForeground = () => {
      const hiddenAt = hiddenAtRef.current;
      hiddenAtRef.current = null;
      if (isSystemPickerGraceActive()) return;
      const cfg = lockStateRef.current;
      if (!cfg?.enabled || hiddenAt === null) return;
      const threshold = autoLockPolicyToMs(cfg.autoLockPolicy);
      if (threshold === null) return;
      if (Date.now() - hiddenAt >= threshold) {
        setAppLocked(true);
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        markBackground();
      } else {
        markForeground();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);

    let disposed = false;
    let unlistenAndroid: (() => void) | null = null;
    if (isMobileLocalRuntime()) {
      void import("@tauri-apps/api/core")
        .then(({ addPluginListener }) =>
          addPluginListener<{ state?: string }>(
            "social-collector",
            "appLifecycle",
            (ev) => {
              if (ev?.state === "background") {
                markBackground();
              } else if (ev?.state === "foreground") {
                markForeground();
              }
            }
          )
        )
        .then((handle) => {
          if (disposed) {
            void handle.unregister().catch(() => {});
            return;
          }
          unlistenAndroid = () => {
            void handle.unregister().catch(() => {});
          };
        })
        .catch(() => {});
    }

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      unlistenAndroid?.();
    };
  }, []);

  const handleBackupChanged = useCallback(async () => {
    await refreshHealth();
    await fetchContacts();
    await fetchOverview();
    if (selectedContactIdRef.current) {
      await fetchBundle(selectedContactIdRef.current);
    }
  }, [refreshHealth, fetchContacts, fetchOverview, fetchBundle]);

  const handleWorkspaceReset = useCallback(async () => {
    setPrivacyBlur(false);
    applyPrivacyBlurAttribute(false);
    setLockState((prev) =>
      prev
        ? { ...prev, enabled: false, hasPin: false, failedAttempts: 0, lockoutUntil: 0 }
        : prev
    );
    writeCachedLockEnabled(false);
    setAppLocked(false);
    setContacts([]);
    setSelectedContactId(null);
    setBundle(null);
    setBundleError(null);
    setMobileContactsListOpen(true);
    settingsDirtyRef.current = false;
    setActiveView("home");
    await refreshHealth();
    await fetchContacts();
    await fetchOverview();
    try {
      const lockRes = await apiFetch("/api/settings/lock", { cache: "no-store" });
      if (lockRes.ok) {
        const nextLock = (await lockRes.json()) as PrivacyLockPublicState;
        setLockState(nextLock);
        lockStateRef.current = nextLock;
        writeCachedLockEnabled(nextLock.enabled);
        setAppLocked(Boolean(nextLock.enabled));
        if (isMobileLocalRuntime()) {
          void syncAndroidPrivacyScreen(nextLock.privacyScreenEnabled);
        }
      }
    } catch {
      // Ignore transient error; local lock state was already reset conservatively
    }
  }, [refreshHealth, fetchContacts, fetchOverview]);

  useEffect(() => {
    void refreshHealth();
    void fetchContacts();
  }, [refreshHealth, fetchContacts]);

  useEffect(() => {
    if (activeView === "home") {
      void fetchOverview();
    }
  }, [activeView, fetchOverview]);

  useEffect(() => {
    if (activeView === "contact" && selectedContactId) {
      void fetchBundle(selectedContactId);
    } else if (!selectedContactId) {
      bundleReqSeqRef.current += 1;
      setLoadingBundle(false);
      setBundle(null);
      setBundleError(null);
    }
  }, [activeView, selectedContactId, fetchBundle]);

  // Global navigation, settings & quick-key event listeners
  useEffect(() => {
    const handleOpenSettings = (event: Event) => {
      const custom = event as CustomEvent<OpenSettingsEventDetail>;
      const section = custom.detail?.section ?? undefined;
      openSettingsView(section);
    };
    const handleOpenQuickKey = (event: Event) => {
      const custom = event as CustomEvent<OpenQuickKeyEventDetail | undefined>;
      setQuickKeyReason(custom.detail?.reason);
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

    window.addEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
    window.addEventListener(OPEN_QUICK_KEY_EVENT, handleOpenQuickKey);
    window.addEventListener(APP_SETTINGS_UPDATED_EVENT, handleAppSettings);
    window.addEventListener(NAVIGATE_EVENT, handleNavigate);
    window.addEventListener(START_TOUR_EVENT, handleStartTour);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
      window.removeEventListener(OPEN_QUICK_KEY_EVENT, handleOpenQuickKey);
      window.removeEventListener(APP_SETTINGS_UPDATED_EVENT, handleAppSettings);
      window.removeEventListener(NAVIGATE_EVENT, handleNavigate);
      window.removeEventListener(START_TOUR_EVENT, handleStartTour);
    };
  }, [openSettingsView, refreshAppSettings, navigateTo, handleReplayTour]);

  // Global Android hardware-back handler hook
  useEffect(() => {
    window.__newMeetHandleBack = () => {
      if (appLockedRef.current) {
        if (hasOpenOverlay()) {
          document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
          );
        }
        return true;
      }
      if (hasOpenOverlay()) {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
        );
        return true;
      }
      const view = activeViewRef.current;
      if (view === "settings") {
        if (settingsMobileInDetailRef.current) {
          setSettingsMobilePopSignal((n) => n + 1);
          return true;
        }
        runWithSettingsGuard(() => setActiveView("home"));
        return true;
      }
      if (view === "contact" && !mobileContactsListOpenRef.current) {
        setMobileContactsListOpen(true);
        return true;
      }
      if (view === "guide" || view === "about") {
        navigateTo({ view: subpageReturnViewRef.current || "home" });
        return true;
      }
      if (view !== "home") {
        navigateTo({ view: "home" });
        return true;
      }
      return false;
    };
    return () => {
      delete window.__newMeetHandleBack;
    };
  }, [navigateTo, runWithSettingsGuard]);

  // Auto-start onboarding tour once on first visit when home is ready
  useEffect(() => {
    if (
      autoTourCheckedRef.current ||
      !overviewInitialized ||
      overviewLoading ||
      activeView !== "home" ||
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
        activeViewRef.current !== "home" ||
        hasOpenOverlay() ||
        settingsDirtyRef.current ||
        !shouldAutoStartOnboarding()
      ) {
        return;
      }
      autoTourCheckedRef.current = true;
      setTourOpen(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [overviewInitialized, overviewLoading, activeView]);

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
        contactTab: "profile",
      });
    },
    [fetchContacts, navigateTo]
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
      contactTab === "profile" &&
      activeBundle?.contact.id === targetId
    ) {
      pendingOpenProposalsRef.current = null;
      setOpenProposalsSignal((n) => n + 1);
    }
  }, [activeView, contactTab, activeBundle?.contact.id]);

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
    if (selectedContactIdRef.current === id) {
      setSelectedContactId(null);
      setBundle(null);
      setBundleError(null);
      setMobileContactsListOpen(true);
    }
    const remaining = await fetchContacts();
    if (remaining.length === 0 && activeViewRef.current === "contact") {
      navigateTo({ view: "home" });
    }
  };

  const handleOpenProposals = useCallback(() => {
    setContactTab("profile");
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
  const hasAnyPendingProposals = contacts.some(
    (c) => (c.pendingProposalsCount || 0) > 0
  );

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.nickname.toLowerCase().includes(q));
  }, [contacts, contactSearch]);

  const themeIcon = themeMounted ? THEME_ICON_MAP[themeMode] : Monitor;
  const themeLabel = themeMounted ? THEME_LABEL_MAP[themeMode] : "切换主题";

  const tabItems: Array<TabItem<ContactTabKey>> = activeBundle
    ? [
        { value: "workbench", label: "参谋台" },
        {
          value: "profile",
          label: "对方画像",
          dot: activeBundle.proposals.length > 0 ? "amber" : undefined,
          count:
            activeBundle.proposals.length > 0
              ? activeBundle.proposals.length
              : undefined,
        },
        {
          value: "memory",
          label: "记忆",
          count: activeBundle.facts.length + activeBundle.lessons.length,
        },
      ]
    : [];

  const sidebarProps: SidebarContentProps = {
    health,
    contacts,
    activeView,
    selectedContactId,
    themeIcon,
    themeLabel,
    privacyBlur,
    onTogglePrivacyBlur: () => handleTogglePrivacyBlur(),
    onCycleTheme: handleCycleTheme,
    onNavigate: navigateTo,
    onOpenNewContact: () => setNewContactOpen(true),
    onReplayTour: handleReplayTour,
    onOpenQuickKey: openQuickKeyModal,
  };

  // Bottom nav visible ONLY on root mobile screens & when keyboard is closed
  const isMobileRootScreen =
    activeView === "home" ||
    activeView === "self" ||
    (activeView === "contact" && mobileContactsListOpen) ||
    (activeView === "settings" && !settingsMobileInDetail);
  const showMobileBottomNav = isMobileRootScreen && !keyboardOpen;

  return (
    <div className="flex h-screen supports-[height:100dvh]:h-dvh w-screen flex-col overflow-hidden bg-canvas text-fg md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-surface md:flex">
        <SidebarContent {...sidebarProps} />
      </aside>

      {/* Main Workspace */}
      <main
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pt-safe px-safe md:pt-0 md:px-0",
          !showMobileBottomNav &&
            !keyboardOpen &&
            (activeView === "guide" || activeView === "about") &&
            "max-md:pb-safe"
        )}
      >
        <ErrorBoundary
          scope="view"
          resetKey={`${activeView}:${selectedContactId ?? ""}`}
          onGoHome={() => navigateTo({ view: "home" })}
        >
        {privacyBlur && !appLocked && (
          <div className="flex shrink-0 items-center justify-between border-b border-line bg-surface/90 px-4 py-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 text-fg-secondary">
              <EyeOff className="size-3.5 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden="true" />
              <span>防窥模糊已开启</span>
            </span>
            <button
              type="button"
              onClick={() => handleTogglePrivacyBlur(false)}
              className="rounded px-2 py-0.5 text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            >
              关闭
            </button>
          </div>
        )}
        {activeView === "home" && (
          <HomeOverviewView
            overview={overview}
            loading={overviewLoading}
            error={overviewError}
            onRefresh={() => void fetchOverview()}
            privacyBlur={privacyBlur}
            onTogglePrivacyBlur={() => handleTogglePrivacyBlur()}
            onOpenQuickKey={() => setQuickKeyOpen(true)}
            onCreateContact={() => setNewContactOpen(true)}
            onOpenContact={(contactId, tab, options) => {
              if (options?.openProposals) {
                pendingOpenProposalsRef.current = contactId;
              }
              navigateTo({
                view: "contact",
                contactId,
                contactTab: tab ?? "workbench",
              });
            }}
            onOpenSelf={() => navigateTo({ view: "self" })}
            onOpenGuide={(sectionId) =>
              navigateTo({ view: "guide", guideSection: sectionId })
            }
            onOpenSettings={(section) =>
              navigateTo({ view: "settings", settingsSection: section })
            }
          />
        )}

        {activeView === "guide" && (
          <GuideView
            initialSectionId={guideSectionId}
            onBack={handleBackFromSubpage}
            onReplayTour={handleReplayTour}
            onNavigateAction={handleGuideAction}
          />
        )}

        {activeView === "about" && (
          <AboutView
            initialTab={aboutTab}
            onBack={handleBackFromSubpage}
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
              onBack={returnView ? handleBackFromSettings : undefined}
              runtimePlatform={runtimePlatform}
              debugMode={debugMode}
              lastBackupExportAt={lastBackupExportAt}
              onAppSettingsChanged={applyAppSettingsSnapshot}
              onBackupChanged={handleBackupChanged}
              onWorkspaceReset={handleWorkspaceReset}
              privacyBlur={privacyBlur}
              onTogglePrivacyBlur={handleTogglePrivacyBlur}
              lockState={lockState}
              onLockStateChange={handleLockStateChange}
              onLockNow={handleLockNow}
              onOpenGuide={() => navigateTo({ view: "guide" })}
              onOpenAbout={() => navigateTo({ view: "about" })}
              onReplayTour={handleReplayTour}
              onMobileDetailChange={setSettingsMobileInDetail}
              mobilePopSignal={settingsMobilePopSignal}
            />
          </div>
        )}

        {/* Keep-alive: Self */}
        <div
          className={
            activeView === "self"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          <SelfProfileView
            isVisible={activeView === "self"}
            requestedTab={selfTabRequest}
            deepDivePolicy={deepDivePolicy}
            visionConfigured={visionConfigured}
            deepseekConfigured={deepseekConfigured}
            debugMode={debugMode}
            runtimePlatform={runtimePlatform}
            onSelectContact={(id) =>
              navigateTo({ view: "contact", contactId: id, contactTab: "profile" })
            }
          />
        </div>

        {/* Keep-alive: Contact (Mobile List + Detail / Desktop Detail) */}
        <div
          className={
            activeView === "contact"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          {/* Mobile Full-Screen Contact List */}
          {mobileContactsListOpen && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
              <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
                <div className="flex items-baseline gap-1.5">
                  <h1 className="text-base font-medium text-fg">联系人</h1>
                  <span className="text-xs tabular-nums text-fg-subtle">
                    {contacts.length}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <IconButton
                    icon={privacyBlur ? EyeOff : Eye}
                    label={privacyBlur ? "关闭防窥模糊" : "开启防窥模糊"}
                    size="sm"
                    active={privacyBlur}
                    aria-pressed={privacyBlur}
                    onClick={() => handleTogglePrivacyBlur()}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    icon={Plus}
                    data-tour="nav-new-contact"
                    onClick={() => setNewContactOpen(true)}
                  >
                    新建
                  </Button>
                </div>
              </header>

              {contacts.length >= 4 && (
                <div className="shrink-0 border-b border-line px-4 py-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={contactSearch}
                      onChange={(e) => setContactSearch(e.target.value)}
                      placeholder="搜索联系人"
                      className="h-9 w-full rounded-md border border-line bg-surface pl-8 pr-3 text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto">
                {filteredContacts.length === 0 ? (
                  <div className="px-6 py-16 text-center text-xs text-fg-subtle">
                    {contacts.length === 0 ? "还没有联系人" : "没有找到匹配的联系人"}
                  </div>
                ) : (
                  <div className="divide-y divide-line border-b border-line">
                    {filteredContacts.map((c) => {
                      const stageLabel =
                        RELATIONSHIP_STAGES.find(
                          (s) => s.value === c.relationshipStage
                        )?.label || c.relationshipStage;
                      const pendingCount = c.pendingProposalsCount || 0;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedContactId(c.id);
                            setMobileContactsListOpen(false);
                          }}
                          className="flex h-14 w-full items-center justify-between gap-3 px-4 text-left transition-colors hover:bg-hover-subtle active:bg-hover"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="nm-sensitive truncate text-sm font-medium text-fg">
                              {c.nickname}
                            </div>
                            <div className="truncate text-xs text-fg-subtle">
                              {stageLabel}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {pendingCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs tabular-nums text-warning-fg">
                                <span
                                  className="size-1.5 rounded-full bg-warning-fg"
                                  aria-hidden="true"
                                />
                                {pendingCount}
                              </span>
                            )}
                            <ChevronRight
                              className="size-4 text-fg-subtle"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Contact Detail View */}
          <div
            className={cn(
              "min-h-0 flex-1 flex-col overflow-hidden",
              mobileContactsListOpen ? "hidden md:flex" : "flex"
            )}
          >
            {!selectedContactId ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
                <h1 className="text-base font-medium text-fg-secondary">
                  还没有联系人
                </h1>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    variant="primary"
                    icon={Plus}
                    onClick={() => setNewContactOpen(true)}
                  >
                    新建联系人
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => navigateTo({ view: "self" })}
                  >
                    我的风格
                  </Button>
                  {health && !deepseekConfigured && (
                    <Button variant="ghost" onClick={() => setQuickKeyOpen(true)}>
                      填写 AI 钥匙
                    </Button>
                  )}
                </div>
              </div>
            ) : !activeBundle && !bundleError ? (
              <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-[13px] text-fg-subtle">
                <Loader2
                  className="size-4 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>加载中</span>
              </div>
            ) : !activeBundle && bundleError && selectedContactId ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:hidden">
                  <IconButton
                    icon={ChevronLeft}
                    label="返回联系人列表"
                    size="sm"
                    className="-ml-1.5"
                    onClick={() => setMobileContactsListOpen(true)}
                  />
                  <span className="truncate text-sm font-medium text-fg">联系人</span>
                </header>
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                  <p className="text-sm text-fg-secondary">联系人数据加载失败</p>
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => void fetchBundle(selectedContactId)}
                  >
                    重试
                  </Button>
                </div>
              </div>
            ) : activeBundle ? (
              <>
                {/* Single-Row Contact Header */}
                <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 md:px-5">
                  <div className="flex min-w-0 items-center gap-1.5 md:gap-2">
                    <IconButton
                      icon={ChevronLeft}
                      label="返回联系人列表"
                      size="sm"
                      className="-ml-1.5 md:hidden"
                      onClick={() => setMobileContactsListOpen(true)}
                    />
                    <h1 className="nm-sensitive truncate text-base font-medium text-fg">
                      {activeBundle.contact.nickname}
                    </h1>
                    <div className="relative inline-flex shrink-0 items-center">
                      <select
                        aria-label="关系阶段"
                        value={activeBundle.contact.relationshipStage}
                        onChange={(e) =>
                          void handleUpdateStage(e.target.value as RelationshipStage)
                        }
                        className="h-7 cursor-pointer appearance-none rounded-md border border-transparent bg-transparent pl-2 pr-6 text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
                      >
                        {RELATIONSHIP_STAGES.map((s) => (
                          <option
                            key={s.value}
                            value={s.value}
                            className="bg-surface text-fg"
                          >
                            {s.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="pointer-events-none absolute right-1.5 size-3.5 text-fg-subtle"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </div>
                    {activeBundle.contact.currentGoal && (
                      <span className="nm-sensitive hidden max-w-[200px] truncate text-xs text-fg-subtle xl:inline">
                        · 目标：{activeBundle.contact.currentGoal}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                    <IconButton
                      icon={privacyBlur ? EyeOff : Eye}
                      label={privacyBlur ? "关闭防窥模糊" : "开启防窥模糊"}
                      size="sm"
                      active={privacyBlur}
                      aria-pressed={privacyBlur}
                      className="md:hidden"
                      onClick={() => handleTogglePrivacyBlur()}
                    />
                    <UnderlineTabs
                      ariaLabel="联系人工作区"
                      value={contactTab}
                      onChange={setContactTab}
                      items={tabItems}
                      className="hidden sm:flex"
                    />
                    <ActionMenu
                      label="联系人操作"
                      items={[
                        {
                          key: "switch",
                          label: "切换联系人",
                          icon: Users,
                          className: "md:hidden",
                          onSelect: () => setMobileContactsListOpen(true),
                        },
                        {
                          key: "delete",
                          label: "删除联系人",
                          icon: Trash2,
                          tone: "danger",
                          separatorBefore: true,
                          onSelect: () => setDeleteTarget(activeBundle.contact),
                        },
                      ]}
                    />
                  </div>
                </header>

                {/* Mobile 3 Equal-Width Contact Tabs */}
                <div className="shrink-0 border-b border-line px-2 sm:hidden">
                  <UnderlineTabs
                    ariaLabel="联系人工作区"
                    value={contactTab}
                    onChange={setContactTab}
                    items={tabItems}
                    size="sm"
                    className="w-full justify-around gap-0 [&>button]:flex-1 [&>button]:justify-center"
                  />
                </div>

                {/* Active Tab Container */}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <div
                    key={`workbench-${activeBundle.contact.id}`}
                    className={
                      contactTab === "workbench"
                        ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                        : "hidden"
                    }
                  >
                    <SimulationWorkbench
                      isVisible={activeView === "contact" && contactTab === "workbench"}
                      contact={activeBundle.contact}
                      simulations={activeBundle.simulations}
                      lessons={activeBundle.lessons}
                      traitsCount={
                        activeBundle.traits.filter(
                          (t) => t.status === "verified" || t.status === "hypothesis"
                        ).length
                      }
                      factsCount={activeBundle.facts.filter((f) => f.isActive).length}
                      visionConfigured={visionConfigured}
                      deepseekConfigured={deepseekConfigured}
                      onRefresh={handleRefreshActive}
                      onNavigateTab={setContactTab}
                      onOpenProposals={handleOpenProposals}
                      onNavigateSelfAnti={() =>
                        navigateTo({ view: "self", selfTab: "anti" })
                      }
                    />
                  </div>
                  <div
                    key={`profile-${activeBundle.contact.id}`}
                    className={
                      contactTab === "profile"
                        ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                        : "hidden"
                    }
                  >
                    <ContactProfileView
                      isVisible={activeView === "contact" && contactTab === "profile"}
                      contact={activeBundle.contact}
                      traits={activeBundle.traits}
                      proposals={activeBundle.proposals}
                      socialSnapshots={activeBundle.socialSnapshots || []}
                      deepDivePolicy={deepDivePolicy}
                      visionConfigured={visionConfigured}
                      deepseekConfigured={deepseekConfigured}
                      debugMode={debugMode}
                      runtimePlatform={runtimePlatform}
                      onRefresh={handleRefreshActive}
                      onSelectContact={(id) =>
                        navigateTo({ view: "contact", contactId: id })
                      }
                      onSelectSelf={() => navigateTo({ view: "self" })}
                      openProposalsSignal={openProposalsSignal}
                    />
                  </div>
                  <div
                    key={`memory-${activeBundle.contact.id}`}
                    className={
                      contactTab === "memory"
                        ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                        : "hidden"
                    }
                  >
                    <ContactMemoryView
                      isVisible={activeView === "contact" && contactTab === "memory"}
                      contact={activeBundle.contact}
                      sessions={activeBundle.sessions}
                      facts={activeBundle.facts}
                      lessons={activeBundle.lessons}
                      visionConfigured={visionConfigured}
                      deepseekConfigured={deepseekConfigured}
                      onRefresh={handleRefreshActive}
                      onOpenProposals={handleOpenProposals}
                    />
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </div>
        </ErrorBoundary>
      </main>

      {/* Mobile Fixed 4-Item Bottom Navigation Bar */}
      {showMobileBottomNav && (
        <nav
          aria-label="底部导航"
          className="flex shrink-0 items-center border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          <div className="grid h-14 w-full grid-cols-4">
            <button
              type="button"
              data-tour="nav-home"
              onClick={() => navigateTo({ view: "home" })}
              aria-current={activeView === "home" ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors",
                activeView === "home"
                  ? "font-medium text-accent-fg"
                  : "text-fg-muted"
              )}
            >
              <LayoutGrid className="size-5" strokeWidth={1.75} aria-hidden="true" />
              <span>概览</span>
            </button>

            <button
              type="button"
              onClick={() =>
                runWithSettingsGuard(() => {
                  setMobileContactsListOpen(true);
                  setActiveView("contact");
                })
              }
              aria-current={activeView === "contact" ? "page" : undefined}
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors",
                activeView === "contact"
                  ? "font-medium text-accent-fg"
                  : "text-fg-muted"
              )}
            >
              <span className="relative">
                <Users className="size-5" strokeWidth={1.75} aria-hidden="true" />
                {hasAnyPendingProposals && (
                  <span
                    className="absolute -right-1 -top-0.5 size-1.5 rounded-full bg-warning-fg"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span>联系人</span>
            </button>

            <button
              type="button"
              data-tour="nav-self"
              onClick={() => navigateTo({ view: "self" })}
              aria-current={activeView === "self" ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors",
                activeView === "self"
                  ? "font-medium text-accent-fg"
                  : "text-fg-muted"
              )}
            >
              <UserCircle2 className="size-5" strokeWidth={1.75} aria-hidden="true" />
              <span>我</span>
            </button>

            <button
              type="button"
              data-tour="sidebar-settings"
              onClick={() => {
                setSettingsMobileInDetail(false);
                navigateTo({ view: "settings" });
              }}
              aria-current={activeView === "settings" ? "page" : undefined}
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors",
                activeView === "settings"
                  ? "font-medium text-accent-fg"
                  : "text-fg-muted"
              )}
            >
              <span className="relative">
                <Settings2 className="size-5" strokeWidth={1.75} aria-hidden="true" />
                {health && !deepseekConfigured && (
                  <span
                    className="absolute -right-1 -top-0.5 size-1.5 rounded-full bg-warning-fg"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span>设置</span>
            </button>
          </div>
        </nav>
      )}

      {/* Global Toast */}
      {globalToast && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "fixed left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-md border border-line-strong bg-surface px-3.5 py-2 text-xs text-fg md:bottom-5 md:left-auto md:right-5 md:translate-x-0",
            showMobileBottomNav
              ? "bottom-[calc(env(safe-area-inset-bottom)+4.5rem)]"
              : "bottom-[calc(env(safe-area-inset-bottom)+1rem)]"
          )}
        >
          <CheckCircle2 className="size-3.5 shrink-0 text-success-fg" strokeWidth={1.75} aria-hidden="true" />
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
        reason={quickKeyReason}
        onClose={() => {
          setQuickKeyOpen(false);
          setQuickKeyReason(undefined);
        }}
        onConnected={async (msg) => {
          await refreshHealth();
          if (activeViewRef.current === "home") {
            await fetchOverview();
          }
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
        description="对方印象、聊天记录和参谋记录会一起删除，无法恢复。"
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
        title="有未保存的设置"
        description="离开后当前未保存的修改会丢失，确定离开？"
        confirmLabel="放弃并离开"
        tone="danger"
      />

      <OnboardingTour open={tourOpen} onClose={() => setTourOpen(false)} />

      {/* Anti-flash curtain on cold start while verifying lock config */}
      {!lockReady && appLocked && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[99] bg-canvas"
        />
      )}

      {/* Full-screen PIN App Lock Overlay */}
      <AppLockOverlay
        open={lockReady && appLocked}
        initialLockoutUntil={lockState?.lockoutUntil ?? 0}
        onUnlocked={() => setAppLocked(false)}
        onWorkspaceReset={() => void handleWorkspaceReset()}
      />
    </div>
  );
}
