"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Copy,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type {
  CoachSimulationOutput,
  CoachStrategyOption,
  PostmortemSimulationOutput,
  SandboxSimulationOutput,
  SimulationOutput,
} from "@/types/domain";

const COPY_FEEDBACK_MS = 1600;

const COACH_TIER_ORDER: ReadonlyArray<CoachStrategyOption["riskLevel"]> = [
  "conservative",
  "balanced",
  "bold",
];

const COACH_TIER_LABEL: Record<CoachStrategyOption["riskLevel"], string> = {
  conservative: "稳妥",
  balanced: "自然",
  bold: "推进",
};

const SANDBOX_RISK_META: Record<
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

function writeTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackExecCopy(text));
  }
  return Promise.resolve(fallbackExecCopy(text));
}

function fallbackExecCopy(text: string): boolean {
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function useCopyState() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const copy = async (key: string, text: string) => {
    const ok = await writeTextToClipboard(text);
    if (!ok) return;
    setCopiedKey(key);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
      timerRef.current = null;
    }, COPY_FEEDBACK_MS);
  };

  return { copiedKey, copy };
}

function CopiedPill() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-bg px-[7px] py-[2px] text-[10.5px] font-semibold text-success-fg">
      <Check className="size-2.5" strokeWidth={2.25} aria-hidden="true" />
      已复制
    </span>
  );
}

function PetReplyBubble({
  text,
  copied,
  onCopy,
}: {
  text: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={onCopy}
        className={cn(
          "group flex max-w-[92%] items-center gap-2 rounded-[14px] rounded-br-[4px] border bg-bubble-cue-bg px-[13px] py-[9px] text-left text-[13px] leading-[1.48] text-fg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
          copied
            ? "border-success-border"
            : "border-line-strong hover:border-accent-border"
        )}
      >
        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">
          {text}
        </span>
        {copied ? (
          <CopiedPill />
        ) : (
          <Copy
            className="size-3 shrink-0 text-fg-muted opacity-35 transition-opacity group-hover:opacity-100"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        )}
      </button>
    </div>
  );
}

function ExpandableSummary({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const pRef = useRef<HTMLParagraphElement | null>(null);

  useLayoutEffect(() => {
    setExpanded(false);
  }, [text]);

  useLayoutEffect(() => {
    const el = pRef.current;
    if (!el || expanded) return;
    setTruncated(el.scrollHeight > el.clientHeight + 2);
  }, [text, expanded]);

  return (
    <div className="space-y-1">
      <p
        ref={pRef}
        className={cn(
          "text-[13px] leading-relaxed text-fg",
          !expanded && "line-clamp-2"
        )}
      >
        {text}
      </p>
      {truncated && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-[11.5px] font-medium text-accent-fg hover:opacity-80"
        >
          {expanded ? "收起" : "展开"}
        </button>
      )}
    </div>
  );
}

