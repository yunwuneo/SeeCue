"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileImage,
  Film,
  ImageOff,
  ScanEye,
  ScanFace,
  X,
} from "lucide-react";
import { resolveMediaAssetUrl } from "@/lib/api-client";
import { openSettings } from "@/lib/settings-nav";
import { isTopOverlay, popOverlay, pushOverlay } from "./ui/overlay-stack";
import type {
  CachedSocialItemVisualInsight,
  SocialCapturedMediaRef,
  SocialMediaAnalysisSettings,
  SocialMediaSelectionReason,
} from "@/types/domain";

export interface LightboxMediaItem {
  assetId: string;
  kind: "image" | "cover" | "video_frame";
  timestampSec?: number;
  itemTitle?: string;
  visualSummary?: string;
}

export function formatMediaTimestamp(sec?: number): string {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function DeepDivePolicyStrip({
  policy,
  visionConfigured,
}: {
  policy: SocialMediaAnalysisSettings | null | undefined;
  visionConfigured: boolean;
}) {
  const summaryText = useMemo(() => {
    if (!policy) return "正在读取视觉深挖策略…";
    if (!policy.enabled) return "视觉深挖已关闭（仅采集文本与主页资料）";
    if (policy.maxItemsPerSnapshot <= 0) {
      return "视觉深挖上限为 0（等效关闭）";
    }
    const videoText = policy.enableVideoFrameCapture
      ? `视频抽 ${policy.maxFramesPerVideo} 帧`
      : "视频仅抓封面";
    return `智能视觉深挖：最多 ${policy.maxItemsPerSnapshot} 条作品 · 图文最多 ${policy.maxImagesPerItem} 张 · ${videoText}`;
  }, [policy]);

  const isOff = Boolean(
    policy && (!policy.enabled || policy.maxItemsPerSnapshot <= 0)
  );

  return (
    <div className="space-y-1.5 rounded-lg border border-line bg-surface-2/70 px-3 py-2 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`flex min-w-0 items-center gap-1.5 ${
            isOff ? "text-fg-muted" : "text-accent-fg"
          }`}
        >
          <ScanEye
            strokeWidth={1.75}
            className={`h-3.5 w-3.5 shrink-0 ${
              isOff ? "text-fg-subtle" : "text-accent-fg"
            }`}
          />
          <span className="truncate tabular-nums" title={summaryText}>{summaryText}</span>
        </div>
        <button
          type="button"
          onClick={() => openSettings("collector")}
          className="inline-flex shrink-0 items-center gap-0.5 font-medium text-accent-fg transition-opacity hover:opacity-80"
        >
          <span>调整</span>
          <ChevronRight className="h-3 w-3" strokeWidth={1.75} />
        </button>
      </div>

      {!isOff && !visionConfigured && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-1.5 text-warning-fg">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <AlertTriangle className="h-3 w-3 shrink-0 text-warning-fg" strokeWidth={1.75} />
            <span
              className="truncate"
              title="未配置视觉模型：采集时仍会抓取画面留档，整理印象将退回纯文本分析"
            >
              未配置视觉模型：采集时仍会抓取画面留档，整理印象将退回纯文本分析
            </span>
          </span>
          <button
            type="button"
            onClick={() => openSettings("ai")}
            className="inline-flex shrink-0 items-center gap-0.5 font-medium text-warning-fg underline-offset-2 transition-opacity hover:underline hover:opacity-85"
          >
            <span>配置视觉模型</span>
            <ChevronRight className="h-3 w-3" strokeWidth={1.75} />
          </button>
        </div>
      )}
    </div>
  );
}

export function DeepDiveBadge({
  reason,
  reasonText,
  disabled = false,
}: {
  reason: SocialMediaSelectionReason;
  reasonText?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const noteId = useId();
  const isHighValue = reason === "high_value";
  const Icon = isHighValue ? ScanFace : FileImage;
  const label = isHighValue ? "高画像价值" : "补全文案";
  const colorClass = isHighValue
    ? "border-accent/35 bg-accent/10 text-accent-fg"
    : "border-line-strong bg-hover-subtle text-fg-secondary";
  const iconClass = isHighValue ? "text-accent-fg" : "text-fg-muted";

  const hasNote = Boolean(reasonText && reasonText.trim());

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={!hasNote || disabled}
        aria-expanded={hasNote ? open : undefined}
        aria-controls={hasNote && !disabled ? noteId : undefined}
        onClick={() => {
          if (hasNote && !disabled) setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${colorClass} ${
          hasNote && !disabled ? "cursor-pointer hover:brightness-110" : "cursor-default"
        }`}
        title={hasNote ? "点击查看 AI 选中理由" : undefined}
      >
        <Icon className={`h-2.5 w-2.5 shrink-0 ${iconClass}`} strokeWidth={1.75} />
        <span>{label}</span>
        {hasNote && !disabled && (
          <ChevronDown
            aria-hidden="true"
            strokeWidth={1.75}
            className={`h-2.5 w-2.5 opacity-75 motion-safe:transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        )}
      </button>
      {open && hasNote && !disabled && (
        <div
          id={noteId}
          className="rounded-md border border-line bg-surface-2 px-2 py-1 text-[10px] leading-relaxed text-fg-secondary motion-safe:animate-fade-up"
        >
          AI 选中理由：{reasonText}
        </div>
      )}
    </div>
  );
}

export function MediaLightbox({
  items,
  initialIndex,
  onClose,
}: {
  items: LightboxMediaItem[];
  initialIndex: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1))
  );
  const [imgFailed, setImgFailed] = useState(false);
  const overlayId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const itemsLenRef = useRef(items.length);
  itemsLenRef.current = items.length;

  // Reset only when initialIndex changes (not when items array identity updates during polling)
  useEffect(() => {
    setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, itemsLenRef.current - 1)));
    setImgFailed(false);
  }, [initialIndex]);

  useEffect(() => {
    setImgFailed(false);
  }, [index]);

  // Clamp index if items shrinks
  useEffect(() => {
    if (items.length > 0 && index >= items.length) {
      setIndex(items.length - 1);
    }
  }, [items.length, index]);

  // Lock body scroll, register overlay stack, move focus to close button, restore focus on unmount
  useEffect(() => {
    pushOverlay(overlayId);
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus({ preventScroll: true });

    return () => {
      popOverlay(overlayId);
      document.body.style.overflow = prevOverflow;
      prevFocusRef.current?.focus({ preventScroll: true });
    };
  }, [overlayId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isTopOverlay(overlayId)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "ArrowLeft" && items.length > 1) {
        e.preventDefault();
        setIndex((i) => (i - 1 + items.length) % items.length);
        return;
      }
      if (e.key === "ArrowRight" && items.length > 1) {
        e.preventDefault();
        setIndex((i) => (i + 1) % items.length);
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !dialogRef.current.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [items.length, onClose, overlayId]);

  const current = items[index];
  if (!current || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="视觉深挖画面预览"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim-strong p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-line-strong bg-surface motion-safe:animate-fade-up"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2 text-fg-secondary">
            <span className="shrink-0 tabular-nums text-fg-muted">
              {index + 1} / {items.length}
            </span>
            {current.kind === "video_frame" && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-accent-fg">
                <Film className="h-2.5 w-2.5" strokeWidth={1.75} />
                {formatMediaTimestamp(current.timestampSec)}
              </span>
            )}
            {current.kind === "cover" && (
              <span className="shrink-0 rounded bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning-fg">
                封面
              </span>
            )}
            {current.itemTitle && (
              <span className="truncate font-medium" title={current.itemTitle}>
                {current.itemTitle}
              </span>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="关闭预览"
            className="rounded-md p-1 text-fg-muted transition-colors hover:bg-hover-strong hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="relative flex min-h-[260px] flex-1 items-center justify-center bg-canvas p-4">
          {imgFailed ? (
            <div className="flex flex-col items-center gap-2 text-xs text-fg-subtle">
              <ImageOff className="h-8 w-8" strokeWidth={1.75} />
              <span>图片加载失败</span>
            </div>
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={resolveMediaAssetUrl(current.assetId)}
              alt={current.itemTitle || `画面 ${index + 1}`}
              onError={() => setImgFailed(true)}
              className="nm-sensitive-media max-h-[62vh] w-auto max-w-full rounded-lg object-contain"
            />
          )}

          {items.length > 1 && (
            <>
              <button
                type="button"
                aria-label="上一张"
                onClick={() => setIndex((i) => (i - 1 + items.length) % items.length)}
                className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-line-strong bg-surface/90 p-2 text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label="下一张"
                onClick={() => setIndex((i) => (i + 1) % items.length)}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-line-strong bg-surface/90 p-2 text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>

        {current.visualSummary && (
          <div className="border-t border-line px-4 py-3 text-xs leading-relaxed text-fg-secondary">
            <span className="mr-1.5 font-medium text-accent-fg">画面摘要：</span>
            {current.visualSummary}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export function MediaThumbStrip({
  capturedMedia,
  capturedAssetIds,
  itemTitle,
  visualSummary,
  max = 4,
  size = "sm",
  dimmed = false,
}: {
  capturedMedia?: SocialCapturedMediaRef[];
  capturedAssetIds?: string[];
  itemTitle?: string;
  visualSummary?: string;
  max?: number;
  size?: "xs" | "sm";
  dimmed?: boolean;
}) {
  const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const normalized: LightboxMediaItem[] = useMemo(() => {
    if (capturedMedia && capturedMedia.length > 0) {
      return capturedMedia.map((m) => ({
        assetId: m.assetId,
        kind: m.kind,
        timestampSec: m.timestampSec,
        itemTitle,
        visualSummary,
      }));
    }
    if (capturedAssetIds && capturedAssetIds.length > 0) {
      return capturedAssetIds.map((assetId) => ({
        assetId,
        kind: "image" as const,
        itemTitle,
        visualSummary,
      }));
    }
    return [];
  }, [capturedMedia, capturedAssetIds, itemTitle, visualSummary]);

  if (normalized.length === 0) return null;

  const visible = normalized.slice(0, max);
  const overflow = Math.max(0, normalized.length - max);
  const dimClass =
    size === "xs" ? "h-11 w-11 rounded-md" : "h-14 w-14 rounded-lg";

  return (
    <>
      <div className={`flex flex-wrap items-center gap-1.5 ${dimmed ? "opacity-45 grayscale" : ""}`}>
        {visible.map((m, idx) => {
          const isLastWithOverflow = idx === visible.length - 1 && overflow > 0;
          const failed = failedIds.has(m.assetId);

          return (
            <button
              key={`${m.assetId}-${idx}`}
              type="button"
              onClick={() => setLightboxIndex(idx)}
              aria-label={`放大查看画面 ${idx + 1}${m.itemTitle ? `：${m.itemTitle}` : ""}`}
              className={`group/thumb relative shrink-0 overflow-hidden border border-line-strong bg-surface-2 transition-colors hover:border-accent/60 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${dimClass}`}
            >
              {failed ? (
                <span className="flex h-full w-full items-center justify-center text-fg-subtle">
                  <ImageOff className="h-4 w-4" strokeWidth={1.75} />
                </span>
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={resolveMediaAssetUrl(m.assetId)}
                  alt={m.itemTitle || `缩略图 ${idx + 1}`}
                  loading="lazy"
                  onError={() =>
                    setFailedIds((prev) => {
                      const next = new Set(prev);
                      next.add(m.assetId);
                      return next;
                    })
                  }
                  className="nm-sensitive-media h-full w-full object-cover transition group-hover/thumb:scale-105"
                />
              )}

              {m.kind === "video_frame" && !isLastWithOverflow && (
                <span className="absolute bottom-0.5 left-0.5 inline-flex items-center gap-0.5 rounded bg-black/75 px-1 py-[1px] text-[9px] font-medium tabular-nums text-white">
                  <Film className="h-2 w-2 text-white/90" strokeWidth={1.75} />
                  {formatMediaTimestamp(m.timestampSec)}
                </span>
              )}

              {m.kind === "cover" && !isLastWithOverflow && (
                <span className="absolute bottom-0.5 left-0.5 rounded bg-amber-500/85 px-1 py-[1px] text-[9px] font-medium text-black">
                  封面
                </span>
              )}

              {isLastWithOverflow && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/65 text-xs font-semibold tabular-nums text-white">
                  +{overflow}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {lightboxIndex !== null && (
        <MediaLightbox
          items={normalized}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </>
  );
}

export function VisualSummaryBlock({
  insight,
  hasCapturedMedia,
  visionConfigured,
}: {
  insight?: CachedSocialItemVisualInsight;
  hasCapturedMedia: boolean;
  visionConfigured: boolean;
}) {
  const [open, setOpen] = useState(false);
  const contentId = useId();

  if (!insight) {
    if (hasCapturedMedia && !visionConfigured) {
      return (
        <div className="text-[10px] text-fg-subtle">
          未做视觉分析（视觉模型未配置）
        </div>
      );
    }
    return null;
  }

  const data = insight.insight;
  return (
    <div className="rounded-md border border-accent/25 bg-accent/[0.05] px-2.5 py-1.5 text-[11px]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 text-left font-medium text-accent-fg transition-colors hover:text-fg"
      >
        <span className="inline-flex items-center gap-1.5">
          <ScanEye className="h-3 w-3 text-accent-fg" strokeWidth={1.75} />
          视觉摘要
        </span>
        {open ? (
          <ChevronUp className="h-3 w-3 text-accent-fg/80 motion-safe:transition-transform" strokeWidth={1.75} />
        ) : (
          <ChevronDown className="h-3 w-3 text-accent-fg/80 motion-safe:transition-transform" strokeWidth={1.75} />
        )}
      </button>

      {open && (
        <div
          id={contentId}
          className="mt-2 space-y-1.5 border-t border-line pt-2 text-[10px] leading-relaxed text-fg-secondary motion-safe:animate-fade-up"
        >
          <div>
            <span className="text-fg-subtle">画面内容：</span>
            {data.visualSummary}
            {data.sceneAndSetting ? `（场景：${data.sceneAndSetting}）` : ""}
          </div>
          {data.subjectPresentation && (
            <div>
              <span className="text-fg-subtle">形象气质：</span>
              {data.subjectPresentation}
            </div>
          )}
          {(data.aestheticAndVibe.length > 0 || data.lifestyleClues.length > 0) && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {data.aestheticAndVibe.map((tag, i) => (
                <span
                  key={`a-${i}`}
                  className="rounded border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[10px] text-accent-fg"
                >
                  {tag}
                </span>
              ))}
              {data.lifestyleClues.map((clue, i) => (
                <span
                  key={`l-${i}`}
                  className="rounded border border-line-strong bg-hover-subtle px-1.5 py-0.5 text-[10px] text-fg-secondary"
                >
                  {clue}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
