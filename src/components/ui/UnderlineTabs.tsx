"use client";

import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import type { TabItem } from "./SegmentedControl";

export interface UnderlineTabsProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  items: Array<TabItem<T>>;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}

export function UnderlineTabs<T extends string>({
  value,
  onChange,
  ariaLabel,
  items,
  size = "md",
  disabled = false,
  className,
}: UnderlineTabsProps<T>) {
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
        "flex items-stretch gap-4",
        size === "sm" ? "h-9" : "h-12",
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
              "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60 disabled:cursor-not-allowed",
              size === "sm" ? "text-xs" : "text-[13px]",
              selected
                ? "font-medium text-zinc-100"
                : "text-zinc-500 hover:text-zinc-200"
            )}
          >
            {Icon && <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
            <span>{item.label}</span>
            {item.dot && (
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  item.dot === "amber" ? "bg-amber-400" : "bg-accent"
                )}
              />
            )}
            {typeof item.count === "number" && (
              <span
                className={cn(
                  "text-[11px] tabular-nums",
                  selected ? "text-zinc-300" : "text-zinc-500"
                )}
              >
                {item.count}
              </span>
            )}
            {selected && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-px bg-accent"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
