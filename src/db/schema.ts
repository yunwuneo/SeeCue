import type { DatabaseSync } from "node:sqlite";
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SELF_PROFILE_SEED,
  SCHEMA_DDL_STATEMENTS,
  SCHEMA_SQL,
} from "./schema-sql";

export {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SELF_PROFILE_SEED,
  SCHEMA_DDL_STATEMENTS,
  SCHEMA_SQL,
};

export function initSchema(db: DatabaseSync): void {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  for (const stmt of SCHEMA_DDL_STATEMENTS) {
    // Defer owner_type index until after legacy social_snapshots migration
    if (stmt.includes("idx_social_snapshots_owner")) continue;
    db.exec(stmt);
  }

  // Idempotent migration: add life_profile column to self_profiles
  const selfProfileCols = db
    .prepare("PRAGMA table_info(self_profiles)")
    .all() as Array<{ name: string }>;
  if (!selfProfileCols.some((c) => c.name === "life_profile")) {
    db.exec("ALTER TABLE self_profiles ADD COLUMN life_profile TEXT;");
  }

  // Idempotent 12-step migration for social_snapshots (owner_type / nullable contact_id / self_profile_id / visual_insights_json / archive_digest_json)
  const snapCols = db
    .prepare("PRAGMA table_info(social_snapshots)")
    .all() as Array<{ name: string; notnull: number }>;
  const hasOwnerType = snapCols.some((c) => c.name === "owner_type");
  const hasSelfProfileId = snapCols.some((c) => c.name === "self_profile_id");
  const hasVisualInsights = snapCols.some((c) => c.name === "visual_insights_json");
  const hasArchiveDigest = snapCols.some((c) => c.name === "archive_digest_json");
  const contactIdCol = snapCols.find((c) => c.name === "contact_id");
  const contactIdNotNull = contactIdCol ? Number(contactIdCol.notnull) === 1 : false;

  if (!hasOwnerType || !hasSelfProfileId || contactIdNotNull) {
    db.exec("PRAGMA foreign_keys = OFF;");
    try {
      db.exec("BEGIN IMMEDIATE;");
      db.exec("DROP TABLE IF EXISTS social_snapshots_v2_tmp;");
      db.exec(`
        CREATE TABLE social_snapshots_v2_tmp (
          id                   TEXT PRIMARY KEY,
          owner_type           TEXT NOT NULL DEFAULT 'contact' CHECK (owner_type IN ('contact', 'self')),
          contact_id           TEXT REFERENCES contacts(id) ON DELETE CASCADE,
          self_profile_id      TEXT REFERENCES self_profiles(id) ON DELETE CASCADE,
          platform             TEXT NOT NULL,
          source_url           TEXT NOT NULL,
          resolved_url         TEXT NOT NULL,
          profile_json         TEXT NOT NULL,
          sections_json        TEXT NOT NULL,
          summary_json         TEXT,
          visual_insights_json TEXT,
          archive_digest_json  TEXT,
          screenshot_asset_id  TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
          status               TEXT NOT NULL DEFAULT 'collected',
          created_at           INTEGER NOT NULL,
          updated_at           INTEGER NOT NULL,
          CHECK (
            (owner_type = 'contact' AND contact_id IS NOT NULL AND self_profile_id IS NULL) OR
            (owner_type = 'self' AND contact_id IS NULL AND self_profile_id IS NOT NULL)
          )
        );
      `);
      db.exec(`
        INSERT INTO social_snapshots_v2_tmp (
          id, owner_type, contact_id, self_profile_id, platform, source_url, resolved_url,
          profile_json, sections_json, summary_json, visual_insights_json, archive_digest_json,
          screenshot_asset_id, status, created_at, updated_at
        )
        SELECT
          id, 'contact', contact_id, NULL, platform, source_url, resolved_url,
          profile_json, sections_json, summary_json,
          ${hasVisualInsights ? "visual_insights_json" : "NULL"},
          ${hasArchiveDigest ? "archive_digest_json" : "NULL"},
          screenshot_asset_id, status, created_at, updated_at
        FROM social_snapshots;
      `);
      db.exec("DROP TABLE social_snapshots;");
      db.exec("ALTER TABLE social_snapshots_v2_tmp RENAME TO social_snapshots;");
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_social_snapshots_contact
          ON social_snapshots(contact_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_social_snapshots_owner
          ON social_snapshots(owner_type, self_profile_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_social_snapshots_created
          ON social_snapshots(created_at DESC);
      `);
      const fkIssues = db
        .prepare("PRAGMA foreign_key_check(social_snapshots)")
        .all();
      if (fkIssues.length > 0) {
        throw new Error(
          `social_snapshots migration foreign key check failed: ${JSON.stringify(fkIssues)}`
        );
      }
      db.exec("COMMIT;");
    } catch (err) {
      try {
        db.exec("ROLLBACK;");
      } catch {
        // Ignore rollback error if no active transaction
      }
      throw err;
    } finally {
      db.exec("PRAGMA foreign_keys = ON;");
    }
  } else {
    if (!hasVisualInsights) {
      db.exec("ALTER TABLE social_snapshots ADD COLUMN visual_insights_json TEXT;");
    }
    if (!hasArchiveDigest) {
      db.exec("ALTER TABLE social_snapshots ADD COLUMN archive_digest_json TEXT;");
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_social_snapshots_contact
        ON social_snapshots(contact_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_social_snapshots_owner
        ON social_snapshots(owner_type, self_profile_id, created_at DESC);
    `);
  }

  db.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);

  // Seed default self_profile if empty so user can edit immediately
  const existing = db.prepare("SELECT id FROM self_profiles LIMIT 1").get();
  if (!existing) {
    const now = Date.now();
    db.prepare(
      `INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      DEFAULT_SELF_PROFILE_SEED.id,
      DEFAULT_SELF_PROFILE_SEED.name,
      JSON.stringify(DEFAULT_SELF_PROFILE_SEED.surfaceStyle),
      JSON.stringify(DEFAULT_SELF_PROFILE_SEED.corePersona),
      JSON.stringify(DEFAULT_SELF_PROFILE_SEED.antiPatterns),
      now
    );
  }
}
