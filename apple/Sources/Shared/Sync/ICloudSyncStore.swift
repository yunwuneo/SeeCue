import Foundation

/// `icloud_sync_meta` 单行记录快照。
public struct ICloudMetaEntry: Sendable, Equatable {
    public let tableName: String
    public let rowPK: String
    public let recordName: String
    public let systemFieldsBlob: Data?
    public let localModifiedAt: Int64
    public let remoteModifiedAt: Int64
    public let isDeleted: Bool
    public let deletedAt: Int64?
    public let contentHash: String?
}

/// 负责全部 6 张 `icloud_sync_*` 私有表的读写、脏队列调度、全量对账与入站批量不动点应用。
public final class ICloudSyncStore: Sendable {
    public let database: SQLiteDatabase
    public let appPaths: AppPaths

    private static let maxInboundDrainRounds = 4
    public static let maxInboundBufferRetryCount = 5
    public static let maxRecordRetryCount = 5

    /// 必填外键检查表（子表 -> [(外键列, 父表)]），严格对齐 `SchemaSQL.swift`。
    private static let requiredForeignKeysByTable: [String: [(column: String, parentTable: String)]] = [
        "self_style_samples": [("profile_id", "self_profiles")],
        "contact_traits": [("contact_id", "contacts")],
        "chat_sessions": [("contact_id", "contacts")],
        "chat_messages": [("session_id", "chat_sessions"), ("contact_id", "contacts")],
        "memory_facts": [("contact_id", "contacts")],
        "episodic_lessons": [("contact_id", "contacts")],
        "profile_change_proposals": [("contact_id", "contacts")],
        "simulations": [("contact_id", "contacts")],
        "agent_messages": [("conversation_id", "agent_conversations")],
    ]

    /// 可空外键列检查表（末轮仍缺失父记录时置 `NULL` 安全落库）。
    private static let nullableForeignKeysByTable: [String: [(column: String, parentTable: String)]] = [
        "contact_traits": [("supersedes_trait_id", "contact_traits")],
        "media_assets": [("contact_id", "contacts")],
        "memory_facts": [("source_session_id", "chat_sessions")],
        "episodic_lessons": [("source_session_id", "chat_sessions")],
        "profile_change_proposals": [
            ("source_session_id", "chat_sessions"),
            ("target_trait_id", "contact_traits"),
        ],
        "social_snapshots": [
            ("screenshot_asset_id", "media_assets"),
        ],
        "agent_conversations": [("last_contact_id", "contacts")],
    ]

    public init(database: SQLiteDatabase, appPaths: AppPaths) {
        self.database = database
        self.appPaths = appPaths
    }

    // MARK: - Control & State Helpers

    public func loadDeviceId() async throws -> String {
        try await database.execute { exec in
            try exec.queryOne("SELECT device_id FROM icloud_sync_control WHERE id = 1")?
                .optionalString("device_id") ?? "dev_unknown"
        }
    }

    public func isCaptureEnabled() async throws -> Bool {
        try await database.execute { exec in
            try exec.scalarInt("SELECT capture_enabled FROM icloud_sync_control WHERE id = 1") == 1
        }
    }

    public func setCaptureEnabled(_ enabled: Bool) async throws {
        try await database.execute { exec in
            try exec.run(
                "UPDATE icloud_sync_control SET capture_enabled = ? WHERE id = 1",
                bindings: [.integer(enabled ? 1 : 0)]
            )
        }
    }

    public func loadStateText(key: String) async throws -> String? {
        try await database.execute { exec in
            try exec.queryOne(
                "SELECT value_text FROM icloud_sync_state WHERE key = ?",
                bindings: [.text(key)]
            )?.optionalString("value_text")
        }
    }

