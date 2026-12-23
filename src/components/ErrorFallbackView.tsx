"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, Home, RotateCw } from "lucide-react";
import { buildSafeCrashReport } from "@/lib/error-diagnostics";
import { Button } from "@/components/ui";

export interface ErrorFallbackViewProps {
  error: unknown;
  scope?: "app" | "view" | "next";
  componentStack?: string | null;
  digest?: string | null;
  loopDetected?: boolean;
  onReload?: () => void;
  onGoHome?: () => void;
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function ErrorFallbackView({
  error,
  scope = "app",
  componentStack,
  digest,
  loopDetected = false,
  onReload,
  onGoHome,
}: ErrorFallbackViewProps) {
  const [copied, setCopied] = useState(false);

  const report = buildSafeCrashReport({
    error,
    scope,
    componentStack,
    digest,
  });

  const handleReload = () => {
    if (onReload) {
      onReload();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  const handleCopy = async () => {
    const ok = await copyTextWithFallback(report);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const isViewScope = scope === "view";

  return (
    <div
      role="alert"
      className={
        isViewScope
          ? "flex min-h-0 flex-1 flex-col items-center overflow-y-auto bg-canvas px-6 py-10 text-fg"
          : "flex h-screen supports-[height:100dvh]:h-dvh w-screen flex-col items-center overflow-y-auto bg-canvas px-6 py-6 text-fg"
      }
    >
      <div className="my-auto w-full max-w-md space-y-5 rounded-md border border-line bg-surface p-6">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-warning-fg">
            <AlertTriangle className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <h1 className="text-sm font-medium text-fg">
              {isViewScope ? "当前页面遇到问题" : "界面加载遇到问题"}
            </h1>
            <p className="text-xs leading-relaxed text-fg-muted">
              {loopDetected
                ? "连续出现异常，已暂停自动恢复。你可以先回到概览或导出备份。"
                : "你的本地数据没有受到影响，可以尝试重新加载。"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            icon={RotateCw}
            onClick={handleReload}
          >
            重新加载
          </Button>
          {isViewScope && onGoHome && (
            <Button variant="ghost" size="sm" icon={Home} onClick={onGoHome}>
              回到概览
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            icon={copied ? Check : Copy}
            onClick={() => void handleCopy()}
          >
            {copied ? "已复制" : "复制诊断信息"}
          </Button>
        </div>

        <details className="border-t border-line pt-3">
          <summary className="cursor-pointer select-none text-xs text-fg-subtle hover:text-fg-secondary">
            查看已隐藏隐私内容的错误详情
          </summary>
          <pre className="mt-2.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-canvas p-2.5 font-mono text-[11px] leading-relaxed text-fg-muted">
            {report}
          </pre>
        </details>
      </div>
    </div>
  );
}
