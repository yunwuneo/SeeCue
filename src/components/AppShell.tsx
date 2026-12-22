"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Loader2,
  Menu,
  Plus,
  Settings2,
  Trash2,
  UserCircle2,
} from "lucide-react";
import {
  RELATIONSHIP_STAGES,
  type AppSettingsSnapshot,
  type ContactBundle,
  type ContactRecord,
  type RelationshipStage,
  type SocialMediaAnalysisSettings,
} from "@/types/domain";
import {
  APP_SETTINGS_UPDATED_EVENT,
  OPEN_SETTINGS_EVENT,
  type OpenSettingsEventDetail,
  type SettingsSectionId,
} from "@/lib/settings-nav";
import { cn } from "@/lib/cn";
import {
  ActionMenu,
  Button,
  ConfirmModal,
  Drawer,
  IconButton,
  UnderlineTabs,
  type TabItem,
} from "./ui";
import { NewContactModal } from "./NewContactModal";
import { SelfProfileView } from "./SelfProfileView";
import { SimulationWorkbench } from "./SimulationWorkbench";
import { ContactProfileView } from "./ContactProfileView";
import { ContactMemoryView } from "./ContactMemoryView";
import { EnvSettingsView } from "./settings/EnvSettingsView";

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

type ContactTabKey = "workbench" | "profile" | "memory";

interface SidebarContentProps {
  health: HealthInfo | null;
  contacts: ContactRecord[];
  activeView: "self" | "contact" | "settings";
  selectedContactId: string | null;
  onOpenSettings: (section?: SettingsSectionId) => void;
  onSelectSelf: () => void;
  onOpenNewContact: () => void;
  onSelectContact: (id: string) => void;
  showHeaderClose?: boolean;
}

