import Foundation

/// 供备份恢复与「清除本地所有数据」共用的互斥维护屏障。
public actor LocalDataMaintenanceBarrier {
    private var isActive = false

    public init() {}

    public func tryBegin() -> Bool {
        guard !isActive else { return false }
        isActive = true
        return true
    }

    public func end() {
        isActive = false
    }
}

/// 便携 `.seecue` 备份与跨端迁移服务（100% 兼容 Web/Windows/Android `.newmeet` 格式）。
/// 严禁导出任何 API Key 或本地凭证。
public final class LocalBackupService: BackupServiceProtocol, Sendable {
    public static let formatVersion = 1
    private static let optionalV4Tables: Set<String> = [
        "agent_conversations",
        "agent_messages",
    ]

    public let database: SQLiteDatabase
    public let repository: SQLiteRepository
    public let mediaStore: LocalMediaStore
    public let appPaths: AppPaths
    public let appVersion: String
    public let appBuild: String?

    private final class RestoreHookRegistry: @unchecked Sendable {
        private let lock = NSLock()
        private var hooks: [(id: UUID, handler: @Sendable () async -> Void)] = []

        func register(_ hook: @escaping @Sendable () async -> Void) -> UUID {
            let id = UUID()
            lock.lock()
            hooks.append((id: id, handler: hook))
            lock.unlock()
            return id
        }

        func unregister(id: UUID) {
            lock.lock()
            hooks.removeAll { $0.id == id }
            lock.unlock()
        }

        func snapshot() -> [@Sendable () async -> Void] {
            lock.lock()
            let copy = hooks.map(\.handler)
            lock.unlock()
            return copy
        }
    }

    private final class RestoreResultHookRegistry: @unchecked Sendable {
        private let lock = NSLock()
        private var hooks: [(id: UUID, handler: @Sendable (_ succeeded: Bool) async -> Void)] = []

        func register(_ hook: @escaping @Sendable (_ succeeded: Bool) async -> Void) -> UUID {
            let id = UUID()
            lock.lock()
            hooks.append((id: id, handler: hook))
            lock.unlock()
            return id
        }

        func unregister(id: UUID) {
            lock.lock()
            hooks.removeAll { $0.id == id }
            lock.unlock()
        }

        func snapshot() -> [@Sendable (_ succeeded: Bool) async -> Void] {
            lock.lock()
            let copy = hooks.map(\.handler)
            lock.unlock()
            return copy
        }
    }

    private let maintenanceBarrier = LocalDataMaintenanceBarrier()
    private let beforeRestoreHookRegistry = RestoreHookRegistry()
    private let afterRestoreHookRegistry = RestoreHookRegistry()
    private let afterRestoreResultHookRegistry = RestoreResultHookRegistry()

    private static var currentSourcePlatform: RuntimePlatform {
        #if os(iOS)
        return .ios
        #elseif os(macOS)
        return .desktop
        #else
        return .desktop
        #endif
    }

    public init(
        database: SQLiteDatabase,
        repository: SQLiteRepository,
        mediaStore: LocalMediaStore,
        appPaths: AppPaths,
        appVersion: String = AppVersionInfo.current.marketingVersion,
        appBuild: String? = AppVersionInfo.current.buildNumber
    ) {
        self.database = database
        self.repository = repository
        self.mediaStore = mediaStore
        self.appPaths = appPaths
        self.appVersion = appVersion
        self.appBuild = appBuild
    }

    // MARK: - Internal Dump Schema

    private struct BackupDatabaseDump: Codable, Sendable {
        let formatVersion: Int
        let schemaVersion: Int
        let tables: [String: [[String: BackupJSONValue]]]
    }

    private struct VerifiedPackage {
        let manifest: BackupManifest
        let dump: BackupDatabaseDump
        let mediaFiles: [String: (data: Data, detected: DetectedRasterImage)]
        let warnings: [String]
    }

