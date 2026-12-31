import Foundation

// MARK: - Generic JSON Container & Lossy Array Decoder

/// 通用无损 JSON 值容器，用于透传未知扩展字段及工具参数 Schema。
public enum AnyJSONValue: Codable, Sendable, Hashable {
    case null
    case bool(Bool)
    case int(Int64)
    case double(Double)
    case string(String)
    case array([AnyJSONValue])
    case object([String: AnyJSONValue])

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let boolVal = try? container.decode(Bool.self) {
            self = .bool(boolVal)
        } else if let intVal = try? container.decode(Int64.self) {
            self = .int(intVal)
        } else if let doubleVal = try? container.decode(Double.self) {
            self = .double(doubleVal)
        } else if let stringVal = try? container.decode(String.self) {
            self = .string(stringVal)
        } else if let arrayVal = try? container.decode([AnyJSONValue].self) {
            self = .array(arrayVal)
        } else if let objectVal = try? container.decode([String: AnyJSONValue].self) {
            self = .object(objectVal)
        } else {
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "不支持的 JSON 值类型"
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null:
            try container.encodeNil()
        case .bool(let value):
            try container.encode(value)
        case .int(let value):
            try container.encode(value)
        case .double(let value):
            try container.encode(value)
        case .string(let value):
            try container.encode(value)
        case .array(let value):
            try container.encode(value)
        case .object(let value):
            try container.encode(value)
        }
    }

    public var isNull: Bool {
        if case .null = self { return true }
        return false
    }

    public var boolValue: Bool? {
        if case .bool(let v) = self { return v }
        return nil
    }

    public var int64Value: Int64? {
        switch self {
        case .int(let v): return v
        case .double(let d) where d.isFinite: return Int64(d)
        default: return nil
        }
    }

    public var intValue: Int? {
        int64Value.flatMap { Int(exactly: $0) }
    }

    public var doubleValue: Double? {
        switch self {
        case .double(let d): return d
        case .int(let i): return Double(i)
        default: return nil
        }
    }

    public var stringValue: String? {
        if case .string(let s) = self { return s }
        return nil
    }

    public var arrayValue: [AnyJSONValue]? {
        if case .array(let a) = self { return a }
        return nil
    }

    public var objectValue: [String: AnyJSONValue]? {
        if case .object(let o) = self { return o }
        return nil
    }

    public subscript(_ key: String) -> AnyJSONValue? {
        guard case .object(let dict) = self else { return nil }
        return dict[key]
    }

    public subscript(_ index: Int) -> AnyJSONValue? {
        guard case .array(let arr) = self, arr.indices.contains(index) else { return nil }
        return arr[index]
    }

    public func toFoundationObject() -> Any {
        switch self {
        case .null:
            return NSNull()
        case .bool(let b):
            return b
        case .int(let i):
            return i
        case .double(let d):
            return d
        case .string(let s):
            return s
        case .array(let arr):
            return arr.map { $0.toFoundationObject() }
        case .object(let dict):
            return dict.mapValues { $0.toFoundationObject() }
        }
    }

    public static func from<T: Encodable>(_ value: T) throws -> AnyJSONValue {
        let data = try JSONEncoder().encode(value)
        return try JSONDecoder().decode(AnyJSONValue.self, from: data)
    }

    public func decode<T: Decodable>(_ type: T.Type) throws -> T {
        let data = try JSONEncoder().encode(self)
        return try JSONDecoder().decode(type, from: data)
    }

    public static func parseObjectDict(from json: String) -> [String: AnyJSONValue]? {
        guard let data = json.data(using: .utf8),
              let value = try? JSONDecoder().decode(AnyJSONValue.self, from: data),
              case .object(let dict) = value else {
            return nil
        }
        return dict
    }

    public static func encodeObjectDict(_ dict: [String: AnyJSONValue]) throws -> String {
        let data = try JSONEncoder().encode(AnyJSONValue.object(dict))
        guard let str = String(data: data, encoding: .utf8) else {
            throw AppError.invalidInput("JSON 对象编码失败")
        }
        return str
    }

    public static func parseRawDict(from decoder: Decoder) -> [String: AnyJSONValue] {
        (try? [String: AnyJSONValue](from: decoder)) ?? [:]
    }
}

/// 单条容错数组解码器：单条元素格式异常时跳过，避免拖垮整条消息的其他卡片或链接。
public struct LossyCodableArray<Element: Codable>: Codable {
    public var elements: [Element]

    public init(_ elements: [Element] = []) {
        self.elements = elements
    }

    public init(from decoder: Decoder) throws {
        guard let container = try? decoder.singleValueContainer() else {
            self.elements = []
            return
        }
        if container.decodeNil() {
            self.elements = []
            return
        }
        guard let rawItems = try? container.decode([AnyJSONValue].self) else {
            self.elements = []
            return
        }
        let encoder = JSONEncoder()
        let decoder = JSONDecoder()
        var decoded: [Element] = []
        decoded.reserveCapacity(rawItems.count)
        for item in rawItems {
            if let data = try? encoder.encode(item),
               let element = try? decoder.decode(Element.self, from: data) {
                decoded.append(element)
            }
        }
        self.elements = decoded
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(elements)
    }

    public static func decodeArray(from json: String?) -> [Element] {
        guard let json,
              !json.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let data = json.data(using: .utf8),
              let wrapped = try? JSONDecoder().decode(LossyCodableArray<Element>.self, from: data) else {
            return []
        }
        return wrapped.elements
    }
}

extension LossyCodableArray: Sendable where Element: Sendable {}
extension LossyCodableArray: Equatable where Element: Equatable {}
extension LossyCodableArray: Hashable where Element: Hashable {}

// MARK: - Core Agent Enums

public enum AgentMessageRole: String, Codable, Sendable, Hashable {
    case user
    case assistant
    case system
}

public enum AgentMessageStatus: String, Codable, Sendable, Hashable {
    case streaming
    case completed
    case aborted
    case error
}

public enum AgentInvalidatedScope: String, Codable, Sendable, Hashable {
    case contacts
    case contactBundle = "contact_bundle"
    case selfProfile = "self"
    case settings
}

public enum AgentToolTraceStatus: String, Codable, Sendable, Hashable {
    case running
    case ok
    case error
}

public enum AgentConfirmationDangerLevel: String, Codable, Sendable, Hashable {
    case danger
    case warning
}

public enum AgentConfirmationStatus: String, Codable, Sendable, Hashable {
    case pending
    case confirmed
    case cancelled
    case expired
}

public enum AgentConfirmationDecision: String, Codable, Sendable, Hashable {
    case confirm
    case cancel
}

public enum AgentConfirmationActionType: Codable, Sendable, Hashable {
    case deleteContact
    case applySelfStyleDistill
    case unknown(String)

    public var rawValue: String {
        switch self {
        case .deleteContact: return "delete_contact"
        case .applySelfStyleDistill: return "apply_self_style_distill"
        case .unknown(let value): return value
        }
    }

    public init(rawValue: String) {
        switch rawValue {
        case "delete_contact": self = .deleteContact
        case "apply_self_style_distill": self = .applySelfStyleDistill
        default: self = .unknown(rawValue)
        }
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let raw = try container.decode(String.self)
        self = Self(rawValue: raw)
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }
}

