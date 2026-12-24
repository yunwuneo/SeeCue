"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "ghost" | "subtle" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-on-accent font-medium hover:bg-accent-strong disabled:opacity-100 disabled:bg-accent/45 disabled:text-on-accent/80 dark:disabled:bg-accent/22 dark:disabled:text-fg-muted",
  ghost: "text-fg-muted hover:bg-hover hover:text-fg",
  subtle:
    "border border-line-strong bg-surface/50 text-fg-secondary hover:bg-hover-subtle hover:text-fg",
  danger:
    "border border-danger-border bg-danger-bg text-danger-fg font-medium hover:bg-danger-fg hover:text-on-accent",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "ghost",
    size = "md",
    icon: Icon,
    loading = false,
    disabled,
    type = "button",
    className,
    children,
    ...props
  },
  ref
) {
  const isDisabled = disabled || loading;
  const sizeClass =
    size === "sm"
      ? "h-7 max-md:min-h-10 px-2.5 text-xs gap-1.5"
      : variant === "primary"
        ? "h-8 max-md:min-h-11 px-3.5 text-[13px] gap-1.5"
        : "h-8 max-md:min-h-11 px-3 text-[13px] gap-1.5";

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[10px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
        VARIANT_CLASSES[variant],
        sizeClass,
        className
      )}
      {...props}
    >
      {loading ? (
        <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin" strokeWidth={1.75} aria-hidden="true" />
      ) : Icon ? (
        <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
});
