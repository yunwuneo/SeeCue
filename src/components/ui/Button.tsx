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
  primary: "bg-accent text-canvas font-medium hover:bg-accent-strong",
  ghost: "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100",
  subtle:
    "border border-line text-zinc-300 hover:border-line-strong hover:bg-white/[0.04] hover:text-zinc-100",
  danger: "bg-rose-500/90 text-white font-medium hover:bg-rose-500",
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
      ? "h-7 px-2.5 text-xs gap-1.5"
      : variant === "primary"
        ? "h-8 px-3.5 text-[13px] gap-1.5"
        : "h-8 px-3 text-[13px] gap-1.5";

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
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
