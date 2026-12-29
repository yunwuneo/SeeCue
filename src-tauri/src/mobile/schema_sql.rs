/// Exact mirror of `src/db/schema-sql.ts` (all 15 tables, indexes, FTS5 trigram
/// virtual table, triggers, and default `self_profiles` seed).
pub const CURRENT_SCHEMA_VERSION: i64 = 4;

pub const SCHEMA_DDL_STATEMENTS: &[&str] = &[
    r#"CREATE TABLE IF NOT EXISTS self_profiles (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL DEFAULT 'default',
  surface_style   TEXT NOT NULL,
  core_persona    TEXT NOT NULL,
  anti_patterns   TEXT NOT NULL,
  life_profile    TEXT,
  updated_at      INTEGER NOT NULL
);"#,
    r#"CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);"#,
    r#"CREATE TABLE IF NOT EXISTS self_style_samples (
  id              TEXT PRIMARY KEY,
  profile_id      TEXT NOT NULL REFERENCES self_profiles(id) ON DELETE CASCADE,
  scenario_tag    TEXT NOT NULL,
  context_prompt  TEXT NOT NULL,
  my_actual_reply TEXT NOT NULL,
  why_it_works    TEXT,
  created_at      INTEGER NOT NULL
);"#,
    r#"CREATE TABLE IF NOT EXISTS contacts (
  id                  TEXT PRIMARY KEY,
  nickname            TEXT NOT NULL,
  avatar_asset_id     TEXT,
  relationship_stage  TEXT NOT NULL DEFAULT 'initial',
  current_goal        TEXT,
  summary_note        TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);"#,
    r#"CREATE TABLE IF NOT EXISTS contact_traits (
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
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_contact_traits_contact ON contact_traits(contact_id, status);"#,
    r#"CREATE TABLE IF NOT EXISTS media_assets (
  id              TEXT PRIMARY KEY,
  contact_id      TEXT REFERENCES contacts(id) ON DELETE CASCADE,
  asset_type      TEXT NOT NULL,
  file_path       TEXT NOT NULL,
  sha256          TEXT NOT NULL,
  vlm_raw_json    TEXT,
  created_at      INTEGER NOT NULL
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_media_assets_sha ON media_assets(sha256);"#,
    r#"CREATE TABLE IF NOT EXISTS chat_sessions (
  id                TEXT PRIMARY KEY,
  contact_id        TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  source            TEXT NOT NULL,
  title             TEXT,
  summary           TEXT,
  mood_arc          TEXT,
  occurred_at       INTEGER,
  extraction_status TEXT NOT NULL DEFAULT 'pending',
  created_at        INTEGER NOT NULL
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_chat_sessions_contact ON chat_sessions(contact_id, created_at DESC);"#,
    r#"CREATE TABLE IF NOT EXISTS chat_messages (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  contact_id      TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  sender          TEXT NOT NULL,
  msg_type        TEXT NOT NULL DEFAULT 'text',
  content         TEXT NOT NULL,
  quoted_content  TEXT,
  seq_order       INTEGER NOT NULL,
  sent_at_label   TEXT
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, seq_order);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_chat_messages_contact ON chat_messages(contact_id);"#,
    r#"CREATE TABLE IF NOT EXISTS memory_facts (
  id                TEXT PRIMARY KEY,
  contact_id        TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  category          TEXT NOT NULL,
  fact_text         TEXT NOT NULL,
  importance        INTEGER NOT NULL DEFAULT 3,
  is_active         INTEGER NOT NULL DEFAULT 1,
  source_session_id TEXT REFERENCES chat_sessions(id) ON DELETE SET NULL,
  created_at        INTEGER NOT NULL
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_memory_facts_contact ON memory_facts(contact_id, is_active, importance DESC);"#,
    r#"CREATE VIRTUAL TABLE IF NOT EXISTS memory_facts_fts USING fts5(
  fact_id UNINDEXED,
  contact_id UNINDEXED,
  fact_text,
  tokenize = 'trigram'
);"#,
    r#"CREATE TRIGGER IF NOT EXISTS trg_memory_facts_ai AFTER INSERT ON memory_facts BEGIN
  INSERT INTO memory_facts_fts(fact_id, contact_id, fact_text)
  VALUES (new.id, new.contact_id, new.fact_text);
