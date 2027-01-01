import Foundation

// MARK: - Timestamp Helpers

public typealias UnixMilliseconds = Int64

public extension Int64 {
    /// 当前时间的 Unix 毫秒时间戳。
    static func nowUnixMilliseconds() -> Int64 {
        Int64(Date().timeIntervalSince1970 * 1000)
    }

    /// 将 Unix 毫秒时间戳转换为 `Date`。
    var unixMillisecondsDate: Date {
        Date(timeIntervalSince1970: TimeInterval(self) / 1000.0)
    }
}

/// 兼容 `String` 或 `[String]` 的 JSON 值容器（用于自我风格融合建议等异构字段）。
public enum StringOrStringList: Codable, Sendable, Hashable {
    case string(String)
    case list([String])

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let str = try? container.decode(String.self) {
            self = .string(str)
        } else if let arr = try? container.decode([String].self) {
            self = .list(arr)
        } else {
            throw DecodingError.typeMismatch(
                StringOrStringList.self,
                DecodingError.Context(
                    codingPath: decoder.codingPath,
                    debugDescription: "Expected String or [String]"
                )
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let str):
            try container.encode(str)
        case .list(let arr):
            try container.encode(arr)
        }
    }

    public var displayText: String {
        switch self {
        case .string(let str):
            return str
        case .list(let arr):
            return arr.joined(separator: "、")
        }
    }

    public var stringValue: String? {
        if case .string(let str) = self { return str }
        return nil
    }

    public var listValue: [String]? {
        if case .list(let arr) = self { return arr }
        return nil
    }
}

// MARK: - Core Enums

public enum RelationshipStage: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case initial
    case warming
    case flirting
    case cooling
    case dating
    case work
    case friend

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .initial: return "刚认识"
        case .warming: return "聊得还行"
        case .flirting: return "有点暧昧"
        case .cooling: return "有点冷场"
        case .dating: return "在一起了"
        case .work: return "工作往来"
        case .friend: return "普通朋友"
        }
    }

    public var subtitle: String {
        switch self {
        case .initial: return "刚加好友/刚认识，还在建立初步好感与安全感"
        case .warming: return "能自然接话，开始共享日常与兴趣话题"
        case .flirting: return "有来有回的情绪张力，适合适度试探与推进邀约"
        case .cooling: return "回复变慢、话题变浅或有轻微冷战/误会"
        case .dating: return "恋爱/亲密关系期，关注深度沟通与情绪价值"
        case .work: return "边界清晰、注重分寸感与专业得体"
        case .friend: return "轻松松弛、不过度越界的日常社交"
        }
    }

    public var symbolName: String {
        switch self {
        case .initial: return "sparkles"
        case .warming: return "bubble.left.and.bubble.right"
        case .flirting: return "heart"
        case .cooling: return "snowflake"
        case .dating: return "heart.fill"
        case .work: return "briefcase"
        case .friend: return "person.2"
        }
    }
}

public enum SimulationMode: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case coach
    case sandbox
    case postmortem

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .coach: return "帮我回"
        case .sandbox: return "发前看看"
        case .postmortem: return "聊后复盘"
        }
    }

    public var subtitle: String {
        switch self {
        case .coach: return "拆解潜台词，给你 3 档可直接抄的回复"
        case .sandbox: return "发前先看看 TA 可能的反应"
        case .postmortem: return "回看这段聊天，理清变冷的原因并记住经验"
        }
    }

    public var symbolName: String {
        switch self {
        case .coach: return "ear"
        case .sandbox: return "paperplane.circle"
        case .postmortem: return "clock.arrow.circlepath"
        }
    }
}

public enum SimulationFeedback: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case adopted
    case worked
    case ooc
    case tooCringey = "too_cringey"
    case backfired

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .adopted: return "已采纳"
        case .worked: return "效果不错"
        case .ooc: return "不太像我"
        case .tooCringey: return "有点用力"
        case .backfired: return "翻车了"
        }
    }

    public var subtitle: String {
        switch self {
        case .adopted: return "选用了这条建议"
        case .worked: return "发出去后对方反馈很好"
        case .ooc: return "语气不像我平时的表达"
        case .tooCringey: return "显得油腻或不够自然"
        case .backfired: return "对方冷淡或产生误会"
        }
    }

    public var symbolName: String {
        switch self {
        case .adopted: return "checkmark.circle"
        case .worked: return "hand.thumbsup"
        case .ooc: return "person.crop.circle.badge.exclamationmark"
        case .tooCringey: return "exclamationmark.triangle"
        case .backfired: return "hand.thumbsdown"
        }
    }
}

public enum TraitCategory: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case interest
    case aesthetic
    case personality
    case commStyle = "comm_style"
    case boundary
    case background

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .interest: return "兴趣喜好"
        case .aesthetic: return "审美氛围"
        case .personality: return "性格底色"
        case .commStyle: return "沟通节奏"
        case .boundary: return "雷区与边界"
        case .background: return "生活背景"
        }
    }

    public var subtitle: String {
        switch self {
        case .interest: return "爱好、关注领域与日常消遣"
        case .aesthetic: return "穿搭、色调、画面感与品味"
        case .personality: return "处事风格、情绪表达与性格倾向"
        case .commStyle: return "回复速度、句式习惯与接话方式"
        case .boundary: return "忌讳话题、分寸感与底线"
        case .background: return "生活状态、作息与公开经历"
        }
    }

    public var symbolName: String {
        switch self {
        case .interest: return "star"
        case .aesthetic: return "paintpalette"
        case .personality: return "face.smiling"
        case .commStyle: return "message"
        case .boundary: return "shield"
        case .background: return "house"
        }
    }
}

public enum TraitSourceType: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case coldStartSocial = "cold_start_social"
    case realChat = "real_chat"
    case userManual = "user_manual"

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .coldStartSocial: return "来自 TA 的主页"
        case .realChat: return "真实聊天"
        case .userManual: return "手动记录"
        }
    }

    public var subtitle: String {
        switch self {
        case .coldStartSocial: return "从公开社媒内容推断，需在聊天中验证"
        case .realChat: return "从实际对话记录中提炼"
        case .userManual: return "由你亲自添加或修正"
        }
    }

    public var symbolName: String {
        switch self {
        case .coldStartSocial: return "globe"
        case .realChat: return "text.bubble"
        case .userManual: return "square.and.pencil"
        }
    }
}

public enum ConfidenceLevel: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case low
    case medium
    case high

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .low: return "待验证"
        case .medium: return "较确定"
        case .high: return "很确定"
        }
    }

    public var subtitle: String {
        switch self {
        case .low: return "初步猜测，待进一步验证"
        case .medium: return "有一定线索支撑"
        case .high: return "多次验证或明确表达"
        }
    }

    public var symbolName: String {
        switch self {
        case .low: return "gauge.with.dots.needle.0percent"
        case .medium: return "gauge.with.dots.needle.50percent"
        case .high: return "gauge.with.dots.needle.100percent"
        }
    }
}

/// 印象条目状态（rawValue 与现有 SQLite schema 及 `.newmeet` 备份严格对齐）。
public enum TraitStatus: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case hypothesis
    case verified
    case contradicted
    case archived

    /// 语义别名：与 `contradicted` 等价（已停用）。
    public static let refuted: TraitStatus = .contradicted

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .hypothesis: return "待验证"
        case .verified: return "已确认"
        case .contradicted: return "已停用"
        case .archived: return "已归档"
        }
    }

    public var subtitle: String {
        switch self {
        case .hypothesis: return "来自主页或初步判断，暂未确认"
        case .verified: return "已通过聊天或你手动确认"
        case .contradicted: return "与实际情况不符，不再作为参考"
        case .archived: return "已过时或暂时收纳"
        }
    }

    public var symbolName: String {
        switch self {
        case .hypothesis: return "questionmark.circle"
        case .verified: return "checkmark.circle.fill"
        case .contradicted: return "xmark.circle"
        case .archived: return "archivebox"
        }
    }
}

public enum ProposalAction: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case add
    case verify
    case override
    case contradict

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .add: return "新增印象"
        case .verify: return "确认印象"
        case .override: return "更新印象"
        case .contradict: return "停用旧印象"
        }
    }

    public var subtitle: String {
        switch self {
        case .add: return "补充一条新的观察"
        case .verify: return "用新证据确认现有猜测"
        case .override: return "用更准确的描述替换旧条目"
        case .contradict: return "标明原印象与实际情况不符"
        }
    }

    public var symbolName: String {
        switch self {
        case .add: return "plus.circle"
        case .verify: return "checkmark.circle"
        case .override: return "arrow.triangle.2.circlepath"
        case .contradict: return "minus.circle"
        }
    }
}

public enum ProposalStatus: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case pending
    case accepted
    case rejected

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .pending: return "待确认"
        case .accepted: return "已采纳"
        case .rejected: return "已忽略"
        }
    }

    public var subtitle: String {
        switch self {
        case .pending: return "等待你审核是否合入印象"
        case .accepted: return "已应用到对方印象"
        case .rejected: return "未合入对方印象"
        }
    }

    public var symbolName: String {
        switch self {
        case .pending: return "tray.full"
        case .accepted: return "checkmark.circle.fill"
        case .rejected: return "xmark.circle"
        }
    }
}

public enum SocialPlatform: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case xiaohongshu
    case weibo
    case douyin
    case unknown

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .xiaohongshu: return "小红书"
        case .weibo: return "微博"
        case .douyin: return "抖音"
        case .unknown: return "其他平台"
        }
    }

    public var subtitle: String {
        switch self {
        case .xiaohongshu: return "图文笔记与审美风格"
        case .weibo: return "动态表达与观点偏好"
        case .douyin: return "短视频内容与喜欢列表"
        case .unknown: return "暂未识别的社交平台"
        }
    }

    public var symbolName: String {
        switch self {
        case .xiaohongshu: return "book.pages"
        case .weibo: return "at"
        case .douyin: return "play.rectangle"
        case .unknown: return "globe"
        }
    }
}

public enum SocialSectionKey: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case posts
    case recommends
    case likes
    case favorites

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .posts: return "作品"
        case .recommends: return "推荐"
        case .likes: return "喜欢"
        case .favorites: return "收藏"
        }
    }

    public var symbolName: String {
        switch self {
        case .posts: return "square.grid.2x2"
        case .recommends: return "hand.thumbsup"
        case .likes: return "heart"
        case .favorites: return "bookmark"
        }
    }
}

public enum SocialSourceSection: String, Codable, Sendable, Hashable {
    case profile
    case posts
    case recommends
    case likes
    case favorites
    case mixed
    case manual
}

public enum SocialSectionStatus: String, Codable, Sendable, Hashable {
    case collected
    case partial
    case `private`
    case loginRequired = "login_required"
    case empty
    case unsupported
    case skipped
    case failed
}

public enum SocialOwnerType: String, Codable, Sendable, Hashable {
    case contact
    case selfProfile = "self"
}

public enum SocialSnapshotStatus: String, Codable, Sendable, Hashable {
    case collected
    case partial
    case built
}

public enum SocialItemMediaType: String, Codable, Sendable, Hashable {
    case text
    case image
    case imageSet = "image_set"
    case video
}

public enum SocialMediaSelectionReason: String, Codable, Sendable, Hashable {
    case highValue = "high_value"
    case lowTextInfo = "low_text_info"
}

public enum SocialMediaCaptureStatus: String, Codable, Sendable, Hashable {
    case notSelected = "not_selected"
    case captured
    case degradedCoverOnly = "degraded_cover_only"
    case failed
}

public enum SocialMediaRefKind: String, Codable, Sendable, Hashable {
    case image
    case cover
    case videoFrame = "video_frame"
}

public enum ThemePreference: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case system
    case light
    case dark

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .system: return "跟随系统"
        case .light: return "浅色"
        case .dark: return "深色"
        }
    }

    public var subtitle: String {
        switch self {
        case .system: return "自动适配设备外观设置"
        case .light: return "保持明亮温润的浅色界面"
        case .dark: return "保持柔和护眼的深色界面"
        }
    }

    public var symbolName: String {
        switch self {
        case .system: return "circle.lefthalf.filled"
        case .light: return "sun.max"
        case .dark: return "moon"
        }
    }
}

public enum ChatSource: String, Codable, Sendable, Hashable {
    case screenshot
    case textPaste = "text_paste"
    case csv
}

public enum ChatSender: String, Codable, Sendable, Hashable {
    case me = "self"
    case target
    case system
}

public enum ChatMessageType: String, Codable, Sendable, Hashable {
    case text
    case sticker
    case imageDesc = "image_desc"
    case quote
}

public enum ExtractionStatus: String, Codable, Sendable, Hashable {
    case pending
    case done
    case failed
}

public enum MemoryFactCategory: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case preference
    case event
    case schedule
    case person
    case taboo

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .preference: return "偏好习惯"
        case .event: return "发生的事"
        case .schedule: return "行程安排"
        case .person: return "身边的人"
        case .taboo: return "禁忌雷区"
        }
    }

    public var symbolName: String {
        switch self {
        case .preference: return "heart.text.square"
        case .event: return "calendar.badge.clock"
        case .schedule: return "clock"
        case .person: return "person.2"
        case .taboo: return "hand.raised"
        }
    }
}

