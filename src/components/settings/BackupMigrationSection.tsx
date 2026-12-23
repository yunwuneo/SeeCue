"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Lock,
  Trash2,
  Upload,
} from "lucide-react";
import { apiFetch, getClientRuntimePlatform, isMobileLocalRuntime } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import {
  beginSystemPickerGrace,
  endSystemPickerGrace,
  writeCachedLockEnabled,
} from "@/lib/privacy-lock";
import {
  cleanupAndroidBackupTemp,
  importAndroidBackupTemp,
  inspectAndroidBackupTemp,
  parseRustBackupError,
  pickAndroidBackupToTemp,
  runAndroidStreamingExport,
} from "@/runtime/mobile/backup-bridge";
import { Button, ConfirmModal, Modal } from "@/components/ui";
import type { BackupInspectResult, RuntimePlatform } from "@/types/domain";
import { getPlainBackupError } from "./ai-error-copy";

export interface BackupMigrationSectionProps {
  lastBackupExportAt?: string | null;
  runtimePlatform?: RuntimePlatform;
  canClearApiKeys?: boolean;
  onBackupChanged?: () => Promise<void> | void;
  onWorkspaceReset?: () => Promise<void> | void;
  onToast?: (message: string) => void;
}

const RESET_CONFIRM_WORD = "清空全部";

function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0.1 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return "0.1 MB";
  return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
}

function formatDateLabel(raw?: string | null): string {
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatExportFilename(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `newmeet-backup-${y}-${m}-${d}.newmeet`;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1000);
}

function scorePasswordStrength(pwd: string): 0 | 1 | 2 | 3 {
  if (!pwd || pwd.trim().length === 0) return 0;
  let score = 0;
  if (pwd.length >= 6) score += 1;
  if (pwd.length >= 10) score += 1;
  const classes = [
    /[a-z]/.test(pwd),
    /[A-Z]/.test(pwd),
    /\d/.test(pwd),
    /[^a-zA-Z0-9]/.test(pwd),
  ].filter(Boolean).length;
  if (classes >= 2 && pwd.length >= 8) score += 1;
  return Math.min(3, Math.max(1, score)) as 1 | 2 | 3;
}

