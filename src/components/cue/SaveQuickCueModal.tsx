"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import {
  RELATIONSHIP_STAGES,
  type CoachSimulationOutput,
  type ContactRecord,
  type QuickCueResultData,
  type RelationshipStage,
  type SaveQuickCueResponse,
} from "@/types/domain";
import { Button, Modal, SegmentedControl, type TabItem } from "@/components/ui";
import { getContactAvatarTone, getContactInitial } from "@/components/workbench/types";
import { cn } from "@/lib/cn";

export interface SaveQuickCueChainItemPayload {
  localId: string;
  parentLocalId?: string | null;
  version: number;
  instruction?: string | null;
  outputJson: CoachSimulationOutput;
  createdAt?: number;
}

export interface SaveQuickCueModalProps {
  open: boolean;
  onClose: () => void;
  contacts: ContactRecord[];
  quickCue: QuickCueResultData | null;
  refinementChain?: SaveQuickCueChainItemPayload[];
  activeLocalId?: string | null;
  initialTab?: "existing" | "new";
  onSaved: (res: SaveQuickCueResponse) => Promise<void> | void;
}

const TAB_ITEMS: Array<TabItem<"existing" | "new">> = [
  { value: "existing", label: "归给已有联系人" },
  { value: "new", label: "新建 TA 并保存" },
];

export function SaveQuickCueModal({
  open,
  onClose,
  contacts,
  quickCue,
  refinementChain,
  activeLocalId,
  initialTab,
  onSaved,
}: SaveQuickCueModalProps) {
  const [tab, setTab] = useState<"existing" | "new">("new");
  const [selectedId, setSelectedId] = useState<string>("");
  const [nickname, setNickname] = useState("");
  const [stage, setStage] = useState<RelationshipStage>("initial");
  const [currentGoal, setCurrentGoal] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const nicknameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultTab =
      contacts.length === 0 ? "new" : initialTab ?? "existing";
    setTab(defaultTab);
    setSelectedId(contacts[0]?.id || "");
    setNickname("");
    setStage(quickCue?.stageSnapshot ?? "initial");
    setCurrentGoal(quickCue?.userGoal ?? "");
    setError("");
    setSubmitting(false);
  }, [open, contacts, initialTab, quickCue]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCue || submitting) return;

    if (tab === "existing") {
      if (!selectedId) {
        setError("先选一位联系人");
        return;
      }
    } else if (!nickname.trim()) {
      setError("给 TA 起个昵称或代号吧");
      nicknameRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const target =
        tab === "existing"
          ? { kind: "existing" as const, contactId: selectedId }
          : {
              kind: "new" as const,
              nickname: nickname.trim(),
              relationshipStage: stage,
              currentGoal: currentGoal.trim() || undefined,
            };

      const includeChain =
        quickCue.mode === "coach" &&
        refinementChain &&
        refinementChain.length > 0;

      const res = await apiFetch("/api/quick-cue/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target,
          mode: quickCue.mode,
          stageSnapshot: quickCue.stageSnapshot,
          userGoal: quickCue.userGoal,
          inputContext: quickCue.resolvedInputContext,
          outputJson: quickCue.outputJson,
          ...(includeChain
            ? {
                refinementChain,
                ...(activeLocalId ? { activeLocalId } : {}),
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.contact || !data?.simulation) {
        setError(data?.error || "保存没成功，稍后再试");
        return;
      }
      const savedData = data as SaveQuickCueResponse;
      onClose();
      try {
        await onSaved(savedData);
      } catch {
        // Modal is already closed after server commit succeeded
      }
    } catch {
      setError("网络有点小问题，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      onBeforeClose={() => !submitting}
      title="把这次建议存下来"
      description="存进联系人名下后，下次建议会更懂你们的节奏"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="save-quick-cue-form"
            loading={submitting}
            disabled={!quickCue || submitting || (tab === "existing" && contacts.length === 0)}
          >
            {tab === "new" ? "创建并保存" : "保存过去"}
          </Button>
        </>
      }
    >
      <form id="save-quick-cue-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <SegmentedControl
          ariaLabel="选择保存方式"
          size="sm"
          value={tab}
          onChange={(next) => {
            setTab(next);
            setError("");
          }}
          items={TAB_ITEMS}
          disabled={submitting}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
        />

        {tab === "existing" ? (
          contacts.length === 0 ? (
            <div className="space-y-2 py-4 text-center text-xs text-fg-subtle">
              <p>还没有建过联系人</p>
              <Button
                variant="subtle"
                size="sm"
                onClick={() => setTab("new")}
              >
                去新建 TA
              </Button>
            </div>
          ) : (
            <div className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface/40">
              {contacts.map((c) => {
                const selected = selectedId === c.id;
                const stageLabel =
                  RELATIONSHIP_STAGES.find((s) => s.value === c.relationshipStage)?.label ||
                  c.relationshipStage;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors",
                      selected
                        ? "bg-accent-soft text-fg"
                        : "hover:bg-hover-subtle text-fg-secondary"
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium",
                        getContactAvatarTone(c.id)
                      )}
                      aria-hidden="true"
                    >
                      {getContactInitial(c.nickname)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-fg">
                        {c.nickname}
                      </div>
                      <div className="truncate text-[11px] text-fg-subtle">
                        {stageLabel}
                      </div>
                    </div>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-2 shrink-0 rounded-full border transition-colors",
                        selected
                          ? "border-accent bg-accent"
                          : "border-line-strong bg-transparent"
                      )}
                    />
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="sqc-nickname"
                className="block text-xs font-medium text-fg-secondary"
              >
                怎么称呼 TA
              </label>
              <input
                ref={nicknameRef}
                id="sqc-nickname"
                type="text"
                maxLength={80}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="比如：林夕、咖啡店认识的朋友"
                className="h-9 max-md:h-11 w-full rounded-xl border border-line-strong bg-canvas px-3 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sqc-stage"
                className="block text-xs font-medium text-fg-secondary"
              >
                现在什么关系
              </label>
              <select
                id="sqc-stage"
                value={stage}
                onChange={(e) => setStage(e.target.value as RelationshipStage)}
                className="h-9 max-md:h-11 w-full rounded-xl border border-line-strong bg-canvas px-3 text-[13px] max-md:text-base text-fg focus:border-accent/60 focus:outline-none"
              >
                {RELATIONSHIP_STAGES.map((s) => (
                  <option key={s.value} value={s.value} className="bg-surface text-fg">
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sqc-goal"
                className="flex items-center gap-1.5 text-xs font-medium text-fg-secondary"
              >
                <span>小目标</span>
                <span className="font-normal text-fg-subtle">选填</span>
              </label>
              <input
                id="sqc-goal"
                type="text"
                maxLength={200}
                value={currentGoal}
                onChange={(e) => setCurrentGoal(e.target.value)}
                placeholder="比如：慢慢熟起来、周末约出来喝杯咖啡"
                className="h-9 max-md:h-11 w-full rounded-xl border border-line-strong bg-canvas px-3 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-1.5 text-xs text-danger-fg">
            <AlertCircle
              className="mt-0.5 size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}
