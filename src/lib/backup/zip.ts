/**
 * Pure JS ZIP pack/unpack helpers with strict Zip-Slip, Zip-Bomb, and allowlist enforcement.
 * Zero `node:*` imports — uses `fflate` for cross-runtime compatibility.
 */

import { Unzip, UnzipInflate, UnzipPassThrough, zipSync, type Zippable } from "fflate";
import { concatBytes } from "@/lib/bytes";
import {
  ALLOWED_MEDIA_ENTRY_RE,
  BACKUP_LIMITS,
  type BackupSizeLimits,
  BackupError,
} from "./schema";

export interface ExtractedBackupZip {
  manifestBytes: Uint8Array;
  databaseBytes: Uint8Array;
  mediaFiles: Map<string, Uint8Array>;
}

/**
 * Validates and normalizes an archive entry path against Zip-Slip and the strict allowlist.
 * Only `manifest.json`, `database.json`, and `media/<hex16..64>.<jpg|jpeg|png|webp|gif>` are permitted.
 */
export function validateArchiveEntryPath(rawPath: string): string {
  if (!rawPath || typeof rawPath !== "string") {
    throw new BackupError(400, "备份包包含空文件路径条目", "invalid_archive");
  }

  for (let i = 0; i < rawPath.length; i++) {
    const code = rawPath.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new BackupError(
        400,
        "备份包包含非法控制字符路径",
        "zip_slip"
      );
    }
  }

  if (
    rawPath.startsWith("/") ||
    rawPath.includes("\\") ||
    rawPath.includes(":") ||
    rawPath.endsWith("/")
  ) {
    throw new BackupError(
      400,
      `备份包包含不安全的路径条目：${rawPath}`,
      "zip_slip"
    );
  }

  const segments = rawPath.split("/");
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
    throw new BackupError(
      400,
      `备份包包含非法相对路径条目：${rawPath}`,
      "zip_slip"
    );
  }

  if (rawPath === "manifest.json" || rawPath === "database.json") {
    return rawPath;
  }

  const mediaMatch = ALLOWED_MEDIA_ENTRY_RE.exec(rawPath);
  if (mediaMatch) {
    return `media/${mediaMatch[1]!.toLowerCase()}.${mediaMatch[2]!.toLowerCase()}`;
  }

  throw new BackupError(
    400,
    `备份包包含未允许的文件条目：${rawPath}`,
    "unexpected_entry"
  );
}

function getEntryByteLimit(normalizedPath: string): number {
  if (normalizedPath === "manifest.json") {
    return BACKUP_LIMITS.MAX_MANIFEST_BYTES;
  }
  if (normalizedPath === "database.json") {
    return BACKUP_LIMITS.MAX_DATABASE_BYTES;
  }
  return BACKUP_LIMITS.MAX_MEDIA_FILE_BYTES;
}

function assertCompressionRatio(
  entryPath: string,
  uncompressedBytes: number,
  compressedBytes: number | undefined
): void {
  if (uncompressedBytes < BACKUP_LIMITS.RATIO_CHECK_MIN_BYTES) {
    return;
  }
  if (compressedBytes === undefined || compressedBytes <= 0) {
    // Fallback check against compressed size impossible if 0/unknown from local header
    return;
  }
  if (uncompressedBytes / compressedBytes > BACKUP_LIMITS.MAX_COMPRESSION_RATIO) {
    throw new BackupError(
      400,
      `备份包文件压缩比异常（疑似炸弹文件）：${entryPath}`,
      "zip_bomb"
    );
  }
}

export function createBackupZip(input: {
  manifestBytes: Uint8Array;
  databaseBytes: Uint8Array;
  mediaFiles: Array<{ entryPath: string; bytes: Uint8Array }>;
}): Uint8Array {
  const entries: Zippable = {
    "manifest.json": [input.manifestBytes, { level: 6 }],
    "database.json": [input.databaseBytes, { level: 6 }],
  };

  for (const file of input.mediaFiles) {
    const safePath = validateArchiveEntryPath(file.entryPath);
    if (!safePath.startsWith("media/")) {
      throw new BackupError(
        400,
        `媒体条目路径无效：${file.entryPath}`,
        "unexpected_entry"
      );
    }
    // Images are already compressed — store at level 0 for speed
    entries[safePath] = [file.bytes, { level: 0 }];
  }

  return zipSync(entries);
}