public enum AgentActionLinkIconKind: Codable, Sendable, Hashable {
    case contact
    case profile
    case memory
    case history
    case cue
    case selfProfile
    case settingsAI
    case settingsCollector
    case settingsData
    case settingsAdvanced
    case guide
    case about
    case unknown(String)

    public var rawValue: String {
        switch self {
        case .contact: return "contact"
        case .profile: return "profile"
        case .memory: return "memory"
        case .history: return "history"
        case .cue: return "cue"
        case .selfProfile: return "self"
        case .settingsAI: return "settings_ai"
        case .settingsCollector: return "settings_collector"
        case .settingsData: return "settings_data"
        case .settingsAdvanced: return "settings_advanced"
        case .guide: return "guide"
        case .about: return "about"
        case .unknown(let value): return value
        }
    }

    public init(rawValue: String) {
        switch rawValue {
        case "contact": self = .contact
        case "profile": self = .profile
        case "memory": self = .memory
        case "history": self = .history
        case "cue": self = .cue
        case "self": self = .selfProfile
        case "settings_ai": self = .settingsAI
        case "settings_collector": self = .settingsCollector
        case "settings_data": self = .settingsData
        case "settings_advanced": self = .settingsAdvanced
        case "guide": self = .guide
        case "about": self = .about
        default: self = .unknown(rawValue)
        }
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let raw = try container.decode(String.self)
        self = Self(rawValue: raw)
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }
}

public enum AgentMutationType: Codable, Sendable, Hashable {
    case contactCreated
    case contactUpdated
    case traitChanged
    case proposalResolved
    case memoryChanged
    case lessonChanged
    case chatArchived
    case coldStartBuilt
    case selfUpdated
    case feedbackSaved
    case settingsUpdated
    case unknown(String)

    public var rawValue: String {
        switch self {
        case .contactCreated: return "contact_created"
        case .contactUpdated: return "contact_updated"
        case .traitChanged: return "trait_changed"
        case .proposalResolved: return "proposal_resolved"
        case .memoryChanged: return "memory_changed"
        case .lessonChanged: return "lesson_changed"
        case .chatArchived: return "chat_archived"
        case .coldStartBuilt: return "cold_start_built"
        case .selfUpdated: return "self_updated"
        case .feedbackSaved: return "feedback_saved"
        case .settingsUpdated: return "settings_updated"
        case .unknown(let value): return value
        }
    }

    public init(rawValue: String) {
        switch rawValue {
        case "contact_created": self = .contactCreated
        case "contact_updated": self = .contactUpdated
        case "trait_changed": self = .traitChanged
        case "proposal_resolved": self = .proposalResolved
        case "memory_changed": self = .memoryChanged
        case "lesson_changed": self = .lessonChanged
        case "chat_archived": self = .chatArchived
        case "cold_start_built": self = .coldStartBuilt
        case "self_updated": self = .selfUpdated
        case "feedback_saved": self = .feedbackSaved
        case "settings_updated": self = .settingsUpdated
        default: self = .unknown(rawValue)
        }
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let raw = try container.decode(String.self)
        self = Self(rawValue: raw)
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }
}

// MARK: - Attachments & Tool Trace

public struct AgentMessageAttachment: Codable, Sendable, Hashable {
    public var assetId: String
    public var mimeType: String

    public init(assetId: String, mimeType: String) {
        self.assetId = assetId
        self.mimeType = mimeType
    }
}

public struct AgentToolTraceItem: Codable, Sendable, Hashable, Identifiable {
    public var id: String { callId }
    public var callId: String
    public var toolName: String
    public var displayLabel: String
    public var doneLabel: String
    public var status: AgentToolTraceStatus
    public var durationMs: Int?
    public var detail: String?
    public var step: Int

    private enum CodingKeys: String, CodingKey {
        case callId, toolName, displayLabel, doneLabel, status, durationMs, detail, step
    }

    public init(
        callId: String,
        toolName: String,
        displayLabel: String,
        doneLabel: String,
        status: AgentToolTraceStatus,
        durationMs: Int? = nil,
        detail: String? = nil,
        step: Int
    ) {
        self.callId = callId
        self.toolName = toolName
        self.displayLabel = displayLabel
        self.doneLabel = doneLabel
        self.status = status
        self.durationMs = durationMs
        self.detail = detail
        self.step = step
    }
}

// MARK: - Action Links (Flat "view" Discriminator)

public enum AgentActionLinkTarget: Codable, Sendable, Hashable {
    case agent(conversationId: String?)
    case cue(cueMode: SimulationMode?)
    case selfProfile
    case contact(
        contactId: String,
        openRelationDrawer: Bool? = nil,
        relationTab: String? = nil,
        simulationId: String? = nil,
        openProposals: Bool? = nil,
        cueMode: SimulationMode? = nil,
        openSocialCollector: Bool? = nil
    )
    case settings(settingsSection: String?)
    case guide(guideSection: String?)
    case about(aboutTab: String?)
    case unknown(view: String, raw: [String: AnyJSONValue])

    private enum CodingKeys: String, CodingKey {
        case view
        case conversationId
        case cueMode
        case contactId
        case openRelationDrawer
        case relationTab
        case simulationId
        case openProposals
        case openSocialCollector
        case settingsSection
        case guideSection
        case aboutTab
    }

    public var viewName: String {
        switch self {
        case .agent: return "agent"
        case .cue: return "cue"
        case .selfProfile: return "self"
        case .contact: return "contact"
        case .settings: return "settings"
        case .guide: return "guide"
        case .about: return "about"
        case .unknown(let view, _): return view
        }
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let view = try container.decode(String.self, forKey: .view)
        switch view {
        case "agent":
            self = .agent(conversationId: try container.decodeIfPresent(String.self, forKey: .conversationId))
        case "cue":
            let mode = try container.decodeIfPresent(String.self, forKey: .cueMode)
                .flatMap { SimulationMode(rawValue: $0) }
            self = .cue(cueMode: mode)
        case "self":
            self = .selfProfile
        case "contact":
            let contactId = try container.decode(String.self, forKey: .contactId)
            let cueMode = try container.decodeIfPresent(String.self, forKey: .cueMode)
                .flatMap { SimulationMode(rawValue: $0) }
            self = .contact(
                contactId: contactId,
                openRelationDrawer: try container.decodeIfPresent(Bool.self, forKey: .openRelationDrawer),
                relationTab: try container.decodeIfPresent(String.self, forKey: .relationTab),
                simulationId: try container.decodeIfPresent(String.self, forKey: .simulationId),
                openProposals: try container.decodeIfPresent(Bool.self, forKey: .openProposals),
                cueMode: cueMode,
                openSocialCollector: try container.decodeIfPresent(Bool.self, forKey: .openSocialCollector)
            )
        case "settings":
            self = .settings(settingsSection: try container.decodeIfPresent(String.self, forKey: .settingsSection))
        case "guide":
            self = .guide(guideSection: try container.decodeIfPresent(String.self, forKey: .guideSection))
        case "about":
            self = .about(aboutTab: try container.decodeIfPresent(String.self, forKey: .aboutTab))
        default:
            let raw = AnyJSONValue.parseRawDict(from: decoder)
            self = .unknown(view: view, raw: raw)
        }
    }

