"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Link2,
  ListChecks,
  MessageCircleMore,
  Reply,
  ShieldCheck,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import type { AgentCoachHandoffDraft } from "@/lib/agent/types";
import type { ContactRecord } from "@/types/domain";
import { SeeCueCatHead } from "@/components/SeeCueCat";

export interface AgentEmptyStateProps {
  contacts: ContactRecord[];
  focusContact?: ContactRecord | null;
  coachHandoff?: AgentCoachHandoffDraft | null;
  composerFocused: boolean;
  onFillPrompt: (text: string, selection?: { start: number; end: number }) => void;
  onSendPrompt: (text: string) => void;
}

interface PromptChipItem {
  key: string;
  icon: LucideIcon;
  node: React.ReactNode;
  onClick: () => void;
}

export function AgentEmptyState({
  contacts,
  focusContact = null,
  coachHandoff = null,
  composerFocused,
  onFillPrompt,
  onSendPrompt,
}: AgentEmptyStateProps) {
  const [winking, setWinking] = useState(false);
  const prevFocusedRef = useRef(composerFocused);
  const winkTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const wasFocused = prevFocusedRef.current;
    prevFocusedRef.current = composerFocused;
    if (!wasFocused && composerFocused) {
      setWinking(true);
      if (winkTimerRef.current !== null) {
        window.clearTimeout(winkTimerRef.current);
      }
      winkTimerRef.current = window.setTimeout(() => {
        setWinking(false);
        winkTimerRef.current = null;
      }, 300);
    }
  }, [composerFocused]);

  useEffect(() => {
    return () => {
      if (winkTimerRef.current !== null) {
        window.clearTimeout(winkTimerRef.current);
      }
    };
  }, []);

  const prompts = useMemo<PromptChipItem[]>(() => {
    if (coachHandoff) {
      const target = coachHandoff.contactNickname || "TA";
      return [
        {
          key: "handoff-compare",
          icon: MessageCircleMore,
          node: <span>这 3 句里哪句最合适，为什么？</span>,
          onClick: () =>
            onSendPrompt("这 3 句里哪句最合适，帮我比比各自的风险和效果？"),
        },
        {
          key: "handoff-subtext",
          icon: Reply,
          node: <span>再深聊下 {target} 这句话的潜台词</span>,
          onClick: () =>
            onSendPrompt(`再帮我细拆一下 ${target} 这句话背后的情绪和潜台词。`),
        },
        {
          key: "handoff-next",
          icon: ShieldCheck,
          node: <span>如果我发第二句，{target} 可能会怎么接？</span>,
          onClick: () =>
            onSendPrompt(`如果我按第 2 句发出去，${target} 大概率会怎么接，我下一步怎么聊？`),
        },
        {
          key: "handoff-rewrite",
          icon: Link2,
          node: <span>帮我把这几句改得更轻松不刻意</span>,
          onClick: () =>
            onSendPrompt("帮我把上面最稳的那句再改得更轻松随手一点，不要太像刻意接话。"),
        },
      ];
    }

    if (focusContact) {
      const nick = focusContact.nickname;
      return [
        {
          key: "focus-reply",
          icon: Reply,
          node: (
            <span>
              结合 <span className="font-medium text-fg">{nick}</span> 的档案，帮我想怎么自然接话
            </span>
          ),
          onClick: () =>
            onFillPrompt(`结合 ${nick} 的档案，帮我想怎么自然接话：`),
        },
        {
          key: "focus-check",
          icon: ShieldCheck,
          node: (
            <span>
              和 <span className="font-medium text-fg">{nick}</span> 聊最近要注意什么？
            </span>
          ),
          onClick: () =>
            onFillPrompt(`和 ${nick} 聊天最近有哪些需要注意或避坑的地方？`),
        },
      ];
    }

    const recentContact =
      contacts.length > 0
        ? [...contacts].sort((a, b) => b.updatedAt - a.updatedAt)[0]
        : null;

    const topProposalContact =
      contacts
        .filter((c) => (c.pendingProposalsCount || 0) > 0)
        .sort(
          (a, b) =>
            (b.pendingProposalsCount || 0) - (a.pendingProposalsCount || 0)
        )[0] ?? null;

    const items: PromptChipItem[] = [];

    // 1. Reply scenario
    if (recentContact) {
      const promptText = `${recentContact.nickname} 说周末约饭，我该怎么回？`;
      items.push({
        key: "reply",
        icon: Reply,
        node: (
          <span>
            <span className="font-medium text-fg">{recentContact.nickname}</span>{" "}
            说周末约饭，我该怎么回？
          </span>
        ),
        onClick: () => onFillPrompt(promptText),
      });
    } else {
      const promptText = "TA 说周末约饭，我该怎么回？";
      items.push({
        key: "reply",
        icon: Reply,
        node: <span>TA 说周末约饭，我该怎么回？</span>,
        onClick: () => onFillPrompt(promptText),
      });
    }

    // 2. Social link scenario
    items.push({
      key: "social",
      icon: Link2,
      node: <span>帮我读一下这个小红书主页：</span>,
      onClick: () => onFillPrompt("帮我读一下这个小红书主页："),
    });

    // 3. Pending proposals (auto-send) or create contact fallback
    if (topProposalContact) {
      const count = topProposalContact.pendingProposalsCount || 0;
      const sendText = `${topProposalContact.nickname} 有 ${count} 条印象等确认，带我过一遍`;
      items.push({
        key: "proposals",
        icon: ListChecks,
        node: (
          <span>
            <span className="font-medium text-fg">
              {topProposalContact.nickname}
            </span>{" "}
            有 <span className="tabular-nums">{count}</span> 条印象等确认，带我过一遍
          </span>
        ),
        onClick: () => onSendPrompt(sendText),
      });
    } else if (!recentContact) {
      items.push({
        key: "create",
        icon: UserPlus,
        node: <span>帮我把一个新认识的人记下来</span>,
        onClick: () => onFillPrompt("帮我把一个新认识的人记下来："),
      });
    }

    // 4. Sandbox draft check (select quoted text)
    const sandboxText = "“在忙吗”发出去会不会太生硬？";
    items.push({
      key: "sandbox",
      icon: ShieldCheck,
      node: <span>“在忙吗”发出去会不会太生硬？</span>,
      onClick: () => onFillPrompt(sandboxText, { start: 1, end: 4 }),
    });

    return items.slice(0, 4);
  }, [coachHandoff, contacts, focusContact, onFillPrompt, onSendPrompt]);

  return (
    <div className="my-auto flex flex-col items-center pb-[8vh] text-center">
      <SeeCueCatHead mood={winking ? "wink" : "observe"} size={40} />
      <h1 className="mt-4 text-[20px] font-medium tracking-tight text-fg sm:text-[22px]">
        {coachHandoff ? "接着这组回复，想细聊什么？" : "想到谁、遇到什么，直接说"}
      </h1>
      <p className="mt-1.5 text-[13px] text-fg-subtle">
        {coachHandoff
          ? "已带上原话和当前这版建议，直接问就行"
          : "也可以把聊天截图粘贴进来"}
      </p>
      <div className="mt-7 flex w-full max-w-[560px] flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
        {prompts.map((p) => {
          const Icon = p.icon;
          return (
            <button
              key={p.key}
              type="button"
              onClick={p.onClick}
              className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line px-3.5 py-1.5 text-left text-[13px] text-fg-secondary transition-colors hover:border-line-strong hover:bg-hover-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 max-sm:w-full max-sm:justify-start"
            >
              <Icon
                className="size-3.5 shrink-0 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 truncate sm:whitespace-normal">{p.node}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
