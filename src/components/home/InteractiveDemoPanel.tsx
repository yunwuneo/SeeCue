"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, IconButton, SegmentedControl, type TabItem } from "@/components/ui";

export interface InteractiveDemoPanelProps {
  aiConfigured: boolean;
  onDismiss: () => void;
  onAction: () => void;
}

type DemoTab = "replies" | "sandbox";

const DEMO_TABS: Array<TabItem<DemoTab>> = [
  { value: "replies", label: "三种回法" },
  { value: "sandbox", label: "发前排雷" },
];

interface DemoReplyOption {
  id: string;
  tier: string;
  note: string;
  messages: string[];
}

const DEMO_REPLY_OPTIONS: readonly DemoReplyOption[] = [
  {
    id: "safe",
    tier: "稳妥",
    note: "不急着推进，先接住情绪",
    messages: [
      "确实 这天气出门容易白跑",
      "本来打算去哪逛来着",
    ],
  },
  {
    id: "natural",
    tier: "自然",
    note: "顺势给个低压力替代",
    messages: [
      "那挺扫兴的 不过雨天咖啡店一般人少",
      "你要实在想出门 我知道一家靠窗挺舒服的",
    ],
  },
  {
    id: "playful",
    tier: "推拉",
    note: "轻轻调侃，留点悬念",
    messages: [
      "下雨正好省得你走累了",
      "不过你要想补这场 我倒是可以帮你挑个室内的",
    ],
  },
];

const DEMO_SAFER_REWRITE = [
  "那确实有点可惜 下雨天逛室内市集或者找家安静咖啡店也不错",
  "要是不嫌麻烦 周末我可以帮你参谋个地方",
];

