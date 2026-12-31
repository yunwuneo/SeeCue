"use client";

import { IS_PUBLIC_WEB_BUILD, isPublicWebRuntime } from "@/lib/api-client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button, IconButton, isTopOverlay, popOverlay, pushOverlay } from "@/components/ui";
import { saveOnboardingRecord } from "@/lib/onboarding";
import { cn } from "@/lib/cn";

export interface OnboardingTourProps {
  open: boolean;
  onClose: (status: "completed" | "skipped") => void;
}

interface TourStep {
  target: string;
  title: string;
  description: string;
  fallbackHint: string;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const OVERLAY_ID = "newmeet-onboarding-tour";
const HOLE_PADDING = 8;
const HOLE_RADIUS = 8;
const VIEWPORT_MARGIN = 12;
const CARD_GAP = 14;
const CARD_MAX_WIDTH = 320;

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null
  );
}

const publicWeb = IS_PUBLIC_WEB_BUILD || isPublicWebRuntime();

const TOUR_STEPS: TourStep[] = [
  {
    target: "agent-composer",
    title: "想做什么，直接问",
    description: publicWeb
      ? "在这里贴聊天原文、截图或主页文字，请 SeeCue 帮你回消息或整理印象。"
      : "回消息、读 TA 的主页、整理印象，都可以直接跟 SeeCue 说，它会带你去对应的地方。",
    fallbackHint: "点左侧栏或底部的「问问」就能看到输入框。",
  },
  {
    target: "nav-cue",
    title: "贴进来，立刻拿到回法",
    description:
      "急着回消息时，在「召唤军师」粘贴原话或截图，马上拿到 3 句顺口的回法。",
    fallbackHint: "位于左侧栏「问问 SeeCue」下方，或手机底部的「军师」。",
  },
  {
    target: "nav-new-contact",
    title: "常聊的人，顺手存下来",
    description:
      "想长期跟进的对象点这里记下，之后每次问军师都会自动带上 TA 的习惯、小事和相处经验。",
    fallbackHint: "位于左侧栏「常聊的人」旁边，或手机「联系人」页右上角。",
  },
  {
    target: "nav-self",
    title: "调出你的说话口吻",
    description:
      "写下你的口癖、绝对不说的话和几句平时会发的话，SeeCue 给的建议就会越来越像你本人。",
    fallbackHint: "位于左侧栏底部，或手机底部导航的「我的」。",
  },
  {
    target: "sidebar-settings",
    title: "填好 API Key 就能用",
    description: publicWeb
      ? "在「AI 连接」填写和测试 API Key。Key 保存在当前浏览器，换设备前可在「数据与备份」导出记录。"
      : "点这里填入 API Key 并测一下连接，备份导出也收在设置里。",
    fallbackHint: "位于左侧栏左下角，或手机底部导航的「设置」。",
  },
];

