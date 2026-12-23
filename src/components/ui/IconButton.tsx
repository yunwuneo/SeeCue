"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  dot?: "amber" | "accent" | null;
  active?: boolean;
  size?: "sm" | "md";
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    icon: Icon,
    label,
    dot = null,
    active = false,
    size = "md",
    type = "button",
    className,
    ...props
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50 max-md:after:absolute max-md:after:content-['']",
        size === "sm" ? "size-7 max-md:after:-inset-2" : "size-8 max-md:after:-inset-1.5",
        active
          ? "bg-hover-strong text-fg"
          : "text-fg-muted hover:bg-hover hover:text-fg",
        className
      )}
      {...props}
    >
      <Icon className={size === "sm" ? "size-3.5" : "size-4"} strokeWidth={1.75} aria-hidden="true" />
      {dot && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute right-1.5 top-1.5 size-1.5 rounded-full",
            dot === "amber" ? "bg-warning-fg" : "bg-accent"
          )}
        />
      )}
    </button>
  );
});