    private struct ManifestVersionProbe: Decodable {
        let schemaVersion: Int?
        let formatVersion: Int?
    }

    // MARK: - BackupServiceProtocol

    public func exportBackup(includeMedia: Bool) async throws -> URL {
        guard await maintenanceBarrier.tryBegin() else {
            throw AppError.backupExportFailed("正在执行另一项数据维护操作，请稍后再试。")
        }
        do {
            let url = try await performExportBackup(includeMedia: includeMedia)
            await maintenanceBarrier.end()
            return url
        } catch {
            await maintenanceBarrier.end()
            throw error
        }
    }

    private func performExportBackup(includeMedia: Bool) async throws -> URL {
        // 1. 导出全部 15 张表快照（app_settings 仅含安全白名单键，不含 API Key）
        var tables = try await repository.exportAllTablesForBackup()

        // 2. 如需含媒体，读取文件、校验位图魔数并重映射为可移植路径 `media/<sha16>.<ext>`
        var zipEntries: [ZipArchive.WriteEntry] = []
        var mediaChecksums: [String: String] = [:]
        var packedMediaPaths = Set<String>()
        var totalMediaBytes: Int64 = 0

        if includeMedia, var mediaRows = tables["media_assets"] {
            for idx in mediaRows.indices {
                guard let originalPath = mediaRows[idx]["file_path"]?.stringValue,
                      !originalPath.isEmpty else {
                    continue
                }
                guard let bytes = try? await mediaStore.readImageData(relativePath: originalPath),
                      let detected = LocalMediaStore.detectSafeRasterMagic(bytes) else {
                    continue
                }
                let sha256 = LocalMediaStore.sha256Hex(of: bytes)
                let entryPath = "media/\(sha256.prefix(16)).\(detected.fileExtension)"

                if packedMediaPaths.insert(entryPath).inserted {
                    zipEntries.append(ZipArchive.WriteEntry(path: entryPath, data: bytes, method: .store))
                    mediaChecksums[entryPath] = sha256
                    totalMediaBytes += Int64(bytes.count)
                }

                mediaRows[idx]["file_path"] = .string(entryPath)
            }
            tables["media_assets"] = mediaRows
        }

        // 3. 序列化 database.json 并计算 SHA-256
        let dump = BackupDatabaseDump(
            formatVersion: Self.formatVersion,
            schemaVersion: SchemaSQL.currentSchemaVersion,
            tables: tables
        )
        let dbEncoder = JSONEncoder()
        let databaseData: Data
        do {
            databaseData = try dbEncoder.encode(dump)
        } catch {
            throw AppError.backupExportFailed("序列化数据库内容失败：\(error.localizedDescription)")
        }
        let databaseSha256 = LocalMediaStore.sha256Hex(of: databaseData)

        // 4. 构建并序列化 manifest.json
        let counts = Self.computeCounts(for: tables)
        let now = Date()
        let manifest = BackupManifest(
            formatVersion: Self.formatVersion,
            schemaVersion: SchemaSQL.currentSchemaVersion,
            appVersion: appVersion,
            appBuild: appBuild,
            sourcePlatform: Self.currentSourcePlatform,
            exportedAt: Self.iso8601String(from: now),
            includeMediaAssets: includeMedia,
            counts: counts,
            totalMediaBytes: totalMediaBytes,
            mediaCount: packedMediaPaths.count,
            databaseSha256: databaseSha256,
            mediaChecksums: mediaChecksums
        )

        let manifestEncoder = JSONEncoder()
        manifestEncoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let manifestData: Data
        do {
            manifestData = try manifestEncoder.encode(manifest)
        } catch {
            throw AppError.backupExportFailed("序列化备份清单失败：\(error.localizedDescription)")
        }

        // 5. 写入 ZIP：manifest.json / database.json 用 Deflate，media/* 用 Store
        var allEntries: [ZipArchive.WriteEntry] = [
            ZipArchive.WriteEntry(path: "manifest.json", data: manifestData, method: .deflate),
            ZipArchive.WriteEntry(path: "database.json", data: databaseData, method: .deflate),
        ]
        allEntries.append(contentsOf: zipEntries)

        let archiveData = try ZipArchive.createArchive(entries: allEntries, date: now)

        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyyMMdd-HHmmss"
        let fileName = "seecue-backup-\(formatter.string(from: now)).seecue"
        let outputURL = FileManager.default.temporaryDirectory.appendingPathComponent(fileName, isDirectory: false)

        do {
            try archiveData.write(to: outputURL, options: [.atomic])
        } catch {
            throw AppError.backupExportFailed("写入备份文件失败：\(error.localizedDescription)")
        }

        return outputURL
    }