export function extractAndValidateBackupZip(
  archiveBytes: Uint8Array,
  limits?: BackupSizeLimits
): ExtractedBackupZip {
  const maxArchiveBytes = Math.min(limits?.maxArchiveBytes ?? Infinity, BACKUP_LIMITS.MAX_ARCHIVE_BYTES);
  const maxExtractedBytes = Math.min(limits?.maxExtractedBytes ?? Infinity, BACKUP_LIMITS.MAX_UNCOMPRESSED_BYTES);
  if (!archiveBytes || archiveBytes.byteLength === 0) {
    throw new BackupError(400, "备份文件为空", "invalid_archive");
  }
  if (archiveBytes.byteLength > maxArchiveBytes) {
    throw new BackupError(
      413,
      `备份文件过大（最大支持 ${Math.floor(maxArchiveBytes / 1024 / 1024)} MB）`,
      "too_large"
    );
  }

  // Basic ZIP local file header magic check (PK\x03\x04) or empty archive (PK\x05\x06)
  if (
    archiveBytes.byteLength < 4 ||
    archiveBytes[0] !== 0x50 ||
    archiveBytes[1] !== 0x4b
  ) {
    throw new BackupError(
      400,
      "文件不是有效的 SeeCue 数据包（支持 .seecue / .newmeet / .zip）",
      "invalid_archive"
    );
  }

  let entryCount = 0;
  let totalUncompressedBytes = 0;
  let manifestBytes: Uint8Array | null = null;
  let databaseBytes: Uint8Array | null = null;
  const mediaFiles = new Map<string, Uint8Array>();
  const seenEntries = new Set<string>();
  let capturedError: BackupError | Error | null = null;

  const unzip = new Unzip((file) => {
    if (capturedError) return;

    try {
      entryCount += 1;
      if (entryCount > BACKUP_LIMITS.MAX_ENTRIES) {
        throw new BackupError(
          400,
          `备份包条目数量超过上限（最多 ${BACKUP_LIMITS.MAX_ENTRIES} 个）`,
          "zip_bomb"
        );
      }

      const normalizedPath = validateArchiveEntryPath(file.name);
      if (seenEntries.has(normalizedPath)) {
        throw new BackupError(
          400,
          `备份包存在重复文件条目：${normalizedPath}`,
          "duplicate_entry"
        );
      }
      seenEntries.add(normalizedPath);

      const entryLimit = getEntryByteLimit(normalizedPath);
      const declaredOriginalSize = file.originalSize;
      const declaredCompressedSize = file.size;
      const effectiveCompressedSize =
        typeof declaredCompressedSize === "number" && declaredCompressedSize > 0
          ? Math.min(declaredCompressedSize, archiveBytes.byteLength)
          : undefined;
      const safeArchiveBytes = Math.max(archiveBytes.byteLength, 1);

      if (
        typeof declaredOriginalSize === "number" &&
        declaredOriginalSize >= 0
      ) {
        if (declaredOriginalSize > entryLimit) {
          throw new BackupError(
            400,
            `备份包条目超出大小限制：${normalizedPath}`,
            "zip_bomb"
          );
        }
        if (
          totalUncompressedBytes + declaredOriginalSize > maxExtractedBytes
        ) {
          throw new BackupError(
            400,
            "备份包解压后总大小超过上限",
            "zip_bomb"
          );
        }
        assertCompressionRatio(
          normalizedPath,
          declaredOriginalSize,
          effectiveCompressedSize
        );
      }

      const chunks: Uint8Array[] = [];
      let entryBytes = 0;

      const failZip = (error: BackupError | Error): never => {
        capturedError = error;
        throw error;
      };

      file.ondata = (err, data, final) => {
        if (capturedError) throw capturedError;
        if (err) {
          failZip(
            new BackupError(
              400,
              `解压备份包失败：${err.message}`,
              "invalid_archive"
            )
          );
        }

        if (data && data.byteLength > 0) {
          entryBytes += data.byteLength;
          totalUncompressedBytes += data.byteLength;

          if (entryBytes > entryLimit) {
            failZip(
              new BackupError(
                400,
                `备份包条目实际解压大小超过限制：${normalizedPath}`,
                "zip_bomb"
              )
            );
          }
          if (totalUncompressedBytes > maxExtractedBytes) {
            failZip(
              new BackupError(
                400,
                "备份包解压后总大小超过上限",
                "zip_bomb"
              )
            );
          }
          if (
            totalUncompressedBytes > BACKUP_LIMITS.RATIO_CHECK_MIN_BYTES &&
            totalUncompressedBytes / safeArchiveBytes >
              BACKUP_LIMITS.MAX_COMPRESSION_RATIO
          ) {
            failZip(
              new BackupError(
                400,
                "备份包整体压缩比异常（疑似炸弹文件）",
                "zip_bomb"
              )
            );
          }
          if (effectiveCompressedSize !== undefined) {
            try {
              assertCompressionRatio(
                normalizedPath,
                entryBytes,
                effectiveCompressedSize
              );
            } catch (ratioErr) {
              failZip(
                ratioErr instanceof Error
                  ? ratioErr
                  : new BackupError(400, "压缩比异常", "zip_bomb")
              );
            }
          }

          // Copy chunk because fflate streaming buffers may be reused
          const copy = new Uint8Array(data.byteLength);
          copy.set(data);
          chunks.push(copy);
        }

        if (final) {
          // Secondary ratio guard against forged headers with missing compressed size
          if (
            entryBytes >= BACKUP_LIMITS.RATIO_CHECK_MIN_BYTES &&
            effectiveCompressedSize === undefined &&
            entryBytes / safeArchiveBytes > BACKUP_LIMITS.MAX_COMPRESSION_RATIO
          ) {
            failZip(
              new BackupError(
                400,
                `备份包文件压缩比异常（疑似炸弹文件）：${normalizedPath}`,
                "zip_bomb"
              )
            );
          }

          const fullBytes =
            chunks.length === 1 ? chunks[0]! : concatBytes(chunks);
          if (normalizedPath === "manifest.json") {
            manifestBytes = fullBytes;
          } else if (normalizedPath === "database.json") {
            databaseBytes = fullBytes;
          } else {
            mediaFiles.set(normalizedPath, fullBytes);
          }
        }
      };

      file.start();
    } catch (err) {
      capturedError =
        err instanceof Error
          ? err
          : new BackupError(400, "解析备份包条目失败", "invalid_archive");
    }
  });

  unzip.register(UnzipPassThrough);
  unzip.register(UnzipInflate);

  const CHUNK_SIZE = 64 * 1024;
  try {
    for (let offset = 0; offset < archiveBytes.byteLength; offset += CHUNK_SIZE) {
      if (capturedError) break;
      const end = Math.min(offset + CHUNK_SIZE, archiveBytes.byteLength);
      const isFinal = end === archiveBytes.byteLength;
      unzip.push(archiveBytes.subarray(offset, end), isFinal);
    }
  } catch (err) {
    if (capturedError) throw capturedError;
    throw new BackupError(
      400,
      `备份包结构损坏，无法解压：${err instanceof Error ? err.message : String(err)}`,
      "invalid_archive"
    );
  }

  if (capturedError) {
    throw capturedError;
  }

  if (!manifestBytes) {
    throw new BackupError(
      400,
      "备份包缺少 manifest.json 清单文件",
      "invalid_manifest"
    );
  }
  if (!databaseBytes) {
    throw new BackupError(
      400,
      "备份包缺少 database.json 数据文件",
      "invalid_database"
    );
  }

  return { manifestBytes, databaseBytes, mediaFiles };
}
