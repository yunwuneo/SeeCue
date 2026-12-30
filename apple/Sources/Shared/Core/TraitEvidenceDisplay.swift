import Foundation

/// 经清洗、可直接安全渲染给用户的印象「来源依据」视图模型。
/// 保证绝不包含原始 JSON、内部实体 ID 或未校验平台名。
public struct ParsedTraitEvidence: Sendable, Equatable {
    public let platform: SocialPlatform?
    public let sourceSection: String?
    public let sourceOriginText: String?
    public let snippet: String?
    public let assetIds: [String]
    public let snapshotId: String?
    public let sessionId: String?
    public let linkedSnapshot: SocialSnapshotRecord?
    public let isDouyinRecommend: Bool

    public init(
        platform: SocialPlatform? = nil,
        sourceSection: String? = nil,
        sourceOriginText: String? = nil,
        snippet: String? = nil,
        assetIds: [String] = [],
        snapshotId: String? = nil,
        sessionId: String? = nil,
        linkedSnapshot: SocialSnapshotRecord? = nil,
        isDouyinRecommend: Bool = false
    ) {
        self.platform = platform
        self.sourceSection = sourceSection
        self.sourceOriginText = sourceOriginText
        self.snippet = snippet
        self.assetIds = assetIds
        self.snapshotId = snapshotId
        self.sessionId = sessionId
        self.linkedSnapshot = linkedSnapshot
        self.isDouyinRecommend = isDouyinRecommend
    }
}

/// 跨模块共用的 `evidenceRef` 与纯文本片段安全解析器。
/// 严格防御脏 JSON、双重序列化 JSON、数组 JSON 与内部实体 ID 直接暴露给用户。
public enum TraitEvidenceDisplay {
    private static let internalIdPattern = #"^(?:ct|tr|pr|cs|cm|mf|el|sim|snap|ma|ss|smp|ac|amsg|sjob)_[a-z0-9_-]{6,}$"#
    private static let uuidPattern = #"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"#
    private static let jsonKeyDumpMarkers: [String] = [
        "\"snapshotId\":",
        "\"sessionId\":",
        "\"assetIds\":",
        "\"sourceSection\":",
        "\"platform\":",
    ]
    private static let traceErrorJSONKeyPattern = #""(?:code|error|message|detail|issues|path|type)"\s*:"#
    private static let maxAssetIds = 6

    /// 判断字符串移除首尾空白与 BOM 后是否呈现 JSON 结构（含双重 JSON 字符串）。
    public static func looksLikeJSON(_ raw: String) -> Bool {
        let s = stripBOMAndTrim(raw)
        guard !s.isEmpty else { return false }
        if s.hasPrefix("{") || s.hasPrefix("[") {
            return true
        }
        if s.hasPrefix("\""),
           let data = s.data(using: .utf8),
           let decoded = try? JSONDecoder().decode(String.self, from: data) {
            let inner = stripBOMAndTrim(decoded)
            return inner.hasPrefix("{") || inner.hasPrefix("[")
        }
        return false
    }

    /// 清洗可读摘录文本：过滤 JSON 块、内部键转储与纯内部实体 ID。
    public static func sanitizeReadableSnippet(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let s = stripBOMAndTrim(raw)
        guard !s.isEmpty else { return nil }

        if s.hasPrefix("{") || s.hasPrefix("[") {
            return nil
        }
        if looksLikeJSON(s) {
            return nil
        }
        for marker in jsonKeyDumpMarkers where s.contains(marker) {
            return nil
        }
        if matchesRegex(s, pattern: internalIdPattern) || matchesRegex(s, pattern: uuidPattern) {
            return nil
        }
        return s
    }

