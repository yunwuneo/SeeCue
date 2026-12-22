"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  UserCircle2,
  Plus,
  Sparkles,
  Brain,
  Database,
  Compass,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Settings2,
  ChevronRight,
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

export function AppShell() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [deepDivePolicy, setDeepDivePolicy] =
    useState<SocialMediaAnalysisSettings | null>(null);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [activeView, setActiveView] = useState<"self" | "contact" | "settings">("contact");
  const [returnView, setReturnView] = useState<"self" | "contact" | null>(null);
  const previousViewRef = useRef<"self" | "contact">("contact");
  const mainRef = useRef<HTMLElement | null>(null);
  const [settingsFocus, setSettingsFocus] = useState<SettingsSectionId | null>(null);
  const settingsDirtyRef = useRef(false);
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [contactTab, setContactTab] = useState<"workbench" | "profile" | "memory">("workbench");
  const [bundle, setBundle] = useState<ContactBundle | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(false);

  // New contact inline form
  const [creating, setCreating] = useState(false);
  const [newNickname, setNewNickname] = useState("");
  const [newStage, setNewStage] = useState<RelationshipStage>("initial");
  const [newGoal, setNewGoal] = useState("");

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
    setLoadingBundle(true);
    try {
      const res = await fetch(`/api/contacts/${contactId}`);
      if (!res.ok) return;
      const data = await res.json();
      setBundle(data);
    } finally {
      setLoadingBundle(false);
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

  const confirmLeaveSettings = useCallback(() => {
    if (activeViewRef.current === "settings" && settingsDirtyRef.current) {
      return window.confirm("有未保存的环境设置，确定离开？");
    }
    return true;
  }, []);

  const scrollMainIntoViewOnMobile = useCallback(() => {
    if (typeof window === "undefined" || window.innerWidth >= 768) return;
    const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    window.setTimeout(() => {
      mainRef.current?.scrollIntoView({ behavior, block: "start" });
    }, 30);
  }, []);

  const openSettingsView = useCallback(
    (section?: SettingsSectionId) => {
      if (activeViewRef.current !== "settings") {
        previousViewRef.current = activeViewRef.current;
        setReturnView(activeViewRef.current);
      }
      setSettingsFocus(section ?? null);
      setActiveView("settings");
      scrollMainIntoViewOnMobile();
    },
    [scrollMainIntoViewOnMobile]
  );

  const handleBackFromSettings = useCallback(() => {
    if (!confirmLeaveSettings()) return;
    setActiveView(previousViewRef.current);
    scrollMainIntoViewOnMobile();
  }, [confirmLeaveSettings, scrollMainIntoViewOnMobile]);

  const handleSettingsFocusHandled = useCallback(() => {
    setSettingsFocus(null);
  }, []);

  const handleSettingsDirtyChange = useCallback((dirty: boolean) => {
    settingsDirtyRef.current = dirty;
  }, []);

  useEffect(() => {
    void refreshHealth();
    fetchContacts();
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
      fetchBundle(selectedContactId);
    } else {
      setBundle(null);
    }
  }, [selectedContactId, fetchBundle]);

  const selectedContactIdRef = useRef<string | null>(selectedContactId);
  selectedContactIdRef.current = selectedContactId;

  const handleRefreshActive = useCallback(async () => {
    const targetId = selectedContactIdRef.current;
    await fetchContacts();
    if (targetId && selectedContactIdRef.current === targetId) {
      await fetchBundle(targetId);
    }
  }, [fetchContacts, fetchBundle]);

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNickname.trim()) return;
    const res = await fetch("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nickname: newNickname.trim(),
        relationshipStage: newStage,
        currentGoal: newGoal.trim() || undefined,
      }),
    });
    const data = await res.json();
    if (res.ok && data.contact) {
      setNewNickname("");
      setNewGoal("");
      setCreating(false);
      await fetchContacts();
      if (!confirmLeaveSettings()) return;
      setSelectedContactId(data.contact.id);
      setActiveView("contact");
      setContactTab("profile"); // Guide to cold-start first
      scrollMainIntoViewOnMobile();
    }
  };

  const handleUpdateStage = async (stage: RelationshipStage) => {
    if (!bundle) return;
    await fetch(`/api/contacts/${bundle.contact.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ relationshipStage: stage }),
    });
    await handleRefreshActive();
  };

  const handleDeleteContact = async (id: string) => {
    if (!confirm("确定删除该联系人及其所有画像、聊天记录与推演历史吗？")) return;
    await fetch(`/api/contacts/${id}`, { method: "DELETE" });
    setSelectedContactId(null);
    await fetchContacts();
  };

  const visionConfigured = Boolean(health?.ai?.visionConfigured);
  const deepseekConfigured = Boolean(health?.ai?.deepseekConfigured);

  return (
    <div className="flex min-h-screen flex-col md:h-screen md:flex-row md:overflow-hidden">
      {/* Left Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-white/10 bg-[#0e1118] md:w-72 md:overflow-y-auto md:border-b-0 md:border-r">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
          <div>
            <div className="flex items-center gap-2 text-base font-bold tracking-tight text-white">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              NewMeet
            </div>
            <div className="text-[11px] text-zinc-500">社交沙盘与沟通参谋 · Local CRM</div>
          </div>
          <button
            type="button"
            onClick={() => openSettingsView()}
            aria-current={activeView === "settings" ? "page" : undefined}
            aria-label={
              health && !health.ai.deepseekConfigured
                ? "环境与模型设置（未配置 API Key）"
                : "环境与模型设置"
            }
            title="环境与模型设置"
            className={`relative rounded-lg p-2 transition ${
              activeView === "settings"
                ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/40"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            <Settings2 className="h-4 w-4" />
            {health && !health.ai.deepseekConfigured && (
              <span
                className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-400"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        {/* Runtime Status Badges */}
        {health && (
          <button
            type="button"
            onClick={() => openSettingsView("deepseek")}
            className="group block w-full space-y-1.5 border-b border-white/10 px-4 py-3 text-left text-[11px] transition hover:bg-white/[0.03]"
            title="点击配置 DeepSeek 与多模态模型"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">DeepSeek 引擎</span>
              <span className="inline-flex items-center gap-1">
                {health.ai.deepseekConfigured ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" /> {health.ai.chatModel}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-400">
                    <AlertCircle className="h-3 w-3" /> 未配置 Key
                  </span>
                )}
                <ChevronRight className="h-3 w-3 text-zinc-600 opacity-0 transition group-hover:opacity-100" />
              </span>
            </span>
            <span className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">多模态看图</span>
              <span className="inline-flex items-center gap-1">
                {health.ai.visionConfigured ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" /> {health.ai.visionModel}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-400">
                    <AlertCircle className="h-3 w-3" /> 未配置 Key
                  </span>
                )}
                <ChevronRight className="h-3 w-3 text-zinc-600 opacity-0 transition group-hover:opacity-100" />
              </span>
            </span>
            {!health.ai.deepseekConfigured && (
              <span className="block pt-0.5 text-[11px] font-medium text-amber-300/90 group-hover:text-amber-200">
                填入 API Key 即可启用 →
              </span>
            )}
          </button>
        )}

        {/* Self-Profile Nav */}
        <div className="p-3">
          <button
            onClick={() => {
              if (!confirmLeaveSettings()) return;
              setActiveView("self");
              scrollMainIntoViewOnMobile();
            }}
            aria-current={activeView === "self" ? "page" : undefined}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
              activeView === "self"
                ? "bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-400/40"
                : "text-zinc-300 hover:bg-white/[0.05]"
            }`}
          >
            <UserCircle2 className="h-4 w-4 text-indigo-400" />
            自我体系（Self-Profile）
          </button>
        </div>

        {/* Contacts Section */}
        <div className="flex flex-1 flex-col overflow-hidden px-3 pb-4">
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              联系人档案 ({contacts.length})
            </span>
            <button
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2 py-1 text-[11px] text-zinc-200 hover:bg-indigo-500/30"
            >
              <Plus className="h-3 w-3" /> 新建
            </button>
          </div>

          {creating && (
            <form
              onSubmit={handleCreateContact}
              className="mb-3 space-y-2 rounded-xl border border-indigo-500/30 bg-[#12151e] p-3"
            >
              <input
                autoFocus
                value={newNickname}
                onChange={(e) => setNewNickname(e.target.value)}
                placeholder="对方昵称或代号"
                className="w-full rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-white focus:border-indigo-400/50 focus:outline-none"
              />
              <select
                value={newStage}
                onChange={(e) => setNewStage(e.target.value as RelationshipStage)}
                className="w-full rounded-lg border border-white/10 bg-[#0b0d12] px-2 py-1.5 text-xs text-zinc-200"
              >
                {RELATIONSHIP_STAGES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <input
                value={newGoal}
                onChange={(e) => setNewGoal(e.target.value)}
                placeholder="当前目标（可选，如自然破冰）"
                className="w-full rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-white focus:border-indigo-400/50 focus:outline-none"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded-lg px-2 py-1 text-[11px] text-zinc-400"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-500 px-3 py-1 text-[11px] font-medium text-white hover:bg-indigo-400"
                >
                  创建
                </button>
              </div>
            </form>
          )}

          <div className="max-h-56 flex-1 space-y-1 overflow-y-auto md:max-h-none">
            {contacts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 px-3 py-6 text-center text-xs text-zinc-500">
                点击右上角「+ 新建」添加第一个联系人
              </div>
            ) : (
              contacts.map((c) => {
                const selected = activeView === "contact" && selectedContactId === c.id;
                const stageLabel =
                  RELATIONSHIP_STAGES.find((s) => s.value === c.relationshipStage)?.label ||
                  c.relationshipStage;
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      if (!confirmLeaveSettings()) return;
                      setSelectedContactId(c.id);
                      setActiveView("contact");
                      scrollMainIntoViewOnMobile();
                    }}
                    aria-current={selected ? "page" : undefined}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                      selected
                        ? "bg-white/[0.09] text-white"
                        : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{c.nickname}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        {stageLabel} · {c.traitsCount || 0} 画像
                      </div>
                    </div>
                    {(c.pendingProposalsCount || 0) > 0 && (
                      <span
                        className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500/25 px-1.5 text-[10px] font-semibold text-amber-300"
                        title="有待确认的画像修正提案"
                      >
                        {c.pendingProposalsCount}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main ref={mainRef} className="flex-1 px-5 py-6 md:overflow-y-auto md:px-8">
        {activeView === "settings" && (
          <EnvSettingsView
            focusSection={settingsFocus}
            onFocusHandled={handleSettingsFocusHandled}
            onSaved={refreshHealth}
            onDirtyChange={handleSettingsDirtyChange}
            onBack={returnView ? handleBackFromSettings : undefined}
          />
        )}

        <div className={activeView === "self" ? "" : "hidden"}>
          <SelfProfileView
            deepDivePolicy={deepDivePolicy}
            visionConfigured={visionConfigured}
            onSelectContact={(id) => {
              setSelectedContactId(id);
              setActiveView("contact");
              setContactTab("profile");
              scrollMainIntoViewOnMobile();
            }}
          />
        </div>

        <div className={activeView === "contact" ? "" : "hidden"}>
          {!selectedContactId ? (
            <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-24 text-center">
              <Sparkles className="h-10 w-10 text-indigo-400/80" />
              <h1 className="mt-4 text-xl font-semibold text-white">
                欢迎来到 NewMeet 社交参谋台
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                推荐上手顺序：
                <span className="text-amber-300">前置步骤 配置 AI 引擎</span>
                {" "}→ ① 在左侧完善「自我体系（Self-Profile）」→ ② 新建联系人并导入社媒冷启动信息 → ③ 开始三模式推演并在聊完后持续归档复盘。
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                {!health?.ai.deepseekConfigured && (
                  <button
                    type="button"
                    onClick={() => openSettingsView("deepseek")}
                    className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-4 py-2 text-sm font-medium text-amber-200 transition hover:bg-amber-500/20"
                  >
                    前置：配置 AI 引擎
                  </button>
                )}
                <button
                  onClick={() => setActiveView("self")}
                  className="rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-4 py-2 text-sm font-medium text-indigo-200 hover:bg-indigo-500/25"
                >
                  先配置自我体系
                </button>
                <button
                  onClick={() => setCreating(true)}
                  className="rounded-xl bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400"
                >
                  + 新建联系人
                </button>
              </div>
            </div>
          ) : loadingBundle && !bundle ? (
            <div className="flex h-64 items-center justify-center text-sm text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />
              加载联系人上下文...
            </div>
          ) : bundle ? (
            <div className="mx-auto max-w-6xl space-y-6 pb-16">
              {/* Contact Top Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-xl font-bold text-white">{bundle.contact.nickname}</h1>
                  <select
                    value={bundle.contact.relationshipStage}
                    onChange={(e) => handleUpdateStage(e.target.value as RelationshipStage)}
                    className="rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-200 focus:outline-none"
                  >
                    {RELATIONSHIP_STAGES.map((s) => (
                      <option key={s.value} value={s.value} className="bg-[#12151e] text-white">
                        关系阶段：{s.label}
                      </option>
                    ))}
                  </select>
                  {bundle.contact.currentGoal && (
                    <span className="text-xs text-zinc-400">
                      目标：{bundle.contact.currentGoal}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleDeleteContact(bundle.contact.id)}
                    className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400"
                    title="删除联系人"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* 3 Core Workspace Tabs */}
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setContactTab("workbench")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
                    contactTab === "workbench"
                      ? "bg-indigo-500 text-white"
                      : "bg-[#12151e] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Compass className="h-4 w-4" />
                  推演参谋台
                </button>
                <button
                  onClick={() => setContactTab("profile")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
                    contactTab === "profile"
                      ? "bg-indigo-500 text-white"
                      : "bg-[#12151e] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Brain className="h-4 w-4" />
                  对方画像 & 冷启动
                  {bundle.proposals.length > 0 && (
                    <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-black">
                      {bundle.proposals.length}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setContactTab("memory")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
                    contactTab === "memory"
                      ? "bg-indigo-500 text-white"
                      : "bg-[#12151e] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Database className="h-4 w-4" />
                  长期记忆 & 归档闭环 ({bundle.facts.length + bundle.lessons.length})
                </button>
              </div>

              {/* Tab Views */}
              {contactTab === "workbench" && (
                <SimulationWorkbench
                  contact={bundle.contact}
                  simulations={bundle.simulations}
                  visionConfigured={visionConfigured}
                  deepseekConfigured={deepseekConfigured}
                  onRefresh={handleRefreshActive}
                />
              )}
              {contactTab === "profile" && (
                <ContactProfileView
                  key={bundle.contact.id}
                  contact={bundle.contact}
                  traits={bundle.traits}
                  proposals={bundle.proposals}
                  socialSnapshots={bundle.socialSnapshots || []}
                  deepDivePolicy={deepDivePolicy}
                  visionConfigured={visionConfigured}
                  deepseekConfigured={deepseekConfigured}
                  onRefresh={handleRefreshActive}
                  onSelectContact={setSelectedContactId}
                  onSelectSelf={() => {
                    setActiveView("self");
                    scrollMainIntoViewOnMobile();
                  }}
                />
              )}
              {contactTab === "memory" && (
                <ContactMemoryView
                  contact={bundle.contact}
                  sessions={bundle.sessions}
                  facts={bundle.facts}
                  lessons={bundle.lessons}
                  visionConfigured={visionConfigured}
                  deepseekConfigured={deepseekConfigured}
                  onRefresh={handleRefreshActive}
                />
              )}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