END;"#,
    r#"CREATE TRIGGER IF NOT EXISTS trg_memory_facts_ad AFTER DELETE ON memory_facts BEGIN
  DELETE FROM memory_facts_fts WHERE fact_id = old.id;
END;"#,
    r#"CREATE TRIGGER IF NOT EXISTS trg_memory_facts_au AFTER UPDATE ON memory_facts BEGIN
  DELETE FROM memory_facts_fts WHERE fact_id = old.id;
  INSERT INTO memory_facts_fts(fact_id, contact_id, fact_text)
  VALUES (new.id, new.contact_id, new.fact_text);
END;"#,
    r#"CREATE TABLE IF NOT EXISTS episodic_lessons (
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
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_episodic_lessons_contact ON episodic_lessons(contact_id, polarity, evidence_count DESC);"#,
    r#"CREATE TABLE IF NOT EXISTS profile_change_proposals (
  id                TEXT PRIMARY KEY,
  contact_id        TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  source_session_id TEXT REFERENCES chat_sessions(id) ON DELETE SET NULL,
  action            TEXT NOT NULL,
  target_trait_id   TEXT REFERENCES contact_traits(id) ON DELETE SET NULL,
  proposed_payload  TEXT NOT NULL,
  reasoning         TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending',
  created_at        INTEGER NOT NULL
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_proposals_contact ON profile_change_proposals(contact_id, status);"#,
    r#"CREATE TABLE IF NOT EXISTS simulations (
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
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_simulations_contact ON simulations(contact_id, created_at DESC);"#,
    r#"CREATE TABLE IF NOT EXISTS social_snapshots (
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
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_contacts_updated ON contacts(updated_at DESC);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_simulations_created ON simulations(created_at DESC);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_chat_sessions_created ON chat_sessions(created_at DESC);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_proposals_status_created ON profile_change_proposals(status, created_at DESC);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_social_snapshots_contact ON social_snapshots(contact_id, created_at DESC);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_social_snapshots_owner ON social_snapshots(owner_type, self_profile_id, created_at DESC);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_social_snapshots_created ON social_snapshots(created_at DESC);"#,
    r#"CREATE TABLE IF NOT EXISTS agent_conversations (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL DEFAULT '新对话',
  last_contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  pinned          INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_agent_conversations_list
  ON agent_conversations(pinned DESC, updated_at DESC);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_agent_conversations_contact
  ON agent_conversations(last_contact_id);"#,
    r#"CREATE TABLE IF NOT EXISTS agent_messages (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content          TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'completed'
                   CHECK (status IN ('streaming', 'completed', 'aborted', 'error')),
  attachments_json TEXT,
  tool_calls_json  TEXT,
  artifacts_json   TEXT,
  links_json       TEXT,
  error_message    TEXT,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);"#,
    r#"CREATE INDEX IF NOT EXISTS idx_agent_messages_conv
  ON agent_messages(conversation_id, created_at ASC);"#,
];

pub const DEFAULT_SELF_PROFILE_ID: &str = "default";
pub const DEFAULT_SELF_PROFILE_NAME: &str = "日常社交人格";
pub const DEFAULT_SURFACE_STYLE_JSON: &str = r#"{"sentenceLength":"短句为主，一般不超过 20 字，不喜欢发大段小作文","punctuationHabit":"句尾不爱加句号，少用感叹号，倾向用空格或直接分条","catchphrases":["笑死","确实","行吧","有一说一"],"emojiHabit":"克制使用，偶尔发一两个调侃类表情，不连续堆砌 emoji","chunkingHabit":"习惯把完整意思自然拆成 2~3 条短消息发"}"#;
pub const DEFAULT_CORE_PERSONA_JSON: &str = r#"{"humorStyle":"轻微自嘲 + 适度调侃，带点冷幽默和松弛感","expressionBoundary":"不讨好、不查户口、不急于证明自己，留有适当悬念和空间","socialVibe":"自然、真诚、略带钝感与幽默感，有自己节奏"}"#;
pub const DEFAULT_ANTI_PATTERNS_JSON: &str = r#"["禁止油腻土味情话或过度亲昵称呼（如“宝”“小可爱”）","禁止客服腔或说教式长篇大论（如“首先…其次…希望能帮到你”）","禁止堆砌感叹号和廉价情绪赞美（如“你也太棒了吧！！！”）","禁止连续抛出 2 个以上的查户口式提问"]"#;