    public func inspectBackup(at url: URL) async throws -> BackupInspectSummary {
        let didAccess = url.startAccessingSecurityScopedResource()
        defer {
            if didAccess {
                url.stopAccessingSecurityScopedResource()
            }
        }

        let verified = try verifyPackage(at: url)
        let existingCounts = try await repository.readBackupTableCounts()
        return BackupInspectSummary(
            valid: true,
            manifest: verified.manifest,
            errors: [],
            warnings: verified.warnings,
            existingCounts: existingCounts
        )
    }

    @discardableResult
    public func registerBeforeRestoreHook(_ hook: @escaping @Sendable () async -> Void) -> UUID {
        beforeRestoreHookRegistry.register(hook)
    }

    public func unregisterBeforeRestoreHook(id: UUID) {
        beforeRestoreHookRegistry.unregister(id: id)
    }

    @discardableResult
    public func registerAfterRestoreHook(_ hook: @escaping @Sendable () async -> Void) -> UUID {
        afterRestoreHookRegistry.register(hook)
    }

    public func unregisterAfterRestoreHook(id: UUID) {
        afterRestoreHookRegistry.unregister(id: id)
    }

    /// 兼容多观察者注册 API：恢复开始前执行。
    @discardableResult
    public func addBeforeRestoreHook(_ hook: @escaping @Sendable () async -> Void) -> UUID {
        beforeRestoreHookRegistry.register(hook)
    }

    /// 兼容多观察者注册 API：恢复结束时携带成功/失败结果回调。
    @discardableResult
    public func addAfterRestoreResultHook(_ hook: @escaping @Sendable (_ succeeded: Bool) async -> Void) -> UUID {
        afterRestoreResultHookRegistry.register(hook)
    }

    public func unregisterAfterRestoreResultHook(id: UUID) {
        afterRestoreResultHookRegistry.unregister(id: id)
    }

    private func runAfterRestoreHooks(succeeded: Bool) async {
        let resultHooks = afterRestoreResultHookRegistry.snapshot()
        for hook in resultHooks {
            await hook(succeeded)
        }
        let hooks = afterRestoreHookRegistry.snapshot()
        for hook in hooks {
            await hook()
        }
    }

    public func tryBeginMaintenance() async -> Bool {
        await maintenanceBarrier.tryBegin()
    }

    public func endMaintenance() async {
        await maintenanceBarrier.end()
    }

    public func importBackup(from url: URL) async throws -> BackupImportResult {
        guard await maintenanceBarrier.tryBegin() else {
            throw AppError.backupImportFailed("正在执行另一项数据维护操作，请稍后再试。")
        }
        do {
            let result = try await performImportBackup(from: url)
            await maintenanceBarrier.end()
            return result
        } catch {
            await maintenanceBarrier.end()
            throw error
        }
    }

