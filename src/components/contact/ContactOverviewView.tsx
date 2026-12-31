"use client";

import { useMemo } from "react";
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  Eye,
  History,
  MessageCircleMore,
  PencilLine,
  Reply,
  RotateCcw,
  ScanSearch,
  Target,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import type { RelationDrawerTab } from "@/lib/app-nav";
import { cn } from "@/lib/cn";
import { groupSimulationsByThread } from "@/lib/simulation-utils";
import { SOCIAL_PLATFORM_META } from "@/lib/social/url-client";
import {
  RELATIONSHIP_STAGES,
  type ConfidenceLevel,
  type ContactBundle,
  type ContactRecord,
  type ContactTraitRecord,
  type RelationshipStage,
  type SimulationMode,
} from "@/types/domain";
import { formatRelativeTime } from "@/components/agent/shared";
import { ActionMenu, Button } from "@/components/ui";
import {
  getContactAvatarTone,
  getContactInitial,
  getSimulationSummary,
  MODE_LABEL,
} from "@/components/workbench/types";

export interface ContactOverviewViewProps {
  contactSummary: ContactRecord | null;
  bundle: ContactBundle | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onBackToContacts: () => void;
  onOpenWorkspace: (mode: SimulationMode, simId?: string | null) => void;
  onOpenRelationDrawer: (tab: RelationDrawerTab) => void;
  onOpenProposals: () => void;
  onOpenSocialCollector: () => void;
  onOpenChatImport: () => void;
  onAskAgent: () => void;
  onUpdateStage: (stage: RelationshipStage) => Promise<void>;
  onEditContact: () => void;
  onDeleteContact: () => void;
}

const CONFIDENCE_RANK: Record<ConfidenceLevel, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function sortTraitsByStrength(list: ContactTraitRecord[]): ContactTraitRecord[] {
  return [...list].sort((a, b) => {
    const statusScore = (t: ContactTraitRecord) => (t.status === "verified" ? 1 : 0);
    if (statusScore(b) !== statusScore(a)) {
      return statusScore(b) - statusScore(a);
    }
    if (CONFIDENCE_RANK[b.confidence] !== CONFIDENCE_RANK[a.confidence]) {
      return CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence];
    }
    return b.updatedAt - a.updatedAt;
  });
}

interface PitfallPreviewItem {
  id: string;
  text: string;
  source: "fact" | "trait" | "lesson";
  traitId?: string;
}

