"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  ScanEye,
} from "lucide-react";
import { cn } from "@/lib/cn";
import {
  ALL_SOCIAL_SECTION_KEYS,
  type SelfSocialFusionDraft,
  type SelfSocialFusionSuggestionItem,
  type SocialSnapshotRecord,
} from "@/types/domain";
import { MediaThumbStrip } from "./social-deepdive-ui";
import { formatRelativeTime, PlatformBadge } from "./social-ui";
import { AiDisclaimer, Button, UnderlineTabs } from "./ui";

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
  if (field.startsWith("lifeProfile.")) return "公开形象";
  if (field.startsWith("corePersona.")) return "性格底色";
  return "绝对不说的话";
}

function getGroupOrder(title: string): number {
  if (title === "公开形象") return 0;
  if (title === "性格底色") return 1;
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
      selectedChips: new Set(isArray && defaultChecked ? newChips : []),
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
        <span className="rounded border border-success-border bg-success-bg px-1.5 py-0.5 text-[10px] font-medium text-success-fg">
          新增
        </span>
      );
    }
    if (changeType === "supplement") {
      return (
        <span className="rounded border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent-fg">
          补充
        </span>
      );
    }
    return (
      <span className="rounded border border-warning-border bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning-fg">
        冲突
      </span>
    );
  };

  return (
    <div id="self-fusion-review" className="flex min-h-full flex-col">
      {/* Header summary & quick actions */}
      <div className="space-y-3 border-b border-line pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <PlatformBadge platform={snapshot.platform} />
            <span className="text-[11px] tabular-nums text-fg-subtle">
              整理于 {formatRelativeTime(snapshot.updatedAt || snapshot.createdAt)}
            </span>
            {deepDiveCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] tabular-nums text-fg-secondary">
                <ScanEye className="size-3 text-fg-muted" strokeWidth={1.75} aria-hidden="true" />
                含 {deepDiveCount} 条已读懂作品配图
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onClose && (
              <Button
                variant="ghost"
                size="sm"
                disabled={applying}
                onClick={onClose}
              >
                暂存
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={applying}
              onClick={onDismiss}
            >
              忽略本次
            </Button>
            <Button
              variant="subtle"
              size="sm"
              icon={Check}
              disabled={applying || recommendedCount === 0}
              title="仅采纳无冲突、非「绝对不说的话」且非待验证的推荐项"
              onClick={() => onApply(buildSelections(true))}
            >
              采纳推荐
            </Button>
          </div>
        </div>

        {draft.personaSummaryNote && (
          <p className="border-l-2 border-accent/40 pl-3 text-xs leading-relaxed text-fg-secondary">
            {draft.personaSummaryNote}
          </p>
        )}
      </div>

      {/* Filter tabs */}
      <div className="border-b border-line">
        <UnderlineTabs<ChangeFilter>
          value={filter}
          onChange={setFilter}
          ariaLabel="筛选合并建议"
          size="sm"
          items={[
            { value: "all", label: "全部", count: draft.suggestions.length },
            { value: "add", label: "新增", count: counts.add },
            { value: "supplement", label: "补充", count: counts.supplement },
            { value: "conflict", label: "冲突", count: counts.conflict },
          ]}
        />
      </div>

      {/* Grouped suggestions */}
      <div className="flex-1 py-4">
        {draft.suggestions.length === 0 ? (
          <div className="py-10 text-center text-xs text-fg-muted">
            你的主页风格和现在的一致，暂无需要合并的新项。
          </div>
        ) : grouped.length === 0 ? (
          <div className="py-10 text-center text-xs text-fg-subtle">
            当前筛选下没有建议项。
          </div>
        ) : (
          <div className="space-y-6">
            {grouped.map(([groupTitle, entries]) => (
              <div key={groupTitle}>
                <div className="border-b border-line pb-1.5 text-[11px] font-medium text-fg-subtle">
                  {groupTitle}
                </div>

                <div className="divide-y divide-line">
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
                      <div key={key} className="py-3.5 text-xs">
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
                                className="size-3.5 cursor-pointer rounded border-line-strong bg-surface-2 accent-accent"
                              />
                            )}
                            <span className="font-medium text-fg">
                              {item.label}
                            </span>
                            {changeBadge(item.changeType)}
                            {item.confidence === "low" && (
                              <span className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-muted">
                                待验证
                              </span>
                            )}
                            {item.usedVisualDeepDive && (
                              <span className="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-secondary">
                                <ScanEye
                                  className="size-2.5 text-fg-muted"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                读懂作品配图
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {!isArray && hasExisting && (
                              <div
                                role="group"
                                aria-label={`${item.label} 合并方式`}
                                className="inline-flex overflow-hidden rounded-md border border-line bg-surface-2 text-[11px]"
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
                                  className={cn(
                                    "px-2 py-0.5 transition-colors",
                                    st.mode === "replace"
                                      ? "bg-hover-strong text-fg"
                                      : "text-fg-subtle hover:text-fg-secondary"
                                  )}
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
                                  className={cn(
                                    "px-2 py-0.5 transition-colors",
                                    st.mode === "merge"
                                      ? "bg-accent/20 text-accent-fg"
                                      : "text-fg-subtle hover:text-fg-secondary"
                                  )}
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
                                className="inline-flex size-6 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-hover hover:text-fg"
                                title={st.editing ? "完成" : "编辑建议值"}
                              >
                                {st.editing ? (
                                  <Check
                                    className="size-3.5 text-success-fg"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Pencil
                                    className="size-3.5"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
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
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-fg-muted transition-colors hover:bg-hover hover:text-fg-secondary"
                              >
                                依据
                                {st.evidenceOpen ? (
                                  <ChevronUp
                                    className="size-3"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ChevronDown
                                    className="size-3"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Body */}
                        <div className="mt-2.5 space-y-2 pl-0.5">
                          {isArray ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {currentArr.map((c) => (
                                <span
                                  key={`cur-${c}`}
                                  className="rounded-md border border-line bg-surface-2/60 px-2 py-0.5 text-[11px] text-fg-muted"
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
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
                                      picked
                                        ? "border-accent/50 bg-accent/15 text-accent-fg"
                                        : "border-dashed border-line-strong bg-transparent text-fg-muted hover:border-accent/40 hover:text-fg-secondary"
                                    )}
                                  >
                                    {picked ? (
                                      <Check
                                        className="size-3"
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Plus
                                        className="size-3"
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span>{chip}</span>
                                  </button>
                                );
                              })}
                              {suggestedNewChips.length === 0 && (
                                <span className="text-[11px] text-fg-subtle">
                                  这些内容已经在你的风格里了
                                </span>
                              )}
                            </div>
                          ) : (
                            <>
                              {hasExisting && (
                                <div className="text-xs text-fg-subtle">
                                  <span className="mr-1.5">现有：</span>
                                  <span className="text-fg-muted">{currentStr}</span>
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
                                  className="w-full rounded-md border border-accent/50 bg-surface-2 px-2.5 py-1.5 text-xs max-md:text-base text-fg focus:outline-none"
                                />
                              ) : (
                                <div className="text-xs leading-relaxed text-fg">
                                  <span className="mr-1.5 text-accent-fg">建议：</span>
                                  {st.editedValue}
                                </div>
                              )}

                              {mergedPreview && (
                                <div className="border-l-2 border-accent/40 bg-accent/[0.04] px-2.5 py-1.5 text-xs leading-relaxed text-fg-secondary">
                                  <span className="mr-1.5 text-accent-fg">并入预览：</span>
                                  {mergedPreview}
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        {/* Expandable evidence */}
                        {st.evidenceOpen && hasEvidence && (
                          <div className="mt-2.5 space-y-2 border-t border-line pt-2.5 text-[11px] text-fg-muted motion-safe:animate-fade-up">
                            {item.reason && (
                              <div>
                                <span className="text-fg-subtle">依据：</span>
                                {item.reason}
                              </div>
                            )}
                            {item.evidenceQuotes &&
                              item.evidenceQuotes.length > 0 && (
                                <ul className="list-inside list-disc space-y-0.5 text-fg-muted">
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
      </div>

      <AiDisclaimer variant="profile" className="px-0.5 pb-1" />

      {/* Sticky Bottom Action Bar */}
      <div className="sticky -bottom-4 -mx-4 mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <span className="text-xs text-fg-muted">
          已选{" "}
          <span className="font-medium tabular-nums text-fg">
            {selectedCount}
          </span>{" "}
          / <span className="tabular-nums">{draft.suggestions.length}</span> 项 ·
          合并后记得点「保存」
        </span>
        <Button
          variant="primary"
          size="sm"
          icon={Check}
          loading={applying}
          disabled={applying || selectedCount === 0}
          onClick={() => onApply(buildSelections(false))}
        >
          {applying ? "合并中…" : "合并到我的风格"}
        </Button>
      </div>
    </div>
  );
}
