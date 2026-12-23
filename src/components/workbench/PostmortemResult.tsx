"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  BookmarkPlus,
  Check,
  ChevronRight,
  Copy,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { normalizeLessonRuleFingerprint } from "@/lib/simulation-utils";
import { ActionMenu, Button } from "@/components/ui";
import type {
  EpisodicLessonRecord,
  PostmortemSimulationOutput,
  PostmortemSuggestedLesson,
} from "@/types/domain";
import { deriveSuggestedLessons } from "./lesson-draft";

interface PostmortemResultProps {
  contactId: string;
  output: PostmortemSimulationOutput;
  lessons: EpisodicLessonRecord[];
  copiedKey: string | null;
  onCopy: (key: string, messages: string[]) => void;
  onRefresh: () => Promise<void>;
}

const IMPACT_META = {
  positive: { label: "加分节点", dotClass: "bg-success-fg" },
  negative: { label: "失分拐点", dotClass: "bg-danger-fg" },
  missed_opportunity: { label: "错过机会", dotClass: "bg-warning-fg" },
} as const;

function cleanLines(items?: string[]): string[] {
  return (items ?? []).map((item) => item.trim()).filter(Boolean);
}

export function PostmortemResult({
  contactId,
  output,
  lessons,
  copiedKey,
  onCopy,
  onRefresh,
}: PostmortemResultProps) {
  const [savingKeys, setSavingKeys] = useState<Record<string, boolean>>({});
  const [savingAll, setSavingAll] = useState(false);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  const emotionAnchor = output.emotionAnchor?.trim() || "";
  const observationWindow = output.observationWindow?.trim() || "";
  const nextStepAdvice = output.nextStepAdvice?.trim() || "";
  const observedFacts = cleanLines(output.evidenceSummary?.observedFacts);
  const inferences = cleanLines(output.evidenceSummary?.inferences);
  const unknowns = cleanLines(output.evidenceSummary?.unknowns);
  const hasEvidenceSummary =
    observedFacts.length > 0 || inferences.length > 0 || unknowns.length > 0;
  const hasTurningPoints = output.turningPoints.length > 0;
  const hasNextStep = Boolean(
    emotionAnchor || nextStepAdvice || observationWindow
  );

  const suggestedLessons = useMemo(() => deriveSuggestedLessons(output), [output]);

  const lessonsByFingerprint = useMemo(() => {
    const map = new Map<string, EpisodicLessonRecord>();
    for (const lesson of lessons) {
      const fp = normalizeLessonRuleFingerprint(lesson.polarity, lesson.actionableRule);
      if (!map.has(fp)) {
        map.set(fp, lesson);
      }
    }
    return map;
  }, [lessons]);

  const lessonRows = useMemo(
    () =>
      suggestedLessons.map((item) => {
        const fingerprint = normalizeLessonRuleFingerprint(item.polarity, item.actionableRule);
        const matchedLesson = lessonsByFingerprint.get(fingerprint) ?? null;
        return { item, fingerprint, matchedLesson };
      }),
    [suggestedLessons, lessonsByFingerprint]
  );

  const unsavedRows = lessonRows.filter((row) => !row.matchedLesson);

  const postLesson = async (item: PostmortemSuggestedLesson) => {
    const res = await apiFetch(`/api/contacts/${contactId}/memory`, {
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
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && !(res.status === 200 && data?.deduplicated)) {
      throw new Error(data?.error || "保存失败");
    }
    return data;
  };

  const handleSaveOne = async (fingerprint: string, item: PostmortemSuggestedLesson) => {
    setSavingKeys((prev) => ({ ...prev, [fingerprint]: true }));
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[fingerprint];
      return next;
    });
    try {
      await postLesson(item);
      await onRefresh();
    } catch (e) {
      setRowErrors((prev) => ({
        ...prev,
        [fingerprint]: e instanceof Error ? e.message : "保存失败",
      }));
    } finally {
      setSavingKeys((prev) => ({ ...prev, [fingerprint]: false }));
    }
  };

  const handleSaveAll = async () => {
    if (unsavedRows.length === 0 || savingAll) return;
    setSavingAll(true);
    setRowErrors({});
    let savedAny = false;
    const nextErrors: Record<string, string> = {};
    try {
      for (const row of unsavedRows) {
        try {
          await postLesson(row.item);
          savedAny = true;
        } catch (e) {
          nextErrors[row.fingerprint] = e instanceof Error ? e.message : "保存失败";
        }
      }
      if (Object.keys(nextErrors).length > 0) {
        setRowErrors(nextErrors);
      }
      if (savedAny) {
        await onRefresh();
      }
    } finally {
      setSavingAll(false);
    }
  };

  const handleWithdraw = async (fingerprint: string, lessonId: string) => {
    setSavingKeys((prev) => ({ ...prev, [fingerprint]: true }));
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[fingerprint];
      return next;
    });
    try {
      const res = await apiFetch(
        `/api/contacts/${contactId}/memory?type=lesson&itemId=${encodeURIComponent(lessonId)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "撤回失败");
      }
      await onRefresh();
    } catch (e) {
      setRowErrors((prev) => ({
        ...prev,
        [fingerprint]: e instanceof Error ? e.message : "撤回失败",
      }));
    } finally {
      setSavingKeys((prev) => ({ ...prev, [fingerprint]: false }));
    }
  };

  const hasLessons = lessonRows.length > 0;

  return (
    <div className="space-y-8">
      {/* 1. 发生了什么 & 为什么 */}
      <section
        className={cn(
          "space-y-2",
          (hasTurningPoints || hasLessons || hasNextStep) &&
            "border-b border-line pb-6"
        )}
      >
        <h3 className="text-xs font-medium text-fg-subtle">发生了什么</h3>
        <p className="text-sm leading-relaxed text-fg">{output.overallVerdict}</p>
        <p className="text-[13px] leading-relaxed text-fg-muted">{output.moodTrajectory}</p>
        {hasEvidenceSummary && (
          <details className="group pt-1.5 text-xs text-fg-subtle">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded py-0.5 transition-colors hover:text-fg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 max-md:min-h-9 [&::-webkit-details-marker]:hidden">
              <ChevronRight
                className="size-3.5 shrink-0 motion-safe:transition-transform group-open:rotate-90"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>事实与待确认</span>
            </summary>
            <div className="mt-2 space-y-2.5 pl-4 text-xs leading-relaxed text-fg-muted">
              {observedFacts.length > 0 && (
                <div className="space-y-1">
                  <div className="text-fg-subtle">已知事实</div>
                  <ul className="space-y-1">
                    {observedFacts.map((fact, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-[7px] size-1 shrink-0 rounded-full bg-fg-subtle"
                        />
                        <span>{fact}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {inferences.length > 0 && (
                <div className="space-y-1">
                  <div className="text-fg-subtle">合理推测</div>
                  <ul className="space-y-1">
                    {inferences.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-[7px] size-1 shrink-0 rounded-full bg-fg-subtle"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {unknowns.length > 0 && (
                <div className="space-y-1">
                  <div className="text-fg-subtle">仍待确认</div>
                  <ul className="space-y-1">
                    {unknowns.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-[7px] size-1 shrink-0 rounded-full bg-warning-fg"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>
        )}
      </section>

      {/* 2. 关键拐点 */}
      {hasTurningPoints && (
        <section
          className={cn(
            "space-y-4",
            (hasLessons || hasNextStep) && "border-b border-line pb-6"
          )}
        >
          <h3 className="text-xs font-medium text-fg-subtle">关键拐点</h3>
          <div className="relative ml-1.5 space-y-5 border-l border-line pl-5">
            {output.turningPoints.map((tp, idx) => {
              const meta = IMPACT_META[tp.impact];
              const copyKey = `pm-alt-${idx}`;
              const altCopied = copiedKey === copyKey;
              return (
                <article key={idx} className="relative space-y-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute -left-[24px] top-1.5 size-2 rounded-full ring-4 ring-canvas",
                      meta.dotClass
                    )}
                  />
                  <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                    <span className="text-fg-secondary">{meta.label}</span>
                    <span aria-hidden="true">·</span>
                    <span>{tp.speaker === "self" ? "我说的" : "对方说的"}</span>
                  </div>

                  {tp.quote && (
                    <blockquote className="text-[13px] leading-relaxed text-fg">
                      “{tp.quote}”
                    </blockquote>
                  )}

                  <p className="text-[13px] leading-relaxed text-fg-muted">{tp.analysis}</p>

                  {tp.betterAlternative && tp.betterAlternative.length > 0 && (
                    <div className="flex flex-wrap items-start justify-between gap-2 pt-1">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs text-fg-subtle">换个说法</div>
                        <div className="flex flex-col items-start gap-1">
                          {tp.betterAlternative.map((line, lIdx) => (
                            <div
                              key={lIdx}
                              className="max-w-full rounded-lg bg-hover px-2.5 py-1.5 text-[13px] leading-relaxed text-fg-secondary"
                            >
                              {line}
                            </div>
                          ))}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={altCopied ? Check : Copy}
                        onClick={() => onCopy(copyKey, tp.betterAlternative!)}
                      >
                        {altCopied ? "已复制" : "复制"}
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. 可以存下来的经验 */}
      {hasLessons && (
        <section
          className={cn(
            "space-y-3",
            hasNextStep && "border-b border-line pb-6"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-fg-subtle">可以存下来的经验</h3>
            {unsavedRows.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                icon={BookmarkPlus}
                loading={savingAll}
                disabled={savingAll}
                onClick={() => void handleSaveAll()}
              >
                全部存入
              </Button>
            )}
          </div>

          <div className="divide-y divide-line">
            {lessonRows.map(({ item, fingerprint, matchedLesson }) => {
              const isSaving = Boolean(savingKeys[fingerprint]);
              const isPositive = item.polarity === "positive";
              const polarityLabel = isPositive ? "有效" : "避坑";
              const rowError = rowErrors[fingerprint];

              return (
                <div key={fingerprint} className="space-y-1.5 py-3.5 first:pt-1 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-[7px] size-1.5 shrink-0 rounded-full",
                            isPositive ? "bg-success-fg" : "bg-danger-fg"
                          )}
                        />
                        <p className="text-[13px] leading-relaxed text-fg">
                          {item.actionableRule}
                        </p>
                      </div>
                      <p className="truncate pl-3.5 text-xs text-fg-subtle">
                        {item.triggerAction}
                        <ArrowRight
                          className="mx-1 inline size-3 -translate-y-px text-fg-subtle"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        {item.targetReaction}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {matchedLesson ? (
                        <>
                          <span className="inline-flex items-center gap-1.5 px-1 text-xs text-fg-muted">
                            <Check
                              className="size-3.5 shrink-0 text-success-fg"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>已存入 · {polarityLabel}</span>
                          </span>
                          <ActionMenu
                            label="经验操作"
                            disabled={isSaving || savingAll}
                            items={[
                              {
                                key: "withdraw",
                                label: "撤回",
                                icon: Trash2,
                                tone: "danger",
                                onSelect: () => void handleWithdraw(fingerprint, matchedLesson.id),
                              },
                            ]}
                          />
                        </>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={BookmarkPlus}
                          loading={isSaving}
                          disabled={savingAll}
                          onClick={() => void handleSaveOne(fingerprint, item)}
                        >
                          存入经验
                        </Button>
                      )}
                    </div>
                  </div>

                  {rowError && (
                    <p className="pl-3.5 text-xs text-danger-fg">{rowError}</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. 下一步 */}
      {hasNextStep && (
        <section className="space-y-3">
          <h3 className="text-xs font-medium text-fg-subtle">下一步</h3>
          {emotionAnchor && (
            <div className="space-y-1 border-l-2 border-accent/60 py-0.5 pl-3">
              <div className="text-xs font-medium text-fg-secondary">先稳一下</div>
              <p className="text-[13px] leading-relaxed text-fg-secondary">
                {emotionAnchor}
              </p>
            </div>
          )}
          {nextStepAdvice && (
            <p className="text-[13px] leading-relaxed text-fg-secondary">
              {nextStepAdvice}
            </p>
          )}
          {observationWindow && (
            <div className="space-y-1 border-l-2 border-warning-fg/60 py-0.5 pl-3">
              <div className="text-xs font-medium text-warning-fg">接下来看什么</div>
              <p className="text-[13px] leading-relaxed text-fg-secondary">
                {observationWindow}
              </p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
