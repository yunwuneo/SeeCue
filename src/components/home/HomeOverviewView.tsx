"use client";

import { useEffect, useState } from "react";
import {
  Archive,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Circle,
  Eye,
  EyeOff,
  FileDiff,
  KeyRound,
  MessagesSquare,
  Plus,
  RefreshCw,
  ScanSearch,
  UserRound,
} from "lucide-react";
import { Button, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ContactTabKey } from "@/lib/app-nav";
import type { SettingsSectionId } from "@/lib/settings-nav";
import {
  RELATIONSHIP_STAGES,
  type OverviewActivityItem,
  type OverviewActivityKind,
  type ProposalAction,
  type RelationshipStage,
  type WorkspaceOverview,
} from "@/types/domain";
import { InteractiveDemoPanel } from "./InteractiveDemoPanel";

const HOME_DEMO_DISMISSED_KEY = "newmeet:home-demo-dismissed";

export interface HomeOverviewViewProps {
  overview: WorkspaceOverview | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenMobileNav?: () => void;
  onOpenQuickKey?: () => void;
  onCreateContact: () => void;
  onOpenContact: (
    contactId: string,
    tab?: ContactTabKey,
    options?: { openProposals?: boolean }
  ) => void;
  onOpenSelf: () => void;
  onOpenGuide: (sectionId?: string) => void;
  onOpenSettings: (section?: SettingsSectionId) => void;
  privacyBlur?: boolean;
  onTogglePrivacyBlur?: () => void;
}

const STAGE_LABEL_MAP: Record<RelationshipStage, string> = Object.fromEntries(
  RELATIONSHIP_STAGES.map((stage) => [stage.value, stage.label])
) as Record<RelationshipStage, string>;

const PROPOSAL_ACTION_META: Record<
  ProposalAction,
  { label: string; className: string }
> = {
  add: {
    label: "新增",
    className: "border-info-border bg-info-bg text-info-fg",
  },
  verify: {
    label: "确认",
    className: "border-success-border bg-success-bg text-success-fg",
  },
  override: {
    label: "修正",
    className: "border-warning-border bg-warning-bg text-warning-fg",
  },
  contradict: {
    label: "推翻",
    className: "border-danger-border bg-danger-bg text-danger-fg",
  },
};

function getActivityIcon(kind: OverviewActivityKind) {
  switch (kind) {
    case "simulation":
      return MessagesSquare;
    case "chat_session":
      return Archive;
    case "proposal":
      return FileDiff;
    case "social_snapshot":
      return ScanSearch;
  }
}

function getActivityTargetTab(kind: OverviewActivityKind): ContactTabKey {
  switch (kind) {
    case "simulation":
      return "workbench";
    case "chat_session":
      return "memory";
    case "proposal":
    case "social_snapshot":
      return "profile";
  }
}

function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diffMs = Math.max(0, now - timestamp);
  const minuteMs = 60 * 1000;
  const hourMs = 60 * minuteMs;

  if (diffMs < minuteMs) {
    return "刚刚";
  }
  if (diffMs < hourMs) {
    return `${Math.floor(diffMs / minuteMs)} 分钟前`;
  }
  if (diffMs < 24 * hourMs) {
    return `${Math.floor(diffMs / hourMs)} 小时前`;
  }

  const target = new Date(timestamp);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (
    target.getFullYear() === yesterday.getFullYear() &&
    target.getMonth() === yesterday.getMonth() &&
    target.getDate() === yesterday.getDate()
  ) {
    return "昨天";
  }

  const month = target.getMonth() + 1;
  const day = target.getDate();
  if (target.getFullYear() === today.getFullYear()) {
    return `${month}月${day}日`;
  }
  return `${target.getFullYear()}年${month}月${day}日`;
}

