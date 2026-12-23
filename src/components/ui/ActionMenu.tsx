"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { IconButton } from "./IconButton";
import { isTopOverlay, popOverlay, pushOverlay } from "./overlay-stack";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface ActionMenuItem {
  key: string;
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
  separatorBefore?: boolean;
  className?: string;
}

export interface ActionMenuProps {
  items: ActionMenuItem[];
  align?: "start" | "end";
  label?: string;
  trigger?: React.ReactNode;
  disabled?: boolean;
}

export function ActionMenu({
  items,
  align = "end",
  label = "更多操作",
  trigger,
  disabled = false,
}: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const overlayId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    const anchor = triggerRef.current;
    const menu = menuRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menuWidth = menu?.offsetWidth || 168;
    const menuHeight = menu?.offsetHeight || itemsRef.current.length * 34 + 8;
    const gap = 4;
    const margin = 8;

    let left = align === "end" ? rect.right - menuWidth : rect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - menuWidth - margin));

    let top = rect.bottom + gap;
    if (top + menuHeight > window.innerHeight - margin) {
      const aboveTop = rect.top - gap - menuHeight;
      if (aboveTop >= margin) {
        top = aboveTop;
      } else {
        top = Math.max(margin, window.innerHeight - menuHeight - margin);
      }
    }

    setPosition({ top, left });
  }, [align]);

  useIsomorphicLayoutEffect(() => {
    if (!open || !mounted) return;
    updatePosition();
  }, [open, mounted, updatePosition, items.length]);

  useEffect(() => {
    if (!open || !mounted) return;
    pushOverlay(overlayId);

    const firstEnabledIdx = itemsRef.current.findIndex((item) => !item.disabled);
    const rafId = window.requestAnimationFrame(() => {
      updatePosition();
      if (firstEnabledIdx !== -1) {
        itemRefs.current[firstEnabledIdx]?.focus();
      }
    });

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (!isTopOverlay(overlayId)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        const btn = triggerRef.current?.querySelector<HTMLElement>("button");
        btn?.focus();
      }
    };

    const handleCloseOnViewportChange = () => {
      setOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleCloseOnViewportChange);
    window.addEventListener("scroll", handleCloseOnViewportChange, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleCloseOnViewportChange);
      window.removeEventListener("scroll", handleCloseOnViewportChange, true);
      popOverlay(overlayId);
    };
  }, [open, mounted, overlayId, updatePosition]);

  const focusEnabledAt = (fromIdx: number, delta: 1 | -1) => {
    const currentItems = itemsRef.current;
    const total = currentItems.length;
    for (let step = 1; step <= total; step += 1) {
      const next = (fromIdx + delta * step + total) % total;
      if (!currentItems[next]?.disabled) {
        itemRefs.current[next]?.focus();
        return;
      }
    }
  };

  const handleItemKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusEnabledAt(idx, 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusEnabledAt(idx, -1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusEnabledAt(-1, 1);
    } else if (e.key === "End") {
      e.preventDefault();
      focusEnabledAt(itemsRef.current.length, -1);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  const toggleMenu = () => {
    if (disabled || items.length === 0) return;
    setOpen((prev) => !prev);
  };

  return (
    <>
      <div
        ref={triggerRef}
        className="inline-flex shrink-0"
        onClick={trigger ? toggleMenu : undefined}
        onKeyDown={
          trigger
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  toggleMenu();
                }
              }
            : undefined
        }
      >
        {trigger ?? (
          <IconButton
            icon={MoreHorizontal}
            label={label}
            active={open}
            disabled={disabled || items.length === 0}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={toggleMenu}
          />
        )}
      </div>

      {mounted &&
        open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            style={{
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
            }}
            className="fixed z-[60] min-w-40 rounded-xl border border-line-strong bg-elevated py-1 shadow-[0_6px_24px_rgb(28_22_18/0.08)]"
          >
            {items.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div key={item.key} className={item.className}>
                  {item.separatorBefore && (
                    <div role="separator" className="my-1 border-t border-line" />
                  )}
                  <button
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      if (item.disabled) return;
                      setOpen(false);
                      item.onSelect();
                    }}
                    onKeyDown={(e) => handleItemKeyDown(e, idx)}
                    className={cn(
                      "flex h-8 max-md:min-h-11 w-full items-center gap-2 px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40",
                      item.tone === "danger"
                        ? "text-danger-fg hover:bg-danger-bg focus-visible:bg-danger-bg"
                        : "text-fg-secondary hover:bg-hover hover:text-fg focus-visible:bg-hover focus-visible:text-fg"
                    )}
                  >
                    {Icon && (
                      <Icon
                        className="size-3.5 shrink-0 opacity-80"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{item.label}</span>
                  </button>
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
