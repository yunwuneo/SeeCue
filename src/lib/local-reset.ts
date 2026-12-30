/**
 * Shared pure TypeScript local data reset schema & atomic SQLite reset routine.
 * ZERO `node:*` imports — safe for Web, Windows Desktop, and Android SPA.
 */

import { z } from "zod";
import type { DbAdapter } from "@/db/adapter";
import { DEFAULT_SELF_PROFILE_SEED } from "@/db/schema-sql";
import { BACKUP_TABLES_REVERSE_ORDER } from "@/lib/backup/schema";

export const ResetLocalDataRequestSchema = z
  .object({
    confirmPhrase: z.literal("RESET_LOCAL_DATA"),
    clearApiKeys: z.boolean().default(false),
    clearSocialSessions: z.boolean().default(false),
  })
  .strict();

export type ResetLocalDataRequest = z.infer<typeof ResetLocalDataRequestSchema>;

export interface ResetLocalDataResponse {
  ok: true;
  resetAt: string;
  cleared: {
    database: true;
    uploadsDeletedCount: number;
    backupsDeletedCount: number;
    apiKeysCleared: boolean;
    socialSessionsCleared: boolean;
  };
  warnings: string[];
}

export interface ResetDatabaseOptions {
  /**
   * When true, preserves the one-shot desktop model defaults migration mark
   * (`ai_model_defaults_migrated_v2`) so subsequent Settings reads do not
   * silently rewrite a user-customized `config.env`.
   */
  preserveDesktopMigrationMark?: boolean;
}

/**
 * Clears all 15 user tables + `memory_facts_fts` inside a single immediate transaction
 * with `defer_foreign_keys = ON`, re-seeds blank `DEFAULT_SELF_PROFILE_SEED` (no `life_profile`),
 * rebuilds `memory_facts_fts`, and verifies `PRAGMA foreign_key_check` before committing.
 *
 * Caller MUST execute `VACUUM; PRAGMA wal_checkpoint(TRUNCATE);` outside this transaction.
 */
export async function resetDatabaseForLocalReset(
  db: DbAdapter,
  options?: ResetDatabaseOptions
): Promise<void> {
  const now = Date.now();
  await db.transaction(async (tx) => {
    await tx.exec("PRAGMA defer_foreign_keys = ON;");

    for (const table of BACKUP_TABLES_REVERSE_ORDER) {
      if (options?.preserveDesktopMigrationMark && table === "app_settings") {
        await tx.exec(
          `DELETE FROM "app_settings" WHERE key != 'ai_model_defaults_migrated_v2';`
        );
        continue;
      }
      await tx.exec(`DELETE FROM "${table}";`);
    }

    // Explicitly wipe FTS5 index table as well
    await tx.exec("DELETE FROM memory_facts_fts;");

    // Re-seed default blank self profile (without life_profile)
    await tx.run(
      `INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, life_profile, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      [
        DEFAULT_SELF_PROFILE_SEED.id,
        DEFAULT_SELF_PROFILE_SEED.name,
        JSON.stringify(DEFAULT_SELF_PROFILE_SEED.surfaceStyle),
        JSON.stringify(DEFAULT_SELF_PROFILE_SEED.corePersona),
        JSON.stringify(DEFAULT_SELF_PROFILE_SEED.antiPatterns),
        now,
      ]
    );

    // Rebuild FTS5 index to ensure zero stale tokens remain
    await tx.exec("INSERT INTO memory_facts_fts(memory_facts_fts) VALUES('rebuild');");

    const fkIssues = await tx.all<Record<string, unknown>>("PRAGMA foreign_key_check;");
    if (fkIssues.length > 0) {
      throw new Error(
        `重置数据库后外键校验失败（${fkIssues.length} 处异常），已自动回滚。`
      );
    }
  });
}