    public func encode(to encoder: Encoder) throws {
        switch self {
        case .agent(let conversationId):
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode("agent", forKey: .view)
            try container.encodeIfPresent(conversationId, forKey: .conversationId)
        case .cue(let cueMode):
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode("cue", forKey: .view)
            try container.encodeIfPresent(cueMode?.rawValue, forKey: .cueMode)
        case .selfProfile:
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode("self", forKey: .view)
        case .contact(
            let contactId,
            let openRelationDrawer,
            let relationTab,
            let simulationId,
            let openProposals,
            let cueMode,
            let openSocialCollector
        ):
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode("contact", forKey: .view)
            try container.encode(contactId, forKey: .contactId)
            try container.encodeIfPresent(openRelationDrawer, forKey: .openRelationDrawer)
            try container.encodeIfPresent(relationTab, forKey: .relationTab)
            try container.encodeIfPresent(simulationId, forKey: .simulationId)
            try container.encodeIfPresent(openProposals, forKey: .openProposals)
            try container.encodeIfPresent(cueMode?.rawValue, forKey: .cueMode)
            try container.encodeIfPresent(openSocialCollector, forKey: .openSocialCollector)
        case .settings(let settingsSection):
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode("settings", forKey: .view)
            try container.encodeIfPresent(settingsSection, forKey: .settingsSection)
        case .guide(let guideSection):
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode("guide", forKey: .view)
            try container.encodeIfPresent(guideSection, forKey: .guideSection)
        case .about(let aboutTab):
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode("about", forKey: .view)
            try container.encodeIfPresent(aboutTab, forKey: .aboutTab)
        case .unknown(let view, let raw):
            var merged = raw
            merged["view"] = .string(view)
            var container = encoder.singleValueContainer()
            try container.encode(merged)
        }
    }
}

public struct AgentActionLink: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var label: String
    public var href: String
    public var iconKind: AgentActionLinkIconKind
    public var contactId: String?
    public var contactNickname: String?
    public var target: AgentActionLinkTarget

    public init(
        id: String,
        label: String,
        href: String,
        iconKind: AgentActionLinkIconKind,
        contactId: String? = nil,
        contactNickname: String? = nil,
        target: AgentActionLinkTarget
    ) {
        self.id = id
        self.label = label
        self.href = href
        self.iconKind = iconKind
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.target = target
    }
}

// MARK: - Social Collect Job State (Cross-Platform TS Contract)

public enum SocialCollectPhase: String, Codable, Sendable, Hashable {
    case launching
    case navigating
    case profile
    case posts
    case recommends
    case likes
    case favorites
    case selectingMedia = "selecting_media"
    case capturingMedia = "capturing_media"
}

public enum SocialCollectJobStatus: String, Codable, Sendable, Hashable {
    case launching
    case navigating
    case waitingForUser = "waiting_for_user"
    case collecting
    case completed
    case failed
    case cancelled
}

public enum SocialCollectWaitReason: String, Codable, Sendable, Hashable {
    case login
    case captcha
    case singlePost = "single_post"
    case unknown
}

public enum SocialCollectBrowserMode: String, Codable, Sendable, Hashable {
    case headless
    case visible
}

public enum SocialCollectLogLevel: String, Codable, Sendable, Hashable {
    case info
    case warn
    case error
}

public struct SocialCollectLogEntry: Codable, Sendable, Hashable {
    public var ts: Int64
    public var level: SocialCollectLogLevel
    public var text: String

    public init(ts: Int64 = .nowUnixMilliseconds(), level: SocialCollectLogLevel = .info, text: String) {
        self.ts = ts
        self.level = level
        self.text = text
    }
}

public struct SocialCollectSectionProgress: Codable, Sendable, Hashable {
    /// 与 TS 对齐：取值为 `SocialSectionStatus.rawValue` 或 `"pending"` / `"collecting"`。
    public var status: String
    public var count: Int
    public var message: String?

    public init(status: String = "pending", count: Int = 0, message: String? = nil) {
        self.status = status
        self.count = count
        self.message = message
    }
}

public struct SocialCollectMediaCaptureProgress: Codable, Sendable, Hashable {
    public var status: String
    public var total: Int
    public var captured: Int
    public var framesCaptured: Int
    public var degradedCount: Int
    public var failedCount: Int
    public var currentItemTitle: String?
    public var skipReason: String?

    public init(
        status: String = "pending",
        total: Int = 0,
        captured: Int = 0,
        framesCaptured: Int = 0,
        degradedCount: Int = 0,
        failedCount: Int = 0,
        currentItemTitle: String? = nil,
        skipReason: String? = nil
    ) {
        self.status = status
        self.total = total
        self.captured = captured
        self.framesCaptured = framesCaptured
        self.degradedCount = degradedCount
        self.failedCount = failedCount
        self.currentItemTitle = currentItemTitle
        self.skipReason = skipReason
    }
}

public struct SocialCollectSnapshotMeta: Codable, Sendable, Hashable {
    public var id: String
    public var platform: SocialPlatform
    public var nickname: String?
    public var sectionCounts: [String: Int]
    public var totalItems: Int
    public var status: SocialSnapshotStatus
    public var finishedEarly: Bool?

    public init(
        id: String,
        platform: SocialPlatform,
        nickname: String? = nil,
        sectionCounts: [String: Int],
        totalItems: Int,
        status: SocialSnapshotStatus,
        finishedEarly: Bool? = nil
    ) {
        self.id = id
        self.platform = platform
        self.nickname = nickname
        self.sectionCounts = sectionCounts
        self.totalItems = totalItems
        self.status = status
        self.finishedEarly = finishedEarly
    }
}

public struct SocialCollectJobState: Codable, Sendable, Hashable {
    public var jobId: String
    public var ownerType: SocialOwnerType
    public var ownerId: String
    public var ownerLabel: String
    /// 本人采集时必须为空字符串 `""`（不可为 `null`），以兼容 Web/Android 端契约。
    public var contactId: String
    /// 必须为非空字符串（本人采集传 `"我的画像"`）。
    public var contactNickname: String
    public var platform: SocialPlatform
    public var inputUrl: String
    public var resolvedUrl: String?
    public var requestedSections: [String: Bool]
    public var status: SocialCollectJobStatus
    public var phase: SocialCollectPhase
    public var browserMode: SocialCollectBrowserMode
    public var windowVisible: Bool
    public var escalatingToVisible: Bool?
    public var browserTransition: String?
    public var maxItemsPerSection: Int?
    public var finishEarlyRequested: Bool?
    public var finishedEarly: Bool?
    public var waitUrl: String?
    public var waitReason: SocialCollectWaitReason?
    public var waitMessage: String?
    public var waitRetryNotice: String?
    public var currentUrl: String?
    public var pageHint: String?
    public var sectionProgress: [String: SocialCollectSectionProgress]
    public var mediaCaptureProgress: SocialCollectMediaCaptureProgress?
    public var logs: [SocialCollectLogEntry]
    public var snapshotId: String?
    public var snapshotMeta: SocialCollectSnapshotMeta?
    public var errorCode: String?
    public var errorMessage: String?
    public var startedAt: Int64
    public var updatedAt: Int64
    public var finishedAt: Int64?

