"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  Copy,
  Globe,
  HardDriveDownload,
  History,
  KeyRound,
  NotebookPen,
  ScanFace,
  Settings2,
  Shield,
  UserCircle2,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { openQuickKeyModal } from "@/lib/settings-nav";
import { getRuntimeDeploymentMode } from "@/lib/api-client";
import { buildSeeCueHref, parseSeecueLink } from "@/lib/agent/links";
import type {
  AgentActionLinkIconKind,
  AgentActionLinkTarget,
} from "@/lib/agent/types";
import type { CoachStrategyOption, ContactRecord } from "@/types/domain";
import {
  getContactAvatarTone,
  getContactInitial,
} from "@/components/workbench/types";

export const RISK_DOT_CLASS: Record<CoachStrategyOption["riskLevel"], string> = {
  conservative: "bg-success-fg",
  balanced: "bg-accent",
  bold: "bg-warning-fg",
};

export const RISK_LABEL_FALLBACK: Record<
  CoachStrategyOption["riskLevel"],
  string
> = {
  conservative: "稳妥一点",
  balanced: "自然接话",
  bold: "轻推一步",
};

export function resolveContact(
  contacts: ContactRecord[],
  contactId?: string | null
): ContactRecord | null {
  if (!contactId) return null;
  return contacts.find((c) => c.id === contactId) ?? null;
}

export function isSeeCueTargetValid(
  target: AgentActionLinkTarget,
  contacts: ContactRecord[],
  href?: string
): boolean {
  return Boolean(resolveAgentLinkTarget(target, contacts, href));
}

export function resolveAgentLinkTarget(
  target: AgentActionLinkTarget | undefined,
  contacts?: ContactRecord[],
  href?: string
): AgentActionLinkTarget | null {
  try {
    const deploymentMode = getRuntimeDeploymentMode();
    const normalized = target && parseSeecueLink(buildSeeCueHref(target), deploymentMode);
    if (target && !normalized) return null;
    const parsed = href === undefined ? normalized : parseSeecueLink(href, deploymentMode);
    if (!parsed || (normalized && buildSeeCueHref(normalized) !== buildSeeCueHref(parsed))) return null;
    if (parsed.view === "contact" && contacts && !contacts.some(({ id }) => id === parsed.contactId)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function ContactTag({
  contact,
  compact = false,
  onClick,
  className,
}: {
  contact: { id: string; nickname: string };
  compact?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const inner = (
    <>
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full text-[9px] font-medium leading-none",
          compact ? "size-3.5" : "size-4",
          getContactAvatarTone(contact.id)
        )}
        aria-hidden="true"
      >
        {getContactInitial(contact.nickname)}
      </span>
      <span className="max-w-[96px] truncate">{contact.nickname}</span>
    </>
  );

  const sharedClasses = cn(
    "inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-2 text-[11px] text-fg-muted",
    compact ? "h-5 px-1.5" : "h-5.5 px-1.5 pr-2",
    onClick &&
      "transition-colors hover:bg-hover-strong hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
    className
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={sharedClasses}>
        {inner}
      </button>
    );
  }

  return <span className={sharedClasses}>{inner}</span>;
}

export function KeyMissingPill({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => openQuickKeyModal()}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-warning-border bg-warning-bg px-2.5 text-xs text-warning-fg transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
        className
      )}
    >
      <KeyRound className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span>未连 AI</span>
      <ArrowRight
        className="size-3 shrink-0 max-md:hidden"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </button>
  );
}

export type StatusBadgeTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "neutral";

const STATUS_BADGE_CLASSES: Record<StatusBadgeTone, string> = {
  success: "border-success-border bg-success-bg text-success-fg",
  warning: "border-warning-border bg-warning-bg text-warning-fg",
  danger: "border-danger-border bg-danger-bg text-danger-fg",
  info: "border-info-border bg-info-bg text-info-fg",
  neutral: "border-line bg-surface-2 text-fg-muted",
};

export function StatusBadge({
  tone,
  children,
  className,
}: {
  tone: StatusBadgeTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium leading-none",
        STATUS_BADGE_CLASSES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function RiskTierLabel({
  riskLevel,
  riskLabel,
}: {
  riskLevel: CoachStrategyOption["riskLevel"];
  riskLabel?: string;
}) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-fg-muted">
      <span
        aria-hidden="true"
        className={cn("size-1.5 shrink-0 rounded-full", RISK_DOT_CLASS[riskLevel])}
      />
      <span>{riskLabel || RISK_LABEL_FALLBACK[riskLevel]}</span>
    </span>
  );
}

