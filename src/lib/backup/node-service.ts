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
import { AppHttpError } from "@/lib/http";
import type { BackupImportResult, BackupInspectResult } from "@/types/domain";
import { buildBackupArchive, type BuildBackupArchiveResult } from "./exporter";
import { importBackupArchive, inspectBackupArchive } from "./importer";
import { BACKUP_LIMITS, BackupError } from "./schema";

const MAX_PRE_RESTORE_BACKUPS = 3;
const MAX_REQUEST_OVERHEAD_BYTES = 2 * 1024 * 1024; // 2 MB multipart boundary headroom

declare global {
  var __newMeetBackupLockActive: boolean | undefined;
}

export async function withDataMaintenanceLock<T>(
  fn: () => Promise<T>
): Promise<T> {
  if (globalThis.__newMeetBackupLockActive) {
    throw new AppHttpError(
      409,
      "正在执行备份导出、恢复或数据清理任务，请稍候再试。",
      "backup_busy"
    );
  }
  globalThis.__newMeetBackupLockActive = true;
  try {
    return await fn();
  } finally {
    globalThis.__newMeetBackupLockActive = false;
  }
}

export const runWithBackupLock = withDataMaintenanceLock;

export function clearNodeBackupsDir(): number {
  const backupsDir = path.join(getDataRootDir(), "backups");
  if (!fs.existsSync(backupsDir)) return 0;
  let deleted = 0;
  let entries: string[];
  try {
    entries = fs.readdirSync(backupsDir);
  } catch {
    return 0;
  }
  for (const name of entries) {
    if (!/^pre-restore-.*\.db$/.test(name)) continue;
    try {
      fs.unlinkSync(path.join(backupsDir, name));
      deleted += 1;
    } catch {
      // Ignore single-file delete error
    }
  }
  return deleted;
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

function decodePasswordHeader(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return raw.length > 0 ? raw : null;
  }
}

export async function readBackupPayloadFromRequest(
  request: Request
): Promise<{ bytes: Uint8Array; password: string | null }> {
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
  let password: string | null = decodePasswordHeader(
    request.headers.get("x-newmeet-backup-password")
  );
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
        "请在表单字段 file 中上传 .newmeet 或 .zip 备份文件",
        "invalid_archive"
      );
    }
    const formPwd = formData.get("password");
    if (typeof formPwd === "string" && formPwd.length > 0) {
      password = formPwd;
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

  return { bytes, password };
}

export async function readBackupBytesFromRequest(
  request: Request
): Promise<Uint8Array> {
  const { bytes } = await readBackupPayloadFromRequest(request);
  return bytes;
}

export async function exportBackupFromNode(
  includeMediaAssets: boolean,
  password?: string
): Promise<BuildBackupArchiveResult> {
  return withDataMaintenanceLock(async () => {
    try {
      const result = await buildBackupArchive({
        db: getDefaultDbAdapter(),
        mediaStore: getDefaultMediaStoreAdapter(),
        sourcePlatform: getRuntimePlatform(),
        includeMediaAssets,
        password: password || undefined,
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
  archiveBytes: Uint8Array,
  password?: string | null
): Promise<BackupInspectResult> {
  try {
    return await inspectBackupArchive(archiveBytes, {
      db: getDefaultDbAdapter(),
      password,
    });
  } catch (err) {
    translateBackupError(err);
  }
}

export async function importBackupFromNode(
  archiveBytes: Uint8Array,
  password?: string | null
): Promise<BackupImportResult> {
  return withDataMaintenanceLock(async () => {
    try {
      return await importBackupArchive(archiveBytes, {
        db: getDefaultDbAdapter(),
        mediaStore: getDefaultMediaStoreAdapter(),
        password,
        createPreRestoreBackup: createPreRestoreSqliteBackup,
      });
    } catch (err) {
      translateBackupError(err);
    }
  });
}