public enum LessonPolarity: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case positive
    case negative

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .positive: return "有效经验"
        case .negative: return "避坑教训"
        }
    }

    public var symbolName: String {
        switch self {
        case .positive: return "checkmark.circle"
        case .negative: return "exclamationmark.triangle"
        }
    }
}

public enum MediaAssetType: String, Codable, Sendable, Hashable {
    case socialProfile = "social_profile"
    case moments
    case chatScreenshot = "chat_screenshot"
    case socialItemImage = "social_item_image"
    case socialVideoFrame = "social_video_frame"
    case agentAttachment = "agent_attachment"
}

public enum CoachRiskLevel: String, Codable, Sendable, Hashable {
    case conservative
    case balanced
    case bold

    public var displayName: String {
        switch self {
        case .conservative: return "稳妥"
        case .balanced: return "自然"
        case .bold: return "推进"
        }
    }
}

public enum OverallRiskLevel: String, Codable, Sendable, Hashable {
    case low
    case medium
    case high

    public var displayName: String {
        switch self {
        case .low: return "低风险"
        case .medium: return "中风险"
        case .high: return "高风险"
        }
    }
}

public enum MoodBaseline: String, Codable, Sendable, Hashable {
    case highInterest = "high_interest"
    case neutral
    case guardedOrSensitive = "guarded_or_sensitive"

    public var displayName: String {
        switch self {
        case .highInterest: return "积极有兴趣"
        case .neutral: return "平稳一般"
        case .guardedOrSensitive: return "防备或敏感"
        }
    }
}

public enum TurningPointImpact: String, Codable, Sendable, Hashable {
    case positive
    case negative
    case missedOpportunity = "missed_opportunity"

    public var displayName: String {
        switch self {
        case .positive: return "加分亮点"
        case .negative: return "踩坑扣分"
        case .missedOpportunity: return "错过机会"
        }
    }
}

public enum RuntimePlatform: String, Codable, Sendable, Hashable {
    case web
    case desktop
    case android
    case ios
    case macos
}

public enum AIProviderPreset: String, Codable, Sendable, Hashable, CaseIterable, Identifiable {
    case deepseek
    case custom

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .deepseek: return "DeepSeek 官方"
        case .custom: return "自定义兼容接口"
        }
    }
}

public enum SelfSocialFusionField: String, Codable, Sendable, Hashable {
    case lifeProfileInterests = "lifeProfile.interests"
    case lifeProfileLifestyle = "lifeProfile.lifestyle"
    case lifeProfileAppearanceAndStyle = "lifeProfile.appearanceAndStyle"
    case lifeProfilePublicExpressionStyle = "lifeProfile.publicExpressionStyle"
    case lifeProfilePublicImpression = "lifeProfile.publicImpression"
    case lifeProfileValueHighlights = "lifeProfile.valueHighlights"
    case lifeProfileSelfBioSummary = "lifeProfile.selfBioSummary"
    case corePersonaHumorStyle = "corePersona.humorStyle"
    case corePersonaExpressionBoundary = "corePersona.expressionBoundary"
    case corePersonaSocialVibe = "corePersona.socialVibe"
    case antiPatterns
}

public enum FusionChangeType: String, Codable, Sendable, Hashable {
    case add
    case supplement
    case conflict

    public var displayName: String {
        switch self {
        case .add: return "新增"
        case .supplement: return "补充"
        case .conflict: return "差异提醒"
        }
    }
}

public enum SelfSocialFusionStatus: String, Codable, Sendable, Hashable {
    case pending
    case merged
    case dismissed
}

// MARK: - Self Profile Entities

public struct SurfaceStyle: Codable, Sendable, Hashable {
    public var sentenceLength: String
    public var punctuationHabit: String
    public var catchphrases: [String]
    public var emojiHabit: String
    public var chunkingHabit: String

    public init(
        sentenceLength: String,
        punctuationHabit: String,
        catchphrases: [String],
        emojiHabit: String,
        chunkingHabit: String
    ) {
        self.sentenceLength = sentenceLength
        self.punctuationHabit = punctuationHabit
        self.catchphrases = catchphrases
        self.emojiHabit = emojiHabit
        self.chunkingHabit = chunkingHabit
    }

    public static let `default` = SurfaceStyle(
        sentenceLength: "短句为主，一般不超过 20 字，不喜欢发大段小作文",
        punctuationHabit: "句尾不爱加句号，少用感叹号，倾向用空格或直接分条",
        catchphrases: ["笑死", "确实", "行吧", "有一说一"],
        emojiHabit: "克制使用，偶尔发一两个调侃类表情，不连续堆砌 emoji",
        chunkingHabit: "习惯把完整意思自然拆成 2~3 条短消息发"
    )
}

public struct CorePersona: Codable, Sendable, Hashable {
    public var humorStyle: String
    public var expressionBoundary: String
    public var socialVibe: String

    public init(humorStyle: String, expressionBoundary: String, socialVibe: String) {
        self.humorStyle = humorStyle
        self.expressionBoundary = expressionBoundary
        self.socialVibe = socialVibe
    }

    public static let `default` = CorePersona(
        humorStyle: "轻微自嘲 + 适度调侃，带点冷幽默和松弛感",
        expressionBoundary: "不讨好、不查户口、不急于证明自己，留有适当悬念和空间",
        socialVibe: "自然、真诚、略带钝感与幽默感，有自己节奏"
    )
}

public struct SelfLifeProfileSourceSummary: Codable, Sendable, Hashable {
    public var lastMergedAt: Int64?
    public var mergedSnapshotIds: [String]?

    public init(lastMergedAt: Int64? = nil, mergedSnapshotIds: [String]? = nil) {
        self.lastMergedAt = lastMergedAt
        self.mergedSnapshotIds = mergedSnapshotIds
    }
}

public struct SelfLifeProfile: Codable, Sendable, Hashable {
    public var interests: [String]
    public var lifestyle: String
    public var appearanceAndStyle: String
    public var publicExpressionStyle: String
    public var publicImpression: String
    public var valueHighlights: [String]
    public var selfBioSummary: String
    public var sourceSummary: SelfLifeProfileSourceSummary?

    public init(
        interests: [String] = [],
        lifestyle: String = "",
        appearanceAndStyle: String = "",
        publicExpressionStyle: String = "",
        publicImpression: String = "",
        valueHighlights: [String] = [],
        selfBioSummary: String = "",
        sourceSummary: SelfLifeProfileSourceSummary? = nil
    ) {
        self.interests = interests
        self.lifestyle = lifestyle
        self.appearanceAndStyle = appearanceAndStyle
        self.publicExpressionStyle = publicExpressionStyle
        self.publicImpression = publicImpression
        self.valueHighlights = valueHighlights
        self.selfBioSummary = selfBioSummary
        self.sourceSummary = sourceSummary
    }

    public static let empty = SelfLifeProfile()
}

public struct SelfProfileRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var name: String
    public var surfaceStyle: SurfaceStyle
    public var corePersona: CorePersona
    public var antiPatterns: [String]
    public var lifeProfile: SelfLifeProfile
    public var updatedAt: Int64

    /// 别名属性：便于与表达风格语义衔接。
    public var expressionStyle: SurfaceStyle {
        get { surfaceStyle }
        set { surfaceStyle = newValue }
    }

    /// 别名属性：便于与雷区语义衔接。
    public var taboos: [String] {
        get { antiPatterns }
        set { antiPatterns = newValue }
    }

    public init(
        id: String = "default",
        name: String = "日常社交人格",
        surfaceStyle: SurfaceStyle = .default,
        corePersona: CorePersona = .default,
        antiPatterns: [String] = SelfProfileRecord.defaultAntiPatterns,
        lifeProfile: SelfLifeProfile = .empty,
        updatedAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.name = name
        self.surfaceStyle = surfaceStyle
        self.corePersona = corePersona
        self.antiPatterns = antiPatterns
        self.lifeProfile = lifeProfile
        self.updatedAt = updatedAt
    }

    public static let defaultAntiPatterns: [String] = [
        "禁止油腻土味情话或过度亲昵称呼（如“宝”“小可爱”）",
        "禁止客服腔或说教式长篇大论（如“首先…其次…希望能帮到你”）",
        "禁止堆砌感叹号和廉价情绪赞美（如“你也太棒了吧！！！”）",
        "禁止连续抛出 2 个以上的查户口式提问",
    ]
}

public struct StyleSampleRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var profileId: String
    public var scenarioTag: String
    public var contextPrompt: String
    public var myActualReply: String
    public var whyItWorks: String?
    public var createdAt: Int64

    public init(
        id: String = UUID().uuidString.lowercased(),
        profileId: String = "default",
        scenarioTag: String,
        contextPrompt: String,
        myActualReply: String,
        whyItWorks: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.profileId = profileId
        self.scenarioTag = scenarioTag
        self.contextPrompt = contextPrompt
        self.myActualReply = myActualReply
        self.whyItWorks = whyItWorks
        self.createdAt = createdAt
    }
}

// MARK: - Contact, Traits, Proposals, Memory & Sessions

public struct ContactRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var nickname: String
    public var avatarAssetId: String?
    public var relationshipStage: RelationshipStage
    public var currentGoal: String?
    public var summaryNote: String?
    public var createdAt: Int64
    public var updatedAt: Int64
    public var pendingProposalsCount: Int?
    public var sessionsCount: Int?
    public var traitsCount: Int?

    public init(
        id: String = UUID().uuidString.lowercased(),
        nickname: String,
        avatarAssetId: String? = nil,
        relationshipStage: RelationshipStage = .initial,
        currentGoal: String? = nil,
        summaryNote: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds(),
        updatedAt: Int64 = .nowUnixMilliseconds(),
        pendingProposalsCount: Int? = nil,
        sessionsCount: Int? = nil,
        traitsCount: Int? = nil
    ) {
        self.id = id
        self.nickname = nickname
        self.avatarAssetId = avatarAssetId
        self.relationshipStage = relationshipStage
        self.currentGoal = currentGoal
        self.summaryNote = summaryNote
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.pendingProposalsCount = pendingProposalsCount
        self.sessionsCount = sessionsCount
        self.traitsCount = traitsCount
    }
}

public struct ContactSummary: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var nickname: String
    public var avatarAssetId: String?
    public var relationshipStage: RelationshipStage
    public var currentGoal: String?
    public var summaryNote: String?
    public var updatedAt: Int64
    public var pendingProposalsCount: Int
    public var verifiedTraitsCount: Int
    public var hypothesisTraitsCount: Int
    public var factsCount: Int
    public var sessionsCount: Int

    public init(
        id: String,
        nickname: String,
        avatarAssetId: String? = nil,
        relationshipStage: RelationshipStage,
        currentGoal: String? = nil,
        summaryNote: String? = nil,
        updatedAt: Int64,
        pendingProposalsCount: Int = 0,
        verifiedTraitsCount: Int = 0,
        hypothesisTraitsCount: Int = 0,
        factsCount: Int = 0,
        sessionsCount: Int = 0
    ) {
        self.id = id
        self.nickname = nickname
        self.avatarAssetId = avatarAssetId
        self.relationshipStage = relationshipStage
        self.currentGoal = currentGoal
        self.summaryNote = summaryNote
        self.updatedAt = updatedAt
        self.pendingProposalsCount = pendingProposalsCount
        self.verifiedTraitsCount = verifiedTraitsCount
        self.hypothesisTraitsCount = hypothesisTraitsCount
        self.factsCount = factsCount
        self.sessionsCount = sessionsCount
    }
}

public struct ContactTraitRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var category: TraitCategory
    public var traitKey: String
    public var traitValue: String
    public var sourceType: TraitSourceType
    public var confidence: ConfidenceLevel
    public var status: TraitStatus
    public var evidenceRef: String?
    public var supersedesTraitId: String?
    public var createdAt: Int64
    public var updatedAt: Int64

    public init(
        id: String = UUID().uuidString.lowercased(),
        contactId: String,
        category: TraitCategory,
        traitKey: String,
        traitValue: String,
        sourceType: TraitSourceType,
        confidence: ConfidenceLevel,
        status: TraitStatus = .hypothesis,
        evidenceRef: String? = nil,
        supersedesTraitId: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds(),
        updatedAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.contactId = contactId
        self.category = category
        self.traitKey = traitKey
        self.traitValue = traitValue
        self.sourceType = sourceType
        self.confidence = confidence
        self.status = status
        self.evidenceRef = evidenceRef
        self.supersedesTraitId = supersedesTraitId
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }
}

public struct TraitEvidenceRef: Codable, Sendable, Hashable {
    public var snapshotId: String?
    public var platform: SocialPlatform?
    public var sourceSection: SocialSourceSection?
    public var assetIds: [String]?
    public var sessionId: String?
    public var snippet: String?

