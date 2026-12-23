"use client";

import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import type { SimulationMode } from "@/types/domain";

interface SimulationLoadingStateProps {
  mode: SimulationMode;
  hasImages: boolean;
  elapsedSec: number;
  isRefining?: boolean;
  onCancel: () => void;
}

const MODE_TITLE: Record<SimulationMode, string> = {
  coach: "正在想怎么回…",
  sandbox: "正在推演对方反应…",
  postmortem: "正在复盘对话…",
};

function getStages(
  mode: SimulationMode,
  hasImages: boolean,
  isRefining?: boolean
): [string, string, string] {
  if (mode === "coach") {
    if (isRefining) {
      return ["保留局势判断", "按你的要求调整", "重写更贴合的口吻"];
    }
    return [
      hasImages ? "识别截图并读懂对话" : "读懂对话",
      "构思策略",
      "按你的口癖润色",
    ];
  }
  if (mode === "sandbox") {
    if (isRefining) {
      return ["保留风险诊断", "按你的要求调整", "生成新的更稳说法"];
    }
    return ["分析草稿风险", "推演对方反应", "生成更稳说法"];
  }
  return ["梳理对话脉络", "定位关键拐点", "提炼可复用经验"];
}

function getActiveStageIndex(elapsedSec: number): 0 | 1 | 2 {
  if (elapsedSec < 5) return 0;
  if (elapsedSec < 16) return 1;
  return 2;
}

export function SimulationLoadingState({
  mode,
  hasImages,
  elapsedSec,
  isRefining = false,
  onCancel,
}: SimulationLoadingStateProps) {
  const stages = getStages(mode, hasImages, isRefining);
  const activeIdx = getActiveStageIndex(elapsedSec);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas">
      {/* Header Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-5">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <Loader2
            className="size-3.5 shrink-0 text-accent motion-safe:animate-spin"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="truncate font-medium text-fg-secondary">
            {isRefining ? "正在按你的要求微调…" : MODE_TITLE[mode]}
          </span>
          <span className="text-fg-subtle" aria-hidden="true">
            ·
          </span>
          <span className="shrink-0 tabular-nums text-fg-subtle">
            已用 {elapsedSec}s
          </span>
        </div>

        <Button variant="ghost" size="sm" onClick={onCancel}>
          取消
        </Button>
      </div>

      {/* Stage Strip + Aligned Skeleton */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-[760px] space-y-6">
          {/* Three-stage Step Bar */}
          <div className="space-y-2 border-b border-line pb-5">
            <ol
              aria-label="处理进度"
              className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
            >
              {stages.map((label, idx) => {
                const isDone = idx < activeIdx;
                const isActive = idx === activeIdx;
                return (
                  <li
                    key={label}
                    className={cn(
                      "inline-flex items-center gap-1.5 transition-colors",
                      isDone
                        ? "text-fg-secondary"
                        : isActive
                          ? "font-medium text-fg"
                          : "text-fg-subtle"
                    )}
                  >
                    {isDone ? (
                      <Check
                        className="size-3.5 shrink-0 text-success-fg"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          isActive
                            ? "bg-accent motion-safe:animate-pulse"
                            : "bg-line-strong"
                        )}
                      />
                    )}
                    <span>{label}</span>
                  </li>
                );
              })}
            </ol>

            {elapsedSec >= 25 && (
              <p className="text-xs text-fg-subtle">
                内容较长或模型响应较慢，可继续等待，也可随时点击右上角取消。
              </p>
            )}
          </div>

          {/* Geometrically Aligned Neutral Skeleton */}
          {mode === "coach" && (
            <div aria-hidden="true" className="space-y-6 motion-safe:animate-pulse">
              <div className="space-y-2 border-b border-line pb-5">
                <div className="h-4 w-3/4 rounded bg-hover" />
                <div className="flex items-center gap-3">
                  <div className="h-3 w-24 rounded bg-hover-subtle" />
                  <div className="h-3 w-48 rounded bg-hover-subtle" />
                </div>
              </div>

              <div className="space-y-5">
                <div className="h-3 w-16 rounded bg-hover-subtle" />
                {[0, 1, 2].map((i) => (
                  <div key={i} className="space-y-3 border-b border-line pb-5 last:border-b-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="size-2 rounded-full bg-hover" />
                        <div className="h-3.5 w-28 rounded bg-hover" />
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-6 w-16 rounded bg-hover-subtle" />
                        <div className="h-6 w-16 rounded bg-hover-subtle" />
                      </div>
                    </div>
                    <div className="h-3 w-2/3 rounded bg-hover-subtle" />
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="h-9 w-3/5 rounded-lg bg-hover" />
                      {i !== 0 && <div className="h-9 w-2/5 rounded-lg bg-hover-subtle" />}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {mode === "sandbox" && (
            <div aria-hidden="true" className="space-y-6 motion-safe:animate-pulse">
              <div className="space-y-3 border-b border-line pb-5">
                <div className="flex items-center gap-3">
                  <div className="h-5 w-16 rounded bg-hover" />
                  <div className="h-3.5 w-2/3 rounded bg-hover-subtle" />
                </div>
                <div className="grid gap-4 xl:grid-cols-2">
                  <div className="space-y-2">
                    <div className="h-3 w-5/6 rounded bg-hover-subtle" />
                    <div className="h-3 w-2/3 rounded bg-hover-subtle" />
                  </div>
                  <div className="space-y-2">
                    <div className="h-3 w-4/5 rounded bg-hover-subtle" />
                    <div className="h-3 w-3/5 rounded bg-hover-subtle" />
                  </div>
                </div>
              </div>

              <div className="grid gap-5 2xl:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="h-4 w-24 rounded bg-hover" />
                      <div className="h-3 w-12 rounded bg-hover-subtle" />
                    </div>
                    <div className="h-8 w-4/5 rounded-lg bg-hover-subtle" />
                    <div className="h-3 w-full rounded bg-hover-subtle" />
                    <div className="h-3 w-3/4 rounded bg-hover-subtle" />
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t border-line pt-5">
                <div className="h-3 w-20 rounded bg-hover-subtle" />
                <div className="h-9 w-2/3 rounded-lg bg-hover" />
              </div>
            </div>
          )}

          {mode === "postmortem" && (
            <div aria-hidden="true" className="space-y-6 motion-safe:animate-pulse">
              <div className="space-y-2 border-b border-line pb-5">
                <div className="h-4 w-3/4 rounded bg-hover" />
                <div className="h-3 w-1/2 rounded bg-hover-subtle" />
              </div>

              <div className="ml-1.5 space-y-5 border-l border-line pl-5">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="space-y-2">
                    <div className="h-3 w-28 rounded bg-hover-subtle" />
                    <div className="h-4 w-5/6 rounded bg-hover" />
                    <div className="h-3 w-2/3 rounded bg-hover-subtle" />
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t border-line pt-5">
                <div className="h-3 w-24 rounded bg-hover-subtle" />
                <div className="h-3 w-4/5 rounded bg-hover-subtle" />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
