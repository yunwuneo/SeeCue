import Foundation

/// 默认自我画像种子数据，与 `src/db/schema-sql.ts` 严格一致。
public struct DefaultSelfProfileSeed: Sendable {
    public let id: String
    public let name: String
    public let surfaceStyle: SurfaceStyle
    public let corePersona: CorePersona
    public let antiPatterns: [String]
    public let lifeProfile: SelfLifeProfile

    public init(
        id: String = "default",
        name: String = "日常社交人格",
        surfaceStyle: SurfaceStyle = .default,
        corePersona: CorePersona = .default,
        antiPatterns: [String] = SelfProfileRecord.defaultAntiPatterns,
        lifeProfile: SelfLifeProfile = .empty
    ) {
        self.id = id
        self.name = name
        self.surfaceStyle = surfaceStyle
        self.corePersona = corePersona
        self.antiPatterns = antiPatterns
        self.lifeProfile = lifeProfile
    }
}

/// 纯 SQLite DDL 与默认种子定义，100% 对齐 `src/db/schema-sql.ts`（`CURRENT_SCHEMA_VERSION = 4`）。
public enum SchemaSQL {
    public static let currentSchemaVersion: Int = 4

    public static let defaultSelfProfileSeed = DefaultSelfProfileSeed()

    /// 允许纳入备份导出/恢复的 `app_settings` 键白名单（严禁包含任何 API Key 或隐私凭证）。
    public static let backupAppSettingsAllowlist: [String] = [
        "social_media_analysis",
        "ui_preferences",
    ]

    /// 15 张用户表的严格外键拓扑顺序（导出 / 插入顺序）。
    public static let backupTablesInOrder: [String] = [
        "self_profiles",
        "self_style_samples",
        "app_settings",
        "contacts",
        "contact_traits",
        "media_assets",
        "chat_sessions",
        "chat_messages",
        "memory_facts",
        "episodic_lessons",
        "profile_change_proposals",
        "simulations",
        "social_snapshots",
        "agent_conversations",
        "agent_messages",
    ]

    /// 15 张用户表的反向依赖顺序（清空顺序）。
    public static let backupTablesReverseOrder: [String] = Array(backupTablesInOrder.reversed())

    /// 每张表参与便携备份的精确列名（与 `src/lib/backup/schema.ts` 的 `TABLE_COLUMNS` 一一对应）。
    public static let tableColumns: [String: [String]] = [
        "self_profiles": [
            "id",
            "name",
            "surface_style",
            "core_persona",
            "anti_patterns",
            "life_profile",
            "updated_at",
        ],
        "self_style_samples": [
            "id",
            "profile_id",
            "scenario_tag",
            "context_prompt",
            "my_actual_reply",
            "why_it_works",
            "created_at",
        ],
        "app_settings": [
            "key",
            "value_json",
            "updated_at",
        ],
        "contacts": [
            "id",
            "nickname",
            "avatar_asset_id",
            "relationship_stage",
            "current_goal",
            "summary_note",
            "created_at",
            "updated_at",
        ],
        "contact_traits": [
            "id",
            "contact_id",
            "category",
            "trait_key",
            "trait_value",
            "source_type",
            "confidence",
            "status",
            "evidence_ref",
            "supersedes_trait_id",
            "created_at",
            "updated_at",
        ],
        "media_assets": [
            "id",
            "contact_id",
            "asset_type",
            "file_path",
            "sha256",
            "vlm_raw_json",
            "created_at",
        ],
        "chat_sessions": [
            "id",
            "contact_id",
            "source",
            "title",
            "summary",
            "mood_arc",
            "occurred_at",
            "extraction_status",
            "created_at",
        ],
        "chat_messages": [
            "id",
            "session_id",
            "contact_id",
            "sender",
            "msg_type",
            "content",
            "quoted_content",
            "seq_order",
            "sent_at_label",
        ],
        "memory_facts": [
            "id",
            "contact_id",
            "category",
            "fact_text",
            "importance",
            "is_active",
            "source_session_id",
            "created_at",
        ],
        "episodic_lessons": [
            "id",
            "contact_id",
            "polarity",
            "scenario_tag",
            "trigger_action",
            "target_reaction",
            "actionable_rule",
            "evidence_count",
            "source_session_id",
            "created_at",
        ],
        "profile_change_proposals": [
            "id",
            "contact_id",
            "source_session_id",
            "action",
            "target_trait_id",
            "proposed_payload",
            "reasoning",
            "status",
            "created_at",
        ],
        "simulations": [
            "id",
            "contact_id",
            "mode",
            "stage_snapshot",
            "user_goal",
            "input_context",
            "retrieved_refs",
            "output_json",
            "selected_option_idx",
            "user_feedback",
            "feedback_note",
            "created_at",
        ],
        "social_snapshots": [
            "id",
            "owner_type",
            "contact_id",
            "self_profile_id",
            "platform",
            "source_url",
            "resolved_url",
            "profile_json",
            "sections_json",
            "summary_json",
            "visual_insights_json",
            "archive_digest_json",
            "screenshot_asset_id",
            "status",
            "created_at",
            "updated_at",
        ],
        "agent_conversations": [
            "id",
            "title",
            "last_contact_id",
            "pinned",
            "created_at",
            "updated_at",
        ],
        "agent_messages": [
            "id",
            "conversation_id",
            "role",
            "content",
            "status",
            "attachments_json",
            "tool_calls_json",
            "artifacts_json",
            "links_json",
            "error_message",
            "created_at",
            "updated_at",
        ],
    ]

