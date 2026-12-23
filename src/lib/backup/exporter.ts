/**
 * Pure JS logical backup exporter using `DbAdapter` + `MediaStoreAdapter`.
 * Zero `node:*` imports — safe for Node.js API routes and future mobile runtimes.
 */

import type { DbAdapter, MediaStoreAdapter } from "@/db/adapter";
import { utf8ToBytes } from "@/lib/bytes";
import type { BackupManifest, RuntimePlatform } from "@/types/domain";
import {
  APP_SETTINGS_ALLOWLIST,
  BACKUP_APP_VERSION,
  BACKUP_CURRENT_SCHEMA_VERSION,
  BACKUP_FORMAT_VERSION,
  BACKUP_TABLES_IN_ORDER,
  BackupDatabaseDumpSchema,
  TABLE_COLUMNS,
  computeBackupCounts,
  detectSafeRasterMagic,
  sha256Hex,
  type BackupDatabaseTables,
} from "./schema";
import { encryptBackupBytes, validateBackupPasswordForEncrypt } from "./crypto";
import { createBackupZip } from "./zip";

export interface BuildBackupArchiveOptions {
  db: DbAdapter;
  mediaStore: MediaStoreAdapter;
  sourcePlatform: RuntimePlatform;
  includeMediaAssets?: boolean;
  password?: string;
  now?: Date;
}

export interface BuildBackupArchiveResult {
  archiveBytes: Uint8Array;
  manifest: BackupManifest;
  skippedMediaCount: number;
  encrypted: boolean;
}

export async function buildBackupArchive(
  options: BuildBackupArchiveOptions
): Promise<BuildBackupArchiveResult> {
  const { db, mediaStore, sourcePlatform } = options;
  const includeMediaAssets = options.includeMediaAssets !== false;
  const hasPassword = Boolean(options.password && options.password.length > 0);
  const validatedPassword = hasPassword
    ? validateBackupPasswordForEncrypt(options.password!)
    : null;
  const exportedAt = (options.now ?? new Date()).toISOString();

  // Read all 13 tables in strict FK topological order within a single snapshot transaction
  const rawTables: Record<string, Record<string, unknown>[]> = {};
  await db.transaction(async (tx) => {
    for (const table of BACKUP_TABLES_IN_ORDER) {
      const cols = TABLE_COLUMNS[table].join(", ");
      if (table === "app_settings") {
        const placeholders = APP_SETTINGS_ALLOWLIST.map(() => "?").join(", ");
        rawTables[table] = await tx.all<Record<string, unknown>>(
          `SELECT ${cols} FROM app_settings WHERE key IN (${placeholders})`,
          [...APP_SETTINGS_ALLOWLIST]
        );
      } else {
        rawTables[table] = await tx.all<Record<string, unknown>>(
          `SELECT ${cols} FROM ${table}`
        );
      }
    }
  });

  // Bundle media files when requested, normalizing archive entry paths to `media/<sha16>.<ext>`
  const mediaFilesToPack: Array<{ entryPath: string; bytes: Uint8Array }> = [];
  const mediaChecksums: Record<string, string> = {};
  const packedEntryPaths = new Set<string>();
  let totalMediaBytes = 0;
  let skippedMediaCount = 0;

  if (includeMediaAssets) {
    const mediaRows = rawTables.media_assets ?? [];
    for (const row of mediaRows) {
      const originalPath =
        typeof row.file_path === "string" ? row.file_path : "";
      if (!originalPath) {
        skippedMediaCount += 1;
        continue;
      }

      let bytes: Uint8Array;
      try {
        bytes = await mediaStore.readBuffer(originalPath);
      } catch {
        skippedMediaCount += 1;
        continue;
      }

      const detected = detectSafeRasterMagic(bytes);
      if (!detected) {
        skippedMediaCount += 1;
        continue;
      }

      const digest = await sha256Hex(bytes);
      const entryPath = `media/${digest.slice(0, 16)}.${detected.ext}`;

      if (!packedEntryPaths.has(entryPath)) {
        packedEntryPaths.add(entryPath);
        mediaFilesToPack.push({ entryPath, bytes });
        mediaChecksums[entryPath] = digest;
        totalMediaBytes += bytes.byteLength;
      }

      // Normalize file_path inside logical dump to portable archive path
      row.file_path = entryPath;
    }
  }

  // Validate outgoing logical dump against the same schema used on import
  const validatedDump = BackupDatabaseDumpSchema.parse({
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: BACKUP_CURRENT_SCHEMA_VERSION,
    tables: rawTables as unknown as BackupDatabaseTables,
  });

  const databaseJson = JSON.stringify(validatedDump);
  const databaseBytes = utf8ToBytes(databaseJson);
  const databaseSha256 = await sha256Hex(databaseBytes);

  const counts = computeBackupCounts(validatedDump.tables);
  const manifest: BackupManifest = {
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: BACKUP_CURRENT_SCHEMA_VERSION,
    appVersion: BACKUP_APP_VERSION,
    sourcePlatform,
    exportedAt,
    includeMediaAssets,
    counts,
    totalMediaBytes,
    mediaCount: mediaFilesToPack.length,
    databaseSha256,
    mediaChecksums,
  };

  const manifestBytes = utf8ToBytes(JSON.stringify(manifest, null, 2));
  const zipBytes = createBackupZip({
    manifestBytes,
    databaseBytes,
    mediaFiles: mediaFilesToPack,
  });

  const archiveBytes = validatedPassword
    ? await encryptBackupBytes(zipBytes, validatedPassword)
    : zipBytes;

  return {
    archiveBytes,
    manifest,
    skippedMediaCount,
    encrypted: Boolean(validatedPassword),
  };
}
