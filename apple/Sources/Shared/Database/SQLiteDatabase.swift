import Foundation
import SQLite3

/// 绑定文本与二进制参数时统一使用 `SQLITE_TRANSIENT`，避免 Swift 临时缓冲区悬垂。
private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

/// SQLite 绑定/读取值类型（线程安全）。
public enum SQLiteValue: Sendable, Equatable {
    case null
    case integer(Int64)
    case real(Double)
    case text(String)
    case blob(Data)

    public init(_ value: Int?) {
        if let value { self = .integer(Int64(value)) } else { self = .null }
    }

    public init(_ value: Int64?) {
        if let value { self = .integer(value) } else { self = .null }
    }

    public init(_ value: Double?) {
        if let value { self = .real(value) } else { self = .null }
    }

    public init(_ value: String?) {
        if let value { self = .text(value) } else { self = .null }
    }

    public init(_ value: Bool) {
        self = .integer(value ? 1 : 0)
    }

    public init(_ value: Data?) {
        if let value { self = .blob(value) } else { self = .null }
    }
}

/// 单行 SQLite 查询结果。
public struct SQLiteRow: Sendable {
    public let columns: [String]
    public let valuesByName: [String: SQLiteValue]
    public let valuesByIndex: [SQLiteValue]

    public init(columns: [String], values: [SQLiteValue]) {
        self.columns = columns
        self.valuesByIndex = values
        var map: [String: SQLiteValue] = [:]
        map.reserveCapacity(columns.count)
        for (idx, col) in columns.enumerated() where idx < values.count {
            map[col] = values[idx]
        }
        self.valuesByName = map
    }

    public func value(_ column: String) -> SQLiteValue {
        valuesByName[column] ?? .null
    }

    public func optionalString(_ column: String) -> String? {
        switch value(column) {
        case .text(let s): return s
        case .integer(let i): return String(i)
        case .real(let d): return String(d)
        case .null, .blob: return nil
        }
    }

    public func string(_ column: String, default fallback: String = "") -> String {
        optionalString(column) ?? fallback
    }

    public func optionalInt64(_ column: String) -> Int64? {
        switch value(column) {
        case .integer(let i): return i
        case .real(let d): return Int64(d)
        case .text(let s): return Int64(s)
        case .null, .blob: return nil
        }
    }

    public func int64(_ column: String, default fallback: Int64 = 0) -> Int64 {
        optionalInt64(column) ?? fallback
    }

    public func optionalInt(_ column: String) -> Int? {
        optionalInt64(column).map { Int($0) }
    }

    public func int(_ column: String, default fallback: Int = 0) -> Int {
        optionalInt(column) ?? fallback
    }

    public func optionalDouble(_ column: String) -> Double? {
        switch value(column) {
        case .real(let d): return d
        case .integer(let i): return Double(i)
        case .text(let s): return Double(s)
        case .null, .blob: return nil
        }
    }

    public func double(_ column: String, default fallback: Double = 0) -> Double {
        optionalDouble(column) ?? fallback
    }

    public func bool(_ column: String, default fallback: Bool = false) -> Bool {
        guard let v = optionalInt64(column) else { return fallback }
        return v != 0
    }

    public func data(_ column: String) -> Data? {
        if case .blob(let d) = value(column) { return d }
        return nil
    }
}

/// 同步 SQLite 执行器，仅在 `SQLiteDatabase` actor 隔离域或同步事务闭包内使用，避免 `await` 重入。
public final class SQLiteExecutor {
    fileprivate let db: OpaquePointer

    fileprivate init(db: OpaquePointer) {
        self.db = db
    }

    public func exec(_ sql: String) throws {
        var errorPtr: UnsafeMutablePointer<CChar>?
        let rc = sqlite3_exec(db, sql, nil, nil, &errorPtr)
        if rc != SQLITE_OK {
            let message = errorPtr.map { String(cString: $0) } ?? Self.lastErrorMessage(db)
            if let errorPtr {
                sqlite3_free(errorPtr)
            }
            throw AppError.databaseError("\(message) (code \(rc))")
        }
    }