    public init(
        snapshotId: String? = nil,
        platform: SocialPlatform? = nil,
        sourceSection: SocialSourceSection? = nil,
        assetIds: [String]? = nil,
        sessionId: String? = nil,
        snippet: String? = nil
    ) {
        self.snapshotId = snapshotId
        self.platform = platform
        self.sourceSection = sourceSection
        self.assetIds = assetIds
        self.sessionId = sessionId
        self.snippet = snippet
    }
}

public struct ProposalPayload: Codable, Sendable, Hashable {
    public var category: TraitCategory
    public var traitKey: String
    public var traitValue: String
    public var confidence: ConfidenceLevel
    public var status: TraitStatus
    public var evidenceSnippet: String?

    public init(
        category: TraitCategory,
        traitKey: String,
        traitValue: String,
        confidence: ConfidenceLevel,
        status: TraitStatus = .hypothesis,
        evidenceSnippet: String? = nil
    ) {
        self.category = category
        self.traitKey = traitKey
        self.traitValue = traitValue
        self.confidence = confidence
        self.status = status
        self.evidenceSnippet = evidenceSnippet
    }
}

public struct ProfileChangeProposalRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var sourceSessionId: String?
    public var action: ProposalAction
    public var targetTraitId: String?
    public var proposedPayload: ProposalPayload
    public var reasoning: String
    public var status: ProposalStatus
    public var createdAt: Int64

    public init(
        id: String = UUID().uuidString.lowercased(),
        contactId: String,
        sourceSessionId: String? = nil,
        action: ProposalAction,
        targetTraitId: String? = nil,
        proposedPayload: ProposalPayload,
        reasoning: String,
        status: ProposalStatus = .pending,
        createdAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.contactId = contactId
        self.sourceSessionId = sourceSessionId
        self.action = action
        self.targetTraitId = targetTraitId
        self.proposedPayload = proposedPayload
        self.reasoning = reasoning
        self.status = status
        self.createdAt = createdAt
    }
}

public struct MediaAssetRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String?
    public var assetType: MediaAssetType
    public var filePath: String
    public var sha256: String
    public var vlmRawJson: String?
    public var createdAt: Int64

    public init(
        id: String = UUID().uuidString.lowercased(),
        contactId: String? = nil,
        assetType: MediaAssetType,
        filePath: String,
        sha256: String,
        vlmRawJson: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.contactId = contactId
        self.assetType = assetType
        self.filePath = filePath
        self.sha256 = sha256
        self.vlmRawJson = vlmRawJson
        self.createdAt = createdAt
    }
}

public struct ChatSessionRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var source: ChatSource
    public var title: String?
    public var summary: String?
    public var moodArc: String?
    public var occurredAt: Int64?
    public var extractionStatus: ExtractionStatus
    public var createdAt: Int64
    public var messageCount: Int?

    public init(
        id: String = UUID().uuidString.lowercased(),
        contactId: String,
        source: ChatSource,
        title: String? = nil,
        summary: String? = nil,
        moodArc: String? = nil,
        occurredAt: Int64? = nil,
        extractionStatus: ExtractionStatus = .pending,
        createdAt: Int64 = .nowUnixMilliseconds(),
        messageCount: Int? = nil
    ) {
        self.id = id
        self.contactId = contactId
        self.source = source
        self.title = title
        self.summary = summary
        self.moodArc = moodArc
        self.occurredAt = occurredAt
        self.extractionStatus = extractionStatus
        self.createdAt = createdAt
        self.messageCount = messageCount
    }
}

public struct ChatMessageRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var sessionId: String
    public var contactId: String
    public var sender: ChatSender
    public var msgType: ChatMessageType
    public var content: String
    public var quotedContent: String?
    public var seqOrder: Int
    public var sentAtLabel: String?

    public init(
        id: String = UUID().uuidString.lowercased(),
        sessionId: String,
        contactId: String,
        sender: ChatSender,
        msgType: ChatMessageType = .text,
        content: String,
        quotedContent: String? = nil,
        seqOrder: Int,
        sentAtLabel: String? = nil
    ) {
        self.id = id
        self.sessionId = sessionId
        self.contactId = contactId
        self.sender = sender
        self.msgType = msgType
        self.content = content
        self.quotedContent = quotedContent
        self.seqOrder = seqOrder
        self.sentAtLabel = sentAtLabel
    }
}

public struct MemoryFactRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var category: MemoryFactCategory
    public var factText: String
    public var importance: Int
    public var isActive: Bool
    public var sourceSessionId: String?
    public var createdAt: Int64

    public init(
        id: String = UUID().uuidString.lowercased(),
        contactId: String,
        category: MemoryFactCategory,
        factText: String,
        importance: Int = 3,
        isActive: Bool = true,
        sourceSessionId: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.contactId = contactId
        self.category = category
        self.factText = factText
        self.importance = importance
        self.isActive = isActive
        self.sourceSessionId = sourceSessionId
        self.createdAt = createdAt
    }
}

public struct EpisodicLessonRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var polarity: LessonPolarity
    public var scenarioTag: String
    public var triggerAction: String
    public var targetReaction: String
    public var actionableRule: String
    public var evidenceCount: Int
    public var sourceSessionId: String?
    public var createdAt: Int64

    public init(
        id: String = UUID().uuidString.lowercased(),
        contactId: String,
        polarity: LessonPolarity,
        scenarioTag: String,
        triggerAction: String,
        targetReaction: String,
        actionableRule: String,
        evidenceCount: Int = 1,
        sourceSessionId: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.contactId = contactId
        self.polarity = polarity
        self.scenarioTag = scenarioTag
        self.triggerAction = triggerAction
        self.targetReaction = targetReaction
        self.actionableRule = actionableRule
        self.evidenceCount = evidenceCount
        self.sourceSessionId = sourceSessionId
        self.createdAt = createdAt
    }
}

// MARK: - Simulation & AI Structured Outputs

public struct SituationAnalysis: Codable, Sendable, Hashable {
    public var surfaceMeaning: String
    public var subtext: String
    public var emotionalTemperature: String
    public var confidenceCaveat: String

    public init(
        surfaceMeaning: String,
        subtext: String,
        emotionalTemperature: String,
        confidenceCaveat: String
    ) {
        self.surfaceMeaning = surfaceMeaning
        self.subtext = subtext
        self.emotionalTemperature = emotionalTemperature
        self.confidenceCaveat = confidenceCaveat
    }
}

public struct CoachReplyOption: Codable, Sendable, Hashable {
    public var riskLevel: CoachRiskLevel
    public var riskLabel: String
    public var strategyName: String
    public var strategicIntent: String
    public var pitfallCheck: String
    public var messages: [String]
    public var toneNotes: String

    public init(
        riskLevel: CoachRiskLevel,
        riskLabel: String,
        strategyName: String,
        strategicIntent: String,
        pitfallCheck: String,
        messages: [String],
        toneNotes: String
    ) {
        self.riskLevel = riskLevel
        self.riskLabel = riskLabel
        self.strategyName = strategyName
        self.strategicIntent = strategicIntent
        self.pitfallCheck = pitfallCheck
        self.messages = messages
        self.toneNotes = toneNotes
    }
}

public enum CoachRefinementConstants {
    public static let maxRefinementVersion = 10
    public static let refinementInstructionMaxLength = 500
    public static let maxQuickCueHistoryTurns = 8

    /// 快捷微调胶囊预设（文案与指令与 Web 端完全对齐）。
    public static let quickPills: [(label: String, instruction: String)] = [
        ("再自然点", "去掉刻意感和书面腔，改得更像真人微信随口发的口语"),
        ("再短点", "把每档回复都压短一些，保留核心意思，更干脆利落"),
        ("委婉点", "语气放柔和一点，留点余地，别显得太急或有压迫感"),
        ("主动点", "稍微更积极一点，多给一点话题钩子或推进感，但别油腻"),
    ]
}

public struct CoachRefinementMeta: Codable, Sendable, Hashable {
    public var rootSimulationId: String
    public var parentSimulationId: String
    public var instruction: String
    public var version: Int

    public init(
        rootSimulationId: String,
        parentSimulationId: String,
        instruction: String,
        version: Int
    ) {
        self.rootSimulationId = rootSimulationId
        self.parentSimulationId = parentSimulationId
        self.instruction = instruction
        self.version = version
    }
}

public struct CoachAnalysisResult: Codable, Sendable, Hashable {
    public var mode: SimulationMode
    public var situationAnalysis: SituationAnalysis
    public var antiPitfallAlerts: [String]
    public var options: [CoachReplyOption]
    public var refinementSummary: String?
    public var refinement: CoachRefinementMeta?

    public init(
        situationAnalysis: SituationAnalysis,
        antiPitfallAlerts: [String] = [],
        options: [CoachReplyOption],
        refinementSummary: String? = nil,
        refinement: CoachRefinementMeta? = nil
    ) {
        self.mode = .coach
        self.situationAnalysis = situationAnalysis
        self.antiPitfallAlerts = antiPitfallAlerts
        self.options = options
        self.refinementSummary = refinementSummary
        self.refinement = refinement
    }
}

public struct DraftDiagnosis: Codable, Sendable, Hashable {
    public var overallRisk: OverallRiskLevel
    public var oocCheck: String
    public var strengths: [String]
    public var risks: [String]

    public init(
        overallRisk: OverallRiskLevel,
        oocCheck: String,
        strengths: [String] = [],
        risks: [String] = []
    ) {
        self.overallRisk = overallRisk
        self.oocCheck = oocCheck
        self.strengths = strengths
        self.risks = risks
    }
}

public struct SandboxReaction: Codable, Sendable, Hashable {
    public var moodBaseline: MoodBaseline
    public var moodLabel: String
    public var probability: String
    public var likelyReplies: [String]
    public var innerThought: String
    public var riskWarning: String
    public var followUpTip: String

    public init(
        moodBaseline: MoodBaseline,
        moodLabel: String,
        probability: String,
        likelyReplies: [String],
        innerThought: String,
        riskWarning: String,
        followUpTip: String
    ) {
        self.moodBaseline = moodBaseline
        self.moodLabel = moodLabel
        self.probability = probability
        self.likelyReplies = likelyReplies
        self.innerThought = innerThought
        self.riskWarning = riskWarning
        self.followUpTip = followUpTip
    }
}

public struct SandboxRewrite: Codable, Sendable, Hashable {
    public var label: String
    public var messages: [String]
    public var reason: String?

    public init(label: String = "更顺口的说法", messages: [String], reason: String? = nil) {
        self.label = label
        self.messages = messages
        self.reason = reason
    }
}

public struct SandboxAnalysisResult: Codable, Sendable, Hashable {
    public var mode: SimulationMode
    public var draftDiagnosis: DraftDiagnosis
    public var branches: [SandboxReaction]
    /// 与 Web / `.newmeet` 备份 JSON 完全对齐的改写消息列表。
    public var saferRewrite: [String]?
    /// 结构化改写方案（可选扩展）。
    public var rewrites: [SandboxRewrite]?

    public init(
        draftDiagnosis: DraftDiagnosis,
        branches: [SandboxReaction],
        saferRewrite: [String]? = nil,
        rewrites: [SandboxRewrite]? = nil
    ) {
        self.mode = .sandbox
        self.draftDiagnosis = draftDiagnosis
        self.branches = branches
        self.saferRewrite = saferRewrite
        self.rewrites = rewrites
    }
}

public struct TurningPoint: Codable, Sendable, Hashable {
    public var quote: String
    public var speaker: ChatSender
    public var impact: TurningPointImpact
    public var analysis: String
    public var betterAlternative: [String]?

    public init(
        quote: String,
        speaker: ChatSender,
        impact: TurningPointImpact,
        analysis: String,
        betterAlternative: [String]? = nil
    ) {
        self.quote = quote
        self.speaker = speaker
        self.impact = impact
        self.analysis = analysis
        self.betterAlternative = betterAlternative
    }
}

public struct SuggestedLesson: Codable, Sendable, Hashable {
    public var polarity: LessonPolarity
    public var scenarioTag: String
    public var triggerAction: String
    public var targetReaction: String
    public var actionableRule: String

    public init(
        polarity: LessonPolarity,
        scenarioTag: String,
        triggerAction: String,
        targetReaction: String,
        actionableRule: String
    ) {
        self.polarity = polarity
        self.scenarioTag = scenarioTag
        self.triggerAction = triggerAction
        self.targetReaction = targetReaction
        self.actionableRule = actionableRule
    }
}

public struct ExtractedFactDraft: Codable, Sendable, Hashable {
    public var category: MemoryFactCategory
    public var factText: String
    public var importance: Int

    public init(category: MemoryFactCategory, factText: String, importance: Int = 3) {
        self.category = category
        self.factText = factText
        self.importance = importance
    }
}

public struct ExtractedTraitProposalDraft: Codable, Sendable, Hashable {
    public var action: ProposalAction
    public var targetTraitId: String?
    public var category: TraitCategory
    public var traitKey: String
    public var traitValue: String
    public var confidence: ConfidenceLevel
    public var reasoning: String
    public var evidenceSnippet: String?

