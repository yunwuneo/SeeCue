import Foundation

/// iCloud 云同步私有辅助表（6 张 `icloud_sync_*`）与变更捕获触发器管理。
/// 严格隔离于 15 张业务表之外，不改动 `SchemaSQL.currentSchemaVersion` 与 `.seecue` 备份格式。
public enum ICloudSyncSchema {
    public static let controlTable = "icloud_sync_control"
    public static let stateTable = "icloud_sync_state"
    public static let metaTable = "icloud_sync_meta"
    public static let dirtyTable = "icloud_sync_dirty"
    public static let inboundBufferTable = "icloud_sync_inbound_buffer"
    public static let mediaStateTable = "icloud_sync_media_state"

    /// 15 张参与同步的业务表及其主键列名映射。
    public static let primaryKeyColumnByTable: [String: String] = [
        "self_profiles": "id",
        "self_style_samples": "id",
        "app_settings": "key",
        "contacts": "id",
        "contact_traits": "id",
        "media_assets": "id",
        "chat_sessions": "id",
        "chat_messages": "id",
        "memory_facts": "id",
        "episodic_lessons": "id",
        "profile_change_proposals": "id",
        "simulations": "id",
        "social_snapshots": "id",
        "agent_conversations": "id",
        "agent_messages": "id",
    ]

    public static let tableDDLStatements: [String] = [
        """
        CREATE TABLE IF NOT EXISTS icloud_sync_control (
          id              INTEGER PRIMARY KEY CHECK (id = 1),
          capture_enabled INTEGER NOT NULL DEFAULT 0 CHECK (capture_enabled IN (0, 1)),
          suppress_depth  INTEGER NOT NULL DEFAULT 0,
          last_rev_ms     INTEGER NOT NULL DEFAULT 0,
          device_id       TEXT NOT NULL
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS icloud_sync_state (
          key        TEXT PRIMARY KEY,
          value_blob BLOB,
          value_text TEXT,
          updated_at INTEGER NOT NULL
        );
        """,
        """
        CREATE TABLE IF NOT EXISTS icloud_sync_meta (
          table_name         TEXT NOT NULL,
          row_pk             TEXT NOT NULL,
          record_name        TEXT NOT NULL,
          system_fields_blob BLOB,
          local_modified_at  INTEGER NOT NULL DEFAULT 0,
          remote_modified_at INTEGER NOT NULL DEFAULT 0,
          is_deleted         INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1)),
          deleted_at         INTEGER,
          content_hash       TEXT,
          PRIMARY KEY (table_name, row_pk)
        );
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_icloud_sync_meta_record
          ON icloud_sync_meta(record_name);
        """,
        """
        CREATE TABLE IF NOT EXISTS icloud_sync_dirty (
          table_name    TEXT NOT NULL,
          row_pk        TEXT NOT NULL,
          op            TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
          changed_at_ms INTEGER NOT NULL,
          retry_count   INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (table_name, row_pk)
        );
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_icloud_sync_dirty_changed
          ON icloud_sync_dirty(changed_at_ms ASC);
        """,
        """
        CREATE TABLE IF NOT EXISTS icloud_sync_inbound_buffer (
          record_name        TEXT PRIMARY KEY,
          table_name         TEXT NOT NULL,
          row_pk             TEXT NOT NULL,
          payload_json       TEXT,
          system_fields_blob BLOB,
          remote_modified_at INTEGER NOT NULL,
          origin_device_id   TEXT NOT NULL,
          received_at_ms     INTEGER NOT NULL,
          retry_count        INTEGER NOT NULL DEFAULT 0,
          last_error         TEXT
        );
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_icloud_sync_inbound_table
          ON icloud_sync_inbound_buffer(table_name, received_at_ms ASC);
        """,
        """
        CREATE TABLE IF NOT EXISTS icloud_sync_media_state (
          sha256             TEXT PRIMARY KEY,
          record_name        TEXT NOT NULL,
          relative_path      TEXT NOT NULL,
          file_ext           TEXT NOT NULL,
          byte_count         INTEGER NOT NULL DEFAULT 0,
          upload_state       TEXT NOT NULL DEFAULT 'pending',
          download_state     TEXT NOT NULL DEFAULT 'local',
          system_fields_blob BLOB,
          updated_at         INTEGER NOT NULL
        );
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_icloud_sync_media_upload
          ON icloud_sync_media_state(upload_state);
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_icloud_sync_media_download
          ON icloud_sync_media_state(download_state);
        """,
    ]

