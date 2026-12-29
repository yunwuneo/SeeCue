"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CircleMinus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { notifyAgentDataInvalidated } from "@/lib/app-nav";
import type {
  AgentActionLinkTarget,
  AgentArtifact,
  AgentConfirmResult,
} from "@/lib/agent/types";
import { Button } from "@/components/ui";
import { formatRelativeTime } from "../shared";

export type ConfirmationArtifactData = Extract<
  AgentArtifact,
  { kind: "confirmation" }
>;

export interface ConfirmationArtifactProps {
  conversationId: string;
  messageId: string;
  artifact: ConfirmationArtifactData;
  onNavigate: (target: AgentActionLinkTarget) => void;
  onResolved: (result: AgentConfirmResult) => void;
  onExpired?: (expiresAt: number) => void;
}

export function ConfirmationArtifact({
  conversationId,
  messageId,
  artifact,
  onNavigate,
  onResolved,
  onExpired,
}: ConfirmationArtifactProps) {
  const [submitting, setSubmitting] = useState<"confirm" | "cancel" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [isExpiredNow, setIsExpiredNow] = useState(
    () => artifact.status === "pending" && Date.now() > artifact.expiresAt
  );
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const onExpiredRef = useRef(onExpired);
  onExpiredRef.current = onExpired;

  useEffect(() => {
    if (artifact.status !== "pending") return;
    const remaining = artifact.expiresAt - Date.now();
    if (remaining <= 0) {
      setIsExpiredNow(true);
      onExpiredRef.current?.(artifact.expiresAt);
      return;
    }
    setIsExpiredNow(false);
    const timer = window.setTimeout(() => {
      setIsExpiredNow(true);
      onExpiredRef.current?.(artifact.expiresAt);
    }, Math.max(0, remaining) + 20);
    return () => window.clearTimeout(timer);
  }, [artifact.status, artifact.expiresAt]);

  // Never auto-focus the destructive confirm button; keep focus safe on cancel
  useEffect(() => {
    if (artifact.status === "pending" && !isExpiredNow) {
      cancelBtnRef.current?.focus({ preventScroll: true });
    }
  }, [artifact.confirmationId, artifact.status, isExpiredNow]);

  const effectiveStatus =
    artifact.status === "pending" && isExpiredNow ? "expired" : artifact.status;

  if (effectiveStatus !== "pending") {
    const isConfirmed = effectiveStatus === "confirmed";
    const isExpired = effectiveStatus === "expired";
    return (
      <div className="flex min-h-9 items-center gap-2 rounded-xl border border-line px-3.5 py-2 text-[13px] text-fg-muted motion-safe:animate-fade-up">
        {isConfirmed ? (
          <Check
            className="size-3.5 shrink-0 text-success-fg"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        ) : (
          <CircleMinus
            className="size-3.5 shrink-0 text-fg-subtle"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        )}
        <span className="min-w-0 flex-1 truncate">
          {artifact.resolutionNote ||
            (isConfirmed
              ? `已完成：${artifact.title}`
              : isExpired
                ? `确认已过期：${artifact.title}`
                : `已取消：${artifact.title}`)}
        </span>
        {artifact.resolvedAt && (
          <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
            {formatRelativeTime(artifact.resolvedAt)}
          </span>
        )}
      </div>
    );
  }

  const handleDecision = async (decision: "confirm" | "cancel") => {
    if (submitting) return;
    setSubmitting(decision);
    setError(null);
    try {
      const res = await apiFetch(
        `/api/agent/conversations/${encodeURIComponent(conversationId)}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messageId,
            confirmationId: artifact.confirmationId,
            decision,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.code === "confirmation_expired") {
          setIsExpiredNow(true);
          onExpiredRef.current?.(artifact.expiresAt);
        }
        throw new Error(data?.error || "操作没成功，再试一次");
      }
      const confirmRes = data as AgentConfirmResult;
      if (confirmRes.invalidatedScopes?.length) {
        notifyAgentDataInvalidated({
          scopes: confirmRes.invalidatedScopes,
          affectedContactIds: confirmRes.affectedContactIds,
        });
      }
      onResolved(confirmRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作没成功，再试一次");
    } finally {
      setSubmitting(null);
    }
  };

  const isDanger = artifact.dangerLevel === "danger";
  const borderClass = isDanger ? "border-danger-border" : "border-warning-border";
  const accentTextClass = isDanger ? "text-danger-fg" : "text-warning-fg";
  const distillPreview =
    artifact.actionType === "apply_self_style_distill" &&
    "distilledProfile" in artifact.payload
      ? artifact.payload.distilledProfile
      : null;

  return (
    <section
      className={`overflow-hidden rounded-2xl border bg-elevated motion-safe:animate-cue-reveal ${borderClass}`}
    >
      <header
        className={`flex h-10 items-center gap-2 border-b px-4 text-xs ${borderClass}`}
      >
        <TriangleAlert
          className={`size-3.5 shrink-0 ${accentTextClass}`}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span className={`font-medium ${accentTextClass}`}>需要你确认</span>
      </header>

      <div className="space-y-2.5 px-4 py-3.5">
        <p className="text-[14px] font-medium text-fg">{artifact.title}</p>
        {artifact.summary && (
          <p className="text-[13px] leading-relaxed text-fg-secondary">
            {artifact.summary}
          </p>
        )}

        {artifact.impactStats && artifact.impactStats.length > 0 && (
          <ul className="space-y-1 border-t border-line pt-2 text-[13px] text-fg-secondary">
            {artifact.impactStats.map((stat, idx) => (
              <li key={idx} className="flex items-center justify-between gap-4">
                <span>{stat.label}</span>
                <span className="tabular-nums text-fg-muted">
                  {stat.count} {stat.unit}
                </span>
              </li>
            ))}
          </ul>
        )}

        {distillPreview && (
          <div className="space-y-1.5 border-t border-line pt-2 text-xs leading-relaxed text-fg-secondary">
            {distillPreview.surfaceStyle?.sentenceLength && (
              <div>
                <span className="text-fg-subtle">句长风格：</span>
                {distillPreview.surfaceStyle.sentenceLength}
              </div>
            )}
            {distillPreview.corePersona?.socialVibe && (
              <div>
                <span className="text-fg-subtle">社交气质：</span>
                {distillPreview.corePersona.socialVibe}
              </div>
            )}
            {distillPreview.antiPatterns?.length > 0 && (
              <div>
                <span className="text-fg-subtle">绝对不说：</span>
                {distillPreview.antiPatterns.slice(0, 3).join("、")}
              </div>
            )}
          </div>
        )}

        {artifact.actionType === "delete_contact" && (
          <p className="text-xs text-fg-subtle">
            删除后无法恢复，建议先在{" "}
            <button
              type="button"
              onClick={() =>
                onNavigate({ view: "settings", settingsSection: "data" })
              }
              className="rounded-sm text-accent-fg underline decoration-accent-border decoration-1 underline-offset-[3px] transition-colors hover:decoration-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            >
              数据与备份
            </button>{" "}
            导出一份。
          </p>
        )}

        {error && (
          <p className="flex items-center gap-1.5 text-xs text-danger-fg">
            <AlertCircle
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{error}</span>
          </p>
        )}
      </div>

      <footer className="flex items-center justify-end gap-1.5 border-t border-line px-4 py-2.5">
        <Button
          ref={cancelBtnRef}
          variant="ghost"
          size="sm"
          loading={submitting === "cancel"}
          disabled={Boolean(submitting)}
          onClick={() => void handleDecision("cancel")}
        >
          取消
        </Button>
        <Button
          variant={isDanger ? "danger" : "primary"}
          size="sm"
          icon={isDanger ? Trash2 : Check}
          loading={submitting === "confirm"}
          disabled={Boolean(submitting)}
          onClick={() => void handleDecision("confirm")}
        >
          {isDanger ? "确认删除" : "确认覆盖风格"}
        </Button>
      </footer>
    </section>
  );
}
