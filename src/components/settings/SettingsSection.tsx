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
  expanded: boolean;
  onToggle: () => void;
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
  expanded,
  onToggle,
  highlighted = false,
  canResetSection = false,
  onResetSection,
  sectionRef,
  children,
}: SettingsSectionProps) {
  const panelId = `settings-section-panel-${id}`;

  return (
    <section
      ref={sectionRef}
      id={`settings-section-${id}`}
      className={`scroll-mt-6 rounded-2xl border transition-all duration-700 ${
        highlighted
          ? "border-indigo-400/40 bg-indigo-500/[0.03] ring-2 ring-indigo-400/60"
          : "border-white/10 bg-[#12151e]"
      }`}
    >
      <div className="flex items-center gap-2 px-5 py-4">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={panelId}
            className="flex w-full min-w-0 items-center gap-3 rounded-lg text-left transition hover:opacity-95 focus:outline-none focus-visible:ring-1 focus-visible:ring-indigo-400/50"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#0b0d12]">
              {icon}
            </span>
            <span className="block min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-white">{title}</span>
                {badge}
                {!expanded && dirtyCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-indigo-400/30 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200">
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-indigo-400"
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
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-400 transition hover:bg-white/[0.07] hover:text-zinc-200"
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">本组恢复默认</span>
          </button>
        )}
      </div>

      {expanded && (
        <div
          id={panelId}
          className="space-y-4 border-t border-white/10 px-5 py-4 motion-safe:animate-fade-up"
        >
          {children}
        </div>
      )}
    </section>
  );
}
