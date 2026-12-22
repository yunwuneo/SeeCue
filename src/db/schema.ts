import type { DatabaseSync } from "node:sqlite";

export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS self_profiles (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL DEFAULT 'default',
  surface_style   TEXT NOT NULL,
  core_persona    TEXT NOT NULL,
  anti_patterns   TEXT NOT NULL,
  life_profile    TEXT,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS self_style_samples (
  id              TEXT PRIMARY KEY,
  profile_id      TEXT NOT NULL REFERENCES self_profiles(id) ON DELETE CASCADE,
  scenario_tag    TEXT NOT NULL,
  context_prompt  TEXT NOT NULL,
  my_actual_reply TEXT NOT NULL,
  why_it_works    TEXT,
  created_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS contacts (
  id                  TEXT PRIMARY KEY,
  nickname            TEXT NOT NULL,
  avatar_asset_id     TEXT,
  relationship_stage  TEXT NOT NULL DEFAULT 'initial',
  current_goal        TEXT,
  summary_note        TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS contact_traits (
  id                  TEXT PRIMARY KEY,
  contact_id          TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  category            TEXT NOT NULL,
  trait_key           TEXT NOT NULL,
  trait_value         TEXT NOT NULL,
  source_type         TEXT NOT NULL,
  confidence          TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'hypothesis',
  evidence_ref        TEXT,
  supersedes_trait_id TEXT REFERENCES contact_traits(id) ON DELETE SET NULL,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contact_traits_contact ON contact_traits(contact_id, status);

CREATE TABLE IF NOT EXISTS media_assets (
  id              TEXT PRIMARY KEY,
  contact_id      TEXT REFERENCES contacts(id) ON DELETE CASCADE,
  asset_type      TEXT NOT NULL,
  file_path       TEXT NOT NULL,
  sha256          TEXT NOT NULL,
  vlm_raw_json    TEXT,
  created_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_assets_sha ON media_assets(sha256);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id                TEXT PRIMARY KEY,
  contact_id        TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  source            TEXT NOT NULL,
  title             TEXT,
  summary           TEXT,
  mood_arc          TEXT,
  occurred_at       INTEGER,
  extraction_status TEXT NOT NULL DEFAULT 'pending',
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_contact ON chat_sessions(contact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  contact_id      TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  sender          TEXT NOT NULL,
  msg_type        TEXT NOT NULL DEFAULT 'text',
  content         TEXT NOT NULL,
  quoted_content  TEXT,
  seq_order       INTEGER NOT NULL,
  sent_at_label   TEXT
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, seq_order);
CREATE INDEX IF NOT EXISTS idx_chat_messages_contact ON chat_messages(contact_id);

CREATE TABLE IF NOT EXISTS memory_facts (
  id                TEXT PRIMARY KEY,
  contact_id        TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  category          TEXT NOT NULL,
  fact_text         TEXT NOT NULL,
  importance        INTEGER NOT NULL DEFAULT 3,
  is_active         INTEGER NOT NULL DEFAULT 1,
  source_session_id TEXT REFERENCES chat_sessions(id) ON DELETE SET NULL,
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_facts_contact ON memory_facts(contact_id, is_active, importance DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS memory_facts_fts USING fts5(
  fact_id UNINDEXED,
  contact_id UNINDEXED,
  fact_text,
  tokenize = 'trigram'
);

CREATE TRIGGER IF NOT EXISTS trg_memory_facts_ai AFTER INSERT ON memory_facts BEGIN
  INSERT INTO memory_facts_fts(fact_id, contact_id, fact_text)
  VALUES (new.id, new.contact_id, new.fact_text);
END;

CREATE TRIGGER IF NOT EXISTS trg_memory_facts_ad AFTER DELETE ON memory_facts BEGIN
  DELETE FROM memory_facts_fts WHERE fact_id = old.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_memory_facts_au AFTER UPDATE ON memory_facts BEGIN
  DELETE FROM memory_facts_fts WHERE fact_id = old.id;
  INSERT INTO memory_facts_fts(fact_id, contact_id, fact_text)
  VALUES (new.id, new.contact_id, new.fact_text);
END;

CREATE TABLE IF NOT EXISTS episodic_lessons (
  id                TEXT PRIMARY KEY,
  contact_id        TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  polarity          TEXT NOT NULL,
  scenario_tag      TEXT NOT NULL,
  trigger_action    TEXT NOT NULL,
  target_reaction   TEXT NOT NULL,
  actionable_rule   TEXT NOT NULL,
  evidence_count    INTEGER NOT NULL DEFAULT 1,
  source_session_id TEXT REFERENCES chat_sessions(id) ON DELETE SET NULL,
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_episodic_lessons_contact ON episodic_lessons(contact_id, polarity, evidence_count DESC);

CREATE TABLE IF NOT EXISTS profile_change_proposals (
  id                TEXT PRIMARY KEY,
  contact_id        TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  source_session_id TEXT REFERENCES chat_sessions(id) ON DELETE SET NULL,
  action            TEXT NOT NULL,
  target_trait_id   TEXT REFERENCES contact_traits(id) ON DELETE SET NULL,
  proposed_payload  TEXT NOT NULL,
  reasoning         TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending',
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_proposals_contact ON profile_change_proposals(contact_id, status);

CREATE TABLE IF NOT EXISTS simulations (
  id                  TEXT PRIMARY KEY,
  contact_id          TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  mode                TEXT NOT NULL,
  stage_snapshot      TEXT NOT NULL,
  user_goal           TEXT,
  input_context       TEXT NOT NULL,
  retrieved_refs      TEXT,
  output_json         TEXT NOT NULL,
  selected_option_idx INTEGER,
  user_feedback       TEXT,
  feedback_note       TEXT,
  created_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_simulations_contact ON simulations(contact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS social_snapshots (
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
  screenshot_asset_id  TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  status               TEXT NOT NULL DEFAULT 'collected',
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  CHECK (
    (owner_type = 'contact' AND contact_id IS NOT NULL AND self_profile_id IS NULL) OR
    (owner_type = 'self' AND contact_id IS NULL AND self_profile_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_contacts_updated ON contacts(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_simulations_created ON simulations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_created ON chat_sessions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_proposals_status_created ON profile_change_proposals(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_snapshots_created ON social_snapshots(created_at DESC);
`;

export const DEFAULT_SELF_PROFILE_SEED = {
  id: "default",
  name: "日常社交人格",
  surfaceStyle: {
    sentenceLength: "短句为主，一般不超过 20 字，不喜欢发大段小作文",
    punctuationHabit: "句尾不爱加句号，少用感叹号，倾向用空格或直接分条",
    catchphrases: ["笑死", "确实", "行吧", "有一说一"],
    emojiHabit: "克制使用，偶尔发一两个调侃类表情，不连续堆砌 emoji",
    chunkingHabit: "习惯把完整意思自然拆成 2~3 条短消息发",
  },
  corePersona: {
    humorStyle: "轻微自嘲 + 适度调侃，带点冷幽默和松弛感",
    expressionBoundary: "不讨好、不查户口、不急于证明自己，留有适当悬念和空间",
    socialVibe: "自然、真诚、略带钝感与幽默感，有自己节奏",
  },
  antiPatterns: [
    "禁止油腻土味情话或过度亲昵称呼（如“宝”“小可爱”）",
    "禁止客服腔或说教式长篇大论（如“首先…其次…希望能帮到你”）",
    "禁止堆砌感叹号和廉价情绪赞美（如“你也太棒了吧！！！”）",
    "禁止连续抛出 2 个以上的查户口式提问",
  ],
} as const;

export function initSchema(db: DatabaseSync): void {
  db.exec(SCHEMA_SQL);

  // Idempotent migration: add life_profile column to self_profiles
  const selfProfileCols = db
    .prepare("PRAGMA table_info(self_profiles)")
    .all() as Array<{ name: string }>;
  if (!selfProfileCols.some((c) => c.name === "life_profile")) {
    db.exec("ALTER TABLE self_profiles ADD COLUMN life_profile TEXT;");
  }

  // Idempotent 12-step migration for social_snapshots (owner_type / nullable contact_id / self_profile_id / visual_insights_json)
  const snapCols = db
    .prepare("PRAGMA table_info(social_snapshots)")
    .all() as Array<{ name: string; notnull: number }>;
  const hasOwnerType = snapCols.some((c) => c.name === "owner_type");
  const hasSelfProfileId = snapCols.some((c) => c.name === "self_profile_id");
  const hasVisualInsights = snapCols.some((c) => c.name === "visual_insights_json");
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
          profile_json, sections_json, summary_json, visual_insights_json,
          screenshot_asset_id, status, created_at, updated_at
        )
        SELECT
          id, 'contact', contact_id, NULL, platform, source_url, resolved_url,
          profile_json, sections_json, summary_json, NULL,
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
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_social_snapshots_contact
        ON social_snapshots(contact_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_social_snapshots_owner
        ON social_snapshots(owner_type, self_profile_id, created_at DESC);
    `);
  }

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
