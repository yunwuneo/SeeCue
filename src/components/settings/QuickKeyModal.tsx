"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, ExternalLink, Eye, EyeOff } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { openExternalUrl } from "@/lib/external-url";
import { openSettings } from "@/lib/settings-nav";
import { Button, Modal } from "@/components/ui";
import type { EnvConnectionTestResponse } from "@/types/domain";
import { getPlainConnectionError } from "./ai-error-copy";

export interface QuickKeyModalProps {
  open: boolean;
  onClose: () => void;
  onConnected: (message: string) => Promise<void> | void;
}

const DEEPSEEK_KEY_URL = "https://platform.deepseek.com/api_keys";

export function QuickKeyModal({
  open,
  onClose,
  onConnected,
}: QuickKeyModalProps) {
  const [value, setValue] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setValue("");
      setRevealed(false);
      setError(null);
      setSubmitting(false);
    }
  }, [open]);

  const trimmed = value.trim();
  const canSubmit = Boolean(trimmed) && !submitting;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);

    try {
      const saveRes = await apiFetch("/api/settings/env", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secrets: {
            DEEPSEEK_API_KEY: { mode: "set", value: trimmed },
          },
        }),
      });
      const saveBody = await saveRes.json().catch(() => ({}));
      if (!saveRes.ok) {
        throw new Error(saveBody.error || "保存失败，稍后再试");
      }

      const testRes = await apiFetch("/api/settings/env/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "deepseek" }),
      });
      const testBody = (await testRes.json().catch(() => ({}))) as
        | EnvConnectionTestResponse
        | { error?: string };

      if (!testRes.ok) {
        await onConnected("已保存，稍后可在设置里测试连接");
        onClose();
        return;
      }

      const dsResult = (testBody as EnvConnectionTestResponse).deepseek;
      if (dsResult && !dsResult.ok) {
        if (dsResult.errorCode === "auth_failed") {
          await apiFetch("/api/settings/env", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              secrets: {
                DEEPSEEK_API_KEY: { mode: "clear" },
              },
            }),
          }).catch(() => {
            // best-effort rollback of freshly saved invalid key
          });
        }
        setError(getPlainConnectionError(dsResult));
        return;
      }

      await onConnected("已连接，可以开始了");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "连不上服务，检查网络后再试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      onBeforeClose={() => !submitting}
      initialFocusRef={inputRef}
      title="填写 API Key"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
          >
            {submitting ? "连接中…" : "保存并连接"}
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor="quick-ai-key" className="font-medium text-fg-secondary">
              DeepSeek API Key
            </label>
            <a
              href={DEEPSEEK_KEY_URL}
              onClick={(e) => {
                e.preventDefault();
                void openExternalUrl(DEEPSEEK_KEY_URL);
              }}
              className="inline-flex items-center gap-1 text-[11px] text-accent-fg transition-opacity hover:opacity-80"
            >
              <span>去获取</span>
              <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
            </a>
          </div>

          <div className="relative">
            <input
              ref={inputRef}
              id="quick-ai-key"
              type={revealed ? "text" : "password"}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (error) setError(null);
              }}
              disabled={submitting}
              autoComplete="off"
              spellCheck={false}
              placeholder="粘贴 sk- 开头的 API Key"
              className="h-10 w-full rounded-md border border-line bg-surface-2 px-3 pr-10 font-mono text-sm max-md:text-base text-fg placeholder:font-sans placeholder:text-fg-subtle transition-colors focus:border-accent/60 focus:outline-none disabled:opacity-55"
            />
            <button
              type="button"
              onClick={() => setRevealed((v) => !v)}
              disabled={submitting}
              aria-label={revealed ? "隐藏输入内容" : "显示输入内容"}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-fg-subtle transition-colors hover:bg-hover hover:text-fg-secondary"
            >
              {revealed ? (
                <EyeOff className="size-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Eye className="size-4" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-fg-subtle">
            默认使用 deepseek-flash，API Key 仅存本机；首次使用 AI 前会请你单独确认发送内容至所选服务商。保存后自动做一次最小连通性探测，不含联系人、聊天或截图。
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="break-words [overflow-wrap:anywhere]">{error}</span>
          </div>
        )}

        <div className="pt-0.5">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              try {
                sessionStorage.setItem("newmeet.settings.aiPresetHint", "custom");
              } catch {
                // ignore storage errors
              }
              onClose();
              openSettings("ai");
            }}
            className="text-xs text-fg-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
          >
            配置其他服务
          </button>
        </div>
      </form>
    </Modal>
  );
}
