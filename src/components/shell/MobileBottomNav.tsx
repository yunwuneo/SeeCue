"use client";

import {
  AudioLines,
  MessageCircleMore,
  Settings2,
  UserCircle2,
  Users,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { AppView } from "@/lib/app-nav";

export interface MobileBottomNavProps {
  activeView: AppView;
  hasAnyPendingProposals: boolean;
  needsKey: boolean;
  onSelectAgent: () => void;
  onSelectCue: () => void;
  onSelectContacts: () => void;
  onSelectSelf: () => void;
  onSelectSettings: () => void;
}

export function MobileBottomNav({
  activeView,
  hasAnyPendingProposals,
  needsKey,
  onSelectAgent,
  onSelectCue,
  onSelectContacts,
  onSelectSelf,
  onSelectSettings,
}: MobileBottomNavProps) {
  const isAgentActive = activeView === "agent" || activeView === "home";
  const isCueActive = activeView === "cue";

  const items = [
    {
      key: "agent",
      label: "问问",
      icon: MessageCircleMore,
      active: isAgentActive,
      dot: false,
      tour: "nav-agent",
      onClick: onSelectAgent,
    },
    {
      key: "cue",
      label: "提词",
      icon: AudioLines,
      active: isCueActive,
      dot: false,
      tour: "nav-cue",
      onClick: onSelectCue,
    },
    {
      key: "contact",
      label: "联系人",
      icon: Users,
      active: activeView === "contact",
      dot: hasAnyPendingProposals,
      tour: "nav-new-contact",
      onClick: onSelectContacts,
    },
    {
      key: "self",
      label: "我的",
      icon: UserCircle2,
      active: activeView === "self",
      dot: false,
      tour: "nav-self",
      onClick: onSelectSelf,
    },
    {
      key: "settings",
      label: "设置",
      icon: Settings2,
      active: activeView === "settings",
      dot: needsKey,
      tour: "sidebar-settings",
      onClick: onSelectSettings,
    },
  ] as const;

  return (
    <nav
      aria-label="底部导航"
      className="flex shrink-0 items-center border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="grid h-14 w-full grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              data-tour={item.tour}
              onClick={item.onClick}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors",
                item.active ? "font-medium text-accent-fg" : "text-fg-muted"
              )}
            >
              {item.active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-[2px] w-5 rounded-full bg-accent"
                />
              )}
              <span className="relative">
                <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
                {item.dot && (
                  <span
                    className="absolute -right-1 -top-0.5 size-1.5 rounded-full bg-warning-fg"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
