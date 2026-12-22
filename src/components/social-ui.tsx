"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  Globe,
  Heart,
  Inbox,
  Loader2,
  Lock,
  Megaphone,
  Minus,
  PenLine,
  RefreshCw,
  Square,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { SOCIAL_PLATFORM_META } from "@/lib/social/url-client";
import { isTopOverlay, popOverlay, pushOverlay } from "./ui/overlay-stack";
import {
  ALL_SOCIAL_SECTION_KEYS,
  type SocialBrowserRuntimeStatus,
  type SocialBusyJobSummary,
  type SocialCollectJobState,
  type SocialCollectPhase,
  type SocialPlatform,
  type SocialSectionKey,
  type SocialSectionStatus,
  type SocialSourceSection,
  type TraitEvidenceRef,
} from "@/types/domain";

const VALID_PLATFORMS = new Set<SocialPlatform>(["douyin", "xiaohongshu", "weibo"]);
const VALID_SOURCE_SECTIONS = new Set<SocialSourceSection>([
  "profile",
  "posts",
  "recommends",
  "likes",
  "favorites",
  "mixed",
  "manual",
]);

export function parseEvidenceRef(raw: string | null): TraitEvidenceRef | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

    const platform =
      typeof parsed.platform === "string" &&
      VALID_PLATFORMS.has(parsed.platform as SocialPlatform)
        ? (parsed.platform as SocialPlatform)
        : undefined;

    const sourceSection =
      typeof parsed.sourceSection === "string" &&
      VALID_SOURCE_SECTIONS.has(parsed.sourceSection as SocialSourceSection)
        ? (parsed.sourceSection as SocialSourceSection)
        : undefined;

    if (!platform && !sourceSection) return null;

    return {
      snapshotId: typeof parsed.snapshotId === "string" ? parsed.snapshotId : undefined,
      platform,
      sourceSection,
      assetIds: Array.isArray(parsed.assetIds)
        ? parsed.assetIds.filter((id): id is string => typeof id === "string")
        : undefined,
      sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : undefined,
      snippet: typeof parsed.snippet === "string" ? parsed.snippet : undefined,
    };
  } catch {
    return null;
  }
}

export function isPreferenceSection(section?: SocialSourceSection): boolean {
  return (
    section === "recommends" ||
    section === "likes" ||
    section === "favorites"
  );
}

export function isPersonaSection(section?: SocialSourceSection): boolean {
  return section === "profile" || section === "posts" || section === "mixed";
}

export function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m === 0) return `${s}s`;
  return `${m}分${String(s).padStart(2, "0")}秒`;
}

export function maskFilePath(filePath?: string): string {
  if (!filePath) return "未配置";
  const normalized = filePath.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 3) return normalized;
  return `${parts[0]}/…/${parts.slice(-2).join("/")}`;
}

export function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function getScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined") return "auto";
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}

export function getPlatformDotClass(platform: SocialPlatform): string {
  if (platform === "douyin") {
    return "bg-[#25F4EE] shadow-[1.5px_1px_0_#FE2C55] ring-1 ring-line";
  }
  if (platform === "xiaohongshu") {
    return "bg-[#FF2442] ring-1 ring-line";
  }
  return "bg-orange-500 ring-1 ring-line";
}