function SidebarContent({
  health,
  contacts,
  activeView,
  selectedContactId,
  onOpenSettings,
  onSelectSelf,
  onOpenNewContact,
  onSelectContact,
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
    ? "bg-zinc-600"
    : !aiStatus.deepseekConfigured || !aiStatus.visionConfigured
      ? "bg-amber-400"
      : "bg-zinc-600";
  const statusTitle = aiStatus
    ? `对话：${aiStatus.chatModel} · 推理：${aiStatus.reasonerModel} · 看图：${aiStatus.visionModel}`
    : "模型配置";

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!showHeaderClose && (
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
          <span className="text-sm font-semibold tracking-tight text-zinc-100">
            NewMeet
          </span>
          <IconButton
            icon={Settings2}
            label={
              aiStatus && !aiStatus.deepseekConfigured
                ? "设置（未配置 API Key）"
                : "设置"
            }
            active={activeView === "settings"}
            dot={aiStatus && !aiStatus.deepseekConfigured ? "amber" : null}
            aria-current={activeView === "settings" ? "page" : undefined}
            onClick={() => onOpenSettings()}
          />
        </div>
      )}

      <div className="shrink-0 px-2 pt-2.5 pb-1">
        <button
          type="button"
          onClick={onSelectSelf}
          aria-current={activeView === "self" ? "page" : undefined}
          className={cn(
            "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
            activeView === "self"
              ? "bg-white/[0.06] font-medium text-zinc-100"
              : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
          )}
        >
          <UserCircle2 className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">我的风格</span>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col pt-3">
        <div className="flex shrink-0 items-center justify-between px-4 pb-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-zinc-500">联系人</span>
            <span className="text-[11px] tabular-nums text-zinc-500">
              {contacts.length}
            </span>
          </div>
          <IconButton
            icon={Plus}
            label="新建联系人"
            size="sm"
            onClick={onOpenNewContact}
          />
        </div>

        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-1">
          {contacts.length === 0 ? (
            <p className="px-2.5 py-6 text-center text-xs text-zinc-600">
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
                  onClick={() => onSelectContact(c.id)}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                    selected
                      ? "bg-white/[0.06] text-zinc-100"
                      : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium leading-tight">
                      {c.nickname}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-zinc-500">
                      {stageLabel}
                    </div>
                  </div>
                  {pendingCount > 0 && (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-amber-300"
                      title="有待确认的印象变化"
                    >
                      <span className="size-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-line px-3 py-2.5">
        <button
          type="button"
          onClick={() => onOpenSettings("deepseek")}
          title={statusTitle}
          className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
        >
          <span className={cn("size-1.5 shrink-0 rounded-full", statusDotClass)} aria-hidden="true" />
          <span className="truncate">{statusLabel || "检查模型状态"}</span>
        </button>
      </div>
    </div>
  );
}

export function AppShell() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [deepDivePolicy, setDeepDivePolicy] =
    useState<SocialMediaAnalysisSettings | null>(null);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [activeView, setActiveView] = useState<"self" | "contact" | "settings">("contact");
  const [returnView, setReturnView] = useState<"self" | "contact" | null>(null);
  const previousViewRef = useRef<"self" | "contact">("contact");
  const [settingsFocus, setSettingsFocus] = useState<SettingsSectionId | null>(null);
  const settingsDirtyRef = useRef(false);
  const activeViewRef = useRef(activeView);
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

  // Modals & Mobile Drawer
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [newContactOpen, setNewContactOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ContactRecord | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const pendingLeaveActionRef = useRef<(() => void) | null>(null);

  const fetchContacts = useCallback(async () => {
    const res = await fetch("/api/contacts");
    const data = await res.json();
    const list: ContactRecord[] = data.contacts || [];
    setContacts(list);
    setSelectedContactId((prev) => {
      if (prev && list.some((c) => c.id === prev)) return prev;
      return list[0]?.id || null;
    });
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
    setSettingsFocus(section ?? null);
    setActiveView("settings");
    setMobileNavOpen(false);
  }, []);

  const handleBackFromSettings = useCallback(() => {
    runWithSettingsGuard(() => {
      setActiveView(previousViewRef.current);
    });
  }, [runWithSettingsGuard]);

  const handleSettingsFocusHandled = useCallback(() => {
    setSettingsFocus(null);
  }, []);

  const handleSettingsDirtyChange = useCallback((dirty: boolean) => {
    settingsDirtyRef.current = dirty;
  }, []);

  useEffect(() => {
    void refreshHealth();
    void fetchContacts();
  }, [refreshHealth, fetchContacts]);

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<OpenSettingsEventDetail>;
      const section = custom.detail?.section ?? undefined;
      openSettingsView(section);
    };
    const appSettingsHandler = () => {
      void refreshAppSettings();
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, handler);
    window.addEventListener(APP_SETTINGS_UPDATED_EVENT, appSettingsHandler);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, handler);
      window.removeEventListener(APP_SETTINGS_UPDATED_EVENT, appSettingsHandler);
    };
  }, [openSettingsView, refreshAppSettings]);

  useEffect(() => {
    if (selectedContactId) {
      void fetchBundle(selectedContactId);
    } else {
      bundleReqSeqRef.current += 1;
      setLoadingBundle(false);
      setBundle(null);
      setBundleError(null);
    }
  }, [selectedContactId, fetchBundle]);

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
      runWithSettingsGuard(() => {
        setSelectedContactId(contact.id);
        setActiveView("contact");
        setContactTab("profile");
        setMobileNavOpen(false);
      });
    },
    [fetchContacts, runWithSettingsGuard]
  );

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
    await fetchContacts();
  };

  const handleOpenProposals = useCallback(() => {
    setContactTab("profile");
    setOpenProposalsSignal((n) => n + 1);
  }, []);

  const handleSelectSelf = useCallback(() => {
    runWithSettingsGuard(() => {
      setActiveView("self");
      setMobileNavOpen(false);
    });
  }, [runWithSettingsGuard]);

  const handleSelectContact = useCallback(
    (id: string) => {
      runWithSettingsGuard(() => {
        setSelectedContactId(id);
        setActiveView("contact");
        setMobileNavOpen(false);
      });
    },
    [runWithSettingsGuard]
  );

  const visionConfigured = Boolean(health?.ai?.visionConfigured);
  const deepseekConfigured = Boolean(health?.ai?.deepseekConfigured);
  const activeBundle =
    bundle && selectedContactId && bundle.contact.id === selectedContactId
      ? bundle
      : null;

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
    onOpenSettings: openSettingsView,
    onSelectSelf: handleSelectSelf,
    onOpenNewContact: () => {
      setMobileNavOpen(false);
      setNewContactOpen(true);
    },
    onSelectContact: handleSelectContact,
  };

  return (
    <div className="flex h-screen supports-[height:100dvh]:h-dvh w-screen overflow-hidden bg-canvas text-zinc-100">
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
          <IconButton
            icon={Settings2}
            label="设置"
            size="sm"
            active={activeView === "settings"}
            dot={health && !health.ai.deepseekConfigured ? "amber" : null}
            onClick={() => openSettingsView()}
          />
        }
      >
        <div className="-mx-4 -my-4 flex h-[calc(100%+2rem)] flex-col">
          <SidebarContent {...sidebarProps} showHeaderClose />
        </div>
      </Drawer>

      {/* Main Workspace */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {activeView === "settings" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:hidden">
              <IconButton
                icon={Menu}
                label="打开导航"
                onClick={() => setMobileNavOpen(true)}
              />
              <span className="truncate text-sm font-medium text-zinc-100">设置</span>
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
            <span className="truncate text-sm font-medium text-zinc-100">我的风格</span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <SelfProfileView
              isVisible={activeView === "self"}
              deepDivePolicy={deepDivePolicy}
              visionConfigured={visionConfigured}
              onSelectContact={(id) => {
                setSelectedContactId(id);
                setActiveView("contact");
                setContactTab("profile");
              }}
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
                <span className="truncate text-sm font-medium text-zinc-100">NewMeet</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
                <h1 className="text-base font-medium text-zinc-200">还没有联系人</h1>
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
                    onClick={() => setActiveView("self")}
                  >
                    设置我的风格
                  </Button>
                  {health && !deepseekConfigured && (
                    <Button
                      variant="ghost"
                      onClick={() => openSettingsView("deepseek")}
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
              <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-[13px] text-zinc-500">
                <Loader2 className="size-4 motion-safe:animate-spin" strokeWidth={1.75} aria-hidden="true" />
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
                <span className="truncate text-sm font-medium text-zinc-100">NewMeet</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <p className="text-sm text-zinc-300">联系人数据加载失败</p>
                {bundleError && bundleError !== "联系人数据加载失败" && (
                  <p className="max-w-sm text-xs text-zinc-500">{bundleError}</p>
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
                  <h1 className="truncate text-base font-medium text-zinc-100">
                    {activeBundle.contact.nickname}
                  </h1>
                  <div className="relative inline-flex shrink-0 items-center">
                    <select
                      aria-label="关系阶段"
                      value={activeBundle.contact.relationshipStage}
                      onChange={(e) =>
                        void handleUpdateStage(e.target.value as RelationshipStage)
                      }
                      className="h-7 cursor-pointer appearance-none rounded-md border border-transparent bg-transparent pl-2 pr-6 text-xs text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-200 focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
                    >
                      {RELATIONSHIP_STAGES.map((s) => (
                        <option
                          key={s.value}
                          value={s.value}
                          className="bg-surface text-zinc-100"
                        >
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-1.5 size-3.5 text-zinc-500"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </div>
                  {activeBundle.contact.currentGoal && (
                    <span className="hidden max-w-[200px] truncate text-xs text-zinc-500 xl:inline">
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
                    onSelectContact={setSelectedContactId}
                    onSelectSelf={() => setActiveView("self")}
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

      {/* Modals */}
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
    </div>
  );
}