    private func performImportBackup(from url: URL) async throws -> BackupImportResult {
        let didAccess = url.startAccessingSecurityScopedResource()
        defer {
            if didAccess {
                url.stopAccessingSecurityScopedResource()
            }
        }

        // 1. 写入前全量校验（纯只读：ZIP 结构 / CRC32 / SHA-256 / 魔数 / Schema；失败不打断当前对话）
        let verified = try verifyPackage(at: url)

        // 2. 触发恢复前钩子（例如中断活跃的 Agent 生成任务并等待落停），防止后台写污染恢复后的数据库
        let beforeHooks = beforeRestoreHookRegistry.snapshot()
        for hook in beforeHooks {
            await hook()
        }

        do {
            // 3. 恢复前自动执行 SQLite `VACUUM INTO` 安全备份（保留最新 3 份）
            let safetyBackupURL = try await database.createPreRestoreBackup(
                in: appPaths.backupsDirectory,
                keepLatest: 3
            )

            // 4. 先落盘已校验的媒体文件（内容寻址去重，不会覆盖已有有效文件）
            var restoredPathByEntry: [String: String] = [:]
            var restoredPathByBasename: [String: String] = [:]
            var restoredMediaCount = 0

            for (entryPath, payload) in verified.mediaFiles {
                let saved = try await mediaStore.saveImage(
                    data: payload.data,
                    preferredExtension: payload.detected.fileExtension
                )
                restoredPathByEntry[entryPath] = saved.relativePath
                let baseName = String(entryPath.dropFirst("media/".count)).lowercased()
                restoredPathByBasename[baseName] = saved.relativePath
                restoredMediaCount += 1
            }

            // 4. 重写 media_assets.file_path 为本机相对路径，并向后兼容 v1-v3 缺失的 v4 Agent 表与 v1 social_snapshots.owner_type
            var tablesToRestore = verified.dump.tables
            if var socialSnapshots = tablesToRestore["social_snapshots"] {
                for idx in socialSnapshots.indices {
                    if socialSnapshots[idx]["owner_type"] == nil || socialSnapshots[idx]["owner_type"] == .null {
                        socialSnapshots[idx]["owner_type"] = .string("contact")
                    }
                }
                tablesToRestore["social_snapshots"] = socialSnapshots
            }
            if tablesToRestore["agent_conversations"] == nil {
                tablesToRestore["agent_conversations"] = []
            }
            if var agentMessages = tablesToRestore["agent_messages"] {
                for idx in agentMessages.indices {
                    if agentMessages[idx]["status"]?.stringValue == "streaming" {
                        agentMessages[idx]["status"] = .string("aborted")
                    }
                }
                tablesToRestore["agent_messages"] = agentMessages
            } else {
                tablesToRestore["agent_messages"] = []
            }

            var missingMediaCount = 0
            if var mediaRows = tablesToRestore["media_assets"] {
                for idx in mediaRows.indices {
                    let rawPath = mediaRows[idx]["file_path"]?.stringValue ?? ""
                    let normalizedEntry = ZipArchive.normalizeMediaEntryPath(rawPath)
                    let baseName = Self.extractSafeMediaBasename(rawPath)

                    if let entry = normalizedEntry, let mapped = restoredPathByEntry[entry] {
                        mediaRows[idx]["file_path"] = .string(mapped)
                    } else if let base = baseName, let mapped = restoredPathByBasename[base] {
                        mediaRows[idx]["file_path"] = .string(mapped)
                    } else {
                        missingMediaCount += 1
                        mediaRows[idx]["file_path"] = .string(baseName.map { "uploads/\($0)" } ?? "")
                    }
                }
                tablesToRestore["media_assets"] = mediaRows
            }

            // 5. 单同步事务内原子替换全部 15 张表并重建 FTS5 全文索引
            try await repository.restoreAllTablesAtomically(tablesToRestore)

            let counts = Self.computeCounts(for: tablesToRestore)
            await runAfterRestoreHooks(succeeded: true)
            return BackupImportResult(
                ok: true,
                importedAt: Self.iso8601String(from: Date()),
                mode: "replace",
                manifest: verified.manifest,
                counts: counts,
                restoredMediaCount: restoredMediaCount,
                missingMediaCount: missingMediaCount,
                safetyBackupPath: safetyBackupURL.path,
                warnings: verified.warnings
            )
        } catch {
            await runAfterRestoreHooks(succeeded: false)
            throw error
        }
    }

