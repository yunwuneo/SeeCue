"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  ScanEye,
  Sparkles,
} from "lucide-react";
import {
  ALL_SOCIAL_SECTION_KEYS,
  type SelfSocialFusionDraft,
  type SelfSocialFusionSuggestionItem,
  type SocialSnapshotRecord,
} from "@/types/domain";
import { MediaThumbStrip } from "./social-deepdive-ui";
import { formatRelativeTime, PlatformBadge } from "./social-ui";

export type FusionScalarMode = "replace" | "merge";

export interface AppliedFusionSelection {
  item: SelfSocialFusionSuggestionItem;
  mode: FusionScalarMode;
  scalarValue?: string;
  selectedChips?: string[];
}

interface SelfFusionReviewPanelProps {
  snapshot: SocialSnapshotRecord;
  draft: SelfSocialFusionDraft;
  applying?: boolean;
  onApply: (selections: AppliedFusionSelection[]) => void;
  onDismiss: () => void;
  onClose?: () => void;
}

type ChangeFilter = "all" | "add" | "supplement" | "conflict";

interface ItemState {
  checked: boolean;
  mode: FusionScalarMode;
  editedValue: string;
  editing: boolean;
  selectedChips: Set<string>;
  evidenceOpen: boolean;
}

function isArraySuggestion(item: SelfSocialFusionSuggestionItem): boolean {
  return (
    item.field === "lifeProfile.interests" ||
    item.field === "lifeProfile.valueHighlights" ||
    item.field === "antiPatterns" ||
    Array.isArray(item.suggestedValue)
  );
}

