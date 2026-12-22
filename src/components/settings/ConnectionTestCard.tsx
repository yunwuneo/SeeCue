"use client";

import { AlertCircle, CheckCircle2, PlugZap } from "lucide-react";
import { Button } from "@/components/ui";
import type { EnvConnectionTestTargetResult } from "@/types/domain";

interface ConnectionTestCardProps {
  target: "deepseek" | "vision";
  configured: boolean;
  hasUnsavedChanges: boolean;
  baseUrl: string;
  testing: boolean;
  otherTesting?: boolean;
  result: EnvConnectionTestTargetResult | null;
  rateLimitError?: string | null;
  onTest: () => void;
}

function getDisplayHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl || "目标接口";
  }
}

export function ConnectionTestCard({
  target,
  configured,
  hasUnsavedChanges,
  baseUrl,
  testing,
  otherTesting = false,
  result,
  rateLimitError,
  onTest,
}: ConnectionTestCardProps) {
  const host = getDisplayHost(baseUrl);
  const disabled = !configured || hasUnsavedChanges || testing || otherTesting;
  const label = target === "deepseek" ? "测试 DeepSeek 连接" : "测试视觉接口连接";

  const disabledHint = !configured
    ? "先填入并保存 API Key"
    : hasUnsavedChanges
      ? "请先保存当前修改后再测试"
      : otherTesting
        ? "等待另一路测试完成…"
        : null;

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-line bg-surface-2/60 px-3 py-2">
      <Button
        variant="subtle"
        size="sm"
        icon={PlugZap}
        loading={testing}
        disabled={disabled}
        onClick={onTest}
      >
        {testing ? `正在连接 ${host}…` : label}
      </Button>

      <div className="flex min-w-0 flex-wrap items-center gap-2" aria-live="polite">
        {!testing && disabledHint && (
          <span className="text-[11px] text-zinc-500">{disabledHint}</span>
        )}

        {!testing && rateLimitError && (
          <div
            className={`inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-200 ${
              hasUnsavedChanges ? "opacity-50" : ""
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" strokeWidth={1.75} />
            <span className="break-words [overflow-wrap:anywhere]">{rateLimitError}</span>
          </div>
        )}

        {!testing && !rateLimitError && result && result.ok && (
          <div
            className={`inline-flex flex-wrap items-center gap-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-1 text-[11px] text-emerald-200 ${
              hasUnsavedChanges ? "opacity-50" : ""
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" strokeWidth={1.75} />
            <span>
              连接正常 · <code className="font-mono">{result.model}</code>
              {typeof result.latencyMs === "number" && (
                <>
                  {" "}
                  ·{" "}
                  <span
                    className={`tabular-nums ${
                      result.latencyMs > 3000 ? "text-amber-300" : ""
                    }`}
                  >
                    {result.latencyMs} ms
                  </span>
                </>
              )}
            </span>
            {result.reusedDeepseek && (
              <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-emerald-100">
                复用 DeepSeek 接口
              </span>
            )}
            {result.modelFoundInList === false && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">
                模型未出现在列表，可按实际接口为准
              </span>
            )}
          </div>
        )}

        {!testing && !rateLimitError && result && !result.ok && (
          <div
            className={`inline-flex max-w-full items-start gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-200 ${
              hasUnsavedChanges ? "opacity-50" : ""
            }`}
          >
            <AlertCircle
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400"
              strokeWidth={1.75}
            />
            <span className="break-words [overflow-wrap:anywhere]">{result.message}</span>
          </div>
        )}
      </div>
    </div>
  );
}
