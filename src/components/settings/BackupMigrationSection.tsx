"use client";

import { PublicWebMigrationLinks } from "@/components/PublicWebMigrationLinks";
import { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Download, Loader2, Upload } from "lucide-react";
import {
  apiFetch,
  getClientRuntimePlatform,
  isMobileLocalRuntime,
  isMobilePlatform,
  isPublicWebRuntime,
  IS_PUBLIC_WEB_BUILD,
} from "@/lib/api-client";
import { PUBLIC_WEB_BACKUP_LIMITS } from "@/lib/public-web-config";
import { bytesToBase64 } from "@/lib/bytes";
import { petSetPrivacyLocked } from "@/lib/desktop-pet-bridge";
import { Button, ConfirmModal, Modal } from "@/components/ui";
import type { BackupInspectResult, RuntimePlatform } from "@/types/domain";
import { getPlainBackupError } from "./ai-error-copy";

export interface BackupMigrationSectionProps {
  lastBackupExportAt?: string | null;
  runtimePlatform?: RuntimePlatform;
  onBackupChanged?: (kind: "export" | "import") => Promise<void> | void;
  onToast?: (message: string) => void;
}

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
  return `seecue-backup-${y}-${m}-${d}.seecue`;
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

export function BackupMigrationSection({
  lastBackupExportAt,
  runtimePlatform,
  onBackupChanged,
  onToast,
}: BackupMigrationSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const effectivePlatform = runtimePlatform ?? getClientRuntimePlatform();
  const publicWeb = isPublicWebRuntime();
  const isMobileRuntime =
    !IS_PUBLIC_WEB_BUILD && !publicWeb && (isMobilePlatform(effectivePlatform) || isMobileLocalRuntime());

  // Export state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [includeMedia, setIncludeMedia] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Import state
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingInspect, setPendingInspect] = useState<BackupInspectResult | null>(
    null
  );
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const handleStartExport = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    setExportResult(null);
    try {
      const res = await apiFetch(
        `/api/backup/export?includeMedia=${includeMedia ? "1" : "0"}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(getPlainBackupError(errBody.code, errBody.error, "export"));
      }
      const blob = await res.blob();
      const filename = formatExportFilename();
      if (!IS_PUBLIC_WEB_BUILD && isMobileRuntime) {
        const buffer = await blob.arrayBuffer();
        const dataBase64 = bytesToBase64(new Uint8Array(buffer));
        const tauriInvoke = (
          window as unknown as {
            __TAURI_INTERNALS__?: {
              invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
            };
          }
        ).__TAURI_INTERNALS__?.invoke;
        if (typeof tauriInvoke !== "function") {
          throw new Error("导出没成功，稍后再试");
        }
        const saveRes = await tauriInvoke<{ saved: boolean; cancelled: boolean }>(
          "plugin:social-collector|save_backup_file",
          {
            request: {
              filename,
              dataBase64,
              mimeType: "application/octet-stream",
            },
          }
        );
        if (saveRes?.cancelled) {
          return;
        }
        if (!saveRes?.saved) {
          throw new Error("导出没成功，稍后再试");
        }
      } else {
        triggerBrowserDownload(blob, filename);
      }
      setExportResult(`已导出 · ${formatMegabytes(blob.size)}`);
      setExportModalOpen(false);
      await onBackupChanged?.("export");
      onToast?.(`已导出 · ${formatMegabytes(blob.size)}`);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "导出没成功，稍后再试"
      );
    } finally {
      setExporting(false);
    }
  };

  const handlePickImportFile = () => {
    if (inspecting || importing) return;
    setInspectError(null);
    setImportError(null);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setInspecting(true);
    setInspectError(null);
    setImportError(null);
    setPendingFile(null);
    setPendingInspect(null);

    if (isPublicWebRuntime() && file.size > PUBLIC_WEB_BACKUP_LIMITS.maxArchiveBytes) {
      setInspectError("公开网页体验版支持导入最大 100 MB 的备份，请使用 App 或自托管版导入较大的文件。");
      setInspecting(false);
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      const res = await apiFetch("/api/backup/inspect", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
        },
        body: bytes,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.valid) {
        setInspectError(
          getPlainBackupError(body.code, body.error || body.errors?.[0], "inspect")
        );
        return;
      }
      setPendingFile(file);
      setPendingInspect(body as BackupInspectResult);
    } catch {
      setInspectError("文件已损坏，无法读取");
    } finally {
      setInspecting(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingFile || importing) return;
    setImporting(true);
    setImportError(null);
    await petSetPrivacyLocked(true);
    try {
      const bytes = await pendingFile.arrayBuffer();
      const res = await apiFetch("/api/backup/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
        },
        body: bytes,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(getPlainBackupError(body.code, body.error, "import"));
      }
      setPendingFile(null);
      setPendingInspect(null);
      await onBackupChanged?.("import");
      onToast?.("导入完成");
    } catch (err) {
      setPendingFile(null);
      setPendingInspect(null);
      setImportError(
        err instanceof Error ? err.message : "导入没成功，当前数据未受影响"
      );
    } finally {
      await petSetPrivacyLocked(false);
      setImporting(false);
    }
  };

  const manifestDate = pendingInspect
    ? formatDateLabel(pendingInspect.manifest.exportedAt)
    : "";
  const contactsCount = pendingInspect?.manifest.counts.contacts ?? 0;
  const recordsCount = pendingInspect?.manifest.counts.records ?? 0;

  return (
    <div className="space-y-1.5">
      {publicWeb && (
        <section aria-label="在浏览器继续使用" className="mb-5 space-y-2 border-b border-line px-1 pb-4 text-xs leading-relaxed text-fg-muted">
          <h3 className="text-[13px] font-medium text-fg">在浏览器继续使用</h3>
          <p>公开网页体验版可以长期使用。记录、图片和 API Key 都保存在当前浏览器。清除缓存时若一并清除本站的数据，记录也会丢失。建议定期导出备份。</p>
          <p>想要更稳妥地保存记录、自动读取社媒主页或在离线时查看档案，可以下载 App 或自部署网页版。把下方导出的 .seecue 文件导入新版本即可迁移记录。API Key 需要重新填写。</p>
          <PublicWebMigrationLinks />
        </section>
      )}
      <div className="px-1 text-[11px] font-medium text-fg-subtle">
        离线数据包
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-elevated shadow-[0_1px_2px_rgb(42_35_28/0.03)] dark:shadow-none">
        {/* Export Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-[13px] font-medium text-fg">导出数据包</div>
            <p className="text-[11px] leading-relaxed text-fg-muted">
              保存为 .seecue 文件，用于换设备或留底
              {lastBackupExportAt && (
                <span className="ml-1.5 inline-block tabular-nums text-fg-subtle">
                  上次导出：{formatDateLabel(lastBackupExportAt)}
                </span>
              )}
            </p>
            {exportResult && (
              <p className="inline-flex items-center gap-1.5 pt-0.5 text-[11px] tabular-nums text-success-fg">
                <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{exportResult}</span>
              </p>
            )}
          </div>
          <Button
            variant="primary"
            size="sm"
            icon={Download}
            onClick={() => {
              setExportError(null);
              setExportModalOpen(true);
            }}
          >
            导出
          </Button>
        </div>

        {/* Import Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-[13px] font-medium text-fg">导入数据包</div>
            <p className="text-[11px] leading-relaxed text-fg-muted">
              支持 .seecue 文件（兼容旧版 .newmeet）
            </p>
            {inspectError && (
              <p className="inline-flex items-center gap-1.5 pt-0.5 text-[11px] text-danger-fg">
                <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{inspectError}</span>
              </p>
            )}
            {importError && (
              <p className="inline-flex items-center gap-1.5 pt-0.5 text-[11px] text-danger-fg">
                <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{importError}</span>
              </p>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            icon={Upload}
            loading={inspecting}
            disabled={importing}
            onClick={handlePickImportFile}
            className="border border-line-strong bg-surface text-fg hover:bg-surface-2"
          >
            {inspecting ? "正在读取…" : "导入"}
          </Button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={
          effectivePlatform === "ios"
            ? undefined
            : isMobileRuntime
              ? "*/*"
              : ".seecue,.newmeet,.zip"
        }
        className="sr-only"
        onChange={(e) => void handleFileChange(e)}
      />

      {/* Export Options Modal */}
      <Modal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onBeforeClose={() => !exporting}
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
              variant="primary"
              icon={Download}
              loading={exporting}
              onClick={() => void handleStartExport()}
            >
              {exporting ? "正在导出…" : "开始导出"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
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
          <p className="text-xs leading-relaxed text-fg-muted">
            API Key 不会被导出，换设备后需要重新填写。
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
        </div>
      </Modal>

      {/* Import Confirmation Modal */}
      <ConfirmModal
        open={Boolean(pendingInspect && !importing)}
        onCancel={() => {
          setPendingFile(null);
          setPendingInspect(null);
        }}
        onConfirm={() => void handleConfirmImport()}
        title="用这个数据包替换现在的数据？"
        description={`数据包来自 ${manifestDate} · ${contactsCount} 位联系人 · ${recordsCount} 条记录。${publicWeb ? "导入会替换此浏览器里的现有记录。导入前会在当前浏览器保存一份记录备份。" : "导入后，这台设备上现有的联系人、印象和聊天记录都会被替换。导入前我们会自动备份一份当前数据。"}`}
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
    </div>
  );
}
