"use client";

import type { ReactNode } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ShieldCheck,
  Thermometer,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import type { CoachSimulationOutput, CoachStrategyOption } from "@/types/domain";

export interface CoachVersionProps {
  index: number;
  total: number;
  summary: string;
  fullInstruction?: string;
  onPrev: () => void;
  onNext: () => void;
}

interface CoachResultProps {
  output: CoachSimulationOutput;
  copiedKey: string | null;
  onCopy: (key: string, messages: string[]) => void;
  onTestDraft?: (option: CoachStrategyOption) => void;
  version?: CoachVersionProps;
  refining?: boolean;
  footer?: ReactNode;
}

const RISK_DOT_CLASS: Record<CoachStrategyOption["riskLevel"], string> = {
  conservative: "bg-success-fg",
  balanced: "bg-accent",
  bold: "bg-warning-fg",
};

const RISK_LABEL_FALLBACK: Record<CoachStrategyOption["riskLevel"], string> = {
  conservative: "稳妥一点",
  balanced: "自然接话",
  bold: "轻推一步",
};

const STAGGER_DELAY_MS = [55, 110, 165] as const;

export function CoachResult({
  output,
  copiedKey,
  onCopy,
  onTestDraft,
  version,
  refining = false,
  footer,
}: CoachResultProps) {
  const { situationAnalysis, antiPitfallAlerts, options } = output;
  const versionKeyPrefix = version ? `coach-v${version.index}` : "coach-v1";
  const showVersionStepper = Boolean(version && version.total > 1);

  return (
    <div className="space-y-7">
      {/* 第一乐章：See · 读懂 TA */}
      <section
        className="space-y-4 border-b border-line pb-6 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]"
        style={{ animationDelay: "0ms" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xs font-medium tracking-wide text-fg-subtle">
            <span className="font-semibold text-accent-fg">See</span>
            <span aria-hidden="true">·</span>
            <span>读懂 TA</span>
          </h3>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs text-fg-secondary">
            <Thermometer
              className="size-3.5 shrink-0 text-accent-fg"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{situationAnalysis.emotionalTemperature}</span>
          </span>
        </div>

        <div className="space-y-2">
          <p className="text-[15px] font-medium leading-[1.6] text-fg">
            {situationAnalysis.subtext}
          </p>
          <p className="text-[13px] leading-relaxed text-fg-muted">
            <span className="text-fg-subtle">字面上：</span>
            {situationAnalysis.surfaceMeaning}
          </p>
        </div>

        {situationAnalysis.confidenceCaveat && (
          <p className="text-xs leading-relaxed text-warning-fg">
            留意：{situationAnalysis.confidenceCaveat}
          </p>
        )}

        {antiPitfallAlerts.length > 0 && (
          <div className="space-y-1.5 rounded-r-xl border-l-2 border-danger-fg bg-danger-bg px-3.5 py-2.5">
            <div className="text-xs font-medium text-danger-fg">这句先别这样回</div>
            <ul className="space-y-1">
              {antiPitfallAlerts.map((alert, idx) => (
                <li
                  key={idx}
                  className="text-[13px] leading-relaxed text-fg-secondary"
                >
                  {alert}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 第二乐章：Cue · 挑一句顺口的回 */}
      <section className="space-y-2" data-coach-cue-header="true">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xs font-medium tracking-wide text-fg-subtle">
            <span className="font-semibold text-accent-fg">Cue</span>
            <span aria-hidden="true">·</span>
            <span>挑一句顺口的回</span>
          </h3>

          {showVersionStepper && version && (
            <div
              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-1 py-0.5 text-xs text-fg-muted"
              aria-live="polite"
            >
              <button
                type="button"
                aria-label="上一版"
                disabled={version.index <= 1 || refining}
                onClick={version.onPrev}
                className="inline-flex size-5 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronLeft className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <span className="min-w-[42px] text-center tabular-nums text-[11px] text-fg-secondary">
                {version.index} / {version.total}
              </span>
              <button
                type="button"
                aria-label="下一版"
                disabled={version.index >= version.total || refining}
                onClick={version.onNext}
                className="inline-flex size-5 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {showVersionStepper && version && (
          <p
            title={version.fullInstruction || version.summary}
            className="truncate text-xs text-fg-subtle"
          >
            {version.summary}
          </p>
        )}

        <div
          className={cn(
            "divide-y divide-line transition-opacity duration-200",
            refining && "pointer-events-none opacity-50"
          )}
        >
          {options.map((opt, idx) => {
            const groupKey = `${versionKeyPrefix}-${idx}`;
            const groupCopied = copiedKey === groupKey;
            const delayMs = STAGGER_DELAY_MS[idx] ?? 165;
            const tierLabel = opt.riskLabel || RISK_LABEL_FALLBACK[opt.riskLevel];

            return (
              <article
                key={`${versionKeyPrefix}-opt-${idx}`}
                className="space-y-3 py-5 first:pt-2.5 last:pb-0 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]"
                style={{ animationDelay: `${delayMs}ms` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        RISK_DOT_CLASS[opt.riskLevel]
                      )}
                    />
                    <span className="shrink-0 text-xs text-fg-muted">{tierLabel}</span>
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
                      className={cn(
                        "h-7 px-2 text-xs",
                        groupCopied && "text-success-fg hover:text-success-fg"
                      )}
                      onClick={() => onCopy(groupKey, opt.messages)}
                    >
                      {groupCopied ? (
                        <Check
                          className="size-3.5 shrink-0 text-success-fg motion-safe:animate-copy-pop"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      ) : (
                        <Copy
                          className="size-3.5 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span>{groupCopied ? "已复制" : "复制"}</span>
                    </Button>
                    {onTestDraft && (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={ShieldCheck}
                        className="h-7 px-2 text-xs"
                        onClick={() => onTestDraft(opt)}
                      >
                        发前看看
                      </Button>
                    )}
                  </div>
                </div>

                {/* 右侧拟真聊天气泡（点气泡亦可一键复制） */}
                <div className="flex flex-col items-end gap-1.5 pt-0.5">
                  {opt.messages.map((msg, mIdx) => {
                    const bubbleKey = `${versionKeyPrefix}-${idx}-msg-${mIdx}`;
                    const bubbleCopied = copiedKey === bubbleKey;
                    const anyCopied = bubbleCopied || groupCopied;
                    return (
                      <button
                        key={mIdx}
                        type="button"
                        onClick={() => onCopy(bubbleKey, [msg])}
                        title="点一下直接复制这句"
                        className={cn(
                          "group/bubble relative max-w-[88%] cursor-pointer rounded-2xl rounded-br-[4px] border border-line-strong bg-bubble-cue-bg px-4 py-2.5 text-left text-[14px] leading-[1.6] text-fg transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                          anyCopied && "border-success-border motion-safe:animate-cue-copied-flash"
                        )}
                      >
                        <span className="whitespace-pre-wrap break-words">{msg}</span>
                        {bubbleCopied && (
                          <span className="ml-2 inline-flex items-center gap-0.5 align-baseline text-[11px] font-medium text-success-fg">
                            <Check
                              className="size-3 shrink-0 motion-safe:animate-copy-pop"
                              strokeWidth={2.25}
                              aria-hidden="true"
                            />
                            已复制
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* 默认折叠：为什么这样说 */}
                <details className="group pt-0.5 text-xs text-fg-subtle">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1 transition-colors hover:text-fg-secondary [&::-webkit-details-marker]:hidden">
                    <ChevronRight
                      className="size-3.5 shrink-0 transition-transform group-open:rotate-90"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>为什么这样说</span>
                  </summary>
                  <div className="mt-2 space-y-1.5 border-l border-line pl-3 text-xs leading-relaxed text-fg-muted">
                    <div>
                      <span className="text-fg-subtle">意图：</span>
                      {opt.strategicIntent}
                    </div>
                    <div>
                      <span className="text-fg-subtle">语气：</span>
                      {opt.toneNotes}
                    </div>
                    <div>
                      <span className="text-fg-subtle">避开：</span>
                      {opt.pitfallCheck}
                    </div>
                  </div>
                </details>
              </article>
            );
          })}
        </div>

        {footer && <div className="pt-4">{footer}</div>}
      </section>
    </div>
  );
}