    @discardableResult
    public func run(_ sql: String, bindings: [SQLiteValue] = []) throws -> Int {
        var stmt: OpaquePointer?
        let prepareRC = sqlite3_prepare_v2(db, sql, -1, &stmt, nil)
        guard prepareRC == SQLITE_OK, let stmt else {
            throw AppError.databaseError("\(Self.lastErrorMessage(db)) (prepare code \(prepareRC))")
        }
        defer { sqlite3_finalize(stmt) }

        try bind(bindings, to: stmt)

        let stepRC = sqlite3_step(stmt)
        guard stepRC == SQLITE_DONE || stepRC == SQLITE_ROW else {
            throw AppError.databaseError("\(Self.lastErrorMessage(db)) (step code \(stepRC))")
        }
        return Int(sqlite3_changes(db))
    }

    public func query(_ sql: String, bindings: [SQLiteValue] = []) throws -> [SQLiteRow] {
        var stmt: OpaquePointer?
        let prepareRC = sqlite3_prepare_v2(db, sql, -1, &stmt, nil)
        guard prepareRC == SQLITE_OK, let stmt else {
            throw AppError.databaseError("\(Self.lastErrorMessage(db)) (prepare code \(prepareRC))")
        }
        defer { sqlite3_finalize(stmt) }

        try bind(bindings, to: stmt)

        let columnCount = Int(sqlite3_column_count(stmt))
        var columns: [String] = []
        columns.reserveCapacity(columnCount)
        for col in 0..<columnCount {
            if let namePtr = sqlite3_column_name(stmt, Int32(col)) {
                columns.append(String(cString: namePtr))
            } else {
                columns.append("col_\(col)")
            }
        }

        var rows: [SQLiteRow] = []
        while true {
            let stepRC = sqlite3_step(stmt)
            if stepRC == SQLITE_ROW {
                var values: [SQLiteValue] = []
                values.reserveCapacity(columnCount)
                for col in 0..<columnCount {
                    values.append(readColumn(stmt, index: Int32(col)))
                }
                rows.append(SQLiteRow(columns: columns, values: values))
            } else if stepRC == SQLITE_DONE {
                break
            } else {
                throw AppError.databaseError("\(Self.lastErrorMessage(db)) (step code \(stepRC))")
            }
        }
        return rows
    }

    public func queryOne(_ sql: String, bindings: [SQLiteValue] = []) throws -> SQLiteRow? {
        try query(sql, bindings: bindings).first
    }

    public func scalarInt(_ sql: String, bindings: [SQLiteValue] = []) throws -> Int {
        guard let row = try queryOne(sql, bindings: bindings),
              let first = row.valuesByIndex.first else {
            return 0
        }
        switch first {
        case .integer(let i): return Int(i)
        case .real(let d): return Int(d)
        case .text(let s): return Int(s) ?? 0
        case .null, .blob: return 0
        }
    }

    public func lastInsertRowId() -> Int64 {
        sqlite3_last_insert_rowid(db)
    }

    public func totalChanges() -> Int64 {
        Int64(sqlite3_total_changes(db))
    }

    private func bind(_ bindings: [SQLiteValue], to stmt: OpaquePointer) throws {
        for (offset, value) in bindings.enumerated() {
            let idx = Int32(offset + 1)
            let rc: Int32
            switch value {
            case .null:
                rc = sqlite3_bind_null(stmt, idx)
            case .integer(let intVal):
                rc = sqlite3_bind_int64(stmt, idx, intVal)
            case .real(let doubleVal):
                rc = sqlite3_bind_double(stmt, idx, doubleVal)
            case .text(let stringVal):
                let utf8 = Array(stringVal.utf8)
                if utf8.isEmpty {
                    rc = sqlite3_bind_text(stmt, idx, "", 0, SQLITE_TRANSIENT)
                } else {
                    rc = utf8.withUnsafeBytes { rawBuffer in
                        sqlite3_bind_text(
                            stmt,
                            idx,
                            rawBuffer.baseAddress?.assumingMemoryBound(to: CChar.self),
                            Int32(rawBuffer.count),
                            SQLITE_TRANSIENT
                        )
                    }
                }
            case .blob(let dataVal):
                if dataVal.isEmpty {
                    rc = sqlite3_bind_blob(stmt, idx, nil, 0, SQLITE_TRANSIENT)
                } else {
                    rc = dataVal.withUnsafeBytes { rawBuffer in
                        sqlite3_bind_blob(
                            stmt,
                            idx,
                            rawBuffer.baseAddress,
                            Int32(rawBuffer.count),
                            SQLITE_TRANSIENT
                        )
                    }
                }
            }
            if rc != SQLITE_OK {
                throw AppError.databaseError("SQL 参数绑定失败：\(Self.lastErrorMessage(db)) (code \(rc))")
            }
        }
    }

