"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AppWindow,
  Check,
  CircleMinus,
  Globe,
  Hand,
  ImagePlus,
  Loader2,
  Play,
  RotateCcw,
  ScanLine,
  ScanSearch,
} from "lucide-react";
import {
  apiFetch,
  isMobileLocalRuntime,
  isMobilePlatform,
} from "@/lib/api-client";
import { notifyAgentDataInvalidated } from "@/lib/app-nav";
import type { AgentActionLinkTarget, AgentArtifact } from "@/lib/agent/types";
import type {
  ContactRecord,
  RuntimePlatform,
  SocialCollectJobState,
  SocialSectionKey,
} from "@/types/domain";
import { Button } from "@/components/ui";
import {
  isSeeCueTargetValid,
  StatusBadge,
  type StatusBadgeTone,
} from "../shared";
import { ArtifactShell } from "./ArtifactShell";

export type SocialCollectArtifactData = Extract<
  AgentArtifact,
  { kind: "social_collect_job" }
>;

export interface SocialCollectArtifactProps {
  artifact: SocialCollectArtifactData;
  contacts: ContactRecord[];
  runtimePlatform: RuntimePlatform;
  onNavigate: (target: AgentActionLinkTarget) => void;
  onRetryUrl?: (url: string) => void;
  onSwitchToImageUpload?: () => void;
}

const TERMINAL_STATUSES = new Set<SocialCollectJobState["status"]>([
  "completed",
  "failed",
  "cancelled",
]);

const SECTION_LABELS: Record<SocialSectionKey, string> = {
  posts: "动态",
  recommends: "推荐",
  likes: "点赞",
  favorites: "收藏",
};

const PLATFORM_LABELS: Record<SocialCollectJobState["platform"], string> = {
  xiaohongshu: "小红书",
  douyin: "抖音",
  weibo: "微博",
};

interface BuiltPreview {
  createdCount: number;
  traits: Array<{ category: string; traitKey: string; traitValue: string }>;
  isSelf?: boolean;
  selfSuggestionsCount?: number;
}

