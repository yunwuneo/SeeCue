"use client";

import { Check, Copy, RotateCcw } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import { SeeCueCatHead } from "@/components/SeeCueCat";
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
    label: "比较稳妥",
    className: "border-success-border bg-success-bg text-success-fg",
  },
  medium: {
    label: "稍微留意",
    className: "border-warning-border bg-warning-bg text-warning-fg",
  },
  high: {
    label: "容易踩雷",
    className: "border-danger-border bg-danger-bg text-danger-fg",
  },
};

export function SandboxResult({
  output,
  copiedKey,
  onCopy,
  onRetestRewrite,
}: SandboxResultProps) {
  const { draftDiagnosis, branches, saferRewrite } = output;
  const riskMeta = RISK_META[draftDiagnosis.overallRisk];
  const saferCopied = copiedKey === "sandbox-safer";

  return (
    <div className="space-y-7">
      {/* 1. 发前体检 */}
      <section className="space-y-4 border-b border-line pb-6 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-fg-subtle">发前看一眼</h3>
          <div className="flex items-center gap-1.5">
            {draftDiagnosis.overallRisk === "high" && (
              <SeeCueCatHead mood="alert" size={24} minimal />
            )}
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
                riskMeta.className
              )}
            >
              {riskMeta.label}
            </span>
          </div>
        </div>

        <p className="text-[14px] leading-relaxed text-fg">
          <span className="text-fg-subtle">听起来：</span>
          {draftDiagnosis.oocCheck}
        </p>

        <div className="grid gap-5 pt-1 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-line">
          <div className="space-y-2 sm:pr-5">
            <div className="text-xs text-fg-subtle">加分的地方</div>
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
              <p className="text-xs text-fg-subtle">暂时没看到特别突出的亮点</p>
            )}
          </div>

          <div className="space-y-2 sm:pl-5">
            <div className="text-xs text-fg-subtle">可能会别扭</div>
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
              <p className="text-xs text-fg-subtle">暂未发现明显踩雷点</p>
            )}
          </div>
        </div>
      </section>

      {/* 2. 对方 3 种可能反应（左侧拟真气泡） */}
      <section
        className="space-y-4 border-b border-line pb-6 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]"
        style={{ animationDelay: "55ms" }}
      >
        <h3 className="text-xs font-medium text-fg-subtle">TA 可能会这样回</h3>

        <div className="divide-y divide-line">
          {branches.map((branch, idx) => (
            <div key={idx} className="space-y-3 py-4 first:pt-1 last:pb-0">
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
                    className="max-w-[88%] rounded-2xl rounded-bl-[4px] border border-line bg-bubble-other-bg px-3.5 py-2 text-[13px] leading-[1.55] text-fg-secondary"
                  >
                    {reply}
                  </div>
                ))}
              </div>

              <div className="space-y-1 text-xs leading-relaxed">
                <div className="text-fg-secondary">
                  <span className="text-fg-subtle">心里可能在想：</span>
                  {branch.innerThought}
                </div>
                {branch.riskWarning && (
                  <div className="text-warning-fg">
                    <span className="text-fg-subtle">留意：</span>
                    {branch.riskWarning}
                  </div>
                )}
                {branch.followUpTip && (
                  <div className="text-fg-secondary">
                    <span className="text-fg-subtle">怎么接下去：</span>
                    {branch.followUpTip}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. 更顺口的改法（右侧拟真气泡） */}
      {saferRewrite && saferRewrite.length > 0 && (
        <section
          className="space-y-3 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]"
          style={{ animationDelay: "110ms" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-fg-subtle">更顺口的改法</h3>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-7 px-2 text-xs",
                  saferCopied && "text-success-fg hover:text-success-fg"
                )}
                onClick={() => onCopy("sandbox-safer", saferRewrite)}
              >
                {saferCopied ? (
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
                <span>{saferCopied ? "已复制" : "复制"}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={RotateCcw}
                className="h-7 px-2 text-xs"
                onClick={() => onRetestRewrite(saferRewrite)}
              >
                用这版再看看
              </Button>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            {saferRewrite.map((line, idx) => {
              const bubbleKey = `sandbox-safer-${idx}`;
              const bubbleCopied = copiedKey === bubbleKey;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onCopy(bubbleKey, [line])}
                  title="点一下直接复制这句"
                  className={cn(
                    "max-w-[88%] cursor-pointer rounded-2xl rounded-br-[4px] border border-line-strong bg-bubble-cue-bg px-4 py-2.5 text-left text-[14px] leading-[1.6] text-fg transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                    (bubbleCopied || saferCopied) &&
                      "border-success-border motion-safe:animate-cue-copied-flash"
                  )}
                >
                  <span className="whitespace-pre-wrap break-words">{line}</span>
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
        </section>
      )}
    </div>
  );
}