    public init(
        jobId: String,
        ownerType: SocialOwnerType,
        ownerId: String,
        ownerLabel: String,
        contactId: String,
        contactNickname: String,
        platform: SocialPlatform,
        inputUrl: String,
        resolvedUrl: String? = nil,
        requestedSections: [String: Bool],
        status: SocialCollectJobStatus,
        phase: SocialCollectPhase,
        browserMode: SocialCollectBrowserMode = .visible,
        windowVisible: Bool = false,
        escalatingToVisible: Bool? = nil,
        browserTransition: String? = nil,
        maxItemsPerSection: Int? = nil,
        finishEarlyRequested: Bool? = nil,
        finishedEarly: Bool? = nil,
        waitUrl: String? = nil,
        waitReason: SocialCollectWaitReason? = nil,
        waitMessage: String? = nil,
        waitRetryNotice: String? = nil,
        currentUrl: String? = nil,
        pageHint: String? = nil,
        sectionProgress: [String: SocialCollectSectionProgress],
        mediaCaptureProgress: SocialCollectMediaCaptureProgress? = nil,
        logs: [SocialCollectLogEntry],
        snapshotId: String? = nil,
        snapshotMeta: SocialCollectSnapshotMeta? = nil,
        errorCode: String? = nil,
        errorMessage: String? = nil,
        startedAt: Int64 = .nowUnixMilliseconds(),
        updatedAt: Int64 = .nowUnixMilliseconds(),
        finishedAt: Int64? = nil
    ) {
        self.jobId = jobId
        self.ownerType = ownerType
        self.ownerId = ownerId
        self.ownerLabel = ownerLabel
        self.contactId = ownerType == .selfProfile ? "" : contactId
        let trimmedNickname = contactNickname.trimmingCharacters(in: .whitespacesAndNewlines)
        self.contactNickname = trimmedNickname.isEmpty
            ? (ownerType == .selfProfile ? "我的画像" : ownerLabel)
            : trimmedNickname
        self.platform = platform
        self.inputUrl = inputUrl
        self.resolvedUrl = resolvedUrl
        self.requestedSections = requestedSections
        self.status = status
        self.phase = phase
        self.browserMode = browserMode
        self.windowVisible = windowVisible
        self.escalatingToVisible = escalatingToVisible
        self.browserTransition = browserTransition
        self.maxItemsPerSection = maxItemsPerSection
        self.finishEarlyRequested = finishEarlyRequested
        self.finishedEarly = finishedEarly
        self.waitUrl = waitUrl
        self.waitReason = waitReason
        self.waitMessage = waitMessage
        self.waitRetryNotice = waitRetryNotice
        self.currentUrl = currentUrl
        self.pageHint = pageHint
        self.sectionProgress = sectionProgress
        self.mediaCaptureProgress = mediaCaptureProgress
        self.logs = logs
        self.snapshotId = snapshotId
        self.snapshotMeta = snapshotMeta
        self.errorCode = errorCode
        self.errorMessage = errorMessage
        self.startedAt = startedAt
        self.updatedAt = updatedAt
        self.finishedAt = finishedAt
    }

    /// 补齐全部 4 个板块默认开关（仅抖音默认开启 recommends）。
    public static func defaultRequestedSections(for platform: SocialPlatform) -> [String: Bool] {
        [
            SocialSectionKey.posts.rawValue: true,
            SocialSectionKey.recommends.rawValue: platform == .douyin,
            SocialSectionKey.likes.rawValue: true,
            SocialSectionKey.favorites.rawValue: false,
        ]
    }

    /// 根据 `requestedSections` 生成包含全部 4 个板块键的初始进度字典。
    public static func defaultSectionProgress(
        for requestedSections: [String: Bool],
        platform: SocialPlatform
    ) -> [String: SocialCollectSectionProgress] {
        var progress: [String: SocialCollectSectionProgress] = [:]
        for key in SocialSectionKey.allCases {
            let requested = requestedSections[key.rawValue] ?? false
            let status: String
            if key == .recommends && platform != .douyin {
                status = SocialSectionStatus.unsupported.rawValue
            } else {
                status = requested ? "pending" : SocialSectionStatus.skipped.rawValue
            }
            progress[key.rawValue] = SocialCollectSectionProgress(status: status, count: 0)
        }
        return progress
    }
}

// MARK: - Confirmation Payloads

/// 严格对齐 TS `SelfProfileDistillSchema`，不含 `SelfStyleDistillResult` 的额外视图字段。
public struct AgentSelfProfileDistillPayload: Codable, Sendable, Hashable {
    public var surfaceStyle: SurfaceStyle
    public var corePersona: CorePersona
    public var antiPatterns: [String]
    public var suggestedSamples: [StyleSampleDraft]

    private enum CodingKeys: String, CodingKey {
        case surfaceStyle, corePersona, antiPatterns, suggestedSamples
    }

    public init(
        surfaceStyle: SurfaceStyle,
        corePersona: CorePersona,
        antiPatterns: [String] = [],
        suggestedSamples: [StyleSampleDraft] = []
    ) {
        self.surfaceStyle = surfaceStyle
        self.corePersona = corePersona
        self.antiPatterns = antiPatterns
        self.suggestedSamples = suggestedSamples
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.surfaceStyle = try container.decode(SurfaceStyle.self, forKey: .surfaceStyle)
        self.corePersona = try container.decode(CorePersona.self, forKey: .corePersona)
        self.antiPatterns = try container.decodeIfPresent([String].self, forKey: .antiPatterns) ?? []
        self.suggestedSamples = try container.decodeIfPresent([StyleSampleDraft].self, forKey: .suggestedSamples) ?? []
    }
}

/// 确认卡片载荷：无 `"kind"` 字段，由父级 `AgentConfirmationArtifact` 按 `actionType` 编解码。
public enum AgentConfirmationPayload: Sendable, Hashable {
    case deleteContact(contactId: String, nickname: String)
    case applySelfStyleDistill(distilledProfile: AgentSelfProfileDistillPayload)
    case raw([String: AnyJSONValue])
}

public struct AgentImpactStat: Codable, Sendable, Hashable {
    public var label: String
    public var count: Int
    public var unit: String

    public init(label: String, count: Int, unit: String) {
        self.label = label
        self.count = count
        self.unit = unit
    }
}

public struct AgentTraitPreview: Codable, Sendable, Hashable {
    public var category: String
    public var traitKey: String
    public var traitValue: String

    public init(category: String, traitKey: String, traitValue: String) {
        self.category = category
        self.traitKey = traitKey
        self.traitValue = traitValue
    }
}

// MARK: - 7 Agent Artifact Structs