export function CopyGhostButton({
  text,
  label = "复制",
  copiedLabel = "已复制",
  className,
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1800);
    } catch {
      // Clipboard unavailable; fail silently
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
        copied
          ? "text-success-fg hover:text-success-fg"
          : "text-fg-muted hover:text-fg",
        className
      )}
    >
      {copied ? (
        <Check
          className="size-3.5 shrink-0 text-success-fg motion-safe:animate-copy-pop"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      ) : (
        <Copy className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      )}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}

export function ReplyBubble({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleClick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1600);
    } catch {
      // ignore
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      title="点一下直接复制这句"
      className={cn(
        "max-w-[92%] cursor-pointer rounded-2xl rounded-br-[4px] border border-line-strong bg-bubble-cue-bg px-3.5 py-2 text-left text-[13px] leading-[1.6] text-fg transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
        copied && "border-success-border motion-safe:animate-cue-copied-flash",
        className
      )}
    >
      <span className="whitespace-pre-wrap break-words">{text}</span>
      {copied && (
        <span className="ml-2 inline-flex items-center gap-0.5 align-baseline text-[11px] font-medium text-success-fg">
          <Check
            className="size-3 shrink-0 motion-safe:animate-copy-pop"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          已复制
        </span>
      )}
    </button>
  );
}

export function InlineArrowLink({
  label,
  href,
  target,
  onClick,
  onNavigate,
  disabled = false,
  className,
}: {
  label: string;
  href?: string;
  target?: AgentActionLinkTarget;
  onClick?: () => void;
  onNavigate?: (target: AgentActionLinkTarget) => void;
  disabled?: boolean;
  className?: string;
}) {
  const resolved = resolveAgentLinkTarget(target, undefined, href);
  const canPress = !disabled && Boolean(onClick || (resolved && onNavigate));

  const handlePress = () => {
    if (!canPress) return;
    if (onClick) {
      onClick();
      return;
    }
    if (resolved && onNavigate) onNavigate(resolved);
  };

  return (
    <button
      type="button"
      disabled={!canPress}
      onClick={handlePress}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-sm text-xs text-fg-muted transition-colors hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:text-fg-subtle disabled:line-through",
        className
      )}
    >
      <span className="truncate">{label}</span>
      {!disabled && (
        <ArrowRight
          className="size-3.5 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      )}
    </button>
  );
}

export function getActionLinkIcon(iconKind: AgentActionLinkIconKind): LucideIcon {
  switch (iconKind) {
    case "profile":
      return ScanFace;
    case "memory":
      return NotebookPen;
    case "history":
      return History;
    case "cue":
      return AudioLines;
    case "self":
      return UserCircle2;
    case "settings_ai":
      return KeyRound;
    case "settings_collector":
      return Globe;
    case "settings_data":
      return HardDriveDownload;
    case "settings_advanced":
      return Settings2;
    case "guide":
      return BookOpen;
    case "about":
      return Shield;
    default:
      return ArrowRight;
  }
}

export function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diffMs = Math.max(0, now - timestamp);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "刚刚";
  if (diffMin < 60) return `${diffMin} 分钟前`;

  const targetDate = new Date(timestamp);
  const today = new Date(now);
  const startOfToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  ).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  if (timestamp >= startOfToday) {
    const hh = String(targetDate.getHours()).padStart(2, "0");
    const min = String(targetDate.getMinutes()).padStart(2, "0");
    return `${hh}:${min}`;
  }
  if (timestamp >= startOfYesterday) {
    return "昨天";
  }

  const mm = String(targetDate.getMonth() + 1).padStart(2, "0");
  const dd = String(targetDate.getDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

export function formatDurationSec(durationMs?: number): string {
  if (durationMs == null || !Number.isFinite(durationMs)) return "";
  if (durationMs < 1000) return "<1 秒";
  return `${Math.round(durationMs / 1000)} 秒`;
}

export interface ConversationGroup<T extends { updatedAt: number }> {
  label: string;
  items: T[];
}

export function groupConversationsByDate<T extends { updatedAt: number }>(
  list: T[]
): ConversationGroup<T>[] {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOf7Days = startOfToday - 6 * 24 * 60 * 60 * 1000;

  const buckets: ConversationGroup<T>[] = [
    { label: "今天", items: [] },
    { label: "昨天", items: [] },
    { label: "7 天内", items: [] },
    { label: "更早", items: [] },
  ];

  for (const item of list) {
    if (item.updatedAt >= startOfToday) {
      buckets[0].items.push(item);
    } else if (item.updatedAt >= startOfYesterday) {
      buckets[1].items.push(item);
    } else if (item.updatedAt >= startOf7Days) {
      buckets[2].items.push(item);
    } else {
      buckets[3].items.push(item);
    }
  }

  return buckets.filter((b) => b.items.length > 0);
}