export function PlatformBadge({
  platform,
  size = "sm",
}: {
  platform: SocialPlatform;
  size?: "sm" | "md";
}) {
  const meta = SOCIAL_PLATFORM_META[platform];
  const colorClass =
    platform === "douyin"
      ? "bg-hover text-fg-secondary ring-line-strong"
      : platform === "xiaohongshu"
        ? "bg-[#FF2442]/10 text-[#be123c] ring-[#FF2442]/25 dark:bg-[#FF2442]/12 dark:text-[#FF8A9B] dark:ring-[#FF2442]/30"
        : "bg-orange-500/12 text-[#b45309] ring-orange-500/25 dark:text-[#ffb454] dark:ring-orange-400/30";
  const sizeClass =
    size === "md" ? "gap-2 px-2.5 py-1 text-xs" : "gap-1.5 px-2 py-0.5 text-[11px]";
  const dotSize = size === "md" ? "h-2 w-2" : "h-1.5 w-1.5";

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md font-medium ring-1 ring-inset ${colorClass} ${sizeClass}`}
    >
      <span
        className={`inline-block shrink-0 rounded-full ${dotSize} ${getPlatformDotClass(platform)}`}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}

type ExtendedSectionStatus = SocialSectionStatus | "pending" | "collecting";

const SECTION_STATUS_CONFIG: Record<
  ExtendedSectionStatus,
  {
    label: string;
    className: string;
    Icon: typeof CheckCircle2;
    spin?: boolean;
  }
> = {
  collected: {
    label: "已采集",
    className: "border-success-border bg-success-bg text-success-fg",
    Icon: CheckCircle2,
  },
  partial: {
    label: "部分采集",
    className: "border-warning-border bg-warning-bg text-warning-fg",
    Icon: AlertCircle,
  },
  private: {
    label: "对方未公开",
    className: "border-line bg-hover text-fg-muted",
    Icon: Lock,
  },
  login_required: {
    label: "需登录",
    className: "border-warning-border bg-warning-bg text-warning-fg",
    Icon: Lock,
  },
  empty: {
    label: "暂无内容",
    className: "border-line bg-hover-subtle text-fg-muted",
    Icon: Inbox,
  },
  unsupported: {
    label: "平台不支持",
    className: "border-line bg-hover-subtle text-fg-subtle",
    Icon: Ban,
  },
  skipped: {
    label: "已跳过",
    className: "border-dashed border-line-strong bg-transparent text-fg-subtle",
    Icon: Minus,
  },
  failed: {
    label: "采集失败",
    className: "border-danger-border bg-danger-bg text-danger-fg",
    Icon: XCircle,
  },
  pending: {
    label: "等待中",
    className: "border-line bg-hover-subtle text-fg-subtle",
    Icon: Clock,
  },
  collecting: {
    label: "采集中",
    className: "border-accent/35 bg-accent/10 text-accent-fg",
    Icon: Loader2,
    spin: true,
  },
};

export function SectionStatusBadge({
  status,
  className = "",
}: {
  status: ExtendedSectionStatus;
  className?: string;
}) {
  const cfg = SECTION_STATUS_CONFIG[status] ?? SECTION_STATUS_CONFIG.empty;
  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${cfg.className} ${className}`}
    >
      <Icon
        className={`h-2.5 w-2.5 ${cfg.spin ? "motion-safe:animate-spin" : ""}`}
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span>{cfg.label}</span>
    </span>
  );
}

function getPhaseOrderForPlatform(
  platform: SocialPlatform
): Array<SocialCollectPhase | "deep_dive"> {
  const meta = SOCIAL_PLATFORM_META[platform];
  const visibleSections = ALL_SOCIAL_SECTION_KEYS.filter(
    (key) => !meta.sections[key].hidden
  );
  return ["launching", "navigating", "profile", ...visibleSections, "deep_dive"];
}