    private func readColumn(_ stmt: OpaquePointer, index: Int32) -> SQLiteValue {
        switch sqlite3_column_type(stmt, index) {
        case SQLITE_INTEGER:
            return .integer(sqlite3_column_int64(stmt, index))
        case SQLITE_FLOAT:
            return .real(sqlite3_column_double(stmt, index))
        case SQLITE_TEXT:
            guard let ptr = sqlite3_column_text(stmt, index) else {
                return .text("")
            }
            let byteCount = Int(sqlite3_column_bytes(stmt, index))
            let buffer = UnsafeBufferPointer(start: ptr, count: byteCount)
            return .text(String(decoding: buffer, as: UTF8.self))
        case SQLITE_BLOB:
            guard let ptr = sqlite3_column_blob(stmt, index) else {
                return .blob(Data())
            }
            let byteCount = Int(sqlite3_column_bytes(stmt, index))
            return .blob(Data(bytes: ptr, count: byteCount))
        case SQLITE_NULL:
            return .null
        default:
            return .null
        }
    }

    fileprivate static func lastErrorMessage(_ db: OpaquePointer?) -> String {
        guard let db, let ptr = sqlite3_errmsg(db) else {
            return "未知 SQLite 错误"
        }
        return String(cString: ptr)
    }
}