public struct AgentCoachArtifact: Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String?
    public var contactNickname: String?
    public var simulationId: String?
    public var stageSnapshot: RelationshipStage
    public var inputSummary: String?
    public var output: CoachAnalysisResult
    public var link: AgentActionLink?

    public init(
        id: String,
        contactId: String? = nil,
        contactNickname: String? = nil,
        simulationId: String? = nil,
        stageSnapshot: RelationshipStage,
        inputSummary: String? = nil,
        output: CoachAnalysisResult,
        link: AgentActionLink? = nil
    ) {
        self.id = id
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.simulationId = simulationId
        self.stageSnapshot = stageSnapshot
        self.inputSummary = inputSummary
        var normalized = output
        normalized.mode = .coach
        self.output = normalized
        self.link = link
    }
}

public struct AgentSandboxArtifact: Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String?
    public var contactNickname: String?
    public var simulationId: String?
    public var stageSnapshot: RelationshipStage
    public var draftMessage: String
    public var inputSummary: String?
    public var output: SandboxAnalysisResult
    public var link: AgentActionLink?

    public init(
        id: String,
        contactId: String? = nil,
        contactNickname: String? = nil,
        simulationId: String? = nil,
        stageSnapshot: RelationshipStage,
        draftMessage: String,
        inputSummary: String? = nil,
        output: SandboxAnalysisResult,
        link: AgentActionLink? = nil
    ) {
        self.id = id
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.simulationId = simulationId
        self.stageSnapshot = stageSnapshot
        self.draftMessage = draftMessage
        self.inputSummary = inputSummary
        var normalized = output
        normalized.mode = .sandbox
        self.output = normalized
        self.link = link
    }
}

public struct AgentPostmortemArtifact: Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var contactNickname: String
    public var simulationId: String
    public var output: PostmortemAnalysisResult
    public var link: AgentActionLink?

    public init(
        id: String,
        contactId: String,
        contactNickname: String,
        simulationId: String,
        output: PostmortemAnalysisResult,
        link: AgentActionLink? = nil
    ) {
        self.id = id
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.simulationId = simulationId
        var normalized = output
        normalized.mode = .postmortem
        self.output = normalized
        self.link = link
    }
}

public struct AgentSocialCollectArtifact: Codable, Sendable, Hashable {
    public var id: String
    public var jobId: String
    public var ownerType: SocialOwnerType
    public var contactId: String?
    public var contactNickname: String?
    public var platform: SocialPlatform
    public var normalizedUrl: String
    public var initialJob: SocialCollectJobState
    public var link: AgentActionLink?

    public init(
        id: String,
        jobId: String,
        ownerType: SocialOwnerType,
        contactId: String? = nil,
        contactNickname: String? = nil,
        platform: SocialPlatform,
        normalizedUrl: String,
        initialJob: SocialCollectJobState,
        link: AgentActionLink? = nil
    ) {
        self.id = id
        self.jobId = jobId
        self.ownerType = ownerType
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.platform = platform
        self.normalizedUrl = normalizedUrl
        self.initialJob = initialJob
        self.link = link
    }
}

public struct AgentSocialAnalysisArtifact: Codable, Sendable, Hashable {
    public var id: String
    public var ownerType: SocialOwnerType
    public var snapshotId: String
    public var contactId: String?
    public var contactNickname: String?
    public var platform: SocialPlatform
    public var profileNickname: String?
    public var personaCautionNote: String?
    public var createdTraitsCount: Int?
    public var traitPreviews: [AgentTraitPreview]?
    public var suggestedIcebreakers: [IcebreakerIdea]?
    public var selfSuggestionsCount: Int?
    public var link: AgentActionLink?

    public init(
        id: String,
        ownerType: SocialOwnerType,
        snapshotId: String,
        contactId: String? = nil,
        contactNickname: String? = nil,
        platform: SocialPlatform,
        profileNickname: String? = nil,
        personaCautionNote: String? = nil,
        createdTraitsCount: Int? = nil,
        traitPreviews: [AgentTraitPreview]? = nil,
        suggestedIcebreakers: [IcebreakerIdea]? = nil,
        selfSuggestionsCount: Int? = nil,
        link: AgentActionLink? = nil
    ) {
        self.id = id
        self.ownerType = ownerType
        self.snapshotId = snapshotId
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.platform = platform
        self.profileNickname = profileNickname
        self.personaCautionNote = personaCautionNote
        self.createdTraitsCount = createdTraitsCount
        self.traitPreviews = traitPreviews
        self.suggestedIcebreakers = suggestedIcebreakers
        self.selfSuggestionsCount = selfSuggestionsCount
        self.link = link
    }
}

public struct AgentConfirmationArtifact: Codable, Sendable, Hashable {
    public var id: String
    public var confirmationId: String
    public var actionType: AgentConfirmationActionType
    public var dangerLevel: AgentConfirmationDangerLevel
    public var title: String
    public var summary: String
    public var impactStats: [AgentImpactStat]?
    public var payload: AgentConfirmationPayload
    public var status: AgentConfirmationStatus
    public var expiresAt: Int64
    public var resolvedAt: Int64?
    public var resolutionNote: String?

    private enum CodingKeys: String, CodingKey {
        case id, confirmationId, actionType, dangerLevel, title, summary
        case impactStats, payload, status, expiresAt, resolvedAt, resolutionNote
    }

    private enum DeletePayloadKeys: String, CodingKey {
        case contactId, nickname
    }

    private enum DistillPayloadKeys: String, CodingKey {
        case distilledProfile
    }

