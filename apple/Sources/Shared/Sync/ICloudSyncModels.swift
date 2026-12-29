import CloudKit
import Foundation

// MARK: - Constants

/// iCloud CloudKit 私有数据库同步常量。
public enum ICloudSyncConstants {
    public static let containerIdentifier = "iCloud.cn.neo7.seecue"
    public static let zoneName = "SeeCuePrivateZone"
    public static let entityRecordType = "SeeCueEntity"
    public static let mediaRecordType = "SeeCueMedia"
    public static let inlinePayloadLimitBytes = 256 * 1024 // 256 KB
    public static let compressionThresholdBytes = 4 * 1024 // 4 KB

    /// 唯一允许同步到 iCloud 的 `app_settings` 键白名单（严禁同步 AI 密钥、主题或本机偏好）。
    public static let appSettingsAllowlist: Set<String> = [
        "social_media_analysis",
        "self_profile_customized",
    ]

    /// 需要持久化在 `icloud_sync_state` 中的内部状态键。
    public enum StateKey {
        public static let syncEnabled = "sync_enabled"
        public static let syncMediaEnabled = "sync_media_enabled"
        public static let engineStateSerialization = "ck_engine_state_serialization"
        public static let lastSyncedAtMs = "last_synced_at_ms"
        public static let lastFetchedAtMs = "last_fetched_at_ms"
        public static let userRecordID = "ck_user_record_id"
        public static let initialSyncCompleted = "initial_sync_completed"
        public static let zoneCreated = "ck_zone_created"
    }

    public static var zoneID: CKRecordZone.ID {
        CKRecordZone.ID(zoneName: zoneName, ownerName: CKCurrentUserDefaultName)
    }
}

// MARK: - Sync State & UI Snapshot

public enum ICloudSyncUnavailableCause: Sendable, Equatable {
    case notSignedIn
    case restricted
    case quotaExceeded
    case capabilityUnavailable(CloudKitUnavailableReason)
    case accountTemporarilyUnavailable

    public var message: String {
        switch self {
        case .notSignedIn:
            return "当前设备尚未登录 iCloud 账号，请在系统设置中登录后再开启云同步。"
        case .restricted:
            return "当前设备的 iCloud 权限受到系统限制，无法开启云同步。"
        case .quotaExceeded:
            return "你的 iCloud 存储空间已满，清理空间后即可恢复同步。"
        case .capabilityUnavailable(let reason):
            return reason.localizedMessage
        case .accountTemporarilyUnavailable:
            return "暂时无法确认 iCloud 账号状态，请稍后重试。"
        }
    }
}

public enum ICloudSyncFailureKind: String, Sendable, Equatable {
    case network
    case rateLimited
    case credentialsExpired
    case quotaExceeded
    case schemaMismatch
    case localBusy
    case other
}

public struct ICloudSyncFailure: Sendable, Equatable {
    public let kind: ICloudSyncFailureKind
    public let message: String
    public let diagnosticCode: String?
    public let retryAfterSeconds: TimeInterval?

    public init(
        kind: ICloudSyncFailureKind,
        message: String,
        diagnosticCode: String? = nil,
        retryAfterSeconds: TimeInterval? = nil
    ) {
        self.kind = kind
        self.message = message
        self.diagnosticCode = diagnosticCode
        self.retryAfterSeconds = retryAfterSeconds
    }
}

public enum ICloudSyncPhase: Sendable, Equatable {
    case disabled
    case initialMerging
    case syncing
    case synced(lastSyncedAt: Date)
    case pending(count: Int, isOffline: Bool)
    case unavailable(ICloudSyncUnavailableCause)
    case failed(ICloudSyncFailure)
}

/// 面向 UI 展示的只读 iCloud 同步状态快照。
public struct ICloudSyncSnapshot: Sendable, Equatable {
    public let phase: ICloudSyncPhase
    public let isEnabled: Bool
    public let syncMediaEnabled: Bool
    public let pendingCount: Int
    public let bufferedInboundCount: Int
    public let lastSyncedAt: Date?
    public let isOffline: Bool
    public let summaryText: String
    public let detailText: String?
    public let diagnosticCode: String?

    public init(
        phase: ICloudSyncPhase,
        isEnabled: Bool,
        syncMediaEnabled: Bool,
        pendingCount: Int = 0,
        bufferedInboundCount: Int = 0,
        lastSyncedAt: Date? = nil,
        isOffline: Bool = false,
        summaryText: String,
        detailText: String? = nil,
        diagnosticCode: String? = nil
    ) {
        self.phase = phase
        self.isEnabled = isEnabled
        self.syncMediaEnabled = syncMediaEnabled
        self.pendingCount = pendingCount
        self.bufferedInboundCount = bufferedInboundCount
        self.lastSyncedAt = lastSyncedAt
        self.isOffline = isOffline
        self.summaryText = summaryText
        self.detailText = detailText
        self.diagnosticCode = diagnosticCode
    }

    public static let disabled = ICloudSyncSnapshot(
        phase: .disabled,
        isEnabled: false,
        syncMediaEnabled: true,
        summaryText: "未开启"
    )
}