    // MARK: - Verification

    private func verifyPackage(at url: URL) throws -> VerifiedPackage {
        let extracted = try ZipArchive.extractBackupEntries(from: url)

        // 1. 提前探测版本，避免新版本备份触发泛化解析错误
        if let probe = try? JSONDecoder().decode(ManifestVersionProbe.self, from: extracted.manifestData) {
            if let schemaVersion = probe.schemaVersion, schemaVersion > SchemaSQL.currentSchemaVersion {
                throw AppError.backupUnsupportedVersion(
                    found: schemaVersion,
                    supported: SchemaSQL.currentSchemaVersion
                )
            }
            if let formatVersion = probe.formatVersion, formatVersion != Self.formatVersion {
                throw AppError.backupCorrupted("不支持的备份包格式版本：v\(formatVersion)")
            }
        }

        let manifest: BackupManifest
        do {
            manifest = try JSONDecoder().decode(BackupManifest.self, from: extracted.manifestData)
        } catch {
            throw AppError.backupCorrupted("manifest.json 清单格式无效")
        }

        guard manifest.formatVersion == Self.formatVersion else {
            throw AppError.backupCorrupted("不支持的备份包格式版本：v\(manifest.formatVersion)")
        }
        guard manifest.schemaVersion >= 1 else {
            throw AppError.backupCorrupted("manifest.json 的 schemaVersion 无效")
        }
        guard manifest.schemaVersion <= SchemaSQL.currentSchemaVersion else {
            throw AppError.backupUnsupportedVersion(
                found: manifest.schemaVersion,
                supported: SchemaSQL.currentSchemaVersion
            )
        }

        // 2. 校验 database.json SHA-256
        let actualDBSha = LocalMediaStore.sha256Hex(of: extracted.databaseData)
        guard actualDBSha == manifest.databaseSha256.lowercased() else {
            throw AppError.backupChecksumMismatch("database.json 校验未通过，文件可能已损坏")
        }

        // 3. 校验媒体条目清单、SHA-256 与位图魔数
        var normalizedChecksums: [String: String] = [:]
        for (rawKey, rawSha) in manifest.mediaChecksums {
            guard let normalizedKey = ZipArchive.normalizeMediaEntryPath(rawKey) else {
                throw AppError.backupCorrupted("manifest.json 包含非法媒体条目路径：\(rawKey)")
            }
            guard normalizedChecksums[normalizedKey] == nil else {
                throw AppError.backupCorrupted("manifest.json 包含重复媒体校验项：\(normalizedKey)")
            }
            let lowerSha = rawSha.lowercased()
            guard lowerSha.count == 64,
                  lowerSha.allSatisfy({ ("0"..."9").contains($0) || ("a"..."f").contains($0) }) else {
                throw AppError.backupCorrupted("manifest.json 包含无效的 SHA-256 摘要：\(normalizedKey)")
            }
            normalizedChecksums[normalizedKey] = lowerSha
        }

        guard extracted.mediaFiles.count == normalizedChecksums.count else {
            throw AppError.backupChecksumMismatch(
                "媒体文件数量（\(extracted.mediaFiles.count)）与清单（\(normalizedChecksums.count)）不一致"
            )
        }

        var verifiedMedia: [String: (data: Data, detected: DetectedRasterImage)] = [:]
        for (entryPath, bytes) in extracted.mediaFiles {
            guard let expectedSha = normalizedChecksums[entryPath] else {
                throw AppError.backupChecksumMismatch("发现未在清单中登记的媒体文件：\(entryPath)")
            }
            let actualSha = LocalMediaStore.sha256Hex(of: bytes)
            guard actualSha == expectedSha else {
                throw AppError.backupChecksumMismatch("媒体文件校验失败：\(entryPath)")
            }
            guard let detected = LocalMediaStore.detectSafeRasterMagic(bytes) else {
                throw AppError.backupCorrupted("媒体文件不是受支持的位图格式：\(entryPath)")
            }
            let ext = entryPath.split(separator: ".").last.map(String.init) ?? ""
            guard LocalMediaStore.isExtensionCompatible(ext, with: detected) else {
                throw AppError.backupCorrupted("媒体文件扩展名与实际格式不符：\(entryPath)")
            }
            verifiedMedia[entryPath] = (bytes, detected)
        }

        // 4. 解析并校验 database.json
        let dump: BackupDatabaseDump
        do {
            dump = try JSONDecoder().decode(BackupDatabaseDump.self, from: extracted.databaseData)
        } catch {
            throw AppError.backupCorrupted("database.json 结构无效")
        }

        guard dump.formatVersion == Self.formatVersion else {
            throw AppError.backupCorrupted("database.json 格式版本不匹配")
        }
        guard dump.schemaVersion <= SchemaSQL.currentSchemaVersion else {
            throw AppError.backupUnsupportedVersion(
                found: dump.schemaVersion,
                supported: SchemaSQL.currentSchemaVersion
            )
        }
        guard dump.schemaVersion == manifest.schemaVersion else {
            throw AppError.backupCorrupted("manifest.json 与 database.json 的 schemaVersion 不一致")
        }

        for table in SchemaSQL.backupTablesInOrder where dump.tables[table] == nil {
            if dump.schemaVersion < 4 && Self.optionalV4Tables.contains(table) {
                continue
            }
            throw AppError.backupCorrupted("database.json 缺少必需数据表：\(table)")
        }

        // 校验 app_settings 白名单及 social_snapshots owner_type 约束
        let allowlist = Set(SchemaSQL.backupAppSettingsAllowlist)
        for row in dump.tables["app_settings"] ?? [] {
            guard let key = row["key"]?.stringValue, allowlist.contains(key) else {
                throw AppError.backupCorrupted("备份包包含不允许恢复的设置项")
            }
        }
        for row in dump.tables["social_snapshots"] ?? [] {
            let ownerType: String
            switch row["owner_type"] {
            case .none, .some(.null):
                ownerType = "contact"
            case .some(.string(let rawOwner)) where rawOwner == "contact" || rawOwner == "self":
                ownerType = rawOwner
            default:
                throw AppError.backupCorrupted("social_snapshots 包含无效 owner_type")
            }
            let contactId = row["contact_id"] ?? .null
            let selfProfileId = row["self_profile_id"] ?? .null
            if ownerType == "contact" {
                guard case .string(let cid) = contactId, !cid.isEmpty, selfProfileId == .null else {
                    throw AppError.backupCorrupted("social_snapshots 记录的 contact 归属关系无效")
                }
            } else if ownerType == "self" {
                guard contactId == .null, case .string(let sid) = selfProfileId, !sid.isEmpty else {
                    throw AppError.backupCorrupted("social_snapshots 记录的 self 归属关系无效")
                }
            }
        }

        // 校验 agent_conversations / agent_messages 行级字段约束（对齐 TS 端 Zod 校验）
        for row in dump.tables["agent_conversations"] ?? [] {
            let lastContactOk: Bool
            switch row["last_contact_id"] {
            case .none, .some(.null), .some(.string): lastContactOk = true
            default: lastContactOk = false
            }
            guard let id = row["id"]?.stringValue, !id.isEmpty,
                  row["title"]?.stringValue != nil,
                  lastContactOk,
                  case .some(.int(let pinned)) = row["pinned"], (pinned == 0 || pinned == 1),
                  case .some(.int(_)) = row["created_at"],
                  case .some(.int(_)) = row["updated_at"] else {
                throw AppError.backupCorrupted("agent_conversations 记录字段无效")
            }
        }
        let validAgentRoles: Set<String> = ["user", "assistant", "system"]
        let validAgentStatuses: Set<String> = ["streaming", "completed", "aborted", "error"]
        for row in dump.tables["agent_messages"] ?? [] {
            guard let id = row["id"]?.stringValue, !id.isEmpty,
                  let conversationId = row["conversation_id"]?.stringValue, !conversationId.isEmpty,
                  let role = row["role"]?.stringValue, validAgentRoles.contains(role),
                  row["content"]?.stringValue != nil,
                  let status = row["status"]?.stringValue, validAgentStatuses.contains(status),
                  case .some(.int(_)) = row["created_at"],
                  case .some(.int(_)) = row["updated_at"] else {
                throw AppError.backupCorrupted("agent_messages 记录字段无效")
            }
        }

        // 5. 生成非阻断警告信息
        var warnings: [String] = []
        let mediaAssets = dump.tables["media_assets"] ?? []
        if !manifest.includeMediaAssets && !mediaAssets.isEmpty {
            warnings.append("此备份包未包含图片/视频帧文件（共 \(mediaAssets.count) 条媒体记录仅保留元信息）。")
        } else if !mediaAssets.isEmpty {
            var missingCount = 0
            for row in mediaAssets {
                let rawPath = row["file_path"]?.stringValue ?? ""
                let normalized = ZipArchive.normalizeMediaEntryPath(rawPath)
                let baseName = Self.extractSafeMediaBasename(rawPath)
                let found = (normalized.map { verifiedMedia[$0] != nil } ?? false)
                    || (baseName.map { verifiedMedia["media/\($0)"] != nil } ?? false)
                if !found {
                    missingCount += 1
                }
            }
            if missingCount > 0 {
                warnings.append("有 \(missingCount) 条媒体记录在备份包中缺少对应图片文件。")
            }
        }

        return VerifiedPackage(
            manifest: manifest,
            dump: dump,
            mediaFiles: verifiedMedia,
            warnings: warnings
        )
    }

