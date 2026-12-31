/**
 * Pure JS backup verifier, inspector, and atomic transactional importer.
 * Zero `node:*` imports — safe for Node.js API routes and future mobile runtimes.
 */

import type { DbAdapter, MediaStoreAdapter, SqlParam } from "@/db/adapter";
import { DEFAULT_SELF_PROFILE_SEED } from "@/db/schema-sql";
import { bytesToUtf8 } from "@/lib/bytes";
import type {
  BackupImportResult,
  BackupInspectResult,
  BackupManifest,
} from "@/types/domain";
import {
  APP_SETTINGS_ALLOWLIST,
  BACKUP_CURRENT_SCHEMA_VERSION,
  BACKUP_FORMAT_VERSION,
  BACKUP_TABLES_IN_ORDER,
  BACKUP_TABLES_REVERSE_ORDER,
  BackupDatabaseDumpSchema,
  BackupError,
  BackupManifestSchema,
  TABLE_COLUMNS,
  computeBackupCounts,
  assertSafeBackupJson,
  detectSafeRasterMagic,
  extractSafeMediaBasename,
  isExtensionCompatibleWithDetected,
  normalizeMediaEntryPath,
  sha256Hex,
  type BackupDatabaseDump,
  type BackupTableName,
  type BackupSizeLimits,
  type DetectedRasterInfo,
} from "./schema";
import { extractAndValidateBackupZip } from "./zip";

export type BeforeBackupRestoreHook = () => void | Promise<void>;

declare global {
  var __newMeetBeforeBackupRestoreHooks:
    | Set<BeforeBackupRestoreHook>
    | undefined;
}

function getBeforeBackupRestoreHooks(): Set<BeforeBackupRestoreHook> {
  if (!globalThis.__newMeetBeforeBackupRestoreHooks) {
    globalThis.__newMeetBeforeBackupRestoreHooks = new Set();
  }
  return globalThis.__newMeetBeforeBackupRestoreHooks;
}

/**
 * Registers a callback executed before backup restore clears the database.
 * Pure JS (zero `node:*` imports) so engines like the Agent runtime can abort
 * active runs before restore begins. Returns an unsubscribe function.
 */
export function registerBeforeBackupRestoreHook(
  fn: BeforeBackupRestoreHook
): () => void {
  const hooks = getBeforeBackupRestoreHooks();
  hooks.add(fn);
  return () => {
    hooks.delete(fn);
  };
}

export interface VerifiedBackupPackage {
  manifest: BackupManifest;
  dump: BackupDatabaseDump;
  mediaFiles: Map<string, { bytes: Uint8Array; detected: DetectedRasterInfo }>;
  warnings: string[];
}