    /// 将 `trait.evidenceRef` 解析为可安全展示的 `ParsedTraitEvidence`；无可读信息或为脏 JSON 时返回 `nil`。
    public static func parse(
        evidenceRef: String?,
        snapshots: [SocialSnapshotRecord] = []
    ) -> ParsedTraitEvidence? {
        guard let evidenceRef else { return nil }
        let trimmed = stripBOMAndTrim(evidenceRef)
        guard !trimmed.isEmpty else { return nil }

        if looksLikeJSON(trimmed) {
            guard let object = decodePlainObject(from: trimmed) else {
                return nil
            }

            let rawPlatform = (object["platform"] as? String)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .lowercased()
            let platform: SocialPlatform? = {
                switch rawPlatform {
                case "douyin": return .douyin
                case "xiaohongshu": return .xiaohongshu
                case "weibo": return .weibo
                default: return nil
                }
            }()

            let rawSection = (object["sourceSection"] as? String)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .lowercased()
            let sectionLabel = rawSection.flatMap { mapSectionLabel(section: $0, platform: platform) }

            let snippet = sanitizeReadableSnippet(object["snippet"] as? String)

            var assetIds: [String] = []
            if let rawAssets = object["assetIds"] as? [Any] {
                for item in rawAssets {
                    guard let id = item as? String else { continue }
                    let cleanedId = id.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !cleanedId.isEmpty && !assetIds.contains(cleanedId) {
                        assetIds.append(cleanedId)
                        if assetIds.count >= maxAssetIds { break }
                    }
                }
            }

            let snapshotId = nonEmptyString(object["snapshotId"])
            let sessionId = nonEmptyString(object["sessionId"])
            let linkedSnapshot = snapshotId.flatMap { id in
                snapshots.first { $0.id == id }
            }

            let sourceOriginText: String? = {
                if let platform, let sectionLabel {
                    return "\(platform.displayName) · \(sectionLabel)"
                }
                if let platform {
                    return platform.displayName
                }
                if let sectionLabel {
                    return sectionLabel
                }
                if sessionId != nil && snippet != nil {
                    return "聊天记录"
                }
                return nil
            }()

            let hasDisplayable = sourceOriginText != nil
                || snippet != nil
                || !assetIds.isEmpty
                || linkedSnapshot != nil
            guard hasDisplayable else {
                return nil
            }

            return ParsedTraitEvidence(
                platform: platform,
                sourceSection: sectionLabel,
                sourceOriginText: sourceOriginText,
                snippet: snippet,
                assetIds: assetIds,
                snapshotId: snapshotId,
                sessionId: sessionId,
                linkedSnapshot: linkedSnapshot,
                isDouyinRecommend: platform == .douyin && rawSection == "recommends"
            )
        }

        // 纯文本形态（如用户手动填写的备注）
        guard let cleanSnippet = sanitizeReadableSnippet(trimmed) else {
            return nil
        }
        return ParsedTraitEvidence(
            snippet: cleanSnippet
        )
    }

    /// 针对 Agent 工具进度等 `detail` 文本的兜底清洗：看起来像 JSON 时降级为友好中文提示。
    public static func sanitizeTraceDetail(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let trimmed = stripBOMAndTrim(raw)
        guard !trimmed.isEmpty else { return nil }
        if looksLikeJSON(trimmed)
            || jsonKeyDumpMarkers.contains(where: { trimmed.contains($0) })
            || matchesRegex(trimmed, pattern: traceErrorJSONKeyPattern) {
            return "处理未完成，请重试"
        }
        return trimmed
    }

    // MARK: - Helpers

    private static func mapSectionLabel(section: String, platform: SocialPlatform?) -> String? {
        switch section {
        case "posts":
            switch platform {
            case .douyin: return "作品"
            case .xiaohongshu: return "笔记"
            case .weibo: return "微博"
            default: return "动态"
            }
        case "recommends":
            return "推荐"
        case "likes":
            switch platform {
            case .xiaohongshu: return "赞过"
            case .weibo: return "赞"
            default: return "喜欢"
            }
        case "favorites":
            return "收藏"
        case "profile":
            return "主页资料"
        case "mixed":
            return "综合主页"
        case "manual":
            return "手动补充"
        default:
            return nil
        }
    }

    private static func stripBOMAndTrim(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        while s.hasPrefix("\u{FEFF}") {
            s.removeFirst()
        }
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func decodePlainObject(from raw: String) -> [String: Any]? {
        var current = raw
        for _ in 0..<2 {
            let trimmed = stripBOMAndTrim(current)
            guard let data = trimmed.data(using: .utf8),
                  let parsed = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) else {
                return nil
            }
            if let dict = parsed as? [String: Any] {
                return dict
            }
            if let str = parsed as? String {
                current = str
                continue
            }
            return nil
        }
        return nil
    }

    private static func nonEmptyString(_ raw: Any?) -> String? {
        guard let str = raw as? String else { return nil }
        let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    private static func matchesRegex(_ text: String, pattern: String) -> Bool {
        text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
    }
}
