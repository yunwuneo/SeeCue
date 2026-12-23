"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { isValidPinFormat, type PrivacyLockPublicState } from "@/lib/privacy-lock";
import { Button, Modal } from "@/components/ui";

export type PinSetupMode = "enable" | "change" | "disable";

export interface PinSetupModalProps {
  open: boolean;
  mode: PinSetupMode;
  onClose: () => void;
  onUpdated: (next: PrivacyLockPublicState) => void;
}

export function PinSetupModal({
  open,
  mode,
  onClose,
  onUpdated,
}: PinSetupModalProps) {
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setError(null);
    }
  }, [open, mode]);

  const title =
    mode === "enable"
      ? "开启应用锁"
      : mode === "change"
        ? "修改解锁密码"
        : "关闭应用锁";

  const sanitizeDigits = (raw: string) => raw.replace(/\D/g, "").slice(0, 6);

  const handleSubmit = async () => {
    if (submitting) return;
    setError(null);

    if (mode !== "enable" && !isValidPinFormat(currentPin)) {
      setError("请输入当前的 4–6 位数字密码");
      return;
    }

    if (mode !== "disable") {
      if (!isValidPinFormat(newPin)) {
        setError("新密码需为 4–6 位纯数字");
        return;
      }
      if (newPin !== confirmPin) {
        setError("两次输入的新密码不一致");
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload =
        mode === "disable"
          ? { enabled: false, currentPin }
          : mode === "change"
            ? { newPin, currentPin }
            : { enabled: true, newPin };

      const res = await apiFetch("/api/settings/lock", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || "保存失败，请重试");
        return;
      }
      onUpdated(body as PrivacyLockPublicState);
      onClose();
    } catch {
      setError("保存失败，请稍后再试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      onBeforeClose={() => !submitting}
      initialFocusRef={firstInputRef}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" disabled={submitting} onClick={onClose}>
            取消
          </Button>
          <Button
            variant={mode === "disable" ? "danger" : "primary"}
            loading={submitting}
            onClick={() => void handleSubmit()}
          >
            {mode === "disable" ? "确认关闭" : "保存"}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        {mode !== "enable" && (
          <div className="space-y-1.5">
            <label
              htmlFor="pin-current"
              className="block text-xs font-medium text-fg-secondary"
            >
              当前密码
            </label>
            <input
              ref={firstInputRef}
              id="pin-current"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              maxLength={6}
              value={currentPin}
              disabled={submitting}
              onChange={(e) => setCurrentPin(sanitizeDigits(e.target.value))}
              placeholder="输入当前 4–6 位数字"
              className="h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm max-md:text-base tabular-nums text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>
        )}

        {mode !== "disable" && (
          <>
            <div className="space-y-1.5">
              <label
                htmlFor="pin-new"
                className="block text-xs font-medium text-fg-secondary"
              >
                {mode === "change" ? "新密码" : "解锁密码"}
              </label>
              <input
                ref={mode === "enable" ? firstInputRef : undefined}
                id="pin-new"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={6}
                value={newPin}
                disabled={submitting}
                onChange={(e) => setNewPin(sanitizeDigits(e.target.value))}
                placeholder="4–6 位纯数字"
                className="h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm max-md:text-base tabular-nums text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pin-confirm"
                className="block text-xs font-medium text-fg-secondary"
              >
                再次输入密码
              </label>
              <input
                id="pin-confirm"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={6}
                value={confirmPin}
                disabled={submitting}
                onChange={(e) => setConfirmPin(sanitizeDigits(e.target.value))}
                placeholder="再输一遍确认"
                className="h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm max-md:text-base tabular-nums text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
              />
            </div>
          </>
        )}

        {mode === "enable" && (
          <p className="text-[11px] leading-relaxed text-fg-muted">
            密码仅保存在这台设备上。忘记密码只能清空本机全部数据后重置。
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}
