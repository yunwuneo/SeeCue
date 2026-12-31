"use client";

import { useMemo, useState } from "react";
import { BookmarkPlus, Check, History } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { notifyAgentDataInvalidated } from "@/lib/app-nav";
import { cn } from "@/lib/cn";
import { normalizeLessonRuleFingerprint } from "@/lib/simulation-utils";
import type { AgentActionLinkTarget, AgentArtifact } from "@/lib/agent/types";
import type { ContactRecord, PostmortemSuggestedLesson } from "@/types/domain";
import { Button } from "@/components/ui";
import { deriveSuggestedLessons } from "@/components/workbench/lesson-draft";
import { isSeeCueTargetValid } from "../shared";
import { ArtifactShell } from "./ArtifactShell";

export type PostmortemArtifactData = Extract<
  AgentArtifact,
  { kind: "postmortem_result" }
>;

export interface PostmortemArtifactProps {
  artifact: PostmortemArtifactData;
  contacts: ContactRecord[];
  onNavigate: (target: AgentActionLinkTarget) => void;
  onLessonSaved?: (contactId: string, contactNickname: string) => void;
}

export function PostmortemArtifact({
  artifact,
  contacts,
  onNavigate,
  onLessonSaved,
}: PostmortemArtifactProps) {
  const { output, contactId, contactNickname, link } = artifact;
  const [savingMap, setSavingMap] = useState<Record<string, boolean>>({});
  const [savedMap, setSavedMap] = useState<Record<string, boolean>>({});
  const [errorMap, setErrorMap] = useState<Record<string, string>>({});

  const keyTurningPoint = useMemo(() => {
    const nonPositive = output.turningPoints.find(
      (tp) => tp.impact !== "positive"
    );
    return nonPositive ?? output.turningPoints[0] ?? null;
  }, [output.turningPoints]);

  const suggestedLessons = useMemo(
    () => deriveSuggestedLessons(output).slice(0, 2),
    [output]
  );

  const hasValidLink = link && isSeeCueTargetValid(link.target, contacts, link.href);

  const handleSaveLesson = async (
    fp: string,
    item: PostmortemSuggestedLesson
  ) => {
    if (savingMap[fp] || savedMap[fp]) return;
    setSavingMap((prev) => ({ ...prev, [fp]: true }));
    setErrorMap((prev) => {
      const next = { ...prev };
      delete next[fp];
      return next;
    });

    try {
      const res = await apiFetch(
        `/api/contacts/${encodeURIComponent(contactId)}/memory`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "lesson",
            polarity: item.polarity,
            scenarioTag: item.scenarioTag,
            triggerAction: item.triggerAction,
            targetReaction: item.targetReaction,
            actionableRule: item.actionableRule,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok && !(res.status === 200 && data?.deduplicated)) {
        throw new Error(data?.error || "没记上，再点一次");
      }
      setSavedMap((prev) => ({ ...prev, [fp]: true }));
      notifyAgentDataInvalidated({
        scopes: ["contact_bundle"],
        affectedContactIds: [contactId],
      });
      onLessonSaved?.(contactId, contactNickname);
    } catch (err) {
      setErrorMap((prev) => ({
        ...prev,
        [fp]: err instanceof Error ? err.message : "没记上，再点一次",
      }));
    } finally {
      setSavingMap((prev) => ({ ...prev, [fp]: false }));
    }
  };

  return (
    <ArtifactShell
      icon={History}
      kindLabel="聊后复盘"
      subtitle={contactNickname}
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
        <p className="line-clamp-3 text-[14px] font-medium leading-[1.6] text-fg">
          {output.overallVerdict}
        </p>

        {keyTurningPoint && (
          <div className="mt-3 space-y-1 border-t border-line pt-3">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-[11px] text-fg-subtle">拐点</span>
              {keyTurningPoint.quote && (
                <blockquote className="border-l-2 border-accent-border pl-2.5 text-[13px] text-fg-secondary">
                  “{keyTurningPoint.quote}”
                  <span className="ml-1.5 text-[11px] text-fg-subtle">
                    — {keyTurningPoint.speaker === "self" ? "我" : "TA"}
                  </span>
                </blockquote>
              )}
            </div>
            <p className="line-clamp-2 text-xs leading-relaxed text-fg-muted">
              {keyTurningPoint.analysis}
            </p>
          </div>
        )}

        {suggestedLessons.length > 0 && (
          <div className="mt-3 space-y-1.5 border-t border-line pt-3">
            <div className="text-xs text-fg-subtle">可以记成经验</div>
            <div className="divide-y divide-line">
              {suggestedLessons.map((item) => {
                const fp = normalizeLessonRuleFingerprint(
                  item.polarity,
                  item.actionableRule
                );
                const saving = Boolean(savingMap[fp]);
                const saved = Boolean(savedMap[fp]);
                const rowError = errorMap[fp];

                return (
                  <div key={fp} className="py-1.5 first:pt-1 last:pb-0">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 flex-1 items-start gap-2 pt-0.5">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-[7px] size-1.5 shrink-0 rounded-full",
                            item.polarity === "positive"
                              ? "bg-success-fg"
                              : "bg-warning-fg"
                          )}
                        />
                        <span className="text-[13px] leading-relaxed text-fg-secondary">
                          {item.actionableRule}
                        </span>
                      </div>

                      <div className="shrink-0">
                        {saved ? (
                          <span className="inline-flex h-7 items-center gap-1 px-2 text-xs text-success-fg">
                            <Check
                              className="size-3.5 shrink-0 motion-safe:animate-copy-pop"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                            <span>已记下</span>
                          </span>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={BookmarkPlus}
                            loading={saving}
                            disabled={saving}
                            onClick={() => void handleSaveLesson(fp, item)}
                            className="h-7 px-2 text-xs"
                          >
                            记为经验
                          </Button>
                        )}
                      </div>
                    </div>
                    {rowError && (
                      <p className="mt-1 pl-3.5 text-[11px] text-danger-fg">
                        {rowError}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ArtifactShell>
  );
}
