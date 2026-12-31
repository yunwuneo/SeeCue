"use client";

import { isPublicWebRuntime } from "@/lib/api-client";
import { useMemo, useState } from "react";
import {
  BookOpen,
  Compass,
  Lightbulb,
  MessageCircleMore,
  Plus,
  Search,
  Settings2,
  Shield,
  UserCircle2,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { AppView, NavigateDetail } from "@/lib/app-nav";
import { RELATIONSHIP_STAGES, type ContactRecord } from "@/types/domain";
import { BrandMark } from "@/components/BrandMark";
import { IconButton } from "@/components/ui";
import {
  getContactAvatarTone,
  getContactInitial,
} from "@/components/workbench/types";

export interface DesktopSidebarProps {
  contacts: ContactRecord[];
  activeView: AppView;
  selectedContactId: string | null;
  deepseekConfigured: boolean;
  healthLoaded: boolean;
  themeIcon: LucideIcon;
  themeLabel: string;
  onCycleTheme: () => void;
  onNavigate: (detail: NavigateDetail) => void;
  onOpenNewContact: () => void;
  onReplayTour: () => void;
}

function NavRow({
  icon: Icon,
  label,
  active,
  tour,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active: boolean;
  tour?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-tour={tour}
      data-sidebar-active={active ? "accent" : undefined}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
        active
          ? "bg-accent-soft font-medium text-accent-fg"
          : "text-fg-secondary hover:bg-hover-subtle hover:text-fg"
      )}
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className="truncate">{label}</span>
    </button>
  );
}