    // MARK: - Helpers

    private static func computeCounts(for tables: [String: [[String: BackupJSONValue]]]) -> [String: Int] {
        var counts: [String: Int] = [:]
        for table in SchemaSQL.backupTablesInOrder {
            counts[table] = tables[table]?.count ?? 0
        }
        counts["records"] =
            (counts["chat_sessions"] ?? 0)
            + (counts["chat_messages"] ?? 0)
            + (counts["memory_facts"] ?? 0)
            + (counts["episodic_lessons"] ?? 0)
            + (counts["profile_change_proposals"] ?? 0)
            + (counts["simulations"] ?? 0)
            + (counts["social_snapshots"] ?? 0)
            + (counts["agent_conversations"] ?? 0)
            + (counts["agent_messages"] ?? 0)
        return counts
    }

    private static func extractSafeMediaBasename(_ rawPath: String) -> String? {
        guard !rawPath.isEmpty else { return nil }
        let normalized = rawPath.replacingOccurrences(of: "\\", with: "/")
        guard !normalized.contains(".."), !normalized.contains("\0") else { return nil }
        guard let last = normalized.split(separator: "/").last else { return nil }
        let lower = String(last).lowercased()
        guard let dotIdx = lower.lastIndex(of: ".") else { return nil }
        let hashPart = String(lower[..<dotIdx])
        let extPart = String(lower[lower.index(after: dotIdx)...])
        guard (16...64).contains(hashPart.count),
              hashPart.allSatisfy({ ("0"..."9").contains($0) || ("a"..."f").contains($0) }),
              ["jpg", "jpeg", "png", "webp", "gif"].contains(extPart) else {
            return nil
        }
        return lower
    }

    private static func iso8601String(from date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: date)
    }
}
