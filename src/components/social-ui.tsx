"use client";

import { useEffect, useRef, useState } from "react";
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
    return "bg-[#25F4EE] shadow-[1.5px_1px_0_#FE2C55]";
  }
  if (platform === "xiaohongshu") {
    return "bg-[#FF2442]";
  }
  return "bg-orange-400";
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
      ? "bg-white/[0.06] text-zinc-100 ring-white/15"
      : platform === "xiaohongshu"
        ? "bg-[#FF2442]/12 text-[#FF8A9B] ring-[#FF2442]/30"
        : "bg-orange-500/12 text-orange-200 ring-orange-400/30";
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
    className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
    Icon: CheckCircle2,
  },
  partial: {
    label: "部分采集",
    className: "border-amber-500/25 bg-amber-500/10 text-amber-300",
    Icon: AlertCircle,
  },
  private: {
    label: "对方未公开",
    className: "border-white/10 bg-white/[0.06] text-zinc-400",
    Icon: Lock,
  },
  login_required: {
    label: "需登录",
    className: "border-amber-500/30 bg-amber-500/12 text-amber-200",
    Icon: Lock,
  },
  empty: {
    label: "暂无内容",
    className: "border-white/10 bg-white/[0.03] text-zinc-400",
    Icon: Inbox,
  },
  unsupported: {
    label: "平台不支持",
    className: "border-white/10 bg-white/[0.03] text-zinc-500",
    Icon: Ban,
  },
  skipped: {
    label: "已跳过",
    className: "border-dashed border-white/15 bg-transparent text-zinc-500",
    Icon: Minus,
  },
  failed: {
    label: "采集失败",
    className: "border-rose-500/30 bg-rose-500/12 text-rose-300",
    Icon: XCircle,
  },
  pending: {
    label: "等待中",
    className: "border-white/10 bg-white/[0.03] text-zinc-500",
    Icon: Clock,
  },
  collecting: {
    label: "采集中",
    className: "border-indigo-400/35 bg-indigo-500/15 text-indigo-200",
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
      <Icon className={`h-2.5 w-2.5 ${cfg.spin ? "animate-spin" : ""}`} />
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
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
            : step.state === "active"
              ? "border-indigo-400/50 bg-indigo-500/15 text-indigo-100 ring-1 ring-indigo-400/30"
              : step.state === "waiting"
                ? "border-amber-400/50 bg-amber-500/15 text-amber-100 ring-1 ring-amber-400/30"
                : step.state === "warning"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                  : step.state === "neutral"
                    ? "border-white/10 bg-white/[0.03] text-zinc-400"
                    : step.state === "skipped"
                      ? "border-dashed border-white/12 bg-white/[0.015] text-zinc-500"
                      : step.state === "error"
                        ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
                        : "border-white/10 bg-[#0b0d12]/70 text-zinc-500";

        return (
          <div
            key={step.key}
            className={`relative flex flex-col justify-between rounded-xl border px-2.5 py-2 transition ${cardStyle}`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] tabular-nums opacity-65">0{i + 1}</span>
              {step.state === "done" ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : step.state === "active" ? (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75 motion-safe:animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-indigo-400" />
                </span>
              ) : step.state === "waiting" ? (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75 motion-safe:animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
                </span>
              ) : step.state === "warning" ? (
                step.warningKind === "degraded" ? (
                  <AlertTriangle className="h-3 w-3 text-amber-400" />
                ) : (
                  <Lock className="h-3 w-3 text-amber-400" />
                )
              ) : step.state === "neutral" ? (
                step.neutralKind === "private" ? (
                  <Lock className="h-3 w-3 text-zinc-400" />
                ) : (
                  <Inbox className="h-3 w-3 text-zinc-400" />
                )
              ) : step.state === "error" ? (
                <XCircle className="h-3 w-3 text-rose-400" />
              ) : step.state === "skipped" ? (
                <Minus className="h-3 w-3 text-zinc-600" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-white/15" />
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
    ? "border border-indigo-400/35 bg-indigo-500/15 text-indigo-100"
    : isPref
      ? "border border-indigo-400/25 bg-indigo-500/10 text-indigo-200"
      : "border border-white/10 bg-white/[0.03] text-zinc-400";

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
      <Icon className="h-2.5 w-2.5 shrink-0 opacity-85" />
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
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmClose(false);
      setCloseError(null);
      return;
    }
    const handleOutside = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  let dotClass = "bg-zinc-400";
  let label = "检测浏览器…";
  let pillClass = "border-white/10 bg-white/[0.04] text-zinc-300";

  if (busyOtherJob) {
    dotClass = "bg-amber-400 opacity-75 motion-safe:animate-ping";
    label = `正在为「${busyOtherJob.contactNickname}」采集`;
    pillClass = "border-amber-500/35 bg-amber-500/12 text-amber-200";
  } else if (checking && !browser) {
    dotClass = "bg-indigo-400 motion-safe:animate-pulse";
    label = "检测浏览器…";
  } else if (!browser && statusError) {
    dotClass = "bg-amber-400";
    label = "浏览器状态获取失败";
    pillClass = "border-amber-500/30 bg-amber-500/10 text-amber-200";
  } else if (!browser) {
    dotClass = "bg-zinc-400";
    label = "检测浏览器…";
  } else if (!browser.available) {
    dotClass = "bg-amber-400";
    label = "未检测到浏览器";
    pillClass = "border-amber-500/30 bg-amber-500/10 text-amber-200";
  } else if (browser.windowOpen) {
    dotClass = "bg-indigo-400";
    label = `${browser.browserName || "内建浏览器"} · 窗口已打开`;
    pillClass = "border-indigo-400/35 bg-indigo-500/12 text-indigo-200";
  } else {
    dotClass = "bg-emerald-400";
    label = `${browser.browserName || "浏览器"} · 就绪`;
    pillClass = "border-emerald-500/25 bg-emerald-500/10 text-emerald-200";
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
        className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium transition hover:brightness-110 ${pillClass}`}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {busyOtherJob && (
            <span className={`absolute inline-flex h-full w-full rounded-full ${dotClass}`} />
          )}
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              busyOtherJob ? "bg-amber-400" : dotClass
            }`}
          />
        </span>
        <span className="max-w-[180px] truncate">{label}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="内建浏览器状态"
          className="absolute left-0 top-full z-30 mt-2 w-[min(18rem,calc(100vw-2.5rem))] rounded-xl border border-white/12 bg-[#161a26] p-3.5 text-xs shadow-2xl shadow-black/50 motion-safe:animate-fade-up sm:left-auto sm:right-0"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2 font-medium text-white">
              <Globe className="h-3.5 w-3.5 text-indigo-400" />
              内建采集浏览器
            </div>
            <span className="text-[10px] text-zinc-400">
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
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                {statusError}，请点击下方「重新检测」重试。
              </div>
            )}
            <div className="flex items-start justify-between gap-2">
              <span className="shrink-0 text-zinc-500">浏览器</span>
              <span className="text-right text-zinc-200">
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
              <span className="shrink-0 text-zinc-500">路径</span>
              <span
                className="truncate text-right font-mono text-[10px] text-zinc-400"
                title={browser?.executablePath || browser?.hint}
              >
                {browser ? maskFilePath(browser.executablePath) : "—"}
              </span>
            </div>
            <div className="rounded-lg border border-white/8 bg-[#0b0d12]/80 p-2 text-[10px] leading-relaxed text-zinc-400">
              独立持久化目录仅存放采集登录态（Cookie），不读取或修改你的日常浏览器数据。
            </div>

            {busyOtherJob && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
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
                    className="shrink-0 font-medium text-amber-100 underline hover:text-white"
                  >
                    查看
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 space-y-2 border-t border-white/10 pt-2.5">
            {confirmClose && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
                当前有进行中的采集任务，关闭窗口会中止该任务，确定继续吗？
              </div>
            )}
            {closeError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200"
              >
                {closeError}
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRefreshBrowser}
                disabled={checking}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${checking ? "animate-spin" : ""}`} />
                重新检测
              </button>
              <button
                type="button"
                onClick={handleCloseClick}
                disabled={!browser?.windowOpen || closingBrowser}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-35 ${
                  confirmClose
                    ? "bg-rose-600 text-white hover:bg-rose-500"
                    : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:border-rose-400/40 hover:text-rose-200"
                }`}
              >
                {closingBrowser ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Square className="h-3 w-3" />
                )}
                {confirmClose ? "确认关闭" : "关闭内建浏览器"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
