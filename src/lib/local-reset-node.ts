/**
 * Node.js-only orchestration for "清除本地所有数据" (Web & Windows Desktop).
 * Enforces maintenance lock, agent drain, browser shutdown, transactional wipe,
 * out-of-transaction VACUUM + WAL truncate, and 4-layer filesystem safety checks.
 */

import path from "node:path";
import "@/db/node-bootstrap";
import {
  getDataRootDir,
  resolveSocialBrowserDataDirPath,
  resolveUploadDirPath,
} from "@/db";
import { getDefaultDbAdapter } from "@/db/adapter";
import {
  abortAllActiveAgentRuns,
  beginAgentMaintenance,
  endAgentMaintenance,
} from "@/lib/agent/engine";
import { runWithMaintenanceLock } from "@/lib/backup/node-service";
import { clearAiEnvSettings } from "@/lib/env-config";
import {
  resetDatabaseForLocalReset,
  type ResetLocalDataRequest,
  type ResetLocalDataResponse,
} from "@/lib/local-reset";
import {
  assertSafeSubdirInsideDataRoot,
  clearFilesInSafeDir,
  PRE_BACKUP_FILE_RE,
} from "@/lib/safe-fs";
import {
  clearSocialBrowserDirectorySafe,
  closeSocialBrowser,
} from "@/lib/social/browser-manager";

export async function executeNodeLocalDataReset(
  params: ResetLocalDataRequest
): Promise<ResetLocalDataResponse> {
  return runWithMaintenanceLock(
    async () => {
      const warnings: string[] = [];
      let uploadsDeletedCount = 0;
      let backupsDeletedCount = 0;
      let apiKeysCleared = false;
      let socialSessionsCleared = false;

      beginAgentMaintenance();
      try {
        // 1. Drain active Agent runs and close social browser to release handles
        await abortAllActiveAgentRuns();
        await closeSocialBrowser().catch(() => {});

        const db = getDefaultDbAdapter();

        // 2. Single-transaction wipe of 15 tables + FTS5 + blank self seed + FK check
        await resetDatabaseForLocalReset(db, {
          preserveDesktopMigrationMark: !params.clearApiKeys,
        });

        // 3. Outside transaction: erase deleted pages & truncate WAL
        await db.exec("VACUUM;");
        await db.exec("PRAGMA wal_checkpoint(TRUNCATE);");

        // 4. Safe whitelisted cleanup of uploads/ and backups/
        const uploadDir = resolveUploadDirPath();
        const backupsDir = path.join(getDataRootDir(), "backups");
        const socialBrowserDir = resolveSocialBrowserDataDirPath();

        try {
          const uploadReal = assertSafeSubdirInsideDataRoot(uploadDir, "上传图片", [
            backupsDir,
            socialBrowserDir,
          ]);
          if (uploadReal) {
            uploadsDeletedCount = await clearFilesInSafeDir(uploadReal);
          }
        } catch (err) {
          warnings.push(
            err instanceof Error ? `图片目录清理未完成：${err.message}` : "图片目录清理未完成。"
          );
        }

        try {
          const backupsReal = assertSafeSubdirInsideDataRoot(backupsDir, "自动留底备份", [
            uploadDir,
            socialBrowserDir,
          ]);
          if (backupsReal) {
            backupsDeletedCount = await clearFilesInSafeDir(backupsReal, {
              filenameFilter: PRE_BACKUP_FILE_RE,
            });
          }
        } catch (err) {
          warnings.push(
            err instanceof Error ? `自动备份清理未完成：${err.message}` : "自动备份清理未完成。"
          );
        }

        // 5. Optional: clear ONLY the 8 AI whitelisted env variables
        if (params.clearApiKeys) {
          const res = await clearAiEnvSettings();
          apiKeysCleared = res.cleared;
          warnings.push(...res.warnings);
        }

        // 6. Optional: clear social-browser/ safely and reset cached hints
        if (params.clearSocialSessions) {
          try {
            await clearSocialBrowserDirectorySafe();
            socialSessionsCleared = true;
          } catch (err) {
            warnings.push(
              err instanceof Error
                ? `社交平台登录态清理未完成：${err.message}`
                : "社交平台登录态清理未完成。"
            );
          }
        }

        return {
          ok: true,
          resetAt: new Date().toISOString(),
          cleared: {
            database: true,
            uploadsDeletedCount,
            backupsDeletedCount,
            apiKeysCleared,
            socialSessionsCleared,
          },
          warnings,
        };
      } finally {
        endAgentMaintenance();
      }
    },
    {
      busyMessage: "正在执行备份、恢复或清除任务，请稍候再试。",
      busyCode: "reset_busy",
    }
  );
}