export async function verifyBackupPackage(
  archiveBytes: Uint8Array,
  limits?: BackupSizeLimits
): Promise<VerifiedBackupPackage> {
  const { manifestBytes, databaseBytes, mediaFiles } =
    extractAndValidateBackupZip(archiveBytes, limits);

  // 1. Parse & validate manifest.json
  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(bytesToUtf8(manifestBytes));
  } catch {
    throw new BackupError(
      400,
      "manifest.json 不是合法 JSON",
      "invalid_manifest"
    );
  }

  assertSafeBackupJson(rawManifest, "invalid_manifest");

  // Check schemaVersion early for a clearer upgrade error even if fields evolve
  if (
    rawManifest &&
    typeof rawManifest === "object" &&
    "schemaVersion" in rawManifest &&
    typeof (rawManifest as { schemaVersion?: unknown }).schemaVersion ===
      "number" &&
    (rawManifest as { schemaVersion: number }).schemaVersion >
      BACKUP_CURRENT_SCHEMA_VERSION
  ) {
    throw new BackupError(
      409,
      "数据包来自更新的版本，请先升级应用",
      "newer_version"
    );
  }

  const manifestParsed = BackupManifestSchema.safeParse(rawManifest);
  if (!manifestParsed.success) {
    throw new BackupError(
      400,
      `manifest.json 校验失败：${manifestParsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
      "invalid_manifest"
    );
  }
  const manifest = manifestParsed.data;

  if (manifest.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new BackupError(
      400,
      `不支持的备份包格式版本：${String(manifest.formatVersion)}`,
      "invalid_manifest"
    );
  }
  if (manifest.schemaVersion > BACKUP_CURRENT_SCHEMA_VERSION) {
    throw new BackupError(
      409,
      "数据包来自更新的版本，请先升级应用",
      "newer_version"
    );
  }

  // 2. Verify SHA-256 of database.json
  const actualDbSha256 = await sha256Hex(databaseBytes);
  if (actualDbSha256 !== manifest.databaseSha256.toLowerCase()) {
    throw new BackupError(
      400,
      "database.json SHA-256 校验失败，备份包可能已被篡改或损坏",
      "checksum_mismatch"
    );
  }

  // 3. Verify media entries match manifest checksums & binary raster magic bytes
  const normalizedChecksums = new Map<string, string>();
  for (const [key, expectedHex] of Object.entries(manifest.mediaChecksums)) {
    const normalizedKey = normalizeMediaEntryPath(key);
    if (!normalizedKey) {
      throw new BackupError(
        400,
        `manifest.json 包含非法媒体条目路径：${key}`,
        "unexpected_entry"
      );
    }
    if (normalizedChecksums.has(normalizedKey)) {
      throw new BackupError(
        400,
        `manifest.json 包含重复媒体校验条目：${normalizedKey}`,
        "duplicate_entry"
      );
    }
    normalizedChecksums.set(normalizedKey, expectedHex.toLowerCase());
  }

  if (mediaFiles.size !== normalizedChecksums.size) {
    throw new BackupError(
      400,
      `备份包媒体文件数量 (${mediaFiles.size}) 与清单 (${normalizedChecksums.size}) 不一致`,
      "checksum_mismatch"
    );
  }

  const verifiedMedia = new Map<
    string,
    { bytes: Uint8Array; detected: DetectedRasterInfo }
  >();

  for (const [entryPath, bytes] of mediaFiles.entries()) {
    const expectedSha = normalizedChecksums.get(entryPath);
    if (!expectedSha) {
      throw new BackupError(
        400,
        `备份包包含未在清单登记的媒体文件：${entryPath}`,
        "checksum_mismatch"
      );
    }

    const actualSha = await sha256Hex(bytes);
    if (actualSha !== expectedSha) {
      throw new BackupError(
        400,
        `媒体文件校验失败（可能已损坏或篡改）：${entryPath}`,
        "checksum_mismatch"
      );
    }

    const detected = detectSafeRasterMagic(bytes);
    if (!detected) {
      throw new BackupError(
        400,
        `媒体文件不是受支持的位图格式（已拒绝 SVG/HTML/未知二进制）：${entryPath}`,
        "invalid_media"
      );
    }

    const ext = entryPath.slice(entryPath.lastIndexOf(".") + 1);
    if (!isExtensionCompatibleWithDetected(ext, detected)) {
      throw new BackupError(
        400,
        `媒体文件扩展名与实际内容格式不匹配：${entryPath}`,
        "invalid_media"
      );
    }

    verifiedMedia.set(entryPath, { bytes, detected });
  }

  // 4. Parse & validate database.json
  let rawDatabase: unknown;
  try {
    rawDatabase = JSON.parse(bytesToUtf8(databaseBytes));
  } catch {
    throw new BackupError(
      400,
      "database.json 不是合法 JSON",
      "invalid_database"
    );
  }

  assertSafeBackupJson(rawDatabase, "invalid_database");

  const dumpParsed = BackupDatabaseDumpSchema.safeParse(rawDatabase);
  if (!dumpParsed.success) {
    throw new BackupError(
      400,
      `database.json 结构校验失败：${dumpParsed.error.issues
        .slice(0, 8)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
      "invalid_database"
    );
  }
  const dump = dumpParsed.data;
  for (const table of BACKUP_TABLES_IN_ORDER) {
    for (const row of dump.tables[table]) {
      for (const [key, value] of Object.entries(row)) {
        if (typeof value === "string" && (
          key.endsWith("_json") ||
          (table === "self_profiles" && SELF_PROFILE_JSON_COLUMNS.has(key))
        )) {
          parseBackupJsonField(value);
        }
      }
    }
  }

  if (dump.schemaVersion > BACKUP_CURRENT_SCHEMA_VERSION) {
    throw new BackupError(
      409,
      "数据包来自更新的版本，请先升级应用",
      "newer_version"
    );
  }
  if (dump.schemaVersion !== manifest.schemaVersion) {
    throw new BackupError(
      400,
      "manifest.json 与 database.json 的 schemaVersion 不一致",
      "invalid_manifest"
    );
  }

  const warnings: string[] = [];
  if (!manifest.includeMediaAssets && dump.tables.media_assets.length > 0) {
    warnings.push(
      `此备份包未包含图片/视频帧文件（共 ${dump.tables.media_assets.length} 条媒体记录仅保留元信息）。`
    );
  } else {
    let missingCount = 0;
    for (const row of dump.tables.media_assets) {
      const normalized = normalizeMediaEntryPath(row.file_path);
      const basename = extractSafeMediaBasename(row.file_path);
      const found =
        (normalized && verifiedMedia.has(normalized)) ||
        (basename && verifiedMedia.has(`media/${basename}`));
      if (!found) {
        missingCount += 1;
      }
    }
    if (missingCount > 0) {
      warnings.push(`有 ${missingCount} 条媒体记录在备份包中缺少对应图片文件。`);
    }
  }

  return {
    manifest,
    dump,
    mediaFiles: verifiedMedia,
    warnings,
  };
}