export function BackupMigrationSection({
  lastBackupExportAt,
  runtimePlatform,
  canClearApiKeys = true,
  onBackupChanged,
  onWorkspaceReset,
  onToast,
}: BackupMigrationSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportPasswordInputRef = useRef<HTMLInputElement | null>(null);
  const effectivePlatform = runtimePlatform ?? getClientRuntimePlatform();
  const isAndroidRuntime = effectivePlatform === "android" || isMobileLocalRuntime();

  // Export state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [includeMedia, setIncludeMedia] = useState(true);
  const [exportPassword, setExportPassword] = useState("");
  const [exportPasswordConfirm, setExportPasswordConfirm] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Import state
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingAndroidTempId, setPendingAndroidTempId] = useState<string | null>(null);
  const [pendingPassword, setPendingPassword] = useState<string | null>(null);
  const [pendingInspect, setPendingInspect] = useState<BackupInspectResult | null>(
    null
  );
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Decrypt modal state
  const [decryptOpen, setDecryptOpen] = useState(false);
  const [decryptInput, setDecryptInput] = useState("");
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [decrypting, setDecrypting] = useState(false);

  // Danger reset modal state
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetClearApiKeys, setResetClearApiKeys] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const pwdStrength = scorePasswordStrength(exportPassword);

  const clearPendingImport = () => {
    const tempId = pendingAndroidTempId;
    setPendingFile(null);
    setPendingAndroidTempId(null);
    setPendingPassword(null);
    setPendingInspect(null);
    setDecryptOpen(false);
    setDecryptInput("");
    setDecryptError(null);
    if (tempId) {
      void cleanupAndroidBackupTemp(tempId);
    }
  };

  const handleStartExport = async () => {
    if (exporting) return;
    setExportError(null);
    setExportResult(null);

    const hasPwd = exportPassword.length > 0 || exportPasswordConfirm.length > 0;
    if (hasPwd) {
      if (exportPassword.trim().length === 0) {
        setExportError("备份密码不能全是空格");
        return;
      }
      if (exportPassword.length < 4 || exportPassword.length > 128) {
        setExportError("备份密码长度需在 4–128 个字符之间");
        return;
      }
      if (exportPassword !== exportPasswordConfirm) {
        setExportError("两次输入的密码不一致");
        return;
      }
    }

    setExporting(true);
    try {
      const passwordToUse = hasPwd ? exportPassword : undefined;
      if (isAndroidRuntime) {
        const outcome = await runAndroidStreamingExport({
          includeMedia,
          password: passwordToUse,
        });
        if (outcome.cancelled) {
          return;
        }
        if (!outcome.saved) {
          throw new Error("导出没成功，稍后再试");
        }
        const suffix = outcome.encrypted ? " · 已加密" : "";
        const label = `已导出 · ${formatMegabytes(outcome.byteSize)}${suffix}`;
        setExportResult(label);
        setExportModalOpen(false);
        setExportPassword("");
        setExportPasswordConfirm("");
        await onBackupChanged?.();
        onToast?.(label);
        return;
      }

      const res = await apiFetch("/api/backup/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          includeMedia,
          ...(passwordToUse ? { password: passwordToUse } : {}),
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(getPlainBackupError(errBody.code, errBody.error, "export"));
      }
      const blob = await res.blob();
      const filename = formatExportFilename();
      triggerBrowserDownload(blob, filename);
      const suffix = passwordToUse ? " · 已加密" : "";
      const label = `已导出 · ${formatMegabytes(blob.size)}${suffix}`;
      setExportResult(label);
      setExportModalOpen(false);
      setExportPassword("");
      setExportPasswordConfirm("");
      await onBackupChanged?.();
      onToast?.(label);
    } catch (err) {
      if (isAndroidRuntime) {
        const parsed = parseRustBackupError(err);
        setExportError(getPlainBackupError(parsed.code, parsed.message, "export"));
      } else {
        setExportError(
          err instanceof Error ? err.message : "导出没成功，稍后再试"
        );
      }
    } finally {
      setExporting(false);
    }
  };

  const inspectWebFile = async (
    file: File,
    password: string | null
  ): Promise<
    | { ok: true; result: BackupInspectResult }
    | { ok: false; code?: string; error: string }
  > => {
    const bytes = await file.arrayBuffer();
    const headers: Record<string, string> = {
      "Content-Type": "application/octet-stream",
    };
    if (password && password.length > 0) {
      headers["X-NewMeet-Backup-Password"] = encodeURIComponent(password);
    }
    const res = await apiFetch("/api/backup/inspect", {
      method: "POST",
      headers,
      body: bytes,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.valid) {
      return {
        ok: false,
        code: typeof body.code === "string" ? body.code : undefined,
        error: getPlainBackupError(
          body.code,
          body.error || body.errors?.[0],
          "inspect"
        ),
      };
    }
    return { ok: true, result: body as BackupInspectResult };
  };

  const handlePickImportFile = async () => {
    if (inspecting || importing) return;
    setInspectError(null);
    setImportError(null);

    if (isAndroidRuntime) {
      setInspecting(true);
      try {
        const picked = await pickAndroidBackupToTemp();
        if (!picked) {
          return;
        }
        clearPendingImport();
        const res = await inspectAndroidBackupTemp(picked.tempFileId, null);
        if (res.ok) {
          setPendingAndroidTempId(picked.tempFileId);
          setPendingPassword(null);
          setPendingInspect(res.result);
        } else if (res.error.code === "password_required") {
          setPendingAndroidTempId(picked.tempFileId);
          setDecryptInput("");
          setDecryptError(null);
          setDecryptOpen(true);
        } else {
          void cleanupAndroidBackupTemp(picked.tempFileId);
          setInspectError(
            getPlainBackupError(res.error.code, res.error.message, "inspect")
          );
        }
      } catch (err) {
        const parsed = parseRustBackupError(err);
        setInspectError(
          getPlainBackupError(parsed.code, parsed.message, "inspect")
        );
      } finally {
        setInspecting(false);
      }
      return;
    }

    beginSystemPickerGrace();
    const onFocus = () => {
      window.removeEventListener("focus", onFocus);
      endSystemPickerGrace();
    };
    window.addEventListener("focus", onFocus, { once: true });
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    endSystemPickerGrace();
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setInspecting(true);
    setInspectError(null);
    setImportError(null);
    clearPendingImport();

    try {
      const res = await inspectWebFile(file, null);
      if (res.ok) {
        setPendingFile(file);
        setPendingPassword(null);
        setPendingInspect(res.result);
      } else if (res.code === "password_required") {
        setPendingFile(file);
        setDecryptInput("");
        setDecryptError(null);
        setDecryptOpen(true);
      } else {
        setInspectError(res.error);
      }
    } catch {
      setInspectError("文件已损坏，无法读取");
    } finally {
      setInspecting(false);
    }
  };

  const handleDecryptSubmit = async () => {
    if (decrypting) return;
    if (!decryptInput) {
      setDecryptError("请输入备份密码");
      return;
    }
    setDecrypting(true);
    setDecryptError(null);
    try {
      if (isAndroidRuntime && pendingAndroidTempId) {
        const res = await inspectAndroidBackupTemp(
          pendingAndroidTempId,
          decryptInput
        );
        if (res.ok) {
          setPendingPassword(decryptInput);
          setDecryptOpen(false);
          setDecryptInput("");
          setPendingInspect(res.result);
        } else {
          setDecryptError(
            getPlainBackupError(res.error.code, res.error.message, "inspect")
          );
        }
      } else if (pendingFile) {
        const res = await inspectWebFile(pendingFile, decryptInput);
        if (res.ok) {
          setPendingPassword(decryptInput);
          setDecryptOpen(false);
          setDecryptInput("");
          setPendingInspect(res.result);
        } else {
          setDecryptError(res.error);
        }
      }
    } catch (err) {
      if (isAndroidRuntime && pendingAndroidTempId) {
        const parsed = parseRustBackupError(err);
        setDecryptError(
          getPlainBackupError(parsed.code, parsed.message, "inspect")
        );
      } else {
        setDecryptError("解密失败，请重试");
      }
    } finally {
      setDecrypting(false);
    }
  };

  const handleConfirmImport = async () => {
    if (importing) return;
    if (!pendingFile && !pendingAndroidTempId) return;
    setImporting(true);
    setImportError(null);
    try {
      if (isAndroidRuntime && pendingAndroidTempId) {
        await importAndroidBackupTemp(pendingAndroidTempId, pendingPassword);
      } else if (pendingFile) {
        const bytes = await pendingFile.arrayBuffer();
        const headers: Record<string, string> = {
          "Content-Type": "application/octet-stream",
        };
        if (pendingPassword && pendingPassword.length > 0) {
          headers["X-NewMeet-Backup-Password"] = encodeURIComponent(pendingPassword);
        }
        const res = await apiFetch("/api/backup/import", {
          method: "POST",
          headers,
          body: bytes,
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(getPlainBackupError(body.code, body.error, "import"));
        }
      }
      setPendingFile(null);
      setPendingAndroidTempId(null);
      setPendingPassword(null);
      setPendingInspect(null);
      await onBackupChanged?.();
      onToast?.("导入完成");
    } catch (err) {
      clearPendingImport();
      if (isAndroidRuntime) {
        const parsed = parseRustBackupError(err);
        setImportError(getPlainBackupError(parsed.code, parsed.message, "import"));
      } else {
        setImportError(
          err instanceof Error ? err.message : "导入没成功，当前数据未受影响"
        );
      }
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmResetAll = async () => {
    if (resetting || resetConfirmText.trim() !== RESET_CONFIRM_WORD) return;
    setResetting(true);
    setResetError(null);
    try {
      const res = await apiFetch("/api/settings/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmPhrase: "DELETE_ALL_DATA",
          clearApiKeys: canClearApiKeys ? resetClearApiKeys : false,
          clearSocialSession: true,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "清空失败，请稍后再试");
      }
      writeCachedLockEnabled(false);
      try {
        window.localStorage.clear();
        window.sessionStorage.clear();
      } catch {
        // Ignore storage errors
      }
      setResetOpen(false);
      setResetConfirmText("");
      setResetClearApiKeys(false);
      if (onWorkspaceReset) {
        await onWorkspaceReset();
      } else {
        await onBackupChanged?.();
      }
      onToast?.("已清空本机全部数据");
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "清空失败，请稍后再试");
    } finally {
      setResetting(false);
    }
  };

  const manifestDate = pendingInspect
    ? formatDateLabel(pendingInspect.manifest.exportedAt)
    : "";
  const contactsCount = pendingInspect?.manifest.counts.contacts ?? 0;
  const recordsCount = pendingInspect?.manifest.counts.records ?? 0;
  const isEncryptedInspect = Boolean(pendingInspect?.encrypted);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="text-xs font-medium text-fg-secondary">数据备份与迁移</div>
        <div className="divide-y divide-line border-y border-line">
          {/* Export Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 space-y-1">
              <div className="text-[13px] font-medium text-fg">导出数据包</div>
              <p className="text-xs text-fg-muted">
                换设备或留底时使用
                {lastBackupExportAt && (
                  <span className="ml-2 tabular-nums text-fg-subtle">
                    上次导出：{formatDateLabel(lastBackupExportAt)}
                  </span>
                )}
              </p>
              {exportResult && (
                <p className="inline-flex items-center gap-1.5 text-xs tabular-nums text-success-fg">
                  <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{exportResult}</span>
                </p>
              )}
            </div>
            <Button
              variant="primary"
              icon={Download}
              onClick={() => {
                setExportError(null);
                setExportPassword("");
                setExportPasswordConfirm("");
                setExportModalOpen(true);
              }}
            >
              导出
            </Button>
          </div>

          {/* Import Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 space-y-1">
              <div className="text-[13px] font-medium text-fg">导入数据包</div>
              <p className="text-xs text-fg-muted">支持明文与加密数据包</p>
              {inspectError && (
                <p className="inline-flex items-center gap-1.5 text-xs text-danger-fg">
                  <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{inspectError}</span>
                </p>
              )}
              {importError && (
                <p className="inline-flex items-center gap-1.5 text-xs text-danger-fg">
                  <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{importError}</span>
                </p>
              )}
            </div>
            <Button
              variant="ghost"
              icon={Upload}
              loading={inspecting}
              disabled={importing}
              onClick={() => void handlePickImportFile()}
            >
              {inspecting ? "正在读取…" : "导入"}
            </Button>
          </div>
        </div>
      </div>

      {/* Danger Zone */}
      <div className="space-y-2 pt-2">
        <div className="text-xs font-medium text-danger-fg">危险操作</div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-danger-border/70 py-4">
          <div className="min-w-0 space-y-1">
            <div className="text-[13px] font-medium text-fg">
              彻底清空本机所有数据
            </div>
            <p className="text-xs text-fg-muted">
              删除全部联系人、聊天记录、图片、备份快照与登录会话
            </p>
          </div>
          <Button
            variant="danger"
            icon={Trash2}
            onClick={() => {
              setResetError(null);
              setResetConfirmText("");
              setResetClearApiKeys(false);
              setResetOpen(true);
            }}
          >
            清空数据
          </Button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={isAndroidRuntime ? "*/*" : ".newmeet,.zip"}
        className="sr-only"
        onChange={(e) => void handleFileChange(e)}
      />

      {/* Export Options Modal */}
      <Modal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onBeforeClose={() => !exporting}
        initialFocusRef={exportPasswordInputRef}
        title="导出数据包"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              disabled={exporting}
              onClick={() => setExportModalOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              form="backup-export-form"
              variant="primary"
              icon={Download}
              loading={exporting}
            >
              {exporting ? "正在导出…" : "开始导出"}
            </Button>
          </>
        }
      >
        <form
          id="backup-export-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleStartExport();
          }}
        >
          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-line bg-surface-2/50 px-3 py-2.5 text-xs text-fg-secondary">
            <input
              type="checkbox"
              checked={includeMedia}
              disabled={exporting}
              onChange={(e) => setIncludeMedia(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-line-strong bg-canvas accent-accent"
            />
            <span>包含截图和图片（文件会更大）</span>
          </label>

          <div className="space-y-2.5 border-t border-line pt-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-fg-secondary">
              <Lock className="size-3.5 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
              <span>加密密码（可选）</span>
            </div>
            <input
              ref={exportPasswordInputRef}
              type="password"
              value={exportPassword}
              disabled={exporting}
              autoComplete="new-password"
              maxLength={128}
              onChange={(e) => setExportPassword(e.target.value)}
              placeholder="留空则不加密（4–128 位字符）"
              className="h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-xs max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
            {exportPassword.length > 0 && (
              <>
                <div className="flex items-center gap-1.5" aria-label="密码强度">
                  {[1, 2, 3].map((step) => (
                    <span
                      key={step}
                      className={cn(
                        "h-1 flex-1 rounded-full transition-colors",
                        pwdStrength >= step
                          ? pwdStrength === 1
                            ? "bg-danger-fg"
                            : pwdStrength === 2
                              ? "bg-warning-fg"
                              : "bg-success-fg"
                          : "bg-line-strong"
                      )}
                    />
                  ))}
                  <span className="ml-1 text-[11px] text-fg-subtle">
                    {pwdStrength === 1 ? "较弱" : pwdStrength === 2 ? "一般" : "较强"}
                  </span>
                </div>
                <input
                  type="password"
                  value={exportPasswordConfirm}
                  disabled={exporting}
                  autoComplete="new-password"
                  maxLength={128}
                  onChange={(e) => setExportPasswordConfirm(e.target.value)}
                  placeholder="再次输入密码确认"
                  className="h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
                />
                <p className="text-[11px] leading-relaxed text-warning-fg">
                  请牢记此密码，忘记后无法解密恢复。
                </p>
              </>
            )}
          </div>

          <p className="text-xs leading-relaxed text-fg-muted">
            AI 钥匙与锁屏密码不会被导出，换设备后需要重新填写。
          </p>

          {exportError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{exportError}</span>
            </div>
          )}
        </form>
      </Modal>

      {/* Decrypt Encrypted Backup Modal */}
      <Modal
        open={decryptOpen}
        onClose={clearPendingImport}
        onBeforeClose={() => !decrypting}
        title="输入备份密码"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              disabled={decrypting}
              onClick={clearPendingImport}
            >
              取消
            </Button>
            <Button
              variant="primary"
              loading={decrypting}
              disabled={!decryptInput}
              onClick={() => void handleDecryptSubmit()}
            >
              解锁并检查
            </Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleDecryptSubmit();
          }}
        >
          <p className="text-xs text-fg-muted">
            此数据包已加密，请输入导出时设置的密码。
          </p>
          <input
            type="password"
            value={decryptInput}
            disabled={decrypting}
            autoComplete="current-password"
            onChange={(e) => {
              setDecryptInput(e.target.value);
              setDecryptError(null);
            }}
            placeholder="输入备份密码"
            className="h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
          />
          {decryptError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{decryptError}</span>
            </div>
          )}
        </form>
      </Modal>

      {/* Import Confirmation Modal */}
      <ConfirmModal
        open={Boolean(pendingInspect && !importing)}
        onCancel={clearPendingImport}
        onConfirm={() => void handleConfirmImport()}
        title="用这个数据包替换现在的数据？"
        description={`数据包来自 ${manifestDate}${isEncryptedInspect ? "（已加密）" : ""} · ${contactsCount} 位联系人 · ${recordsCount} 条记录。导入后，这台设备上现有的联系人、印象和聊天记录都会被替换。导入前我们会自动备份一份当前数据。`}
        confirmLabel="替换并导入"
        cancelLabel="先不导入"
        tone="danger"
        requireAck="我已了解，当前数据会被替换"
      />

      {/* Blocking Import Progress Modal */}
      <Modal
        open={importing}
        onClose={() => {}}
        onBeforeClose={() => false}
        hideCloseButton
        title="正在导入"
        size="sm"
      >
        <div className="flex items-center gap-3 py-2 text-[13px] text-fg-secondary">
          <Loader2 className="size-4 shrink-0 text-accent motion-safe:animate-spin" strokeWidth={1.75} aria-hidden="true" />
          <span>正在导入，请不要关闭应用…</span>
        </div>
      </Modal>

      {/* Full Reset Confirmation Modal */}
      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onBeforeClose={() => !resetting}
        title="彻底清空本机所有数据？"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              disabled={resetting}
              onClick={() => setResetOpen(false)}
            >
              取消
            </Button>
            <Button
              variant="danger"
              loading={resetting}
              disabled={resetConfirmText.trim() !== RESET_CONFIRM_WORD}
              onClick={() => void handleConfirmResetAll()}
            >
              彻底清空
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-fg-muted">
            将永久删除本机所有联系人、聊天记录、印象、截图、历史快照与锁屏密码，且无法撤销。建议先导出备份。
          </p>

          {canClearApiKeys && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-line bg-surface-2/50 px-3 py-2.5 text-xs text-fg-secondary">
              <input
                type="checkbox"
                checked={resetClearApiKeys}
                disabled={resetting}
                onChange={(e) => setResetClearApiKeys(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-line-strong bg-canvas accent-accent"
              />
              <span>同时清除已保存的 AI 钥匙</span>
            </label>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="reset-all-phrase"
              className="block text-xs text-fg-secondary"
            >
              请输入「{RESET_CONFIRM_WORD}」确认
            </label>
            <input
              id="reset-all-phrase"
              type="text"
              value={resetConfirmText}
              disabled={resetting}
              autoComplete="off"
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder={RESET_CONFIRM_WORD}
              className="h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>

          {resetError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{resetError}</span>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