    public init(
        action: ProposalAction,
        targetTraitId: String? = nil,
        category: TraitCategory,
        traitKey: String,
        traitValue: String,
        confidence: ConfidenceLevel,
        reasoning: String,
        evidenceSnippet: String? = nil
    ) {
        self.action = action
        self.targetTraitId = targetTraitId
        self.category = category
        self.traitKey = traitKey
        self.traitValue = traitValue
        self.confidence = confidence
        self.reasoning = reasoning
        self.evidenceSnippet = evidenceSnippet
    }
}

public struct PostmortemAnalysisResult: Codable, Sendable, Hashable {
    public var mode: SimulationMode
    public var overallVerdict: String
    public var moodTrajectory: String
    public var turningPoints: [TurningPoint]
    public var extractedTakeaways: [String]
    public var suggestedLessons: [SuggestedLesson]?
    public var nextStepAdvice: String
    public var extractedFacts: [ExtractedFactDraft]?
    public var extractedProposals: [ExtractedTraitProposalDraft]?

    public init(
        overallVerdict: String,
        moodTrajectory: String,
        turningPoints: [TurningPoint],
        extractedTakeaways: [String] = [],
        suggestedLessons: [SuggestedLesson]? = nil,
        nextStepAdvice: String,
        extractedFacts: [ExtractedFactDraft]? = nil,
        extractedProposals: [ExtractedTraitProposalDraft]? = nil
    ) {
        self.mode = .postmortem
        self.overallVerdict = overallVerdict
        self.moodTrajectory = moodTrajectory
        self.turningPoints = turningPoints
        self.extractedTakeaways = extractedTakeaways
        self.suggestedLessons = suggestedLessons
        self.nextStepAdvice = nextStepAdvice
        self.extractedFacts = extractedFacts
        self.extractedProposals = extractedProposals
    }
}

/// 推演输出联合类型，JSON 格式与 Web / `.newmeet` 备份中的 `output_json` 完全兼容。
public enum SimulationOutput: Codable, Sendable, Hashable {
    case coach(CoachAnalysisResult)
    case sandbox(SandboxAnalysisResult)
    case postmortem(PostmortemAnalysisResult)

    public var mode: SimulationMode {
        switch self {
        case .coach: return .coach
        case .sandbox: return .sandbox
        case .postmortem: return .postmortem
        }
    }

    private enum CodingKeys: String, CodingKey {
        case mode
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let mode = try container.decode(SimulationMode.self, forKey: .mode)
        switch mode {
        case .coach:
            self = .coach(try CoachAnalysisResult(from: decoder))
        case .sandbox:
            self = .sandbox(try SandboxAnalysisResult(from: decoder))
        case .postmortem:
            self = .postmortem(try PostmortemAnalysisResult(from: decoder))
        }
    }

    public func encode(to encoder: Encoder) throws {
        switch self {
        case .coach(let value):
            var copy = value
            copy.mode = .coach
            try copy.encode(to: encoder)
        case .sandbox(let value):
            var copy = value
            copy.mode = .sandbox
            try copy.encode(to: encoder)
        case .postmortem(let value):
            var copy = value
            copy.mode = .postmortem
            try copy.encode(to: encoder)
        }
    }
}

public struct SimulationRetrievedRefs: Codable, Sendable, Hashable {
    public var factIds: [String]
    public var lessonIds: [String]
    public var sampleIds: [String]
    public var traitIds: [String]

    public init(
        factIds: [String] = [],
        lessonIds: [String] = [],
        sampleIds: [String] = [],
        traitIds: [String] = []
    ) {
        self.factIds = factIds
        self.lessonIds = lessonIds
        self.sampleIds = sampleIds
        self.traitIds = traitIds
    }
}

public struct SimulationRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var mode: SimulationMode
    public var stageSnapshot: String
    public var userGoal: String?
    public var inputContext: String
    public var retrievedRefs: SimulationRetrievedRefs?
    public var outputJson: SimulationOutput
    public var selectedOptionIdx: Int?
    public var userFeedback: SimulationFeedback?
    public var feedbackNote: String?
    public var createdAt: Int64

    public init(
        id: String = UUID().uuidString.lowercased(),
        contactId: String,
        mode: SimulationMode,
        stageSnapshot: String,
        userGoal: String? = nil,
        inputContext: String,
        retrievedRefs: SimulationRetrievedRefs? = nil,
        outputJson: SimulationOutput,
        selectedOptionIdx: Int? = nil,
        userFeedback: SimulationFeedback? = nil,
        feedbackNote: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.contactId = contactId
        self.mode = mode
        self.stageSnapshot = stageSnapshot
        self.userGoal = userGoal
        self.inputContext = inputContext
        self.retrievedRefs = retrievedRefs
        self.outputJson = outputJson
        self.selectedOptionIdx = selectedOptionIdx
        self.userFeedback = userFeedback
        self.feedbackNote = feedbackNote
        self.createdAt = createdAt
    }

    /// 所属同源微调链的根记录 ID；非 coach 或未微调记录返回自身 ID。
    public var coachRootSimulationId: String {
        if case .coach(let coach) = outputJson,
           let rootId = coach.refinement?.rootSimulationId.trimmingCharacters(in: .whitespacesAndNewlines),
           !rootId.isEmpty {
            return rootId
        }
        return id
    }

    /// 该条记录在微调链中的版本号（根版本为 1）。
    public var coachVersionNumber: Int {
        if case .coach(let coach) = outputJson,
           let version = coach.refinement?.version,
           version >= 1 {
            return version
        }
        return 1
    }
}

// MARK: - Social Profile Collection & Snapshots

public struct SocialStatItem: Codable, Sendable, Hashable {
    public var label: String
    public var value: String

    public init(label: String, value: String) {
        self.label = label
        self.value = value
    }
}

public struct SocialProfileInfo: Codable, Sendable, Hashable {
    public var nickname: String?
    public var handle: String?
    public var uid: String?
    public var bio: String?
    public var ipLocation: String?
    public var gender: String?
    public var verifiedText: String?
    public var stats: [SocialStatItem]
    public var tags: [String]

    public init(
        nickname: String? = nil,
        handle: String? = nil,
        uid: String? = nil,
        bio: String? = nil,
        ipLocation: String? = nil,
        gender: String? = nil,
        verifiedText: String? = nil,
        stats: [SocialStatItem] = [],
        tags: [String] = []
    ) {
        self.nickname = nickname
        self.handle = handle
        self.uid = uid
        self.bio = bio
        self.ipLocation = ipLocation
        self.gender = gender
        self.verifiedText = verifiedText
        self.stats = stats
        self.tags = tags
    }
}

public struct SocialCapturedMediaRef: Codable, Sendable, Hashable {
    public var assetId: String
    public var kind: SocialMediaRefKind
    public var timestampSec: Double?

    public init(assetId: String, kind: SocialMediaRefKind, timestampSec: Double? = nil) {
        self.assetId = assetId
        self.kind = kind
        self.timestampSec = timestampSec
    }
}

public struct SocialItemMediaMeta: Codable, Sendable, Hashable {
    public var mediaType: SocialItemMediaType
    public var imageCount: Int?
    public var durationSec: Double?
    public var isPinned: Bool?
    public var selectedForDeepDive: Bool
    public var selectionReason: SocialMediaSelectionReason?
    public var selectionReasons: [SocialMediaSelectionReason]?
    public var selectionNote: String?
    public var captureStatus: SocialMediaCaptureStatus
    public var capturedAssetIds: [String]
    public var capturedMedia: [SocialCapturedMediaRef]?
    public var captureError: String?

    public init(
        mediaType: SocialItemMediaType,
        imageCount: Int? = nil,
        durationSec: Double? = nil,
        isPinned: Bool? = nil,
        selectedForDeepDive: Bool = false,
        selectionReason: SocialMediaSelectionReason? = nil,
        selectionReasons: [SocialMediaSelectionReason]? = nil,
        selectionNote: String? = nil,
        captureStatus: SocialMediaCaptureStatus = .notSelected,
        capturedAssetIds: [String] = [],
        capturedMedia: [SocialCapturedMediaRef]? = nil,
        captureError: String? = nil
    ) {
        self.mediaType = mediaType
        self.imageCount = imageCount
        self.durationSec = durationSec
        self.isPinned = isPinned
        self.selectedForDeepDive = selectedForDeepDive
        self.selectionReason = selectionReason
        self.selectionReasons = selectionReasons
        self.selectionNote = selectionNote
        self.captureStatus = captureStatus
        self.capturedAssetIds = capturedAssetIds
        self.capturedMedia = capturedMedia
        self.captureError = captureError
    }
}

public struct SocialItemVisualInsight: Codable, Sendable, Hashable {
    public var visualSummary: String
    public var sceneAndSetting: String
    public var subjectPresentation: String?
    public var aestheticAndVibe: [String]
    public var lifestyleClues: [String]
    public var textInImage: String?
    public var personaRelevance: ConfidenceLevel

    public init(
        visualSummary: String,
        sceneAndSetting: String,
        subjectPresentation: String? = nil,
        aestheticAndVibe: [String] = [],
        lifestyleClues: [String] = [],
        textInImage: String? = nil,
        personaRelevance: ConfidenceLevel = .medium
    ) {
        self.visualSummary = visualSummary
        self.sceneAndSetting = sceneAndSetting
        self.subjectPresentation = subjectPresentation
        self.aestheticAndVibe = aestheticAndVibe
        self.lifestyleClues = lifestyleClues
        self.textInImage = textInImage
        self.personaRelevance = personaRelevance
    }
}

public struct CachedSocialItemVisualInsight: Codable, Sendable, Hashable {
    public var itemId: String
    public var section: SocialSectionKey
    public var assetIds: [String]
    public var visionModel: String
    public var analyzedAt: Int64
    public var insight: SocialItemVisualInsight

    public init(
        itemId: String,
        section: SocialSectionKey,
        assetIds: [String],
        visionModel: String,
        analyzedAt: Int64 = .nowUnixMilliseconds(),
        insight: SocialItemVisualInsight
    ) {
        self.itemId = itemId
        self.section = section
        self.assetIds = assetIds
        self.visionModel = visionModel
        self.analyzedAt = analyzedAt
        self.insight = insight
    }
}

public struct VisualAnalysisStats: Codable, Sendable, Hashable {
    public var analyzedCount: Int
    public var cachedCount: Int
    public var failedCount: Int
    public var skippedReason: String?

    public init(
        analyzedCount: Int = 0,
        cachedCount: Int = 0,
        failedCount: Int = 0,
        skippedReason: String? = nil
    ) {
        self.analyzedCount = analyzedCount
        self.cachedCount = cachedCount
        self.failedCount = failedCount
        self.skippedReason = skippedReason
    }
}

public struct SocialSectionItem: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var title: String?
    public var text: String
    public var publishedAt: String?
    public var likesText: String?
    public var tags: [String]
    public var isRepost: Bool?
    public var url: String?
    public var media: SocialItemMediaMeta?

    public init(
        id: String,
        title: String? = nil,
        text: String,
        publishedAt: String? = nil,
        likesText: String? = nil,
        tags: [String] = [],
        isRepost: Bool? = nil,
        url: String? = nil,
        media: SocialItemMediaMeta? = nil
    ) {
        self.id = id
        self.title = title
        self.text = text
        self.publishedAt = publishedAt
        self.likesText = likesText
        self.tags = tags
        self.isRepost = isRepost
        self.url = url
        self.media = media
    }
}

public struct SocialSectionResult: Codable, Sendable, Hashable {
    public var key: SocialSectionKey
    public var status: SocialSectionStatus
    public var statusMessage: String?
    public var items: [SocialSectionItem]

    public init(
        key: SocialSectionKey,
        status: SocialSectionStatus,
        statusMessage: String? = nil,
        items: [SocialSectionItem] = []
    ) {
        self.key = key
        self.status = status
        self.statusMessage = statusMessage
        self.items = items
    }
}

public struct SocialArchiveEvidence: Codable, Sendable, Hashable {
    public var itemId: String
    public var quote: String

    public init(itemId: String, quote: String) {
        self.itemId = itemId
        self.quote = quote
    }
}

public struct SocialArchiveBatchDigest: Codable, Sendable, Hashable {
    public var periodLabel: String
    public var recurringThemes: [String]
    public var interestSignals: [String]
    public var aestheticAndTone: String
    public var notableChangesOrContrast: String
    public var representativeEvidence: [SocialArchiveEvidence]

    public init(
        periodLabel: String,
        recurringThemes: [String] = [],
        interestSignals: [String] = [],
        aestheticAndTone: String,
        notableChangesOrContrast: String,
        representativeEvidence: [SocialArchiveEvidence] = []
    ) {
        self.periodLabel = periodLabel
        self.recurringThemes = recurringThemes
        self.interestSignals = interestSignals
        self.aestheticAndTone = aestheticAndTone
        self.notableChangesOrContrast = notableChangesOrContrast
        self.representativeEvidence = representativeEvidence
    }
}

public struct CachedSocialArchiveBatchDigest: Codable, Sendable, Hashable {
    public var cacheKey: String
    public var section: SocialSectionKey
    public var model: String
    public var itemCount: Int
    public var createdAt: Int64
    public var digest: SocialArchiveBatchDigest