    public init(
        id: String,
        confirmationId: String,
        actionType: AgentConfirmationActionType,
        dangerLevel: AgentConfirmationDangerLevel,
        title: String,
        summary: String,
        impactStats: [AgentImpactStat]? = nil,
        payload: AgentConfirmationPayload,
        status: AgentConfirmationStatus = .pending,
        expiresAt: Int64,
        resolvedAt: Int64? = nil,
        resolutionNote: String? = nil
    ) {
        self.id = id
        self.confirmationId = confirmationId
        self.actionType = actionType
        self.dangerLevel = dangerLevel
        self.title = title
        self.summary = summary
        self.impactStats = impactStats
        self.payload = payload
        self.status = status
        self.expiresAt = expiresAt
        self.resolvedAt = resolvedAt
        self.resolutionNote = resolutionNote
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try container.decode(String.self, forKey: .id)
        self.confirmationId = try container.decode(String.self, forKey: .confirmationId)
        let actionType = try container.decode(AgentConfirmationActionType.self, forKey: .actionType)
        self.actionType = actionType
        self.dangerLevel = try container.decode(AgentConfirmationDangerLevel.self, forKey: .dangerLevel)
        self.title = try container.decode(String.self, forKey: .title)
        self.summary = try container.decode(String.self, forKey: .summary)
        self.impactStats = try container.decodeIfPresent([AgentImpactStat].self, forKey: .impactStats)
        self.status = try container.decode(AgentConfirmationStatus.self, forKey: .status)
        self.expiresAt = try container.decode(Int64.self, forKey: .expiresAt)
        self.resolvedAt = try container.decodeIfPresent(Int64.self, forKey: .resolvedAt)
        self.resolutionNote = try container.decodeIfPresent(String.self, forKey: .resolutionNote)

        switch actionType {
        case .deleteContact:
            let pContainer = try container.nestedContainer(keyedBy: DeletePayloadKeys.self, forKey: .payload)
            let contactId = try pContainer.decode(String.self, forKey: .contactId)
            let nickname = try pContainer.decode(String.self, forKey: .nickname)
            self.payload = .deleteContact(contactId: contactId, nickname: nickname)
        case .applySelfStyleDistill:
            let pContainer = try container.nestedContainer(keyedBy: DistillPayloadKeys.self, forKey: .payload)
            let profile = try pContainer.decode(AgentSelfProfileDistillPayload.self, forKey: .distilledProfile)
            self.payload = .applySelfStyleDistill(distilledProfile: profile)
        case .unknown:
            let raw = (try? container.decode([String: AnyJSONValue].self, forKey: .payload)) ?? [:]
            self.payload = .raw(raw)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(confirmationId, forKey: .confirmationId)
        try container.encode(actionType, forKey: .actionType)
        try container.encode(dangerLevel, forKey: .dangerLevel)
        try container.encode(title, forKey: .title)
        try container.encode(summary, forKey: .summary)
        try container.encodeIfPresent(impactStats, forKey: .impactStats)
        try container.encode(status, forKey: .status)
        try container.encode(expiresAt, forKey: .expiresAt)
        try container.encodeIfPresent(resolvedAt, forKey: .resolvedAt)
        try container.encodeIfPresent(resolutionNote, forKey: .resolutionNote)

        switch payload {
        case .deleteContact(let contactId, let nickname):
            var pContainer = container.nestedContainer(keyedBy: DeletePayloadKeys.self, forKey: .payload)
            try pContainer.encode(contactId, forKey: .contactId)
            try pContainer.encode(nickname, forKey: .nickname)
        case .applySelfStyleDistill(let distilledProfile):
            var pContainer = container.nestedContainer(keyedBy: DistillPayloadKeys.self, forKey: .payload)
            try pContainer.encode(distilledProfile, forKey: .distilledProfile)
        case .raw(let raw):
            try container.encode(raw, forKey: .payload)
        }
    }
}

public struct AgentCoachHandoffDraft: Codable, Sendable, Hashable {
    public var contactId: String?
    public var contactNickname: String?
    public var simulationId: String?
    public var stageSnapshot: RelationshipStage
    public var version: Int
    public var userGoal: String?
    public var inputContext: String
    public var output: CoachAnalysisResult

    public init(
        contactId: String? = nil,
        contactNickname: String? = nil,
        simulationId: String? = nil,
        stageSnapshot: RelationshipStage,
        version: Int = 1,
        userGoal: String? = nil,
        inputContext: String,
        output: CoachAnalysisResult
    ) {
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.simulationId = simulationId
        self.stageSnapshot = stageSnapshot
        self.version = max(1, version)
        self.userGoal = userGoal
        self.inputContext = inputContext
        var normalized = output
        normalized.mode = .coach
        self.output = normalized
    }
}

public struct AgentCoachHandoffArtifact: Codable, Sendable, Hashable {
    public var id: String
    /// `"contact_coach"` | `"quick_cue_coach"`
    public var source: String
    public var contactId: String?
    public var contactNickname: String?
    public var simulationId: String?
    public var stageSnapshot: RelationshipStage
    public var inputContext: String
    public var userGoal: String?
    public var versionNumber: Int?
    public var refinementInstruction: String?
    public var output: CoachAnalysisResult
    public var link: AgentActionLink?

    private enum CodingKeys: String, CodingKey {
        case id
        case source
        case contactId
        case contactNickname
        case simulationId
        case stageSnapshot
        case inputContext
        case userGoal
        case versionNumber
        case refinementInstruction
        case output
        case link
    }

    private enum LegacyCodingKeys: String, CodingKey {
        case version
        case inputPreview
    }

