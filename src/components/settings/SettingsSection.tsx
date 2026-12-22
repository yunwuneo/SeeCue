"use client";

import { ChevronDown, RotateCcw } from "lucide-react";
import type { SettingsSectionId } from "@/lib/settings-nav";

interface SettingsSectionProps {
  id: SettingsSectionId;
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  dirtyCount?: number;
  variant?: "accordion" | "panel";
  expanded?: boolean;
  onToggle?: () => void;
  highlighted?: boolean;
  canResetSection?: boolean;
  onResetSection?: () => void;
  sectionRef?: React.Ref<HTMLElement>;
  children: React.ReactNode;
}

export function SettingsSection({
  id,
  icon,
  title,
  subtitle,
  badge,
  dirtyCount = 0,
  variant = "accordion",
  expanded = true,
  onToggle,
  highlighted = false,
  canResetSection = false,
  onResetSection,
  sectionRef,
  children,
}: SettingsSectionProps) {
  const panelId = `settings-section-panel-${id}`;

  if (variant === "panel") {
    return (
      <section
        ref={sectionRef}
        id={`settings-section-${id}`}
        className={`scroll-mt-4 transition-colors duration-500 ${
          highlighted ? "rounded-lg ring-1 ring-accent/45 ring-offset-4 ring-offset-canvas" : ""
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface-2">
              {icon}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-medium text-zinc-100">{title}</h2>
                {badge}
                {dirtyCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-accent-strong">
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-accent"
                      aria-hidden="true"
                    />
                    {dirtyCount} 项修改
                  </span>
                )}
              </div>
              {subtitle && (
                <p className="mt-0.5 truncate text-xs text-zinc-500">{subtitle}</p>
              )}
            </div>
          </div>

          {canResetSection && onResetSection && (
            <button
              type="button"
              onClick={onResetSection}
              aria-label={`本组恢复默认：${title}`}
              title="本组恢复默认"
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[11px] text-zinc-400 transition-colors hover:border-line-strong hover:bg-white/[0.04] hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              <span className="hidden sm:inline">恢复默认</span>
            </button>
          )}
        </div>

        <div id={panelId} className="space-y-4 border-t border-line pt-4">
          {children}
        </div>
      </section>
    );
  }

  return (
    <section
      ref={sectionRef}
      id={`settings-section-${id}`}
      className={`scroll-mt-6 rounded-lg border transition-colors duration-500 ${
        highlighted
          ? "border-accent/45 bg-accent/[0.03] ring-1 ring-accent/50"
          : "border-line bg-surface"
      }`}
    >
      <div className="flex items-center gap-2 px-5 py-3.5">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={panelId}
            className="flex w-full min-w-0 items-center gap-3 rounded-md text-left transition-colors hover:opacity-95 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-surface-2">
              {icon}
            </span>
            <span className="block min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-zinc-100">{title}</span>
                {badge}
                {!expanded && dirtyCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-accent-strong">
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-accent"
                      aria-hidden="true"
                    />
                    {dirtyCount} 项修改
                  </span>
                )}
              </span>
              {subtitle && (
                <span className="mt-0.5 block truncate text-xs font-normal text-zinc-500">
                  {subtitle}
                </span>
              )}
            </span>
            <ChevronDown
              aria-hidden="true"
              strokeWidth={1.75}
              className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </button>
        </h2>

        {expanded && canResetSection && onResetSection && (
          <button
            type="button"
            onClick={onResetSection}
            aria-label={`本组恢复默认：${title}`}
            title="本组恢复默认"
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[11px] text-zinc-400 transition-colors hover:border-line-strong hover:bg-white/[0.04] hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
            <span className="hidden sm:inline">本组恢复默认</span>
          </button>
        )}
      </div>

      {expanded && (
        <div
          id={panelId}
          className="space-y-4 border-t border-line px-5 py-4 motion-safe:animate-fade-up"
        >
          {children}
        </div>
      )}
    </section>
  );
}