    public init(
        cacheKey: String,
        section: SocialSectionKey,
        model: String,
        itemCount: Int,
        createdAt: Int64 = .nowUnixMilliseconds(),
        digest: SocialArchiveBatchDigest
    ) {
        self.cacheKey = cacheKey
        self.section = section
        self.model = model
        self.itemCount = itemCount
        self.createdAt = createdAt
        self.digest = digest
    }
}

public struct SocialArchiveDigestCache: Codable, Sendable, Hashable {
    public var version: Int
    public var entries: [String: CachedSocialArchiveBatchDigest]

    public init(version: Int = 1, entries: [String: CachedSocialArchiveBatchDigest] = [:]) {
        self.version = version
        self.entries = entries
    }
}

public struct SocialArchiveDigestStats: Codable, Sendable, Hashable {
    public var mode: String
    public var totalItems: Int
    public var recentFocusCount: Int
    public var archiveItemCount: Int
    public var sampledArchiveCount: Int
    public var batchCount: Int
    public var cachedBatchCount: Int
    public var failedBatchCount: Int

    public init(
        mode: String,
        totalItems: Int,
        recentFocusCount: Int,
        archiveItemCount: Int,
        sampledArchiveCount: Int,
        batchCount: Int,
        cachedBatchCount: Int,
        failedBatchCount: Int
    ) {
        self.mode = mode
        self.totalItems = totalItems
        self.recentFocusCount = recentFocusCount
        self.archiveItemCount = archiveItemCount
        self.sampledArchiveCount = sampledArchiveCount
        self.batchCount = batchCount
        self.cachedBatchCount = cachedBatchCount
        self.failedBatchCount = failedBatchCount
    }
}

public struct IcebreakerIdea: Codable, Sendable, Hashable {
    public var angle: String
    public var openerIdea: String
    public var whyLowRisk: String

    public init(angle: String, openerIdea: String, whyLowRisk: String) {
        self.angle = angle
        self.openerIdea = openerIdea
        self.whyLowRisk = whyLowRisk
    }
}

public struct SelfSocialFusionSuggestionItem: Identifiable, Codable, Sendable, Hashable {
    public var id: String { "\(field.rawValue)::\(label)" }
    public var field: SelfSocialFusionField
    public var label: String
    public var changeType: FusionChangeType
    public var confidence: ConfidenceLevel
    public var currentValue: StringOrStringList
    public var suggestedValue: StringOrStringList
    public var reason: String
    public var usedVisualDeepDive: Bool?
    public var evidenceItemIds: [String]?
    public var evidenceQuotes: [String]?
    public var evidenceAssetIds: [String]?

    private enum CodingKeys: String, CodingKey {
        case field, label, changeType, confidence, currentValue, suggestedValue
        case reason, usedVisualDeepDive, evidenceItemIds, evidenceQuotes, evidenceAssetIds
    }

    public init(
        field: SelfSocialFusionField,
        label: String,
        changeType: FusionChangeType,
        confidence: ConfidenceLevel,
        currentValue: StringOrStringList,
        suggestedValue: StringOrStringList,
        reason: String,
        usedVisualDeepDive: Bool? = nil,
        evidenceItemIds: [String]? = nil,
        evidenceQuotes: [String]? = nil,
        evidenceAssetIds: [String]? = nil
    ) {
        self.field = field
        self.label = label
        self.changeType = changeType
        self.confidence = confidence
        self.currentValue = currentValue
        self.suggestedValue = suggestedValue
        self.reason = reason
        self.usedVisualDeepDive = usedVisualDeepDive
        self.evidenceItemIds = evidenceItemIds
        self.evidenceQuotes = evidenceQuotes
        self.evidenceAssetIds = evidenceAssetIds
    }
}

public struct SelfSocialFusionDraft: Codable, Sendable, Hashable {
    public var status: SelfSocialFusionStatus
    public var generatedAt: Int64
    public var mergedAt: Int64?
    public var mergedCount: Int?
    public var personaSummaryNote: String
    public var mergedLifeProfile: SelfLifeProfile
    public var suggestions: [SelfSocialFusionSuggestionItem]
    public var visualAnalysisStats: VisualAnalysisStats?

    public init(
        status: SelfSocialFusionStatus = .pending,
        generatedAt: Int64 = .nowUnixMilliseconds(),
        mergedAt: Int64? = nil,
        mergedCount: Int? = nil,
        personaSummaryNote: String,
        mergedLifeProfile: SelfLifeProfile,
        suggestions: [SelfSocialFusionSuggestionItem] = [],
        visualAnalysisStats: VisualAnalysisStats? = nil
    ) {
        self.status = status
        self.generatedAt = generatedAt
        self.mergedAt = mergedAt
        self.mergedCount = mergedCount
        self.personaSummaryNote = personaSummaryNote
        self.mergedLifeProfile = mergedLifeProfile
        self.suggestions = suggestions
        self.visualAnalysisStats = visualAnalysisStats
    }
}

public struct SocialSnapshotSummary: Codable, Sendable, Hashable {
    public var summaryKind: String?
    public var personaCautionNote: String
    public var suggestedIcebreakers: [IcebreakerIdea]
    public var createdTraitIds: [String]
    public var builtAt: Int64
    public var includedSections: [SocialSectionKey]
    public var supplementaryNote: String?
    public var selfFusion: SelfSocialFusionDraft?
    public var visualAnalysisStats: VisualAnalysisStats?
    public var archiveDigestStats: SocialArchiveDigestStats?

    public init(
        summaryKind: String? = nil,
        personaCautionNote: String,
        suggestedIcebreakers: [IcebreakerIdea] = [],
        createdTraitIds: [String] = [],
        builtAt: Int64 = .nowUnixMilliseconds(),
        includedSections: [SocialSectionKey] = [],
        supplementaryNote: String? = nil,
        selfFusion: SelfSocialFusionDraft? = nil,
        visualAnalysisStats: VisualAnalysisStats? = nil,
        archiveDigestStats: SocialArchiveDigestStats? = nil
    ) {
        self.summaryKind = summaryKind
        self.personaCautionNote = personaCautionNote
        self.suggestedIcebreakers = suggestedIcebreakers
        self.createdTraitIds = createdTraitIds
        self.builtAt = builtAt
        self.includedSections = includedSections
        self.supplementaryNote = supplementaryNote
        self.selfFusion = selfFusion
        self.visualAnalysisStats = visualAnalysisStats
        self.archiveDigestStats = archiveDigestStats
    }
}

public struct SocialSnapshotRecord: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var ownerType: SocialOwnerType
    public var contactId: String?
    public var selfProfileId: String?
    public var platform: SocialPlatform
    public var sourceUrl: String
    public var resolvedUrl: String
    public var profile: SocialProfileInfo
    public var sections: [String: SocialSectionResult]
    public var summary: SocialSnapshotSummary?
    public var visualInsights: [String: CachedSocialItemVisualInsight]
    public var archiveDigestCache: SocialArchiveDigestCache?
    public var screenshotAssetId: String?
    public var status: SocialSnapshotStatus
    public var createdAt: Int64
    public var updatedAt: Int64

    public init(
        id: String = UUID().uuidString.lowercased(),
        ownerType: SocialOwnerType,
        contactId: String? = nil,
        selfProfileId: String? = nil,
        platform: SocialPlatform,
        sourceUrl: String,
        resolvedUrl: String,
        profile: SocialProfileInfo,
        sections: [String: SocialSectionResult] = [:],
        summary: SocialSnapshotSummary? = nil,
        visualInsights: [String: CachedSocialItemVisualInsight] = [:],
        archiveDigestCache: SocialArchiveDigestCache? = nil,
        screenshotAssetId: String? = nil,
        status: SocialSnapshotStatus = .collected,
        createdAt: Int64 = .nowUnixMilliseconds(),
        updatedAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.ownerType = ownerType
        self.contactId = contactId
        self.selfProfileId = selfProfileId
        self.platform = platform
        self.sourceUrl = sourceUrl
        self.resolvedUrl = resolvedUrl
        self.profile = profile
        self.sections = sections
        self.summary = summary
        self.visualInsights = visualInsights
        self.archiveDigestCache = archiveDigestCache
        self.screenshotAssetId = screenshotAssetId
        self.status = status
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    public func section(for key: SocialSectionKey) -> SocialSectionResult? {
        sections[key.rawValue]
    }
}

public struct ContactBundle: Codable, Sendable, Hashable {
    public var contact: ContactRecord
    public var traits: [ContactTraitRecord]
    public var proposals: [ProfileChangeProposalRecord]
    public var facts: [MemoryFactRecord]
    public var lessons: [EpisodicLessonRecord]
    public var sessions: [ChatSessionRecord]
    public var simulations: [SimulationRecord]
    public var snapshots: [SocialSnapshotRecord]

    public init(
        contact: ContactRecord,
        traits: [ContactTraitRecord] = [],
        proposals: [ProfileChangeProposalRecord] = [],
        facts: [MemoryFactRecord] = [],
        lessons: [EpisodicLessonRecord] = [],
        sessions: [ChatSessionRecord] = [],
        simulations: [SimulationRecord] = [],
        snapshots: [SocialSnapshotRecord] = []
    ) {
        self.contact = contact
        self.traits = traits
        self.proposals = proposals
        self.facts = facts
        self.lessons = lessons
        self.sessions = sessions
        self.simulations = simulations
        self.snapshots = snapshots
    }
}

// MARK: - AI Workflow Requests & Results

public struct ContactCoachRefinementInput: Codable, Sendable, Hashable {
    public var parentSimulationId: String
    public var instruction: String

    public init(parentSimulationId: String, instruction: String) {
        self.parentSimulationId = parentSimulationId
        self.instruction = instruction
    }
}

public struct QuickCueRefinementTurn: Codable, Sendable, Hashable {
    public var version: Int
    public var instruction: String
    public var summary: String?

    public init(version: Int, instruction: String, summary: String? = nil) {
        self.version = version
        self.instruction = instruction
        self.summary = summary
    }
}

public struct QuickCueCoachRefinementInput: Codable, Sendable, Hashable {
    public var instruction: String
    public var previousOutput: CoachAnalysisResult
    public var priorTurns: [QuickCueRefinementTurn]

    public init(
        instruction: String,
        previousOutput: CoachAnalysisResult,
        priorTurns: [QuickCueRefinementTurn] = []
    ) {
        self.instruction = instruction
        self.previousOutput = previousOutput
        self.priorTurns = priorTurns
    }
}

public struct QuickCueVersionEntry: Identifiable, Codable, Sendable, Hashable {
    public var id: String { localId }
    public var localId: String
    public var rootLocalId: String
    public var parentLocalId: String?
    public var version: Int
    public var instruction: String?
    public var result: QuickCueResult

    public init(
        localId: String,
        rootLocalId: String,
        parentLocalId: String? = nil,
        version: Int,
        instruction: String? = nil,
        result: QuickCueResult
    ) {
        self.localId = localId
        self.rootLocalId = rootLocalId
        self.parentLocalId = parentLocalId
        self.version = version
        self.instruction = instruction
        self.result = result
    }
}

public struct QuickCueRequest: Sendable, Hashable {
    public var mode: SimulationMode
    public var inputContext: String
    public var draftMessage: String?
    public var userGoal: String?
    public var relationshipStage: RelationshipStage
    public var targetLabel: String?
    public var imageDataList: [Data]
    public var imageMaxPixelSize: Int? = nil
    public var skipReencodingIfAlreadyNormalized: Bool
    public var refinement: QuickCueCoachRefinementInput?

    public init(
        mode: SimulationMode = .coach,
        inputContext: String = "",
        draftMessage: String? = nil,
        userGoal: String? = nil,
        relationshipStage: RelationshipStage = .initial,
        targetLabel: String? = nil,
        imageDataList: [Data] = [],
        imageMaxPixelSize: Int? = nil,
        skipReencodingIfAlreadyNormalized: Bool = false,
        refinement: QuickCueCoachRefinementInput? = nil
    ) {
        self.mode = mode
        self.inputContext = inputContext
        self.draftMessage = draftMessage
        self.userGoal = userGoal
        self.relationshipStage = relationshipStage
        self.targetLabel = targetLabel
        self.imageDataList = imageDataList
        self.imageMaxPixelSize = imageMaxPixelSize
        self.skipReencodingIfAlreadyNormalized = skipReencodingIfAlreadyNormalized
        self.refinement = refinement
    }
}

public struct QuickCueResult: Codable, Sendable, Hashable {
    public var mode: SimulationMode
    public var stageSnapshot: RelationshipStage
    public var userGoal: String?
    public var resolvedInputContext: String
    public var parsedTranscript: String?
    public var detectedDraft: String? = nil
    public var output: SimulationOutput
    public var usedVision: Bool
    public var selfStyleApplied: Bool
    public var latencyMs: Int
    public var generatedAt: Int64