export function SocialCollectArtifact({
  artifact,
  contacts,
  runtimePlatform,
  onNavigate,
  onRetryUrl,
  onSwitchToImageUpload,
}: SocialCollectArtifactProps) {
  const [job, setJob] = useState<SocialCollectJobState>(artifact.initialJob);
  const [actionPending, setActionPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [builtPreview, setBuiltPreview] = useState<BuiltPreview | null>(null);
  const [jobMissing, setJobMissing] = useState(false);

  const mountedRef = useRef(true);
  const actionInFlightRef = useRef(false);
  const buildInFlightRef = useRef(false);
  const missCountRef = useRef(0);
  const initialJobRef = useRef(artifact.initialJob);
  initialJobRef.current = artifact.initialJob;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isMobile =
    isMobilePlatform(runtimePlatform) || isMobileLocalRuntime();

  const isTerminal = TERMINAL_STATUSES.has(job.status);

  // Sync only when switching to a different artifact or job (never overwrite live progress on re-render)
  useEffect(() => {
    setJob(initialJobRef.current);
    setActionError(null);
    setBuildError(null);
    setBuiltPreview(null);
    setBuilding(false);
    setActionPending(null);
    setJobMissing(false);
    missCountRef.current = 0;
  }, [artifact.id, artifact.jobId]);

  // Poll job status every 1500ms while non-terminal and not expired/missing
  useEffect(() => {
    if (isTerminal || jobMissing) return;
    let disposed = false;
    let timerId: number | null = null;

    const poll = async () => {
      try {
        const qs = new URLSearchParams({
          ownerType: artifact.ownerType,
          jobId: artifact.jobId,
        });
        if (artifact.ownerType === "contact" && artifact.contactId) {
          qs.set("contactId", artifact.contactId);
        }
        const res = await apiFetch(`/api/social-collect/status?${qs.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok || disposed) return;
        const data = (await res.json()) as {
          job?: SocialCollectJobState | null;
          activeJob?: SocialCollectJobState | null;
        };
        const nextJob = data.job ?? (data.activeJob?.jobId === artifact.jobId ? data.activeJob : null);
        if (nextJob && !disposed) {
          missCountRef.current = 0;
          setJobMissing(false);
          setJob(nextJob);
          if (TERMINAL_STATUSES.has(nextJob.status)) {
            if (nextJob.status === "completed") {
              if (artifact.ownerType === "contact" && artifact.contactId) {
                notifyAgentDataInvalidated({
                  scopes: ["contact_bundle"],
                  affectedContactIds: [artifact.contactId],
                });
              } else if (artifact.ownerType === "self") {
                notifyAgentDataInvalidated({ scopes: ["self"] });
              }
            }
            return;
          }
        } else if (!disposed) {
          missCountRef.current += 1;
          if (missCountRef.current >= 2) {
            setJobMissing(true);
            return;
          }
        }
      } catch {
        // Ignore transient polling failures
      }
      if (!disposed) {
        timerId = window.setTimeout(() => void poll(), 1500);
      }
    };

    timerId = window.setTimeout(() => void poll(), 1500);
    return () => {
      disposed = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [artifact.ownerType, artifact.contactId, artifact.jobId, isTerminal, jobMissing]);

  const sendAction = useCallback(
    async (
      action:
        | "open_visible"
        | "resume"
        | "capture_current"
        | "finish_early"
        | "cancel"
        | "skip_deep_dive"
    ) => {
      if (actionInFlightRef.current || actionPending) return;
      if (artifact.ownerType === "contact" && !artifact.contactId) return;
      actionInFlightRef.current = true;
      setActionPending(action);
      setActionError(null);
      try {
        const res = await apiFetch(
          `/api/social-collect/${encodeURIComponent(job.jobId)}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action,
              ownerType: artifact.ownerType,
              contactId:
                artifact.ownerType === "contact"
                  ? artifact.contactId
                  : undefined,
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "操作没成功，稍后再试");
        }
        if (mountedRef.current && data?.job) {
          setJob(data.job as SocialCollectJobState);
        }
      } catch (err) {
        if (mountedRef.current) {
          setActionError(
            err instanceof Error ? err.message : "操作没成功，稍后再试"
          );
        }
      } finally {
        actionInFlightRef.current = false;
        if (mountedRef.current) {
          setActionPending(null);
        }
      }
    },
    [actionPending, artifact.contactId, artifact.ownerType, job.jobId]
  );

  const handleBuildProfile = useCallback(async () => {
    const snapshotId = job.snapshotId || job.snapshotMeta?.id;
    if (!snapshotId || buildInFlightRef.current || building) return;
    if (artifact.ownerType === "contact" && !artifact.contactId) return;
    buildInFlightRef.current = true;
    setBuilding(true);
    setBuildError(null);
    try {
      const url =
        artifact.ownerType === "self"
          ? "/api/self-profile/social-collect/build"
          : `/api/contacts/${encodeURIComponent(artifact.contactId || "")}/social-collect/build`;
      const res = await apiFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "分析没成功，稍后再试");
      }

      if (!mountedRef.current) return;

      if (artifact.ownerType === "self") {
        const draft = data?.fusionDraft;
        const count = Array.isArray(draft?.suggestions)
          ? draft.suggestions.length
          : 0;
        setBuiltPreview({
          createdCount: count,
          traits: [],
          isSelf: true,
          selfSuggestionsCount: count,
        });
        notifyAgentDataInvalidated({ scopes: ["self"] });
      } else {
        const createdTraits = Array.isArray(data?.createdTraits)
          ? data.createdTraits
          : [];
        setBuiltPreview({
          createdCount: createdTraits.length,
          traits: createdTraits.slice(0, 3).map((t: Record<string, string>) => ({
            category: String(t.category || ""),
            traitKey: String(t.traitKey || ""),
            traitValue: String(t.traitValue || ""),
          })),
        });
        if (artifact.contactId) {
          notifyAgentDataInvalidated({
            scopes: ["contact_bundle"],
            affectedContactIds: [artifact.contactId],
          });
        }
      }
    } catch (err) {
      if (mountedRef.current) {
        setBuildError(
          err instanceof Error ? err.message : "分析没成功，稍后再试"
        );
      }
    } finally {
      buildInFlightRef.current = false;
      if (mountedRef.current) {
        setBuilding(false);
      }
    }
  }, [artifact.contactId, artifact.ownerType, building, job.snapshotId, job.snapshotMeta?.id]);

  const isMediaPhase =
    job.status === "collecting" &&
    (job.phase === "selecting_media" || job.phase === "capturing_media");

  const badge = useMemo<{ tone: StatusBadgeTone; label: string }>(() => {
    if (jobMissing && !isTerminal) {
      return { tone: "neutral", label: "已结束" };
    }
    switch (job.status) {
      case "launching":
      case "navigating":
        return { tone: "info", label: "准备中" };
      case "collecting":
        return isMediaPhase
          ? { tone: "info", label: "看图中" }
          : { tone: "info", label: "读取中" };
      case "waiting_for_user":
        return { tone: "warning", label: "需要你" };
      case "completed":
        return { tone: "success", label: "已读完" };
      case "failed":
        return { tone: "danger", label: "没成功" };
      case "cancelled":
      default:
        return { tone: "neutral", label: "已取消" };
    }
  }, [isMediaPhase, isTerminal, job.status, jobMissing]);

  const sectionEntries = useMemo(() => {
    const keys: SocialSectionKey[] = ["posts", "recommends", "likes", "favorites"];
    return keys
      .filter((k) => job.requestedSections?.[k])
      .map((k) => ({
        key: k,
        label: SECTION_LABELS[k],
        progress: job.sectionProgress?.[k],
      }));
  }, [job.requestedSections, job.sectionProgress]);

  const totalCollected = useMemo(() => {
    if (job.snapshotMeta?.totalItems != null) return job.snapshotMeta.totalItems;
    return sectionEntries.reduce(
      (sum, entry) => sum + (entry.progress?.count || 0),
      0
    );
  }, [job.snapshotMeta?.totalItems, sectionEntries]);

  const countsLine = useMemo(() => {
    const parts: string[] = [];
    for (const entry of sectionEntries) {
      const count =
        job.snapshotMeta?.sectionCounts?.[entry.key] ?? entry.progress?.count ?? 0;
      if (count > 0 || job.status === "collecting") {
        parts.push(`${entry.label} ${count}`);
      }
    }
    return parts.join(" · ");
  }, [job.snapshotMeta?.sectionCounts, job.status, sectionEntries]);

  const collectingPct = useMemo(() => {
    if (isMediaPhase) {
      const total = job.mediaCaptureProgress?.total || 0;
      const captured = job.mediaCaptureProgress?.captured || 0;
      if (total > 0) return Math.min(100, Math.round((captured / total) * 100));
      return 35;
    }
    if (sectionEntries.length === 0) return 30;
    const done = sectionEntries.filter(
      (e) =>
        e.progress?.status === "collected" ||
        e.progress?.status === "partial" ||
        e.progress?.status === "empty" ||
        e.progress?.status === "skipped" ||
        e.progress?.status === "login_required" ||
        e.progress?.status === "private" ||
        e.progress?.status === "unsupported"
    ).length;
    return Math.max(12, Math.min(95, Math.round(((done + 0.35) / sectionEntries.length) * 100)));
  }, [isMediaPhase, job.mediaCaptureProgress, sectionEntries]);

  const platformLabel = PLATFORM_LABELS[artifact.platform] || "主页";
  const subtitle = [platformLabel, artifact.contactNickname || (artifact.ownerType === "self" ? "我" : "")]
    .filter(Boolean)
    .join(" · ");

  const defaultFooterTarget: AgentActionLinkTarget | undefined =
    artifact.ownerType === "self"
      ? { view: "self" }
      : artifact.contactId
        ? {
            view: "contact",
            contactId: artifact.contactId,
            openRelationDrawer: true,
            relationTab: "profile",
          }
        : undefined;

  const footerLinkObj =
    artifact.link && isSeeCueTargetValid(artifact.link.target, contacts)
      ? {
          label: artifact.link.label,
          href: artifact.link.href,
          target: artifact.link.target,
        }
      : defaultFooterTarget && isSeeCueTargetValid(defaultFooterTarget, contacts)
        ? {
            label:
              artifact.ownerType === "self"
                ? "查看我的说话风格"
                : "查看 TA 的档案",
            target: defaultFooterTarget,
          }
        : undefined;

  const waitTitle =
    job.waitReason === "captcha"
      ? "遇到验证，需要你处理"
      : job.waitReason === "single_post"
        ? "打开的是单条内容"
        : "需要先登录一下";

  const snapshotId = job.snapshotId || job.snapshotMeta?.id;
  const framesCaptured = job.mediaCaptureProgress?.framesCaptured || 0;

  return (
    <ArtifactShell
      icon={Globe}
      kindLabel={artifact.ownerType === "self" ? "读我的主页" : "读 TA 主页"}
      subtitle={subtitle}
      headerRight={
        <div aria-live="polite">
          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
        </div>
      }
      footerLink={footerLinkObj}
      onNavigate={onNavigate}
    >
      <div className="space-y-3">
        {jobMissing && !isTerminal && (
          <p className="text-[13px] text-fg-muted">
            采集任务已结束或已过期，可前往档案查看最新快照。
          </p>
        )}

        {!jobMissing && (job.status === "launching" || job.status === "navigating") && (
          <>
            <div className="h-1 w-full overflow-hidden rounded-full bg-surface-2">
              <div className="h-full w-1/3 rounded-full bg-accent motion-safe:animate-progress-flow" />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
              <span>{job.pageHint || "正在打开主页…"}</span>
              <Button
                variant="ghost"
                size="sm"
                loading={actionPending === "cancel"}
                disabled={Boolean(actionPending)}
                onClick={() => void sendAction("cancel")}
                className="h-7 px-2 text-xs"
              >
                取消
              </Button>
            </div>
          </>
        )}

        {!jobMissing && job.status === "collecting" && !isMediaPhase && (
          <>
            <div className="h-1 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-500"
                style={{ width: `${collectingPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
              <span>{job.pageHint || "正在读取主页内容…"}</span>
              {countsLine && (
                <span className="shrink-0 tabular-nums">{countsLine}</span>
              )}
            </div>
            {sectionEntries.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-secondary">
                {sectionEntries.map(({ key, label, progress }) => {
                  const st = progress?.status;
                  return (
                    <span
                      key={key}
                      className="inline-flex items-center gap-1 tabular-nums"
                    >
                      {st === "collecting" ? (
                        <Loader2
                          className="size-3 text-accent-fg motion-safe:animate-spin"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : st === "collected" || st === "partial" ? (
                        <Check
                          className="size-3 text-success-fg"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <CircleMinus
                          className="size-3 text-fg-subtle"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span>{label}</span>
                      <span className="text-fg-subtle">{progress?.count ?? 0}</span>
                    </span>
                  );
                })}
              </div>
            )}
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <Button
                variant="subtle"
                size="sm"
                loading={actionPending === "finish_early"}
                disabled={Boolean(actionPending) || Boolean(job.finishEarlyRequested)}
                onClick={() => void sendAction("finish_early")}
                className="h-7 px-2.5 text-xs"
              >
                {job.finishEarlyRequested ? "正在收尾…" : "先停在这"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                loading={actionPending === "cancel"}
                disabled={Boolean(actionPending)}
                onClick={() => void sendAction("cancel")}
                className="h-7 px-2 text-xs"
              >
                取消
              </Button>
            </div>
          </>
        )}

        {!jobMissing && isMediaPhase && (
          <>
            <div className="h-1 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-500"
                style={{ width: `${collectingPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
              <span className="tabular-nums">
                {job.phase === "selecting_media"
                  ? "正在挑选值得看的图片…"
                  : `正在看第 ${job.mediaCaptureProgress?.captured ?? 0} / ${job.mediaCaptureProgress?.total ?? 0} 张图`}
              </span>
            </div>
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <Button
                variant="subtle"
                size="sm"
                loading={actionPending === "skip_deep_dive"}
                disabled={Boolean(actionPending)}
                onClick={() => void sendAction("skip_deep_dive")}
                className="h-7 px-2.5 text-xs"
              >
                跳过看图
              </Button>
              <Button
                variant="ghost"
                size="sm"
                loading={actionPending === "cancel"}
                disabled={Boolean(actionPending)}
                onClick={() => void sendAction("cancel")}
                className="h-7 px-2 text-xs"
              >
                取消
              </Button>
            </div>
          </>
        )}

        {!jobMissing && job.status === "waiting_for_user" && (
          <>
            <div className="rounded-xl border border-warning-border bg-warning-bg px-3.5 py-2.5">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-warning-fg">
                <Hand className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{waitTitle}</span>
              </p>
              {job.waitMessage && (
                <p className="mt-1 text-xs leading-relaxed text-fg-secondary">
                  {job.waitMessage}
                </p>
              )}
              {job.waitRetryNotice && (
                <p className="mt-1 text-[11px] text-fg-subtle">
                  {job.waitRetryNotice}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {!job.windowVisible && (
                <Button
                  variant="subtle"
                  size="sm"
                  icon={AppWindow}
                  loading={actionPending === "open_visible"}
                  disabled={Boolean(actionPending)}
                  onClick={() => void sendAction("open_visible")}
                >
                  {job.waitReason === "captcha"
                    ? isMobile
                      ? "打开页面处理"
                      : "打开窗口处理"
                    : isMobile
                      ? "打开页面登录"
                      : "打开窗口登录"}
                </Button>
              )}
              <Button
                variant="subtle"
                size="sm"
                icon={Play}
                loading={actionPending === "resume"}
                disabled={Boolean(actionPending)}
                onClick={() => void sendAction("resume")}
              >
                我已处理，继续
              </Button>
              {job.waitReason === "single_post" && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={ScanLine}
                  loading={actionPending === "capture_current"}
                  disabled={Boolean(actionPending)}
                  onClick={() => void sendAction("capture_current")}
                >
                  抓取当前页
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                loading={actionPending === "cancel"}
                disabled={Boolean(actionPending)}
                onClick={() => void sendAction("cancel")}
                className="ml-auto"
              >
                取消
              </Button>
            </div>
          </>
        )}

        {job.status === "completed" && (
          <>
            <p className="text-[13px] tabular-nums text-fg-secondary">
              读到 {totalCollected} 条内容
              {countsLine ? `（${countsLine}）` : ""}
              {framesCaptured > 0 ? `，共看了 ${framesCaptured} 张图` : ""}
            </p>

            {snapshotId && !builtPreview && (
              <div className="flex items-center gap-2">
                <Button
                  variant="subtle"
                  size="sm"
                  icon={ScanSearch}
                  loading={building}
                  disabled={building}
                  onClick={() => void handleBuildProfile()}
                >
                  {building
                    ? "正在分析…"
                    : artifact.ownerType === "self"
                      ? "AI 提炼我的画像"
                      : "AI 生成画像分析"}
                </Button>
              </div>
            )}

            {buildError && (
              <p className="flex items-center gap-1.5 text-xs text-danger-fg">
                <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{buildError}</span>
              </p>
            )}

            {builtPreview && (
              <div className="space-y-2 border-t border-line pt-2.5">
                {builtPreview.isSelf ? (
                  <p className="text-[13px] tabular-nums text-fg-secondary">
                    已生成 {builtPreview.selfSuggestionsCount ?? 0} 条融合建议，可以去「我的说话风格」逐条核对。
                  </p>
                ) : (
                  <>
                    <p className="text-xs tabular-nums text-fg-muted">
                      新增了 {builtPreview.createdCount} 条待确认印象：
                    </p>
                    {builtPreview.traits.length > 0 && (
                      <ul className="space-y-1.5">
                        {builtPreview.traits.map((t, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-[13px] text-fg-secondary"
                          >
                            <StatusBadge tone="info" className="mt-0.5">
                              待确认
                            </StatusBadge>
                            <span className="min-w-0 flex-1">
                              <span className="text-fg-muted">{t.traitKey}：</span>
                              {t.traitValue}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="text-xs text-fg-subtle">
                      新印象都先标成待确认，可以去档案里逐条确认。
                    </p>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {job.status === "failed" && (
          <div className="space-y-2.5">
            <p className="flex items-start gap-1.5 text-[13px] text-danger-fg">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{job.errorMessage || "这次没能顺利读完，可以稍后重试或改用截图。"}</span>
            </p>
            {(onRetryUrl && artifact.normalizedUrl) || onSwitchToImageUpload ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {onRetryUrl && artifact.normalizedUrl && (
                  <Button
                    variant="subtle"
                    size="sm"
                    icon={RotateCcw}
                    onClick={() => onRetryUrl(artifact.normalizedUrl)}
                  >
                    重试
                  </Button>
                )}
                {onSwitchToImageUpload && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={ImagePlus}
                    onClick={onSwitchToImageUpload}
                  >
                    改为上传截图
                  </Button>
                )}
              </div>
            ) : null}
          </div>
        )}

        {job.status === "cancelled" && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-fg-muted">这次读取已取消。</p>
            {onRetryUrl && artifact.normalizedUrl && (
              <Button
                variant="ghost"
                size="sm"
                icon={RotateCcw}
                onClick={() => onRetryUrl(artifact.normalizedUrl)}
              >
                重试
              </Button>
            )}
          </div>
        )}

        {actionError && (
          <p className="flex items-center gap-1.5 text-xs text-danger-fg">
            <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{actionError}</span>
          </p>
        )}
      </div>
    </ArtifactShell>
  );
}
