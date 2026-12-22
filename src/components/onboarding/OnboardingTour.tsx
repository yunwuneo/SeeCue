"use client";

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

const TOUR_STEPS: TourStep[] = [
  {
    target: "nav-home",
    title: "工作台概览",
    description: "查看准备进度、近 7 天推演和待确认更新，随时继续跟进最近联系人。",
    fallbackHint: "位于左侧边栏顶部；窄屏可先点击左上角菜单展开。",
  },
  {
    target: "sidebar-settings",
    title: "AI 密钥与设置",
    description: "在这里填入 DeepSeek 密钥并测试连接，看图模型与社媒深挖参数也收在这里。",
    fallbackHint: "位于左侧边栏顶部右侧；窄屏可先点击左上角菜单展开。",
  },
  {
    target: "nav-self",
    title: "完善我的风格",
    description: "写下你的口癖、标点习惯、绝对雷区和原话样例，让 AI 回复更贴近本人。",
    fallbackHint: "位于左侧边栏；窄屏可先点击左上角菜单展开。",
  },
  {
    target: "nav-new-contact",
    title: "新建联系人",
    description: "为沟通对象建档并选择关系阶段，之后就能在参谋台、对方画像和记忆里持续跟进。",
    fallbackHint: "位于左侧边栏联系人列表旁，也可直接从概览页点击「新建联系人」。",
  },
  {
    target: "home-actions",
    title: "高频快捷入口",
    description: "这里会突出下一步最常用的操作：继续跟进联系人、完善风格或翻阅文档。",
    fallbackHint: "回到「概览」页后，即可在统计条下方看到这组快捷入口。",
  },
  {
    target: "nav-guide",
    title: "使用文档与引导",
    description: "随时在这里查看图文用法、隐私承诺，或重新播放本引导。",
    fallbackHint: "位于左侧边栏底部区域；窄屏可先点击左上角菜单展开。",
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
  viewportHeight: number
): { top: number; left: number } {
  const holeRight = hole.left + hole.width;
  const holeBottom = hole.top + hole.height;

  // Prefer right of target
  if (holeRight + CARD_GAP + cardWidth <= viewportWidth - VIEWPORT_MARGIN) {
    return {
      left: holeRight + CARD_GAP,
      top: clamp(hole.top, VIEWPORT_MARGIN, viewportHeight - cardHeight - VIEWPORT_MARGIN),
    };
  }

  // Fallback below target
  if (holeBottom + CARD_GAP + cardHeight <= viewportHeight - VIEWPORT_MARGIN) {
    return {
      left: clamp(hole.left, VIEWPORT_MARGIN, viewportWidth - cardWidth - VIEWPORT_MARGIN),
      top: holeBottom + CARD_GAP,
    };
  }

  // Fallback above target
  if (hole.top - CARD_GAP - cardHeight >= VIEWPORT_MARGIN) {
    return {
      left: clamp(hole.left, VIEWPORT_MARGIN, viewportWidth - cardWidth - VIEWPORT_MARGIN),
      top: hole.top - CARD_GAP - cardHeight,
    };
  }

  // Fallback left of target
  if (hole.left - CARD_GAP - cardWidth >= VIEWPORT_MARGIN) {
    return {
      left: hole.left - CARD_GAP - cardWidth,
      top: clamp(hole.top, VIEWPORT_MARGIN, viewportHeight - cardHeight - VIEWPORT_MARGIN),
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
      VIEWPORT_MARGIN,
      viewportHeight - cardHeight - VIEWPORT_MARGIN
    ),
  };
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

  const effectiveCardWidth = Math.min(
    CARD_MAX_WIDTH,
    Math.max(240, viewport.width - VIEWPORT_MARGIN * 2)
  );

  const cardPos = hole
    ? computeCardPosition(
        hole,
        cardSize.width || effectiveCardWidth,
        cardSize.height || 196,
        viewport.width,
        viewport.height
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
