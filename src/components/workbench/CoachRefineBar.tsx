"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageCircleMore } from "lucide-react";
import { cn } from "@/lib/cn";
import { SIMULATE_LIMITS } from "@/lib/simulation-utils";
import { SeeCueDots } from "@/components/SeeCueCat";

export const COACH_REFINE_QUICK_PILLS = [
  {
    label: "再自然点",
    instruction: "整体改得更口语、更像平时随手发的，别像写作文",
  },
  {
    label: "再短点",
    instruction: "每句再短一些，能一句说完就别分两句",
  },
  {
    label: "委婉点",
    instruction: "语气再软一点，留余地，别让 TA 有压力",
  },
  {
    label: "主动点",
    instruction: "再往前推一步，主动表达兴趣或约下一步",
  },
] as const;

export interface CoachRefineBarProps {
  targetLabel?: string;
  refining: boolean;
  refiningInstruction?: string | null;
  refineSuccessSeq?: number;
  error?: string | null;
  reachedLimit: boolean;
  disabled?: boolean;
  onRefine: (instruction: string) => void;
  onCancelRefine?: () => void;
  onHandoffToAgent: () => void;
  onFocusChange?: (focused: boolean) => void;
}

function summarizeInstruction(text: string | null | undefined): string {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "你的要求";
  const chars = Array.from(cleaned);
  return chars.length > 16 ? `${chars.slice(0, 16).join("")}…` : cleaned;
}

export function CoachRefineBar({
  targetLabel,
  refining,
  refiningInstruction,
  refineSuccessSeq = 0,
  error,
  reachedLimit,
  disabled = false,
  onRefine,
  onCancelRefine,
  onHandoffToAgent,
  onFocusChange,
}: CoachRefineBarProps) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastCustomSubmittedRef = useRef<string | null>(null);
  const prevSuccessSeqRef = useRef(refineSuccessSeq);
  const onFocusChangeRef = useRef(onFocusChange);
  onFocusChangeRef.current = onFocusChange;
  const maxLen = 200;

  // Only clear custom draft when parent explicitly signals a successful refinement
  useEffect(() => {
    if (refineSuccessSeq > prevSuccessSeqRef.current) {
      prevSuccessSeqRef.current = refineSuccessSeq;
      const submitted = lastCustomSubmittedRef.current;
      lastCustomSubmittedRef.current = null;
      if (submitted !== null) {
        setValue((prev) => (prev.trim() === submitted ? "" : prev));
        if (textareaRef.current) {
          textareaRef.current.style.height = "auto";
        }
      }
    }
  }, [refineSuccessSeq]);

  // Safety net: ensure focus state clears when refining starts or component unmounts
  useEffect(() => {
    if (refining) {
      onFocusChangeRef.current?.(false);
    }
  }, [refining]);

  useEffect(() => {
    return () => {
      onFocusChangeRef.current?.(false);
    };
  }, []);

  // Keep textarea height synced when remounted with preserved draft text
  useEffect(() => {
    if (refining || reachedLimit) return;
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [refining, reachedLimit, value]);

  const trimmed = value.trim();
  const canSend = Boolean(trimmed) && !refining && !disabled && !reachedLimit;

  const handleSubmit = () => {
    if (!canSend) return;
    const toSend = trimmed;
    lastCustomSubmittedRef.current = toSend;
    onFocusChange?.(false);
    textareaRef.current?.blur();
    onRefine(toSend);
  };

  const handleQuickPill = (instruction: string) => {
    if (refining || disabled || reachedLimit) return;
    lastCustomSubmittedRef.current = null;
    onFocusChange?.(false);
    onRefine(instruction);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const safeTarget = targetLabel?.trim() || "TA";

  return (
    <div className="space-y-3 border-t border-line pt-5">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-fg-subtle">再改改这组回复</span>
        <button
          type="button"
          onClick={onHandoffToAgent}
          className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs text-fg-muted transition-colors hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
        >
          <MessageCircleMore
            className="size-3.5 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>
            带去问问 SeeCue
            <span className="hidden min-[380px]:inline"> 细聊</span>
          </span>
        </button>
      </div>

      {reachedLimit ? (
        <p className="rounded-xl border border-line bg-surface/60 px-3.5 py-2.5 text-xs leading-relaxed text-fg-muted">
          本轮微调已达 {SIMULATE_LIMITS.maxRefinementVersion} 版上限，可点击右上角「带去问问 SeeCue」继续深聊
        </p>
      ) : refining ? (
        <div
          role="status"
          aria-live="polite"
          className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5"
        >
          <div className="flex min-w-0 items-center gap-2.5 text-xs text-fg-muted">
            <SeeCueDots active />
            <span className="truncate">
              正在按「{summarizeInstruction(refiningInstruction)}」改…
            </span>
          </div>
          {onCancelRefine && (
            <button
              type="button"
              onClick={onCancelRefine}
              className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-fg-subtle transition-colors hover:bg-hover hover:text-fg"
            >
              取消
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Quick tone pills (click triggers refinement immediately) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {COACH_REFINE_QUICK_PILLS.map((pill) => (
              <button
                key={pill.label}
                type="button"
                disabled={disabled}
                onClick={() => handleQuickPill(pill.instruction)}
                className="inline-flex h-7 items-center rounded-full border border-line bg-surface/70 px-2.5 text-xs text-fg-secondary transition-colors hover:border-line-strong hover:bg-hover-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pill.label}
              </button>
            ))}
          </div>

          {/* Inline refinement composer */}
          <div className="flex items-end gap-2 rounded-xl border border-line bg-surface px-3 py-2 transition-colors focus-within:border-accent/45">
            <textarea
              ref={textareaRef}
              rows={1}
              enterKeyHint="send"
              maxLength={maxLen}
              disabled={disabled}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                const el = e.target;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
              }}
              onKeyDown={handleKeyDown}
              onFocus={() => onFocusChange?.(true)}
              onBlur={() => onFocusChange?.(false)}
              placeholder={`比如：顺便约${safeTarget}周末见面`}
              className="block max-h-[96px] min-h-[24px] flex-1 resize-none overflow-y-auto bg-transparent py-0.5 text-[13px] max-md:text-[15px] leading-[1.5] text-fg placeholder:text-fg-subtle focus:outline-none disabled:opacity-50"
            />
            <div className="flex shrink-0 items-center gap-1.5">
              {value.length > 160 && (
                <span className="text-[11px] tabular-nums text-fg-subtle">
                  {value.length}/{maxLen}
                </span>
              )}
              <button
                type="button"
                aria-label="按要求再改一版"
                title="Enter 发送 · Shift+Enter 换行"
                disabled={!canSend}
                onClick={handleSubmit}
                className={cn(
                  "inline-flex size-8 items-center justify-center rounded-full bg-accent/10 text-accent-fg transition-colors hover:bg-accent/18 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-40"
                )}
              >
                <ArrowUp className="size-4" strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {error && !refining && (
        <p className="text-xs text-danger-fg">{error}</p>
      )}
    </div>
  );
}