    /// 15 张实体表及对应表级索引 DDL。
    public static let tableAndIndexDDLStatements: [String] = [
        """
        CREATE TABLE IF NOT EXISTS self_profiles (
          id              TEXT PRIMARY KEY,
          name            TEXT NOT NULL DEFAULT 'default',
          surface_style   TEXT NOT NULL,
          core_persona    TEXT NOT NULL,
          anti_patterns   TEXT NOT NULL,
          life_profile    TEXT,
          updated_at      INTEGER NOT NULL
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS app_settings (
          key        TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS self_style_samples (
          id              TEXT PRIMARY KEY,
          profile_id      TEXT NOT NULL REFERENCES self_profiles(id) ON DELETE CASCADE,
          scenario_tag    TEXT NOT NULL,
          context_prompt  TEXT NOT NULL,
          my_actual_reply TEXT NOT NULL,
          why_it_works    TEXT,
          created_at      INTEGER NOT NULL
        );
        """,
        """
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
        """,
        """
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
        """,
        "CREATE INDEX IF NOT EXISTS idx_contact_traits_contact ON contact_traits(contact_id, status);",
        """
        CREATE TABLE IF NOT EXISTS media_assets (
          id              TEXT PRIMARY KEY,
          contact_id      TEXT REFERENCES contacts(id) ON DELETE CASCADE,
          asset_type      TEXT NOT NULL,
          file_path       TEXT NOT NULL,
          sha256          TEXT NOT NULL,
          vlm_raw_json    TEXT,
          created_at      INTEGER NOT NULL
        );
        """,
        "CREATE INDEX IF NOT EXISTS idx_media_assets_sha ON media_assets(sha256);",
        """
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
        """,
        "CREATE INDEX IF NOT EXISTS idx_chat_sessions_contact ON chat_sessions(contact_id, created_at DESC);",
        """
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
        """,
        "CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, seq_order);",
        "CREATE INDEX IF NOT EXISTS idx_chat_messages_contact ON chat_messages(contact_id);",
        """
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
        """,
        "CREATE INDEX IF NOT EXISTS idx_memory_facts_contact ON memory_facts(contact_id, is_active, importance DESC);",
        """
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
        """,
        "CREATE INDEX IF NOT EXISTS idx_episodic_lessons_contact ON episodic_lessons(contact_id, polarity, evidence_count DESC);",
        """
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
        """,
        "CREATE INDEX IF NOT EXISTS idx_proposals_contact ON profile_change_proposals(contact_id, status);",
        """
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
        """,
        "CREATE INDEX IF NOT EXISTS idx_simulations_contact ON simulations(contact_id, created_at DESC);",
        """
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
        """,
        "CREATE INDEX IF NOT EXISTS idx_contacts_updated ON contacts(updated_at DESC);",
        "CREATE INDEX IF NOT EXISTS idx_simulations_created ON simulations(created_at DESC);",
        "CREATE INDEX IF NOT EXISTS idx_chat_sessions_created ON chat_sessions(created_at DESC);",
        "CREATE INDEX IF NOT EXISTS idx_proposals_status_created ON profile_change_proposals(status, created_at DESC);",
        "CREATE INDEX IF NOT EXISTS idx_social_snapshots_contact ON social_snapshots(contact_id, created_at DESC);",
        "CREATE INDEX IF NOT EXISTS idx_social_snapshots_owner ON social_snapshots(owner_type, self_profile_id, created_at DESC);",
        "CREATE INDEX IF NOT EXISTS idx_social_snapshots_created ON social_snapshots(created_at DESC);",
        """
        CREATE TABLE IF NOT EXISTS agent_conversations (
          id              TEXT PRIMARY KEY,
          title           TEXT NOT NULL DEFAULT '新对话',
          last_contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
          pinned          INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
          created_at      INTEGER NOT NULL,
          updated_at      INTEGER NOT NULL
        );
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_agent_conversations_list
          ON agent_conversations(pinned DESC, updated_at DESC);
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_agent_conversations_contact
          ON agent_conversations(last_contact_id);
        """,
        """
        CREATE TABLE IF NOT EXISTS agent_messages (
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
        );
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_agent_messages_conv
          ON agent_messages(conversation_id, created_at ASC);
        """,
    ]

