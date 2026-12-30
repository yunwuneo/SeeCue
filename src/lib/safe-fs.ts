/**
 * Node.js-only filesystem safety helpers implementing the 4-layer boundary check
 * for destructive cleanup operations (`uploads/`, `backups/`, `social-browser/`).
 */

import fs from "node:fs";
import path from "node:path";
import { getActiveDatabasePath, getDataRootDir, getDatabasePath } from "@/db";
import {
  comparePathsEqual,
  getEnvLocalFilePathSafe,
  isSameOrInsidePath,
  isStrictlyInsidePath,
  resolveRealWithExistingAncestor,
} from "@/lib/env-config";
import { AppHttpError } from "@/lib/http";

export const PRE_BACKUP_FILE_RE =
  /^pre-(?:restore|icloud-sync)-.*\.(?:db|sqlite)(?:-wal|-shm)?$/i;

const WIN_RETRY_DELAYS_MS = [80, 180, 350, 700, 1200];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableFsError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code;
  return (
    process.platform === "win32" &&
    (code === "EBUSY" || code === "EPERM" || code === "EACCES" || code === "ENOTEMPTY")
  );
}

/**
 * Validates that `targetDir` is strictly inside `dataRootDir`, is not a symlink,
 * and does not overlap any protected paths. Returns its resolved real path, or
 * `null` if it does not exist yet.
 */
export function assertSafeSubdirInsideDataRoot(
  targetDir: string,
  label: string,
  protectedPaths: Array<string | null | undefined> = []
): string | null {
  const dataRootRaw = getDataRootDir();
  const dataRootReal = resolveRealWithExistingAncestor(dataRootRaw);
  const resolvedTarget = path.resolve(targetDir);

  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(resolvedTarget);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null;
    }
    throw new AppHttpError(
      400,
      `无法访问「${label}」目录，已取消清理。`,
      "invalid_cleanup_target"
    );
  }

  if (stat.isSymbolicLink()) {
    throw new AppHttpError(
      400,
      `「${label}」目录是符号链接，出于安全考虑已拒绝清理。`,
      "symlink_rejected"
    );
  }
  if (!stat.isDirectory()) {
    throw new AppHttpError(
      400,
      `「${label}」路径不是普通目录，已拒绝清理。`,
      "invalid_cleanup_target"
    );
  }

  const targetReal = fs.realpathSync(resolvedTarget);

  if (
    comparePathsEqual(targetReal, dataRootReal) ||
    !isStrictlyInsidePath(dataRootReal, targetReal)
  ) {
    throw new AppHttpError(
      400,
      `「${label}」目录不在数据根目录内部，出于安全考虑已拒绝清理。`,
      "outside_data_root"
    );
  }

  const builtInProtected: Array<string | null | undefined> = [
    getActiveDatabasePath(),
    getDatabasePath(),
    getEnvLocalFilePathSafe(),
    ...protectedPaths,
  ];

  for (const rawProtected of builtInProtected) {
    if (!rawProtected) continue;
    let protectedReal: string;
    try {
      protectedReal = resolveRealWithExistingAncestor(rawProtected);
    } catch {
      continue;
    }
    if (
      isSameOrInsidePath(targetReal, protectedReal) ||
      isSameOrInsidePath(protectedReal, targetReal)
    ) {
      throw new AppHttpError(
        400,
        `「${label}」目录与关键系统文件或数据目录重叠，已拒绝清理。`,
        "protected_path_overlap"
      );
    }
  }

  return targetReal;
}

async function unlinkWithRetry(filePath: string): Promise<void> {
  for (let attempt = 0; attempt <= WIN_RETRY_DELAYS_MS.length; attempt++) {
    try {
      fs.unlinkSync(filePath);
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        return;
      }
      if (!isRetryableFsError(err) || attempt === WIN_RETRY_DELAYS_MS.length) {
        throw err;
      }
      await sleep(WIN_RETRY_DELAYS_MS[attempt]!);
    }
  }
}

async function rmdirWithRetry(dirPath: string): Promise<void> {
  for (let attempt = 0; attempt <= WIN_RETRY_DELAYS_MS.length; attempt++) {
    try {
      fs.rmdirSync(dirPath);
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        return;
      }
      if (!isRetryableFsError(err) || attempt === WIN_RETRY_DELAYS_MS.length) {
        throw err;
      }
      await sleep(WIN_RETRY_DELAYS_MS[attempt]!);
    }
  }
}

/**
 * Deletes only regular files directly inside a validated directory (never follows symlinks).
 * Optional `filenameFilter` restricts deletion to whitelisted filenames.
 */
export async function clearFilesInSafeDir(
  dirRealPath: string,
  options?: { filenameFilter?: RegExp }
): Promise<number> {
  let deleted = 0;
  const entries = fs.readdirSync(dirRealPath);
  for (const name of entries) {
    if (options?.filenameFilter && !options.filenameFilter.test(name)) {
      continue;
    }
    const entryPath = path.join(dirRealPath, name);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(entryPath);
    } catch {
      continue;
    }
    // Never follow symlinks or recurse into unexpected subdirectories
    if (st.isSymbolicLink() || !st.isFile()) {
      continue;
    }
    await unlinkWithRetry(entryPath);
    deleted += 1;
  }
  return deleted;
}

/**
 * Recursively removes contents of a validated directory WITHOUT following symlinks.
 * Symlink entries themselves are skipped or unlinked safely without traversing into their targets.
 */
export async function removeDirectoryTreeSafe(
  dirRealPath: string,
  options?: { removeRoot?: boolean }
): Promise<number> {
  let deleted = 0;
  const entries = fs.readdirSync(dirRealPath);
  for (const name of entries) {
    const entryPath = path.join(dirRealPath, name);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(entryPath);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) {
      // Unlink the symlink itself without traversing into its target
      await unlinkWithRetry(entryPath);
      deleted += 1;
      continue;
    }
    if (st.isDirectory()) {
      deleted += await removeDirectoryTreeSafe(entryPath, { removeRoot: true });
      continue;
    }
    if (st.isFile()) {
      await unlinkWithRetry(entryPath);
      deleted += 1;
    }
  }
  if (options?.removeRoot) {
    await rmdirWithRetry(dirRealPath);
  }
  return deleted;
}
