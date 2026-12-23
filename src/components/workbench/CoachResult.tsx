"use client";

import { Check, ChevronRight, Copy, ShieldCheck, Thermometer } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import type { CoachSimulationOutput, CoachStrategyOption } from "@/types/domain";

interface CoachResultProps {
  output: CoachSimulationOutput;
  copiedKey: string | null;
  onCopy: (key: string, messages: string[]) => void;
  onTestDraft: (option: CoachStrategyOption) => void;
}

const RISK_DOT_CLASS: Record<CoachStrategyOption["riskLevel"], string> = {
  conservative: "bg-success-fg",
  balanced: "bg-accent",
  bold: "bg-warning-fg",
};

export function CoachResult({
  output,
  copiedKey,
  onCopy,
  onTestDraft,
}: CoachResultProps) {
  const { situationAnalysis, antiPitfallAlerts, options } = output;
  const primaryAlert = antiPitfallAlerts[0] ?? null;

  return (
    <div className="space-y-6">
      {/* 1. 浓缩结论（潜台词 + 温度 + 仅 1 条核心避坑） */}
      <section className="space-y-2 border-b border-line pb-4">
        <p className="text-[13px] leading-relaxed text-fg">
          {situationAnalysis.subtext}
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 text-fg-secondary">
            <Thermometer
              className="size-3.5 shrink-0 text-fg-subtle"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{situationAnalysis.emotionalTemperature}</span>
          </span>
          {primaryAlert && (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-fg-secondary">
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-danger-fg"
              />
              <span className="truncate">避坑：{primaryAlert}</span>
              {antiPitfallAlerts.length > 1 && (
                <span className="shrink-0 tabular-nums text-fg-subtle">
                  共 {antiPitfallAlerts.length} 条
                </span>
              )}
            </span>
          )}
        </div>
      </section>

      {/* 2. 首屏主区：三种回法 */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-fg-subtle">三种回法</h3>
          <span className="text-[11px] text-fg-subtle">点单条气泡复制</span>
        </div>
        <div className="divide-y divide-line">
          {options.map((opt, idx) => {
            const copyKey = `coach-${idx}`;
            const isCopied = copiedKey === copyKey;
            return (
              <article key={idx} className="space-y-3 py-5 first:pt-2 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        RISK_DOT_CLASS[opt.riskLevel]
                      )}
                    />
                    <span className="shrink-0 text-xs text-fg-muted">{opt.riskLabel}</span>
                    <span className="text-fg-subtle" aria-hidden="true">
                      ·
                    </span>
                    <h4 className="truncate text-sm font-medium text-fg">
                      {opt.strategyName}
                    </h4>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={isCopied ? Check : Copy}
                      onClick={() => onCopy(copyKey, opt.messages)}
                    >
                      {isCopied ? "已复制" : "复制全部"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={ShieldCheck}
                      onClick={() => onTestDraft(opt)}
                    >
                      测测草稿
                    </Button>
                  </div>
                </div>

                <p className="text-[13px] leading-relaxed text-fg-muted">
                  {opt.strategicIntent}
                </p>

                <div className="flex flex-col items-end gap-1.5 pt-0.5">
                  {opt.messages.map((msg, mIdx) => {
                    const bubbleKey = `coach-${idx}-msg-${mIdx}`;
                    const bubbleCopied = copiedKey === bubbleKey;
                    return (
                      <button
                        key={mIdx}
                        type="button"
                        onClick={() => onCopy(bubbleKey, [msg])}
                        title="点击复制这条"
                        className={cn(
                          "nm-sensitive group/bubble relative inline-flex max-w-[85%] items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] leading-relaxed transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                          bubbleCopied
                            ? "bg-success-bg text-success-fg"
                            : "bg-hover text-fg hover:bg-hover-strong"
                        )}
                      >
                        <span className="min-w-0 flex-1">{msg}</span>
                        <span
                          aria-live="polite"
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 text-[11px] transition-opacity",
                            bubbleCopied
                              ? "text-success-fg opacity-100"
                              : "text-fg-subtle opacity-60 sm:opacity-0 sm:group-hover/bubble:opacity-100 sm:group-focus-visible/bubble:opacity-100"
                          )}
                        >
                          {bubbleCopied ? (
                            <>
                              <Check className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              <span>已复制</span>
                            </>
                          ) : (
                            <Copy className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <details className="group pt-1 text-xs text-fg-subtle">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1 transition-colors hover:text-fg-secondary [&::-webkit-details-marker]:hidden">
                    <ChevronRight
                      className="size-3.5 shrink-0 transition-transform group-open:rotate-90"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>细节</span>
                  </summary>
                  <div className="mt-2 space-y-1 pl-4 text-xs leading-relaxed text-fg-muted">
                    <div>
                      <span className="text-fg-subtle">语气：</span>
                      {opt.toneNotes}
                    </div>
                    <div>
                      <span className="text-fg-subtle">避坑：</span>
                      {opt.pitfallCheck}
                    </div>
                  </div>
                </details>
              </article>
            );
          })}
        </div>
      </section>

      {/* 3. 后置折叠详细剖析 */}
      <details className="group border-t border-line pt-4 text-xs text-fg-subtle">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 transition-colors hover:text-fg-secondary [&::-webkit-details-marker]:hidden">
          <ChevronRight
            className="size-3.5 shrink-0 transition-transform group-open:rotate-90"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>展开详细剖析（表层意思 · 全部避坑）</span>
        </summary>

        <div className="mt-4 space-y-4 pl-5">
          <div className="space-y-1">
            <div className="text-xs text-fg-subtle">表层意思</div>
            <p className="text-[13px] leading-relaxed text-fg-secondary">
              {situationAnalysis.surfaceMeaning}
            </p>
          </div>

          {antiPitfallAlerts.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs text-fg-subtle">全部避坑提醒</div>
              <ul className="space-y-1.5">
                {antiPitfallAlerts.map((alert, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-[13px] leading-relaxed text-fg-secondary"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-[7px] size-1.5 shrink-0 rounded-full bg-danger-fg"
                    />
                    <span>{alert}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {situationAnalysis.confidenceCaveat && (
            <p className="text-xs leading-relaxed text-warning-fg">
              注意：{situationAnalysis.confidenceCaveat}
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
