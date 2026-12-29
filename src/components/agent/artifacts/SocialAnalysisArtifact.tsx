"use client";

import { ScanSearch } from "lucide-react";
import type { AgentActionLinkTarget, AgentArtifact } from "@/lib/agent/types";
import type { ContactRecord } from "@/types/domain";
import { isSeeCueTargetValid, StatusBadge } from "../shared";
import { ArtifactShell } from "./ArtifactShell";

export type SocialAnalysisArtifactData = Extract<
  AgentArtifact,
  { kind: "social_analysis_result" }
>;

export interface SocialAnalysisArtifactProps {
  artifact: SocialAnalysisArtifactData;
  contacts: ContactRecord[];
  onNavigate: (target: AgentActionLinkTarget) => void;
}

const PLATFORM_LABELS: Record<SocialAnalysisArtifactData["platform"], string> = {
  xiaohongshu: "小红书",
  douyin: "抖音",
  weibo: "微博",
};

export function SocialAnalysisArtifact({
  artifact,
  contacts,
  onNavigate,
}: SocialAnalysisArtifactProps) {
  const {
    ownerType,
    platform,
    profileNickname,
    contactNickname,
    personaCautionNote,
    createdTraitsCount,
    traitPreviews,
    suggestedIcebreakers,
    selfSuggestionsCount,
    link,
  } = artifact;

  const platformLabel = PLATFORM_LABELS[platform] || "主页";
  const subtitle = [platformLabel, profileNickname || contactNickname]
    .filter(Boolean)
    .join(" · ");
  const hasValidLink = link && isSeeCueTargetValid(link.target, contacts);

  return (
    <ArtifactShell
      icon={ScanSearch}
      kindLabel={ownerType === "self" ? "主页风格分析" : "主页印象摘要"}
      subtitle={subtitle}
      headerRight={
        ownerType === "self" && selfSuggestionsCount != null ? (
          <StatusBadge tone="info">
            <span className="tabular-nums">{selfSuggestionsCount} 条建议</span>
          </StatusBadge>
        ) : createdTraitsCount != null ? (
          <StatusBadge tone="info">
            <span className="tabular-nums">新增 {createdTraitsCount} 条</span>
          </StatusBadge>
        ) : undefined
      }
      footerLink={
        hasValidLink
          ? {
              label: link.label,
              href: link.href,
              target: link.target,
            }
          : undefined
      }
      onNavigate={onNavigate}
    >
      <div className="space-y-3">
        {traitPreviews && traitPreviews.length > 0 && (
          <ul className="space-y-1.5">
            {traitPreviews.slice(0, 3).map((t, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 text-[13px] text-fg-secondary"
              >
                <StatusBadge tone="info" className="mt-0.5">
                  待确认
                </StatusBadge>
                <span className="min-w-0 flex-1">
                  <span className="text-fg-muted">{t.traitKey}：</span>
                  {t.traitValue}
                </span>
              </li>
            ))}
          </ul>
        )}

        {ownerType === "self" && (
          <p className="text-[13px] text-fg-secondary">
            已提炼出{" "}
            <span className="tabular-nums">{selfSuggestionsCount ?? 0}</span>{" "}
            条可参考的风格与生活画像建议，去「我的说话风格」核对即可合并。
          </p>
        )}

        {personaCautionNote && (
          <p className="text-xs leading-relaxed text-fg-muted">
            留意：{personaCautionNote}
          </p>
        )}

        {suggestedIcebreakers && suggestedIcebreakers.length > 0 && (
          <div className="space-y-1.5 border-t border-line pt-2.5">
            <div className="text-xs text-fg-subtle">可以拿来破冰</div>
            <ul className="space-y-1">
              {suggestedIcebreakers.slice(0, 2).map((ib, idx) => (
                <li
                  key={idx}
                  className="text-[13px] leading-relaxed text-fg-secondary"
                >
                  “{ib.openerIdea}”
                </li>
              ))}
            </ul>
          </div>
        )}

        {ownerType === "contact" && (
          <p className="text-xs text-fg-subtle">
            新印象都先标成待确认，可以去档案里逐条核对。
          </p>
        )}
      </div>
    </ArtifactShell>
  );
}
