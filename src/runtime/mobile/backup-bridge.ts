/**
 * Android zero-OOM streaming backup bridge.
 * Coordinates Rust file-based backup engine with Kotlin SAF file picker/saver
 * so large `.newmeet` archives never pass through the JS/WebView heap.
 * Zero `node:*` imports.
 */

import { updateUiPreferences } from "@/db/repositories";
import {
  beginSystemPickerGrace,
  endSystemPickerGrace,
} from "@/lib/privacy-lock";
import type {
  BackupImportResult,
  BackupInspectResult,
  BackupManifest,
} from "@/types/domain";

interface TauriInternalsLike {
  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): <T>(
  cmd: string,
  args?: Record<string, unknown>
) => Promise<T> {
  const fn = (
    window as unknown as { __TAURI_INTERNALS__?: TauriInternalsLike }
  ).__TAURI_INTERNALS__?.invoke;
  if (typeof fn !== "function") {
    throw new Error("当前运行环境不支持原生流式备份");
  }
  return fn;
}

export interface ParsedBackupBridgeError {
  status: number;
  code: string;
  message: string;
}

export function parseRustBackupError(err: unknown): ParsedBackupBridgeError {
  const raw =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : String(err);
  if (raw.startsWith("BACKUP_ERROR:")) {
    const rest = raw.slice("BACKUP_ERROR:".length);
    const firstSep = rest.indexOf(":");
    const secondSep = firstSep >= 0 ? rest.indexOf(":", firstSep + 1) : -1;
    if (firstSep > 0 && secondSep > firstSep) {
      const status = Number(rest.slice(0, firstSep)) || 400;
      const code = rest.slice(firstSep + 1, secondSep);
      const message = rest.slice(secondSep + 1);
      return { status, code, message };
    }
  }
  return {
    status: 500,
    code: "invalid_archive",
    message: raw || "备份操作失败",
  };
}

export interface AndroidExportTempResponse {
  tempFileId: string;
  sourcePath: string;
  filename: string;
  byteSize: number;
  exportedAt: string;
  encrypted: boolean;
  skippedMediaCount: number;
  manifest: BackupManifest;
}

export interface AndroidExportOutcome {
  saved: boolean;
  cancelled: boolean;
  byteSize: number;
  encrypted: boolean;
  exportedAt: string;
}

export class BackupLockBusyError extends Error {
  statusCode = 409;
  code = "backup_busy" as const;

  constructor(message = "正在执行备份导出、恢复或数据清空任务，请稍候再试。") {
    super(message);
    this.name = "BackupLockBusyError";
  }
}

let backupLockActive = false;

export async function withBackupLock<T>(fn: () => Promise<T>): Promise<T> {
  if (backupLockActive) {
    throw new BackupLockBusyError();
  }
  backupLockActive = true;
  try {
    return await fn();
  } finally {
    backupLockActive = false;
  }
}

export async function runAndroidStreamingExport(options: {
  includeMedia: boolean;
  password?: string;
}): Promise<AndroidExportOutcome> {
  return withBackupLock(async () => {
    const invoke = getTauriInvoke();
    let tempFileId: string | null = null;
    let pickerEntered = false;
    try {
      const exported = await invoke<AndroidExportTempResponse>(
        "mobile_backup_export_to_temp",
        {
          includeMedia: options.includeMedia,
          password: options.password && options.password.length > 0 ? options.password : null,
        }
      );
      tempFileId = exported.tempFileId;

      pickerEntered = true;
      beginSystemPickerGrace();
      const saveRes = await invoke<{ saved: boolean; cancelled: boolean }>(
        "plugin:social-collector|save_backup_from_path",
        {
          request: {
            sourcePath: exported.sourcePath,
            filename: exported.filename,
            mimeType: "application/octet-stream",
          },
        }
      );
      // Plugin deletes sourcePath in finally block
      tempFileId = null;

      if (saveRes?.saved) {
        try {
          await updateUiPreferences({ lastBackupExportAt: exported.exportedAt });
        } catch {
          // Non-fatal preference persist failure
        }
      }

      return {
        saved: Boolean(saveRes?.saved),
        cancelled: Boolean(saveRes?.cancelled),
        byteSize: Number(exported.byteSize || 0),
        encrypted: Boolean(exported.encrypted),
        exportedAt: exported.exportedAt,
      };
    } finally {
      if (pickerEntered) {
        endSystemPickerGrace();
      }
      if (tempFileId) {
        void invoke("mobile_backup_cleanup_temp", { tempFileId }).catch(() => {});
      }
    }
  });
}

export interface AndroidPickedTempFile {
  tempFileId: string;
  byteSize: number;
  displayName?: string;
}

export async function pickAndroidBackupToTemp(): Promise<AndroidPickedTempFile | null> {
  const invoke = getTauriInvoke();
  const prepared = await invoke<{
    tempFileId: string;
    destPath: string;
    maxBytes: number;
  }>("mobile_backup_prepare_import_temp");

  let succeeded = false;
  beginSystemPickerGrace();
  try {
    const picked = await invoke<{
      picked: boolean;
      cancelled: boolean;
      byteSize: number;
      displayName?: string;
    }>("plugin:social-collector|pick_backup_file", {
      request: {
        destPath: prepared.destPath,
        maxBytes: prepared.maxBytes,
      },
    });
    if (picked?.cancelled || !picked?.picked) {
      return null;
    }
    succeeded = true;
    return {
      tempFileId: prepared.tempFileId,
      byteSize: Number(picked.byteSize || 0),
      displayName: picked.displayName,
    };
  } finally {
    endSystemPickerGrace();
    if (!succeeded) {
      void invoke("mobile_backup_cleanup_temp", {
        tempFileId: prepared.tempFileId,
      }).catch(() => {});
    }
  }
}

export async function inspectAndroidBackupTemp(
  tempFileId: string,
  password?: string | null
): Promise<
  | { ok: true; result: BackupInspectResult }
  | { ok: false; error: ParsedBackupBridgeError }
> {
  const invoke = getTauriInvoke();
  try {
    const result = await invoke<BackupInspectResult>(
      "mobile_backup_inspect_file",
      {
        tempFileId,
        password: password && password.length > 0 ? password : null,
      }
    );
    return { ok: true, result };
  } catch (err) {
    return { ok: false, error: parseRustBackupError(err) };
  }
}

export async function importAndroidBackupTemp(
  tempFileId: string,
  password?: string | null
): Promise<BackupImportResult> {
  return withBackupLock(() => {
    const invoke = getTauriInvoke();
    return invoke<BackupImportResult>("mobile_backup_import_file", {
      tempFileId,
      password: password && password.length > 0 ? password : null,
    });
  });
}

export async function cleanupAndroidBackupTemp(
  tempFileId?: string | null
): Promise<void> {
  if (!tempFileId) return;
  try {
    const invoke = getTauriInvoke();
    await invoke("mobile_backup_cleanup_temp", { tempFileId });
  } catch {
    // Ignore cleanup errors
  }
}
