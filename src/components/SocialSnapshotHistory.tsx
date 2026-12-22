"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  History,
  RefreshCw,
  ScanEye,
  Wand2,
} from "lucide-react";
import { SOCIAL_PLATFORM_META } from "@/lib/social/url-client";
import {
  ALL_SOCIAL_SECTION_KEYS,
  type SocialSectionItem,
  type SocialSectionKey,
  type SocialSnapshotRecord,
} from "@/types/domain";
import { ColdStartResultPanel } from "./ColdStartResultPanel";
import { MediaThumbStrip } from "./social-deepdive-ui";
import { formatRelativeTime, PlatformBadge } from "./social-ui";

interface SocialSnapshotHistoryProps {
  contactId: string;
  ownerType?: "contact" | "self";
  snapshots: SocialSnapshotRecord[];
  isPreviewOpen: boolean;
  onViewSnapshot: (snapshot: SocialSnapshotRecord) => void;
  onRebuildSnapshot: (
    snapshot: SocialSnapshotRecord,
    replaceExisting: boolean
  ) => void;
  onRecollectUrl: (url: string) => void;
  onOpenSelfFusion?: (snapshot: SocialSnapshotRecord) => void;
  rebuildingSnapshotId?: string | null;
}

function summarizeSections(snapshot: SocialSnapshotRecord): string {
  const meta = SOCIAL_PLATFORM_META[snapshot.platform];
  const visibleKeys = ALL_SOCIAL_SECTION_KEYS.filter(
    (key) => !meta.sections[key].hidden
  );
  const parts: string[] = [];
  for (const key of visibleKeys) {
    const count = snapshot.sections[key]?.items?.length || 0;
    if (count > 0) {
      parts.push(`${meta.sections[key].label} ${count}`);
    }
  }
  return parts.length > 0 ? parts.join(" · ") : "仅主页资料";
}

function getDeepDiveStats(snapshot: SocialSnapshotRecord): {
  deepDiveItems: Array<{ sectionKey: SocialSectionKey; item: SocialSectionItem }>;
  degradedCount: number;
} {
  const deepDiveItems: Array<{
    sectionKey: SocialSectionKey;
    item: SocialSectionItem;
  }> = [];
  let degradedCount = 0;
  for (const key of ALL_SOCIAL_SECTION_KEYS) {
    const items = snapshot.sections[key]?.items || [];
    for (const item of items) {
      if (item.media?.selectedForDeepDive) {
        deepDiveItems.push({ sectionKey: key, item });
        if (item.media.captureStatus === "degraded_cover_only") {
          degradedCount += 1;
        }
      }
    }
  }
  return { deepDiveItems, degradedCount };
}