    public init(
        mode: SimulationMode,
        stageSnapshot: RelationshipStage,
        userGoal: String? = nil,
        resolvedInputContext: String,
        parsedTranscript: String? = nil,
        detectedDraft: String? = nil,
        output: SimulationOutput,
        usedVision: Bool = false,
        selfStyleApplied: Bool = true,
        latencyMs: Int = 0,
        generatedAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.mode = mode
        self.stageSnapshot = stageSnapshot
        self.userGoal = userGoal
        self.resolvedInputContext = resolvedInputContext
        self.parsedTranscript = parsedTranscript
        self.detectedDraft = detectedDraft
        self.output = output
        self.usedVision = usedVision
        self.selfStyleApplied = selfStyleApplied
        self.latencyMs = latencyMs
        self.generatedAt = generatedAt
    }
}

public struct ContactSimulationRequest: Sendable, Hashable {
    public var contactId: String
    public var mode: SimulationMode
    public var inputContext: String
    public var draftMessage: String?
    public var userGoal: String?
    public var stageOverride: RelationshipStage?
    public var selectedSessionId: String?
    public var imageDataList: [Data]
    public var imageMaxPixelSize: Int? = nil
    public var skipReencodingIfAlreadyNormalized: Bool
    public var refinement: ContactCoachRefinementInput?

    public init(
        contactId: String,
        mode: SimulationMode,
        inputContext: String = "",
        draftMessage: String? = nil,
        userGoal: String? = nil,
        stageOverride: RelationshipStage? = nil,
        selectedSessionId: String? = nil,
        imageDataList: [Data] = [],
        imageMaxPixelSize: Int? = nil,
        skipReencodingIfAlreadyNormalized: Bool = false,
        refinement: ContactCoachRefinementInput? = nil
    ) {
        self.contactId = contactId
        self.mode = mode
        self.inputContext = inputContext
        self.draftMessage = draftMessage
        self.userGoal = userGoal
        self.stageOverride = stageOverride
        self.selectedSessionId = selectedSessionId
        self.imageDataList = imageDataList
        self.imageMaxPixelSize = imageMaxPixelSize
        self.skipReencodingIfAlreadyNormalized = skipReencodingIfAlreadyNormalized
        self.refinement = refinement
    }
}

public struct ColdStartTraitDraft: Codable, Sendable, Hashable {
    public var category: TraitCategory
    public var traitKey: String
    public var traitValue: String
    public var evidenceSnippet: String
    public var sourceSection: SocialSourceSection?
    public var itemIds: [String]?

    public init(
        category: TraitCategory,
        traitKey: String,
        traitValue: String,
        evidenceSnippet: String,
        sourceSection: SocialSourceSection? = nil,
        itemIds: [String]? = nil
    ) {
        self.category = category
        self.traitKey = traitKey
        self.traitValue = traitValue
        self.evidenceSnippet = evidenceSnippet
        self.sourceSection = sourceSection
        self.itemIds = itemIds
    }
}

public struct ColdStartExtractionResult: Codable, Sendable, Hashable {
    public var suggestedNickname: String?
    public var traits: [ColdStartTraitDraft]
    public var personaCautionNote: String
    public var suggestedIcebreakers: [IcebreakerIdea]

    public init(
        suggestedNickname: String? = nil,
        traits: [ColdStartTraitDraft] = [],
        personaCautionNote: String,
        suggestedIcebreakers: [IcebreakerIdea] = []
    ) {
        self.suggestedNickname = suggestedNickname
        self.traits = traits
        self.personaCautionNote = personaCautionNote
        self.suggestedIcebreakers = suggestedIcebreakers
    }
}

public struct ParsedChatMessageDraft: Codable, Sendable, Hashable {
    public var sender: ChatSender
    public var msgType: ChatMessageType
    public var content: String
    public var quotedContent: String?
    public var sentAtLabel: String?

    public init(
        sender: ChatSender,
        msgType: ChatMessageType = .text,
        content: String,
        quotedContent: String? = nil,
        sentAtLabel: String? = nil
    ) {
        self.sender = sender
        self.msgType = msgType
        self.content = content
        self.quotedContent = quotedContent
        self.sentAtLabel = sentAtLabel
    }
}

public struct ParsedChatTranscript: Codable, Sendable, Hashable {
    public var inferredTitle: String
    public var messages: [ParsedChatMessageDraft]
    public var unsentDraft: String? = nil

    public init(inferredTitle: String, messages: [ParsedChatMessageDraft], unsentDraft: String? = nil) {
        self.inferredTitle = inferredTitle
        self.messages = messages
        self.unsentDraft = unsentDraft
    }
}

public struct SessionMemoryExtractionResult: Codable, Sendable, Hashable {
    public var title: String
    public var summary: String
    public var moodArc: String
    public var facts: [ExtractedFactDraft]
    public var lessons: [SuggestedLesson]
    public var traitProposals: [ExtractedTraitProposalDraft]

    public init(
        title: String,
        summary: String,
        moodArc: String,
        facts: [ExtractedFactDraft] = [],
        lessons: [SuggestedLesson] = [],
        traitProposals: [ExtractedTraitProposalDraft] = []
    ) {
        self.title = title
        self.summary = summary
        self.moodArc = moodArc
        self.facts = facts
        self.lessons = lessons
        self.traitProposals = traitProposals
    }
}

public struct StyleSampleDraft: Identifiable, Codable, Sendable, Hashable {
    public var id: String { "\(scenarioTag)::\(myActualReply)" }
    public var scenarioTag: String
    public var contextPrompt: String
    public var myActualReply: String
    public var whyItWorks: String

    private enum CodingKeys: String, CodingKey {
        case scenarioTag, contextPrompt, myActualReply, whyItWorks
    }

    public init(
        scenarioTag: String,
        contextPrompt: String,
        myActualReply: String,
        whyItWorks: String
    ) {
        self.scenarioTag = scenarioTag
        self.contextPrompt = contextPrompt
        self.myActualReply = myActualReply
        self.whyItWorks = whyItWorks
    }
}

/// 自我风格提炼 / 社媒快照融合结果，用于「风格融合预览」勾选合入界面。
public struct SelfStyleDistillResult: Codable, Sendable, Hashable {
    public var summaryNote: String
    public var surfaceStyle: SurfaceStyle?
    public var corePersona: CorePersona?
    public var antiPatterns: [String]
    public var suggestedCatchphrases: [String]
    public var suggestedInterests: [String]
    public var mergedLifeProfile: SelfLifeProfile?
    public var suggestions: [SelfSocialFusionSuggestionItem]
    public var suggestedSamples: [StyleSampleDraft]

    public init(
        summaryNote: String = "",
        surfaceStyle: SurfaceStyle? = nil,
        corePersona: CorePersona? = nil,
        antiPatterns: [String] = [],
        suggestedCatchphrases: [String] = [],
        suggestedInterests: [String] = [],
        mergedLifeProfile: SelfLifeProfile? = nil,
        suggestions: [SelfSocialFusionSuggestionItem] = [],
        suggestedSamples: [StyleSampleDraft] = []
    ) {
        self.summaryNote = summaryNote
        self.surfaceStyle = surfaceStyle
        self.corePersona = corePersona
        self.antiPatterns = antiPatterns
        self.suggestedCatchphrases = suggestedCatchphrases
        self.suggestedInterests = suggestedInterests
        self.mergedLifeProfile = mergedLifeProfile
        self.suggestions = suggestions
        self.suggestedSamples = suggestedSamples
    }
}

// MARK: - Overview & Storage Stats

public enum OverviewActivityKind: String, Codable, Sendable, Hashable {
    case simulation
    case chatSession = "chat_session"
    case proposal
    case socialSnapshot = "social_snapshot"
}

public struct OverviewActivityItem: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var kind: OverviewActivityKind
    public var ownerType: SocialOwnerType
    public var contactId: String?
    public var contactNickname: String?
    public var title: String
    public var summary: String
    public var meta: String?
    public var createdAt: Int64

    public init(
        id: String,
        kind: OverviewActivityKind,
        ownerType: SocialOwnerType = .contact,
        contactId: String? = nil,
        contactNickname: String? = nil,
        title: String,
        summary: String,
        meta: String? = nil,
        createdAt: Int64
    ) {
        self.id = id
        self.kind = kind
        self.ownerType = ownerType
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.title = title
        self.summary = summary
        self.meta = meta
        self.createdAt = createdAt
    }
}

public struct OverviewPendingProposal: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var contactNickname: String
    public var relationshipStage: RelationshipStage
    public var action: ProposalAction
    public var traitKey: String?
    public var reasoning: String
    public var createdAt: Int64

    public init(
        id: String,
        contactId: String,
        contactNickname: String,
        relationshipStage: RelationshipStage,
        action: ProposalAction,
        traitKey: String? = nil,
        reasoning: String,
        createdAt: Int64
    ) {
        self.id = id
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.relationshipStage = relationshipStage
        self.action = action
        self.traitKey = traitKey
        self.reasoning = reasoning
        self.createdAt = createdAt
    }
}

public struct WorkspaceReadiness: Codable, Sendable, Hashable {
    public var aiConfigured: Bool
    public var visionConfigured: Bool
    public var selfProfileCustomized: Bool
    public var selfStyleSampleCount: Int
    public var selfSocialSnapshotCount: Int
    public var hasContacts: Bool
    public var hasSimulation: Bool

    public init(
        aiConfigured: Bool = false,
        visionConfigured: Bool = false,
        selfProfileCustomized: Bool = false,
        selfStyleSampleCount: Int = 0,
        selfSocialSnapshotCount: Int = 0,
        hasContacts: Bool = false,
        hasSimulation: Bool = false
    ) {
        self.aiConfigured = aiConfigured
        self.visionConfigured = visionConfigured
        self.selfProfileCustomized = selfProfileCustomized
        self.selfStyleSampleCount = selfStyleSampleCount
        self.selfSocialSnapshotCount = selfSocialSnapshotCount
        self.hasContacts = hasContacts
        self.hasSimulation = hasSimulation
    }
}

public struct WorkspaceOverviewStats: Codable, Sendable, Hashable {
    public var contactsCount: Int
    public var simulationsTotal: Int
    public var simulationsLast7Days: Int
    public var pendingProposalsCount: Int
    public var traitsVerifiedCount: Int
    public var traitsHypothesisCount: Int
    public var memoryFactsActiveCount: Int
    public var episodicLessonsCount: Int
    public var chatSessionsCount: Int
    public var styleSamplesCount: Int

    public init(
        contactsCount: Int = 0,
        simulationsTotal: Int = 0,
        simulationsLast7Days: Int = 0,
        pendingProposalsCount: Int = 0,
        traitsVerifiedCount: Int = 0,
        traitsHypothesisCount: Int = 0,
        memoryFactsActiveCount: Int = 0,
        episodicLessonsCount: Int = 0,
        chatSessionsCount: Int = 0,
        styleSamplesCount: Int = 0
    ) {
        self.contactsCount = contactsCount
        self.simulationsTotal = simulationsTotal
        self.simulationsLast7Days = simulationsLast7Days
        self.pendingProposalsCount = pendingProposalsCount
        self.traitsVerifiedCount = traitsVerifiedCount
        self.traitsHypothesisCount = traitsHypothesisCount
        self.memoryFactsActiveCount = memoryFactsActiveCount
        self.episodicLessonsCount = episodicLessonsCount
        self.chatSessionsCount = chatSessionsCount
        self.styleSamplesCount = styleSamplesCount
    }
}

public struct WorkspaceOverview: Codable, Sendable, Hashable {
    public var stats: WorkspaceOverviewStats
    public var readiness: WorkspaceReadiness
    public var pendingProposals: [OverviewPendingProposal]
    public var recentContacts: [ContactSummary]
    public var recentActivities: [OverviewActivityItem]
    public var generatedAt: Int64

    public init(
        stats: WorkspaceOverviewStats = .init(),
        readiness: WorkspaceReadiness = .init(),
        pendingProposals: [OverviewPendingProposal] = [],
        recentContacts: [ContactSummary] = [],
        recentActivities: [OverviewActivityItem] = [],
        generatedAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.stats = stats
        self.readiness = readiness
        self.pendingProposals = pendingProposals
        self.recentContacts = recentContacts
        self.recentActivities = recentActivities
        self.generatedAt = generatedAt
    }
}

public struct DatabaseStats: Codable, Sendable, Hashable {
    public var schemaVersion: Int
    public var contactsCount: Int
    public var traitsCount: Int
    public var proposalsCount: Int
    public var factsCount: Int
    public var lessonsCount: Int
    public var sessionsCount: Int
    public var messagesCount: Int
    public var simulationsCount: Int
    public var snapshotsCount: Int
    public var styleSamplesCount: Int
    public var mediaAssetsCount: Int
    public var databaseBytes: Int64
    public var uploadsBytes: Int64