export function DesktopSidebar({
  contacts,
  activeView,
  selectedContactId,
  deepseekConfigured,
  healthLoaded,
  themeIcon,
  themeLabel,
  onCycleTheme,
  onNavigate,
  onOpenNewContact,
  onReplayTour,
}: DesktopSidebarProps) {
  const [search, setSearch] = useState("");

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.nickname.toLowerCase().includes(q));
  }, [contacts, search]);

  const isAgentActive = activeView === "agent" || activeView === "home";
  const isCueActive = activeView === "cue";
  const needsKey = healthLoaded && !deepseekConfigured;

  return (
    <aside
      data-shell-sidebar
      className="hidden w-[236px] shrink-0 flex-col border-r border-line bg-surface md:flex"
    >
      {/* Brand Row */}
      <div className="flex h-12 shrink-0 items-center justify-between px-3.5">
        <button
          type="button"
          onClick={() => onNavigate({ view: "agent" })}
          className="group/brand inline-flex items-center gap-2 rounded-lg px-1 py-1 text-[14px] font-semibold tracking-tight text-fg transition-colors hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
        >
          <BrandMark variant="glyph" size={20} interactive />
          <span>SeeCue</span>
        </button>

        <IconButton
          icon={themeIcon}
          label={themeLabel}
          size="sm"
          data-tour="sidebar-theme"
          onClick={onCycleTheme}
        />
      </div>

      {/* Pinned Primary Navigation */}
      <nav aria-label="主导航" className="shrink-0 space-y-0.5 px-2 pb-2">
        <NavRow
          icon={MessageCircleMore}
          label="问问 SeeCue"
          active={isAgentActive}
          tour="nav-agent"
          onClick={() => onNavigate({ view: "agent" })}
        />
        <NavRow
          icon={Lightbulb}
          label="召唤军师"
          active={isCueActive}
          tour="nav-cue"
          onClick={() => onNavigate({ view: "cue" })}
        />
      </nav>

      {/* Contacts Section */}
      <div className="flex min-h-0 flex-1 flex-col border-t border-line pt-2.5">
        <div className="flex shrink-0 items-center justify-between px-3.5 pb-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-fg-subtle">常聊的人</span>
            {contacts.length > 0 && (
              <span className="text-[11px] tabular-nums text-fg-subtle">
                {contacts.length}
              </span>
            )}
          </div>
          <IconButton
            icon={Plus}
            label="新建联系人"
            size="sm"
            data-tour="nav-new-contact"
            onClick={onOpenNewContact}
          />
        </div>

        {contacts.length >= 6 && (
          <div className="shrink-0 px-2.5 pb-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="search"
                data-sidebar-search
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="找一下…"
                className="h-7 w-full rounded-lg border border-line bg-canvas pl-7 pr-2 text-xs text-fg placeholder:text-fg-subtle focus:border-accent/50 focus:outline-none"
              />
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-0.5">
          {filteredContacts.length === 0 ? (
            <p className="px-2.5 py-6 text-center text-xs text-fg-subtle">
              {contacts.length === 0 ? "还没有联系人，点 + 记下常聊的人" : "没找到这个人"}
            </p>
          ) : (
            filteredContacts.map((c) => {
              const selected = activeView === "contact" && selectedContactId === c.id;
              const stageLabel =
                RELATIONSHIP_STAGES.find((s) => s.value === c.relationshipStage)?.label ||
                c.relationshipStage;
              const pendingCount = c.pendingProposalsCount || 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  data-sidebar-active={selected ? "default" : undefined}
                  onClick={() => onNavigate({ view: "contact", contactId: c.id })}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                    selected
                      ? "bg-hover text-fg"
                      : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
                  )}
                >
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium",
                      getContactAvatarTone(c.id)
                    )}
                    aria-hidden="true"
                  >
                    {getContactInitial(c.nickname)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium leading-tight text-fg">
                      {c.nickname}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-fg-subtle">
                      {stageLabel}
                    </div>
                  </div>
                  {pendingCount > 0 && (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-warning-fg"
                      title="有待确认的印象变化"
                    >
                      <span
                        className="size-1.5 rounded-full bg-warning-fg"
                        aria-hidden="true"
                      />
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom: Self Style + Settings & Utility Icons */}
      <div className="shrink-0 space-y-1 border-t border-line px-2 py-2">
        <button
          type="button"
          data-tour="nav-self"
          data-sidebar-active={activeView === "self" ? "default" : undefined}
          onClick={() => onNavigate({ view: "self" })}
          aria-current={activeView === "self" ? "page" : undefined}
          className={cn(
            "flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
            activeView === "self"
              ? "bg-hover font-medium text-fg"
              : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
          )}
        >
          <UserCircle2 className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">我的说话风格</span>
        </button>

        {isPublicWebRuntime() && (
          <button
            type="button"
            onClick={() => onNavigate({ view: "settings", settingsSection: "data" })}
            className="w-full truncate rounded-lg px-2.5 py-1 text-left text-[11px] text-fg-muted hover:bg-hover-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          >
            网页体验版 · 数据存于本浏览器
          </button>
        )}

        <div className="flex h-8 items-center justify-between gap-1 px-0.5">
          <button
            type="button"
            data-tour="sidebar-settings"
            data-sidebar-active={activeView === "settings" ? "default" : undefined}
            onClick={() => onNavigate({ view: "settings" })}
            aria-current={activeView === "settings" ? "page" : undefined}
            className={cn(
              "inline-flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
              activeView === "settings"
                ? "bg-hover font-medium text-fg"
                : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
            )}
          >
            <span className="relative inline-flex shrink-0">
              <Settings2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              {needsKey && (
                <span
                  aria-hidden="true"
                  className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-warning-fg"
                />
              )}
            </span>
            <span className="truncate">
              {needsKey ? "设置 · 未连 AI" : "设置"}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton
              icon={BookOpen}
              label="使用文档"
              size="sm"
              active={activeView === "guide"}
              data-sidebar-active={activeView === "guide" ? "default" : undefined}
              onClick={() => onNavigate({ view: "guide" })}
            />
            <IconButton
              icon={Shield}
              label="关于与隐私"
              size="sm"
              active={activeView === "about"}
              data-sidebar-active={activeView === "about" ? "default" : undefined}
              onClick={() => onNavigate({ view: "about" })}
            />
            <IconButton
              icon={Compass}
              label="重看引导"
              size="sm"
              onClick={onReplayTour}
            />
          </div>
        </div>
      </div>
    </aside>
  );
}
