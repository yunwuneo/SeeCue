"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import {
  RELATIONSHIP_STAGES,
  type ContactRecord,
  type RelationshipStage,
} from "@/types/domain";
import { Button, Modal } from "@/components/ui";

export interface EditContactModalProps {
  open: boolean;
  contact: ContactRecord | null;
  onClose: () => void;
  onSaved: (contact: ContactRecord) => Promise<void> | void;
}

export function EditContactModal({
  open,
  contact,
  onClose,
  onSaved,
}: EditContactModalProps) {
  const [nickname, setNickname] = useState("");
  const [stage, setStage] = useState<RelationshipStage>("initial");
  const [goal, setGoal] = useState("");
  const [summaryNote, setSummaryNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open && contact) {
      setNickname(contact.nickname);
      setStage(contact.relationshipStage);
      setGoal(contact.currentGoal ?? "");
      setSummaryNote(contact.summaryNote ?? "");
      setError("");
    }
  }, [open, contact]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !contact) return;
    const trimmed = nickname.trim();
    if (!trimmed) {
      setError("还没填昵称或备注哦");
      inputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await apiFetch(`/api/contacts/${contact.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nickname: trimmed,
          relationshipStage: stage,
          currentGoal: goal.trim() || null,
          summaryNote: summaryNote.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.contact) {
        setError(data.error || "保存没成功，再试一次");
        return;
      }
      const updated = data.contact as ContactRecord;
      onClose();
      void Promise.resolve(onSaved(updated)).catch(() => {});
    } catch {
      setError("连不上服务，再试一次");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open && Boolean(contact)}
      onClose={onClose}
      onBeforeClose={() => !submitting}
      title="编辑联系人资料"
      size="sm"
      initialFocusRef={inputRef}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button
            type="submit"
            form="edit-contact-form"
            variant="primary"
            loading={submitting}
          >
            保存
          </Button>
        </>
      }
    >
      <form id="edit-contact-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="edit-contact-nickname" className="block text-xs text-fg-muted">
            怎么称呼 TA
          </label>
          <input
            ref={inputRef}
            id="edit-contact-nickname"
            maxLength={60}
            value={nickname}
            onChange={(e) => {
              setNickname(e.target.value);
              if (error) setError("");
            }}
            placeholder="昵称或备注，比如：林夕"
            className="h-9 w-full rounded-md border border-line bg-surface-2 px-3 text-[13px] text-fg placeholder:text-fg-subtle focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 max-md:h-11 max-md:text-base"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="edit-contact-stage" className="block text-xs text-fg-muted">
            你们现在的关系
          </label>
          <select
            id="edit-contact-stage"
            value={stage}
            onChange={(e) => setStage(e.target.value as RelationshipStage)}
            className="h-9 w-full rounded-md border border-line bg-surface-2 px-3 text-[13px] text-fg focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 max-md:h-11 max-md:text-base"
          >
            {RELATIONSHIP_STAGES.map((s) => (
              <option key={s.value} value={s.value} className="bg-surface text-fg">
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="edit-contact-goal" className="block text-xs text-fg-muted">
            近期想聊成什么样（选填）
          </label>
          <input
            id="edit-contact-goal"
            maxLength={200}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="例如：自然破冰、约周末喝咖啡"
            className="h-9 w-full rounded-md border border-line bg-surface-2 px-3 text-[13px] text-fg placeholder:text-fg-subtle focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 max-md:h-11 max-md:text-base"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="edit-contact-note" className="block text-xs text-fg-muted">
            一句话备注（选填）
          </label>
          <textarea
            id="edit-contact-note"
            maxLength={500}
            rows={3}
            value={summaryNote}
            onChange={(e) => setSummaryNote(e.target.value)}
            placeholder="例如：在朋友生日聚会上认识的，平时慢热但聊电影很有共鸣"
            className="w-full resize-none rounded-md border border-line bg-surface-2 px-3 py-2 text-[13px] leading-relaxed text-fg placeholder:text-fg-subtle focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 max-md:text-base"
          />
        </div>

        {error && <p className="text-xs text-danger-fg">{error}</p>}
      </form>
    </Modal>
  );
}
