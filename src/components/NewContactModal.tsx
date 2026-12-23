"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { RELATIONSHIP_STAGES, type ContactRecord, type RelationshipStage } from "@/types/domain";
import { Button, Modal } from "./ui";

export interface NewContactModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (contact: ContactRecord) => Promise<void> | void;
}

export function NewContactModal({ open, onClose, onCreated }: NewContactModalProps) {
  const [nickname, setNickname] = useState("");
  const [stage, setStage] = useState<RelationshipStage>("initial");
  const [goal, setGoal] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setNickname("");
      setStage("initial");
      setGoal("");
      setError("");
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nickname.trim();
    if (!trimmed) {
      setError("还没填昵称或备注哦");
      inputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await apiFetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nickname: trimmed,
          relationshipStage: stage,
          currentGoal: goal.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.contact) {
        setError(data.error || "添加没成功，再试一次");
        return;
      }
      await onCreated(data.contact as ContactRecord);
      onClose();
    } catch {
      setError("连不上服务，再试一次");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      onBeforeClose={() => !submitting}
      title="添加一位常聊的人"
      size="sm"
      initialFocusRef={inputRef}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button
            type="submit"
            form="new-contact-form"
            variant="primary"
            loading={submitting}
          >
            添加
          </Button>
        </>
      }
    >
      <form id="new-contact-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="new-contact-nickname" className="block text-xs text-fg-muted">
            怎么称呼 TA
          </label>
          <input
            ref={inputRef}
            id="new-contact-nickname"
            value={nickname}
            onChange={(e) => {
              setNickname(e.target.value);
              if (error) setError("");
            }}
            placeholder="昵称或备注，比如：林夕"
            className="h-9 max-md:h-11 w-full rounded-md border border-line bg-surface-2 px-3 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="new-contact-stage" className="block text-xs text-fg-muted">
            你们现在的关系
          </label>
          <select
            id="new-contact-stage"
            value={stage}
            onChange={(e) => setStage(e.target.value as RelationshipStage)}
            className="h-9 max-md:h-11 w-full rounded-md border border-line bg-surface-2 px-3 text-[13px] max-md:text-base text-fg focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
          >
            {RELATIONSHIP_STAGES.map((s) => (
              <option key={s.value} value={s.value} className="bg-surface text-fg">
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="new-contact-goal" className="block text-xs text-fg-muted">
            近期想聊成什么样（选填）
          </label>
          <input
            id="new-contact-goal"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="例如：自然破冰、约周末喝咖啡"
            className="h-9 max-md:h-11 w-full rounded-md border border-line bg-surface-2 px-3 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
          />
        </div>

        {error && <p className="text-xs text-danger-fg">{error}</p>}
      </form>
    </Modal>
  );
}