function CoachPetView({ output }: { output: CoachSimulationOutput }) {
  const { copiedKey, copy } = useCopyState();

  const availableOptions = useMemo(() => {
    const map = new Map<CoachStrategyOption["riskLevel"], CoachStrategyOption>();
    for (const opt of output.options) {
      if (!map.has(opt.riskLevel)) {
        map.set(opt.riskLevel, opt);
      }
    }
    const ordered: CoachStrategyOption[] = [];
    for (const tier of COACH_TIER_ORDER) {
      const found = map.get(tier);
      if (found) ordered.push(found);
    }
    return ordered.length > 0 ? ordered : output.options;
  }, [output.options]);

  const [selectedTier, setSelectedTier] = useState<
    CoachStrategyOption["riskLevel"]
  >(() => {
    if (availableOptions.some((o) => o.riskLevel === "balanced")) {
      return "balanced";
    }
    return availableOptions[0]?.riskLevel ?? "balanced";
  });

  useEffect(() => {
    if (!availableOptions.some((o) => o.riskLevel === selectedTier)) {
      const fallback = availableOptions.some((o) => o.riskLevel === "balanced")
        ? "balanced"
        : availableOptions[0]?.riskLevel ?? "balanced";
      setSelectedTier(fallback);
    }
  }, [availableOptions, selectedTier]);

  const activeOption =
    availableOptions.find((o) => o.riskLevel === selectedTier) ??
    availableOptions[0] ??
    null;

  const summaryText =
    output.situationAnalysis.subtext?.trim() ||
    output.situationAnalysis.surfaceMeaning?.trim() ||
    "";

  const pitfallAlerts = (output.antiPitfallAlerts ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 2);

  const messages = activeOption?.messages ?? [];
  const groupKey = `coach-group-${selectedTier}`;

  return (
    <div className="space-y-3">
      {summaryText && <ExpandableSummary text={summaryText} />}

      {pitfallAlerts.length > 0 && (
        <div className="space-y-1.5 rounded-[10px] bg-warning-bg px-2.5 py-2">
          {pitfallAlerts.map((alert, idx) => (
            <div key={idx} className="flex items-start gap-1.5">
              <AlertTriangle
                className="mt-0.5 size-3 shrink-0 text-warning-fg"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <p className="text-[11.5px] leading-relaxed text-fg-secondary">
                {alert}
              </p>
            </div>
          ))}
        </div>
      )}

      {availableOptions.length > 1 && (
        <div
          role="tablist"
          aria-label="回复风格"
          className="grid auto-cols-fr grid-flow-col gap-[3px] rounded-[10px] border border-line bg-surface p-[3px]"
        >
          {availableOptions.map((opt) => {
            const active = opt.riskLevel === activeOption?.riskLevel;
            return (
              <button
                key={opt.riskLevel}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedTier(opt.riskLevel)}
                className={cn(
                  "h-7 rounded-[8px] px-2 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                  active
                    ? "bg-elevated font-semibold text-fg shadow-[0_1px_2px_rgb(28_22_18/0.06)] dark:shadow-none"
                    : "font-medium text-fg-muted hover:text-fg"
                )}
              >
                {COACH_TIER_LABEL[opt.riskLevel] ?? opt.riskLabel}
              </button>
            );
          })}
        </div>
      )}

      {activeOption && (
        <div className="space-y-2">
          {messages.map((msg, idx) => {
            const key = `coach-${selectedTier}-${idx}`;
            return (
              <PetReplyBubble
                key={key}
                text={msg}
                copied={copiedKey === key}
                onCopy={() => void copy(key, msg)}
              />
            );
          })}

          <div className="flex items-start justify-between gap-2 pt-0.5">
            <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-fg-muted">
              {activeOption.toneNotes}
            </p>
            {messages.length > 1 && (
              <button
                type="button"
                onClick={() => void copy(groupKey, messages.join("\n"))}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg"
              >
                {copiedKey === groupKey ? (
                  <>
                    <Check
                      className="size-2.5 text-success-fg"
                      strokeWidth={2.25}
                      aria-hidden="true"
                    />
                    <span className="text-success-fg">已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-2.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>复制整组</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SandboxPetView({
  output,
  detectedDraft,
}: {
  output: SandboxSimulationOutput;
  detectedDraft?: string | null;
}) {
  const { copiedKey, copy } = useCopyState();
  const riskMeta = SANDBOX_RISK_META[output.draftDiagnosis.overallRisk];

  const oocCheck = output.draftDiagnosis.oocCheck?.trim() ?? "";
  const topRisk =
    (output.draftDiagnosis.risks ?? [])
      .map((r) => r.trim())
      .find((r) => r && r !== oocCheck) ?? "";
  const saferLines = (output.saferRewrite ?? [])
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium",
            riskMeta.className
          )}
        >
          {riskMeta.label}
        </span>
      </div>

      {oocCheck && (
        <p className="text-[13px] leading-relaxed text-fg">{oocCheck}</p>
      )}

      {detectedDraft?.trim() && (
        <div className="line-clamp-3 rounded-[9px] bg-surface px-2.5 py-1.5 text-[11.5px] leading-relaxed text-fg-muted">
          识别到的草稿：“{detectedDraft.trim()}”
        </div>
      )}

      {topRisk && (
        <div className="space-y-1">
          <div className="text-[11.5px] font-semibold text-fg-muted">
            最需留意的一点
          </div>
          <p className="text-[13px] leading-relaxed text-fg-secondary">
            {topRisk}
          </p>
        </div>
      )}

      {saferLines.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11.5px] font-semibold text-fg-muted">
            更顺口的说法
          </div>
          {saferLines.map((line, idx) => {
            const key = `sandbox-safer-${idx}`;
            return (
              <PetReplyBubble
                key={key}
                text={line}
                copied={copiedKey === key}
                onCopy={() => void copy(key, line)}
              />
            );
          })}
        </div>
      )}

      {output.branches.length > 0 && (
        <details className="group border-t border-line pt-2.5">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-fg-secondary select-none hover:text-fg [&::-webkit-details-marker]:hidden">
            <ChevronRight
              className="size-3.5 shrink-0 text-fg-subtle transition-transform group-open:rotate-90"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>看看 TA 可能怎么回</span>
          </summary>
          <div className="mt-2.5 space-y-2.5">
            {output.branches.map((branch, idx) => (
              <div key={idx} className="space-y-1.5">
                <div className="text-[11px] font-medium text-fg-muted">
                  {branch.moodLabel}
                  {branch.probability ? ` · ${branch.probability}` : ""}
                </div>
                <div className="space-y-1.5">
                  {branch.likelyReplies.map((reply, rIdx) => (
                    <div
                      key={rIdx}
                      className="max-w-[92%] rounded-[14px] rounded-bl-[4px] border border-line bg-bubble-other-bg px-3 py-2 text-[13px] leading-relaxed text-fg-secondary"
                    >
                      {reply}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function TurningPointItem({
  tp,
  idx,
  copiedKey,
  onCopy,
}: {
  tp: PostmortemSimulationOutput["turningPoints"][number];
  idx: number;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}) {
  const speakerLabel =
    tp.speaker === "self" ? "我说的" : "TA 说的";
  const alternatives = (tp.betterAlternative ?? [])
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-fg-secondary">
          {speakerLabel}
        </span>
      </div>
      <p className="text-[12.5px] font-medium leading-relaxed text-fg">
        “{tp.quote}”
      </p>
      <p className="text-[13px] leading-relaxed text-fg-secondary">
        {tp.analysis}
      </p>
      {alternatives.length > 0 && (
        <div className="space-y-1.5 pt-0.5">
          <div className="text-[11.5px] font-semibold text-fg-muted">
            可以这样回
          </div>
          {alternatives.map((alt, aIdx) => {
            const key = `pm-alt-${idx}-${aIdx}`;
            return (
              <PetReplyBubble
                key={key}
                text={alt}
                copied={copiedKey === key}
                onCopy={() => onCopy(key, alt)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function PostmortemPetView({ output }: { output: PostmortemSimulationOutput }) {
  const { copiedKey, copy } = useCopyState();
  const firstPoint = output.turningPoints[0] ?? null;
  const restPoints = output.turningPoints.slice(1);

  return (
    <div className="space-y-3">
      {output.overallVerdict && (
        <p className="text-[13px] font-medium leading-relaxed text-fg">
          {output.overallVerdict}
        </p>
      )}
      {output.moodTrajectory && (
        <p className="text-[13px] leading-relaxed text-fg-secondary">
          {output.moodTrajectory}
        </p>
      )}

      {firstPoint && (
        <div className="space-y-2 border-t border-line pt-3">
          <div className="text-[11.5px] font-semibold text-fg-muted">
            关键转折
          </div>
          <TurningPointItem
            tp={firstPoint}
            idx={0}
            copiedKey={copiedKey}
            onCopy={(k, t) => void copy(k, t)}
          />
        </div>
      )}

      {output.nextStepAdvice && (
        <div className="space-y-1 border-t border-line pt-2.5">
          <div className="text-[11.5px] font-semibold text-fg-muted">
            下次怎么聊
          </div>
          <p className="text-[13px] leading-relaxed text-fg-secondary">
            {output.nextStepAdvice}
          </p>
        </div>
      )}

      {restPoints.length > 0 && (
        <details className="group border-t border-line pt-2.5">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-fg-secondary select-none hover:text-fg [&::-webkit-details-marker]:hidden">
            <ChevronRight
              className="size-3.5 shrink-0 text-fg-subtle transition-transform group-open:rotate-90"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="tabular-nums">更多转折（{restPoints.length}）</span>
          </summary>
          <div className="mt-2.5 divide-y divide-line">
            {restPoints.map((tp, idx) => (
              <div key={idx + 1} className="py-2.5 first:pt-0 last:pb-0">
                <TurningPointItem
                  tp={tp}
                  idx={idx + 1}
                  copiedKey={copiedKey}
                  onCopy={(k, t) => void copy(k, t)}
                />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

export interface DesktopPetResultViewProps {
  output: SimulationOutput;
  detectedDraft?: string | null;
}

export function DesktopPetResultView({
  output,
  detectedDraft,
}: DesktopPetResultViewProps) {
  if (output.mode === "coach") {
    return <CoachPetView output={output} />;
  }
  if (output.mode === "sandbox") {
    return <SandboxPetView output={output} detectedDraft={detectedDraft} />;
  }
  return <PostmortemPetView output={output} />;
}