export async function readExistingTableCounts(
  db: DbAdapter
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of BACKUP_TABLES_IN_ORDER) {
    const row = await db.get<{ cnt: number }>(
      table === "app_settings"
        ? `SELECT COUNT(*) AS cnt FROM app_settings WHERE key IN (${APP_SETTINGS_ALLOWLIST.map(() => "?").join(", ")})`
        : `SELECT COUNT(*) AS cnt FROM ${table}`,
      table === "app_settings" ? [...APP_SETTINGS_ALLOWLIST] : []
    );
    counts[table] = Number(row?.cnt ?? 0);
  }
  counts.records =
    (counts.chat_sessions ?? 0) +
    (counts.chat_messages ?? 0) +
    (counts.memory_facts ?? 0) +
    (counts.episodic_lessons ?? 0) +
    (counts.profile_change_proposals ?? 0) +
    (counts.simulations ?? 0) +
    (counts.social_snapshots ?? 0) +
    (counts.agent_conversations ?? 0) +
    (counts.agent_messages ?? 0);
  return counts;
}

const SELF_PROFILE_JSON_COLUMNS = new Set([
  "surface_style", "core_persona", "anti_patterns", "life_profile",
]);

function parseBackupJsonField(value: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    // Older backups can contain legacy text in optional JSON columns.
    return undefined;
  }
  assertSafeBackupJson(parsed, "invalid_database");
  return parsed;
}

export async function inspectBackupArchive(
  archiveBytes: Uint8Array,
  options?: { db?: DbAdapter; limits?: BackupSizeLimits }
): Promise<BackupInspectResult> {
  const verified = await verifyBackupPackage(archiveBytes, options?.limits);
  const existingCounts = options?.db
    ? await readExistingTableCounts(options.db)
    : undefined;

  return {
    valid: true,
    manifest: verified.manifest,
    ...(verified.warnings.length > 0 ? { warnings: verified.warnings } : {}),
    ...(existingCounts ? { existingCounts } : {}),
  };
}

export interface ImportBackupArchiveOptions {
  db: DbAdapter;
  mediaStore: MediaStoreAdapter;
  limits?: BackupSizeLimits;
  createPreRestoreBackup?: () => Promise<string | null>;
  now?: Date;
}

async function insertTableRows(
  tx: DbAdapter,
  table: BackupTableName,
  rows: Record<string, unknown>[]
): Promise<void> {
  if (rows.length === 0) return;
  const cols = TABLE_COLUMNS[table];
  const colList = cols.join(", ");
  const placeholders = cols.map(() => "?").join(", ");
  const sql = `INSERT INTO ${table} (${colList}) VALUES (${placeholders})`;

  for (const row of rows) {
    const params: SqlParam[] = cols.map((col) => {
      const val = row[col];
      if (val === undefined || val === null) return null;
      if (
        typeof val === "string" ||
        typeof val === "number" ||
        typeof val === "bigint" ||
        val instanceof Uint8Array
      ) {
        return val;
      }
      return JSON.stringify(val);
    });
    await tx.run(sql, params);
  }
}

