"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "./Button";
import { Modal } from "./Modal";

export interface ConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
  requireAck?: string;
}

export function ConfirmModal({
  open,
  onCancel,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel = "取消",
  tone = "default",
  requireAck,
}: ConfirmModalProps) {
  const [loading, setLoading] = useState(false);
  const [acked, setAcked] = useState(false);
  const ackId = useId();

  useEffect(() => {
    if (!open) {
      setAcked(false);
    }
  }, [open]);

  const confirmDisabled = loading || (Boolean(requireAck) && !acked);

  const handleConfirm = async () => {
    if (confirmDisabled) return;
    setLoading(true);
    try {
      await onConfirm();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onCancel}
      onBeforeClose={() => !loading}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            loading={loading}
            disabled={confirmDisabled}
            onClick={handleConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed tabular-nums text-fg-muted">
          {description || "请确认是否继续该操作。"}
        </p>
        {requireAck && (
          <label
            htmlFor={ackId}
            className="flex cursor-pointer items-start gap-2.5 rounded-md border border-line bg-surface-2/60 px-3 py-2.5 text-xs text-fg-secondary transition-colors hover:border-line-strong"
          >
            <input
              id={ackId}
              type="checkbox"
              checked={acked}
              disabled={loading}
              onChange={(e) => setAcked(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-line-strong bg-canvas accent-accent"
            />
            <span className="leading-relaxed">{requireAck}</span>
          </label>
        )}
      </div>
    </Modal>
  );
}