export function InteractiveDemoPanel({
  aiConfigured,
  onDismiss,
  onAction,
}: InteractiveDemoPanelProps) {
  const [tab, setTab] = useState<DemoTab>("replies");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 1500);
    } catch {
      // clipboard unavailable in restricted context
    }
  };

  return (
    <section
      aria-label="效果演示"
      className="overflow-hidden rounded-lg border border-line bg-surface/50"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="size-1.5 shrink-0 rounded-full bg-accent"
            aria-hidden="true"
          />
          <h2 className="text-xs font-medium text-fg">效果演示</h2>
          <span className="truncate text-[11px] text-fg-subtle">
            无需 AI 钥匙 · 虚拟示例
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <SegmentedControl<DemoTab>
            ariaLabel="切换演示模式"
            size="sm"
            value={tab}
            onChange={setTab}
            items={DEMO_TABS}
          />
          <IconButton
            icon={X}
            label="隐藏演示"
            size="sm"
            onClick={onDismiss}
          />
        </div>
      </div>

      {/* Scenario Context Header */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-line bg-surface-2/40 px-4 py-2.5 text-xs">
        <span className="shrink-0 font-medium text-fg-secondary">
          林夕 · 暧昧拉扯
        </span>
        <span className="text-fg-subtle" aria-hidden="true">
          对方发来
        </span>
        <span className="rounded-md border border-line bg-canvas px-2.5 py-1 text-[13px] text-fg">
          周末好像要下雨，本来还想出去逛逛的
        </span>
      </div>

      {/* Body */}
      <div className="px-4 py-4">
        {tab === "replies" ? (
          <div className="space-y-3.5">
            {/* One-line summary */}
            <p className="text-xs leading-relaxed text-fg-muted">
              <span className="font-medium text-fg-secondary">潜台词：</span>
              大概率在留个话题口子，顺便看你会不会接招。
              <span className="mx-2 text-line-strong" aria-hidden="true">
                |
              </span>
              <span className="font-medium text-fg-secondary">避坑：</span>
              别直接回「下雨就在家睡觉吧」或上来就约去私密场所。
            </p>

            {/* Three tiers side-by-side */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {DEMO_REPLY_OPTIONS.map((option) => {
                const allKey = `${option.id}:all`;
                const allCopied = copiedKey === allKey;
                return (
                  <div
                    key={option.id}
                    className="flex flex-col rounded-md border border-line bg-canvas p-3"
                  >
                    <div className="mb-2 flex items-baseline justify-between gap-2 border-b border-line pb-1.5">
                      <span className="text-xs font-medium text-fg">
                        {option.tier}
                      </span>
                      <span className="truncate text-[11px] text-fg-subtle">
                        {option.note}
                      </span>
                    </div>

                    <div className="flex-1 space-y-2">
                      {option.messages.map((msg, idx) => {
                        const itemKey = `${option.id}:${idx}`;
                        const isCopied = copiedKey === itemKey;
                        return (
                          <button
                            key={itemKey}
                            type="button"
                            onClick={() => void handleCopy(itemKey, msg)}
                            title="点击复制这条"
                            className="group flex w-full items-start justify-between gap-2 rounded-md border border-line bg-surface-2/60 px-2.5 py-2 text-left text-[13px] leading-snug text-fg transition-colors hover:border-line-strong hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                          >
                            <span className="min-w-0 flex-1">{msg}</span>
                            <span
                              className={cn(
                                "mt-0.5 inline-flex shrink-0 items-center gap-0.5 text-[10px]",
                                isCopied
                                  ? "text-success-fg"
                                  : "text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                              )}
                            >
                              {isCopied ? (
                                <>
                                  <Check className="size-3" strokeWidth={1.75} aria-hidden="true" />
                                  <span>已复制</span>
                                </>
                              ) : (
                                <Copy className="size-3" strokeWidth={1.75} aria-hidden="true" />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-2.5 flex justify-end border-t border-line pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(allKey, option.messages.join("\n"))
                        }
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-hover",
                          allCopied ? "text-success-fg" : "text-fg-muted hover:text-fg"
                        )}
                      >
                        {allCopied ? (
                          <>
                            <Check className="size-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="size-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>复制全部</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Draft preview */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="shrink-0 text-fg-subtle">拟发草稿</span>
              <span className="rounded-md border border-warning-border bg-warning-bg px-2.5 py-1 text-[13px] text-fg">
                那要不来我家看电影？顺便我给你做饭
              </span>
            </div>

            {/* 2-column diagnosis */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-2.5 rounded-md border border-line bg-canvas p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-warning-fg">
                  <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>风险偏高</span>
                </div>
                <ul className="space-y-1.5 text-xs leading-relaxed text-fg-secondary">
                  <li className="flex items-start gap-2">
                    <span className="mt-1.5 size-1 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                    <span>
                      还没单独见过几次就发出「来我家」的私密邀约，容易让对方突然警惕。
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="mt-1.5 size-1 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                    <span>
                      对方只是随口提天气，步子迈太快会把轻松的拉扯感变成压迫感。
                    </span>
                  </li>
                </ul>
              </div>

              <div className="space-y-2.5 rounded-md border border-line bg-canvas p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-fg">最可能反应</span>
                  <span className="tabular-nums text-warning-fg">
                    有防备 · 可能性 55%
                  </span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="rounded-md border border-line bg-surface-2/60 px-2.5 py-1.5 text-[13px] text-fg">
                    哈哈再说吧，周末也可能要加班
                  </div>
                  <p className="text-[11px] leading-relaxed text-fg-muted">
                    心里话：「有点太突然了，先找个理由婉拒看看。」
                  </p>
                </div>

                <div className="border-t border-line pt-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-fg-subtle">
                    <span>更稳的说法（点击复制）</span>
                    {copiedKey === "safer-rewrite" && (
                      <span className="inline-flex items-center gap-0.5 text-success-fg">
                        <Check className="size-3" strokeWidth={1.75} aria-hidden="true" />
                        已复制
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        "safer-rewrite",
                        DEMO_SAFER_REWRITE.join("\n")
                      )
                    }
                    className="w-full rounded-md border border-line bg-surface-2/50 px-2.5 py-2 text-left text-xs leading-relaxed text-fg transition-colors hover:border-line-strong hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                  >
                    {DEMO_SAFER_REWRITE.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer CTA (subtle, never primary) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-line bg-surface-2/30 px-4 py-2.5">
        <span className="text-xs text-fg-muted">
          {aiConfigured
            ? "建好第一位联系人后，会根据你的口癖和对方印象实时生成。"
            : "填好 AI 钥匙后，会根据你的口癖和对方印象实时生成。"}
        </span>
        <Button variant="subtle" size="sm" onClick={onAction}>
          {aiConfigured ? "新建第一位联系人" : "填写 AI 钥匙"}
        </Button>
      </div>
    </section>
  );
}