    public init(
        id: String,
        source: String,
        contactId: String? = nil,
        contactNickname: String? = nil,
        simulationId: String? = nil,
        stageSnapshot: RelationshipStage,
        inputContext: String,
        userGoal: String? = nil,
        versionNumber: Int? = 1,
        refinementInstruction: String? = nil,
        output: CoachAnalysisResult,
        link: AgentActionLink? = nil
    ) {
        self.id = id
        if source == "contact_coach" || source == "quick_cue_coach" {
            self.source = source
        } else {
            let hasContact = !(contactId?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
            self.source = hasContact ? "contact_coach" : "quick_cue_coach"
        }
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.simulationId = simulationId
        self.stageSnapshot = stageSnapshot
        self.inputContext = inputContext
        self.userGoal = userGoal
        self.versionNumber = versionNumber.map { max(1, $0) }
        self.refinementInstruction = refinementInstruction
        var normalized = output
        normalized.mode = .coach
        self.output = normalized
        self.link = link
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let legacyContainer = try decoder.container(keyedBy: LegacyCodingKeys.self)

        let id = (try? container.decodeIfPresent(String.self, forKey: .id))
            ?? "ho_\(UUID().uuidString.lowercased().prefix(12))"
        let contactId = try? container.decodeIfPresent(String.self, forKey: .contactId)
        let contactNickname = try? container.decodeIfPresent(String.self, forKey: .contactNickname)
        let simulationId = try? container.decodeIfPresent(String.self, forKey: .simulationId)
        let rawSource = try? container.decodeIfPresent(String.self, forKey: .source)
        let resolvedSource: String = {
            if rawSource == "contact_coach" || rawSource == "quick_cue_coach" {
                return rawSource!
            }
            let hasContact = !(contactId?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
            return hasContact ? "contact_coach" : "quick_cue_coach"
        }()

        let stageSnapshot = (try? container.decodeIfPresent(RelationshipStage.self, forKey: .stageSnapshot)) ?? .initial
        let inputContext = (try? container.decodeIfPresent(String.self, forKey: .inputContext))
            ?? (try? legacyContainer.decodeIfPresent(String.self, forKey: .inputPreview))
            ?? ""
        let userGoal = try? container.decodeIfPresent(String.self, forKey: .userGoal)
        let rawVersion = (try? container.decodeIfPresent(Int.self, forKey: .versionNumber))
            ?? (try? legacyContainer.decodeIfPresent(Int.self, forKey: .version))
        let versionNumber = rawVersion.map { max(1, $0) }
        let refinementInstruction = try? container.decodeIfPresent(String.self, forKey: .refinementInstruction)

        var output: CoachAnalysisResult
        if let decoded = try? container.decodeIfPresent(CoachAnalysisResult.self, forKey: .output) {
            output = decoded
        } else {
            output = CoachAnalysisResult(
                situationAnalysis: SituationAnalysis(
                    surfaceMeaning: "",
                    subtext: "",
                    emotionalTemperature: "",
                    confidenceCaveat: ""
                ),
                antiPitfallAlerts: [],
                options: []
            )
        }
        output.mode = .coach

        let link = try? container.decodeIfPresent(AgentActionLink.self, forKey: .link)

        self.id = id
        self.source = resolvedSource
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.simulationId = simulationId
        self.stageSnapshot = stageSnapshot
        self.inputContext = inputContext
        self.userGoal = userGoal
        self.versionNumber = versionNumber
        self.refinementInstruction = refinementInstruction
        self.output = output
        self.link = link
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(source, forKey: .source)
        try container.encodeIfPresent(contactId, forKey: .contactId)
        try container.encodeIfPresent(contactNickname, forKey: .contactNickname)
        try container.encodeIfPresent(simulationId, forKey: .simulationId)
        try container.encode(stageSnapshot, forKey: .stageSnapshot)
        try container.encode(inputContext, forKey: .inputContext)
        try container.encodeIfPresent(userGoal, forKey: .userGoal)
        try container.encodeIfPresent(versionNumber, forKey: .versionNumber)
        try container.encodeIfPresent(refinementInstruction, forKey: .refinementInstruction)
        var normalized = output
        normalized.mode = .coach
        try container.encode(normalized, forKey: .output)
        try container.encodeIfPresent(link, forKey: .link)
    }
}

public struct AgentMutationArtifact: Codable, Sendable, Hashable {
    public var id: String
    public var mutationType: AgentMutationType
    public var summary: String
    public var count: Int?
    public var link: AgentActionLink?

    public init(
        id: String,
        mutationType: AgentMutationType,
        summary: String,
        count: Int? = nil,
        link: AgentActionLink? = nil
    ) {
        self.id = id
        self.mutationType = mutationType
        self.summary = summary
        self.count = count
        self.link = link
    }
}

// MARK: - AgentArtifact (Flat "kind" Discriminator)

public enum AgentArtifact: Codable, Sendable, Hashable, Identifiable {
    case coachResult(AgentCoachArtifact)
    case sandboxResult(AgentSandboxArtifact)
    case postmortemResult(AgentPostmortemArtifact)
    case socialCollectJob(AgentSocialCollectArtifact)
    case socialAnalysisResult(AgentSocialAnalysisArtifact)
    case confirmation(AgentConfirmationArtifact)
    case mutation(AgentMutationArtifact)
    case coachHandoff(AgentCoachHandoffArtifact)
    case unknown(id: String, kind: String, raw: [String: AnyJSONValue])

    private enum CodingKeys: String, CodingKey {
        case kind
        case id
    }

    public var id: String {
        switch self {
        case .coachResult(let a): return a.id
        case .sandboxResult(let a): return a.id
        case .postmortemResult(let a): return a.id
        case .socialCollectJob(let a): return a.id
        case .socialAnalysisResult(let a): return a.id
        case .confirmation(let a): return a.id
        case .mutation(let a): return a.id
        case .coachHandoff(let a): return a.id
        case .unknown(let id, _, _): return id
        }
    }

    public var kind: String {
        switch self {
        case .coachResult: return "coach_result"
        case .sandboxResult: return "sandbox_result"
        case .postmortemResult: return "postmortem_result"
        case .socialCollectJob: return "social_collect_job"
        case .socialAnalysisResult: return "social_analysis_result"
        case .confirmation: return "confirmation"
        case .mutation: return "mutation"
        case .coachHandoff: return "coach_handoff"
        case .unknown(_, let kind, _): return kind
        }
    }

    public var link: AgentActionLink? {
        switch self {
        case .coachResult(let a): return a.link
        case .sandboxResult(let a): return a.link
        case .postmortemResult(let a): return a.link
        case .socialCollectJob(let a): return a.link
        case .socialAnalysisResult(let a): return a.link
        case .mutation(let a): return a.link
        case .coachHandoff(let a): return a.link
        case .confirmation, .unknown: return nil
        }
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try container.decode(String.self, forKey: .kind)
        switch kind {
        case "coach_result":
            self = .coachResult(try AgentCoachArtifact(from: decoder))
        case "sandbox_result":
            self = .sandboxResult(try AgentSandboxArtifact(from: decoder))
        case "postmortem_result":
            self = .postmortemResult(try AgentPostmortemArtifact(from: decoder))
        case "social_collect_job":
            self = .socialCollectJob(try AgentSocialCollectArtifact(from: decoder))
        case "social_analysis_result":
            self = .socialAnalysisResult(try AgentSocialAnalysisArtifact(from: decoder))
        case "confirmation":
            self = .confirmation(try AgentConfirmationArtifact(from: decoder))
        case "mutation":
            self = .mutation(try AgentMutationArtifact(from: decoder))
        case "coach_handoff":
            self = .coachHandoff(try AgentCoachHandoffArtifact(from: decoder))
        default:
            let id = (try? container.decode(String.self, forKey: .id)) ?? UUID().uuidString.lowercased()
            let raw = AnyJSONValue.parseRawDict(from: decoder)
            self = .unknown(id: id, kind: kind, raw: raw)
        }
    }

    public func encode(to encoder: Encoder) throws {
        switch self {
        case .coachResult(var a):
            a.output.mode = .coach
            try Self.encodeWithKind("coach_result", value: a, to: encoder)
        case .sandboxResult(var a):
            a.output.mode = .sandbox
            try Self.encodeWithKind("sandbox_result", value: a, to: encoder)
        case .postmortemResult(var a):
            a.output.mode = .postmortem
            try Self.encodeWithKind("postmortem_result", value: a, to: encoder)
        case .socialCollectJob(let a):
            try Self.encodeWithKind("social_collect_job", value: a, to: encoder)
        case .socialAnalysisResult(let a):
            try Self.encodeWithKind("social_analysis_result", value: a, to: encoder)
        case .confirmation(let a):
            try Self.encodeWithKind("confirmation", value: a, to: encoder)
        case .mutation(let a):
            try Self.encodeWithKind("mutation", value: a, to: encoder)
        case .coachHandoff(let a):
            try Self.encodeWithKind("coach_handoff", value: a, to: encoder)
        case .unknown(let id, let kind, let raw):
            var merged = raw
            merged["id"] = .string(id)
            merged["kind"] = .string(kind)
            var container = encoder.singleValueContainer()
            try container.encode(merged)
        }
    }

    private static func encodeWithKind<T: Encodable>(
        _ kind: String,
        value: T,
        to encoder: Encoder
    ) throws {
        var json = try AnyJSONValue.from(value).objectValue ?? [:]
        json["kind"] = .string(kind)
        var container = encoder.singleValueContainer()
        try container.encode(json)
    }
}

// MARK: - Conversation & Message Records

public struct AgentConversationRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var title: String
    public var lastContactId: String?
    public var pinned: Bool
    public var createdAt: Int64
    public var updatedAt: Int64

    public init(
        id: String = "",
        title: String = "新对话",
        lastContactId: String? = nil,
        pinned: Bool = false,
        createdAt: Int64 = .nowUnixMilliseconds(),
        updatedAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.title = title
        self.lastContactId = lastContactId
        self.pinned = pinned
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }
}

public struct AgentConversationSummary: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var title: String
    public var lastContactId: String?
    public var pinned: Bool
    public var createdAt: Int64
    public var updatedAt: Int64
    public var messageCount: Int
    public var lastMessagePreview: String?
    public var lastContactNickname: String?