export function SocialSnapshotHistory({
  contactId,
  ownerType = "contact",
  snapshots,
  isPreviewOpen,
  onViewSnapshot,
  onRebuildSnapshot,
  onRecollectUrl,
  onOpenSelfFusion,
  rebuildingSnapshotId,
}: SocialSnapshotHistoryProps) {
  const isSelf = ownerType === "self";
  const shouldDefaultOpen =
    snapshots.length > 0 && snapshots[0].status !== "built" && !isPreviewOpen;

  const [panelOpen, setPanelOpen] = useState(shouldDefaultOpen);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [replaceMap, setReplaceMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setPanelOpen(
      snapshots.length > 0 && snapshots[0].status !== "built" && !isPreviewOpen
    );
    setExpandedRowId(null);
  }, [contactId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (snapshots.length === 0) return null;

  return (
    <div className="border-t border-line pt-3">
      <button
        type="button"
        aria-expanded={panelOpen}
        onClick={() => setPanelOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs text-zinc-400 transition-colors hover:bg-white/[0.03] hover:text-zinc-200"
      >
        <span className="inline-flex items-center gap-2 font-medium tabular-nums">
          <History className="h-3.5 w-3.5 text-zinc-500" strokeWidth={1.75} />
          历史采集记录（{snapshots.length}）
        </span>
        {panelOpen ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500" strokeWidth={1.75} />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500" strokeWidth={1.75} />
        )}
      </button>

      {panelOpen && (
        <div className="mt-2 space-y-2 motion-safe:animate-fade-up">
          {snapshots.map((snap) => {
            const isExpanded = expandedRowId === snap.id;
            const isBuilt = snap.status === "built";
            const replaceExisting = replaceMap[snap.id] ?? isBuilt;
            const isRebuilding = rebuildingSnapshotId === snap.id;
            const anyRebuilding = Boolean(rebuildingSnapshotId);
            const displayName =
              snap.profile.nickname || snap.profile.handle || "未识别昵称";
            const { deepDiveItems, degradedCount } = getDeepDiveStats(snap);
            const hasExpandableDetail = Boolean(
              snap.summary ||
                deepDiveItems.some(
                  ({ item: it }) =>
                    (it.media?.capturedMedia?.length ?? 0) > 0 ||
                    (it.media?.capturedAssetIds?.length ?? 0) > 0
                )
            );
            const selfFusion = snap.summary?.selfFusion;

            return (
              <div
                key={snap.id}
                className="overflow-hidden rounded-lg border border-line bg-surface-2/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                  <button
                    type="button"
                    disabled={!hasExpandableDetail}
                    aria-expanded={hasExpandableDetail ? isExpanded : undefined}
                    onClick={() => {
                      if (!hasExpandableDetail) return;
                      setExpandedRowId((prev) => (prev === snap.id ? null : snap.id));
                    }}
                    className={`flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left ${
                      hasExpandableDetail ? "cursor-pointer" : "cursor-default"
                    }`}
                  >
                    {hasExpandableDetail ? (
                      isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
                      )
                    ) : (
                      <span className="w-3.5 shrink-0" />
                    )}
                    <PlatformBadge platform={snap.platform} />
                    <span className="truncate font-medium text-zinc-100">
                      {displayName}
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {summarizeSections(snap)}
                    </span>
                    {deepDiveItems.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-accent-strong">
                        <ScanEye className="h-2.5 w-2.5 text-accent" strokeWidth={1.75} />
                        深挖 {deepDiveItems.length}
                        {degradedCount > 0 && (
                          <span className="text-amber-200">
                            · {degradedCount} 仅封面
                          </span>
                        )}
                      </span>
                    )}
                    <span className="text-[11px] text-zinc-600">
                      {formatRelativeTime(snap.updatedAt || snap.createdAt)}
                    </span>

                    {isSelf && selfFusion ? (
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                          selfFusion.status === "merged"
                            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                            : selfFusion.status === "dismissed"
                              ? "border-line bg-white/[0.04] text-zinc-400"
                              : "border-accent/35 bg-accent/10 text-accent-strong"
                        }`}
                      >
                        {selfFusion.status === "merged"
                          ? `已合入 ${selfFusion.mergedCount ?? 0} 项`
                          : selfFusion.status === "dismissed"
                            ? "已忽略"
                            : "待审阅"}
                      </span>
                    ) : (
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                          isBuilt
                            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                            : "border-white/10 bg-white/[0.04] text-zinc-400"
                        }`}
                      >
                        {isBuilt ? "已建档" : "仅采集"}
                      </span>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isSelf && isBuilt && (
                      <label
                        className="mr-1 inline-flex cursor-pointer items-center gap-1 text-[10px] text-zinc-500"
                        title="重新生成时是否替换此快照先前的待验证假设"
                      >
                        <input
                          type="checkbox"
                          checked={replaceExisting}
                          onChange={(e) =>
                            setReplaceMap((prev) => ({
                              ...prev,
                              [snap.id]: e.target.checked,
                            }))
                          }
                          className="h-3 w-3 rounded border-line-strong bg-surface-2 accent-amber-400"
                        />
                        <span>替换旧假设</span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => onViewSnapshot(snap)}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-white/[0.03] px-2 py-1 text-[11px] text-zinc-300 transition-colors hover:border-accent/45 hover:text-white"
                    >
                      <Eye className="h-3 w-3" strokeWidth={1.75} />
                      查看采集内容
                    </button>
                    <button
                      type="button"
                      disabled={anyRebuilding}
                      onClick={() => onRebuildSnapshot(snap, replaceExisting)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors disabled:opacity-45 ${
                        isSelf
                          ? "border-accent/35 bg-accent/10 text-accent-strong hover:bg-accent/20"
                          : "border-amber-500/25 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                      }`}
                    >
                      <Wand2 className="h-3 w-3" strokeWidth={1.75} />
                      {isRebuilding
                        ? "生成中…"
                        : isSelf
                          ? "重新生成融合建议"
                          : "重新生成"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onRecollectUrl(snap.resolvedUrl || snap.sourceUrl)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-white/[0.03] px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:border-line-strong hover:text-zinc-100"
                    >
                      <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                      填入此链接
                    </button>
                  </div>
                </div>

                {isExpanded && hasExpandableDetail && (
                  <div className="space-y-3 border-t border-line bg-surface/60 p-3">
                    {deepDiveItems.some(
                      ({ item: it }) =>
                        (it.media?.capturedMedia?.length ?? 0) > 0 ||
                        (it.media?.capturedAssetIds?.length ?? 0) > 0
                    ) && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium tabular-nums text-accent-strong">
                          <ScanEye className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                          视觉深挖作品（{deepDiveItems.length}）
                        </div>
                        <div className="flex gap-2.5 overflow-x-auto pb-1">
                          {deepDiveItems.map((entry) => {
                            const it = entry.item;
                            const insight = snap.visualInsights?.[it.id]?.insight;
                            return (
                              <div
                                key={`${entry.sectionKey}:${it.id}`}
                                className="shrink-0 space-y-1 rounded-md border border-accent/25 bg-surface-2/60 p-2"
                              >
                                <MediaThumbStrip
                                  capturedMedia={it.media?.capturedMedia}
                                  capturedAssetIds={it.media?.capturedAssetIds}
                                  itemTitle={it.title || it.text}
                                  visualSummary={insight?.visualSummary}
                                  max={2}
                                  size="xs"
                                />
                                <div className="max-w-[100px] truncate text-[10px] text-zinc-400">
                                  {it.title || it.text || "无标题"}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {isSelf && selfFusion ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/30 bg-accent/[0.06] px-3 py-2 text-[11px]">
                        <div className="min-w-0 flex-1 space-y-0.5 text-zinc-300">
                          <div className="font-medium tabular-nums text-accent-strong">
                            融合建议共 {selfFusion.suggestions.length} 项
                            {selfFusion.status === "merged"
                              ? ` · 已合入 ${selfFusion.mergedCount ?? 0} 项`
                              : selfFusion.status === "dismissed"
                                ? " · 已忽略"
                                : " · 待审阅"}
                          </div>
                          {selfFusion.personaSummaryNote && (
                            <p className="line-clamp-2 text-zinc-400">
                              {selfFusion.personaSummaryNote}
                            </p>
                          )}
                        </div>
                        {onOpenSelfFusion && (
                          <button
                            type="button"
                            onClick={() => onOpenSelfFusion(snap)}
                            className="shrink-0 rounded-md border border-accent/40 bg-accent/15 px-2.5 py-1 font-medium text-accent-strong transition-colors hover:bg-accent/25"
                          >
                            查看融合建议
                          </button>
                        )}
                      </div>
                    ) : (
                      snap.summary && (
                        <>
                          {snap.summary.supplementaryNote && (
                            <div className="text-[11px] text-zinc-400">
                              建档备注：{snap.summary.supplementaryNote}
                            </div>
                          )}
                          <ColdStartResultPanel
                            personaCautionNote={snap.summary.personaCautionNote}
                            suggestedIcebreakers={snap.summary.suggestedIcebreakers}
                            compact
                          />
                        </>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
