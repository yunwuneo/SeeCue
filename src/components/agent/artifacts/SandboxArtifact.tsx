"use client";

import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AgentActionLinkTarget, AgentArtifact } from "@/lib/agent/types";
import type { ContactRecord, SandboxSimulationOutput } from "@/types/domain";
import {
  CopyGhostButton,
  isSeeCueTargetValid,
  ReplyBubble,
  StatusBadge,
  type StatusBadgeTone,
} from "../shared";
import { ArtifactShell } from "./ArtifactShell";

export type SandboxArtifactData = Extract<
  AgentArtifact,
  { kind: "sandbox_result" }
>;

export interface SandboxArtifactProps {
  artifact: SandboxArtifactData;
  contacts: ContactRecord[];
  onNavigate: (target: AgentActionLinkTarget) => void;
}

const RISK_BADGE_MAP: Record<
  SandboxSimulationOutput["draftDiagnosis"]["overallRisk"],
  { label: string; tone: StatusBadgeTone }
> = {
  low: { label: "比较稳妥", tone: "success" },
  medium: { label: "稍微留意", tone: "warning" },
  high: { label: "容易踩雷", tone: "danger" },
};

function getBranchDotClass(idx: number, moodLabel: string): string {
  if (/感兴趣|热络|开心|好感|顺/.test(moodLabel)) return "bg-success-fg";
  if (/防备|冷|反感|生硬|警惕/.test(moodLabel)) return "bg-warning-fg";
  if (/一般|平静|中性|敷衍/.test(moodLabel)) return "bg-fg-subtle";
  return idx === 0
    ? "bg-success-fg"
    : idx === 1
      ? "bg-fg-subtle"
      : "bg-warning-fg";
}

export function SandboxArtifact({
  artifact,
  contacts,
  onNavigate,
}: SandboxArtifactProps) {
  const { draftMessage, output, contactNickname, link } = artifact;
  const { draftDiagnosis, branches, saferRewrite } = output;
  const riskMeta = RISK_BADGE_MAP[draftDiagnosis.overallRisk];
  const conclusion = draftDiagnosis.risks[0] || draftDiagnosis.oocCheck;

  const hasValidLink = link && isSeeCueTargetValid(link.target, contacts, link.href);

  return (
    <ArtifactShell
      icon={ShieldCheck}
      kindLabel="发前看看"
      subtitle={contactNickname}
      borderTone={draftDiagnosis.overallRisk === "high" ? "danger" : "default"}
      headerRight={<StatusBadge tone={riskMeta.tone}>{riskMeta.label}</StatusBadge>}
      footerLink={
        hasValidLink
          ? {
              label: link.label || "在工作台查看完整推演",
              href: link.href,
              target: link.target,
            }
          : undefined
      }
      onNavigate={onNavigate}
    >
      <div>
        <p className="line-clamp-2 text-[13px] leading-relaxed text-fg-secondary">
          <span className="text-xs text-fg-subtle">你想发：</span>“{draftMessage}”
        </p>

        <p className="mt-1.5 text-[14px] leading-[1.6] text-fg">
          {conclusion}
        </p>

        {branches.length > 0 && (
          <div className="mt-3 grid grid-cols-[auto_auto_1fr] items-baseline gap-x-3 gap-y-1.5 border-t border-line pt-2.5 text-[13px]">
            {branches.slice(0, 3).map((branch, idx) => (
              <div key={idx} className="contents">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-fg-muted">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      getBranchDotClass(idx, branch.moodLabel)
                    )}
                  />
                  {branch.moodLabel}
                </span>
                <span className="whitespace-nowrap text-xs tabular-nums text-fg-subtle">
                  {branch.probability}
                </span>
                <span className="truncate text-fg-secondary">
                  {branch.likelyReplies[0] ? `“${branch.likelyReplies[0]}”` : "—"}
                </span>
              </div>
            ))}
          </div>
        )}

        {saferRewrite && saferRewrite.length > 0 && (
          <div className="mt-3 space-y-2 border-t border-line pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-fg-subtle">更稳的说法</span>
              <CopyGhostButton text={saferRewrite.join("\n")} />
            </div>
            <div className="flex flex-col items-end gap-1">
              {saferRewrite.map((line, idx) => (
                <ReplyBubble key={idx} text={line} />
              ))}
            </div>
          </div>
        )}
      </div>
    </ArtifactShell>
  );
}
