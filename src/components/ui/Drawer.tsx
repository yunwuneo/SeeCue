"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { IconButton } from "./IconButton";
import { isTopOverlay, popOverlay, pushOverlay } from "./overlay-stack";

export type DrawerWidth = "sm" | "md" | "lg" | "xl";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  side?: "right" | "left";
  width?: DrawerWidth;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  keepMounted?: boolean;
  onBeforeClose?: () => boolean;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}

const WIDTH_CLASSES: Record<DrawerWidth, string> = {
  sm: "max-w-[380px]",
  md: "max-w-[480px]",
  lg: "max-w-[640px]",
  xl: "max-w-[760px]",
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
  headerActions,
  footer,
  keepMounted = false,
  onBeforeClose,
  initialFocusRef,
  children,
}: DrawerProps) {
  const [mounted, setMounted] = useState(false);
  const titleId = useId();
  const overlayId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const prevFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const onBeforeCloseRef = useRef(onBeforeClose);
  onCloseRef.current = onClose;
  onBeforeCloseRef.current = onBeforeClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  const requestClose = useCallback(() => {
    if (onBeforeCloseRef.current && !onBeforeCloseRef.current()) return;
    onCloseRef.current();
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || !keepMounted) return;
    el.inert = !open;
  }, [open, keepMounted, mounted]);

  useEffect(() => {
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

  return createPortal(
    <div
      ref={rootRef}
      aria-hidden={keepMounted && !open ? true : undefined}
      className={cn(
        "fixed inset-0 z-40 flex",
        side === "right" ? "justify-end" : "justify-start",
        !open && keepMounted && "hidden"
      )}
    >
      <div
        aria-hidden="true"
        onClick={requestClose}
        className="absolute inset-0 z-40 bg-black/50 motion-safe:animate-overlay-in"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          "relative z-50 flex h-full w-full flex-col bg-surface focus:outline-none",
          side === "right"
            ? "border-l border-line-strong motion-safe:animate-drawer-in"
            : "border-r border-line-strong motion-safe:animate-drawer-in-left",
          WIDTH_CLASSES[width]
        )}
      >
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-sm font-medium text-zinc-100">
              {title}
            </h2>
            {description && (
              <p className="truncate text-[11px] text-zinc-500">{description}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {headerActions}
            <IconButton icon={X} label="关闭" size="sm" onClick={requestClose} />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