export function CollectorStepper({ job }: { job: SocialCollectJobState }) {
  const meta = SOCIAL_PLATFORM_META[job.platform];
  const phaseOrder = getPhaseOrderForPlatform(job.platform);
  const normalizedPhase: SocialCollectPhase | "deep_dive" =
    job.phase === "selecting_media" || job.phase === "capturing_media"
      ? "deep_dive"
      : job.phase;
  const currentIdx = phaseOrder.indexOf(normalizedPhase);

  const steps: Array<{
    key: SocialCollectPhase | "deep_dive";
    label: string;
    state:
      | "done"
      | "active"
      | "waiting"
      | "warning"
      | "neutral"
      | "skipped"
      | "error"
      | "pending";
    countText?: string;
    neutralKind?: "private" | "empty";
    warningKind?: "lock" | "degraded";
  }> = phaseOrder.map((phaseKey, idx) => {
    if (phaseKey === "deep_dive") {
      const mp = job.mediaCaptureProgress;
      const label = "精选视觉";
      if (mp) {
        if (mp.status === "skipped") {
          return {
            key: phaseKey,
            label,
            state: "skipped",
            countText:
              mp.skipReason === "no_candidates"
                ? "无需深挖"
                : mp.skipReason === "user_skipped"
                  ? "已跳过"
                  : mp.skipReason === "limit_zero"
                    ? "上限 0"
                    : "已关闭",
          };
        }
        if (mp.status === "selecting") {
          return {
            key: phaseKey,
            label,
            state: "active",
            countText: "筛选中",
          };
        }
        if (mp.status === "capturing") {
          return {
            key: phaseKey,
            label,
            state: "active",
            countText:
              mp.total > 0 ? `${mp.captured}/${mp.total} 条` : "抓取中",
          };
        }
        if (mp.status === "degraded") {
          return {
            key: phaseKey,
            label,
            state: "warning",
            warningKind: "degraded",
            countText:
              mp.degradedCount > 0
                ? `${mp.captured} 条 · ${mp.degradedCount} 降级`
                : `${mp.captured} 条 · 部分失败`,
          };
        }
        if (mp.status === "done") {
          return {
            key: phaseKey,
            label,
            state: "done",
            countText:
              mp.framesCaptured > 0
                ? `${mp.captured} 条 · ${mp.framesCaptured} 帧`
                : `${mp.captured} 条`,
          };
        }
      }
      if (job.status === "completed") {
        return { key: phaseKey, label, state: "done", countText: "已完成" };
      }
      if (job.phase === "selecting_media") {
        return { key: phaseKey, label, state: "active", countText: "筛选中" };
      }
      if (job.phase === "capturing_media") {
        return { key: phaseKey, label, state: "active", countText: "抓取中" };
      }
      if (job.status === "failed" || job.status === "cancelled") {
        return { key: phaseKey, label, state: "pending", countText: "未执行" };
      }
      return { key: phaseKey, label, state: "pending", countText: "等待" };
    }

    const label =
      phaseKey === "launching"
        ? "打开浏览器"
        : phaseKey === "navigating"
          ? "访问主页"
          : phaseKey === "profile"
            ? "主页资料"
            : meta.sections[phaseKey as SocialSectionKey].label;

    const isSection =
      phaseKey === "posts" ||
      phaseKey === "recommends" ||
      phaseKey === "likes" ||
      phaseKey === "favorites";
    const secProgress = isSection ? job.sectionProgress[phaseKey] : null;

    if (secProgress) {
      if (secProgress.status === "skipped" || secProgress.status === "unsupported") {
        return {
          key: phaseKey,
          label,
          state: "skipped",
          countText: secProgress.status === "unsupported" ? "不支持" : "跳过",
        };
      }
      if (secProgress.status === "failed") {
        return {
          key: phaseKey,
          label,
          state: "error",
          countText: "失败",
        };
      }
      if (secProgress.status === "collecting") {
        return {
          key: phaseKey,
          label,
          state: job.status === "waiting_for_user" ? "waiting" : "active",
          countText: secProgress.count > 0 ? `${secProgress.count} 条` : "读取中",
        };
      }
      if (secProgress.status === "login_required") {
        return {
          key: phaseKey,
          label,
          state: "warning",
          countText: "需登录",
        };
      }
      if (secProgress.status === "private") {
        return {
          key: phaseKey,
          label,
          state: "neutral",
          neutralKind: "private",
          countText: "未公开",
        };
      }
      if (secProgress.status === "empty") {
        return {
          key: phaseKey,
          label,
          state: "neutral",
          neutralKind: "empty",
          countText: "0 条",
        };
      }
      if (secProgress.status === "collected" || secProgress.status === "partial") {
        return {
          key: phaseKey,
          label,
          state: "done",
          countText: `${secProgress.count} 条`,
        };
      }
    }

    if (job.status === "completed") {
      return { key: phaseKey, label, state: "done" };
    }
    if (idx < currentIdx) {
      return { key: phaseKey, label, state: "done" };
    }
    if (idx === currentIdx) {
      if (job.status === "waiting_for_user") {
        return { key: phaseKey, label, state: "waiting", countText: "待操作" };
      }
      if (job.status === "failed" || job.status === "cancelled") {
        return { key: phaseKey, label, state: "error" };
      }
      return { key: phaseKey, label, state: "active", countText: "进行中" };
    }
    return { key: phaseKey, label, state: "pending" };
  });

  return (
    <div
      className={`grid gap-2 ${
        phaseOrder.length >= 8
          ? "grid-cols-4 lg:grid-cols-8"
          : phaseOrder.length === 7
            ? "grid-cols-4 lg:grid-cols-7"
            : "grid-cols-3 sm:grid-cols-6"
      }`}
      aria-label="采集步骤进度"
    >
      {steps.map((step, i) => {
        const cardStyle =
          step.state === "done"
            ? "border-success-border bg-success-bg text-success-fg"
            : step.state === "active"
              ? "border-accent/45 bg-accent/10 text-fg"
              : step.state === "waiting"
                ? "border-warning-border bg-warning-bg text-warning-fg"
                : step.state === "warning"
                  ? "border-warning-border bg-warning-bg text-warning-fg"
                  : step.state === "neutral"
                    ? "border-line bg-hover-subtle text-fg-muted"
                    : step.state === "skipped"
                      ? "border-dashed border-line bg-transparent text-fg-subtle"
                      : step.state === "error"
                        ? "border-danger-border bg-danger-bg text-danger-fg"
                        : "border-line bg-canvas text-fg-subtle";

        return (
          <div
            key={step.key}
            className={`relative flex flex-col justify-between rounded-lg border px-2.5 py-2 transition-colors ${cardStyle}`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] tabular-nums opacity-65">0{i + 1}</span>
              {step.state === "done" ? (
                <Check className="h-3 w-3 text-success-fg" strokeWidth={1.75} aria-hidden="true" />
              ) : step.state === "active" ? (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-accent opacity-75 motion-safe:animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
                </span>
              ) : step.state === "waiting" ? (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-warning-fg opacity-75 motion-safe:animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-warning-fg" />
                </span>
              ) : step.state === "warning" ? (
                step.warningKind === "degraded" ? (
                  <AlertTriangle className="h-3 w-3 text-warning-fg" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Lock className="h-3 w-3 text-warning-fg" strokeWidth={1.75} aria-hidden="true" />
                )
              ) : step.state === "neutral" ? (
                step.neutralKind === "private" ? (
                  <Lock className="h-3 w-3 text-fg-muted" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Inbox className="h-3 w-3 text-fg-muted" strokeWidth={1.75} aria-hidden="true" />
                )
              ) : step.state === "error" ? (
                <XCircle className="h-3 w-3 text-danger-fg" strokeWidth={1.75} aria-hidden="true" />
              ) : step.state === "skipped" ? (
                <Minus className="h-3 w-3 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-line-strong" />
              )}
            </div>
            <div className="mt-1.5 truncate text-[11px] font-medium" title={step.label}>
              {step.label}
            </div>
            <div
              className="mt-0.5 h-3.5 truncate text-[10px] tabular-nums opacity-75"
              title={step.countText || (step.state === "done" ? "已完成" : undefined)}
            >
              {step.countText || (step.state === "done" ? "已完成" : "")}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function getSourceSectionLabel(
  platform: SocialPlatform | undefined,
  sourceSection: SocialSourceSection | undefined
): string {
  if (!sourceSection) return "主页";
  if (sourceSection === "profile") return "主页资料";
  if (sourceSection === "mixed") return "综合展示面";
  if (sourceSection === "manual") return "手工补充";
  if (platform) {
    return SOCIAL_PLATFORM_META[platform].sections[sourceSection as SocialSectionKey].label;
  }
  return sourceSection === "posts"
    ? "作品"
    : sourceSection === "recommends"
      ? "推荐"
      : sourceSection === "likes"
        ? "点赞"
        : "收藏";
}

export function EvidenceSourceChip({
  evidenceRef,
}: {
  evidenceRef: string | null;
}) {
  const ref = parseEvidenceRef(evidenceRef);
  if (!ref) return null;

  const section = ref.sourceSection;
  const platform = ref.platform;
  const isRecommend = section === "recommends";
  const isPref = isPreferenceSection(section);
  const isManual = section === "manual";

  const sectionLabel = getSourceSectionLabel(platform, section);
  const platformLabel = platform ? SOCIAL_PLATFORM_META[platform].label : "";
  const text = isRecommend
    ? `${platformLabel || "抖音"} · 推荐`
    : platformLabel
      ? `${platformLabel} · ${sectionLabel}`
      : sectionLabel;

  const colorClass = isRecommend
    ? "border border-accent/35 bg-accent/[0.12] text-accent-fg"
    : isPref
      ? "border border-accent/25 bg-accent/[0.08] text-accent-fg"
      : "border border-line bg-hover-subtle text-fg-muted";

  const title = isRecommend
    ? "来自对方在抖音主动「推荐」的作品：公开背书的较强兴趣与价值共鸣信号"
    : isPref
      ? "被动偏好信号，通常比主动发布更接近真实兴趣"
      : isManual
        ? "手工录入或截图提取"
        : "属于刻意展示面，可能经过包装";

  const Icon = isRecommend
    ? ThumbsUp
    : section === "likes"
      ? Heart
      : section === "favorites"
        ? Bookmark
        : isManual
          ? PenLine
          : Megaphone;

  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${colorClass}`}
    >
      {platform && (
        <span
          className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${getPlatformDotClass(platform)}`}
          aria-hidden="true"
        />
      )}
      <Icon className="h-2.5 w-2.5 shrink-0 opacity-85" strokeWidth={1.75} aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}

export interface BrowserStatusPillProps {
  browser: SocialBrowserRuntimeStatus | null;
  checking: boolean;
  statusError?: string | null;
  busyOtherJob: SocialBusyJobSummary | null;
  hasActiveJob: boolean;
  closingBrowser: boolean;
  onRefreshBrowser: () => void;
  onCloseBrowser: () => Promise<{ ok: boolean; error?: string }>;
  onSelectContact?: (contactId: string) => void;
  onSelectSelf?: () => void;
}

export function BrowserStatusPill({
  browser,
  checking,
  statusError,
  busyOtherJob,
  hasActiveJob,
  closingBrowser,
  onRefreshBrowser,
  onCloseBrowser,
  onSelectContact,
  onSelectSelf,
}: BrowserStatusPillProps) {
  const [open, setOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; right: number } | null>(null);
  const overlayId = useId();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmClose(false);
      setCloseError(null);
      setPanelPos(null);
      return;
    }

    pushOverlay(overlayId);

    const updatePos = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelWidth = Math.min(288, Math.max(180, vw - 24));
      const maxRight = Math.max(12, vw - panelWidth - 12);
      const right = Math.min(Math.max(12, vw - rect.right), maxRight);
      const rawTop = rect.bottom + 8;
      const panelHeight = panelRef.current?.offsetHeight ?? 260;
      const top =
        rawTop + panelHeight > vh - 12
          ? Math.max(12, rect.top - panelHeight - 8)
          : rawTop;
      setPanelPos({ top, right });
    };

    updatePos();
    const rafId = window.requestAnimationFrame(updatePos);

    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        wrapperRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTopOverlay(overlayId)) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handleOutside);
    window.addEventListener("keydown", handleEsc, true);
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      popOverlay(overlayId);
      document.removeEventListener("pointerdown", handleOutside);
      window.removeEventListener("keydown", handleEsc, true);
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [open, overlayId]);

  let dotClass = "bg-fg-subtle";
  let label = "检测浏览器…";
  let pillClass = "border-line bg-hover-subtle text-fg-secondary";

  if (busyOtherJob) {
    dotClass = "bg-warning-fg opacity-75 motion-safe:animate-ping";
    label = `正在为「${busyOtherJob.contactNickname}」采集`;
    pillClass = "border-warning-border bg-warning-bg text-warning-fg";
  } else if (checking && !browser) {
    dotClass = "bg-accent motion-safe:animate-pulse";
    label = "检测浏览器…";
  } else if (!browser && statusError) {
    dotClass = "bg-warning-fg";
    label = "浏览器状态获取失败";
    pillClass = "border-warning-border bg-warning-bg text-warning-fg";
  } else if (!browser) {
    dotClass = "bg-fg-subtle";
    label = "检测浏览器…";
  } else if (!browser.available) {
    dotClass = "bg-warning-fg";
    label = "未检测到浏览器";
    pillClass = "border-warning-border bg-warning-bg text-warning-fg";
  } else if (browser.windowOpen) {
    dotClass = "bg-accent";
    label = `${browser.browserName || "内建浏览器"} · 窗口已打开`;
    pillClass = "border-accent/35 bg-accent/[0.08] text-accent-fg";
  } else {
    dotClass = "bg-success-fg";
    label = `${browser.browserName || "浏览器"} · 就绪`;
    pillClass = "border-success-border bg-success-bg text-success-fg";
  }

  const handleCloseClick = async () => {
    setCloseError(null);
    if (hasActiveJob && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    setConfirmClose(false);
    const result = await onCloseBrowser();
    if (!result.ok) {
      setCloseError(result.error || "关闭内建浏览器失败，请稍后重试");
      return;
    }
    setOpen(false);
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors hover:brightness-110 ${pillClass}`}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {busyOtherJob && (
            <span className={`absolute inline-flex h-full w-full rounded-full ${dotClass}`} />
          )}
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              busyOtherJob ? "bg-warning-fg" : dotClass
            }`}
          />
        </span>
        <span className="max-w-[180px] truncate">{label}</span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        panelPos &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="内建浏览器状态"
            style={{ top: panelPos.top, right: panelPos.right }}
            className="fixed z-[55] w-[min(18rem,calc(100vw-1.5rem))] rounded-lg border border-line-strong bg-surface p-3.5 text-xs motion-safe:animate-fade-up"
          >
          <div className="flex items-center justify-between border-b border-line pb-2.5">
            <div className="flex items-center gap-2 font-medium text-fg">
              <Globe className="h-3.5 w-3.5 text-accent-fg" strokeWidth={1.75} aria-hidden="true" />
              内建采集浏览器
            </div>
            <span className="text-[10px] text-fg-muted">
              {!browser
                ? statusError
                  ? "获取失败"
                  : "检测中"
                : browser.windowOpen
                  ? "运行中"
                  : browser.available
                    ? "空闲"
                    : "未就绪"}
            </span>
          </div>

          <div className="mt-2.5 space-y-2 text-[11px]">
            {statusError && !browser && (
              <div className="rounded-lg border border-warning-border bg-warning-bg px-2.5 py-2 text-[11px] text-warning-fg">
                {statusError}，请点击下方「重新检测」重试。
              </div>
            )}
            <div className="flex items-start justify-between gap-2">
              <span className="shrink-0 text-fg-subtle">浏览器</span>
              <span className="text-right text-fg-secondary">
                {!browser
                  ? statusError
                    ? "暂无法获取"
                    : "检测中…"
                  : browser.available
                    ? browser.browserName || "已探测"
                    : "未找到可用内核"}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="shrink-0 text-fg-subtle">路径</span>
              <span
                className="truncate text-right font-mono text-[10px] text-fg-muted"
                title={browser?.executablePath || browser?.hint}
              >
                {browser ? maskFilePath(browser.executablePath) : "—"}
              </span>
            </div>
            <div className="rounded-md border border-line bg-canvas p-2 text-[11px] leading-relaxed text-fg-muted">
              独立持久化目录仅存放采集登录态（Cookie），不读取或修改你的日常浏览器数据。
            </div>

            {busyOtherJob && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg px-2.5 py-1.5 text-[11px] text-warning-fg">
                <span className="truncate">正为「{busyOtherJob.contactNickname}」采集</span>
                {(busyOtherJob.ownerType === "self" ? onSelectSelf : onSelectContact) && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      if (busyOtherJob.ownerType === "self") {
                        onSelectSelf?.();
                      } else {
                        onSelectContact?.(busyOtherJob.contactId);
                      }
                    }}
                    className="shrink-0 font-medium text-warning-fg underline hover:opacity-80"
                  >
                    查看
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 space-y-2 border-t border-line pt-2.5">
            {confirmClose && (
              <div className="rounded-md border border-danger-border bg-danger-bg px-2.5 py-2 text-[11px] text-danger-fg">
                当前有进行中的采集任务，关闭窗口会中止该任务，确定继续吗？
              </div>
            )}
            {closeError && (
              <div
                role="alert"
                className="rounded-md border border-danger-border bg-danger-bg px-2.5 py-2 text-[11px] text-danger-fg"
              >
                {closeError}
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRefreshBrowser}
                disabled={checking}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-[11px] text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${checking ? "motion-safe:animate-spin" : ""}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                重新检测
              </button>
              <button
                type="button"
                onClick={handleCloseClick}
                disabled={!browser?.windowOpen || closingBrowser}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-35 ${
                  confirmClose
                    ? "bg-rose-600 text-white hover:bg-rose-700"
                    : "border border-line bg-surface-2 text-fg-secondary hover:border-danger-border hover:text-danger-fg"
                }`}
              >
                {closingBrowser ? (
                  <Loader2 className="h-3 w-3 motion-safe:animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Square className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                )}
                {confirmClose ? "确认关闭" : "关闭内建浏览器"}
              </button>
            </div>
          </div>
          </div>,
          document.body
        )}
    </div>
  );
}