function toStringArray(v: string | string[]): string[] {
  const raw = Array.isArray(v)
    ? v.map((s) => s.trim()).filter(Boolean)
    : v
        .split(/[,，、\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
  return Array.from(new Set(raw));
}

function isRecommendedItem(item: SelfSocialFusionSuggestionItem): boolean {
  return (
    item.changeType !== "conflict" &&
    item.field !== "antiPatterns" &&
    item.confidence !== "low"
  );
}

function computeMergedScalar(current: string, suggested: string): string {
  const c = current.trim();
  const s = suggested.trim();
  if (!c) return s;
  if (!s) return c;
  if (c.includes(s)) return c;
  if (s.includes(c)) return s;
  const sep = /[。！？!?；;]$/.test(c) ? " " : "；";
  return `${c}${sep}${s}`;
}

function getGroupTitle(field: SelfSocialFusionSuggestionItem["field"]): string {
  if (field.startsWith("lifeProfile.")) return "社交展示面与生活特质";
  if (field.startsWith("corePersona.")) return "底色特征";
  return "油腻雷区";
}

function getGroupOrder(title: string): number {
  if (title === "社交展示面与生活特质") return 0;
  if (title === "底色特征") return 1;
  return 2;
}

function buildInitialItemStates(
  suggestions: SelfSocialFusionSuggestionItem[]
): Record<string, ItemState> {
  const next: Record<string, ItemState> = {};
  suggestions.forEach((item, idx) => {
    const key = `${item.field}__${idx}`;
    const isArray = isArraySuggestion(item);
    const currentArr = toStringArray(item.currentValue);
    const currentSet = new Set(currentArr);
    const suggestedArr = toStringArray(item.suggestedValue);
    const newChips = suggestedArr.filter((c) => !currentSet.has(c));

    const isLow = item.confidence === "low";
    const isAnti = item.field === "antiPatterns";
    let defaultChecked = false;
    if (!isLow && !isAnti) {
      if (item.changeType === "add" || item.changeType === "supplement") {
        defaultChecked = true;
      }
    }

    const scalarText = Array.isArray(item.suggestedValue)
      ? item.suggestedValue.join("、")
      : item.suggestedValue;

    next[key] = {
      checked: defaultChecked,
      mode: item.changeType === "supplement" ? "merge" : "replace",
      editedValue: scalarText,
      editing: false,
      selectedChips: new Set(
        isArray && defaultChecked ? newChips : []
      ),
      evidenceOpen: false,
    };
  });
  return next;
}

export function SelfFusionReviewPanel({
  snapshot,
  draft,
  applying = false,
  onApply,
  onDismiss,
  onClose,
}: SelfFusionReviewPanelProps) {
  const [filter, setFilter] = useState<ChangeFilter>("all");
  const [states, setStates] = useState<Record<string, ItemState>>(() =>
    buildInitialItemStates(draft.suggestions)
  );

  useEffect(() => {
    setFilter("all");
    setStates(buildInitialItemStates(draft.suggestions));
  }, [snapshot.id, draft.generatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const deepDiveCount = useMemo(() => {
    let count = 0;
    for (const key of ALL_SOCIAL_SECTION_KEYS) {
      count += (snapshot.sections[key]?.items || []).filter(
        (it) => it.media?.selectedForDeepDive
      ).length;
    }
    return count;
  }, [snapshot]);

  const counts = useMemo(() => {
    let add = 0;
    let supplement = 0;
    let conflict = 0;
    for (const item of draft.suggestions) {
      if (item.changeType === "add") add += 1;
      else if (item.changeType === "supplement") supplement += 1;
      else conflict += 1;
    }
    return { add, supplement, conflict };
  }, [draft.suggestions]);

  const selectedCount = useMemo(() => {
    let count = 0;
    draft.suggestions.forEach((item, idx) => {
      const key = `${item.field}__${idx}`;
      const st = states[key];
      if (!st) return;
      if (isArraySuggestion(item)) {
        if (st.selectedChips.size > 0) count += 1;
      } else if (st.checked && st.editedValue.trim() !== "") {
        count += 1;
      }
    });
    return count;
  }, [draft.suggestions, states]);

  const recommendedCount = useMemo(() => {
    let count = 0;
    draft.suggestions.forEach((item, idx) => {
      if (!isRecommendedItem(item)) return;
      const key = `${item.field}__${idx}`;
      const st = states[key];
      if (!st) return;
      if (isArraySuggestion(item)) {
        const currentSet = new Set(toStringArray(item.currentValue));
        const newChips = toStringArray(item.suggestedValue).filter(
          (c) => !currentSet.has(c)
        );
        if (newChips.length > 0) count += 1;
      } else if (st.editedValue.trim() !== "") {
        count += 1;
      }
    });
    return count;
  }, [draft.suggestions, states]);

  const grouped = useMemo(() => {
    const map = new Map<
      string,
      Array<{ item: SelfSocialFusionSuggestionItem; idx: number; key: string }>
    >();
    draft.suggestions.forEach((item, idx) => {
      if (filter !== "all" && item.changeType !== filter) return;
      const group = getGroupTitle(item.field);
      const list = map.get(group) || [];
      list.push({ item, idx, key: `${item.field}__${idx}` });
      map.set(group, list);
    });
    return Array.from(map.entries()).sort(
      (a, b) => getGroupOrder(a[0]) - getGroupOrder(b[0])
    );
  }, [draft.suggestions, filter]);

  const updateState = (key: string, patch: Partial<ItemState>) => {
    setStates((prev) => {
      const curr = prev[key];
      if (!curr) return prev;
      return { ...prev, [key]: { ...curr, ...patch } };
    });
  };

  const buildSelections = (onlyRecommended = false): AppliedFusionSelection[] => {
    const out: AppliedFusionSelection[] = [];
    draft.suggestions.forEach((item, idx) => {
      const key = `${item.field}__${idx}`;
      const st = states[key];
      if (!st) return;
      if (onlyRecommended && !isRecommendedItem(item)) return;
      if (isArraySuggestion(item)) {
        const currentSet = new Set(toStringArray(item.currentValue));
        const newChips = toStringArray(item.suggestedValue).filter(
          (c) => !currentSet.has(c)
        );
        const picked = onlyRecommended
          ? newChips
          : newChips.filter((c) => st.selectedChips.has(c));
        if (picked.length > 0) {
          out.push({
            item,
            mode: "merge",
            selectedChips: picked,
          });
        }
      } else if (onlyRecommended || st.checked) {
        const val = st.editedValue.trim();
        if (val) {
          out.push({
            item,
            mode: st.mode,
            scalarValue: val,
          });
        }
      }
    });
    return out;
  };

  const toggleChip = (key: string, chip: string) => {
    setStates((prev) => {
      const curr = prev[key];
      if (!curr) return prev;
      const nextSet = new Set(curr.selectedChips);
      if (nextSet.has(chip)) nextSet.delete(chip);
      else nextSet.add(chip);
      return {
        ...prev,
        [key]: {
          ...curr,
          checked: nextSet.size > 0,
          selectedChips: nextSet,
        },
      };
    });
  };

  const changeBadge = (changeType: SelfSocialFusionSuggestionItem["changeType"]) => {
    if (changeType === "add") {
      return (
        <span className="rounded-md border border-emerald-500/25 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
          新增
        </span>
      );
    }
    if (changeType === "supplement") {
      return (
        <span className="rounded-md border border-sky-400/30 bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
          补充
        </span>
      );
    }
    return (
      <span className="rounded-md border border-amber-500/30 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
        冲突
      </span>
    );
  };

  return (
    <div
      id="self-fusion-review"
      className="scroll-mt-6 space-y-4 rounded-2xl border border-indigo-400/30 bg-[#12151e] p-5 shadow-lg shadow-black/20 motion-safe:animate-fade-up"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-400" />
            <h2 className="text-sm font-semibold text-white">
              社媒画像融合建议审阅
            </h2>
            <PlatformBadge platform={snapshot.platform} />
            <span className="text-[11px] text-zinc-500">
              采集于 {formatRelativeTime(snapshot.updatedAt || snapshot.createdAt)}
            </span>
            {deepDiveCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-violet-400/30 bg-violet-500/12 px-1.5 py-0.5 text-[10px] font-medium text-violet-200">
                <ScanEye className="h-2.5 w-2.5 text-violet-300" />
                含 {deepDiveCount} 条视觉深挖
              </span>
            )}
          </div>

          {draft.personaSummaryNote && (
            <p className="rounded-xl border border-white/[0.08] bg-[#0b0d12]/70 px-3 py-2 text-xs leading-relaxed text-zinc-300">
              {draft.personaSummaryNote}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onClose && (
            <button
              type="button"
              disabled={applying}
              onClick={onClose}
              className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
            >
              稍后处理
            </button>
          )}
          <button
            type="button"
            disabled={applying}
            onClick={onDismiss}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-400 transition hover:bg-white/[0.05] hover:text-zinc-200 disabled:opacity-40"
          >
            忽略本次
          </button>
          <button
            type="button"
            disabled={applying || recommendedCount === 0}
            title="仅采纳非冲突、非雷区且非低置信度的推荐项"
            onClick={() => onApply(buildSelections(true))}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-3 py-1.5 text-xs font-medium text-indigo-100 transition hover:bg-indigo-500/30 disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" />
            采纳全部推荐项
          </button>
        </div>
      </div>

      {/* Filter badges */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
        <button
          type="button"
          aria-pressed={filter === "all"}
          onClick={() => setFilter("all")}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
            filter === "all"
              ? "border-indigo-400/45 bg-indigo-500/20 text-indigo-100"
              : "border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200"
          }`}
        >
          全部 ({draft.suggestions.length})
        </button>
        <button
          type="button"
          aria-pressed={filter === "add"}
          onClick={() => setFilter((f) => (f === "add" ? "all" : "add"))}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
            filter === "add"
              ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
              : "border-emerald-500/25 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15"
          }`}
        >
          新增 ({counts.add})
        </button>
        <button
          type="button"
          aria-pressed={filter === "supplement"}
          onClick={() =>
            setFilter((f) => (f === "supplement" ? "all" : "supplement"))
          }
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
            filter === "supplement"
              ? "border-sky-400/50 bg-sky-500/22 text-sky-100"
              : "border-sky-400/25 bg-sky-500/10 text-sky-200 hover:bg-sky-500/15"
          }`}
        >
          补充 ({counts.supplement})
        </button>
        <button
          type="button"
          aria-pressed={filter === "conflict"}
          onClick={() =>
            setFilter((f) => (f === "conflict" ? "all" : "conflict"))
          }
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
            filter === "conflict"
              ? "border-amber-400/50 bg-amber-500/22 text-amber-100"
              : "border-amber-500/25 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15"
          }`}
        >
          冲突 ({counts.conflict})
        </button>
      </div>

      {/* Grouped suggestions */}
      {draft.suggestions.length === 0 ? (
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] px-4 py-8 text-center text-xs text-emerald-200">
          你的社媒表达与现有档案高度一致，暂无需要补充的新项
        </div>
      ) : grouped.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
          当前筛选下没有建议项。
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map(([groupTitle, entries]) => (
            <div key={groupTitle} className="space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {groupTitle}
              </div>

              <div className="space-y-2.5">
                {entries.map(({ item, key }) => {
                  const st = states[key];
                  if (!st) return null;
                  const isArray = isArraySuggestion(item);
                  const currentStr = Array.isArray(item.currentValue)
                    ? item.currentValue.join("、")
                    : item.currentValue;
                  const hasExisting = Boolean(currentStr.trim());
                  const hasEvidence = Boolean(
                    item.reason ||
                      (item.evidenceQuotes && item.evidenceQuotes.length > 0) ||
                      (item.evidenceAssetIds && item.evidenceAssetIds.length > 0)
                  );
                  const mergedPreview =
                    !isArray && hasExisting && st.mode === "merge"
                      ? computeMergedScalar(currentStr, st.editedValue)
                      : null;

                  const currentArr = toStringArray(item.currentValue);
                  const currentSet = new Set(currentArr);
                  const suggestedNewChips = toStringArray(
                    item.suggestedValue
                  ).filter((c) => !currentSet.has(c));

                  return (
                    <div
                      key={key}
                      className={`rounded-xl border p-3.5 text-xs transition ${
                        item.usedVisualDeepDive
                          ? "border-violet-400/30 bg-violet-500/[0.04]"
                          : "border-white/10 bg-[#0b0d12]/70"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {!isArray && (
                            <input
                              type="checkbox"
                              checked={st.checked}
                              onChange={(e) =>
                                updateState(key, { checked: e.target.checked })
                              }
                              aria-label={`采纳 ${item.label}`}
                              className="h-3.5 w-3.5 cursor-pointer rounded border-white/25 bg-[#0b0d12] accent-indigo-400"
                            />
                          )}
                          <span className="font-semibold text-white">
                            {item.label}
                          </span>
                          {changeBadge(item.changeType)}
                          {item.confidence === "low" && (
                            <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-zinc-400">
                              低置信度
                            </span>
                          )}
                          {item.usedVisualDeepDive && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-violet-400/30 bg-violet-500/12 px-1.5 py-0.5 text-[10px] font-medium text-violet-200">
                              <ScanEye className="h-2.5 w-2.5 text-violet-300" />
                              视觉深挖
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {!isArray && hasExisting && (
                            <div
                              role="group"
                              aria-label={`${item.label} 合入方式`}
                              className="inline-flex overflow-hidden rounded-md border border-white/12 bg-[#12151e] text-[10px]"
                            >
                              <button
                                type="button"
                                aria-pressed={st.mode === "replace"}
                                onClick={() =>
                                  updateState(key, {
                                    mode: "replace",
                                    checked: st.editedValue.trim() !== "",
                                  })
                                }
                                className={`px-2 py-0.5 transition ${
                                  st.mode === "replace"
                                    ? "bg-indigo-500/30 text-indigo-100"
                                    : "text-zinc-400 hover:text-zinc-200"
                                }`}
                              >
                                替换
                              </button>
                              <button
                                type="button"
                                aria-pressed={st.mode === "merge"}
                                onClick={() =>
                                  updateState(key, {
                                    mode: "merge",
                                    checked: st.editedValue.trim() !== "",
                                  })
                                }
                                className={`px-2 py-0.5 transition ${
                                  st.mode === "merge"
                                    ? "bg-sky-500/30 text-sky-100"
                                    : "text-zinc-400 hover:text-zinc-200"
                                }`}
                              >
                                并入
                              </button>
                            </div>
                          )}

                          {!isArray && (
                            <button
                              type="button"
                              aria-label={
                                st.editing
                                  ? `完成编辑：${item.label}`
                                  : `编辑建议值：${item.label}`
                              }
                              onClick={() =>
                                updateState(key, { editing: !st.editing })
                              }
                              className="rounded-md border border-white/10 p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
                              title={st.editing ? "完成" : "编辑建议值"}
                            >
                              {st.editing ? (
                                <Check className="h-3 w-3 text-emerald-300" />
                              ) : (
                                <Pencil className="h-3 w-3" />
                              )}
                            </button>
                          )}

                          {hasEvidence && (
                            <button
                              type="button"
                              aria-expanded={st.evidenceOpen}
                              onClick={() =>
                                updateState(key, {
                                  evidenceOpen: !st.evidenceOpen,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-0.5 text-[10px] text-zinc-400 transition hover:text-zinc-200"
                            >
                              查看依据
                              {st.evidenceOpen ? (
                                <ChevronUp className="h-2.5 w-2.5" />
                              ) : (
                                <ChevronDown className="h-2.5 w-2.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Body: Array chips or Scalar comparison */}
                      <div className="mt-2.5 space-y-2">
                        {isArray ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {currentArr.map((c) => (
                              <span
                                key={`cur-${c}`}
                                className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[11px] text-zinc-400"
                              >
                                {c}
                              </span>
                            ))}
                            {suggestedNewChips.map((chip) => {
                              const picked = st.selectedChips.has(chip);
                              return (
                                <button
                                  key={`new-${chip}`}
                                  type="button"
                                  aria-pressed={picked}
                                  onClick={() => toggleChip(key, chip)}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                                    picked
                                      ? "border-emerald-400/55 bg-emerald-500/20 text-emerald-100"
                                      : "border-dashed border-emerald-500/35 bg-transparent text-emerald-300/75 hover:bg-emerald-500/10"
                                  }`}
                                >
                                  <span>{picked ? "✓" : "+"}</span>
                                  <span>{chip}</span>
                                </button>
                              );
                            })}
                            {suggestedNewChips.length === 0 && (
                              <span className="text-[11px] text-zinc-500">
                                建议项均已存在于当前档案中
                              </span>
                            )}
                          </div>
                        ) : (
                          <>
                            {hasExisting && (
                              <div className="text-[11px] text-zinc-500">
                                <span className="mr-1.5">现有：</span>
                                <span className="text-zinc-400">{currentStr}</span>
                              </div>
                            )}

                            {st.editing ? (
                              <textarea
                                rows={2}
                                autoFocus
                                aria-label={`编辑 ${item.label} 的建议值`}
                                value={st.editedValue}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  updateState(key, {
                                    editedValue: nextVal,
                                    checked: nextVal.trim() !== "",
                                  });
                                }}
                                className="w-full rounded-lg border border-indigo-400/40 bg-[#12151e] px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none"
                              />
                            ) : (
                              <div className="text-[11px] leading-relaxed text-zinc-100">
                                <span className="mr-1.5 text-indigo-300">
                                  建议：
                                </span>
                                {st.editedValue}
                              </div>
                            )}

                            {mergedPreview && (
                              <div className="rounded-lg border border-sky-400/20 bg-sky-500/[0.06] px-2.5 py-1.5 text-[11px] leading-relaxed text-sky-100">
                                <span className="mr-1.5 text-sky-300">
                                  并入结果预览：
                                </span>
                                {mergedPreview}
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {/* Expandable evidence */}
                      {st.evidenceOpen && hasEvidence && (
                        <div className="mt-2.5 space-y-2 border-t border-white/[0.08] pt-2.5 text-[11px] text-zinc-400 motion-safe:animate-fade-up">
                          {item.reason && (
                            <div>
                              <span className="text-zinc-500">融合依据：</span>
                              {item.reason}
                            </div>
                          )}
                          {item.evidenceQuotes &&
                            item.evidenceQuotes.length > 0 && (
                              <ul className="list-inside list-disc space-y-0.5 text-zinc-400">
                                {item.evidenceQuotes.map((q, qi) => (
                                  <li key={qi} className="leading-relaxed">
                                    “{q}”
                                  </li>
                                ))}
                              </ul>
                            )}
                          {item.evidenceAssetIds &&
                            item.evidenceAssetIds.length > 0 && (
                              <MediaThumbStrip
                                capturedAssetIds={item.evidenceAssetIds}
                                itemTitle={item.label}
                                max={6}
                                size="xs"
                              />
                            )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sticky Bottom Action Bar */}
      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-400/35 bg-[#12151e]/95 px-4 py-3 shadow-2xl shadow-black/60 backdrop-blur-md">
        <span className="text-xs text-zinc-300">
          已选 <strong className="tabular-nums text-white">{selectedCount}</strong>{" "}
          / <span className="tabular-nums">{draft.suggestions.length}</span> 项 ·
          合入后仍需点『保存档案』才会写入
        </span>
        <button
          type="button"
          disabled={applying || selectedCount === 0}
          onClick={() => onApply(buildSelections(false))}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-400 disabled:opacity-40"
        >
          <Check className="h-3.5 w-3.5" />
          {applying ? "合入中…" : "合入所选到草稿"}
        </button>
      </div>
    </div>
  );
}