// MARK: - Apply Summary

/// 单次从 iCloud 拉取并合并到本地 SQLite 后的精确变更摘要，供 UI 增量刷新。
public struct ICloudSyncApplySummary: Sendable, Equatable {
    public var affectedTables: Set<String>
    public var affectedContactIds: Set<String>
    public var didUpdateSelfProfile: Bool
    public var didUpdateDeepDivePolicy: Bool
    public var didUpdateAgentData: Bool
    public var pulledChangeCount: Int
    public var encounteredNewerSchemaVersion: Int?

    public init(
        affectedTables: Set<String> = [],
        affectedContactIds: Set<String> = [],
        didUpdateSelfProfile: Bool = false,
        didUpdateDeepDivePolicy: Bool = false,
        didUpdateAgentData: Bool = false,
        pulledChangeCount: Int = 0,
        encounteredNewerSchemaVersion: Int? = nil
    ) {
        self.affectedTables = affectedTables
        self.affectedContactIds = affectedContactIds
        self.didUpdateSelfProfile = didUpdateSelfProfile
        self.didUpdateDeepDivePolicy = didUpdateDeepDivePolicy
        self.didUpdateAgentData = didUpdateAgentData
        self.pulledChangeCount = pulledChangeCount
        self.encounteredNewerSchemaVersion = encounteredNewerSchemaVersion
    }

    public var hasChanges: Bool {
        pulledChangeCount > 0 || !affectedTables.isEmpty
    }

    public mutating func merge(_ other: ICloudSyncApplySummary) {
        affectedTables.formUnion(other.affectedTables)
        affectedContactIds.formUnion(other.affectedContactIds)
        didUpdateSelfProfile = didUpdateSelfProfile || other.didUpdateSelfProfile
        didUpdateDeepDivePolicy = didUpdateDeepDivePolicy || other.didUpdateDeepDivePolicy
        didUpdateAgentData = didUpdateAgentData || other.didUpdateAgentData
        pulledChangeCount += other.pulledChangeCount
        if let version = other.encounteredNewerSchemaVersion {
            encounteredNewerSchemaVersion = max(encounteredNewerSchemaVersion ?? version, version)
        }
    }
}

// MARK: - Internal Transfer Models

public struct ICloudInboundEntityRecord: Sendable {
    public let recordName: String
    public let tableName: String
    public let rowPK: String
    public let schemaVersion: Int
    public let clientModifiedAt: Int64
    public let originDeviceId: String
    public let payloadJSON: String?
    public let isDeleted: Bool
    public let systemFieldsBlob: Data?

    public init(
        recordName: String,
        tableName: String,
        rowPK: String,
        schemaVersion: Int,
        clientModifiedAt: Int64,
        originDeviceId: String,
        payloadJSON: String?,
        isDeleted: Bool,
        systemFieldsBlob: Data?
    ) {
        self.recordName = recordName
        self.tableName = tableName
        self.rowPK = rowPK
        self.schemaVersion = schemaVersion
        self.clientModifiedAt = clientModifiedAt
        self.originDeviceId = originDeviceId
        self.payloadJSON = payloadJSON
        self.isDeleted = isDeleted
        self.systemFieldsBlob = systemFieldsBlob
    }
}

public struct ICloudDirtyEntry: Sendable, Equatable {
    public let tableName: String
    public let rowPK: String
    public let op: String // "upsert" | "delete"
    public let changedAtMs: Int64
    public let retryCount: Int

    public init(tableName: String, rowPK: String, op: String, changedAtMs: Int64, retryCount: Int) {
        self.tableName = tableName
        self.rowPK = rowPK
        self.op = op
        self.changedAtMs = changedAtMs
        self.retryCount = retryCount
    }
}

public struct ICloudMediaStateEntry: Sendable, Equatable {
    public let sha256: String
    public let recordName: String
    public let relativePath: String
    public let fileExt: String
    public let byteCount: Int64
    public let uploadState: String
    public let downloadState: String
    public let systemFieldsBlob: Data?
    public let updatedAt: Int64

    public init(
        sha256: String,
        recordName: String,
        relativePath: String,
        fileExt: String,
        byteCount: Int64,
        uploadState: String,
        downloadState: String,
        systemFieldsBlob: Data?,
        updatedAt: Int64
    ) {
        self.sha256 = sha256
        self.recordName = recordName
        self.relativePath = relativePath
        self.fileExt = fileExt
        self.byteCount = byteCount
        self.uploadState = uploadState
        self.downloadState = downloadState
        self.systemFieldsBlob = systemFieldsBlob
        self.updatedAt = updatedAt
    }
}

public struct ICloudSyncError: LocalizedError, Sendable, Equatable {
    public let failure: ICloudSyncFailure

    public init(failure: ICloudSyncFailure) {
        self.failure = failure
    }

    public var errorDescription: String? {
        failure.message
    }
}

// MARK: - Error Mapper

