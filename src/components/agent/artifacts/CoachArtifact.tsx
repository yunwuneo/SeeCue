"use client";

import { BookmarkPlus, Reply, Thermometer } from "lucide-react";
import type { AgentActionLinkTarget, AgentArtifact } from "@/lib/agent/types";
import type { ContactRecord } from "@/types/domain";
import { Button } from "@/components/ui";
import {
  CopyGhostButton,
  isSeeCueTargetValid,
  ReplyBubble,
  RiskTierLabel,
} from "../shared";
import { ArtifactShell } from "./ArtifactShell";

export type CoachArtifactData = Extract<AgentArtifact, { kind: "coach_result" }>;

export interface CoachArtifactProps {
  artifact: CoachArtifactData;
  contacts: ContactRecord[];
  onNavigate: (target: AgentActionLinkTarget) => void;
  onSaveQuickCue?: (artifact: CoachArtifactData) => void;
}

const STAGGER_DELAY_MS = [55, 110, 165] as const;

export function CoachArtifact({
  artifact,
  contacts,
  onNavigate,
  onSaveQuickCue,
}: CoachArtifactProps) {
  const { output, contactNickname, contactId, link } = artifact;
  const { situationAnalysis, antiPitfallAlerts, options } = output;

  const hasValidLink =
    link && isSeeCueTargetValid(link.target, contacts, link.href);

  const footerLink = hasValidLink
    ? {
        label: link.label || "在工作台查看完整推演",
        href: link.href,
        target: link.target,
      }
    : undefined;

  const footerExtra =
    !contactId && onSaveQuickCue ? (
      <Button
        variant="ghost"
        size="sm"
        icon={BookmarkPlus}
        onClick={() => onSaveQuickCue(artifact)}
        className="h-7 px-2 text-xs text-fg-muted hover:text-accent-fg"
      >
        存给某个人
      </Button>
    ) : undefined;

  return (
    <ArtifactShell
      icon={Reply}
      kindLabel="回复建议"
      subtitle={contactNickname}
      headerRight={
        <span className="inline-flex h-5 items-center gap-1 rounded-full bg-surface-2 px-2 text-[11px] text-fg-secondary">
          <Thermometer
            className="size-3 shrink-0 text-accent-fg"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{situationAnalysis.emotionalTemperature}</span>
        </span>
      }
      footerLink={footerLink}
      footerExtra={footerExtra}
      onNavigate={onNavigate}
    >
      <div>
        <p className="line-clamp-3 text-[14px] font-medium leading-[1.6] text-fg">
          {situationAnalysis.subtext}
        </p>

        {antiPitfallAlerts.length > 0 && (
          <p className="mt-1.5 text-xs leading-relaxed text-danger-fg">
            先别：{antiPitfallAlerts[0]}
            {antiPitfallAlerts.length > 1 && (
              <span className="ml-1 tabular-nums text-fg-subtle">
                等 {antiPitfallAlerts.length} 条
              </span>
            )}
          </p>
        )}

        <div className="mt-3 divide-y divide-line border-t border-line">
          {options.map((opt, idx) => (
            <div
              key={idx}
              className="space-y-2 py-3 last:pb-0 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]"
              style={{ animationDelay: `${STAGGER_DELAY_MS[idx] ?? 165}ms` }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <RiskTierLabel
                    riskLevel={opt.riskLevel}
                    riskLabel={opt.riskLabel}
                  />
                  <span className="text-fg-subtle" aria-hidden="true">
                    ·
                  </span>
                  <span className="truncate text-[13px] font-medium text-fg">
                    {opt.strategyName}
                  </span>
                </div>
                <CopyGhostButton text={opt.messages.join("\n")} />
              </div>

              <div className="flex flex-col items-end gap-1">
                {opt.messages.map((msg, mIdx) => (
                  <ReplyBubble key={mIdx} text={msg} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </ArtifactShell>
  );
}
