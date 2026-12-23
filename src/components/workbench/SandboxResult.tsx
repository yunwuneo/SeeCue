"use client";

import { Check, ChevronRight, Copy, RotateCcw } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import type { SandboxSimulationOutput } from "@/types/domain";

interface SandboxResultProps {
  output: SandboxSimulationOutput;
  copiedKey: string | null;
  onCopy: (key: string, messages: string[]) => void;
  onRetestRewrite: (messages: string[]) => void;
}

const RISK_META: Record<
  SandboxSimulationOutput["draftDiagnosis"]["overallRisk"],
  { label: string; className: string }
> = {
  low: {
    label: "风险 低",
    className: "border-success-border bg-success-bg text-success-fg",
  },
  medium: {
    label: "风险 中",
    className: "border-warning-border bg-warning-bg text-warning-fg",
  },
  high: {
    label: "风险 高",
    className: "border-danger-border bg-danger-bg text-danger-fg",
  },
};

function cleanLines(items?: string[]): string[] {
  return (items ?? []).map((item) => item.trim()).filter(Boolean);
}

export function SandboxResult({
  output,
  copiedKey,
  onCopy,
  onRetestRewrite,
}: SandboxResultProps) {
  const { draftDiagnosis, branches, saferRewrite } = output;
  const riskMeta = RISK_META[draftDiagnosis.overallRisk];
  const saferCopied = copiedKey === "sandbox-safer";
  const boundaryCheck = draftDiagnosis.boundaryCheck?.trim() || "";
  const saferLines = cleanLines(saferRewrite);
  const hasBranches = branches.length > 0;
  const hasSaferRewrite = saferLines.length > 0;
  const observedFacts = cleanLines(output.evidenceSummary?.observedFacts);
  const inferences = cleanLines(output.evidenceSummary?.inferences);
  const unknowns = cleanLines(output.evidenceSummary?.unknowns);
  const hasEvidenceSummary =
    observedFacts.length > 0 || inferences.length > 0 || unknowns.length > 0;

  return (
    <div className="space-y-8">
      {/* 1. 草稿体检 */}
      <section
        className={cn(
          "space-y-4",
          (hasBranches || hasSaferRewrite) && "border-b border-line pb-6"
        )}
      >
        <h3 className="text-xs font-medium text-fg-subtle">草稿体检</h3>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cn(
              "inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium",
              riskMeta.className
            )}
          >
            {riskMeta.label}
          </span>
          <span className="text-[13px] text-fg-secondary">
            像不像你：{draftDiagnosis.oocCheck}
          </span>
        </div>

        {boundaryCheck && (
          <p className="text-xs leading-relaxed text-fg-secondary">
            <span className="text-fg-subtle">边界感：</span>
            {boundaryCheck}
          </p>
        )}

        <div className="grid gap-5 pt-1 xl:grid-cols-2 xl:gap-0 xl:divide-x xl:divide-line">
          <div className="space-y-2 xl:pr-5">
            <div className="text-xs text-fg-subtle">好的地方</div>
            {draftDiagnosis.strengths.length > 0 ? (
              <ul className="space-y-1.5">
                {draftDiagnosis.strengths.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-[13px] leading-relaxed text-fg-secondary"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-[7px] size-1.5 shrink-0 rounded-full bg-success-fg"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-fg-subtle">暂无明显亮点</p>
            )}
          </div>

          <div className="space-y-2 xl:pl-5">
            <div className="text-xs text-fg-subtle">可能的问题</div>
            {draftDiagnosis.risks.length > 0 ? (
              <ul className="space-y-1.5">
                {draftDiagnosis.risks.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-[13px] leading-relaxed text-fg-secondary"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-[7px] size-1.5 shrink-0 rounded-full bg-danger-fg"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-fg-subtle">暂未发现明显隐患</p>
            )}
          </div>
        </div>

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

      {/* 2. 对方可能的反应 */}
      {hasBranches && (
        <section
          className={cn(
            "space-y-4",
            hasSaferRewrite && "border-b border-line pb-6"
          )}
        >
          <h3 className="text-xs font-medium text-fg-subtle">对方可能的反应</h3>

          <div className="grid gap-6 divide-y divide-line 2xl:grid-cols-3 2xl:gap-0 2xl:divide-x 2xl:divide-y-0">
            {branches.map((branch, idx) => (
              <div
                key={idx}
                className={cn(
                  "space-y-3 pt-5 first:pt-0 2xl:pt-0",
                  idx === 0 && "2xl:pr-4",
                  idx > 0 && idx < branches.length - 1 && "2xl:px-4",
                  idx === branches.length - 1 && idx > 0 && "2xl:pl-4"
                )}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-fg">
                    {branch.moodLabel}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-fg-subtle">
                    可能性 {branch.probability}
                  </span>
                </div>

                <div className="flex flex-col items-start gap-1.5">
                  {branch.likelyReplies.map((reply, rIdx) => (
                    <div
                      key={rIdx}
                      className="max-w-full rounded-lg border border-line px-3 py-1.5 text-[13px] leading-relaxed text-fg-secondary"
                    >
                      {reply}
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5 text-xs leading-relaxed">
                  <div className="text-fg-secondary">
                    <span className="text-fg-subtle">对方心里：</span>
                    {branch.innerThought}
                  </div>
                  <div className="text-warning-fg">
                    <span className="text-fg-subtle">小心：</span>
                    {branch.riskWarning}
                  </div>
                  <div className="text-fg-secondary">
                    <span className="text-fg-subtle">接话：</span>
                    {branch.followUpTip}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. 更稳的说法 */}
      {hasSaferRewrite && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-fg-subtle">更稳的说法</h3>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                icon={saferCopied ? Check : Copy}
                onClick={() => onCopy("sandbox-safer", saferLines)}
              >
                {saferCopied ? "已复制" : "复制"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={RotateCcw}
                onClick={() => onRetestRewrite(saferLines)}
              >
                用这版再测
              </Button>
            </div>
          </div>

          <div className="flex flex-col items-start gap-1.5">
            {saferLines.map((line, idx) => (
              <div
                key={idx}
                className="max-w-[90%] rounded-lg bg-hover px-3 py-2 text-[13px] leading-relaxed text-fg"
              >
                {line}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
