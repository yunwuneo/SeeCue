"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  Compass,
  LayoutGrid,
  Loader2,
  Menu,
  Monitor,
  Moon,
  Plus,
  Settings2,
  Shield,
  Sun,
  Trash2,
  UserCircle2,
  type LucideIcon,
} from "lucide-react";
import {
  RELATIONSHIP_STAGES,
  type AppSettingsSnapshot,
  type ContactBundle,
  type ContactRecord,
  type RelationshipStage,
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
} from "@/lib/app-nav";
import {
  APP_SETTINGS_UPDATED_EVENT,
  OPEN_SETTINGS_EVENT,
  type OpenSettingsEventDetail,
  type SettingsSectionId,
} from "@/lib/settings-nav";
import { cn } from "@/lib/cn";
import { shouldAutoStartOnboarding } from "@/lib/onboarding";
import { type ThemeMode } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";
import type { GuideActionLink } from "@/content/user-guide";
import {
  ActionMenu,
  Button,
  ConfirmModal,
  Drawer,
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
import { HomeOverviewView } from "./home/HomeOverviewView";
import { GuideView } from "./guide/GuideView";
import { AboutView } from "./about/AboutView";
import { OnboardingTour } from "./onboarding/OnboardingTour";

interface HealthInfo {
  ok: boolean;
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
  onCycleTheme: () => void;
  onNavigate: (detail: NavigateDetail) => void;
  onOpenNewContact: () => void;
  onReplayTour: () => void;
  showHeaderClose?: boolean;
}

function SidebarContent({
  health,
  contacts,
  activeView,
  selectedContactId,
  themeIcon,
  themeLabel,
  onCycleTheme,
  onNavigate,
  onOpenNewContact,
  onReplayTour,
  showHeaderClose = false,
}: SidebarContentProps) {
  const aiStatus = health?.ai;
  const statusLabel = !aiStatus
    ? ""
    : !aiStatus.deepseekConfigured
      ? "AI 未配置"
      : !aiStatus.visionConfigured
        ? "看图未配置"
        : "AI 就绪";
  const statusDotClass = !aiStatus
    ? "bg-fg-subtle"
    : !aiStatus.deepseekConfigured || !aiStatus.visionConfigured
      ? "bg-warning-fg"
      : "bg-success-fg";
  const statusTitle = aiStatus
    ? `对话：${aiStatus.chatModel} · 推理：${aiStatus.reasonerModel} · 看图：${aiStatus.visionModel}`
    : "模型配置";

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!showHeaderClose && (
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
                  ? "设置（未配置 AI 密钥）"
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
      )}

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
                    <div className="truncate text-[13px] font-medium leading-tight">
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
          onClick={() =>
            onNavigate({ view: "settings", settingsSection: "deepseek" })
          }
          title={statusTitle}
          className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
        >
          <span
            className={cn("size-1.5 shrink-0 rounded-full", statusDotClass)}
            aria-hidden="true"
          />
          <span className="truncate">{statusLabel || "检查模型状态"}</span>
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
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [activeView, setActiveView] = useState<AppView>("home");
  const [returnView, setReturnView] = useState<Exclude<AppView, "settings">>("home");
  const previousViewRef = useRef<Exclude<AppView, "settings">>("home");
  const [settingsFocus, setSettingsFocus] = useState<SettingsSectionId | null>(null);
  const settingsDirtyRef = useRef(false);
  const activeViewRef = useRef<AppView>(activeView);
  activeViewRef.current = activeView;
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const selectedContactIdRef = useRef<string | null>(selectedContactId);
  selectedContactIdRef.current = selectedContactId;
  const [contactTab, setContactTab] = useState<ContactTabKey>("workbench");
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

  // Guard against re-entering our own NAVIGATE_EVENT listener
  const dispatchingNavEventRef = useRef(false);

  // Modals & Mobile Drawer
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavOpenRef = useRef(mobileNavOpen);
  mobileNavOpenRef.current = mobileNavOpen;
  const [newContactOpen, setNewContactOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ContactRecord | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const pendingLeaveActionRef = useRef<(() => void) | null>(null);

  const fetchContacts = useCallback(async (): Promise<ContactRecord[]> => {
    const res = await fetch("/api/contacts");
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
      const res = await fetch("/api/overview", { cache: "no-store" });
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
      const res = await fetch(`/api/contacts/${contactId}`);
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

  const refreshHealth = useCallback(async () => {
    try {
      const [healthRes, appRes] = await Promise.all([
        fetch("/api/health", { cache: "no-store" }),
        fetch("/api/settings/app", { cache: "no-store" }),
      ]);
      if (healthRes.ok) {
        const data = await healthRes.json();
        setHealth(data);
      }
      if (appRes.ok) {
        const appData = (await appRes.json()) as AppSettingsSnapshot;
        setDeepDivePolicy(appData.socialMediaAnalysis);
      }
    } catch {
      // ignore transient health poll errors
    }
  }, []);

  const refreshAppSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/app", { cache: "no-store" });
      if (!res.ok) return;
      const appData = (await res.json()) as AppSettingsSnapshot;
      setDeepDivePolicy(appData.socialMediaAnalysis);
    } catch {
      // ignore transient poll errors
    }
  }, []);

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
    setSettingsFocus(section ?? null);
    setActiveView("settings");
    setMobileNavOpen(false);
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
          setActiveView("self");
        } else if (detail.view === "guide") {
          pendingOpenProposalsRef.current = null;
          setGuideSectionId(detail.guideSection ?? null);
          setActiveView("guide");
        } else if (detail.view === "about") {
          pendingOpenProposalsRef.current = null;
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
          }
          if (detail.contactTab) {
            setContactTab(detail.contactTab);
          }
          setActiveView("contact");
        }

        setMobileNavOpen(false);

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
    navigateTo({ view: previousViewRef.current });
  }, [navigateTo]);

  const handleReplayTour = useCallback(() => {
    runWithSettingsGuard(() => {
      autoTourCheckedRef.current = true;
      pendingOpenProposalsRef.current = null;
      setMobileNavOpen(false);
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

  useEffect(() => {
    void refreshHealth();
    void fetchContacts();
  }, [refreshHealth, fetchContacts]);

  // Fetch overview on initial mount and whenever returning to home
  useEffect(() => {
    if (activeView === "home") {
      void fetchOverview();
    }
  }, [activeView, fetchOverview]);

  // Only fetch contact bundle when contact view is active and a contact is selected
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

  // Global navigation & settings event listeners
  useEffect(() => {
    const handleOpenSettings = (event: Event) => {
      const custom = event as CustomEvent<OpenSettingsEventDetail>;
      const section = custom.detail?.section ?? undefined;
      openSettingsView(section);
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
    window.addEventListener(APP_SETTINGS_UPDATED_EVENT, handleAppSettings);
    window.addEventListener(NAVIGATE_EVENT, handleNavigate);
    window.addEventListener(START_TOUR_EVENT, handleStartTour);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
      window.removeEventListener(APP_SETTINGS_UPDATED_EVENT, handleAppSettings);
      window.removeEventListener(NAVIGATE_EVENT, handleNavigate);
      window.removeEventListener(START_TOUR_EVENT, handleStartTour);
    };
  }, [openSettingsView, refreshAppSettings, navigateTo, handleReplayTour]);

  // Auto-start onboarding tour once on first visit when home is ready
  useEffect(() => {
    if (
      autoTourCheckedRef.current ||
      !overviewInitialized ||
      overviewLoading ||
      activeView !== "home" ||
      mobileNavOpen ||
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
        mobileNavOpenRef.current ||
        settingsDirtyRef.current ||
        !shouldAutoStartOnboarding()
      ) {
        return;
      }
      autoTourCheckedRef.current = true;
      setTourOpen(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [overviewInitialized, overviewLoading, activeView, mobileNavOpen]);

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

  // Trigger proposals drawer after ContactProfileView has mounted with the target contact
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
    await fetch(`/api/contacts/${activeBundle.contact.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ relationshipStage: stage }),
    });
    await handleRefreshActive();
  };

  const handleConfirmDeleteContact = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    const res = await fetch(`/api/contacts/${id}`, { method: "DELETE" });
    if (!res.ok) return;
    setDeleteTarget(null);
    if (selectedContactIdRef.current === id) {
      setSelectedContactId(null);
      setBundle(null);
      setBundleError(null);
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
    onCycleTheme: handleCycleTheme,
    onNavigate: navigateTo,
    onOpenNewContact: () => {
      setMobileNavOpen(false);
      setNewContactOpen(true);
    },
    onReplayTour: handleReplayTour,
  };

  return (
    <div className="flex h-screen supports-[height:100dvh]:h-dvh w-screen overflow-hidden bg-canvas text-fg">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-surface md:flex">
        <SidebarContent {...sidebarProps} />
      </aside>

      {/* Mobile Navigation Drawer */}
      <Drawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        title="NewMeet"
        side="left"
        width="sm"
        headerActions={
          <div className="flex items-center gap-0.5">
            <IconButton
              icon={themeIcon}
              label={themeLabel}
              size="sm"
              data-tour="sidebar-theme"
              onClick={handleCycleTheme}
            />
            <IconButton
              icon={Settings2}
              label={
                health && !health.ai.deepseekConfigured
                  ? "设置（未配置 AI 密钥）"
                  : "设置"
              }
              size="sm"
              data-tour="sidebar-settings"
              active={activeView === "settings"}
              dot={health && !health.ai.deepseekConfigured ? "amber" : null}
              onClick={() => navigateTo({ view: "settings" })}
            />
          </div>
        }
      >
        <div className="-mx-4 -my-4 flex h-[calc(100%+2rem)] flex-col">
          <SidebarContent {...sidebarProps} showHeaderClose />
        </div>
      </Drawer>

      {/* Main Workspace */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Conditional views: home, guide, about, settings */}
        {activeView === "home" && (
          <HomeOverviewView
            overview={overview}
            loading={overviewLoading}
            error={overviewError}
            onRefresh={() => void fetchOverview()}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            onCreateContact={() => {
              setMobileNavOpen(false);
              setNewContactOpen(true);
            }}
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
            onOpenMobileNav={() => setMobileNavOpen(true)}
            onReplayTour={handleReplayTour}
            onNavigateAction={handleGuideAction}
          />
        )}

        {activeView === "about" && (
          <AboutView
            initialTab={aboutTab}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            onOpenGuide={() => navigateTo({ view: "guide" })}
            onReplayTour={handleReplayTour}
            onOpenSettings={(section) =>
              navigateTo({ view: "settings", settingsSection: section })
            }
          />
        )}

        {activeView === "settings" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:hidden">
              <IconButton
                icon={Menu}
                label="打开导航"
                onClick={() => setMobileNavOpen(true)}
              />
              <span className="truncate text-sm font-medium text-fg">设置</span>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <EnvSettingsView
                focusSection={settingsFocus}
                onFocusHandled={handleSettingsFocusHandled}
                onSaved={refreshHealth}
                onDirtyChange={handleSettingsDirtyChange}
                onBack={returnView ? handleBackFromSettings : undefined}
              />
            </div>
          </div>
        )}

        {/* Keep-alive views: self & contact */}
        <div
          className={
            activeView === "self"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:hidden">
            <IconButton
              icon={Menu}
              label="打开导航"
              onClick={() => setMobileNavOpen(true)}
            />
            <span className="truncate text-sm font-medium text-fg">我的风格</span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <SelfProfileView
              isVisible={activeView === "self"}
              deepDivePolicy={deepDivePolicy}
              visionConfigured={visionConfigured}
              onSelectContact={(id) =>
                navigateTo({ view: "contact", contactId: id, contactTab: "profile" })
              }
            />
          </div>
        </div>

        <div
          className={
            activeView === "contact"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          {!selectedContactId ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:hidden">
                <IconButton
                  icon={Menu}
                  label="打开导航"
                  onClick={() => setMobileNavOpen(true)}
                />
                <span className="truncate text-sm font-medium text-fg">NewMeet</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
                <h1 className="text-base font-medium text-fg-secondary">还没有联系人</h1>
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
                    设置我的风格
                  </Button>
                  {health && !deepseekConfigured && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        navigateTo({ view: "settings", settingsSection: "deepseek" })
                      }
                    >
                      先配置 AI
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : !activeBundle && !bundleError ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:hidden">
                <IconButton
                  icon={Menu}
                  label="打开导航"
                  onClick={() => setMobileNavOpen(true)}
                />
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-[13px] text-fg-subtle">
                <Loader2
                  className="size-4 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>加载中</span>
              </div>
            </div>
          ) : !activeBundle && bundleError && selectedContactId ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:hidden">
                <IconButton
                  icon={Menu}
                  label="打开导航"
                  onClick={() => setMobileNavOpen(true)}
                />
                <span className="truncate text-sm font-medium text-fg">NewMeet</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <p className="text-sm text-fg-secondary">联系人数据加载失败</p>
                {bundleError && bundleError !== "联系人数据加载失败" && (
                  <p className="max-w-sm text-xs text-fg-subtle">{bundleError}</p>
                )}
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
              {/* Merged Single-Row Contact Header */}
              <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-4 md:px-5">
                <div className="flex min-w-0 items-center gap-2">
                  <IconButton
                    icon={Menu}
                    label="打开导航"
                    className="md:hidden"
                    onClick={() => setMobileNavOpen(true)}
                  />
                  <h1 className="truncate text-base font-medium text-fg">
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
                    <span className="hidden max-w-[200px] truncate text-xs text-fg-subtle xl:inline">
                      · 目标：{activeBundle.contact.currentGoal}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-3">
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
                        key: "delete",
                        label: "删除联系人",
                        icon: Trash2,
                        tone: "danger",
                        onSelect: () => setDeleteTarget(activeBundle.contact),
                      },
                    ]}
                  />
                </div>
              </header>

              {/* Mobile Contact Tabs */}
              <div className="shrink-0 overflow-x-auto border-b border-line px-4 sm:hidden">
                <UnderlineTabs
                  ariaLabel="联系人工作区"
                  value={contactTab}
                  onChange={setContactTab}
                  items={tabItems}
                  size="sm"
                />
              </div>

              {/* Active Tab Container (keep-alive via hidden) */}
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
      </main>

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
    </div>
  );
}