export async function importBackupArchive(
  archiveBytes: Uint8Array,
  options: ImportBackupArchiveOptions
): Promise<BackupImportResult> {
  const { db, mediaStore, createPreRestoreBackup } = options;
  const importedAt = (options.now ?? new Date()).toISOString();

  // 1. Full pre-restore verification before touching disk or DB
  const verified = await verifyBackupPackage(archiveBytes, options.limits);

  // 2. Optional safety snapshot (e.g. SQLite VACUUM INTO on Node)
  let safetyBackupPath: string | undefined;
  if (createPreRestoreBackup) {
    const created = await createPreRestoreBackup();
    if (created) {
      safetyBackupPath = created;
    }
  }

  // 3. Persist verified media buffers first via content-addressed MediaStoreAdapter
  //    (existing valid files are never clobbered on DB rollback).
  const restoredPathByEntry = new Map<string, string>();
  const restoredPathByBasename = new Map<string, string>();
  let restoredMediaCount = 0;
  const createdPaths = new Set<string>();
  let missingMediaCount = 0;

  try {

    for (const [entryPath, media] of verified.mediaFiles.entries()) {
      const saved = await mediaStore.saveBuffer({
        buffer: media.bytes,
        mimeType: media.detected.mime,
        ext: media.detected.ext,
      });
      if (saved.created) createdPaths.add(saved.filePath);
      restoredPathByEntry.set(entryPath, saved.filePath);
      const basename = entryPath.slice("media/".length).toLowerCase();
      restoredPathByBasename.set(basename, saved.filePath);
      restoredMediaCount += 1;
    }

    // Prepare rewritten media_assets rows (preserve metadata cleanly if file omitted)
    const mediaAssetsToInsert = verified.dump.tables.media_assets.map((row) => {
      const normalizedEntry = normalizeMediaEntryPath(row.file_path);
      const basename = extractSafeMediaBasename(row.file_path);
      const mappedPath =
        (normalizedEntry && restoredPathByEntry.get(normalizedEntry)) ||
        (basename && restoredPathByBasename.get(basename)) ||
        null;
      if (mappedPath) {
        return { ...row, file_path: mappedPath };
      }
      missingMediaCount += 1;
      const sanitizedFallback = basename ? `uploads/${basename}` : "";
      return { ...row, file_path: sanitizedFallback };
    });

    // Historical confirmation cards must never carry permission into a restored workspace.
    const agentMessagesToInsert = verified.dump.tables.agent_messages.map((row) => {
      const artifacts = row.artifacts_json ? parseBackupJsonField(row.artifacts_json) : undefined;
      let artifactsChanged = false;
      if (Array.isArray(artifacts)) {
        for (const artifact of artifacts) {
          if (artifact?.kind === "confirmation" && artifact.status === "pending") {
            artifact.status = "expired";
            artifactsChanged = true;
          }
        }
      }
      return {
        ...row,
        status: row.status === "streaming" ? "aborted" : row.status,
        artifacts_json: artifactsChanged ? JSON.stringify(artifacts) : row.artifacts_json,
      };
    });

    // Run registered pre-restore hooks (e.g. abort active Agent runs) before clearing the database
    for (const hook of Array.from(getBeforeBackupRestoreHooks())) {
      await hook();
    }

    // 4. Atomic transactional restore with deferred FK checks (for self-referencing contact_traits)
    await db.transaction(async (tx) => {
      await tx.exec("PRAGMA defer_foreign_keys = ON;");

      // Clear all 15 tables in reverse FK dependency order
      const settingsPlaceholders = APP_SETTINGS_ALLOWLIST.map(() => "?").join(
        ", "
      );
      for (const table of BACKUP_TABLES_REVERSE_ORDER) {
        if (table === "app_settings") {
          await tx.run(
            `DELETE FROM app_settings WHERE key IN (${settingsPlaceholders})`,
            [...APP_SETTINGS_ALLOWLIST]
          );
        } else {
          await tx.run(`DELETE FROM ${table}`);
          if (table === "memory_facts") {
            await tx.exec("DELETE FROM memory_facts_fts;");
          }
        }
      }

      // Insert validated rows in FK topological order
      for (const table of BACKUP_TABLES_IN_ORDER) {
        const rows =
          table === "media_assets"
            ? mediaAssetsToInsert
            : table === "agent_messages"
              ? agentMessagesToInsert
              : (verified.dump.tables[table] as Record<string, unknown>[]);
        await insertTableRows(tx, table, rows);
      }

      // Ensure default self_profile row always exists
      const existingSelf = await tx.get<{ id: string }>(
        "SELECT id FROM self_profiles LIMIT 1"
      );
      if (!existingSelf) {
        await tx.run(
          `INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            DEFAULT_SELF_PROFILE_SEED.id,
            DEFAULT_SELF_PROFILE_SEED.name,
            JSON.stringify(DEFAULT_SELF_PROFILE_SEED.surfaceStyle),
            JSON.stringify(DEFAULT_SELF_PROFILE_SEED.corePersona),
            JSON.stringify(DEFAULT_SELF_PROFILE_SEED.antiPatterns),
            Date.now(),
          ]
        );
      }

      // Rebuild trigram FTS5 index for memory_facts
      await tx.exec(
        "INSERT INTO memory_facts_fts(memory_facts_fts) VALUES('rebuild');"
      );

      // Explicitly enforce full FK integrity before COMMIT
      const fkViolations = await tx.all<Record<string, unknown>>(
        "PRAGMA foreign_key_check;"
      );
      if (fkViolations.length > 0) {
        throw new BackupError(
          400,
          "数据包存在无效的外键引用关系，已自动回滚",
          "fk_violation"
        );
      }
    });
  } catch (err) {
    for (const path of createdPaths) {
      try {
        const referenced = await db.get("SELECT 1 FROM media_assets WHERE file_path = ? LIMIT 1", [path]);
        if (!referenced) await mediaStore.deleteFile(path);
      } catch {
        // Preserve the original restore error and leave files with uncertain references intact.
      }
    }
    throw err;
  }

  const counts = computeBackupCounts(verified.dump.tables);

  return {
    ok: true,
    importedAt,
    mode: "replace",
    manifest: verified.manifest,
    counts,
    restoredMediaCount,
    missingMediaCount,
    ...(safetyBackupPath ? { safetyBackupPath } : {}),
    ...(verified.warnings.length > 0 ? { warnings: verified.warnings } : {}),
  };
}