    public init(
        id: String,
        title: String,
        lastContactId: String? = nil,
        pinned: Bool = false,
        createdAt: Int64,
        updatedAt: Int64,
        messageCount: Int = 0,
        lastMessagePreview: String? = nil,
        lastContactNickname: String? = nil
    ) {
        self.id = id
        self.title = title
        self.lastContactId = lastContactId
        self.pinned = pinned
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.messageCount = messageCount
        self.lastMessagePreview = lastMessagePreview
        self.lastContactNickname = lastContactNickname
    }
}

public struct AgentMessageRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var conversationId: String
    public var role: AgentMessageRole
    public var content: String
    public var status: AgentMessageStatus
    public var attachments: [AgentMessageAttachment]
    public var toolCalls: [AgentToolTraceItem]
    public var artifacts: [AgentArtifact]
    public var links: [AgentActionLink]
    public var errorMessage: String?
    public var createdAt: Int64
    public var updatedAt: Int64

    public init(
        id: String = "",
        conversationId: String,
        role: AgentMessageRole,
        content: String = "",
        status: AgentMessageStatus = .completed,
        attachments: [AgentMessageAttachment] = [],
        toolCalls: [AgentToolTraceItem] = [],
        artifacts: [AgentArtifact] = [],
        links: [AgentActionLink] = [],
        errorMessage: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds(),
        updatedAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.conversationId = conversationId
        self.role = role
        self.content = content
        self.status = status
        self.attachments = attachments
        self.toolCalls = toolCalls
        self.artifacts = artifacts
        self.links = links
        self.errorMessage = errorMessage
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }
}

public struct AgentMessagePatch: Sendable, Hashable {
    public var content: String?
    public var status: AgentMessageStatus?
    public var toolCalls: NullablePatch<[AgentToolTraceItem]>
    public var artifacts: NullablePatch<[AgentArtifact]>
    public var links: NullablePatch<[AgentActionLink]>
    public var errorMessage: NullablePatch<String>

    public init(
        content: String? = nil,
        status: AgentMessageStatus? = nil,
        toolCalls: NullablePatch<[AgentToolTraceItem]> = .unchanged,
        artifacts: NullablePatch<[AgentArtifact]> = .unchanged,
        links: NullablePatch<[AgentActionLink]> = .unchanged,
        errorMessage: NullablePatch<String> = .unchanged
    ) {
        self.content = content
        self.status = status
        self.toolCalls = toolCalls
        self.artifacts = artifacts
        self.links = links
        self.errorMessage = errorMessage
    }
}

// MARK: - Stream Events & Confirmation Result

public enum AgentComplianceErrorDetail: Sendable, Equatable {
    case privacyPolicyRequired(requiredVersion: Int)
    case aiConsentRequired(
        reason: AIConsentMissingReason,
        missingOrigins: [String],
        endpoints: [AIConsentEndpointInfo]
    )
}

public enum AgentStreamEvent: Sendable {
    case runStarted(conversationId: String, userMessage: AgentMessageRecord, assistantMessageId: String)
    case conversationUpdated(conversationId: String, title: String?, lastContactId: String?, hasLastContactId: Bool, updatedAt: Int64)
    case status(label: String, step: Int)
    case toolStart(trace: AgentToolTraceItem)
    case toolEnd(trace: AgentToolTraceItem, invalidatedScopes: [AgentInvalidatedScope], affectedContactIds: [String])
    case artifact(AgentArtifact)
    case textDelta(String)
    case done(message: AgentMessageRecord, invalidatedScopes: [AgentInvalidatedScope], affectedContactIds: [String])
    case aborted(message: AgentMessageRecord, invalidatedScopes: [AgentInvalidatedScope], affectedContactIds: [String])
    case error(message: String, code: String?, actionLink: AgentActionLink?, partialMessage: AgentMessageRecord?, invalidatedScopes: [AgentInvalidatedScope], affectedContactIds: [String], complianceDetail: AgentComplianceErrorDetail? = nil)
}

public struct AgentConfirmResult: Sendable, Hashable {
    public var ok: Bool
    public var message: AgentMessageRecord
    public var artifact: AgentConfirmationArtifact
    public var invalidatedScopes: [AgentInvalidatedScope]
    public var affectedContactIds: [String]

    public init(
        ok: Bool = true,
        message: AgentMessageRecord,
        artifact: AgentConfirmationArtifact,
        invalidatedScopes: [AgentInvalidatedScope],
        affectedContactIds: [String]
    ) {
        self.ok = ok
        self.message = message
        self.artifact = artifact
        self.invalidatedScopes = invalidatedScopes
        self.affectedContactIds = affectedContactIds
    }
}

// MARK: - Payload Size Guards (Cross-Platform Persistence Limits)

public enum AgentMessagePayloadLimits {
    public static let maxToolCallsBytes = 24 * 1024
    public static let maxArtifactsBytes = 96 * 1024

    public static func encodeToolCalls(_ items: [AgentToolTraceItem]) -> String? {
        guard !items.isEmpty else { return nil }
        let encoder = JSONEncoder()
        var current = items
        if let data = try? encoder.encode(current), data.count <= maxToolCallsBytes {
            return String(data: data, encoding: .utf8)
        }
        // First strip verbose detail fields
        for idx in current.indices {
            if let detail = current[idx].detail, detail.count > 80 {
                current[idx].detail = String(detail.prefix(80)) + "…"
            }
        }
        if let data = try? encoder.encode(current), data.count <= maxToolCallsBytes {
            return String(data: data, encoding: .utf8)
        }
        for idx in current.indices {
            current[idx].detail = nil
        }
        // Then drop oldest entries from the head
        while !current.isEmpty {
            if let data = try? encoder.encode(current), data.count <= maxToolCallsBytes {
                return String(data: data, encoding: .utf8)
            }
            current.removeFirst()
        }
        return nil
    }

    public static func encodeArtifacts(_ items: [AgentArtifact]) -> String? {
        guard !items.isEmpty else { return nil }
        let encoder = JSONEncoder()
        var current = items
        if let data = try? encoder.encode(current), data.count <= maxArtifactsBytes {
            return String(data: data, encoding: .utf8)
        }
        // First trim social_collect_job logs to last 5 entries
        for idx in current.indices {
            if case .socialCollectJob(var jobArtifact) = current[idx],
               jobArtifact.initialJob.logs.count > 5 {
                jobArtifact.initialJob.logs = Array(jobArtifact.initialJob.logs.suffix(5))
                current[idx] = .socialCollectJob(jobArtifact)
            }
        }
        if let data = try? encoder.encode(current), data.count <= maxArtifactsBytes {
            return String(data: data, encoding: .utf8)
        }
        // Then remove earliest non-confirmation / non-handoff artifacts while preserving confirmations and handoffs
        while let dropIdx = current.firstIndex(where: {
            switch $0 {
            case .confirmation, .coachHandoff: return false
            default: return true
            }
        }) {
            current.remove(at: dropIdx)
            if let data = try? encoder.encode(current), data.count <= maxArtifactsBytes {
                return String(data: data, encoding: .utf8)
            }
        }
        guard let data = try? encoder.encode(current) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    public static func encodeLinks(_ items: [AgentActionLink]) -> String? {
        guard !items.isEmpty,
              let data = try? JSONEncoder().encode(items) else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    public static func encodeAttachments(_ items: [AgentMessageAttachment]) -> String? {
        guard !items.isEmpty,
              let data = try? JSONEncoder().encode(items) else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }
}
