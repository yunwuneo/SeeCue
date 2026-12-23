"use client";

import { Check, ChevronRight, Copy, ShieldCheck, Thermometer } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import type {
  CoachSimulationOutput,
  CoachStrategyOption,
  SingleActionTag,
} from "@/types/domain";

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

const PRIMARY_ACTION_LABELS: Record<SingleActionTag, string> = {
  receive: "承接",
  deescalate: "降压",
  tease: "调侃",
  nudge: "轻推",
  invite: "约见",
  clarify: "澄清",
  close: "收线",
};

function cleanLines(items?: string[]): string[] {
  return (items ?? []).map((item) => item.trim()).filter(Boolean);
}

export function CoachResult({
  output,
  copiedKey,
  onCopy,
  onTestDraft,
}: CoachResultProps) {
  const { situationAnalysis, antiPitfallAlerts, options } = output;
  const emotionAnchor = situationAnalysis.emotionAnchor?.trim() || "";
  const observationWindow = output.observationWindow?.trim() || "";
  const observedFacts = cleanLines(situationAnalysis.evidenceSummary?.observedFacts);
  const inferences = cleanLines(situationAnalysis.evidenceSummary?.inferences);
  const unknowns = cleanLines(situationAnalysis.evidenceSummary?.unknowns);
  const hasEvidenceSummary =
    observedFacts.length > 0 || inferences.length > 0 || unknowns.length > 0;
  const hasAntiPitfalls = antiPitfallAlerts.length > 0;
  const hasOptions = options.length > 0;
  const hasObservationWindow = observationWindow.length > 0;

  return (
    <div className="space-y-8">
      {/* 1. 读懂对方 */}
      <section
        className={cn(
          "space-y-4",
          (hasAntiPitfalls || hasOptions || hasObservationWindow) &&
            "border-b border-line pb-6"
        )}
      >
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

        {emotionAnchor && (
          <div className="space-y-1 border-l-2 border-accent/60 py-0.5 pl-3">
            <div className="text-xs font-medium text-fg-secondary">先稳一下</div>
            <p className="text-[13px] leading-relaxed text-fg-secondary">
              {emotionAnchor}
            </p>
          </div>
        )}

        {situationAnalysis.confidenceCaveat && (
          <p className="text-xs leading-relaxed text-warning-fg">
            注意：{situationAnalysis.confidenceCaveat}
          </p>
        )}

        {hasEvidenceSummary && (
          <details className="group pt-0.5 text-xs text-fg-subtle">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded py-0.5 transition-colors hover:text-fg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 max-md:min-h-9 [&::-webkit-details-marker]:hidden">
              <ChevronRight
                className="size-3.5 shrink-0 motion-safe:transition-transform group-open:rotate-90"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>事实与待确认</span>
            </summary>
            <div className="mt-2 space-y-2.5 pl-4 text-xs leading-relaxed text-fg-muted">
              {observedFacts.length > 0 && (
                <div className="space-y-1">
                  <div className="text-fg-subtle">已知事实</div>
                  <ul className="space-y-1">
                    {observedFacts.map((fact, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-[7px] size-1 shrink-0 rounded-full bg-fg-subtle"
                        />
                        <span>{fact}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {inferences.length > 0 && (
                <div className="space-y-1">
                  <div className="text-fg-subtle">合理推测</div>
                  <ul className="space-y-1">
                    {inferences.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-[7px] size-1 shrink-0 rounded-full bg-fg-subtle"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {unknowns.length > 0 && (
                <div className="space-y-1">
                  <div className="text-fg-subtle">仍待确认</div>
                  <ul className="space-y-1">
                    {unknowns.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-[7px] size-1 shrink-0 rounded-full bg-warning-fg"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>
        )}
      </section>

      {/* 2. 这次别踩 */}
      {hasAntiPitfalls && (
        <section
          className={cn(
            "space-y-3",
            (hasOptions || hasObservationWindow) && "border-b border-line pb-6"
          )}
        >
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
      {hasOptions && (
        <section
          className={cn(
            "space-y-2",
            hasObservationWindow && "border-b border-line pb-6"
          )}
        >
          <h3 className="text-xs font-medium text-fg-subtle">
            {options.length === 3 ? "三种回法" : "参考回法"}
          </h3>
          <div className="divide-y divide-line">
            {options.map((opt, idx) => {
              const copyKey = `coach-${idx}`;
              const isCopied = copiedKey === copyKey;
              const primaryActionLabel = opt.primaryAction
                ? PRIMARY_ACTION_LABELS[opt.primaryAction]
                : null;
              const branchPositive = opt.followUpBranches?.positive?.trim() || "";
              const branchAmbiguous = opt.followUpBranches?.ambiguous?.trim() || "";
              const branchReject = opt.followUpBranches?.rejectOrCool?.trim() || "";
              const hasFollowUpBranches = Boolean(
                branchPositive || branchAmbiguous || branchReject
              );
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
                    <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded py-0.5 transition-colors hover:text-fg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 max-md:min-h-9 [&::-webkit-details-marker]:hidden">
                      <ChevronRight
                        className="size-3.5 shrink-0 motion-safe:transition-transform group-open:rotate-90"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>细节</span>
                    </summary>
                    <div className="mt-2 space-y-1.5 pl-4 text-xs leading-relaxed text-fg-muted">
                      {primaryActionLabel && (
                        <div>
                          <span className="text-fg-subtle">主动作：</span>
                          {primaryActionLabel}
                        </div>
                      )}
                      <div>
                        <span className="text-fg-subtle">语气：</span>
                        {opt.toneNotes}
                      </div>
                      <div>
                        <span className="text-fg-subtle">避坑：</span>
                        {opt.pitfallCheck}
                      </div>
                      {hasFollowUpBranches && (
                        <div className="space-y-1 pt-0.5">
                          <div className="text-fg-subtle">后续怎么接：</div>
                          <ul className="space-y-1 pl-3">
                            {branchPositive && (
                              <li>
                                <span className="text-fg-subtle">接得顺：</span>
                                {branchPositive}
                              </li>
                            )}
                            {branchAmbiguous && (
                              <li>
                                <span className="text-fg-subtle">态度含糊：</span>
                                {branchAmbiguous}
                              </li>
                            )}
                            {branchReject && (
                              <li>
                                <span className="text-fg-subtle">婉拒或转冷：</span>
                                {branchReject}
                              </li>
                            )}
                          </ul>
                        </div>
                      )}
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. 发完后看什么 */}
      {hasObservationWindow && (
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-fg-subtle">发完后看什么</h3>
          <p className="text-[13px] leading-relaxed text-fg-secondary">
            {observationWindow}
          </p>
        </section>
      )}
    </div>
  );
}