/// 基于系统 `SQLite3` 的本地私有数据库 Actor。
/// 保证连接初始化、PRAGMA 配置、Schema 建表/迁移、同步事务与 `VACUUM INTO` 安全快照的线程安全。
public actor SQLiteDatabase {
    public nonisolated let databaseURL: URL

    private var db: OpaquePointer?
    private var transactionDepth: Int = 0
    private var internalSuppressionDepth: Int = 0
    private var externalSuppressionDepth: Int = 0
    private var localMutationObserver: (@Sendable () -> Void)?
    private var usesTrigramFTS: Bool = true

    public init(databaseURL: URL) throws {
        self.databaseURL = databaseURL.standardizedFileURL

        let parentDir = self.databaseURL.deletingLastPathComponent()
        let fm = FileManager.default
        if !fm.fileExists(atPath: parentDir.path) {
            do {
                try fm.createDirectory(at: parentDir, withIntermediateDirectories: true)
            } catch {
                throw AppError.fileSystemError("无法创建数据库目录：\(error.localizedDescription)")
            }
        }

        var handle: OpaquePointer?
        let openFlags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX
        let openRC = sqlite3_open_v2(self.databaseURL.path, &handle, openFlags, nil)
        guard openRC == SQLITE_OK, let opened = handle else {
            let err = SQLiteExecutor.lastErrorMessage(handle)
            if let handle {
                sqlite3_close_v2(handle)
            }
            throw AppError.databaseError("无法打开数据库文件：\(err) (code \(openRC))")
        }

        self.db = opened
        sqlite3_busy_timeout(opened, 5000)

        var mutableURL = self.databaseURL
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? mutableURL.setResourceValues(values)

        let executor = SQLiteExecutor(db: opened)
        try executor.exec("""
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;
            PRAGMA temp_store = MEMORY;
            """)

        self.usesTrigramFTS = try Self.bootstrapSchema(using: executor)
        try ICloudSyncSchema.bootstrap(on: executor)
    }

    deinit {
        if let db {
            sqlite3_close_v2(db)
        }
    }

    /// 显式关闭数据库连接（主要用于测试清理）。
    public func close() {
        if let handle = db {
            sqlite3_close_v2(handle)
            db = nil
        }
    }

    public func isUsingTrigramFTS() -> Bool {
        usesTrigramFTS
    }

    /// 注册本地业务写入观察者（仅在非抑制态、且 `capture_enabled = 1` 时外层提交后触发）。
    public func setLocalMutationObserver(_ observer: (@Sendable () -> Void)?) {
        self.localMutationObserver = observer
    }

    /// 在 Actor 隔离域内执行同步读写操作。
    @discardableResult
    public func execute<T: Sendable>(_ body: (SQLiteExecutor) throws -> T) throws -> T {
        let executor = try makeExecutor()
        let shouldObserve = transactionDepth == 0
            && internalSuppressionDepth == 0
            && externalSuppressionDepth == 0
            && localMutationObserver != nil
        let revBefore = shouldObserve ? Self.currentSyncRevMs(on: executor) : nil
        let result = try body(executor)
        if shouldObserve,
           let revBefore,
           Self.isCaptureActive(on: executor),
           let revAfter = Self.currentSyncRevMs(on: executor),
           revAfter > revBefore,
           let observer = localMutationObserver {
            observer()
        }
        return result
    }

    /// 在单个同步事务内执行闭包（事务内严禁 `await`，杜绝 Actor 重入交错）。
    @discardableResult
    public func inTransaction<T: Sendable>(_ body: (SQLiteExecutor) throws -> T) throws -> T {
        let executor = try makeExecutor()
        let isOuter = transactionDepth == 0
        let savepointName = "nm_sp_\(transactionDepth)"
        let shouldObserve = isOuter
            && internalSuppressionDepth == 0
            && externalSuppressionDepth == 0
            && localMutationObserver != nil

        if isOuter {
            try executor.exec("BEGIN IMMEDIATE;")
        } else {
            try executor.exec("SAVEPOINT \(savepointName);")
        }
        transactionDepth += 1
        let revBefore = shouldObserve ? Self.currentSyncRevMs(on: executor) : nil

        var didDecrement = false
        do {
            let result = try body(executor)
            if isOuter {
                let willNotify: Bool
                if shouldObserve,
                   let revBefore,
                   Self.isCaptureActive(on: executor),
                   let revAfter = Self.currentSyncRevMs(on: executor) {
                    willNotify = revAfter > revBefore
                } else {
                    willNotify = false
                }
                try executor.exec("COMMIT;")
                transactionDepth = max(0, transactionDepth - 1)
                didDecrement = true
                if willNotify, let observer = localMutationObserver {
                    observer()
                }
            } else {
                try executor.exec("RELEASE SAVEPOINT \(savepointName);")
                transactionDepth = max(0, transactionDepth - 1)
                didDecrement = true
            }
            return result
        } catch {
            if !didDecrement {
                transactionDepth = max(0, transactionDepth - 1)
            }
            if isOuter {
                try? executor.exec("ROLLBACK;")
            } else {
                try? executor.exec("ROLLBACK TO SAVEPOINT \(savepointName);")
                try? executor.exec("RELEASE SAVEPOINT \(savepointName);")
            }
            throw error
        }
    }

    /// 在抑制 iCloud 变更捕获触发器的事务内执行闭包（用于云端入站合并，失败自动回滚）。
    @discardableResult
    public func inSyncSuppressedTransaction<T: Sendable>(_ body: (SQLiteExecutor) throws -> T) throws -> T {
        let executor = try makeExecutor()
        let isOuter = transactionDepth == 0
        let savepointName = "nm_sync_sp_\(transactionDepth)"

        if isOuter {
            try executor.exec("BEGIN IMMEDIATE;")
        } else {
            try executor.exec("SAVEPOINT \(savepointName);")
        }
        transactionDepth += 1
        internalSuppressionDepth += 1

        var didDecrement = false
        do {
            try executor.exec("UPDATE icloud_sync_control SET suppress_depth = suppress_depth + 1 WHERE id = 1;")
            let result = try body(executor)
            try executor.exec("UPDATE icloud_sync_control SET suppress_depth = MAX(0, suppress_depth - 1) WHERE id = 1;")
            if isOuter {
                try executor.exec("COMMIT;")
            } else {
                try executor.exec("RELEASE SAVEPOINT \(savepointName);")
            }
            internalSuppressionDepth = max(0, internalSuppressionDepth - 1)
            transactionDepth = max(0, transactionDepth - 1)
            didDecrement = true
            return result
        } catch {
            if !didDecrement {
                internalSuppressionDepth = max(0, internalSuppressionDepth - 1)
                transactionDepth = max(0, transactionDepth - 1)
            }
            if isOuter {
                try? executor.exec("ROLLBACK;")
            } else {
                try? executor.exec("ROLLBACK TO SAVEPOINT \(savepointName);")
                try? executor.exec("RELEASE SAVEPOINT \(savepointName);")
            }
            throw error
        }
    }

    /// 在跨事务操作（如 `.seecue` 备份恢复）期间外部抑制 iCloud 变更触发器。
    public func beginExternalSyncSuppression() throws {
        let executor = try makeExecutor()
        try executor.exec("UPDATE icloud_sync_control SET suppress_depth = suppress_depth + 1 WHERE id = 1;")
        externalSuppressionDepth += 1
    }

    /// 结束外部抑制（安全钳制至 `>= 0`）。
    public func endExternalSyncSuppression() throws {
        externalSuppressionDepth = max(0, externalSuppressionDepth - 1)
        let executor = try makeExecutor()
        try executor.exec("UPDATE icloud_sync_control SET suppress_depth = MAX(0, suppress_depth - 1) WHERE id = 1;")
    }

    /// 在事务外彻底回收已删除数据页并截断 WAL 日志，防止已删除隐私明文残留。
    public func vacuumAndTruncateWAL() throws {
        guard transactionDepth == 0 else {
            throw AppError.databaseError("不能在事务内执行 VACUUM 与 WAL 截断")
        }
        let executor = try makeExecutor()
        try executor.exec("VACUUM;")
        try executor.exec("PRAGMA wal_checkpoint(TRUNCATE);")
    }

    /// 在事务外使用 `VACUUM INTO` 生成一致的 SQLite 安全快照。
    public func vacuumInto(destinationURL: URL) throws {
        guard transactionDepth == 0 else {
            throw AppError.databaseError("不能在事务内执行 VACUUM INTO 快照")
        }
        let executor = try makeExecutor()
        let target = destinationURL.standardizedFileURL
        let parent = target.deletingLastPathComponent()
        let fm = FileManager.default
        if !fm.fileExists(atPath: parent.path) {
            do {
                try fm.createDirectory(at: parent, withIntermediateDirectories: true)
            } catch {
                throw AppError.fileSystemError("无法创建备份目录：\(error.localizedDescription)")
            }
        }
        if fm.fileExists(atPath: target.path) {
            do {
                try fm.removeItem(at: target)
            } catch {
                throw AppError.fileSystemError("无法覆盖已有快照文件：\(error.localizedDescription)")
            }
        }

        let escapedPath = target.path.replacingOccurrences(of: "'", with: "''")
        try executor.exec("VACUUM INTO '\(escapedPath)';")

        var mutableTarget = target
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? mutableTarget.setResourceValues(values)
    }

    /// 创建恢复前自动安全快照 `pre-restore-<timestamp>.sqlite`，仅保留最新 `keepLatest` 份。
    public func createPreRestoreBackup(
        in backupsDirectory: URL,
        keepLatest: Int = 3
    ) throws -> URL {
        try createPrefixedSnapshot(
            prefix: "pre-restore-",
            in: backupsDirectory,
            keepLatest: keepLatest
        )
    }

    /// 创建首次开启 iCloud 同步前的自动安全快照 `pre-icloud-sync-<timestamp>.sqlite`，仅保留最新 `keepLatest` 份。
    public func createPreICloudSyncBackup(
        in directory: URL,
        keepLatest: Int = 3
    ) throws -> URL {
        try createPrefixedSnapshot(
            prefix: "pre-icloud-sync-",
            in: directory,
            keepLatest: keepLatest
        )
    }

    private func createPrefixedSnapshot(
        prefix: String,
        in backupsDirectory: URL,
        keepLatest: Int
    ) throws -> URL {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyyMMdd-HHmmss-SSS"
        let filename = "\(prefix)\(formatter.string(from: Date())).sqlite"
        let targetURL = backupsDirectory.appendingPathComponent(filename, isDirectory: false)
        try vacuumInto(destinationURL: targetURL)
        Self.pruneOldSnapshots(prefix: prefix, in: backupsDirectory, keepLatest: max(1, keepLatest))
        return targetURL
    }

    /// 统计数据库主文件及 WAL/SHM 文件总字节数。
    public nonisolated func fileSizeBytes() -> Int64 {
        let fm = FileManager.default
        let candidates = [
            databaseURL.path,
            databaseURL.path + "-wal",
            databaseURL.path + "-shm",
        ]
        var total: Int64 = 0
        for path in candidates {
            if let attrs = try? fm.attributesOfItem(atPath: path),
               let size = attrs[.size] as? NSNumber {
                total += size.int64Value
            }
        }
        return total
    }

    // MARK: - Private Helpers

    private func makeExecutor() throws -> SQLiteExecutor {
        guard let db else {
            throw AppError.databaseError("数据库连接已关闭")
        }
        return SQLiteExecutor(db: db)
    }

    private static func bootstrapSchema(using executor: SQLiteExecutor) throws -> Bool {
        // 1. 15 张实体表与全部索引
        for statement in SchemaSQL.tableAndIndexDDLStatements {
            try executor.exec(statement)
        }

        // 2. FTS5 虚表（优先 trigram，若当前 SQLite 构建不支持则自动回退 unicode61）
        var usingTrigram = true
        do {
            try executor.exec(SchemaSQL.memoryFactsFTSTrigramDDL)
        } catch {
            usingTrigram = false
            try executor.exec(SchemaSQL.memoryFactsFTSUnicode61DDL)
        }

        // 3. 3 个 FTS5 同步触发器
        for triggerSQL in SchemaSQL.memoryFactsFTSTriggerStatements {
            try executor.exec(triggerSQL)
        }

        // 4. 确保 id = "default" 的默认自我画像种子存在
        let existingSelfCount = try executor.scalarInt(
            "SELECT COUNT(*) FROM self_profiles WHERE id = 'default'"
        )
        if existingSelfCount == 0 {
            let anySelfCount = try executor.scalarInt("SELECT COUNT(*) FROM self_profiles")
            if anySelfCount == 0 {
                let seed = SchemaSQL.defaultSelfProfileSeed
                let seedJSON = try SchemaSQL.defaultSelfProfileSeedJSON()
                let now = Int64.nowUnixMilliseconds()
                try executor.run(
                    """
                    INSERT OR IGNORE INTO self_profiles
                    (id, name, surface_style, core_persona, anti_patterns, life_profile, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    bindings: [
                        .text(seed.id),
                        .text(seed.name),
                        .text(seedJSON.surfaceStyleJSON),
                        .text(seedJSON.corePersonaJSON),
                        .text(seedJSON.antiPatternsJSON),
                        .text(seedJSON.lifeProfileJSON),
                        .integer(now),
                    ]
                )
            }
        }

        // 5. 写入 schema 版本号
        try executor.exec("PRAGMA user_version = \(SchemaSQL.currentSchemaVersion);")
        return usingTrigram
    }

    private static func isCaptureActive(on executor: SQLiteExecutor) -> Bool {
        let flag = (try? executor.scalarInt(
            "SELECT (capture_enabled = 1 AND suppress_depth = 0) FROM icloud_sync_control WHERE id = 1"
        )) ?? 0
        return flag == 1
    }

    private static func currentSyncRevMs(on executor: SQLiteExecutor) -> Int64? {
        guard let row = try? executor.queryOne(
            "SELECT last_rev_ms FROM icloud_sync_control WHERE id = 1"
        ) else {
            return nil
        }
        return row.optionalInt64("last_rev_ms")
    }

    private static func pruneOldSnapshots(prefix: String, in directory: URL, keepLatest: Int) {
        let fm = FileManager.default
        guard let urls = try? fm.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: [.contentModificationDateKey, .isRegularFileKey],
            options: [.skipsHiddenFiles]
        ) else {
            return
        }

        let snapshots = urls.filter { url in
            let name = url.lastPathComponent
            return name.hasPrefix(prefix) && name.hasSuffix(".sqlite")
        }
        guard snapshots.count > keepLatest else { return }

        let sorted = snapshots.sorted { lhs, rhs in
            if lhs.lastPathComponent != rhs.lastPathComponent {
                return lhs.lastPathComponent > rhs.lastPathComponent
            }
            let lDate = (try? lhs.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let rDate = (try? rhs.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return lDate > rDate
        }

        for old in sorted.dropFirst(keepLatest) {
            try? fm.removeItem(at: old)
        }
    }
}
