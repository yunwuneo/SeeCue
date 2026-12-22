"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy, XCircle } from "lucide-react";

export interface ColdStartIcebreaker {
  angle: string;
  openerIdea: string;
  whyLowRisk: string;
}

interface ColdStartResultPanelProps {
  personaCautionNote: string;
  suggestedIcebreakers: ColdStartIcebreaker[];
  compact?: boolean;
  className?: string;
}

export function ColdStartResultPanel({
  personaCautionNote,
  suggestedIcebreakers,
  compact = false,
  className = "",
}: ColdStartResultPanelProps) {
  const [copyState, setCopyState] = useState<{
    idx: number;
    status: "copied" | "failed";
  } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (text: string, idx: number) => {
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current);
    }
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("clipboard_unavailable");
      }
      await navigator.clipboard.writeText(text);
      setCopyState({ idx, status: "copied" });
      copyTimerRef.current = window.setTimeout(() => {
        setCopyState((prev) => (prev?.idx === idx ? null : prev));
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setCopyState({ idx, status: "failed" });
      copyTimerRef.current = window.setTimeout(() => {
        setCopyState((prev) => (prev?.idx === idx ? null : prev));
        copyTimerRef.current = null;
      }, 2400);
    }
  };

  if (!personaCautionNote && suggestedIcebreakers.length === 0) {
    return null;
  }

  return (
    <div className={`space-y-3 text-xs ${className}`}>
      {personaCautionNote && (
        <div
          className={`flex items-start gap-2 rounded-md border border-amber-500/25 bg-amber-500/[0.06] text-amber-200 motion-safe:animate-fade-up ${
            compact ? "p-2.5" : "p-3"
          }`}
        >
          <AlertCircle
            className="mt-0.5 size-4 shrink-0 text-amber-400"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="font-medium">展示面提醒</div>
            <p
              className={`mt-0.5 leading-relaxed text-amber-100/85 ${
                compact ? "text-[11px]" : "text-xs"
              }`}
            >
              {personaCautionNote}
            </p>
          </div>
        </div>
      )}

      {suggestedIcebreakers.length > 0 && (
        <div
          className={`grid gap-2.5 ${
            compact ? "sm:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-3"
          }`}
        >
          {suggestedIcebreakers.map((ib, idx) => {
            const copied = copyState?.idx === idx && copyState.status === "copied";
            const copyFailed =
              copyState?.idx === idx && copyState.status === "failed";
            return (
              <div
                key={idx}
                style={{ animationDelay: `${(idx + 1) * 60}ms` }}
                className={`group flex flex-col justify-between rounded-lg border border-line bg-surface-2 motion-safe:animate-fade-up ${
                  compact ? "space-y-1.5 p-2.5" : "space-y-2 p-3"
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium text-accent">
                      {ib.angle}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(ib.openerIdea, idx)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                        copied
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : copyFailed
                            ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                            : "border-line bg-surface text-zinc-400 hover:border-line-strong hover:text-zinc-100"
                      }`}
                      title={
                        copyFailed
                          ? "浏览器限制了剪贴板访问，请手动选中复制"
                          : "复制开场白参考"
                      }
                    >
                      {copied ? (
                        <>
                          <Check className="size-2.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>已复制</span>
                        </>
                      ) : copyFailed ? (
                        <>
                          <XCircle className="size-2.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>请手动复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="size-2.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>复制</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div
                    className={`leading-relaxed text-zinc-100 ${
                      compact ? "text-[11px]" : "text-xs"
                    }`}
                  >
                    {ib.openerIdea}
                  </div>
                </div>
                <div className="text-[11px] leading-relaxed text-zinc-500">
                  低风险原因：{ib.whyLowRisk}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
