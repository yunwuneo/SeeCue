"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Plus, Search } from "lucide-react";
import { RELATIONSHIP_STAGES, type ContactRecord } from "@/types/domain";
import { Button } from "@/components/ui";
import {
  getContactAvatarTone,
  getContactInitial,
} from "@/components/workbench/types";
import { cn } from "@/lib/cn";

export interface MobileContactsListProps {
  contacts: ContactRecord[];
  onSelectContact: (contactId: string) => void;
  onOpenNewContact: () => void;
}

export function MobileContactsList({
  contacts,
  onSelectContact,
  onOpenNewContact,
}: MobileContactsListProps) {
  const [search, setSearch] = useState("");

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.nickname.toLowerCase().includes(q));
  }, [contacts, search]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas md:hidden">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
        <div className="flex items-baseline gap-1.5">
          <h1 className="text-base font-medium text-fg">联系人</h1>
          <span className="text-xs tabular-nums text-fg-subtle">{contacts.length}</span>
        </div>
        <Button
          variant="primary"
          size="sm"
          icon={Plus}
          data-tour="nav-new-contact"
          onClick={onOpenNewContact}
        >
          新建
        </Button>
      </header>

      {contacts.length >= 4 && (
        <div className="shrink-0 border-b border-line px-4 py-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="找一下联系人"
              className="h-9 w-full rounded-xl border border-line bg-surface pl-8 pr-3 text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(1rem+var(--nm-native-bottom-inset))]">
        {filteredContacts.length === 0 ? (
          <div className="px-6 py-16 text-center text-xs text-fg-subtle">
            {contacts.length === 0 ? "还没有建档，也可以直接在「提词」里闪回" : "没找到对应的联系人"}
          </div>
        ) : (
          <div className="divide-y divide-line border-b border-line">
            {filteredContacts.map((c) => {
              const stageLabel =
                RELATIONSHIP_STAGES.find((s) => s.value === c.relationshipStage)?.label ||
                c.relationshipStage;
              const pendingCount = c.pendingProposalsCount || 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectContact(c.id)}
                  className="flex h-15 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-hover-subtle active:bg-hover"
                >
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-medium",
                      getContactAvatarTone(c.id)
                    )}
                    aria-hidden="true"
                  >
                    {getContactInitial(c.nickname)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-fg">
                      {c.nickname}
                    </div>
                    <div className="truncate text-xs text-fg-subtle">{stageLabel}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {pendingCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-xs tabular-nums text-warning-fg">
                        <span
                          className="size-1.5 rounded-full bg-warning-fg"
                          aria-hidden="true"
                        />
                        {pendingCount}
                      </span>
                    )}
                    <ChevronRight
                      className="size-4 text-fg-subtle"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