/// 将 CloudKit / 系统错误统一映射为面向用户的直白中文摘要与简短诊断码。
public enum ICloudSyncErrorMapper {
    public static func map(_ error: Error) -> ICloudSyncFailure {
        if let syncError = error as? ICloudSyncError {
            return syncError.failure
        }
        if let appError = error as? AppError {
            return ICloudSyncFailure(
                kind: .other,
                message: appError.errorDescription ?? "本地数据处理失败，请稍后重试。",
                diagnosticCode: "LOCAL_ERR"
            )
        }
        if let ckError = error as? CKError {
            return mapCKError(ckError)
        }
        let nsError = error as NSError
        if nsError.domain == NSURLErrorDomain {
            return ICloudSyncFailure(
                kind: .network,
                message: "当前网络连接不稳定，改动已安全保存在本机，联网后会自动同步。",
                diagnosticCode: "NET_\(nsError.code)"
            )
        }
        return ICloudSyncFailure(
            kind: .other,
            message: "同步遇到暂时问题，你的数据仍安全保存在本机，稍后会自动重试。",
            diagnosticCode: "ERR_\(nsError.code)"
        )
    }

    public static func mapCKError(_ error: CKError) -> ICloudSyncFailure {
        let codeLabel = "CK_\(error.code.rawValue)"
        let retryAfter = error.retryAfterSeconds

        switch error.code {
        case .networkUnavailable, .networkFailure:
            return ICloudSyncFailure(
                kind: .network,
                message: "当前网络不可用，本机改动已排队等待联网后自动同步。",
                diagnosticCode: codeLabel,
                retryAfterSeconds: retryAfter
            )
        case .requestRateLimited, .zoneBusy, .serviceUnavailable:
            return ICloudSyncFailure(
                kind: .rateLimited,
                message: "iCloud 服务当前较忙，稍后会自动重试。",
                diagnosticCode: codeLabel,
                retryAfterSeconds: retryAfter ?? 15
            )
        case .quotaExceeded:
            return ICloudSyncFailure(
                kind: .quotaExceeded,
                message: "你的 iCloud 存储空间已满，请释放空间后继续同步。",
                diagnosticCode: codeLabel
            )
        case .notAuthenticated:
            return ICloudSyncFailure(
                kind: .credentialsExpired,
                message: "iCloud 登录状态已失效，请在系统设置中重新登录。",
                diagnosticCode: codeLabel
            )
        case .accountTemporarilyUnavailable:
            return ICloudSyncFailure(
                kind: .credentialsExpired,
                message: "iCloud 账号暂时不可用，请稍后重试。",
                diagnosticCode: codeLabel,
                retryAfterSeconds: retryAfter ?? 10
            )
        case .permissionFailure:
            return ICloudSyncFailure(
                kind: .credentialsExpired,
                message: "当前账号没有访问此 iCloud 空间的权限。",
                diagnosticCode: codeLabel
            )
        case .managedAccountRestricted:
            return ICloudSyncFailure(
                kind: .credentialsExpired,
                message: "当前设备账号受限，无法使用 iCloud 云同步。",
                diagnosticCode: codeLabel
            )
        case .changeTokenExpired:
            return ICloudSyncFailure(
                kind: .other,
                message: "同步进度需要刷新，正在重新拉取最新记录。",
                diagnosticCode: codeLabel
            )
        case .zoneNotFound, .userDeletedZone:
            return ICloudSyncFailure(
                kind: .other,
                message: "iCloud 同步空间已被移除，已保留本机全部数据。",
                diagnosticCode: codeLabel
            )
        case .limitExceeded:
            return ICloudSyncFailure(
                kind: .other,
                message: "单次同步数据量较大，系统会自动分批处理。",
                diagnosticCode: codeLabel
            )
        case .incompatibleVersion:
            return ICloudSyncFailure(
                kind: .schemaMismatch,
                message: "云端数据由更新版本的 SeeCue 写入，请先更新应用后再同步。",
                diagnosticCode: codeLabel
            )
        case .badContainer, .missingEntitlement:
            return ICloudSyncFailure(
                kind: .other,
                message: "当前安装包未开启 iCloud 同步能力，可使用下方 .seecue 离线备份。",
                diagnosticCode: codeLabel
            )
        case .partialFailure:
            if let partials = error.partialErrorsByItemID?.values,
               let first = partials.first {
                return map(first)
            }
            return ICloudSyncFailure(
                kind: .other,
                message: "部分内容暂时未能同步，稍后会自动重试。",
                diagnosticCode: codeLabel
            )
        default:
            return ICloudSyncFailure(
                kind: .other,
                message: "iCloud 同步暂时失败，本机数据不受影响，稍后会自动重试。",
                diagnosticCode: codeLabel,
                retryAfterSeconds: retryAfter
            )
        }
    }

    public static func mapAccountStatus(_ status: CKAccountStatus) -> ICloudSyncUnavailableCause? {
        switch status {
        case .available:
            return nil
        case .noAccount:
            return .notSignedIn
        case .restricted:
            return .restricted
        case .couldNotDetermine:
            return .accountTemporarilyUnavailable
        case .temporarilyUnavailable:
            return .accountTemporarilyUnavailable
        @unknown default:
            return .accountTemporarilyUnavailable
        }
    }
}