    public func saveStateText(key: String, value: String?) async throws {
        let now = Int64.nowUnixMilliseconds()
        try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO icloud_sync_state (key, value_blob, value_text, updated_at)
                VALUES (?, NULL, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                  value_text = excluded.value_text,
                  updated_at = excluded.updated_at
                """,
                bindings: [.text(key), SQLiteValue(value), .integer(now)]
            )
        }
    }

    public func loadStateBlob(key: String) async throws -> Data? {
        try await database.execute { exec in
            try exec.queryOne(
                "SELECT value_blob FROM icloud_sync_state WHERE key = ?",
                bindings: [.text(key)]
            )?.data("value_blob")
        }
    }

    public func saveStateBlob(key: String, value: Data?) async throws {
        let now = Int64.nowUnixMilliseconds()
        try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO icloud_sync_state (key, value_blob, value_text, updated_at)
                VALUES (?, ?, NULL, ?)
                ON CONFLICT(key) DO UPDATE SET
                  value_blob = excluded.value_blob,
                  updated_at = excluded.updated_at
                """,
                bindings: [.text(key), SQLiteValue(value), .integer(now)]
            )
        }
    }

    public func loadBoolState(key: String, default fallback: Bool = false) async throws -> Bool {
        guard let text = try await loadStateText(key: key)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased() else {
            return fallback
        }
        return text == "true" || text == "1"
    }

    public func saveBoolState(key: String, value: Bool) async throws {
        try await saveStateText(key: key, value: value ? "true" : "false")
    }

    public func loadInt64State(key: String) async throws -> Int64? {
        guard let text = try await loadStateText(key: key) else { return nil }
        return Int64(text)
    }

    public func saveInt64State(key: String, value: Int64) async throws {
        try await saveStateText(key: key, value: String(value))
    }

    public func deleteState(key: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM icloud_sync_state WHERE key = ?", bindings: [.text(key)])
        }
    }

    public func pendingDirtyCount(includeMediaUploads: Bool = true) async throws -> Int {
        try await database.execute { exec in
            let entityCount = try exec.scalarInt("SELECT COUNT(*) FROM icloud_sync_dirty")
            let mediaCount: Int
            if includeMediaUploads {
                mediaCount = try exec.scalarInt(
                    "SELECT COUNT(*) FROM icloud_sync_media_state WHERE upload_state IN ('pending', 'delete_pending')"
                )
            } else {
                mediaCount = try exec.scalarInt(
                    "SELECT COUNT(*) FROM icloud_sync_media_state WHERE upload_state = 'delete_pending'"
                )
            }
            return entityCount + mediaCount
        }
    }

    public func isLocalSelfProfileCustomized() async throws -> Bool {
        try await database.execute { exec in
            Self.isLocalSelfProfileCustomizedSync(exec: exec)
        }
    }

    public func bufferedInboundCount() async throws -> Int {
        try await database.execute { exec in
            try exec.scalarInt("SELECT COUNT(*) FROM icloud_sync_inbound_buffer")
        }
    }

    public func fetchBufferedAgentConversationIds() async throws -> Set<String> {
        try await database.execute { exec in
            let rows = try exec.query(
                "SELECT payload_json FROM icloud_sync_inbound_buffer WHERE table_name = 'agent_messages' AND payload_json IS NOT NULL"
            )
            var result = Set<String>()
            for row in rows {
                if let json = row.optionalString("payload_json"),
                   let decoded = try? ICloudRecordCodec.decodeRow(from: json),
                   let convId = decoded["conversation_id"]?.stringValue,
                   !convId.isEmpty {
                    result.insert(convId)
                }
            }
            return result
        }
    }

    /// 账号切换或关闭同步时安全清空全部同步元数据，**绝不触碰 15 张业务表**。
    public func clearAllSyncMetadata() async throws {
        try await database.inTransaction { exec in
            try exec.exec("UPDATE icloud_sync_control SET capture_enabled = 0, suppress_depth = 0 WHERE id = 1;")
            try exec.exec("DELETE FROM icloud_sync_state;")
            try exec.exec("DELETE FROM icloud_sync_meta;")
            try exec.exec("DELETE FROM icloud_sync_dirty;")
            try exec.exec("DELETE FROM icloud_sync_inbound_buffer;")
            try exec.exec("DELETE FROM icloud_sync_media_state;")
        }
    }

    // MARK: - Meta & Row Reading

    public func fetchRow(table: String, pk: String) async throws -> [String: BackupJSONValue]? {
        try await database.execute { exec in
            try Self.fetchRowSync(table: table, pk: pk, exec: exec)
        }
    }

    public func fetchMeta(table: String, pk: String) async throws -> ICloudMetaEntry? {
        try await database.execute { exec in
            try Self.fetchMetaSync(table: table, pk: pk, exec: exec)
        }
    }

    public func fetchMeta(byRecordName recordName: String) async throws -> ICloudMetaEntry? {
        try await database.execute { exec in
            guard let row = try exec.queryOne(
                "SELECT * FROM icloud_sync_meta WHERE record_name = ?",
                bindings: [.text(recordName)]
            ) else {
                return nil
            }
            return Self.mapMeta(row)
        }
    }

    public func fetchDirtyBatch(
        limit: Int = 200,
        maxRetryCount: Int = ICloudSyncStore.maxRecordRetryCount
    ) async throws -> [ICloudDirtyEntry] {
        try await database.execute { exec in
            let rows = try exec.query(
                """
                SELECT table_name, row_pk, op, changed_at_ms, retry_count
                FROM icloud_sync_dirty
                WHERE retry_count < ?
                ORDER BY changed_at_ms ASC
                LIMIT ?
                """,
                bindings: [.integer(Int64(max(1, maxRetryCount))), .integer(Int64(max(1, limit)))]
            )

            let forwardIndex = Dictionary(uniqueKeysWithValues: SchemaSQL.backupTablesInOrder.enumerated().map { ($1, $0) })
            let entries = rows.map { row in
                ICloudDirtyEntry(
                    tableName: row.string("table_name"),
                    rowPK: row.string("row_pk"),
                    op: row.string("op"),
                    changedAtMs: row.int64("changed_at_ms"),
                    retryCount: row.int("retry_count")
                )
            }

            // 正向拓扑排 upsert，反向拓扑排 delete
            let upserts = entries.filter { $0.op == "upsert" }.sorted {
                let lhs = forwardIndex[$0.tableName] ?? 999
                let rhs = forwardIndex[$1.tableName] ?? 999
                if lhs != rhs { return lhs < rhs }
                return $0.changedAtMs < $1.changedAtMs
            }
            let deletes = entries.filter { $0.op == "delete" }.sorted {
                let lhs = forwardIndex[$0.tableName] ?? -1
                let rhs = forwardIndex[$1.tableName] ?? -1
                if lhs != rhs { return lhs > rhs }
                return $0.changedAtMs < $1.changedAtMs
            }
            return upserts + deletes
        }
    }

    public func removeDirty(table: String, pk: String, ifChangedAtAtMost maxChangedAtMs: Int64? = nil) async throws {
        try await database.execute { exec in
            if let maxChangedAtMs {
                try exec.run(
                    "DELETE FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ? AND changed_at_ms <= ?",
                    bindings: [.text(table), .text(pk), .integer(maxChangedAtMs)]
                )
            } else {
                try exec.run(
                    "DELETE FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ?",
                    bindings: [.text(table), .text(pk)]
                )
            }
        }
    }

    public func markEntitySent(
        table: String,
        pk: String,
        recordName: String,
        systemFieldsBlob: Data?,
        modifiedAt: Int64,
        isDeleted: Bool,
        contentHash: String?,
        sentChangedAtMs: Int64
    ) async throws {
        try await database.inTransaction { exec in
            try Self.upsertMetaSync(
                table: table,
                pk: pk,
                recordName: recordName,
                systemFieldsBlob: systemFieldsBlob,
                localModifiedAt: modifiedAt,
                remoteModifiedAt: modifiedAt,
                isDeleted: isDeleted,
                deletedAt: isDeleted ? modifiedAt : nil,
                contentHash: contentHash,
                exec: exec
            )
            try exec.run(
                "DELETE FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ? AND changed_at_ms <= ?",
                bindings: [.text(table), .text(pk), .integer(sentChangedAtMs)]
            )
        }
    }

    /// 清空单条实体的过期 `system_fields_blob`（遇 `CKError.unknownItem` 时调用）。
    public func clearEntitySystemFields(table: String, pk: String) async throws {
        try await database.execute { exec in
            try exec.run(
                "UPDATE icloud_sync_meta SET system_fields_blob = NULL WHERE table_name = ? AND row_pk = ?",
                bindings: [.text(table), .text(pk)]
            )
        }
    }

    /// 清空单条媒体的过期 `system_fields_blob`（遇 `CKError.unknownItem` 时调用）。
    public func clearMediaSystemFields(sha256: String) async throws {
        try await database.execute { exec in
            try exec.run(
                "UPDATE icloud_sync_media_state SET system_fields_blob = NULL WHERE sha256 = ?",
                bindings: [.text(sha256.lowercased())]
            )
        }
    }

    /// 重建 Zone 前清空全部实体与媒体记录的过期 `system_fields_blob`。
    public func clearAllSystemFieldsForZoneReset() async throws {
        try await database.inTransaction { exec in
            try exec.exec("UPDATE icloud_sync_meta SET system_fields_blob = NULL;")
            try exec.exec("UPDATE icloud_sync_media_state SET system_fields_blob = NULL;")
        }
    }

    @discardableResult
    public func bumpDirtyRetry(table: String, pk: String) async throws -> Int {
        try await database.execute { exec in
            try exec.run(
                "UPDATE icloud_sync_dirty SET retry_count = retry_count + 1 WHERE table_name = ? AND row_pk = ?",
                bindings: [.text(table), .text(pk)]
            )
            return try exec.queryOne(
                "SELECT retry_count FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ?",
                bindings: [.text(table), .text(pk)]
            )?.int("retry_count") ?? 1
        }
    }

    public func resetExhaustedDirtyRetries(threshold: Int = ICloudSyncStore.maxRecordRetryCount) async throws {
        let now = Int64.nowUnixMilliseconds()
        try await database.inTransaction { exec in
            try exec.run(
                "UPDATE icloud_sync_dirty SET retry_count = 0 WHERE retry_count >= ?",
                bindings: [.integer(Int64(threshold))]
            )
            try exec.run(
                "UPDATE icloud_sync_media_state SET upload_state = 'pending', updated_at = ? WHERE upload_state = 'failed'",
                bindings: [.integer(now)]
            )
        }
    }

    public func enqueueDirty(table: String, pk: String, op: String, changedAtMs: Int64? = nil) async throws {
        try await database.execute { exec in
            let ts: Int64
            if let changedAtMs {
                ts = changedAtMs
            } else {
                ts = try Self.bumpAndReadRevMs(exec: exec)
            }
            try exec.run(
                """
                INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
                VALUES (?, ?, ?, ?, 0)
                ON CONFLICT(table_name, row_pk) DO UPDATE SET
                  op = excluded.op,
                  changed_at_ms = excluded.changed_at_ms,
                  retry_count = 0
                """,
                bindings: [.text(table), .text(pk), .text(op), .integer(ts)]
            )
        }
    }

    // MARK: - Media State Helpers

    public func enqueueMediaAssetsForUploadIfNeeded(includeUploads: Bool = true) async throws -> Int {
        let paths = self.appPaths
        return try await database.inTransaction { exec in
            let now = Int64.nowUnixMilliseconds()
            var enqueued = 0

            if includeUploads {
                let rows = try exec.query("SELECT DISTINCT sha256, file_path FROM media_assets WHERE sha256 IS NOT NULL AND sha256 != ''")

                for row in rows {
                    let sha = row.string("sha256").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                    guard sha.count == 64 else { continue }
                    let rawPath = row.string("file_path")

                    let existing = try exec.queryOne(
                        "SELECT upload_state FROM icloud_sync_media_state WHERE sha256 = ?",
                        bindings: [.text(sha)]
                    )
                    if let existingState = existing?.optionalString("upload_state"),
                       existingState == "uploaded" || existingState == "pending" || existingState == "failed" {
                        continue
                    }

                    guard let fileURL = paths.resolveUploadURL(for: rawPath),
                          FileManager.default.fileExists(atPath: fileURL.path),
                          let attrs = try? FileManager.default.attributesOfItem(atPath: fileURL.path),
                          let byteCount = (attrs[.size] as? NSNumber)?.int64Value,
                          byteCount > 0,
                          byteCount <= Int64(LocalMediaStore.maxMediaFileBytes) else {
                        continue
                    }

                    let relPath = paths.relativeUploadPath(for: fileURL.lastPathComponent) ?? rawPath
                    let ext = fileURL.pathExtension.lowercased().isEmpty ? "jpg" : fileURL.pathExtension.lowercased()
                    let recordName = ICloudRecordCodec.mediaRecordName(sha256: sha)

                    try exec.run(
                        """
                        INSERT INTO icloud_sync_media_state
                        (sha256, record_name, relative_path, file_ext, byte_count, upload_state, download_state, system_fields_blob, updated_at)
                        VALUES (?, ?, ?, ?, ?, 'pending', 'local', NULL, ?)
                        ON CONFLICT(sha256) DO UPDATE SET
                          relative_path = excluded.relative_path,
                          file_ext = excluded.file_ext,
                          byte_count = excluded.byte_count,
                          upload_state = CASE WHEN upload_state = 'uploaded' THEN 'uploaded' ELSE 'pending' END,
                          download_state = 'local',
                          updated_at = excluded.updated_at
                        """,
                        bindings: [
                            .text(sha),
                            .text(recordName),
                            .text(relPath),
                            .text(ext),
                            .integer(byteCount),
                            .integer(now),
                        ]
                    )
                    enqueued += 1
                }
            }

            // 无论是否开启图片上传，引用计数归零的已上传媒体均应标为待删除
            let uploadedRows = try exec.query(
                "SELECT sha256 FROM icloud_sync_media_state WHERE upload_state = 'uploaded'"
            )
            for row in uploadedRows {
                let sha = row.string("sha256")
                let refCount = try exec.scalarInt(
                    "SELECT COUNT(*) FROM media_assets WHERE LOWER(sha256) = ?",
                    bindings: [.text(sha.lowercased())]
                )
                if refCount == 0 {
                    try exec.run(
                        "UPDATE icloud_sync_media_state SET upload_state = 'delete_pending', updated_at = ? WHERE sha256 = ?",
                        bindings: [.integer(now), .text(sha)]
                    )
                    enqueued += 1
                }
            }

            return enqueued
        }
    }

    public func fetchPendingMediaUploads(limit: Int = 15) async throws -> [ICloudMediaStateEntry] {
        try await database.execute { exec in
            let rows = try exec.query(
                """
                SELECT * FROM icloud_sync_media_state
                WHERE upload_state = 'pending'
                ORDER BY updated_at ASC
                LIMIT ?
                """,
                bindings: [.integer(Int64(max(1, limit)))]
            )
            return rows.map(Self.mapMediaState)
        }
    }

    public func fetchPendingMediaDeletes(limit: Int = 20) async throws -> [ICloudMediaStateEntry] {
        try await database.execute { exec in
            let rows = try exec.query(
                """
                SELECT * FROM icloud_sync_media_state
                WHERE upload_state = 'delete_pending'
                ORDER BY updated_at ASC
                LIMIT ?
                """,
                bindings: [.integer(Int64(max(1, limit)))]
            )
            return rows.map(Self.mapMediaState)
        }
    }

    public func fetchMediaState(byRecordName recordName: String) async throws -> ICloudMediaStateEntry? {
        try await database.execute { exec in
            guard let row = try exec.queryOne(
                "SELECT * FROM icloud_sync_media_state WHERE record_name = ?",
                bindings: [.text(recordName)]
            ) else {
                return nil
            }
            return Self.mapMediaState(row)
        }
    }

    public func markMediaUploaded(sha256: String, recordName: String, systemFieldsBlob: Data?) async throws {
        let now = Int64.nowUnixMilliseconds()
        try await database.execute { exec in
            try exec.run(
                """
                UPDATE icloud_sync_media_state
                SET record_name = ?, upload_state = 'uploaded', system_fields_blob = ?, updated_at = ?
                WHERE sha256 = ?
                """,
                bindings: [.text(recordName), SQLiteValue(systemFieldsBlob), .integer(now), .text(sha256.lowercased())]
            )
        }
    }

    public func markMediaDeleted(sha256: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM icloud_sync_media_state WHERE sha256 = ?", bindings: [.text(sha256.lowercased())])
        }
    }

    public func markMediaUploadFailed(sha256: String) async throws {
        let now = Int64.nowUnixMilliseconds()
        try await database.execute { exec in
            try exec.run(
                "UPDATE icloud_sync_media_state SET upload_state = 'failed', updated_at = ? WHERE sha256 = ?",
                bindings: [.integer(now), .text(sha256.lowercased())]
            )
        }
    }

    public func recordDownloadedMedia(
        sha256: String,
        recordName: String,
        relativePath: String,
        fileExt: String,
        byteCount: Int64,
        systemFieldsBlob: Data?
    ) async throws {
        let now = Int64.nowUnixMilliseconds()
        try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO icloud_sync_media_state
                (sha256, record_name, relative_path, file_ext, byte_count, upload_state, download_state, system_fields_blob, updated_at)
                VALUES (?, ?, ?, ?, ?, 'uploaded', 'downloaded', ?, ?)
                ON CONFLICT(sha256) DO UPDATE SET
                  record_name = excluded.record_name,
                  relative_path = excluded.relative_path,
                  file_ext = excluded.file_ext,
                  byte_count = excluded.byte_count,
                  upload_state = 'uploaded',
                  download_state = 'downloaded',
                  system_fields_blob = COALESCE(excluded.system_fields_blob, icloud_sync_media_state.system_fields_blob),
                  updated_at = excluded.updated_at
                """,
                bindings: [
                    .text(sha256.lowercased()),
                    .text(recordName),
                    .text(relativePath),
                    .text(fileExt),
                    .integer(byteCount),
                    SQLiteValue(systemFieldsBlob),
                    .integer(now),
                ]
            )
        }
    }

    /// 当用户关闭图片同步时，仅登记远端媒体元数据并保持 `download_state = 'needed'`，不落盘图片文件。
    public func recordNeededMediaMetadata(
        sha256: String,
        recordName: String,
        fileExt: String,
        byteCount: Int64,
        systemFieldsBlob: Data?
    ) async throws {
        let now = Int64.nowUnixMilliseconds()
        try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO icloud_sync_media_state
                (sha256, record_name, relative_path, file_ext, byte_count, upload_state, download_state, system_fields_blob, updated_at)
                VALUES (?, ?, '', ?, ?, 'uploaded', 'needed', ?, ?)
                ON CONFLICT(sha256) DO UPDATE SET
                  record_name = excluded.record_name,
                  file_ext = excluded.file_ext,
                  byte_count = excluded.byte_count,
                  upload_state = 'uploaded',
                  download_state = CASE
                    WHEN icloud_sync_media_state.download_state IN ('local', 'downloaded')
                      THEN icloud_sync_media_state.download_state
                    ELSE 'needed'
                  END,
                  system_fields_blob = COALESCE(excluded.system_fields_blob, icloud_sync_media_state.system_fields_blob),
                  updated_at = excluded.updated_at
                """,
                bindings: [
                    .text(sha256.lowercased()),
                    .text(recordName),
                    .text(fileExt),
                    .integer(byteCount),
                    SQLiteValue(systemFieldsBlob),
                    .integer(now),
                ]
            )
        }
    }

    // MARK: - Full Scan Reconciliation

    /// 全量扫描本地 15 张业务表，将未同步或内容已变化的记录入队，并补齐缺失行的墓碑删除。
    public func enqueueReconciliationDiff(
        skipDefaultSelfProfile: Bool = true,
        includeTombstonesForMissingMeta: Bool = true
    ) async throws -> Int {
        try await database.inTransaction { exec in
            let revMs = try Self.bumpAndReadRevMs(exec: exec)
            let localCustomized = Self.isLocalSelfProfileCustomizedSync(exec: exec)
            var enqueuedCount = 0
            var aliveKeys = Set<String>()

            for table in SchemaSQL.backupTablesInOrder {
                guard let cols = SchemaSQL.tableColumns[table],
                      let pkCol = ICloudSyncSchema.primaryKeyColumnByTable[table] else {
                    continue
                }
                let colList = cols.joined(separator: ", ")
                let rows: [SQLiteRow]
                if table == "app_settings" {
                    let allowed = Array(ICloudSyncConstants.appSettingsAllowlist)
                    let placeholders = allowed.map { _ in "?" }.joined(separator: ", ")
                    rows = try exec.query(
                        "SELECT \(colList) FROM app_settings WHERE key IN (\(placeholders))",
                        bindings: allowed.map { .text($0) }
                    )
                } else if table == "agent_messages" {
                    rows = try exec.query("SELECT \(colList) FROM agent_messages WHERE status != 'streaming'")
                } else {
                    rows = try exec.query("SELECT \(colList) FROM \(table)")
                }

                for row in rows {
                    let rowDict = Self.extractRowDict(row, columns: cols)
                    guard let pk = rowDict[pkCol]?.stringValue, !pk.isEmpty else { continue }
                    aliveKeys.insert("\(table)::\(pk)")

                    if skipDefaultSelfProfile && table == "self_profiles" && pk == "default" {
                        if ICloudSyncConflictResolver.isDefaultSelfProfileRow(rowDict, markedCustomized: localCustomized) {
                            continue
                        }
                    }

                    let hash = ICloudRecordCodec.contentHash(for: rowDict)
                    let meta = try Self.fetchMetaSync(table: table, pk: pk, exec: exec)
                    let needsUpload: Bool
                    if let meta {
                        needsUpload = meta.isDeleted || meta.contentHash != hash
                    } else {
                        needsUpload = true
                    }

                    if needsUpload {
                        try exec.run(
                            """
                            INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
                            VALUES (?, ?, 'upsert', ?, 0)
                            ON CONFLICT(table_name, row_pk) DO UPDATE SET
                              op = 'upsert',
                              changed_at_ms = excluded.changed_at_ms,
                              retry_count = 0
                            """,
                            bindings: [.text(table), .text(pk), .integer(revMs)]
                        )
                        enqueuedCount += 1
                    }
                }
            }

            if includeTombstonesForMissingMeta {
                let metaRows = try exec.query("SELECT table_name, row_pk FROM icloud_sync_meta WHERE is_deleted = 0")
                for row in metaRows {
                    let table = row.string("table_name")
                    let pk = row.string("row_pk")
                    if table == "self_profiles" && pk == "default" { continue }
                    if !aliveKeys.contains("\(table)::\(pk)") {
                        try exec.run(
                            """
                            INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
                            VALUES (?, ?, 'delete', ?, 0)
                            ON CONFLICT(table_name, row_pk) DO UPDATE SET
                              op = 'delete',
                              changed_at_ms = excluded.changed_at_ms,
                              retry_count = 0
                            """,
                            bindings: [.text(table), .text(pk), .integer(revMs)]
                        )
                        enqueuedCount += 1
                    }
                }
            }

            return enqueuedCount
        }
    }

    // MARK: - Server Record Conflict Resolution

    /// 当上传遭遇 `CKError.serverRecordChanged` 时，与本地当前行进行业务规则合并并决定是否覆盖云端。
    public func resolveServerRecordConflict(
        table: String,
        pk: String,
        serverInbound: ICloudInboundEntityRecord,
        sentChangedAtMs: Int64
    ) async throws -> ICloudConflictResolution {
        try await database.inSyncSuppressedTransaction { exec in
            let localDeviceId = try exec.queryOne("SELECT device_id FROM icloud_sync_control WHERE id = 1")?
                .optionalString("device_id") ?? "dev_unknown"
            let localRow = try Self.fetchRowSync(table: table, pk: pk, exec: exec)
            let localMeta = try Self.fetchMetaSync(table: table, pk: pk, exec: exec)
            let localCustomized = Self.isLocalSelfProfileCustomizedSync(exec: exec)

            let localCandidate: ICloudRowCandidate
            if let localRow {
                localCandidate = ICloudRowCandidate(
                    row: localRow,
                    modifiedAt: max(localMeta?.localModifiedAt ?? 0, sentChangedAtMs),
                    deviceId: localDeviceId,
                    isDeleted: false
                )
            } else {
                localCandidate = ICloudRowCandidate(
                    row: [:],
                    modifiedAt: max(localMeta?.deletedAt ?? 0, sentChangedAtMs),
                    deviceId: localDeviceId,
                    isDeleted: true
                )
            }

            let remoteRow: [String: BackupJSONValue]
            if let json = serverInbound.payloadJSON, let decoded = try? ICloudRecordCodec.decodeRow(from: json) {
                remoteRow = decoded
            } else {
                remoteRow = [:]
            }
            let remoteCandidate = ICloudRowCandidate(
                row: remoteRow,
                modifiedAt: serverInbound.clientModifiedAt,
                deviceId: serverInbound.originDeviceId,
                isDeleted: serverInbound.isDeleted
            )

            let resolution = ICloudSyncConflictResolver.resolve(
                table: table,
                rowPK: pk,
                local: localCandidate,
                remote: remoteCandidate,
                localSelfProfileCustomized: localCustomized,
                remoteSelfProfileCustomized: false
            )

            let contentHash: String?
            if resolution.isDeleted {
                try Self.deleteRowSync(table: table, pk: pk, exec: exec)
                if table == "contacts" {
                    try exec.run("DELETE FROM memory_facts_fts WHERE contact_id = ?", bindings: [.text(pk)])
                }
                contentHash = nil
            } else if let resolved = resolution.resolvedRow {
                try Self.upsertRowSync(table: table, row: resolved, exec: exec)
                contentHash = ICloudRecordCodec.contentHash(for: resolved)
            } else {
                contentHash = nil
            }

            let effectiveModAt: Int64
            if resolution.shouldPushBackToCloud {
                effectiveModAt = try Self.bumpAndReadRevMs(
                    after: max(resolution.modifiedAt, serverInbound.clientModifiedAt),
                    exec: exec
                )
            } else {
                effectiveModAt = resolution.modifiedAt
            }

            try Self.upsertMetaSync(
                table: table,
                pk: pk,
                recordName: serverInbound.recordName,
                systemFieldsBlob: serverInbound.systemFieldsBlob,
                localModifiedAt: effectiveModAt,
                remoteModifiedAt: serverInbound.clientModifiedAt,
                isDeleted: resolution.isDeleted,
                deletedAt: resolution.isDeleted ? effectiveModAt : nil,
                contentHash: contentHash,
                exec: exec
            )

            if resolution.shouldPushBackToCloud {
                try exec.run(
                    """
                    INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
                    VALUES (?, ?, ?, ?, 0)
                    ON CONFLICT(table_name, row_pk) DO UPDATE SET
                      op = excluded.op,
                      changed_at_ms = excluded.changed_at_ms,
                      retry_count = 0
                    """,
                    bindings: [
                        .text(table),
                        .text(pk),
                        .text(resolution.isDeleted ? "delete" : "upsert"),
                        .integer(effectiveModAt),
                    ]
                )
            } else {
                try exec.run(
                    "DELETE FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ? AND changed_at_ms <= ?",
                    bindings: [.text(table), .text(pk), .integer(sentChangedAtMs)]
                )
            }

            return resolution
        }
    }

    // MARK: - Inbound Batch Application (Fixed-Point Drain)

    public func applyInboundBatch(
        _ incomingRecords: [ICloudInboundEntityRecord],
        isConversationBusy: @Sendable (String) -> Bool,
        allowNullifyMissingNullableFKs: Bool = false,
        initialLocalSelfProfileCustomized: Bool? = nil
    ) async throws -> ICloudSyncApplySummary {
        try await database.inSyncSuppressedTransaction { exec in
            var summary = ICloudSyncApplySummary()
            let nowMs = Int64.nowUnixMilliseconds()
            let localDeviceId = try exec.queryOne("SELECT device_id FROM icloud_sync_control WHERE id = 1")?
                .optionalString("device_id") ?? "dev_unknown"
            let forwardIndex = Dictionary(uniqueKeysWithValues: SchemaSQL.backupTablesInOrder.enumerated().map { ($1, $0) })

            // 1. 读取缓冲区中待重放记录并与新记录合并去重
            let bufferedRows = try exec.query("SELECT * FROM icloud_sync_inbound_buffer ORDER BY received_at_ms ASC")
            var pendingByKey: [String: ICloudInboundEntityRecord] = [:]
            var retryCountByKey: [String: Int] = [:]

            for row in bufferedRows {
                let recordName = row.string("record_name")
                let tableName = row.string("table_name")
                let rowPK = row.string("row_pk")
                let key = "\(tableName)::\(rowPK)"
                let inbound = ICloudInboundEntityRecord(
                    recordName: recordName,
                    tableName: tableName,
                    rowPK: rowPK,
                    schemaVersion: SchemaSQL.currentSchemaVersion,
                    clientModifiedAt: row.int64("remote_modified_at"),
                    originDeviceId: row.string("origin_device_id"),
                    payloadJSON: row.optionalString("payload_json"),
                    isDeleted: row.optionalString("payload_json") == nil,
                    systemFieldsBlob: row.data("system_fields_blob")
                )
                pendingByKey[key] = inbound
                retryCountByKey[key] = row.int("retry_count")
            }

            for record in incomingRecords {
                if record.schemaVersion > SchemaSQL.currentSchemaVersion {
                    summary.encounteredNewerSchemaVersion = max(
                        summary.encounteredNewerSchemaVersion ?? record.schemaVersion,
                        record.schemaVersion
                    )
                    continue
                }
                let key = "\(record.tableName)::\(record.rowPK)"
                if let existing = pendingByKey[key] {
                    if record.clientModifiedAt > existing.clientModifiedAt
                        || (record.clientModifiedAt == existing.clientModifiedAt && record.originDeviceId >= existing.originDeviceId) {
                        pendingByKey[key] = record
                        retryCountByKey[key] = 0
                    }
                } else {
                    pendingByKey[key] = record
                    retryCountByKey[key] = 0
                }
            }

            guard !pendingByKey.isEmpty else { return summary }

            // 若本批含 self_profile_customized = true，用于辅助判断远端自我画像是否已定制
            let remoteMarkedCustomized: Bool = {
                if let setting = pendingByKey["app_settings::self_profile_customized"],
                   !setting.isDeleted,
                   let json = setting.payloadJSON,
                   let row = try? ICloudRecordCodec.decodeRow(from: json),
                   let val = row["value_json"]?.stringValue?.lowercased() {
                    return val == "true" || val == "\"true\"" || val == "1"
                }
                return false
            }()

            // 2. 最多 4 轮不动点排水（未传 allowNullifyMissingNullableFKs 时不提前置空未知可空外键）
            var remaining = pendingByKey
            var errorByKey: [String: String] = [:]

            for _ in 0..<Self.maxInboundDrainRounds {
                if remaining.isEmpty { break }
                let localCustomized = initialLocalSelfProfileCustomized ?? Self.isLocalSelfProfileCustomizedSync(exec: exec)

                var madeProgress = false
                var nextRemaining: [String: ICloudInboundEntityRecord] = [:]

                let sortedRecords = remaining.values.sorted { lhs, rhs in
                    if lhs.isDeleted != rhs.isDeleted {
                        return !lhs.isDeleted // 先执行 upsert，再执行 delete
                    }
                    let lIdx = forwardIndex[lhs.tableName] ?? 999
                    let rIdx = forwardIndex[rhs.tableName] ?? 999
                    if !lhs.isDeleted {
                        if lIdx != rIdx { return lIdx < rIdx }
                        // contact_traits 将 supersedes_trait_id IS NULL 排前
                        if lhs.tableName == "contact_traits" {
                            let lHasParent = Self.hasNonNullField("supersedes_trait_id", inJSON: lhs.payloadJSON)
                            let rHasParent = Self.hasNonNullField("supersedes_trait_id", inJSON: rhs.payloadJSON)
                            if lHasParent != rHasParent { return !lHasParent }
                        }
                    } else {
                        if lIdx != rIdx { return lIdx > rIdx }
                    }
                    return lhs.clientModifiedAt < rhs.clientModifiedAt
                }

                for record in sortedRecords {
                    let key = "\(record.tableName)::\(record.rowPK)"

                    // app_settings 严格白名单
                    if record.tableName == "app_settings",
                       !ICloudSyncConstants.appSettingsAllowlist.contains(record.rowPK) {
                        try exec.run("DELETE FROM icloud_sync_inbound_buffer WHERE record_name = ?", bindings: [.text(record.recordName)])
                        madeProgress = true
                        continue
                    }

                    // 正在流式生成中的会话消息先暂存缓冲
                    if record.tableName == "agent_messages",
                       let json = record.payloadJSON,
                       let row = try? ICloudRecordCodec.decodeRow(from: json),
                       let convId = row["conversation_id"]?.stringValue,
                       isConversationBusy(convId) {
                        nextRemaining[key] = record
                        errorByKey[key] = "conversation_busy"
                        continue
                    }

                    let localRow = try Self.fetchRowSync(table: record.tableName, pk: record.rowPK, exec: exec)
                    let localMeta = try Self.fetchMetaSync(table: record.tableName, pk: record.rowPK, exec: exec)

                    if record.isDeleted {
                        let spName = "nm_in_del"
                        try exec.exec("SAVEPOINT \(spName);")
                        do {
                            let applied = try Self.applySingleInboundDelete(
                                record: record,
                                localRow: localRow,
                                localMeta: localMeta,
                                localDeviceId: localDeviceId,
                                exec: exec,
                                summary: &summary
                            )
                            try exec.exec("RELEASE SAVEPOINT \(spName);")
                            if applied {
                                try exec.run("DELETE FROM icloud_sync_inbound_buffer WHERE record_name = ?", bindings: [.text(record.recordName)])
                                madeProgress = true
                            }
                        } catch {
                            try? exec.exec("ROLLBACK TO SAVEPOINT \(spName);")
                            try? exec.exec("RELEASE SAVEPOINT \(spName);")
                            nextRemaining[key] = record
                            errorByKey[key] = "delete_error:\(error.localizedDescription)"
                        }
                        continue
                    }

                    guard let payloadJSON = record.payloadJSON,
                          var decodedRow = try? ICloudRecordCodec.decodeRow(from: payloadJSON) else {
                        try exec.run("DELETE FROM icloud_sync_inbound_buffer WHERE record_name = ?", bindings: [.text(record.recordName)])
                        madeProgress = true
                        continue
                    }

                    // 检查必填外键父记录是否存在（含 social_snapshots 互斥外键）
                    if let missingParent = try Self.findMissingRequiredParent(
                        table: record.tableName,
                        row: decodedRow,
                        exec: exec
                    ) {
                        // 父删胜子改
                        if !missingParent.parentPK.isEmpty,
                           try Self.isParentMarkedDeletedSync(table: missingParent.parentTable, pk: missingParent.parentPK, exec: exec) {
                            try Self.upsertMetaSync(
                                table: record.tableName,
                                pk: record.rowPK,
                                recordName: record.recordName,
                                systemFieldsBlob: record.systemFieldsBlob,
                                localModifiedAt: record.clientModifiedAt,
                                remoteModifiedAt: record.clientModifiedAt,
                                isDeleted: true,
                                deletedAt: record.clientModifiedAt,
                                contentHash: nil,
                                exec: exec
                            )
                            try exec.run("DELETE FROM icloud_sync_inbound_buffer WHERE record_name = ?", bindings: [.text(record.recordName)])
                            madeProgress = true
                            continue
                        }
                        nextRemaining[key] = record
                        errorByKey[key] = "missing_parent:\(missingParent.parentTable):\(missingParent.parentPK)"
                        continue
                    }

                    // 单页阶段仅置空明确标删的可空父记录；未知缺失可空父记录暂存等待后续分页
                    let nullableResult = try Self.resolveNullableForeignKeys(
                        table: record.tableName,
                        row: decodedRow,
                        nullifyUnknownMissing: false,
                        exec: exec
                    )
                    if let unknownMissing = nullableResult.firstUnknownMissing {
                        nextRemaining[key] = record
                        errorByKey[key] = "missing_nullable_parent:\(unknownMissing.parentTable):\(unknownMissing.parentPK)"
                        continue
                    }
                    decodedRow = nullableResult.row

                    // 使用行级 SAVEPOINT 执行冲突合并与写入
                    let spName = "nm_in_row"
                    try exec.exec("SAVEPOINT \(spName);")
                    do {
                        let applied = try Self.applySingleInboundUpsert(
                            record: record,
                            remoteRow: decodedRow,
                            localRow: localRow,
                            localMeta: localMeta,
                            localDeviceId: localDeviceId,
                            localCustomized: localCustomized,
                            remoteCustomized: remoteMarkedCustomized,
                            exec: exec,
                            summary: &summary
                        )
                        try exec.exec("RELEASE SAVEPOINT \(spName);")
                        if applied {
                            try exec.run("DELETE FROM icloud_sync_inbound_buffer WHERE record_name = ?", bindings: [.text(record.recordName)])
                            madeProgress = true
                        }
                    } catch {
                        try? exec.exec("ROLLBACK TO SAVEPOINT \(spName);")
                        try? exec.exec("RELEASE SAVEPOINT \(spName);")
                        nextRemaining[key] = record
                        errorByKey[key] = "row_error:\(error.localizedDescription)"
                    }
                }

                remaining = nextRemaining
                if !madeProgress {
                    break
                }
            }

            // 全部页拉取完毕后的最终置空轮：即使前面 0 轮无进展也不跳过，将仍缺失的可空外键置 NULL 后再尝试落库
            if allowNullifyMissingNullableFKs && !remaining.isEmpty {
                for _ in 0..<Self.maxInboundDrainRounds {
                    if remaining.isEmpty { break }
                    let localCustomized = initialLocalSelfProfileCustomized ?? Self.isLocalSelfProfileCustomizedSync(exec: exec)
                    var madeProgress = false
                    var nextRemaining: [String: ICloudInboundEntityRecord] = [:]

                    let sortedRecords = remaining.values.sorted { lhs, rhs in
                        if lhs.isDeleted != rhs.isDeleted { return !lhs.isDeleted }
                        let lIdx = forwardIndex[lhs.tableName] ?? 999
                        let rIdx = forwardIndex[rhs.tableName] ?? 999
                        if !lhs.isDeleted {
                            if lIdx != rIdx { return lIdx < rIdx }
                            if lhs.tableName == "contact_traits" {
                                let lHasParent = Self.hasNonNullField("supersedes_trait_id", inJSON: lhs.payloadJSON)
                                let rHasParent = Self.hasNonNullField("supersedes_trait_id", inJSON: rhs.payloadJSON)
                                if lHasParent != rHasParent { return !lHasParent }
                            }
                        } else if lIdx != rIdx {
                            return lIdx > rIdx
                        }
                        return lhs.clientModifiedAt < rhs.clientModifiedAt
                    }

                    for record in sortedRecords {
                        let key = "\(record.tableName)::\(record.rowPK)"
                        if record.isDeleted {
                            nextRemaining[key] = record
                            continue
                        }
                        if record.tableName == "agent_messages",
                           let json = record.payloadJSON,
                           let row = try? ICloudRecordCodec.decodeRow(from: json),
                           let convId = row["conversation_id"]?.stringValue,
                           isConversationBusy(convId) {
                            nextRemaining[key] = record
                            errorByKey[key] = "conversation_busy"
                            continue
                        }
                        guard let payloadJSON = record.payloadJSON,
                              var decodedRow = try? ICloudRecordCodec.decodeRow(from: payloadJSON) else {
                            try exec.run("DELETE FROM icloud_sync_inbound_buffer WHERE record_name = ?", bindings: [.text(record.recordName)])
                            madeProgress = true
                            continue
                        }
                        if let missingParent = try Self.findMissingRequiredParent(
                            table: record.tableName,
                            row: decodedRow,
                            exec: exec
                        ) {
                            nextRemaining[key] = record
                            errorByKey[key] = "missing_parent:\(missingParent.parentTable):\(missingParent.parentPK)"
                            continue
                        }
                        decodedRow = try Self.resolveNullableForeignKeys(
                            table: record.tableName,
                            row: decodedRow,
                            nullifyUnknownMissing: true,
                            exec: exec
                        ).row
                        let localRow = try Self.fetchRowSync(table: record.tableName, pk: record.rowPK, exec: exec)
                        let localMeta = try Self.fetchMetaSync(table: record.tableName, pk: record.rowPK, exec: exec)
                        let spName = "nm_in_nullify"
                        try exec.exec("SAVEPOINT \(spName);")
                        do {
                            let applied = try Self.applySingleInboundUpsert(
                                record: record,
                                remoteRow: decodedRow,
                                localRow: localRow,
                                localMeta: localMeta,
                                localDeviceId: localDeviceId,
                                localCustomized: localCustomized,
                                remoteCustomized: remoteMarkedCustomized,
                                exec: exec,
                                summary: &summary
                            )
                            try exec.exec("RELEASE SAVEPOINT \(spName);")
                            if applied {
                                try exec.run("DELETE FROM icloud_sync_inbound_buffer WHERE record_name = ?", bindings: [.text(record.recordName)])
                                madeProgress = true
                            }
                        } catch {
                            try? exec.exec("ROLLBACK TO SAVEPOINT \(spName);")
                            try? exec.exec("RELEASE SAVEPOINT \(spName);")
                            nextRemaining[key] = record
                            errorByKey[key] = "row_error:\(error.localizedDescription)"
                        }
                    }

                    remaining = nextRemaining
                    if !madeProgress { break }
                }
            }

            // 3. 持久化未能本轮落库的记录到 icloud_sync_inbound_buffer；永久性解析/约束坏记录达到上限后自动清理
            for (key, record) in remaining {
                let retries = (retryCountByKey[key] ?? 0) + 1
                let errText = errorByKey[key] ?? ""
                if !Self.isTransientInboundError(errText) && retries >= Self.maxInboundBufferRetryCount {
                    try exec.run("DELETE FROM icloud_sync_inbound_buffer WHERE record_name = ?", bindings: [.text(record.recordName)])
                    continue
                }
                try exec.run(
                    """
                    INSERT INTO icloud_sync_inbound_buffer
                    (record_name, table_name, row_pk, payload_json, system_fields_blob, remote_modified_at, origin_device_id, received_at_ms, retry_count, last_error)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(record_name) DO UPDATE SET
                      payload_json = excluded.payload_json,
                      system_fields_blob = excluded.system_fields_blob,
                      remote_modified_at = excluded.remote_modified_at,
                      origin_device_id = excluded.origin_device_id,
                      received_at_ms = excluded.received_at_ms,
                      retry_count = excluded.retry_count,
                      last_error = excluded.last_error
                    """,
                    bindings: [
                        .text(record.recordName),
                        .text(record.tableName),
                        .text(record.rowPK),
                        SQLiteValue(record.payloadJSON),
                        SQLiteValue(record.systemFieldsBlob),
                        .integer(record.clientModifiedAt),
                        .text(record.originDeviceId),
                        .integer(nowMs),
                        .integer(Int64(retries)),
                        SQLiteValue(errorByKey[key]),
                    ]
                )
            }

            return summary
        }
    }

    // MARK: - Private Sync Helpers

    private static func applySingleInboundUpsert(
        record: ICloudInboundEntityRecord,
        remoteRow: [String: BackupJSONValue],
        localRow: [String: BackupJSONValue]?,
        localMeta: ICloudMetaEntry?,
        localDeviceId: String,
        localCustomized: Bool,
        remoteCustomized: Bool,
        exec: SQLiteExecutor,
        summary: inout ICloudSyncApplySummary
    ) throws -> Bool {
        let sanitizedRemote = ICloudSyncConflictResolver.sanitizeRowIfNeeded(table: record.tableName, row: remoteRow)

        let effectiveRow: [String: BackupJSONValue]
        let effectiveModAt: Int64
        let shouldPushBack: Bool

        let dirtyEntry = try exec.queryOne(
            "SELECT op, changed_at_ms FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ?",
            bindings: [.text(record.tableName), .text(record.rowPK)]
        )
        let dirtyOp = dirtyEntry?.optionalString("op")
        let dirtyMod = dirtyEntry?.optionalInt64("changed_at_ms")

        if let localRow {
            let localDirtyMod = dirtyMod

            // 若本地没有未推脏改动且 meta 已建立，则直接采纳远端（允许 self_profiles 无冲突快进删除字段/雷区/口头禅）
            if localDirtyMod == nil,
               let localMeta,
               !localMeta.isDeleted,
               record.clientModifiedAt >= localMeta.remoteModifiedAt,
               record.tableName != "app_settings" {
                effectiveRow = sanitizedRemote
                effectiveModAt = record.clientModifiedAt
                shouldPushBack = false
            } else {
                let rowOwnTimestamp = (localMeta == nil && localDirtyMod == nil) ? extractRowTimestamp(localRow) : 0
                let localCandidate = ICloudRowCandidate(
                    row: localRow,
                    modifiedAt: max(localDirtyMod ?? 0, localMeta?.localModifiedAt ?? 0, rowOwnTimestamp),
                    deviceId: localDeviceId,
                    isDeleted: false
                )
                let remoteCandidate = ICloudRowCandidate(
                    row: sanitizedRemote,
                    modifiedAt: record.clientModifiedAt,
                    deviceId: record.originDeviceId,
                    isDeleted: false
                )
                let resolution = ICloudSyncConflictResolver.resolve(
                    table: record.tableName,
                    rowPK: record.rowPK,
                    local: localCandidate,
                    remote: remoteCandidate,
                    localSelfProfileCustomized: localCustomized,
                    remoteSelfProfileCustomized: remoteCustomized
                )
                effectiveRow = resolution.resolvedRow ?? sanitizedRemote
                if resolution.shouldPushBackToCloud {
                    effectiveModAt = try bumpAndReadRevMs(
                        after: max(resolution.modifiedAt, record.clientModifiedAt),
                        exec: exec
                    )
                } else {
                    effectiveModAt = resolution.modifiedAt
                }
                shouldPushBack = resolution.shouldPushBackToCloud
            }
        } else {
            // 本地无业务行时，检查是否已有待推 delete 或墓碑 meta，按 LWW 裁决避免乱序复活
            let localDirtyDeleteMod = (dirtyOp == "delete") ? dirtyMod : nil
            if localDirtyDeleteMod != nil || localMeta?.isDeleted == true {
                let localDeleteTs = max(localDirtyDeleteMod ?? 0, localMeta?.deletedAt ?? 0)
                let localCandidate = ICloudRowCandidate(
                    row: [:],
                    modifiedAt: localDeleteTs,
                    deviceId: localDeviceId,
                    isDeleted: true
                )
                let remoteCandidate = ICloudRowCandidate(
                    row: sanitizedRemote,
                    modifiedAt: record.clientModifiedAt,
                    deviceId: record.originDeviceId,
                    isDeleted: false
                )
                let resolution = ICloudSyncConflictResolver.resolve(
                    table: record.tableName,
                    rowPK: record.rowPK,
                    local: localCandidate,
                    remote: remoteCandidate,
                    localSelfProfileCustomized: localCustomized,
                    remoteSelfProfileCustomized: remoteCustomized
                )
                if resolution.isDeleted {
                    let pushDeleteTs = try bumpAndReadRevMs(
                        after: max(localDeleteTs, record.clientModifiedAt),
                        exec: exec
                    )
                    try upsertMetaSync(
                        table: record.tableName,
                        pk: record.rowPK,
                        recordName: record.recordName,
                        systemFieldsBlob: record.systemFieldsBlob,
                        localModifiedAt: pushDeleteTs,
                        remoteModifiedAt: record.clientModifiedAt,
                        isDeleted: true,
                        deletedAt: pushDeleteTs,
                        contentHash: nil,
                        exec: exec
                    )
                    try exec.run(
                        """
                        INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
                        VALUES (?, ?, 'delete', ?, 0)
                        ON CONFLICT(table_name, row_pk) DO UPDATE SET
                          op = 'delete',
                          changed_at_ms = excluded.changed_at_ms,
                          retry_count = 0
                        """,
                        bindings: [.text(record.tableName), .text(record.rowPK), .integer(pushDeleteTs)]
                    )
                    return true
                }
            }
            effectiveRow = sanitizedRemote
            effectiveModAt = record.clientModifiedAt
            shouldPushBack = false
        }

        try upsertRowSync(table: record.tableName, row: effectiveRow, exec: exec)
        try exec.run(
            "UPDATE icloud_sync_control SET last_rev_ms = MAX(last_rev_ms, ?) WHERE id = 1",
            bindings: [.integer(record.clientModifiedAt)]
        )
        let hash = ICloudRecordCodec.contentHash(for: effectiveRow)
        try upsertMetaSync(
            table: record.tableName,
            pk: record.rowPK,
            recordName: record.recordName,
            systemFieldsBlob: record.systemFieldsBlob,
            localModifiedAt: effectiveModAt,
            remoteModifiedAt: record.clientModifiedAt,
            isDeleted: false,
            deletedAt: nil,
            contentHash: hash,
            exec: exec
        )

        if shouldPushBack {
            try exec.run(
                """
                INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
                VALUES (?, ?, 'upsert', ?, 0)
                ON CONFLICT(table_name, row_pk) DO UPDATE SET
                  op = 'upsert',
                  changed_at_ms = excluded.changed_at_ms,
                  retry_count = 0
                """,
                bindings: [.text(record.tableName), .text(record.rowPK), .integer(effectiveModAt)]
            )
        } else {
            try exec.run(
                "DELETE FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ? AND changed_at_ms <= ?",
                bindings: [.text(record.tableName), .text(record.rowPK), .integer(record.clientModifiedAt)]
            )
        }

        recordSummary(table: record.tableName, pk: record.rowPK, row: effectiveRow, into: &summary)
        return true
    }

    private static func applySingleInboundDelete(
        record: ICloudInboundEntityRecord,
        localRow: [String: BackupJSONValue]?,
        localMeta: ICloudMetaEntry?,
        localDeviceId: String,
        exec: SQLiteExecutor,
        summary: inout ICloudSyncApplySummary
    ) throws -> Bool {
        // self_profiles:default 不可被远端删除抹掉
        if record.tableName == "self_profiles" && record.rowPK == "default" {
            return true
        }

        let localDirtyMod = try exec.queryOne(
            "SELECT changed_at_ms FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ?",
            bindings: [.text(record.tableName), .text(record.rowPK)]
        )?.optionalInt64("changed_at_ms")

        if let localRow {
            let rowOwnTs = (localMeta == nil && localDirtyMod == nil) ? extractRowTimestamp(localRow) : 0
            let localMod = max(localDirtyMod ?? 0, localMeta?.localModifiedAt ?? 0, rowOwnTs)
            let localCandidate = ICloudRowCandidate(row: localRow, modifiedAt: localMod, deviceId: localDeviceId, isDeleted: false)
            let remoteCandidate = ICloudRowCandidate(row: [:], modifiedAt: record.clientModifiedAt, deviceId: record.originDeviceId, isDeleted: true)
            let resolution = ICloudSyncConflictResolver.resolve(
                table: record.tableName,
                rowPK: record.rowPK,
                local: localCandidate,
                remote: remoteCandidate
            )
            if !resolution.isDeleted {
                let pushUpsertTs = try bumpAndReadRevMs(
                    after: max(localMod, record.clientModifiedAt),
                    exec: exec
                )
                try upsertMetaSync(
                    table: record.tableName,
                    pk: record.rowPK,
                    recordName: record.recordName,
                    systemFieldsBlob: record.systemFieldsBlob,
                    localModifiedAt: pushUpsertTs,
                    remoteModifiedAt: record.clientModifiedAt,
                    isDeleted: false,
                    deletedAt: nil,
                    contentHash: ICloudRecordCodec.contentHash(for: localRow),
                    exec: exec
                )
                try exec.run(
                    """
                    INSERT INTO icloud_sync_dirty (table_name, row_pk, op, changed_at_ms, retry_count)
                    VALUES (?, ?, 'upsert', ?, 0)
                    ON CONFLICT(table_name, row_pk) DO UPDATE SET
                      op = 'upsert',
                      changed_at_ms = excluded.changed_at_ms,
                      retry_count = 0
                    """,
                    bindings: [.text(record.tableName), .text(record.rowPK), .integer(pushUpsertTs)]
                )
                return true
            }
        }

        // 执行实际删除；删除联系人时同步清理 memory_facts_fts 虚表
        let contactIdForSummary = (record.tableName == "contacts") ? record.rowPK : localRow?["contact_id"]?.stringValue
        try deleteRowSync(table: record.tableName, pk: record.rowPK, exec: exec)
        if record.tableName == "contacts" {
            try exec.run("DELETE FROM memory_facts_fts WHERE contact_id = ?", bindings: [.text(record.rowPK)])
        }

        try exec.run(
            "UPDATE icloud_sync_control SET last_rev_ms = MAX(last_rev_ms, ?) WHERE id = 1",
            bindings: [.integer(record.clientModifiedAt)]
        )
        try upsertMetaSync(
            table: record.tableName,
            pk: record.rowPK,
            recordName: record.recordName,
            systemFieldsBlob: record.systemFieldsBlob,
            localModifiedAt: max(localMeta?.localModifiedAt ?? 0, record.clientModifiedAt),
            remoteModifiedAt: record.clientModifiedAt,
            isDeleted: true,
            deletedAt: record.clientModifiedAt,
            contentHash: nil,
            exec: exec
        )
        try exec.run(
            "DELETE FROM icloud_sync_dirty WHERE table_name = ? AND row_pk = ? AND changed_at_ms <= ?",
            bindings: [.text(record.tableName), .text(record.rowPK), .integer(record.clientModifiedAt)]
        )

        recordSummary(table: record.tableName, pk: record.rowPK, row: localRow, overrideContactId: contactIdForSummary, into: &summary)
        return true
    }

    private static func recordSummary(
        table: String,
        pk: String,
        row: [String: BackupJSONValue]?,
        overrideContactId: String? = nil,
        into summary: inout ICloudSyncApplySummary
    ) {
        summary.affectedTables.insert(table)
        summary.pulledChangeCount += 1

        if table == "contacts" {
            summary.affectedContactIds.insert(pk)
        } else if let cid = overrideContactId ?? row?["contact_id"]?.stringValue, !cid.isEmpty {
            summary.affectedContactIds.insert(cid)
        } else if let cid = row?["last_contact_id"]?.stringValue, !cid.isEmpty {
            summary.affectedContactIds.insert(cid)
        }

        if table == "self_profiles" || table == "self_style_samples" || (table == "social_snapshots" && row?["owner_type"]?.stringValue == "self") {
            summary.didUpdateSelfProfile = true
        }
        if table == "app_settings" && pk == "social_media_analysis" {
            summary.didUpdateDeepDivePolicy = true
        }
        if table == "app_settings" && pk == "self_profile_customized" {
            summary.didUpdateSelfProfile = true
        }
        if table == "agent_conversations" || table == "agent_messages" {
            summary.didUpdateAgentData = true
        }
    }

    private static func upsertRowSync(
        table: String,
        row: [String: BackupJSONValue],
        exec: SQLiteExecutor
    ) throws {
        guard let cols = SchemaSQL.tableColumns[table],
              let pkCol = ICloudSyncSchema.primaryKeyColumnByTable[table] else {
            return
        }
        let colList = cols.joined(separator: ", ")
        let placeholders = cols.map { _ in "?" }.joined(separator: ", ")
        let updateAssignments = cols
            .filter { $0 != pkCol }
            .map { "\($0) = excluded.\($0)" }
            .joined(separator: ", ")

        let sql = """
        INSERT INTO \(table) (\(colList)) VALUES (\(placeholders))
        ON CONFLICT(\(pkCol)) DO UPDATE SET \(updateAssignments)
        """
        let bindings = cols.map { (row[$0] ?? .null).sqliteValue }
        try exec.run(sql, bindings: bindings)
    }

    private static func deleteRowSync(
        table: String,
        pk: String,
        exec: SQLiteExecutor
    ) throws {
        guard let pkCol = ICloudSyncSchema.primaryKeyColumnByTable[table] else { return }
        try exec.run("DELETE FROM \(table) WHERE \(pkCol) = ?", bindings: [.text(pk)])
    }

    private static func fetchRowSync(
        table: String,
        pk: String,
        exec: SQLiteExecutor
    ) throws -> [String: BackupJSONValue]? {
        guard let cols = SchemaSQL.tableColumns[table],
              let pkCol = ICloudSyncSchema.primaryKeyColumnByTable[table] else {
            return nil
        }
        let colList = cols.joined(separator: ", ")
        guard let row = try exec.queryOne(
            "SELECT \(colList) FROM \(table) WHERE \(pkCol) = ?",
            bindings: [.text(pk)]
        ) else {
            return nil
        }
        return extractRowDict(row, columns: cols)
    }

    private static func extractRowDict(_ row: SQLiteRow, columns: [String]) -> [String: BackupJSONValue] {
        var dict: [String: BackupJSONValue] = [:]
        dict.reserveCapacity(columns.count)
        for col in columns {
            dict[col] = BackupJSONValue.fromSQLite(row.value(col))
        }
        return dict
    }

    private static func fetchMetaSync(
        table: String,
        pk: String,
        exec: SQLiteExecutor
    ) throws -> ICloudMetaEntry? {
        guard let row = try exec.queryOne(
            "SELECT * FROM icloud_sync_meta WHERE table_name = ? AND row_pk = ?",
            bindings: [.text(table), .text(pk)]
        ) else {
            return nil
        }
        return mapMeta(row)
    }

    private static func upsertMetaSync(
        table: String,
        pk: String,
        recordName: String,
        systemFieldsBlob: Data?,
        localModifiedAt: Int64,
        remoteModifiedAt: Int64,
        isDeleted: Bool,
        deletedAt: Int64?,
        contentHash: String?,
        exec: SQLiteExecutor
    ) throws {
        try exec.run(
            """
            INSERT INTO icloud_sync_meta
            (table_name, row_pk, record_name, system_fields_blob, local_modified_at, remote_modified_at, is_deleted, deleted_at, content_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(table_name, row_pk) DO UPDATE SET
              record_name = excluded.record_name,
              system_fields_blob = COALESCE(excluded.system_fields_blob, icloud_sync_meta.system_fields_blob),
              local_modified_at = excluded.local_modified_at,
              remote_modified_at = excluded.remote_modified_at,
              is_deleted = excluded.is_deleted,
              deleted_at = excluded.deleted_at,
              content_hash = excluded.content_hash
            """,
            bindings: [
                .text(table),
                .text(pk),
                .text(recordName),
                SQLiteValue(systemFieldsBlob),
                .integer(localModifiedAt),
                .integer(remoteModifiedAt),
                .integer(isDeleted ? 1 : 0),
                SQLiteValue(deletedAt),
                SQLiteValue(contentHash),
            ]
        )
    }

    private static func findMissingRequiredParent(
        table: String,
        row: [String: BackupJSONValue],
        exec: SQLiteExecutor
    ) throws -> (parentTable: String, parentPK: String)? {
        if table == "social_snapshots" {
            let ownerType = row["owner_type"]?.stringValue ?? "contact"
            if ownerType == "contact" {
                guard let parentPK = row["contact_id"]?.stringValue, !parentPK.isEmpty else {
                    return ("contacts", "")
                }
                let exists = try exec.scalarInt(
                    "SELECT COUNT(*) FROM contacts WHERE id = ?",
                    bindings: [.text(parentPK)]
                )
                if exists == 0 {
                    return ("contacts", parentPK)
                }
            } else if ownerType == "self" {
                guard let parentPK = row["self_profile_id"]?.stringValue, !parentPK.isEmpty else {
                    return ("self_profiles", "")
                }
                let exists = try exec.scalarInt(
                    "SELECT COUNT(*) FROM self_profiles WHERE id = ?",
                    bindings: [.text(parentPK)]
                )
                if exists == 0 {
                    return ("self_profiles", parentPK)
                }
            }
            return nil
        }

        guard let fks = requiredForeignKeysByTable[table] else { return nil }
        for fk in fks {
            guard let parentPK = row[fk.column]?.stringValue, !parentPK.isEmpty,
                  let parentPKCol = ICloudSyncSchema.primaryKeyColumnByTable[fk.parentTable] else {
                continue
            }
            let exists = try exec.scalarInt(
                "SELECT COUNT(*) FROM \(fk.parentTable) WHERE \(parentPKCol) = ?",
                bindings: [.text(parentPK)]
            )
            if exists == 0 {
                return (fk.parentTable, parentPK)
            }
        }
        return nil
    }

    private static func resolveNullableForeignKeys(
        table: String,
        row: [String: BackupJSONValue],
        nullifyUnknownMissing: Bool,
        exec: SQLiteExecutor
    ) throws -> (row: [String: BackupJSONValue], firstUnknownMissing: (parentTable: String, parentPK: String)?) {
        guard let fks = nullableForeignKeysByTable[table] else { return (row, nil) }
        var copy = row
        for fk in fks {
            guard let parentPK = copy[fk.column]?.stringValue, !parentPK.isEmpty,
                  let parentPKCol = ICloudSyncSchema.primaryKeyColumnByTable[fk.parentTable] else {
                continue
            }
            let exists = try exec.scalarInt(
                "SELECT COUNT(*) FROM \(fk.parentTable) WHERE \(parentPKCol) = ?",
                bindings: [.text(parentPK)]
            )
            if exists == 0 {
                let markedDeleted = try isParentMarkedDeletedSync(table: fk.parentTable, pk: parentPK, exec: exec)
                if markedDeleted || nullifyUnknownMissing {
                    copy[fk.column] = .null
                } else {
                    return (copy, (fk.parentTable, parentPK))
                }
            }
        }
        return (copy, nil)
    }

    private static func isTransientInboundError(_ errorText: String) -> Bool {
        if errorText == "conversation_busy" { return true }
        if errorText.hasPrefix("missing_nullable_parent:") { return true }
        if errorText.hasPrefix("missing_parent:") && !errorText.hasSuffix(":") { return true }
        return false
    }

    private static func extractRowTimestamp(_ row: [String: BackupJSONValue]) -> Int64 {
        for key in ["updated_at", "created_at"] {
            if let value = row[key] {
                switch value {
                case .int(let v):
                    if v > 0 { return v }
                case .double(let d):
                    let v = Int64(d)
                    if v > 0 { return v }
                case .string(let s):
                    if let v = Int64(s), v > 0 { return v }
                case .null, .bool:
                    continue
                }
            }
        }
        return 0
    }

    private static func isParentMarkedDeletedSync(
        table: String,
        pk: String,
        exec: SQLiteExecutor
    ) throws -> Bool {
        let count = try exec.scalarInt(
            "SELECT COUNT(*) FROM icloud_sync_meta WHERE table_name = ? AND row_pk = ? AND is_deleted = 1",
            bindings: [.text(table), .text(pk)]
        )
        return count > 0
    }

    private static func isLocalSelfProfileCustomizedSync(exec: SQLiteExecutor) -> Bool {
        guard let raw = (try? exec.queryOne(
            "SELECT value_json FROM app_settings WHERE key = 'self_profile_customized'"
        ))?.optionalString("value_json") else {
            return false
        }
        let lower = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return lower == "true" || lower == "\"true\"" || lower == "1"
    }

    private static func bumpAndReadRevMs(after minTimestamp: Int64 = 0, exec: SQLiteExecutor) throws -> Int64 {
        let floorTs = minTimestamp > 0 ? (minTimestamp &+ 1) : 0
        try exec.run(
            """
            UPDATE icloud_sync_control
            SET last_rev_ms = MAX(last_rev_ms + 1, ?, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER))
            WHERE id = 1;
            """,
            bindings: [.integer(floorTs)]
        )
        return try exec.queryOne("SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1")?
            .optionalInt64("last_rev_ms") ?? max(floorTs, Int64.nowUnixMilliseconds())
    }

    private static func hasNonNullField(_ field: String, inJSON json: String?) -> Bool {
        guard let json, let row = try? ICloudRecordCodec.decodeRow(from: json) else {
            return false
        }
        guard let value = row[field] else { return false }
        if case .null = value { return false }
        if case .string(let s) = value, s.isEmpty { return false }
        return true
    }

    private static func mapMeta(_ row: SQLiteRow) -> ICloudMetaEntry {
        ICloudMetaEntry(
            tableName: row.string("table_name"),
            rowPK: row.string("row_pk"),
            recordName: row.string("record_name"),
            systemFieldsBlob: row.data("system_fields_blob"),
            localModifiedAt: row.int64("local_modified_at"),
            remoteModifiedAt: row.int64("remote_modified_at"),
            isDeleted: row.bool("is_deleted"),
            deletedAt: row.optionalInt64("deleted_at"),
            contentHash: row.optionalString("content_hash")
        )
    }

    private static func mapMediaState(_ row: SQLiteRow) -> ICloudMediaStateEntry {
        ICloudMediaStateEntry(
            sha256: row.string("sha256"),
            recordName: row.string("record_name"),
            relativePath: row.string("relative_path"),
            fileExt: row.string("file_ext"),
            byteCount: row.int64("byte_count"),
            uploadState: row.string("upload_state"),
            downloadState: row.string("download_state"),
            systemFieldsBlob: row.data("system_fields_blob"),
            updatedAt: row.int64("updated_at")
        )
    }
}
