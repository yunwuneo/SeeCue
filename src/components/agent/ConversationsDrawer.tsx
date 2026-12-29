"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  MoreHorizontal,
  Pencil,
  Search,
  SquarePen,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { AgentConversationSummary, ContactRecord } from "@/types/domain";
import { SeeCueDots } from "@/components/SeeCueCat";
import { ActionMenu, ConfirmModal, Drawer, IconButton } from "@/components/ui";
import {
  ContactTag,
  formatRelativeTime,
  groupConversationsByDate,
  resolveContact,
} from "./shared";

export interface ConversationsDrawerProps {
  open: boolean;
  onClose: () => void;
  conversations: AgentConversationSummary[];
  contacts: ContactRecord[];
  activeConversationId: string | null;
  streamingConversationId: string | null;
  onSelectConversation: (conversationId: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
}

export function ConversationsDrawer({
  open,
  onClose,
  conversations,
  contacts,
  activeConversationId,
  streamingConversationId,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onDeleteConversation,
}: ConversationsDrawerProps) {
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [deleteTarget, setDeleteTarget] =
    useState<AgentConversationSummary | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setEditingTitle("");
      return;
    }
    if (conversations.length >= 6) {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [open, conversations.length]);

  useEffect(() => {
    if (editingId) {
      window.requestAnimationFrame(() => {
        editInputRef.current?.focus();
        editInputRef.current?.select();
      });
    }
  }, [editingId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.lastContactNickname || "").toLowerCase().includes(q)
    );
  }, [conversations, search]);

  const groups = useMemo(() => groupConversationsByDate(filtered), [filtered]);

  const commitRename = async (id: string) => {
    const trimmed = editingTitle.trim();
    if (!trimmed || renaming) {
      setEditingId(null);
      return;
    }
    setRenaming(true);
    try {
      await onRenameConversation(id, trimmed);
    } finally {
      setRenaming(false);
      setEditingId(null);
    }
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        side="left"
        width="sm"
        mobile="sheet"
        title="历史对话"
        flushBody
        headerActions={
          <IconButton
            icon={SquarePen}
            label="新对话"
            size="sm"
            onClick={() => {
              onNewChat();
              onClose();
            }}
          />
        }
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface">
          {conversations.length >= 6 && (
            <div className="shrink-0 px-3 pb-1 pt-2.5">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="找一下…"
                  className="h-8 w-full rounded-lg border border-line bg-canvas pl-8 pr-2 text-xs text-fg placeholder:text-fg-subtle focus:border-accent/50 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1 pb-safe">
            {groups.length === 0 ? (
              <p className="py-10 text-center text-xs text-fg-subtle">
                {conversations.length === 0 ? "还没有对话" : "没找到相关对话"}
              </p>
            ) : (
              groups.map((group) => (
                <section key={group.label}>
                  <h3 className="px-2.5 pb-1 pt-3 text-[11px] font-medium text-fg-subtle">
                    {group.label}
                  </h3>
                  <div className="space-y-0.5">
                    {group.items.map((c) => {
                      const active = c.id === activeConversationId;
                      const isBusy = c.id === streamingConversationId;
                      const isEditing = editingId === c.id;
                      const contact =
                        resolveContact(contacts, c.lastContactId) ??
                        (c.lastContactId && c.lastContactNickname
                          ? {
                              id: c.lastContactId,
                              nickname: c.lastContactNickname,
                            }
                          : null);

                      return (
                        <div
                          key={c.id}
                          className={cn(
                            "group/row flex h-11 items-center gap-2 rounded-xl px-2.5 transition-colors",
                            active
                              ? "bg-hover text-fg"
                              : "text-fg-secondary hover:bg-hover-subtle"
                          )}
                        >
                          {isEditing ? (
                            <input
                              ref={editInputRef}
                              type="text"
                              maxLength={80}
                              value={editingTitle}
                              disabled={renaming}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void commitRename(c.id);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setEditingId(null);
                                }
                              }}
                              onBlur={() => void commitRename(c.id)}
                              className="h-8 min-w-0 flex-1 rounded-lg border border-accent/50 bg-canvas px-2 text-[13px] text-fg focus:outline-none"
                            />
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectConversation(c.id);
                                  onClose();
                                }}
                                className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                              >
                                <span className="block truncate text-[13px] font-medium">
                                  {c.title || "新对话"}
                                </span>
                              </button>

                              {contact && (
                                <ContactTag contact={contact} compact />
                              )}

                              {isBusy ? (
                                <span className="shrink-0">
                                  <SeeCueDots active />
                                </span>
                              ) : (
                                <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle group-focus-within/row:hidden group-hover/row:hidden max-md:inline">
                                  {formatRelativeTime(c.updatedAt)}
                                </span>
                              )}

                              <ActionMenu
                                align="end"
                                label="更多"
                                trigger={
                                  <IconButton
                                    icon={MoreHorizontal}
                                    size="sm"
                                    label="更多"
                                    className="hidden group-focus-within/row:inline-flex group-hover/row:inline-flex max-md:inline-flex"
                                  />
                                }
                                items={[
                                  {
                                    key: "rename",
                                    label: "重命名",
                                    icon: Pencil,
                                    onSelect: () => {
                                      setEditingId(c.id);
                                      setEditingTitle(c.title || "新对话");
                                    },
                                  },
                                  {
                                    key: "delete",
                                    label: "删除",
                                    icon: Trash2,
                                    tone: "danger",
                                    separatorBefore: true,
                                    onSelect: () => setDeleteTarget(c),
                                  },
                                ]}
                              />
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      </Drawer>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const id = deleteTarget.id;
          setDeleteTarget(null);
          await onDeleteConversation(id);
        }}
        title={deleteTarget ? `删除「${deleteTarget.title || "新对话"}」？` : "删除对话"}
        description="这条对话和里面的回复记录会被一起删掉，无法恢复。"
        confirmLabel="删除"
        tone="danger"
      />
    </>
  );
}
