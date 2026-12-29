"use client";

import { PanelLeft, SquarePen } from "lucide-react";
import type { ContactRecord } from "@/types/domain";
import { Button, IconButton } from "@/components/ui";
import { ContactTag, KeyMissingPill } from "./shared";

export interface AgentHeaderProps {
  title: string | null;
  boundContact: ContactRecord | null;
  needsKey: boolean;
  isEmpty: boolean;
  onOpenHistory: () => void;
  onNewChat: () => void;
  onSelectContact: (contactId: string) => void;
}

export function AgentHeader({
  title,
  boundContact,
  needsKey,
  isEmpty,
  onOpenHistory,
  onNewChat,
  onSelectContact,
}: AgentHeaderProps) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-3 md:px-4">
      <div className="flex min-w-0 items-center gap-1">
        <IconButton
          icon={PanelLeft}
          label="历史对话"
          size="sm"
          data-tour="agent-history"
          onClick={onOpenHistory}
        />
        <div className="flex min-w-0 items-center gap-1.5 pl-0.5">
          <span
            key={title || "new"}
            className="truncate text-[13px] font-medium text-fg motion-safe:animate-fade-up"
          >
            {title || "新对话"}
          </span>
          {boundContact && (
            <ContactTag
              contact={boundContact}
              compact
              onClick={() => onSelectContact(boundContact.id)}
            />
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {needsKey && <KeyMissingPill />}
        <Button
          variant="ghost"
          size="sm"
          icon={SquarePen}
          disabled={isEmpty}
          title="新对话（⌘/Ctrl+Shift+O）"
          onClick={onNewChat}
          className="max-md:w-10 max-md:px-0"
        >
          <span className="max-md:sr-only">新对话</span>
        </Button>
      </div>
    </header>
  );
}
