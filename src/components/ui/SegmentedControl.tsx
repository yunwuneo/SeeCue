"use client";

import { useRef, type KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export interface TabItem<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  count?: number;
  dot?: "amber" | "accent";
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  items: Array<TabItem<T>>;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  ariaLabel,
  items,
  size = "md",
  disabled = false,
  className,
}: SegmentedControlProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const moveFocus = (nextIdx: number) => {
    const item = items[nextIdx];
    if (!item) return;
    onChange(item.value);
    refs.current[nextIdx]?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (disabled || items.length === 0) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      moveFocus((idx + 1) % items.length);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      moveFocus((idx - 1 + items.length) % items.length);
    } else if (e.key === "Home") {
      e.preventDefault();
      moveFocus(0);
    } else if (e.key === "End") {
      e.preventDefault();
      moveFocus(items.length - 1);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center rounded-[10px] border border-line bg-surface-2 p-0.5",
        size === "sm" ? "h-7" : "h-8",
        disabled && "opacity-50",
        className
      )}
    >
      {items.map((item, idx) => {
        const selected = item.value === value;
        const Icon = item.icon;
        return (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(item.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "inline-flex h-full items-center gap-1.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed",
              size === "sm" ? "px-2 text-xs" : "px-2.5 text-[13px]",
              selected
                ? "border border-line-strong bg-elevated font-medium text-fg dark:border-line dark:bg-hover-strong"
                : "border border-transparent text-fg-muted hover:text-fg"
            )}
          >
            {Icon && <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
            <span className="whitespace-nowrap">{item.label}</span>
            {item.dot && (
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  item.dot === "amber" ? "bg-warning-fg" : "bg-accent"
                )}
              />
            )}
            {typeof item.count === "number" && (
              <span
                className={cn(
                  "text-[11px] tabular-nums",
                  selected ? "text-fg-secondary" : "text-fg-subtle"
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
