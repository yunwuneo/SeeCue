"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { IconButton } from "./IconButton";
import {
  getOverlayIndex,
  isTopOverlay,
  popOverlay,
  pushOverlay,
  subscribeOverlayStack,
} from "./overlay-stack";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export type DrawerWidth = "sm" | "md" | "lg" | "xl";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  side?: "right" | "left";
  width?: DrawerWidth;
  mobile?: "sheet" | "fullscreen";
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  flushBody?: boolean;
  keepMounted?: boolean;
  onBeforeClose?: () => boolean;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}

const WIDTH_CLASSES: Record<DrawerWidth, string> = {
  sm: "md:max-w-[380px]",
  md: "md:max-w-[480px]",
  lg: "md:max-w-[560px]",
  xl: "md:max-w-[760px]",
};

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
    (el) => !el.hasAttribute("inert") && el.offsetParent !== null
  );
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  side = "right",
  width = "md",
  mobile = "sheet",
  headerActions,
  footer,
  flushBody = false,
  keepMounted = false,
  onBeforeClose,
  initialFocusRef,
  children,
}: DrawerProps) {
  const [mounted, setMounted] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const titleId = useId();
  const overlayId = useId();
  const getStackIndex = useCallback(() => getOverlayIndex(overlayId), [overlayId]);
  const stackIndex = useSyncExternalStore(
    subscribeOverlayStack,
    getStackIndex,
    () => -1
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const prevFocusedRef = useRef<HTMLElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  const onBeforeCloseRef = useRef(onBeforeClose);
  onCloseRef.current = onClose;
  onBeforeCloseRef.current = onBeforeClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
    }
  }, [open]);

  const requestClose = useCallback(() => {
    if (onBeforeCloseRef.current && !onBeforeCloseRef.current()) return;
    onCloseRef.current();
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (mobile !== "sheet") return;
    if (window.matchMedia("(min-width: 768px)").matches) return;
    if (e.touches.length !== 1) return;
    dragStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null || mobile !== "sheet") return;
    const delta = e.touches[0].clientY - dragStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(delta);
    }
  };

  const handleTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    const shouldClose = dragOffsetY > 96;
    dragStartYRef.current = null;
    setDragOffsetY(0);
    if (shouldClose) {
      requestClose();
    }
  };

  useEffect(() => {
    const el = rootRef.current;
    if (!el || !keepMounted) return;
    el.inert = !open;
  }, [open, keepMounted, mounted]);

  useIsomorphicLayoutEffect(() => {
    if (!open || !mounted) return;

    prevFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    pushOverlay(overlayId);

    const rafId = window.requestAnimationFrame(() => {
      if (initialFocusRef?.current) {
        initialFocusRef.current.focus();
      } else if (panelRef.current) {
        const focusables = getFocusableElements(panelRef.current);
        if (focusables[0]) {
          focusables[0].focus();
        } else {
          panelRef.current.focus();
        }
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isTopOverlay(overlayId)) return;

      if (e.key === "Escape") {
        e.preventDefault();
        requestClose();
        return;
      }

      if (e.key === "Tab" && panelRef.current) {
        const focusables = getFocusableElements(panelRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          panelRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !panelRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !panelRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", handleKeyDown);
      popOverlay(overlayId);
      const prev = prevFocusedRef.current;
      prevFocusedRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open, mounted, overlayId, initialFocusRef, requestClose]);

  if (!mounted) return null;
  if (!open && !keepMounted) return null;

  const isSheetMobile = mobile === "sheet";
  const isFullscreenMobile = mobile === "fullscreen";

  return createPortal(
    <div
      ref={rootRef}
      aria-hidden={keepMounted && !open ? true : undefined}
      style={{ zIndex: 40 + Math.max(0, stackIndex) * 2 }}
      className={cn(
        "fixed inset-0 flex",
        isSheetMobile
          ? side === "right"
            ? "max-md:items-end md:justify-end"
            : "max-md:items-end md:justify-start"
          : side === "right"
            ? "justify-end"
            : "justify-start",
        !open && keepMounted && "hidden"
      )}
    >
      <div
        aria-hidden="true"
        onClick={requestClose}
        className="absolute inset-0 z-0 bg-scrim motion-safe:animate-overlay-in"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={
          isSheetMobile && dragOffsetY > 0
            ? { transform: `translateY(${dragOffsetY}px)`, transition: "none" }
            : undefined
        }
        className={cn(
          "relative z-10 flex w-full flex-col bg-surface focus:outline-none",
          isSheetMobile
            ? cn(
                flushBody ? "max-md:h-[85dvh]" : "max-md:h-auto",
                "max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:max-h-[90dvh] max-md:w-full max-md:max-w-none max-md:rounded-t-2xl max-md:border-t max-md:border-line-strong max-md:motion-safe:animate-sheet-up",
                "md:h-full",
                side === "right"
                  ? "md:border-l md:border-line-strong md:motion-safe:animate-drawer-in"
                  : "md:border-r md:border-line-strong md:motion-safe:animate-drawer-in-left"
              )
            : isFullscreenMobile
              ? cn(
                  "max-md:inset-0 max-md:h-dvh max-md:w-full max-md:max-w-none max-md:rounded-none max-md:pt-safe max-md:pb-safe",
                  "md:h-full",
                  side === "right"
                    ? "md:border-l md:border-line-strong md:motion-safe:animate-drawer-in"
                    : "md:border-r md:border-line-strong md:motion-safe:animate-drawer-in-left"
                )
              : cn(
                  "h-full",
                  side === "right"
                    ? "border-l border-line-strong motion-safe:animate-drawer-in"
                    : "border-r border-line-strong motion-safe:animate-drawer-in-left"
                ),
          WIDTH_CLASSES[width]
        )}
      >
        {isSheetMobile && (
          <div
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="flex shrink-0 touch-none justify-center pt-1 md:hidden"
            aria-hidden="true"
          >
            <div className="mx-auto my-2 h-1 w-8 rounded-full bg-line-strong" />
          </div>
        )}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-4"
        >
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-sm font-medium text-fg">
              {title}
            </h2>
            {description && (
              <p className="truncate text-[11px] text-fg-muted">{description}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {headerActions}
            <IconButton icon={X} label="关闭" size="sm" onClick={requestClose} />
          </div>
        </div>
        <div
          className={cn(
            flushBody
              ? "flex min-h-0 flex-1 flex-col overflow-hidden p-0"
              : cn(
                  "min-h-0 flex-1 overflow-y-auto px-4 py-4",
                  isSheetMobile && !footer && "pb-safe"
                )
          )}
        >
          {children}
        </div>
        {footer && (
          <div
            className={cn(
              "flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-3",
              isSheetMobile && "pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
