"use client";

import { useMemo, useState } from "react";
import { ArrowRight, BookmarkPlus, Check, Copy, Trash2 } from "lucide-react";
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
  positive: { label: "聊得顺的地方", dotClass: "bg-success-fg" },
  negative: { label: "变冷的那句", dotClass: "bg-danger-fg" },
  missed_opportunity: { label: "错过的小机会", dotClass: "bg-warning-fg" },
} as const;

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
      throw new Error(data?.error || "没存进去，稍后再试");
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
        [fingerprint]: e instanceof Error ? e.message : "没存进去，稍后再试",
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
          nextErrors[row.fingerprint] = e instanceof Error ? e.message : "没存进去";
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
        throw new Error(data?.error || "没能撤回");
      }
      await onRefresh();
    } catch (e) {
      setRowErrors((prev) => ({
        ...prev,
        [fingerprint]: e instanceof Error ? e.message : "没能撤回",
      }));
    } finally {
      setSavingKeys((prev) => ({ ...prev, [fingerprint]: false }));
    }
  };

  return (
    <div className="space-y-7">
      {/* 1. 发生了什么 */}
      <section className="space-y-2 border-b border-line pb-6 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]">
        <h3 className="text-xs font-medium text-fg-subtle">发生了什么</h3>
        <p className="text-[15px] font-medium leading-[1.6] text-fg">
          {output.overallVerdict}
        </p>
        <p className="text-[13px] leading-relaxed text-fg-muted">{output.moodTrajectory}</p>
      </section>

      {/* 2. 温和时间轴：关键拐点 */}
      {output.turningPoints.length > 0 && (
        <section
          className="space-y-4 border-b border-line pb-6 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]"
          style={{ animationDelay: "55ms" }}
        >
          <h3 className="text-xs font-medium text-fg-subtle">聊天的转折点</h3>
          <div className="relative ml-1.5 space-y-6 border-l border-line pl-5">
            {output.turningPoints.map((tp, idx) => {
              const meta = IMPACT_META[tp.impact];
              const copyKey = `pm-alt-${idx}`;
              const altCopied = copiedKey === copyKey;
              return (
                <article key={idx} className="relative space-y-2.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute -left-[24px] top-1.5 size-2 rounded-full ring-4 ring-canvas",
                      meta.dotClass
                    )}
                  />
                  <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                    <span className="font-medium text-fg-secondary">{meta.label}</span>
                    <span aria-hidden="true">·</span>
                    <span>{tp.speaker === "self" ? "我说的" : "TA 说的"}</span>
                  </div>

                  {tp.quote && (
                    <blockquote className="text-[13px] leading-relaxed text-fg">
                      “{tp.quote}”
                    </blockquote>
                  )}

                  <p className="text-[13px] leading-relaxed text-fg-muted">{tp.analysis}</p>

                  {tp.betterAlternative && tp.betterAlternative.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-fg-subtle">换成这样说</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className={cn(
                            "h-6 px-2 text-xs",
                            altCopied && "text-success-fg hover:text-success-fg"
                          )}
                          onClick={() => onCopy(copyKey, tp.betterAlternative!)}
                        >
                          {altCopied ? (
                            <Check
                              className="size-3.5 shrink-0 text-success-fg motion-safe:animate-copy-pop"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                          ) : (
                            <Copy
                              className="size-3.5 shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                          <span>{altCopied ? "已复制" : "复制"}</span>
                        </Button>
                      </div>
                      <div className="flex flex-col items-end gap-1.5">
                        {tp.betterAlternative.map((line, lIdx) => {
                          const lineKey = `pm-alt-${idx}-line-${lIdx}`;
                          const lineCopied = copiedKey === lineKey;
                          return (
                            <button
                              key={lIdx}
                              type="button"
                              onClick={() => onCopy(lineKey, [line])}
                              title="点一下直接复制这句"
                              className={cn(
                                "max-w-[88%] cursor-pointer rounded-2xl rounded-br-[4px] border border-line-strong bg-bubble-cue-bg px-3.5 py-2 text-left text-[13px] leading-[1.6] text-fg whitespace-pre-wrap break-words transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                                (lineCopied || altCopied) &&
                                  "border-success-border motion-safe:animate-cue-copied-flash"
                              )}
                            >
                              <span>{line}</span>
                              {lineCopied && (
                                <span className="ml-2 inline-flex items-center gap-0.5 text-[11px] font-medium text-success-fg">
                                  <Check className="size-3" strokeWidth={2.25} aria-hidden="true" />
                                  已复制
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. 可以记住的经验 */}
      {lessonRows.length > 0 && (
        <section
          className="space-y-3 border-b border-line pb-6 motion-safe:animate-[cue-reveal_0.24s_cubic-bezier(0.22,1,0.36,1)_both]"
          style={{ animationDelay: "110ms" }}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-fg-subtle">可以记住这几条</h3>
            {unsavedRows.length > 1 && (
              <Button
                variant="ghost"
                size="sm"
                icon={BookmarkPlus}
                loading={savingAll}
                disabled={savingAll}
                onClick={() => void handleSaveAll()}
              >
                全部记住
              </Button>
            )}
          </div>

          <div className="divide-y divide-line">
            {lessonRows.map(({ item, fingerprint, matchedLesson }) => {
              const isSaving = Boolean(savingKeys[fingerprint]);
              const isPositive = item.polarity === "positive";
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
                          <span className="inline-flex items-center gap-1 px-1.5 text-xs text-success-fg">
                            <Check
                              className="size-3.5 shrink-0 motion-safe:animate-copy-pop"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                            <span>已记住</span>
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
                          记住这条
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

      {/* 4. 下次可以这样 */}
      <section className="space-y-2">
        <h3 className="text-xs font-medium text-fg-subtle">下次怎么聊</h3>
        <p className="text-[13px] leading-relaxed text-fg-secondary">
          {output.nextStepAdvice}
        </p>
      </section>
    </div>
  );
}
