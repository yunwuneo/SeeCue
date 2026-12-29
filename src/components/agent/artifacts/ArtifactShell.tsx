"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AgentActionLinkTarget } from "@/lib/agent/types";
import { InlineArrowLink } from "../shared";

export interface ArtifactShellProps {
  icon: LucideIcon;
  kindLabel: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  footerLink?: {
    label: string;
    href?: string;
    target?: AgentActionLinkTarget;
    onClick?: () => void;
    disabled?: boolean;
  };
  footerExtra?: React.ReactNode;
  onNavigate?: (target: AgentActionLinkTarget) => void;
  borderTone?: "default" | "danger" | "warning";
  className?: string;
  children: React.ReactNode;
}

export function ArtifactShell({
  icon: Icon,
  kindLabel,
  subtitle,
  headerRight,
  footerLink,
  footerExtra,
  onNavigate,
  borderTone = "default",
  className,
  children,
}: ArtifactShellProps) {
  const borderClass =
    borderTone === "danger"
      ? "border-danger-border"
      : borderTone === "warning"
        ? "border-warning-border"
        : "border-line";

  const headerBorderClass =
    borderTone === "warning" ? "border-warning-border" : "border-line";

  const iconClass =
    borderTone === "warning" ? "text-warning-fg" : "text-accent-fg";

  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border bg-elevated motion-safe:animate-cue-reveal",
        borderClass,
        className
      )}
    >
      <header
        className={cn(
          "flex h-10 items-center justify-between gap-2 border-b px-4 max-md:px-3.5",
          headerBorderClass
        )}
      >
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <Icon
            className={cn("size-3.5 shrink-0", iconClass)}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span
            className={cn(
              "shrink-0 font-medium",
              borderTone === "warning" ? "text-warning-fg" : "text-fg-secondary"
            )}
          >
            {kindLabel}
          </span>
          {subtitle && (
            <>
              <span className="text-fg-subtle" aria-hidden="true">
                ·
              </span>
              <span className="truncate text-fg-muted">{subtitle}</span>
            </>
          )}
        </div>
        {headerRight && (
          <div className="flex shrink-0 items-center gap-1.5">{headerRight}</div>
        )}
      </header>

      <div className="px-4 py-3.5 max-md:px-3.5">{children}</div>

      {(footerLink || footerExtra) && (
        <footer className="flex h-10 items-center justify-end gap-2 border-t border-line px-4 max-md:px-3.5">
          {footerExtra}
          {footerLink && (
            <InlineArrowLink
              label={footerLink.label}
              href={footerLink.href}
              target={footerLink.target}
              onClick={footerLink.onClick}
              onNavigate={onNavigate}
              disabled={footerLink.disabled}
            />
          )}
        </footer>
      )}
    </section>
  );
}
