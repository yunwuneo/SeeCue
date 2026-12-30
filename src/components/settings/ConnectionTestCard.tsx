"use client";

import { AlertCircle, CheckCircle2, PlugZap } from "lucide-react";
import { Button } from "@/components/ui";
import type { EnvConnectionTestTargetResult } from "@/types/domain";
import { formatLatencySec, getPlainConnectionError } from "./ai-error-copy";

interface ConnectionTestCardProps {
  target: "deepseek" | "vision";
  configured: boolean;
  hasUnsavedChanges: boolean;
  testing: boolean;
  otherTesting?: boolean;
  result: EnvConnectionTestTargetResult | null;
  rateLimitError?: string | null;
  onTest: () => void;
  plainCopy?: boolean;
}

export function ConnectionTestCard({
  target,
  configured,
  hasUnsavedChanges,
  testing,
  otherTesting = false,
  result,
  rateLimitError,
  onTest,
  plainCopy = true,
}: ConnectionTestCardProps) {
  const disabled = !configured || hasUnsavedChanges || testing || otherTesting;
  const label = target === "deepseek" ? "测试连接" : "测试看图连接";

  const disabledHint = !configured
    ? "先填写并保存 API Key"
    : hasUnsavedChanges
      ? "先保存当前修改后再测试"
      : otherTesting
        ? "等待另一项测试完成…"
        : null;

  const latencySec = result ? formatLatencySec(result.latencyMs) : null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        icon={PlugZap}
        loading={testing}
        disabled={disabled}
        onClick={onTest}
        className="h-7 rounded-lg border border-line-strong bg-elevated px-2.5 text-[11px] font-medium text-fg hover:bg-surface"
      >
        {testing ? "正在测试…" : label}
      </Button>

      <div className="flex min-w-0 flex-wrap items-center gap-2" aria-live="polite">
        {!testing && disabledHint && (
          <span className="text-[11px] text-fg-subtle">{disabledHint}</span>
        )}

        {!testing && rateLimitError && (
          <span className="inline-flex items-center gap-1.5 text-[11px] text-danger-fg">
            <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="break-words [overflow-wrap:anywhere]">
              {rateLimitError}
            </span>
          </span>
        )}

        {!testing && !rateLimitError && result && result.ok && (
          <span
            className={`inline-flex flex-wrap items-center gap-1.5 rounded-full bg-success-bg px-2.5 py-0.5 text-[11px] font-medium text-success-fg ${
              hasUnsavedChanges ? "opacity-50" : ""
            }`}
          >
            <CheckCircle2 className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>
              连接成功
              {latencySec && (
                <>
                  {" "}· 用时 <span className="tabular-nums">{latencySec}</span>
                </>
              )}
            </span>
          </span>
        )}

        {!testing && !rateLimitError && result && !result.ok && (
          <span
            className={`inline-flex max-w-full items-start gap-1.5 text-[11px] text-danger-fg ${
              hasUnsavedChanges ? "opacity-50" : ""
            }`}
          >
            <AlertCircle
              className="mt-0.5 size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="break-words [overflow-wrap:anywhere]">
              {plainCopy ? getPlainConnectionError(result) : result.message}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
