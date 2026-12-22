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

  return (
    <div className="space-y-8">
      {/* 1. 读懂对方 */}
      <section className="space-y-4 border-b border-line pb-6">
        <h3 className="text-xs font-medium text-fg-subtle">读懂对方</h3>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <div className="text-xs text-fg-subtle">表层意思</div>
            <p className="text-sm leading-relaxed text-fg-secondary">
              {situationAnalysis.surfaceMeaning}
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-fg-subtle">潜台词</div>
            <p className="text-sm leading-relaxed text-fg">
              {situationAnalysis.subtext}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span className="inline-flex items-center gap-1.5 text-fg-secondary">
            <Thermometer className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
            <span>{situationAnalysis.emotionalTemperature}</span>
          </span>
        </div>

        {situationAnalysis.confidenceCaveat && (
          <p className="text-xs leading-relaxed text-warning-fg">
            注意：{situationAnalysis.confidenceCaveat}
          </p>
        )}
      </section>

      {/* 2. 这次别踩 */}
      {antiPitfallAlerts.length > 0 && (
        <section className="space-y-3 border-b border-line pb-6">
          <h3 className="text-xs font-medium text-fg-subtle">这次别踩</h3>
          <ul className="space-y-2">
            {antiPitfallAlerts.map((alert, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 text-[13px] leading-relaxed text-fg-secondary"
              >
                <span
                  aria-hidden="true"
                  className="mt-[7px] size-1.5 shrink-0 rounded-full bg-danger-fg"
                />
                <span>{alert}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 3. 三种回法 */}
      <section className="space-y-2">
        <h3 className="text-xs font-medium text-fg-subtle">三种回法</h3>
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
                      {isCopied ? "已复制" : "复制"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={ShieldCheck}
                      onClick={() => onTestDraft(opt)}
                    >
                      测测会不会踩雷
                    </Button>
                  </div>
                </div>

                <p className="text-[13px] leading-relaxed text-fg-muted">
                  {opt.strategicIntent}
                </p>

                <div className="flex flex-col items-end gap-1.5 pt-0.5">
                  {opt.messages.map((msg, mIdx) => (
                    <div
                      key={mIdx}
                      className="max-w-[85%] rounded-lg bg-hover px-3 py-2 text-[13px] leading-relaxed text-fg"
                    >
                      {msg}
                    </div>
                  ))}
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
    </div>
  );
}