function findVisibleTourTarget(target: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const candidates = document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`);
  for (const el of candidates) {
    if (el.getClientRects().length === 0) continue;
    const style = window.getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function computeCardPosition(
  hole: TargetRect,
  cardWidth: number,
  cardHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  safeTop = 0,
  safeBottom = 0
): { top: number; left: number } {
  const holeRight = hole.left + hole.width;
  const holeBottom = hole.top + hole.height;
  const isNarrow = viewportWidth < 640;
  const topMargin = isNarrow ? Math.max(VIEWPORT_MARGIN, safeTop) : VIEWPORT_MARGIN;
  const bottomMargin = isNarrow
    ? Math.max(VIEWPORT_MARGIN, safeBottom)
    : VIEWPORT_MARGIN;
  const centeredLeft = clamp(
    hole.left + (hole.width - cardWidth) / 2,
    VIEWPORT_MARGIN,
    viewportWidth - cardWidth - VIEWPORT_MARGIN
  );

  // Prefer right of target
  if (holeRight + CARD_GAP + cardWidth <= viewportWidth - VIEWPORT_MARGIN) {
    return {
      left: holeRight + CARD_GAP,
      top: clamp(hole.top, topMargin, viewportHeight - cardHeight - bottomMargin),
    };
  }

  // Fallback below target (horizontally centered against target)
  if (holeBottom + CARD_GAP + cardHeight <= viewportHeight - bottomMargin) {
    return {
      left: centeredLeft,
      top: holeBottom + CARD_GAP,
    };
  }

  // Fallback above target (horizontally centered against target)
  if (hole.top - CARD_GAP - cardHeight >= topMargin) {
    return {
      left: centeredLeft,
      top: hole.top - CARD_GAP - cardHeight,
    };
  }

  // Fallback left of target
  if (hole.left - CARD_GAP - cardWidth >= VIEWPORT_MARGIN) {
    return {
      left: hole.left - CARD_GAP - cardWidth,
      top: clamp(hole.top, topMargin, viewportHeight - cardHeight - bottomMargin),
    };
  }

  // Final clamped placement
  return {
    left: clamp(
      (viewportWidth - cardWidth) / 2,
      VIEWPORT_MARGIN,
      viewportWidth - cardWidth - VIEWPORT_MARGIN
    ),
    top: clamp(
      (viewportHeight - cardHeight) / 2,
      topMargin,
      viewportHeight - cardHeight - bottomMargin
    ),
  };
}

function readSafeAreaInsets(): { top: number; bottom: number } {
  if (typeof document === "undefined" || !document.body) {
    return { top: 0, bottom: 0 };
  }
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);";
  document.body.appendChild(probe);
  const style = window.getComputedStyle(probe);
  const top = Number.parseFloat(style.paddingTop) || 0;
  const bottom = Number.parseFloat(style.paddingBottom) || 0;
  probe.remove();
  return { top, bottom };
}

export function OnboardingTour({ open, onClose }: OnboardingTourProps) {
  const reactId = useId();
  const maskId = `nm-tour-mask-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [mounted, setMounted] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [safeInsets, setSafeInsets] = useState({ top: 0, bottom: 0 });
  const [cardSize, setCardSize] = useState({ width: CARD_MAX_WIDTH, height: 196 });

  useEffect(() => {
    setMounted(true);
  }, []);

  const finish = useCallback((status: "completed" | "skipped") => {
    saveOnboardingRecord(status);
    onCloseRef.current(status);
  }, []);

  // Reset step, overlay stack, and focus restoration
  useEffect(() => {
    if (!open) return;

    setStepIdx(0);
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    pushOverlay(OVERLAY_ID);

    const focusFrame = window.requestAnimationFrame(() => {
      cardRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(focusFrame);
      popOverlay(OVERLAY_ID);
      const prev = prevFocusRef.current;
      prevFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open]);

  // Measure target rect and observe resize/scroll
  useEffect(() => {
    if (!open || !mounted) return;

    const step = TOUR_STEPS[stepIdx];
    if (!step) return;

    let rafId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let observedTarget: HTMLElement | null = null;

    const measure = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
      setSafeInsets(readSafeAreaInsets());

      const el = findVisibleTourTarget(step.target);
      if (el !== observedTarget) {
        resizeObserver?.disconnect();
        observedTarget = el;
        if (el && typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(scheduleMeasure);
          resizeObserver.observe(el);
        }
      }

      if (!el) {
        setTargetRect(null);
        return;
      }

      const r = el.getBoundingClientRect();
      setTargetRect({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      });
    };

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measure();
      });
    };

    const initialEl = findVisibleTourTarget(step.target);
    if (initialEl) {
      initialEl.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    measure();

    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("scroll", scheduleMeasure, true);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      resizeObserver?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure, true);
    };
  }, [open, mounted, stepIdx]);

  // Measure card size after layout for accurate clamping
  useIsomorphicLayoutEffect(() => {
    if (!open || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setCardSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height }
      );
    }
  }, [open, stepIdx, targetRect, viewport.width, viewport.height]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopOverlay(OVERLAY_ID)) return;

      if (event.key === "Escape") {
        event.preventDefault();
        finish("skipped");
        return;
      }

      if (event.key === "Tab" && cardRef.current) {
        const focusables = getFocusableElements(cardRef.current);
        if (focusables.length === 0) {
          event.preventDefault();
          cardRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || !cardRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !cardRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setStepIdx((idx) => Math.max(0, idx - 1));
        return;
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        if (stepIdx >= TOUR_STEPS.length - 1) {
          finish("completed");
        } else {
          setStepIdx((idx) => idx + 1);
        }
        return;
      }

      if (event.key === "Enter") {
        const active = document.activeElement;
        if (active instanceof HTMLButtonElement) {
          return;
        }
        event.preventDefault();
        if (stepIdx >= TOUR_STEPS.length - 1) {
          finish("completed");
        } else {
          setStepIdx((idx) => idx + 1);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, stepIdx, finish]);

  if (!open || !mounted) {
    return null;
  }

  const step = TOUR_STEPS[stepIdx];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  const hole: TargetRect | null = targetRect
    ? (() => {
        const left = Math.max(0, targetRect.left - HOLE_PADDING);
        const top = Math.max(0, targetRect.top - HOLE_PADDING);
        const right = Math.min(viewport.width, targetRect.left + targetRect.width + HOLE_PADDING);
        const bottom = Math.min(viewport.height, targetRect.top + targetRect.height + HOLE_PADDING);
        return {
          top,
          left,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        };
      })()
    : null;

  const effectiveCardWidth =
    viewport.width < 640
      ? Math.max(
          240,
          Math.min(
            Math.max(CARD_MAX_WIDTH, hole ? hole.width : 340),
            viewport.width - 32
          )
        )
      : Math.min(
          CARD_MAX_WIDTH,
          Math.max(240, viewport.width - VIEWPORT_MARGIN * 2)
        );

  const cardPos = hole
    ? computeCardPosition(
        hole,
        cardSize.width || effectiveCardWidth,
        cardSize.height || 196,
        viewport.width,
        viewport.height,
        safeInsets.top,
        safeInsets.bottom
      )
    : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[65]"
      role="dialog"
      aria-modal="true"
      aria-label={`新手引导：${step.title}`}
    >
      {hole ? (
        <>
          <svg
            aria-hidden="true"
            className="fixed inset-0 size-full cursor-pointer"
            width={viewport.width}
            height={viewport.height}
            onClick={() => finish("skipped")}
          >
            <defs>
              <mask id={maskId}>
                <rect x="0" y="0" width={viewport.width} height={viewport.height} fill="white" />
                <rect
                  x={hole.left}
                  y={hole.top}
                  width={hole.width}
                  height={hole.height}
                  rx={HOLE_RADIUS}
                  ry={HOLE_RADIUS}
                  fill="black"
                />
              </mask>
            </defs>
            <rect
              x="0"
              y="0"
              width={viewport.width}
              height={viewport.height}
              fill="var(--nm-scrim-strong)"
              mask={`url(#${maskId})`}
            />
          </svg>

          <div
            aria-hidden="true"
            className="pointer-events-none fixed rounded-lg border border-accent motion-safe:animate-tour-ring"
            style={{
              top: hole.top,
              left: hole.left,
              width: hole.width,
              height: hole.height,
            }}
          />
        </>
      ) : (
        <div
          aria-hidden="true"
          className="fixed inset-0 cursor-pointer bg-scrim-strong"
          onClick={() => finish("skipped")}
        />
      )}

      <div
        ref={cardRef}
        tabIndex={-1}
        style={
          cardPos
            ? {
                top: cardPos.top,
                left: cardPos.left,
                width: effectiveCardWidth,
              }
            : {
                width: effectiveCardWidth,
              }
        }
        className={cn(
          "fixed rounded-xl border border-line-strong bg-surface p-4 text-fg focus:outline-none",
          !cardPos && "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[11px] font-medium tabular-nums text-accent-fg">
              {stepIdx + 1} / {TOUR_STEPS.length}
            </div>
            <h2 className="text-sm font-medium text-fg">{step.title}</h2>
          </div>
          <IconButton
            icon={X}
            label="跳过引导"
            size="sm"
            onClick={() => finish("skipped")}
            className="-mr-1 -mt-1"
          />
        </div>

        <p className="mt-2 text-[13px] leading-relaxed text-fg-secondary">
          {step.description}
        </p>

        {!hole && (
          <p className="mt-2 text-[11px] leading-relaxed text-fg-subtle">
            {step.fallbackHint}
          </p>
        )}

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => finish("skipped")}
          >
            跳过
          </Button>
          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setStepIdx((idx) => Math.max(0, idx - 1))}
              >
                上一步
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (isLast) {
                  finish("completed");
                } else {
                  setStepIdx((idx) => idx + 1);
                }
              }}
            >
              {isLast ? "完成引导" : "下一步"}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