export function HomeOverviewView({
  overview,
  loading,
  error,
  onRefresh,
  onOpenQuickKey,
  onCreateContact,
  onOpenContact,
  onOpenSelf,
  onOpenGuide,
  onOpenSettings,
  privacyBlur = false,
  onTogglePrivacyBlur,
}: HomeOverviewViewProps) {
  const readiness = overview?.readiness ?? null;
  const stats = overview?.stats ?? null;
  const recentContacts = overview?.recentContacts ?? [];
  const pendingProposals = overview?.pendingProposals ?? [];
  const recentActivities = overview?.recentActivities ?? [];

  const [demoDismissed, setDemoDismissed] = useState(false);

  useEffect(() => {
    try {
      setDemoDismissed(window.localStorage.getItem(HOME_DEMO_DISMISSED_KEY) === "1");
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleDismissDemo = () => {
    setDemoDismissed(true);
    try {
      window.localStorage.setItem(HOME_DEMO_DISMISSED_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };

  const handleRestoreDemo = () => {
    setDemoDismissed(false);
    try {
      window.localStorage.removeItem(HOME_DEMO_DISMISSED_KEY);
    } catch {
      // ignore storage errors
    }
  };

  const readinessItems = readiness
    ? [
        {
          id: "ai",
          title: "填写 AI 钥匙",
          done: readiness.aiConfigured,
          actionLabel: readiness.aiConfigured ? "已就绪" : "去填写",
          onClick: () =>
            !readiness.aiConfigured && onOpenQuickKey
              ? onOpenQuickKey()
              : onOpenSettings("ai"),
        },
        {
          id: "self",
          title: "完善我的风格",
          done: readiness.selfProfileCustomized,
          actionLabel: readiness.selfProfileCustomized ? "已就绪" : "去完善",
          onClick: onOpenSelf,
        },
        {
          id: "contact",
          title: "新建联系人",
          done: readiness.hasContacts,
          actionLabel: readiness.hasContacts ? "已就绪" : "去新建",
          onClick: onCreateContact,
        },
      ]
    : [];

  const doneCount = readinessItems.filter((item) => item.done).length;
  const showReadiness = readiness !== null && doneCount < readinessItems.length;

  const firstPendingContactId =
    pendingProposals[0]?.contactId ??
    recentContacts.find((contact) => contact.pendingProposalsCount > 0)?.id ??
    null;

  const primaryContact = recentContacts[0] ?? null;
  const isInitialLoading = loading && overview === null;
  const isDayZero = !isInitialLoading && stats !== null && stats.contactsCount === 0;
  const aiConfigured = Boolean(readiness?.aiConfigured);

  const handleActivityClick = (item: OverviewActivityItem) => {
    if (item.ownerType === "self" || !item.contactId) {
      onOpenSelf();
      return;
    }
    const tab = getActivityTargetTab(item.kind);
    const isPendingProposal =
      item.kind === "proposal" &&
      (item.meta === "pending" || item.title === "待确认画像更新");
    onOpenContact(
      item.contactId,
      tab,
      isPendingProposal ? { openProposals: true } : undefined
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas text-fg">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-sm font-medium text-fg">概览</h1>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {onTogglePrivacyBlur && (
            <IconButton
              icon={privacyBlur ? EyeOff : Eye}
              label={privacyBlur ? "关闭防窥模糊" : "开启防窥模糊"}
              size="sm"
              active={privacyBlur}
              aria-pressed={privacyBlur}
              className="md:hidden"
              onClick={onTogglePrivacyBlur}
            />
          )}
          <IconButton
            icon={RefreshCw}
            label="刷新概览"
            size="sm"
            disabled={loading}
            onClick={onRefresh}
            className={cn(loading && "[&_svg]:motion-safe:animate-spin")}
          />
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-5xl space-y-7 px-5 py-6 md:px-8 md:py-7">
          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
            >
              <span className="min-w-0 truncate">{error}</span>
              <button
                type="button"
                onClick={onRefresh}
                className="shrink-0 font-medium underline underline-offset-2 transition-opacity hover:opacity-80"
              >
                重试
              </button>
            </div>
          )}

          {showReadiness && (
            <section
              data-tour="home-readiness"
              aria-label="开始前准备"
              className="overflow-hidden rounded-lg border border-line bg-surface/60"
            >
              <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h2 className="text-xs font-medium text-fg-secondary">开始前准备</h2>
                <span className="text-[11px] tabular-nums text-fg-subtle">
                  已完成 {doneCount} / 3
                </span>
              </div>
              <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                {readinessItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className="group flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-hover-subtle focus-visible:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {item.done ? (
                        <CheckCircle2
                          className="size-4 shrink-0 text-success-fg"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="size-4 shrink-0 text-fg-subtle transition-colors group-hover:text-accent-fg"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={cn(
                          "truncate text-[13px]",
                          item.done ? "text-fg-muted" : "font-medium text-fg"
                        )}
                      >
                        {item.title}
                      </span>
                    </div>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-0.5 text-[11px]",
                        item.done ? "text-success-fg" : "text-fg-subtle group-hover:text-fg-secondary"
                      )}
                    >
                      <span>{item.actionLabel}</span>
                      {!item.done && (
                        <ChevronRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {isDayZero ? (
            <>
              <section
                data-tour="home-actions"
                aria-label="快捷操作"
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {!aiConfigured && onOpenQuickKey ? (
                    <>
                      <Button variant="primary" icon={KeyRound} onClick={onOpenQuickKey}>
                        填写 AI 钥匙
                      </Button>
                      <Button variant="ghost" icon={Plus} onClick={onCreateContact}>
                        新建第一位联系人
                      </Button>
                    </>
                  ) : (
                    <Button variant="primary" icon={Plus} onClick={onCreateContact}>
                      新建第一位联系人
                    </Button>
                  )}

                  <Button variant="ghost" icon={UserRound} onClick={onOpenSelf}>
                    完善我的风格
                  </Button>

                  <Button variant="ghost" icon={BookOpen} onClick={() => onOpenGuide()}>
                    使用文档
                  </Button>
                </div>

                {demoDismissed && (
                  <Button variant="ghost" size="sm" icon={Eye} onClick={handleRestoreDemo}>
                    查看示例效果
                  </Button>
                )}
              </section>

              {!demoDismissed && (
                <InteractiveDemoPanel
                  aiConfigured={aiConfigured}
                  onDismiss={handleDismissDemo}
                  onAction={() => {
                    if (!aiConfigured && onOpenQuickKey) {
                      onOpenQuickKey();
                    } else {
                      onCreateContact();
                    }
                  }}
                />
              )}
            </>
          ) : (
            <>
              <section
                data-tour="home-stats"
                aria-label="核心统计"
                className="grid grid-cols-2 border-y border-line md:grid-cols-4"
              >
                <div className="border-b border-r border-line px-3 py-3.5 md:border-b-0 md:px-4">
                  <div className="text-[11px] text-fg-subtle">联系人</div>
                  {isInitialLoading ? (
                    <div className="mt-2 h-6 w-12 rounded bg-hover motion-safe:animate-pulse" />
                  ) : (
                    <div className="mt-1 text-xl font-medium tabular-nums text-fg">
                      {stats?.contactsCount ?? 0}
                    </div>
                  )}
                </div>

                <div className="border-b border-line px-3 py-3.5 md:border-b-0 md:border-r md:px-4">
                  <div className="text-[11px] text-fg-subtle">近 7 天推演</div>
                  {isInitialLoading ? (
                    <div className="mt-2 h-6 w-16 rounded bg-hover motion-safe:animate-pulse" />
                  ) : (
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-xl font-medium tabular-nums text-fg">
                        {stats?.simulationsLast7Days ?? 0}
                      </span>
                      {(stats?.simulationsTotal ?? 0) > 0 && (
                        <span className="text-[11px] tabular-nums text-fg-subtle">
                          共 {stats?.simulationsTotal ?? 0}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="border-r border-line px-3 py-3.5 md:px-4">
                  <div className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
                    <span>待确认更新</span>
                    {(stats?.pendingProposalsCount ?? 0) > 0 && (
                      <span
                        className="size-1.5 rounded-full bg-warning-fg"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  {isInitialLoading ? (
                    <div className="mt-2 h-6 w-12 rounded bg-hover motion-safe:animate-pulse" />
                  ) : (stats?.pendingProposalsCount ?? 0) > 0 && firstPendingContactId ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenContact(firstPendingContactId, "profile", {
                          openProposals: true,
                        })
                      }
                      className="mt-1 inline-flex items-baseline gap-1 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                    >
                      <span className="text-xl font-medium tabular-nums text-warning-fg">
                        {stats?.pendingProposalsCount ?? 0}
                      </span>
                      <span className="text-[11px] text-warning-fg">去确认</span>
                    </button>
                  ) : (
                    <div className="mt-1 text-xl font-medium tabular-nums text-fg">
                      {stats?.pendingProposalsCount ?? 0}
                    </div>
                  )}
                </div>

                <div className="px-3 py-3.5 md:px-4">
                  <div className="text-[11px] text-fg-subtle">已沉淀记忆</div>
                  {isInitialLoading ? (
                    <div className="mt-2 h-6 w-20 rounded bg-hover motion-safe:animate-pulse" />
                  ) : (
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-xl font-medium tabular-nums text-fg">
                        {(stats?.memoryFactsActiveCount ?? 0) +
                          (stats?.episodicLessonsCount ?? 0)}
                      </span>
                      <span className="text-[11px] tabular-nums text-fg-subtle">
                        {stats?.memoryFactsActiveCount ?? 0} 事实 ·{" "}
                        {stats?.episodicLessonsCount ?? 0} 经验
                      </span>
                    </div>
                  )}
                </div>
              </section>

              <section
                data-tour="home-actions"
                aria-label="快捷操作"
                className="flex flex-wrap items-center gap-2"
              >
                {readiness && !readiness.aiConfigured && onOpenQuickKey ? (
                  <>
                    <Button variant="primary" icon={KeyRound} onClick={onOpenQuickKey}>
                      填写 AI 钥匙
                    </Button>
                    {primaryContact ? (
                      <Button
                        variant="ghost"
                        icon={ArrowRight}
                        onClick={() => onOpenContact(primaryContact.id, "workbench")}
                      >
                        <span className="nm-sensitive max-w-[180px] truncate">
                          继续跟进 · {primaryContact.nickname}
                        </span>
                      </Button>
                    ) : (
                      <Button variant="ghost" icon={Plus} onClick={onCreateContact}>
                        新建联系人
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    {primaryContact ? (
                      <Button
                        variant="primary"
                        icon={ArrowRight}
                        onClick={() => onOpenContact(primaryContact.id, "workbench")}
                      >
                        <span className="nm-sensitive max-w-[180px] truncate">
                          继续跟进 · {primaryContact.nickname}
                        </span>
                      </Button>
                    ) : (
                      <Button variant="primary" icon={Plus} onClick={onCreateContact}>
                        新建联系人
                      </Button>
                    )}

                    {primaryContact && (
                      <Button variant="ghost" icon={Plus} onClick={onCreateContact}>
                        新建联系人
                      </Button>
                    )}
                  </>
                )}

                <Button variant="ghost" icon={UserRound} onClick={onOpenSelf}>
                  完善我的风格
                </Button>

                <Button variant="ghost" icon={BookOpen} onClick={() => onOpenGuide()}>
                  使用文档
                </Button>
              </section>

              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
                <section className="min-w-0 lg:col-span-7" aria-label="近期动态">
                  <div className="flex items-center justify-between border-b border-line pb-2">
                    <h2 className="text-xs font-medium text-fg-secondary">近期动态</h2>
                    <span className="text-[11px] tabular-nums text-fg-subtle">
                      {recentActivities.length}
                    </span>
                  </div>

                  {isInitialLoading ? (
                    <div className="divide-y divide-line">
                      {[0, 1, 2].map((idx) => (
                        <div key={idx} className="flex items-center gap-3 py-3">
                          <div className="size-4 shrink-0 rounded bg-hover motion-safe:animate-pulse" />
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="h-3.5 w-2/5 rounded bg-hover motion-safe:animate-pulse" />
                            <div className="h-3 w-3/4 rounded bg-hover-subtle motion-safe:animate-pulse" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : recentActivities.length === 0 ? (
                    <p className="py-6 text-[13px] text-fg-subtle">
                      暂无动态，建好联系人后即可开始第一次推演。
                    </p>
                  ) : (
                    <div className="divide-y divide-line">
                      {recentActivities.map((item) => {
                        const Icon = getActivityIcon(item.kind);
                        const ownerLabel =
                          item.ownerType === "self"
                            ? "我的风格"
                            : item.contactNickname ?? "联系人";
                        return (
                          <button
                            key={`${item.kind}-${item.id}`}
                            type="button"
                            onClick={() => handleActivityClick(item)}
                            className="group flex w-full items-start gap-3 px-1 py-3 text-left transition-colors hover:bg-hover-subtle focus-visible:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                          >
                            <Icon
                              className="mt-0.5 size-4 shrink-0 text-fg-subtle transition-colors group-hover:text-fg-secondary"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="truncate text-[13px] font-medium text-fg">
                                  {item.title}
                                </span>
                                <span
                                  className={cn(
                                    "shrink-0 text-[11px] text-fg-subtle",
                                    item.ownerType === "contact" && "nm-sensitive"
                                  )}
                                >
                                  {ownerLabel}
                                </span>
                              </div>
                              {item.summary && (
                                <p className="nm-sensitive mt-0.5 truncate text-xs text-fg-muted">
                                  {item.summary}
                                </p>
                              )}
                            </div>
                            <span className="mt-0.5 shrink-0 text-[11px] tabular-nums text-fg-subtle">
                              {formatRelativeTime(item.createdAt)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>

                <div className="min-w-0 space-y-7 lg:col-span-5">
                  {pendingProposals.length > 0 && (
                    <section aria-label="待确认更新">
                      <div className="flex items-center justify-between border-b border-line pb-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="size-1.5 rounded-full bg-warning-fg"
                            aria-hidden="true"
                          />
                          <h2 className="text-xs font-medium text-fg-secondary">待确认更新</h2>
                        </div>
                        <span className="text-[11px] tabular-nums text-warning-fg">
                          {stats?.pendingProposalsCount ?? pendingProposals.length}
                        </span>
                      </div>
                      <div className="divide-y divide-line">
                        {pendingProposals.map((proposal) => {
                          const actionMeta = PROPOSAL_ACTION_META[proposal.action] ?? {
                            label: "更新",
                            className: "border-line-strong bg-surface-2 text-fg-secondary",
                          };
                          return (
                            <button
                              key={proposal.id}
                              type="button"
                              onClick={() =>
                                onOpenContact(proposal.contactId, "profile", {
                                  openProposals: true,
                                })
                              }
                              className="group flex w-full flex-col gap-1 px-1 py-2.5 text-left transition-colors hover:bg-hover-subtle focus-visible:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                            >
                              <div className="flex min-w-0 items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span className="nm-sensitive truncate text-[13px] font-medium text-fg">
                                    {proposal.contactNickname}
                                  </span>
                                  <span
                                    className={cn(
                                      "shrink-0 rounded border px-1.5 py-0.5 text-[10px] leading-none",
                                      actionMeta.className
                                    )}
                                  >
                                    {actionMeta.label}
                                  </span>
                                  {proposal.traitKey && (
                                    <span className="nm-sensitive truncate text-[11px] text-fg-muted">
                                      {proposal.traitKey}
                                    </span>
                                  )}
                                </div>
                                <ChevronRight
                                  className="size-3.5 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              </div>
                              {proposal.reasoning && (
                                <p className="nm-sensitive truncate text-xs text-fg-muted">
                                  {proposal.reasoning}
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  <section aria-label="最近联系">
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <h2 className="text-xs font-medium text-fg-secondary">最近联系</h2>
                      {recentContacts.length > 0 && (
                        <button
                          type="button"
                          onClick={onCreateContact}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fg-muted transition-colors hover:bg-hover-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        >
                          <Plus className="size-3" strokeWidth={1.75} aria-hidden="true" />
                          <span>新建</span>
                        </button>
                      )}
                    </div>

                    {isInitialLoading ? (
                      <div className="divide-y divide-line">
                        {[0, 1, 2].map((idx) => (
                          <div key={idx} className="flex items-center justify-between py-2.5">
                            <div className="h-3.5 w-28 rounded bg-hover motion-safe:animate-pulse" />
                            <div className="h-3 w-12 rounded bg-hover-subtle motion-safe:animate-pulse" />
                          </div>
                        ))}
                      </div>
                    ) : recentContacts.length === 0 ? (
                      <div className="flex items-center justify-between gap-3 py-5">
                        <span className="text-[13px] text-fg-subtle">还没有联系人。</span>
                        <Button variant="subtle" size="sm" icon={Plus} onClick={onCreateContact}>
                          新建联系人
                        </Button>
                      </div>
                    ) : (
                      <div className="divide-y divide-line">
                        {recentContacts.slice(0, 6).map((contact) => {
                          const stageLabel =
                            STAGE_LABEL_MAP[contact.relationshipStage] ??
                            contact.relationshipStage;
                          return (
                            <button
                              key={contact.id}
                              type="button"
                              onClick={() => onOpenContact(contact.id, "workbench")}
                              className="group flex w-full items-center justify-between gap-3 px-1 py-2.5 text-left transition-colors hover:bg-hover-subtle focus-visible:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="nm-sensitive truncate text-[13px] font-medium text-fg">
                                  {contact.nickname}
                                </span>
                                <span className="shrink-0 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] leading-none text-fg-muted">
                                  {stageLabel}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-2.5">
                                {contact.pendingProposalsCount > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-warning-fg">
                                    <span
                                      className="size-1.5 rounded-full bg-warning-fg"
                                      aria-hidden="true"
                                    />
                                    {contact.pendingProposalsCount}
                                  </span>
                                )}
                                <span className="text-[11px] tabular-nums text-fg-subtle">
                                  {formatRelativeTime(contact.lastActivityAt)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