    public init(
        schemaVersion: Int = 4,
        contactsCount: Int = 0,
        traitsCount: Int = 0,
        proposalsCount: Int = 0,
        factsCount: Int = 0,
        lessonsCount: Int = 0,
        sessionsCount: Int = 0,
        messagesCount: Int = 0,
        simulationsCount: Int = 0,
        snapshotsCount: Int = 0,
        styleSamplesCount: Int = 0,
        mediaAssetsCount: Int = 0,
        databaseBytes: Int64 = 0,
        uploadsBytes: Int64 = 0
    ) {
        self.schemaVersion = schemaVersion
        self.contactsCount = contactsCount
        self.traitsCount = traitsCount
        self.proposalsCount = proposalsCount
        self.factsCount = factsCount
        self.lessonsCount = lessonsCount
        self.sessionsCount = sessionsCount
        self.messagesCount = messagesCount
        self.simulationsCount = simulationsCount
        self.snapshotsCount = snapshotsCount
        self.styleSamplesCount = styleSamplesCount
        self.mediaAssetsCount = mediaAssetsCount
        self.databaseBytes = databaseBytes
        self.uploadsBytes = uploadsBytes
    }
}

// MARK: - Configuration & Social Collect Models

public struct SocialDeepDivePolicy: Codable, Sendable, Hashable {
    public var enabled: Bool
    public var maxItemsPerSnapshot: Int
    public var maxImagesPerItem: Int
    public var enableVideoFrameCapture: Bool
    public var maxFramesPerVideo: Int
    public var useAiSelection: Bool

    public init(
        enabled: Bool = true,
        maxItemsPerSnapshot: Int = 4,
        maxImagesPerItem: Int = 2,
        enableVideoFrameCapture: Bool = true,
        maxFramesPerVideo: Int = 3,
        useAiSelection: Bool = true
    ) {
        self.enabled = enabled
        self.maxItemsPerSnapshot = maxItemsPerSnapshot
        self.maxImagesPerItem = maxImagesPerItem
        self.enableVideoFrameCapture = enableVideoFrameCapture
        self.maxFramesPerVideo = maxFramesPerVideo
        self.useAiSelection = useAiSelection
    }

    public static let `default` = SocialDeepDivePolicy()
}

public struct AIConfiguration: Codable, Sendable, Hashable {
    public var providerPreset: AIProviderPreset
    public var baseURL: String
    public var chatModel: String
    public var reasonerModel: String
    public var visionEnabled: Bool
    public var visionBaseURL: String
    public var visionModel: String
    public var deepDiveImageLimit: Int
    public var deepDiveAutoEnabled: Bool

    public init(
        providerPreset: AIProviderPreset = .deepseek,
        baseURL: String = "https://api.deepseek.com",
        chatModel: String = "deepseek-flash",
        reasonerModel: String = "deepseek-flash",
        visionEnabled: Bool = true,
        visionBaseURL: String = "",
        visionModel: String = "",
        deepDiveImageLimit: Int = 4,
        deepDiveAutoEnabled: Bool = true
    ) {
        self.providerPreset = providerPreset
        self.baseURL = baseURL
        self.chatModel = chatModel
        self.reasonerModel = reasonerModel
        self.visionEnabled = visionEnabled
        self.visionBaseURL = visionBaseURL
        self.visionModel = visionModel
        self.deepDiveImageLimit = deepDiveImageLimit
        self.deepDiveAutoEnabled = deepDiveAutoEnabled
    }

    public static let `default` = AIConfiguration()
}

public struct AIRuntimeStatus: Codable, Sendable, Hashable {
    public var deepseekConfigured: Bool
    public var visionConfigured: Bool
    public var sameOriginVisionFallback: Bool
    public var effectiveBaseURL: String
    public var chatModel: String
    public var reasonerModel: String
    public var effectiveVisionBaseURL: String
    public var effectiveVisionModel: String

    public init(
        deepseekConfigured: Bool,
        visionConfigured: Bool,
        sameOriginVisionFallback: Bool,
        effectiveBaseURL: String = "https://api.deepseek.com",
        chatModel: String = "deepseek-flash",
        reasonerModel: String = "deepseek-flash",
        effectiveVisionBaseURL: String = "",
        effectiveVisionModel: String = ""
    ) {
        self.deepseekConfigured = deepseekConfigured
        self.visionConfigured = visionConfigured
        self.sameOriginVisionFallback = sameOriginVisionFallback
        self.effectiveBaseURL = effectiveBaseURL
        self.chatModel = chatModel
        self.reasonerModel = reasonerModel
        self.effectiveVisionBaseURL = effectiveVisionBaseURL
        self.effectiveVisionModel = effectiveVisionModel
    }
}

public enum ConnectionTestTarget: String, Codable, Sendable, Hashable {
    case chat
    case vision
}

public struct ConnectionTestResult: Codable, Sendable, Hashable {
    public var ok: Bool
    public var latencyMs: Int
    public var model: String
    public var message: String
    public var errorCode: String?

    public init(
        ok: Bool,
        latencyMs: Int,
        model: String,
        message: String,
        errorCode: String? = nil
    ) {
        self.ok = ok
        self.latencyMs = latencyMs
        self.model = model
        self.message = message
        self.errorCode = errorCode
    }
}

public struct SocialCollectOptions: Codable, Sendable, Hashable {
    public var includePosts: Bool
    public var includeRecommends: Bool
    public var includeLikes: Bool
    public var includeFavorites: Bool
    public var maxItemsPerSection: Int
    public var enableDeepDive: Bool
    public var maxDeepDiveItems: Int
    public var ownerType: SocialOwnerType

    enum CodingKeys: String, CodingKey {
        case includePosts
        case includeRecommends
        case includeLikes
        case includeFavorites
        case maxItemsPerSection
        case enableDeepDive
        case maxDeepDiveItems
        case ownerType
    }

    public init(
        includePosts: Bool = true,
        includeRecommends: Bool = false,
        includeLikes: Bool = true,
        includeFavorites: Bool = false,
        maxItemsPerSection: Int = 30,
        enableDeepDive: Bool = true,
        maxDeepDiveItems: Int = 4,
        ownerType: SocialOwnerType = .contact
    ) {
        self.includePosts = includePosts
        self.includeRecommends = includeRecommends
        self.includeLikes = includeLikes
        self.includeFavorites = includeFavorites
        self.maxItemsPerSection = maxItemsPerSection
        self.enableDeepDive = enableDeepDive
        self.maxDeepDiveItems = maxDeepDiveItems
        self.ownerType = ownerType
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.includePosts = try container.decodeIfPresent(Bool.self, forKey: .includePosts) ?? true
        self.includeRecommends = try container.decodeIfPresent(Bool.self, forKey: .includeRecommends) ?? false
        self.includeLikes = try container.decodeIfPresent(Bool.self, forKey: .includeLikes) ?? true
        self.includeFavorites = try container.decodeIfPresent(Bool.self, forKey: .includeFavorites) ?? false
        self.maxItemsPerSection = try container.decodeIfPresent(Int.self, forKey: .maxItemsPerSection) ?? 30
        self.enableDeepDive = try container.decodeIfPresent(Bool.self, forKey: .enableDeepDive) ?? true
        self.maxDeepDiveItems = try container.decodeIfPresent(Int.self, forKey: .maxDeepDiveItems) ?? 4
        self.ownerType = try container.decodeIfPresent(SocialOwnerType.self, forKey: .ownerType) ?? .contact
    }

    public static let `default` = SocialCollectOptions()
}

public struct ParsedSocialLink: Codable, Sendable, Hashable {
    public var platform: SocialPlatform
    public var originalInput: String
    public var urlString: String

    public init(platform: SocialPlatform, originalInput: String, urlString: String) {
        self.platform = platform
        self.originalInput = originalInput
        self.urlString = urlString
    }
}

public struct SocialCollectedPayload: Codable, Sendable, Hashable {
    public var platform: SocialPlatform
    public var inputUrl: String
    public var resolvedUrl: String
    public var collectedAt: Int64
    public var profile: SocialProfileInfo
    public var sections: [String: SocialSectionResult]

    public init(
        platform: SocialPlatform,
        inputUrl: String,
        resolvedUrl: String,
        collectedAt: Int64 = .nowUnixMilliseconds(),
        profile: SocialProfileInfo,
        sections: [String: SocialSectionResult] = [:]
    ) {
        self.platform = platform
        self.inputUrl = inputUrl
        self.resolvedUrl = resolvedUrl
        self.collectedAt = collectedAt
        self.profile = profile
        self.sections = sections
    }
}

// MARK: - Backup & Migration Models

public struct BackupManifest: Codable, Sendable, Hashable {
    public var formatVersion: Int
    public var schemaVersion: Int
    public var appVersion: String
    public var appBuild: String?
    public var sourcePlatform: RuntimePlatform
    public var exportedAt: String
    public var includeMediaAssets: Bool
    public var counts: [String: Int]
    public var totalMediaBytes: Int64
    public var mediaCount: Int
    public var databaseSha256: String
    public var mediaChecksums: [String: String]

    public init(
        formatVersion: Int = 1,
        schemaVersion: Int = 4,
        appVersion: String = "0.1.0",
        appBuild: String? = nil,
        sourcePlatform: RuntimePlatform,
        exportedAt: String,
        includeMediaAssets: Bool,
        counts: [String: Int],
        totalMediaBytes: Int64,
        mediaCount: Int,
        databaseSha256: String,
        mediaChecksums: [String: String]
    ) {
        self.formatVersion = formatVersion
        self.schemaVersion = schemaVersion
        self.appVersion = appVersion
        self.appBuild = appBuild
        self.sourcePlatform = sourcePlatform
        self.exportedAt = exportedAt
        self.includeMediaAssets = includeMediaAssets
        self.counts = counts
        self.totalMediaBytes = totalMediaBytes
        self.mediaCount = mediaCount
        self.databaseSha256 = databaseSha256
        self.mediaChecksums = mediaChecksums
    }
}

public struct BackupInspectSummary: Codable, Sendable, Hashable {
    public var valid: Bool
    public var manifest: BackupManifest
    public var errors: [String]
    public var warnings: [String]
    public var existingCounts: [String: Int]

    public init(
        valid: Bool,
        manifest: BackupManifest,
        errors: [String] = [],
        warnings: [String] = [],
        existingCounts: [String: Int] = [:]
    ) {
        self.valid = valid
        self.manifest = manifest
        self.errors = errors
        self.warnings = warnings
        self.existingCounts = existingCounts
    }
}

public struct BackupImportResult: Codable, Sendable, Hashable {
    public var ok: Bool
    public var importedAt: String
    public var mode: String
    public var manifest: BackupManifest
    public var counts: [String: Int]
    public var restoredMediaCount: Int
    public var missingMediaCount: Int
    public var safetyBackupPath: String?
    public var warnings: [String]

    public init(
        ok: Bool,
        importedAt: String,
        mode: String = "replace",
        manifest: BackupManifest,
        counts: [String: Int],
        restoredMediaCount: Int,
        missingMediaCount: Int,
        safetyBackupPath: String? = nil,
        warnings: [String] = []
    ) {
        self.ok = ok
        self.importedAt = importedAt
        self.mode = mode
        self.manifest = manifest
        self.counts = counts
        self.restoredMediaCount = restoredMediaCount
        self.missingMediaCount = missingMediaCount
        self.safetyBackupPath = safetyBackupPath
        self.warnings = warnings
    }
}

// MARK: - Repository Patch & Extension Models (Schema v4 / Agent)

/// 区分“不修改字段”与“显式清空为 nil”的更新包装。
public enum NullablePatch<T: Sendable & Hashable>: Sendable, Hashable {
    case unchanged
    case set(T?)

    public static var clear: NullablePatch<T> { .set(nil) }
}

public enum ProposalDecision: String, Codable, Sendable, Hashable {
    case accepted
    case rejected
}

public struct ContactDeletionImpact: Codable, Sendable, Hashable {
    public var traits: Int
    public var sessions: Int
    public var facts: Int
    public var lessons: Int
    public var proposals: Int
    public var simulations: Int
    public var socialSnapshots: Int

    public var totalCount: Int {
        traits + sessions + facts + lessons + proposals + simulations + socialSnapshots
    }

    public init(
        traits: Int = 0,
        sessions: Int = 0,
        facts: Int = 0,
        lessons: Int = 0,
        proposals: Int = 0,
        simulations: Int = 0,
        socialSnapshots: Int = 0
    ) {
        self.traits = traits
        self.sessions = sessions
        self.facts = facts
        self.lessons = lessons
        self.proposals = proposals
        self.simulations = simulations
        self.socialSnapshots = socialSnapshots
    }
}

public struct CrossContactMemoryFact: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var contactId: String
    public var contactNickname: String
    public var category: MemoryFactCategory
    public var factText: String
    public var importance: Int
    public var isActive: Bool
    public var sourceSessionId: String?
    public var createdAt: Int64

    public init(
        id: String,
        contactId: String,
        contactNickname: String,
        category: MemoryFactCategory,
        factText: String,
        importance: Int = 3,
        isActive: Bool = true,
        sourceSessionId: String? = nil,
        createdAt: Int64 = .nowUnixMilliseconds()
    ) {
        self.id = id
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.category = category
        self.factText = factText
        self.importance = importance
        self.isActive = isActive
        self.sourceSessionId = sourceSessionId
        self.createdAt = createdAt
    }

    public var asMemoryFact: MemoryFactRecord {
        MemoryFactRecord(
            id: id,
            contactId: contactId,
            category: category,
            factText: factText,
            importance: importance,
            isActive: isActive,
            sourceSessionId: sourceSessionId,
            createdAt: createdAt
        )
    }
}

