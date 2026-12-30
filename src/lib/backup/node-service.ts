/**
 * Node.js-only backup service: exclusive lock, VACUUM INTO pre-restore snapshots,
 * request payload extraction, and error translation.
 */

import fs from "node:fs";
import path from "node:path";
import "@/db/node-bootstrap";
import { getDataRootDir, getRuntimePlatform } from "@/db";
import { getDefaultDbAdapter, getDefaultMediaStoreAdapter } from "@/db/adapter";
import { updateUiPreferences } from "@/db/repositories";
import { beginAgentMaintenance, endAgentMaintenance } from "@/lib/agent/engine";
import { AppHttpError } from "@/lib/http";
import type { BackupImportResult, BackupInspectResult } from "@/types/domain";
import { buildBackupArchive, type BuildBackupArchiveResult } from "./exporter";
import { importBackupArchive, inspectBackupArchive } from "./importer";
import { BACKUP_LIMITS, BackupError } from "./schema";

const MAX_PRE_RESTORE_BACKUPS = 3;
const MAX_REQUEST_OVERHEAD_BYTES = 2 * 1024 * 1024; // 2 MB multipart boundary headroom

declare global {
  var __newMeetMaintenanceLockActive: boolean | undefined;
}

export async function runWithMaintenanceLock<T>(
  fn: () => Promise<T>,
  options?: { busyMessage?: string; busyCode?: string }
): Promise<T> {
  if (globalThis.__newMeetMaintenanceLockActive) {
    throw new AppHttpError(
      409,
      options?.busyMessage || "正在执行数据维护任务（备份、恢复或清除），请稍候再试。",
      options?.busyCode || "reset_busy"
    );
  }
  globalThis.__newMeetMaintenanceLockActive = true;
  try {
    return await fn();
  } finally {
    globalThis.__newMeetMaintenanceLockActive = false;
  }
}

export async function runWithBackupLock<T>(fn: () => Promise<T>): Promise<T> {
  return runWithMaintenanceLock(fn, {
    busyMessage: "正在执行备份导出或恢复任务，请稍候再试。",
    busyCode: "backup_busy",
  });
}

export function translateBackupError(err: unknown): never {
  if (err instanceof BackupError) {
    throw new AppHttpError(err.statusCode, err.message, err.code);
  }
  throw err;
}

function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
    "-",
    pad(date.getMilliseconds(), 3),
  ].join("");
}

function pruneOldPreRestoreBackups(backupsDir: string): void {
  try {
    const entries = fs
      .readdirSync(backupsDir)
      .filter((name) => /^pre-restore-.*\.db$/.test(name))
      .sort()
      .reverse();
    for (const stale of entries.slice(MAX_PRE_RESTORE_BACKUPS)) {
      try {
        fs.unlinkSync(path.join(backupsDir, stale));
      } catch {
        // Ignore cleanup failures for stale files
      }
    }
  } catch {
    // Ignore listing failures
  }
}

export async function createPreRestoreSqliteBackup(): Promise<string | null> {
  const backupsDir = path.join(getDataRootDir(), "backups");
  fs.mkdirSync(backupsDir, { recursive: true });

  const fileName = `pre-restore-${formatBackupTimestamp()}.db`;
  const targetPath = path.join(backupsDir, fileName);
  const escapedSqlPath = targetPath.replace(/'/g, "''");

  await getDefaultDbAdapter().exec(`VACUUM INTO '${escapedSqlPath}';`);
  pruneOldPreRestoreBackups(backupsDir);
  return targetPath;
}

export async function readBackupBytesFromRequest(
  request: Request
): Promise<Uint8Array> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (
      Number.isFinite(declared) &&
      declared > BACKUP_LIMITS.MAX_ARCHIVE_BYTES + MAX_REQUEST_OVERHEAD_BYTES
    ) {
      throw new AppHttpError(
        413,
        `备份文件过大（最大支持 ${Math.floor(BACKUP_LIMITS.MAX_ARCHIVE_BYTES / 1024 / 1024)} MB）`,
        "too_large"
      );
    }
  }

  const contentTypeRaw = request.headers.get("content-type") || "";
  const mediaType = contentTypeRaw.split(";")[0]?.trim().toLowerCase() || "";

  let bytes: Uint8Array;
  if (mediaType === "multipart/form-data") {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      throw new AppHttpError(400, "无法解析上传的表单数据", "invalid_archive");
    }
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new AppHttpError(
        400,
        "请在表单字段 file 中上传 .seecue（兼容 .newmeet / .zip）备份文件",
        "invalid_archive"
      );
    }
    if (file.size > BACKUP_LIMITS.MAX_ARCHIVE_BYTES) {
      throw new AppHttpError(
        413,
        `备份文件过大（最大支持 ${Math.floor(BACKUP_LIMITS.MAX_ARCHIVE_BYTES / 1024 / 1024)} MB）`,
        "too_large"
      );
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  } else if (mediaType === "application/octet-stream") {
    bytes = new Uint8Array(await request.arrayBuffer());
  } else {
    throw new AppHttpError(
      415,
      "仅接受 multipart/form-data 或 application/octet-stream 备份文件上传",
      "unsupported_media_type"
    );
  }

  if (bytes.byteLength === 0) {
    throw new AppHttpError(400, "上传的备份文件为空", "invalid_archive");
  }
  if (bytes.byteLength > BACKUP_LIMITS.MAX_ARCHIVE_BYTES) {
    throw new AppHttpError(
      413,
      `备份文件过大（最大支持 ${Math.floor(BACKUP_LIMITS.MAX_ARCHIVE_BYTES / 1024 / 1024)} MB）`,
      "too_large"
    );
  }

  return bytes;
}

export async function exportBackupFromNode(
  includeMediaAssets: boolean
): Promise<BuildBackupArchiveResult> {
  return runWithBackupLock(async () => {
    try {
      const result = await buildBackupArchive({
        db: getDefaultDbAdapter(),
        mediaStore: getDefaultMediaStoreAdapter(),
        sourcePlatform: getRuntimePlatform(),
        includeMediaAssets,
      });
      // Persist last successful export time for the Settings UI
      await updateUiPreferences({
        lastBackupExportAt: result.manifest.exportedAt,
      });
      return result;
    } catch (err) {
      translateBackupError(err);
    }
  });
}

export async function inspectBackupFromNode(
  archiveBytes: Uint8Array
): Promise<BackupInspectResult> {
  try {
    return await inspectBackupArchive(archiveBytes, {
      db: getDefaultDbAdapter(),
    });
  } catch (err) {
    translateBackupError(err);
  }
}

export async function importBackupFromNode(
  archiveBytes: Uint8Array
): Promise<BackupImportResult> {
  return runWithBackupLock(async () => {
    beginAgentMaintenance();
    try {
      return await importBackupArchive(archiveBytes, {
        db: getDefaultDbAdapter(),
        mediaStore: getDefaultMediaStoreAdapter(),
        createPreRestoreBackup: createPreRestoreSqliteBackup,
      });
    } catch (err) {
      translateBackupError(err);
    } finally {
      endAgentMaintenance();
    }
  });
}