export function ContactOverviewView({
  contactSummary,
  bundle,
  loading,
  error,
  onRetry,
  onBackToContacts,
  onOpenWorkspace,
  onOpenRelationDrawer,
  onOpenProposals,
  onOpenSocialCollector,
  onOpenChatImport,
  onAskAgent,
  onUpdateStage,
  onEditContact,
  onDeleteContact,
}: ContactOverviewViewProps) {
  const contact = bundle?.contact ?? contactSummary;
  const proposals = bundle?.proposals ?? [];
  const proposalsCount = bundle
    ? proposals.length
    : (contactSummary?.pendingProposalsCount ?? 0);

  const activeTraits = useMemo(() => {
    if (!bundle) return [];
    return bundle.traits.filter(
      (t) => t.status === "verified" || t.status === "hypothesis"
    );
  }, [bundle]);

  const hasVerifiedTraits = useMemo(
    () => activeTraits.some((t) => t.status === "verified"),
    [activeTraits]
  );
  const hasHypothesisTraits = useMemo(
    () => activeTraits.some((t) => t.status === "hypothesis"),
    [activeTraits]
  );

  const memoryCount = useMemo(() => {
    if (!bundle) return 0;
    const activeFactsCount = bundle.facts.filter((f) => f.isActive).length;
    return activeFactsCount + bundle.lessons.length + bundle.sessions.length;
  }, [bundle]);

  const socialSnapshots = bundle?.socialSnapshots ?? [];
  const simulations = bundle?.simulations ?? [];
  const sessions = bundle?.sessions ?? [];

  const isCompletelyEmpty = Boolean(
    bundle &&
      activeTraits.length === 0 &&
      memoryCount === 0 &&
      socialSnapshots.length === 0 &&
      simulations.length === 0
  );

  const {
    visiblePitfalls,
    extraPitfallsCount,
    extraPitfallsTab,
    previewTraits,
    hasMoreTraits,
  } =
    useMemo(() => {
      if (!bundle) {
        return {
          visiblePitfalls: [] as PitfallPreviewItem[],
          extraPitfallsCount: 0,
          extraPitfallsTab: "memory" as RelationDrawerTab,
          previewTraits: [] as ContactTraitRecord[],
          hasMoreTraits: false,
        };
      }

      const tabooFacts: PitfallPreviewItem[] = bundle.facts
        .filter((f) => f.category === "taboo" && f.isActive)
        .sort((a, b) => b.importance - a.importance || b.createdAt - a.createdAt)
        .map((f) => ({
          id: `fact-${f.id}`,
          text: f.factText,
          source: "fact",
        }));

      const boundaryTraits: PitfallPreviewItem[] = sortTraitsByStrength(
        bundle.traits.filter(
          (t) =>
            t.category === "boundary" &&
            t.status !== "contradicted" &&
            t.status !== "archived"
        )
      ).map((t) => ({
        id: `trait-${t.id}`,
        text: `${t.traitKey}：${t.traitValue}`,
        source: "trait",
        traitId: t.id,
      }));

      const negativeLessons: PitfallPreviewItem[] = bundle.lessons
        .filter((l) => l.polarity === "negative")
        .sort(
          (a, b) => b.evidenceCount - a.evidenceCount || b.createdAt - a.createdAt
        )
        .map((l) => ({
          id: `lesson-${l.id}`,
          text: l.actionableRule || l.triggerAction,
          source: "lesson",
        }));

      const allPitfalls = [...tabooFacts, ...boundaryTraits, ...negativeLessons];
      const shown = allPitfalls.slice(0, 2);
      const remaining = allPitfalls.slice(2);
      const shownBoundaryTraitIds = new Set(
        shown.map((item) => item.traitId).filter((id): id is string => Boolean(id))
      );

      const candidateTraits = sortTraitsByStrength(
        activeTraits.filter((t) => !shownBoundaryTraitIds.has(t.id))
      );

      const extraTab: RelationDrawerTab = remaining.some(
        (item) => item.source === "fact" || item.source === "lesson"
      )
        ? "memory"
        : "profile";

      return {
        visiblePitfalls: shown,
        extraPitfallsCount: remaining.length,
        extraPitfallsTab: extraTab,
        previewTraits: candidateTraits.slice(0, 4),
        hasMoreTraits: candidateTraits.length > 4,
      };
    }, [bundle, activeTraits]);

  const latestSnapshot = useMemo(() => {
    if (socialSnapshots.length === 0) return null;
    return [...socialSnapshots].sort(
      (a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)
    )[0];
  }, [socialSnapshots]);

  const simThreadGroups = useMemo(
    () => groupSimulationsByThread(simulations),
    [simulations]
  );
  const recentSimGroups = useMemo(
    () => simThreadGroups.slice(0, 3),
    [simThreadGroups]
  );
  const recentSessions = useMemo(() => sessions.slice(0, 2), [sessions]);

  const countsLoaded = Boolean(bundle);
  const firstProposalKey = proposals[0]?.proposedPayload?.traitKey;

  const statItems: Array<{
    key: string;
    label: string;
    count: number;
    tab: RelationDrawerTab;
  }> = [
    { key: "traits", label: "印象", count: activeTraits.length, tab: "profile" },
    { key: "memory", label: "记忆", count: memoryCount, tab: "memory" },
    {
      key: "snapshots",
      label: "主页快照",
      count: socialSnapshots.length,
      tab: "profile",
    },
    {
      key: "history",
      label: "军师记录",
      count: simThreadGroups.length,
      tab: "history",
    },
  ];

  const renderTopBar = () => (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 md:px-5">
      <div className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onBackToContacts}
          className="-ml-1.5 inline-flex h-8 shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-[13px] text-fg-muted transition-colors hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 md:hidden"
        >
          <ChevronLeft className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>联系人</span>
        </button>
        <span className="hidden truncate text-[13px] text-fg-muted md:inline">
          联系人概览
        </span>
      </div>

      {contact && (
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="subtle"
            size="sm"
            icon={UserRound}
            onClick={() => onOpenRelationDrawer("profile")}
            className="h-7 px-2.5 text-xs"
          >
            <span>TA 的档案</span>
            {proposalsCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning-bg px-1.5 py-px text-[11px] font-medium tabular-nums text-warning-fg">
                <span
                  className="size-1.5 rounded-full bg-warning-fg"
                  aria-hidden="true"
                />
                {proposalsCount}
              </span>
            )}
          </Button>

          <ActionMenu
            label="更多操作"
            items={[
              {
                key: "edit",
                label: "编辑资料",
                icon: PencilLine,
                onSelect: onEditContact,
              },
              {
                key: "history",
                label: "查看军师记录",
                icon: History,
                onSelect: () => onOpenRelationDrawer("history"),
              },
              {
                key: "delete",
                label: "删除联系人",
                icon: Trash2,
                tone: "danger",
                separatorBefore: true,
                onSelect: onDeleteContact,
              },
            ]}
          />
        </div>
      )}
    </header>
  );

  // Error state (no bundle loaded)
  if (error && !bundle) {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
        {renderTopBar()}
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <AlertCircle
            className="size-6 text-fg-subtle"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-fg-secondary">
            联系人资料没加载出来
          </p>
          <p className="max-w-xs text-xs text-fg-subtle">{error}</p>
          <div className="mt-1 flex items-center gap-2">
            <Button variant="subtle" size="sm" onClick={onRetry}>
              再试一次
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden"
              onClick={onBackToContacts}
            >
              返回列表
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Full skeleton when neither summary nor bundle is available yet
  if (!contact) {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
        {renderTopBar()}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[820px] px-5 py-6 md:px-10 md:py-7">
            <div className="mb-5 flex items-center gap-3.5">
              <div className="size-11 shrink-0 rounded-full bg-hover motion-safe:animate-pulse md:size-12" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-5 w-32 rounded bg-hover motion-safe:animate-pulse" />
                <div className="h-3.5 w-48 rounded bg-hover motion-safe:animate-pulse" />
              </div>
            </div>
            <div className="grid grid-cols-4 divide-x divide-line border-y border-line py-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex justify-center">
                  <div className="h-4 w-12 rounded bg-hover motion-safe:animate-pulse" />
                </div>
              ))}
            </div>
            <div className="mt-6 grid grid-cols-2 gap-2 md:grid-cols-[1.25fr_1fr_1fr] md:gap-2.5">
              <div className="col-span-2 h-[66px] rounded-xl bg-hover motion-safe:animate-pulse md:col-span-1" />
              <div className="h-[66px] rounded-xl bg-hover motion-safe:animate-pulse" />
              <div className="h-[66px] rounded-xl bg-hover motion-safe:animate-pulse" />
            </div>
            <div className="mt-7 space-y-3 border-t border-line pt-5">
              <div className="h-4 w-28 rounded bg-hover motion-safe:animate-pulse" />
              <div className="h-4 w-full max-w-md rounded bg-hover motion-safe:animate-pulse" />
              <div className="h-4 w-full max-w-sm rounded bg-hover motion-safe:animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      {renderTopBar()}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[820px] px-5 py-6 max-md:pb-[calc(2rem+env(safe-area-inset-bottom))] md:px-10 md:py-7">
          {/* 1. Identity & Status Header */}
          <section className="mb-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <span
                  className={cn(
                    "flex size-11 shrink-0 items-center justify-center rounded-full text-base font-medium md:size-12 md:text-lg",
                    getContactAvatarTone(contact.id)
                  )}
                  aria-hidden="true"
                >
                  {getContactInitial(contact.nickname)}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-nowrap items-center gap-2">
                    <h1 className="min-w-0 truncate text-xl font-medium tracking-tight text-fg">
                      {contact.nickname}
                    </h1>
                    <div className="relative inline-flex shrink-0 items-center">
                      <select
                        aria-label="现在什么关系"
                        value={contact.relationshipStage}
                        onChange={(e) =>
                          void onUpdateStage(e.target.value as RelationshipStage)
                        }
                        className="h-6 max-md:h-8 cursor-pointer appearance-none rounded-full border border-line bg-surface pl-2.5 pr-6 text-xs text-fg-secondary transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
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
                        className="pointer-events-none absolute right-2 size-3 text-fg-subtle"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <Button
                variant="ghost"
                size="sm"
                icon={PencilLine}
                onClick={onEditContact}
                className="hidden shrink-0 md:inline-flex"
              >
                编辑资料
              </Button>
            </div>

            <button
              type="button"
              onClick={onEditContact}
              className="-mx-2 mt-2.5 block w-[calc(100%+1rem)] rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            >
              {contact.currentGoal || contact.summaryNote ? (
                <div className="space-y-1">
                  {contact.currentGoal && (
                    <p className="flex items-start gap-1.5 text-[13px] leading-snug text-fg-secondary">
                      <Target
                        className="mt-0.5 size-3.5 shrink-0 text-accent-fg"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="line-clamp-2">{contact.currentGoal}</span>
                    </p>
                  )}
                  {contact.summaryNote && (
                    <p className="line-clamp-1 pl-0.5 text-xs text-fg-muted">
                      {contact.summaryNote}
                    </p>
                  )}
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
                  <PencilLine
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>添加近期目标或备注</span>
                </span>
              )}
            </button>
          </section>

          {/* 2. 4-Count Quick Bar */}
          <section
            aria-label="档案概况"
            className="grid grid-cols-4 divide-x divide-line border-y border-line"
          >
            {statItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onOpenRelationDrawer(item.tab)}
                className="flex flex-col items-center justify-center gap-0.5 px-2 py-2.5 transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60 md:flex-row md:gap-1.5 md:py-3"
              >
                {loading && !countsLoaded ? (
                  <>
                    <span className="h-4 w-6 rounded bg-hover motion-safe:animate-pulse md:order-2" />
                    <span className="text-[11px] text-fg-muted md:order-1 md:text-xs">
                      {item.label}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className={cn(
                        "text-sm font-medium tabular-nums md:order-2",
                        item.count === 0 ? "text-fg-subtle" : "text-fg"
                      )}
                    >
                      {item.count}
                    </span>
                    <span className="text-[11px] text-fg-muted md:order-1 md:text-xs">
                      {item.label}
                    </span>
                  </>
                )}
              </button>
            ))}
          </section>

          {/* 3. Conditional Pending Proposals Reminder Bar */}
          {proposalsCount > 0 && (
            <button
              type="button"
              onClick={onOpenProposals}
              className="mt-4 flex min-h-10 w-full items-center justify-between gap-3 rounded-xl border border-warning-border bg-warning-bg px-3.5 py-2 text-left transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            >
              <div className="flex min-w-0 items-center gap-2 text-xs text-warning-fg">
                <span
                  className="size-1.5 shrink-0 rounded-full bg-warning-fg"
                  aria-hidden="true"
                />
                <span className="truncate tabular-nums">
                  有 {proposalsCount} 处印象变化待确认
                  {firstProposalKey ? (
                    <span className="hidden text-warning-fg/80 md:inline">
                      {" "}
                      · 「{firstProposalKey}」{proposalsCount > 1 ? "等" : ""}
                    </span>
                  ) : null}
                </span>
              </div>
              <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-warning-fg">
                <span>去确认</span>
                <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </span>
            </button>
          )}

          {/* 4. Core Entry Actions */}
          <section className="mt-6">
            <h2 className="mb-2.5 text-xs font-medium text-fg-secondary">开始沟通</h2>

            <div className="grid grid-cols-2 gap-2 md:grid-cols-[1.25fr_1fr_1fr] md:gap-2.5">
              {/* Primary CTA */}
              <button
                type="button"
                onClick={() => onOpenWorkspace("coach", null)}
                className="col-span-2 flex flex-col justify-between gap-1 rounded-xl bg-accent px-4 py-3 text-left text-on-accent transition-colors hover:bg-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas md:col-span-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                    <Reply className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>帮我回</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 opacity-85" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <span className="truncate text-xs text-on-accent/90">
                  贴 TA 刚发的话，拟 3 句回法
                </span>
              </button>

              {/* Secondary: Sandbox */}
              <button
                type="button"
                onClick={() => onOpenWorkspace("sandbox", null)}
                className="flex flex-col justify-between gap-1 rounded-xl border border-line-strong bg-surface/55 px-4 py-3 text-left text-fg transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                  <Eye
                    className="size-4 shrink-0 text-fg-secondary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>发前看看</span>
                </span>
                <span className="truncate text-xs text-fg-muted">
                  发前先看看 TA 可能的反应
                </span>
              </button>

              {/* Secondary: Postmortem */}
              <button
                type="button"
                onClick={() => onOpenWorkspace("postmortem", null)}
                className="flex flex-col justify-between gap-1 rounded-xl border border-line-strong bg-surface/55 px-4 py-3 text-left text-fg transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                  <RotateCcw
                    className="size-4 shrink-0 text-fg-secondary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>聊后复盘</span>
                </span>
                <span className="truncate text-xs text-fg-muted">
                  找转折点沉淀经验
                </span>
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                icon={ScanSearch}
                onClick={onOpenSocialCollector}
              >
                读 TA 主页
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={Upload}
                onClick={onOpenChatImport}
              >
                导入聊天
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={MessageCircleMore}
                onClick={onAskAgent}
              >
                问问 SeeCue
              </Button>
            </div>
          </section>

          {/* 5. Bottom Status & Activity Overview */}
          <section className="mt-7">
            {loading && !bundle ? (
              <div className="grid grid-cols-1 gap-8 border-t border-line pt-5 md:grid-cols-12">
                <div className="space-y-3 md:col-span-7">
                  <div className="h-4 w-28 rounded bg-hover motion-safe:animate-pulse" />
                  <div className="h-4 w-full max-w-sm rounded bg-hover motion-safe:animate-pulse" />
                  <div className="h-4 w-full max-w-xs rounded bg-hover motion-safe:animate-pulse" />
                  <div className="h-4 w-2/3 rounded bg-hover motion-safe:animate-pulse" />
                </div>
                <div className="space-y-3 md:col-span-5">
                  <div className="h-4 w-20 rounded bg-hover motion-safe:animate-pulse" />
                  <div className="h-9 w-full rounded bg-hover motion-safe:animate-pulse" />
                  <div className="h-9 w-full rounded bg-hover motion-safe:animate-pulse" />
                </div>
              </div>
            ) : isCompletelyEmpty ? (
              <div className="border-t border-line pt-5">
                <h2 className="mb-2 truncate text-xs font-medium text-fg-secondary">
                  先帮我认识 {contact.nickname}
                </h2>
                <div className="divide-y divide-line border-b border-line">
                  <button
                    type="button"
                    onClick={onOpenSocialCollector}
                    className="group flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ScanSearch
                        className="size-4 shrink-0 text-fg-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-fg">
                          读 TA 的社交主页
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-fg-muted">
                          贴入小红书 / 抖音 / 微博链接，快速建立初步印象
                        </div>
                      </div>
                    </div>
                    <ArrowRight
                      className="size-4 shrink-0 text-fg-subtle transition-colors group-hover:text-fg"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenChatImport}
                    className="group flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Upload
                        className="size-4 shrink-0 text-fg-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-fg">
                          导入一段聊过的记录
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-fg-muted">
                          粘贴聊天文字或截图，沉淀小事与经验
                        </div>
                      </div>
                    </div>
                    <ArrowRight
                      className="size-4 shrink-0 text-fg-subtle transition-colors group-hover:text-fg"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-8 border-t border-line pt-5 md:grid-cols-12">
                {/* Left Column: Profile Snapshot */}
                <div className="min-w-0 md:col-span-7">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-xs font-medium text-fg-secondary">
                      TA 的印象速览
                    </h2>
                    <button
                      type="button"
                      onClick={() => onOpenRelationDrawer("profile")}
                      className="-my-1 inline-flex shrink-0 items-center gap-0.5 py-1 text-xs text-fg-muted transition-colors hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                    >
                      <span>完整档案</span>
                      <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>

                  {!hasVerifiedTraits && hasHypothesisTraits && (
                    <p className="mb-3 text-xs text-fg-subtle">
                      来自主页初步判断，实聊后可逐步确认
                    </p>
                  )}

                  {visiblePitfalls.length > 0 && (
                    <div className="mb-3.5 space-y-1.5 border-l-2 border-danger-fg/60 py-1 pl-3">
                      {visiblePitfalls.map((item) => (
                        <p
                          key={item.id}
                          className="truncate text-[13px] leading-snug text-fg-secondary"
                        >
                          {item.text}
                        </p>
                      ))}
                      {extraPitfallsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenRelationDrawer(extraPitfallsTab)}
                          className="-my-1 inline-flex items-center gap-0.5 py-1 text-xs text-fg-muted transition-colors hover:text-danger-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                        >
                          <span className="tabular-nums">
                            还有 {extraPitfallsCount} 条避坑提醒
                          </span>
                          <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}

                  {previewTraits.length > 0 ? (
                    <div className="space-y-2">
                      {previewTraits.map((trait) => (
                        <div
                          key={trait.id}
                          className="flex min-w-0 items-center gap-2 text-[13px]"
                        >
                          <span className="max-w-[96px] shrink-0 truncate text-fg-muted">
                            {trait.traitKey}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-fg">
                            {trait.traitValue}
                          </span>
                          {trait.status === "hypothesis" && (
                            <span className="shrink-0 rounded-full border border-warning-border bg-warning-bg px-1.5 py-px text-[10px] text-warning-fg">
                              待验证
                            </span>
                          )}
                        </div>
                      ))}

                      {hasMoreTraits && (
                        <button
                          type="button"
                          onClick={() => onOpenRelationDrawer("profile")}
                          className="-my-1 mt-1 inline-flex items-center gap-0.5 py-1 text-xs text-fg-muted transition-colors hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                        >
                          <span className="tabular-nums">
                            查看全部 {activeTraits.length} 条印象
                          </span>
                          <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ) : visiblePitfalls.length === 0 ? (
                    <div className="flex flex-wrap items-center gap-2 py-2 text-xs text-fg-subtle">
                      <span>还没有记录 TA 的印象</span>
                      <button
                        type="button"
                        onClick={() => onOpenRelationDrawer("profile")}
                        className="-my-1 inline-flex items-center gap-0.5 py-1 text-xs text-fg-muted transition-colors hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                      >
                        <span>去补充</span>
                        <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}

                  {latestSnapshot && (
                    <button
                      type="button"
                      onClick={() => onOpenRelationDrawer("profile")}
                      className="mt-4 flex w-full items-center justify-between gap-2 border-t border-line pt-3 text-left text-xs text-fg-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 font-medium text-fg-secondary">
                          {SOCIAL_PLATFORM_META[latestSnapshot.platform].label}
                        </span>
                        <span className="truncate">
                          {[
                            latestSnapshot.profile.ipLocation,
                            latestSnapshot.profile.bio,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "已保存主页快照"}
                        </span>
                      </div>
                      <span className="shrink-0 tabular-nums text-fg-subtle">
                        {formatRelativeTime(
                          latestSnapshot.updatedAt || latestSnapshot.createdAt
                        )}
                        {socialSnapshots.length > 1
                          ? ` · 共 ${socialSnapshots.length} 份`
                          : ""}
                      </span>
                    </button>
                  )}
                </div>

                {/* Right Column: Recent Simulations / Sessions */}
                <div className="min-w-0 md:col-span-5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h2 className="text-xs font-medium text-fg-secondary">
                      {recentSimGroups.length === 0 && recentSessions.length > 0
                        ? "最近聊天归档"
                        : "最近建议"}
                    </h2>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenRelationDrawer(
                          recentSimGroups.length === 0 && recentSessions.length > 0
                            ? "memory"
                            : "history"
                        )
                      }
                      className="-my-1 inline-flex shrink-0 items-center gap-0.5 py-1 text-xs text-fg-muted transition-colors hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                    >
                      <span>全部记录</span>
                      <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>

                  {recentSimGroups.length > 0 ? (
                    <div className="divide-y divide-line">
                      {recentSimGroups.map((group) => (
                        <button
                          key={group.rootId}
                          type="button"
                          onClick={() =>
                            onOpenWorkspace(group.latest.mode, group.latest.id)
                          }
                          className="flex h-11 w-full items-center gap-2 text-left transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                        >
                          <span className="shrink-0 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10px] text-fg-secondary">
                            {MODE_LABEL[group.root.mode]}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[13px] text-fg-secondary">
                            {getSimulationSummary(group.root)}
                          </span>
                          {group.count > 1 && (
                            <span className="shrink-0 rounded-full border border-line bg-surface-2 px-1.5 py-px text-[10px] tabular-nums text-fg-subtle">
                              共 {group.count} 版
                            </span>
                          )}
                          <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                            {formatRelativeTime(group.latest.createdAt)}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : recentSessions.length > 0 ? (
                    <div className="divide-y divide-line">
                      {recentSessions.map((session) => (
                        <button
                          key={session.id}
                          type="button"
                          onClick={() => onOpenRelationDrawer("memory")}
                          className="flex h-11 w-full items-center justify-between gap-2 text-left transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                        >
                          <span className="min-w-0 flex-1 truncate text-[13px] text-fg-secondary">
                            {session.title || session.summary || "聊过的记录"}
                          </span>
                          <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                            {formatRelativeTime(session.occurredAt ?? session.createdAt)}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-1.5 py-2 text-xs text-fg-subtle">
                      <p className="truncate">还没有和 {contact.nickname} 的军师记录</p>
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace("coach", null)}
                        className="-my-1 inline-flex items-center gap-0.5 py-1 text-xs text-fg-muted transition-colors hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                      >
                        <span>去「帮我回」试第一句</span>
                        <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
