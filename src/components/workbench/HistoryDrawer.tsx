"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { Drawer, SegmentedControl, type TabItem } from "@/components/ui";
import type { SimulationRecord } from "@/types/domain";
import {
  formatShortDateTime,
  getFeedbackDotClass,
  getFeedbackLabel,
  getSimulationSummary,
  HISTORY_MODE_LABEL,
  type HistoryFilter,
} from "./types";

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  simulations: SimulationRecord[];
  activeSimId: string | null;
  onSelect: (sim: SimulationRecord) => void;
}

const FILTER_ITEMS: Array<TabItem<HistoryFilter>> = [
  { value: "all", label: "全部" },
  { value: "coach", label: "想怎么回" },
  { value: "sandbox", label: "测草稿" },
  { value: "postmortem", label: "复盘" },
];

export function HistoryDrawer({
  open,
  onClose,
  simulations,
  activeSimId,
  onSelect,
}: HistoryDrawerProps) {
  const [filter, setFilter] = useState<HistoryFilter>("all");

  const filtered = useMemo(() => {
    if (filter === "all") return simulations;
    return simulations.filter((sim) => sim.mode === filter);
  }, [simulations, filter]);

  return (
    <Drawer open={open} onClose={onClose} width="md" title="参谋记录">
      <div className="space-y-3">
        <SegmentedControl
          ariaLabel="筛选记录类型"
          size="sm"
          value={filter}
          onChange={setFilter}
          items={FILTER_ITEMS}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
        />

        {filtered.length === 0 ? (
          <p className="py-10 text-center text-xs text-zinc-600">暂无对应记录</p>
        ) : (
          <div className="divide-y divide-line">
            {filtered.map((sim) => {
              const selected = sim.id === activeSimId;
              return (
                <button
                  key={sim.id}
                  type="button"
                  onClick={() => {
                    onSelect(sim);
                    onClose();
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-2 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                    selected
                      ? "bg-white/[0.06] text-zinc-100"
                      : "text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                  )}
                >
                  <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-zinc-300">
                    {HISTORY_MODE_LABEL[sim.mode]}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px]">
                    {getSimulationSummary(sim)}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-zinc-500">
                    {sim.userFeedback && (
                      <span
                        title={getFeedbackLabel(sim.userFeedback, sim.mode)}
                        aria-label={getFeedbackLabel(sim.userFeedback, sim.mode)}
                        className={cn(
                          "size-1.5 rounded-full",
                          getFeedbackDotClass(sim.userFeedback, sim.mode)
                        )}
                      />
                    )}
                    {formatShortDateTime(sim.createdAt)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Drawer>
  );
}
