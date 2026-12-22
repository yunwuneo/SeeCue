"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  History,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { SOCIAL_PLATFORM_META } from "@/lib/social/url-client";
import {
  ALL_SOCIAL_SECTION_KEYS,
  type SocialSnapshotRecord,
} from "@/types/domain";
import { ColdStartResultPanel } from "./ColdStartResultPanel";
import { formatRelativeTime, PlatformBadge } from "./social-ui";

interface SocialSnapshotHistoryProps {
  contactId: string;
  snapshots: SocialSnapshotRecord[];
  isPreviewOpen: boolean;
  onViewSnapshot: (snapshot: SocialSnapshotRecord) => void;
  onRebuildSnapshot: (
    snapshot: SocialSnapshotRecord,
    replaceExisting: boolean
  ) => void;
  onRecollectUrl: (url: string) => void;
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

export function SocialSnapshotHistory({
  contactId,
  snapshots,
  isPreviewOpen,
  onViewSnapshot,
  onRebuildSnapshot,
  onRecollectUrl,
  rebuildingSnapshotId,
}: SocialSnapshotHistoryProps) {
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
    <div className="border-t border-white/10 pt-3">
      <button
        type="button"
        aria-expanded={panelOpen}
        onClick={() => setPanelOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs text-zinc-400 transition hover:bg-white/[0.03] hover:text-zinc-200"
      >
        <span className="inline-flex items-center gap-2 font-medium">
          <History className="h-3.5 w-3.5 text-zinc-500" />
          历史采集记录（{snapshots.length}）
        </span>
        {panelOpen ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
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

            return (
              <div
                key={snap.id}
                className="overflow-hidden rounded-xl border border-white/10 bg-[#0b0d12]/70"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                  <button
                    type="button"
                    aria-expanded={snap.summary ? isExpanded : undefined}
                    onClick={() =>
                      setExpandedRowId((prev) => (prev === snap.id ? null : snap.id))
                    }
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                  >
                    {snap.summary ? (
                      isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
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
                    <span className="text-[11px] text-zinc-600">
                      {formatRelativeTime(snap.updatedAt || snap.createdAt)}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                        isBuilt
                          ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                          : "border-white/10 bg-white/[0.04] text-zinc-400"
                      }`}
                    >
                      {isBuilt ? "已建档" : "仅采集"}
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isBuilt && (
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
                          className="h-3 w-3 rounded border-white/20 bg-[#0b0d12] accent-amber-400"
                        />
                        <span>替换旧假设</span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => onViewSnapshot(snap)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-zinc-300 transition hover:border-indigo-400/40 hover:text-white"
                    >
                      <Eye className="h-3 w-3" />
                      查看采集内容
                    </button>
                    <button
                      type="button"
                      disabled={anyRebuilding}
                      onClick={() => onRebuildSnapshot(snap, replaceExisting)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-45"
                    >
                      <Sparkles className="h-3 w-3" />
                      {isRebuilding ? "生成中…" : "重新生成"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onRecollectUrl(snap.resolvedUrl || snap.sourceUrl)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-zinc-400 transition hover:border-white/25 hover:text-zinc-100"
                    >
                      <RefreshCw className="h-3 w-3" />
                      填入此链接
                    </button>
                  </div>
                </div>

                {isExpanded && snap.summary && (
                  <div className="border-t border-white/8 bg-[#12151e]/60 p-3">
                    {snap.summary.supplementaryNote && (
                      <div className="mb-2.5 text-[11px] text-zinc-400">
                        建档备注：{snap.summary.supplementaryNote}
                      </div>
                    )}
                    <ColdStartResultPanel
                      personaCautionNote={snap.summary.personaCautionNote}
                      suggestedIcebreakers={snap.summary.suggestedIcebreakers}
                      compact
                    />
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