public struct MatchedChatMessage: Identifiable, Codable, Sendable, Hashable {
    public var id: String
    public var sessionId: String
    public var sessionTitle: String?
    public var contactId: String
    public var sender: ChatSender
    public var msgType: ChatMessageType
    public var content: String
    public var quotedContent: String?
    public var seqOrder: Int
    public var sentAtLabel: String?

    public init(
        id: String,
        sessionId: String,
        sessionTitle: String? = nil,
        contactId: String,
        sender: ChatSender,
        msgType: ChatMessageType = .text,
        content: String,
        quotedContent: String? = nil,
        seqOrder: Int,
        sentAtLabel: String? = nil
    ) {
        self.id = id
        self.sessionId = sessionId
        self.sessionTitle = sessionTitle
        self.contactId = contactId
        self.sender = sender
        self.msgType = msgType
        self.content = content
        self.quotedContent = quotedContent
        self.seqOrder = seqOrder
        self.sentAtLabel = sentAtLabel
    }

    public var asChatMessage: ChatMessageRecord {
        ChatMessageRecord(
            id: id,
            sessionId: sessionId,
            contactId: contactId,
            sender: sender,
            msgType: msgType,
            content: content,
            quotedContent: quotedContent,
            seqOrder: seqOrder,
            sentAtLabel: sentAtLabel
        )
    }
}

public struct UiPreferences: Codable, Sendable, Hashable {
    public var debugMode: Bool
    public var lastBackupExportAt: String?

    public init(debugMode: Bool = false, lastBackupExportAt: String? = nil) {
        self.debugMode = debugMode
        self.lastBackupExportAt = lastBackupExportAt
    }

    public static let `default` = UiPreferences()
}

public struct ContactTraitPatch: Sendable, Hashable {
    public var category: TraitCategory?
    public var traitKey: String?
    public var traitValue: String?
    public var confidence: ConfidenceLevel?
    public var status: TraitStatus?
    public var sourceType: TraitSourceType?
    public var evidenceRef: NullablePatch<String>

    public init(
        category: TraitCategory? = nil,
        traitKey: String? = nil,
        traitValue: String? = nil,
        confidence: ConfidenceLevel? = nil,
        status: TraitStatus? = nil,
        sourceType: TraitSourceType? = nil,
        evidenceRef: NullablePatch<String> = .unchanged
    ) {
        self.category = category
        self.traitKey = traitKey
        self.traitValue = traitValue
        self.confidence = confidence
        self.status = status
        self.sourceType = sourceType
        self.evidenceRef = evidenceRef
    }
}

public struct SocialSnapshotTraitDraftInput: Sendable, Hashable {
    public var category: TraitCategory
    public var traitKey: String
    public var traitValue: String
    public var sourceSection: SocialSourceSection
    public var evidenceSnippet: String?
    public var assetIds: [String]?

    public init(
        category: TraitCategory,
        traitKey: String,
        traitValue: String,
        sourceSection: SocialSourceSection,
        evidenceSnippet: String? = nil,
        assetIds: [String]? = nil
    ) {
        self.category = category
        self.traitKey = traitKey
        self.traitValue = traitValue
        self.sourceSection = sourceSection
        self.evidenceSnippet = evidenceSnippet
        self.assetIds = assetIds
    }
}

public struct SocialSnapshotBuildCommitResult: Sendable, Hashable {
    public var snapshot: SocialSnapshotRecord
    public var createdTraits: [ContactTraitRecord]
    public var createdTraitIds: [String]
    public var deletedCount: Int

    public init(
        snapshot: SocialSnapshotRecord,
        createdTraits: [ContactTraitRecord],
        createdTraitIds: [String],
        deletedCount: Int
    ) {
        self.snapshot = snapshot
        self.createdTraits = createdTraits
        self.createdTraitIds = createdTraitIds
        self.deletedCount = deletedCount
    }
}

// MARK: - Compliance & Consent Models (China Mainland Compliance)

public enum ComplianceConstants {
    public static let settingsKey = "compliance_consent"
    public static let currentPrivacyPolicyVersion: Int = 1
    public static let currentAIConsentVersion: Int = 1
    public static let currentSocialCollectNoticeVersion: Int = 1
    public static let currentDesktopCaptureConsentVersion: Int = 1
}

/// 存储在 SQLite `app_settings(key = 'compliance_consent')` 中的合规同意记录。
/// 共用字段与 Web / Android 保持一致，桌面截屏字段为本机记录。此记录不纳入备份或 iCloud 同步白名单。
public struct ComplianceConsentRecord: Codable, Sendable, Equatable {
    public var schemaVersion: Int
    public var policyVersion: Int?
    public var privacyPolicyAcceptedAt: Int64?
    public var privacyPolicyDeclinedAt: Int64?
    public var aiConsentVersion: Int?
    public var aiConsentGrantedAt: Int64?
    public var aiConsentedOrigins: [String]
    public var aiConsentedOriginTimestamps: [String: Int64]?
    public var aiConsentRevokedAt: Int64?
    public var socialCollectNoticeVersion: Int?
    public var socialCollectNoticeAcceptedAt: Int64?
    public var desktopCaptureConsentVersion: Int?
    public var desktopCaptureConsentedAt: Int64?
    public var desktopCaptureRevokedAt: Int64?
    public var updatedAt: Int64

    public init(
        schemaVersion: Int = 1,
        policyVersion: Int? = nil,
        privacyPolicyAcceptedAt: Int64? = nil,
        privacyPolicyDeclinedAt: Int64? = nil,
        aiConsentVersion: Int? = nil,
        aiConsentGrantedAt: Int64? = nil,
        aiConsentedOrigins: [String] = [],
        aiConsentedOriginTimestamps: [String: Int64]? = nil,
        aiConsentRevokedAt: Int64? = nil,
        socialCollectNoticeVersion: Int? = nil,
        socialCollectNoticeAcceptedAt: Int64? = nil,
        desktopCaptureConsentVersion: Int? = nil,
        desktopCaptureConsentedAt: Int64? = nil,
        desktopCaptureRevokedAt: Int64? = nil,
        updatedAt: Int64 = 0
    ) {
        self.schemaVersion = schemaVersion
        self.policyVersion = policyVersion
        self.privacyPolicyAcceptedAt = privacyPolicyAcceptedAt
        self.privacyPolicyDeclinedAt = privacyPolicyDeclinedAt
        self.aiConsentVersion = aiConsentVersion
        self.aiConsentGrantedAt = aiConsentGrantedAt
        self.aiConsentedOrigins = aiConsentedOrigins
        self.aiConsentedOriginTimestamps = aiConsentedOriginTimestamps
        self.aiConsentRevokedAt = aiConsentRevokedAt
        self.socialCollectNoticeVersion = socialCollectNoticeVersion
        self.socialCollectNoticeAcceptedAt = socialCollectNoticeAcceptedAt
        self.desktopCaptureConsentVersion = desktopCaptureConsentVersion
        self.desktopCaptureConsentedAt = desktopCaptureConsentedAt
        self.desktopCaptureRevokedAt = desktopCaptureRevokedAt
        self.updatedAt = updatedAt
    }

    enum CodingKeys: String, CodingKey {
        case schemaVersion
        case policyVersion
        case privacyPolicyAcceptedAt
        case privacyPolicyDeclinedAt
        case aiConsentVersion
        case aiConsentGrantedAt
        case aiConsentedOrigins
        case aiConsentedOriginTimestamps
        case aiConsentRevokedAt
        case socialCollectNoticeVersion
        case socialCollectNoticeAcceptedAt
        case desktopCaptureConsentVersion
        case desktopCaptureConsentedAt
        case desktopCaptureRevokedAt
        case updatedAt
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.schemaVersion = try container.decodeIfPresent(Int.self, forKey: .schemaVersion) ?? 1
        self.policyVersion = try container.decodeIfPresent(Int.self, forKey: .policyVersion)
        self.privacyPolicyAcceptedAt = try container.decodeIfPresent(Int64.self, forKey: .privacyPolicyAcceptedAt)
        self.privacyPolicyDeclinedAt = try container.decodeIfPresent(Int64.self, forKey: .privacyPolicyDeclinedAt)
        self.aiConsentVersion = try container.decodeIfPresent(Int.self, forKey: .aiConsentVersion)
        self.aiConsentGrantedAt = try container.decodeIfPresent(Int64.self, forKey: .aiConsentGrantedAt)
        self.aiConsentedOrigins = try container.decodeIfPresent([String].self, forKey: .aiConsentedOrigins) ?? []
        self.aiConsentedOriginTimestamps = try container.decodeIfPresent([String: Int64].self, forKey: .aiConsentedOriginTimestamps)
        self.aiConsentRevokedAt = try container.decodeIfPresent(Int64.self, forKey: .aiConsentRevokedAt)
        self.socialCollectNoticeVersion = try container.decodeIfPresent(Int.self, forKey: .socialCollectNoticeVersion)
        self.socialCollectNoticeAcceptedAt = try container.decodeIfPresent(Int64.self, forKey: .socialCollectNoticeAcceptedAt)
        self.desktopCaptureConsentVersion = try container.decodeIfPresent(Int.self, forKey: .desktopCaptureConsentVersion)
        self.desktopCaptureConsentedAt = try container.decodeIfPresent(Int64.self, forKey: .desktopCaptureConsentedAt)
        self.desktopCaptureRevokedAt = try container.decodeIfPresent(Int64.self, forKey: .desktopCaptureRevokedAt)
        self.updatedAt = try container.decodeIfPresent(Int64.self, forKey: .updatedAt) ?? 0
    }

    public static let empty = ComplianceConsentRecord()

    public var isPrivacyPolicyAccepted: Bool {
        guard let version = policyVersion,
              version >= ComplianceConstants.currentPrivacyPolicyVersion,
              let acceptedAt = privacyPolicyAcceptedAt else {
            return false
        }
        if let declinedAt = privacyPolicyDeclinedAt, declinedAt >= acceptedAt {
            return false
        }
        return true
    }

    public var isPrivacyPolicyDeclined: Bool {
        guard let declinedAt = privacyPolicyDeclinedAt else {
            return false
        }
        if let acceptedAt = privacyPolicyAcceptedAt, acceptedAt > declinedAt {
            return false
        }
        return true
    }

    public var isSocialCollectNoticeAccepted: Bool {
        guard let version = socialCollectNoticeVersion,
              version >= ComplianceConstants.currentSocialCollectNoticeVersion,
              socialCollectNoticeAcceptedAt != nil else {
            return false
        }
        return true
    }

    public var isDesktopCaptureConsented: Bool {
        isPrivacyPolicyAccepted
            && desktopCaptureConsentVersion == ComplianceConstants.currentDesktopCaptureConsentVersion
            && desktopCaptureConsentedAt != nil
    }
}

public enum AIRequestPurpose: Sendable, Equatable {
    case userContent
    case connectivityProbe
}

public enum AIConsentMissingReason: String, Codable, Sendable {
    case neverGranted = "never_granted"
    case versionOutdated = "version_outdated"
    case newOrigin = "new_origin"
    case revoked = "revoked"
}

public enum AIConsentEndpointRole: String, Codable, Sendable {
    case chat
    case vision
}

public struct AIConsentEndpointInfo: Codable, Sendable, Equatable, Identifiable {
    public var id: String { origin }
    public var origin: String
    public var roles: [AIConsentEndpointRole]
    public var models: [String]
    public var providerLabel: String
    public var isDefaultOfficial: Bool
    public var isLocalOrLan: Bool
    public var crossBorderRisk: Bool

    public init(
        origin: String,
        roles: [AIConsentEndpointRole],
        models: [String],
        providerLabel: String,
        isDefaultOfficial: Bool,
        isLocalOrLan: Bool,
        crossBorderRisk: Bool
    ) {
        self.origin = origin
        self.roles = roles
        self.models = models
        self.providerLabel = providerLabel
        self.isDefaultOfficial = isDefaultOfficial
        self.isLocalOrLan = isLocalOrLan
        self.crossBorderRisk = crossBorderRisk
    }
}

public struct AIConsentPromptContext: Identifiable, Equatable, Sendable {
    public let id: UUID
    public var reason: AIConsentMissingReason
    public var missingOrigins: [String]
    public var endpoints: [AIConsentEndpointInfo]

    public init(
        id: UUID = UUID(),
        reason: AIConsentMissingReason,
        missingOrigins: [String],
        endpoints: [AIConsentEndpointInfo]
    ) {
        self.id = id
        self.reason = reason
        self.missingOrigins = missingOrigins
        self.endpoints = endpoints
    }
}

public struct PrivacyPolicyGateContext: Identifiable, Equatable, Sendable {
    public let id: UUID
    public var requiredVersion: Int
    public var isTriggeredByAction: Bool

    public init(
        id: UUID = UUID(),
        requiredVersion: Int = ComplianceConstants.currentPrivacyPolicyVersion,
        isTriggeredByAction: Bool
    ) {
        self.id = id
        self.requiredVersion = requiredVersion
        self.isTriggeredByAction = isTriggeredByAction
    }
}