    /// `memory_facts_fts` 全文检索虚表（优先 `trigram`，不支持时自动回退 `unicode61`）。
    public static let memoryFactsFTSTrigramDDL = """
        CREATE VIRTUAL TABLE IF NOT EXISTS memory_facts_fts USING fts5(
          fact_id UNINDEXED,
          contact_id UNINDEXED,
          fact_text,
          tokenize = 'trigram'
        );
        """

    public static let memoryFactsFTSUnicode61DDL = """
        CREATE VIRTUAL TABLE IF NOT EXISTS memory_facts_fts USING fts5(
          fact_id UNINDEXED,
          contact_id UNINDEXED,
          fact_text,
          tokenize = 'unicode61'
        );
        """

    /// 3 个 `memory_facts` <-> `memory_facts_fts` 同步触发器。
    public static let memoryFactsFTSTriggerStatements: [String] = [
        """
        CREATE TRIGGER IF NOT EXISTS trg_memory_facts_ai AFTER INSERT ON memory_facts BEGIN
          INSERT INTO memory_facts_fts(fact_id, contact_id, fact_text)
          VALUES (new.id, new.contact_id, new.fact_text);
        END;
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_memory_facts_ad AFTER DELETE ON memory_facts BEGIN
          DELETE FROM memory_facts_fts WHERE fact_id = old.id;
        END;
        """,
        """
        CREATE TRIGGER IF NOT EXISTS trg_memory_facts_au AFTER UPDATE ON memory_facts BEGIN
          DELETE FROM memory_facts_fts WHERE fact_id = old.id;
          INSERT INTO memory_facts_fts(fact_id, contact_id, fact_text)
          VALUES (new.id, new.contact_id, new.fact_text);
        END;
        """,
    ]

    /// 完整 DDL 语句列表（默认含 `trigram` 虚表及触发器），供参考与对照。
    public static let allDDLStatements: [String] =
        tableAndIndexDDLStatements
        + [memoryFactsFTSTrigramDDL]
        + memoryFactsFTSTriggerStatements

    /// 默认 `self_profiles` 种子 JSON 字符串（`id = "default"`）。
    public static func defaultSelfProfileSeedJSON() throws -> (
        surfaceStyleJSON: String,
        corePersonaJSON: String,
        antiPatternsJSON: String,
        lifeProfileJSON: String
    ) {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let surfaceData = try encoder.encode(defaultSelfProfileSeed.surfaceStyle)
        let coreData = try encoder.encode(defaultSelfProfileSeed.corePersona)
        let antiData = try encoder.encode(defaultSelfProfileSeed.antiPatterns)
        let lifeData = try encoder.encode(defaultSelfProfileSeed.lifeProfile)
        guard
            let surfaceJSON = String(data: surfaceData, encoding: .utf8),
            let coreJSON = String(data: coreData, encoding: .utf8),
            let antiJSON = String(data: antiData, encoding: .utf8),
            let lifeJSON = String(data: lifeData, encoding: .utf8)
        else {
            throw AppError.databaseError("默认自我画像种子序列化失败")
        }
        return (surfaceJSON, coreJSON, antiJSON, lifeJSON)
    }
}
