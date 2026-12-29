"use client";

import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import type { RelationDrawerTab } from "@/lib/app-nav";
import type {
  ContactBundle,
  RuntimePlatform,
  SimulationRecord,
  SocialMediaAnalysisSettings,
} from "@/types/domain";
import {
  Drawer,
  SegmentedControl,
  UnderlineTabs,
  type TabItem,
} from "@/components/ui";
import { ContactProfileView } from "@/components/ContactProfileView";
import { ContactMemoryView } from "@/components/ContactMemoryView";
import {
  formatShortDateTime,
  getFeedbackDotClass,
  getFeedbackLabel,
  getSimulationSummary,
  HISTORY_MODE_LABEL,
  type HistoryFilter,
} from "@/components/workbench/types";

export interface RelationDrawerProps {
  open: boolean;
  onClose: () => void;
  activeTab: RelationDrawerTab;
  onTabChange: (tab: RelationDrawerTab) => void;
  bundle: ContactBundle | null;
  activeSimId: string | null;
  onSelectSim: (sim: SimulationRecord) => void;
  deepDivePolicy: SocialMediaAnalysisSettings | null;
  visionConfigured: boolean;
  deepseekConfigured: boolean;
  debugMode: boolean;
  runtimePlatform: RuntimePlatform;
  onRefresh: () => Promise<void>;
  onSelectContact: (contactId: string) => void;
  onSelectSelf: () => void;
  openProposalsSignal: number;
  openSocialCollectorSignal?: number;
  openChatImportSignal?: number;
  onOpenProposals: () => void;
}

const HISTORY_FILTER_ITEMS: Array<TabItem<HistoryFilter>> = [
  { value: "all", label: "全部" },
  { value: "coach", label: "帮我回" },
  { value: "sandbox", label: "发前看看" },
  { value: "postmortem", label: "聊后复盘" },
];

export function RelationDrawer({
  open,
  onClose,
  activeTab,
  onTabChange,
  bundle,
  activeSimId,
  onSelectSim,
  deepDivePolicy,
  visionConfigured,
  deepseekConfigured,
  debugMode,
  runtimePlatform,
  onRefresh,
  onSelectContact,
  onSelectSelf,
  openProposalsSignal,
  openSocialCollectorSignal,
  openChatImportSignal,
  onOpenProposals,
}: RelationDrawerProps) {
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const contactId = bundle?.contact.id ?? null;

  useEffect(() => {
    setHistoryFilter("all");
  }, [contactId]);

  const simulations = bundle?.simulations ?? [];
  const filteredSims = useMemo(() => {
    if (historyFilter === "all") return simulations;
    return simulations.filter((sim) => sim.mode === historyFilter);
  }, [simulations, historyFilter]);

  const tabItems: Array<TabItem<RelationDrawerTab>> = bundle
    ? [
        {
          value: "profile",
          label: "印象",
          dot: bundle.proposals.length > 0 ? "amber" : undefined,
          count:
            bundle.proposals.length > 0 ? bundle.proposals.length : undefined,
        },
        {
          value: "memory",
          label: "记忆",
          count:
            bundle.facts.filter((f) => f.isActive).length +
            bundle.lessons.length +
            bundle.sessions.length,
        },
        {
          value: "history",
          label: "提词记录",
          count: bundle.simulations.length,
        },
      ]
    : [];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={bundle ? `${bundle.contact.nickname} · 档案` : "TA 的档案"}
      description="这里记下的印象和经验，每次提词都会悄悄带上"
      side="right"
      width="lg"
      mobile="sheet"
      flushBody
      keepMounted={Boolean(bundle)}
    >
      {bundle ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas">
          <div className="shrink-0 border-b border-line bg-surface px-4">
            <UnderlineTabs
              ariaLabel="档案分区"
              value={activeTab}
              onChange={onTabChange}
              items={tabItems}
              size="sm"
              className="h-10 gap-5"
            />
          </div>

          <div
            key={`rel-profile-${bundle.contact.id}`}
            className={
              activeTab === "profile"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <ContactProfileView
              isVisible={open && activeTab === "profile"}
              contact={bundle.contact}
              traits={bundle.traits}
              proposals={bundle.proposals}
              socialSnapshots={bundle.socialSnapshots || []}
              deepDivePolicy={deepDivePolicy}
              visionConfigured={visionConfigured}
              deepseekConfigured={deepseekConfigured}
              debugMode={debugMode}
              runtimePlatform={runtimePlatform}
              onRefresh={onRefresh}
              onSelectContact={onSelectContact}
              onSelectSelf={onSelectSelf}
              openProposalsSignal={openProposalsSignal}
              openSocialCollectorSignal={openSocialCollectorSignal}
            />
          </div>

          <div
            key={`rel-memory-${bundle.contact.id}`}
            className={
              activeTab === "memory"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <ContactMemoryView
              isVisible={open && activeTab === "memory"}
              contact={bundle.contact}
              sessions={bundle.sessions}
              facts={bundle.facts}
              lessons={bundle.lessons}
              visionConfigured={visionConfigured}
              deepseekConfigured={deepseekConfigured}
              onRefresh={onRefresh}
              onOpenProposals={onOpenProposals}
              openChatImportSignal={openChatImportSignal}
            />
          </div>

          <div
            className={
              activeTab === "history"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <div className="shrink-0 border-b border-line px-4 py-3">
              <SegmentedControl
                ariaLabel="筛选提词记录"
                size="sm"
                value={historyFilter}
                onChange={setHistoryFilter}
                items={HISTORY_FILTER_ITEMS}
                className="w-full [&>button]:flex-1 [&>button]:justify-center"
              />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 max-md:pb-safe">
              {filteredSims.length === 0 ? (
                <p className="py-12 text-center text-xs text-fg-subtle">
                  {simulations.length === 0 ? "还没和 TA 跑过提词" : "这一类暂时没有记录"}
                </p>
              ) : (
                <div className="divide-y divide-line">
                  {filteredSims.map((sim) => {
                    const selected = sim.id === activeSimId;
                    return (
                      <button
                        key={sim.id}
                        type="button"
                        onClick={() => {
                          onSelectSim(sim);
                          onClose();
                        }}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                          selected
                            ? "bg-accent-soft text-fg"
                            : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
                        )}
                      >
                        <span className="shrink-0 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11px] text-fg-secondary">
                          {HISTORY_MODE_LABEL[sim.mode]}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px]">
                          {getSimulationSummary(sim)}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-fg-subtle">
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
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}
