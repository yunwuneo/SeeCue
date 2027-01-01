"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle } from "lucide-react";
import { apiFetch, IS_PUBLIC_WEB_BUILD, isPublicWebRuntime } from "@/lib/api-client";
import { petSetPrivacyLocked } from "@/lib/desktop-pet-bridge";
import { Button, Modal } from "@/components/ui";

export interface ResetLocalDataResult {
  ok: boolean;
  resetAt?: string;
  cleared?: {
    database: boolean;
    uploadsDeletedCount: number;
    backupsDeletedCount: number;
    apiKeysCleared: boolean;
    socialSessionsCleared: boolean;
  };
  warnings?: string[];
}

export interface ResetLocalDataModalProps {
  open: boolean;
  envEditable: boolean;
  onClose: () => void;
  onResetComplete: (payload: {
    clearApiKeys: boolean;
    clearSocialSessions: boolean;
    warnings: string[];
  }) => Promise<void> | void;
}

const CONFIRM_TEXT = "清除";

export function ResetLocalDataModal({
  open,
  envEditable,
  onClose,
  onResetComplete,
}: ResetLocalDataModalProps) {
  const [clearApiKeys, setClearApiKeys] = useState(false);
  const [clearSocialSessions, setClearSocialSessions] = useState(false);
  const [confirmInput, setConfirmInput] = useState("");
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setClearApiKeys(false);
      setClearSocialSessions(false);
      setConfirmInput("");
      setResetting(false);
      setError(null);
    }
  }, [open]);

  const publicWeb = isPublicWebRuntime();
  const matched = confirmInput.trim() === CONFIRM_TEXT;
  const effectiveClearApiKeys = envEditable && clearApiKeys;

  const handleConfirm = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!matched || resetting) return;

    setResetting(true);
    setError(null);
    await petSetPrivacyLocked(true);

    try {
      const res = await apiFetch("/api/settings/reset-local-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmPhrase: "RESET_LOCAL_DATA",
          clearApiKeys: effectiveClearApiKeys,
          clearSocialSessions: !publicWeb && clearSocialSessions,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as ResetLocalDataResult & {
        error?: string;
        code?: string;
      };

      if (!res.ok) {
        if (res.status === 409) {
          throw new Error("有任务正在处理中，请稍后再试。");
        }
        if (!IS_PUBLIC_WEB_BUILD && !publicWeb && body.code === "env_edit_disabled") {
          throw new Error("当前部署由环境变量锁定，不支持在网页中清除 API Key。");
        }
        throw new Error(
          typeof body.error === "string" && body.error.trim()
            ? body.error
            : "清除未完成，请稍后重试。"
        );
      }

      const warnings = Array.isArray(body.warnings) ? body.warnings : [];
      setResetting(false);
      onClose();
      await onResetComplete({
        clearApiKeys: effectiveClearApiKeys,
        clearSocialSessions: !publicWeb && clearSocialSessions,
        warnings,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "清除未完成，请稍后重试。"
      );
      setResetting(false);
    } finally {
      await petSetPrivacyLocked(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      onBeforeClose={() => !resetting}
      hideCloseButton={resetting}
      size="md"
      title={publicWeb ? "清除本浏览器所有数据？" : "清除本地所有数据？"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={resetting}>
            取消
          </Button>
          <Button
            variant="danger"
            loading={resetting}
            disabled={!matched || resetting}
            onClick={() => void handleConfirm()}
          >
            {resetting ? "正在清除…" : error ? "重试" : "永久清除"}
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => void handleConfirm(e)} className="space-y-4">
        <div className="space-y-2 text-xs leading-relaxed text-fg-secondary">
          <p className="flex items-center gap-1.5 font-medium text-danger-fg">
            <AlertTriangle
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>以下保存在{publicWeb ? "此浏览器" : "本机"}的内容将被永久删除，无法恢复：</span>
          </p>
          <ul className="space-y-1 pl-4 text-fg-muted list-disc">
            <li>联系人档案、印象与关系备注</li>
            <li>「问问」对话、军师建议与导入的聊天记录</li>
            <li>记住的小事、相处经验与你的说话风格</li>
            <li>上传截图、主页图片与自动留底备份</li>
          </ul>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-fg-subtle">
            可选同时清除
          </div>
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            <label
              className={`flex items-start gap-2.5 px-3 py-2.5 text-xs ${
                !envEditable || resetting
                  ? "cursor-not-allowed opacity-60"
                  : "cursor-pointer hover:bg-hover-subtle"
              }`}
            >
              <input
                type="checkbox"
                checked={effectiveClearApiKeys}
                disabled={!envEditable || resetting}
                onChange={(e) => setClearApiKeys(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-line-strong bg-canvas accent-accent disabled:cursor-not-allowed"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="font-medium text-fg">
                  {publicWeb ? "同时清除本浏览器保存的 API Key" : "同时清除 API Key 与模型配置"}
                </div>
                <div className="text-[11px] text-fg-subtle">
                  {publicWeb || envEditable
                    ? "保留后无需重新填写即可继续使用"
                    : "当前部署由环境变量锁定，不支持网页清除"}
                </div>
              </div>
            </label>

            {!IS_PUBLIC_WEB_BUILD && !publicWeb && (
              <label
                className={`flex items-start gap-2.5 px-3 py-2.5 text-xs ${
                  resetting
                    ? "cursor-not-allowed opacity-60"
                    : "cursor-pointer hover:bg-hover-subtle"
                }`}
              >
                <input
                  type="checkbox"
                  checked={clearSocialSessions}
                  disabled={resetting}
                  onChange={(e) => setClearSocialSessions(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-line-strong bg-canvas accent-accent disabled:cursor-not-allowed"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-fg">
                    同时清除社交平台登录状态
                  </div>
                  <div className="text-[11px] text-fg-subtle">
                    保留后读 TA 主页无需重新登录
                  </div>
                </div>
              </label>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="reset-local-data-confirm-input"
            className="block text-xs font-medium text-fg-secondary"
          >
            输入「清除」以确认
          </label>
          <input
            ref={inputRef}
            id="reset-local-data-confirm-input"
            type="text"
            value={confirmInput}
            onChange={(e) => {
              setConfirmInput(e.target.value);
              if (error) setError(null);
            }}
            disabled={resetting}
            autoComplete="off"
            placeholder="请输入：清除"
            className="h-9 w-full rounded-lg border border-line bg-surface-2 px-3 text-sm max-md:text-base text-fg placeholder:text-fg-subtle transition-colors focus:border-danger-border focus:outline-none disabled:opacity-55"
          />
        </div>

        {resetting && (
          <p role="status" className="text-[11px] text-fg-muted">
            {publicWeb ? "正在清除此浏览器的数据，请保持页面打开…" : "正在清除本机数据，请勿关闭应用…"}
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
          >
            <AlertCircle
              className="mt-0.5 size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="break-words [overflow-wrap:anywhere]">{error}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}