    /// 生成全部 15 张业务表的变更捕获触发器与 6 张父表的级联补洞触发器。
    public static func triggerDDLStatements() -> [String] {
        var statements: [String] = []
        let activeGuard = "(SELECT capture_enabled = 1 AND suppress_depth = 0 FROM icloud_sync_control WHERE id = 1)"
        let bumpRevSQL = """
          UPDATE icloud_sync_control
          SET last_rev_ms = MAX(last_rev_ms + 1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER))
          WHERE id = 1;
        """

        for table in SchemaSQL.backupTablesInOrder {
            guard let pkCol = primaryKeyColumnByTable[table] else { continue }

            let insertExtra: String
            let updateExtra: String
            let deleteExtra: String

            if table == "app_settings" {
                let allowedList = ICloudSyncConstants.appSettingsAllowlist
                    .sorted()
                    .map { "'\($0)'" }
                    .joined(separator: ", ")
                insertExtra = " AND NEW.key IN (\(allowedList))"
                updateExtra = " AND NEW.key IN (\(allowedList))"
                deleteExtra = " AND OLD.key IN (\(allowedList))"
            } else if table == "agent_messages" {
                insertExtra = " AND NEW.status != 'streaming'"
                updateExtra = " AND NEW.status != 'streaming'"
                deleteExtra = ""
            } else {
                insertExtra = ""
                updateExtra = ""
                deleteExtra = ""
            }

            // AFTER INSERT
            statements.append("""
            CREATE TRIGGER IF NOT EXISTS trg_sync_\(table)_ai
            AFTER INSERT ON \(table)
            WHEN \(activeGuard)\(insertExtra)
            BEGIN
            \(bumpRevSQL)
              INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
              VALUES ('\(table)', NEW.\(pkCol), 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0)
              ON CONFLICT(table_name, row_pk) DO UPDATE SET
                op = 'upsert',
                changed_at_ms = excluded.changed_at_ms,
                retry_count = 0;
            END;
            """)

            // AFTER UPDATE
            statements.append("""
            CREATE TRIGGER IF NOT EXISTS trg_sync_\(table)_au
            AFTER UPDATE ON \(table)
            WHEN \(activeGuard)\(updateExtra)
            BEGIN
            \(bumpRevSQL)
              INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
              VALUES ('\(table)', NEW.\(pkCol), 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0)
              ON CONFLICT(table_name, row_pk) DO UPDATE SET
                op = 'upsert',
                changed_at_ms = excluded.changed_at_ms,
                retry_count = 0;
            END;
            """)

            // AFTER DELETE
            statements.append("""
            CREATE TRIGGER IF NOT EXISTS trg_sync_\(table)_ad
            AFTER DELETE ON \(table)
            WHEN \(activeGuard)\(deleteExtra)
            BEGIN
            \(bumpRevSQL)
              INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
              VALUES ('\(table)', OLD.\(pkCol), 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0)
              ON CONFLICT(table_name, row_pk) DO UPDATE SET
                op = 'delete',
                changed_at_ms = excluded.changed_at_ms,
                retry_count = 0;
            END;
            """)
        }

        // 6 张父表的 BEFORE DELETE 级联补洞触发器（严格对照 SchemaSQL.swift 外键定义）
        // SQLite 默认 recursive_triggers = OFF，级联删除与 SET NULL 不会触发子表 AFTER 触发器。

        // 1. contacts
        statements.append("""
        CREATE TRIGGER IF NOT EXISTS trg_sync_contacts_bd_cascade
        BEFORE DELETE ON contacts
        WHEN \(activeGuard)
        BEGIN
        \(bumpRevSQL)
          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'contact_traits', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM contact_traits WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'media_assets', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM media_assets WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'chat_sessions', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM chat_sessions WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'chat_messages', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM chat_messages WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'memory_facts', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM memory_facts WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'episodic_lessons', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM episodic_lessons WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'profile_change_proposals', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM profile_change_proposals WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'simulations', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM simulations WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'social_snapshots', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM social_snapshots WHERE contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'social_snapshots', id, 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM social_snapshots
          WHERE screenshot_asset_id IN (SELECT id FROM media_assets WHERE contact_id = OLD.id)
            AND (contact_id IS NULL OR contact_id != OLD.id)
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'upsert', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'agent_conversations', id, 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM agent_conversations WHERE last_contact_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'upsert', changed_at_ms = excluded.changed_at_ms, retry_count = 0;
        END;
        """)

        // 2. chat_sessions
        statements.append("""
        CREATE TRIGGER IF NOT EXISTS trg_sync_chat_sessions_bd_cascade
        BEFORE DELETE ON chat_sessions
        WHEN \(activeGuard)
        BEGIN
        \(bumpRevSQL)
          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'chat_messages', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM chat_messages WHERE session_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'memory_facts', id, 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM memory_facts WHERE source_session_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'upsert', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'episodic_lessons', id, 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM episodic_lessons WHERE source_session_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'upsert', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'profile_change_proposals', id, 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM profile_change_proposals WHERE source_session_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'upsert', changed_at_ms = excluded.changed_at_ms, retry_count = 0;
        END;
        """)

        // 3. contact_traits
        statements.append("""
        CREATE TRIGGER IF NOT EXISTS trg_sync_contact_traits_bd_cascade
        BEFORE DELETE ON contact_traits
        WHEN \(activeGuard)
        BEGIN
        \(bumpRevSQL)
          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'contact_traits', id, 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM contact_traits WHERE supersedes_trait_id = OLD.id AND id != OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'upsert', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'profile_change_proposals', id, 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM profile_change_proposals WHERE target_trait_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'upsert', changed_at_ms = excluded.changed_at_ms, retry_count = 0;
        END;
        """)

        // 4. media_assets
        statements.append("""
        CREATE TRIGGER IF NOT EXISTS trg_sync_media_assets_bd_cascade
        BEFORE DELETE ON media_assets
        WHEN \(activeGuard)
        BEGIN
        \(bumpRevSQL)
          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'social_snapshots', id, 'upsert', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM social_snapshots WHERE screenshot_asset_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'upsert', changed_at_ms = excluded.changed_at_ms, retry_count = 0;
        END;
        """)

        // 5. agent_conversations
        statements.append("""
        CREATE TRIGGER IF NOT EXISTS trg_sync_agent_conversations_bd_cascade
        BEFORE DELETE ON agent_conversations
        WHEN \(activeGuard)
        BEGIN
        \(bumpRevSQL)
          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'agent_messages', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM agent_messages WHERE conversation_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;
        END;
        """)

        // 6. self_profiles
        statements.append("""
        CREATE TRIGGER IF NOT EXISTS trg_sync_self_profiles_bd_cascade
        BEFORE DELETE ON self_profiles
        WHEN \(activeGuard)
        BEGIN
        \(bumpRevSQL)
          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'self_style_samples', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM self_style_samples WHERE profile_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;

          INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
          SELECT 'social_snapshots', id, 'delete', (SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1), 0
          FROM social_snapshots WHERE self_profile_id = OLD.id
          ON CONFLICT(table_name, row_pk) DO UPDATE SET op = 'delete', changed_at_ms = excluded.changed_at_ms, retry_count = 0;
        END;
        """)

        return statements
    }

    /// 在数据库启动时幂等创建 6 张私有表、初始化控制行、清零崩溃残留 `suppress_depth` 并安装触发器。
    public static func bootstrap(on executor: SQLiteExecutor) throws {
        for ddl in tableDDLStatements {
            try executor.exec(ddl)
        }

        let newDeviceId = "dev_\(UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "").prefix(16))"
        try executor.run(
            """
            INSERT OR IGNORE INTO icloud_sync_control
            (id, capture_enabled, suppress_depth, last_rev_ms, device_id)
            VALUES (1, 0, 0, 0, ?)
            """,
            bindings: [.text(newDeviceId)]
        )

        // 崩溃自愈：启动时强制将 suppress_depth 重置为 0，确保本地编辑不会被永久吞掉
        try executor.exec("UPDATE icloud_sync_control SET suppress_depth = 0 WHERE id = 1;")

        for triggerSQL in triggerDDLStatements() {
            try executor.exec(triggerSQL)
        }
    }
}
