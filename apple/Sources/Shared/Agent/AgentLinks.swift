import Foundation

// MARK: - Link Validation Whitelist & Result

public struct LinkValidationWhitelist: Sendable {
    public var validContactIds: Set<String>
    public var validSimulationIds: Set<String>
    public var deletedContactIds: Set<String>

    public init(
        validContactIds: Set<String> = [],
        validSimulationIds: Set<String> = [],
        deletedContactIds: Set<String> = []
    ) {
        self.validContactIds = validContactIds
        self.validSimulationIds = validSimulationIds
        self.deletedContactIds = deletedContactIds
    }
}

public struct SanitizedMarkdownResult: Sendable {
    public var sanitizedMarkdown: String
    public var extractedLinks: [AgentActionLink]

    public init(sanitizedMarkdown: String, extractedLinks: [AgentActionLink]) {
        self.sanitizedMarkdown = sanitizedMarkdown
        self.extractedLinks = extractedLinks
    }
}

// MARK: - Canonical `seecue://` Deep-Link Builder, Parser & Sanitizer

/// 100% 对齐 `src/lib/agent/links.ts`：纯函数、零 UI/DB 依赖。
public enum AgentLinks {
    private static let validRelationTabs: Set<String> = ["profile", "memory", "history"]
    private static let validSimulationModes: Set<String> = ["coach", "sandbox", "postmortem"]
    private static let validAboutTabs: Set<String> = ["about", "privacy", "terms"]

    private static let dangerousSchemeRegex: NSRegularExpression = {
        try! NSRegularExpression(pattern: "^(?:javascript|data|vbscript|file):", options: [.caseInsensitive])
    }()

    private static let markdownLinkRegex: NSRegularExpression = {
        try! NSRegularExpression(pattern: "\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)", options: [])
    }()

    private static let pathSegmentAllowedCharacters: CharacterSet = {
        var set = CharacterSet.alphanumerics
        set.insert(charactersIn: "-._~")
        return set
    }()

    public static func normalizeSettingsAlias(_ raw: String?) -> String {
        let lower = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        switch lower {
        case "ai", "deepseek", "vision":
            return "ai"
        case "collector", "social", "browser":
            return "collector"
        case "data", "backup", "migration":
            return "data"
        case "advanced", "app", "storage":
            return "advanced"
        default:
            return "ai"
        }
    }

    public static func buildSeeCueHref(_ target: AgentActionLinkTarget) -> String {
        switch target {
        case .agent(let conversationId):
            if let conversationId, !conversationId.isEmpty {
                return "seecue://agent/\(encodePathSegment(conversationId))"
            }
            return "seecue://agent"

        case .cue(let cueMode):
            if let cueMode {
                return "seecue://cue?mode=\(encodeQueryValue(cueMode.rawValue))"
            }
            return "seecue://cue"

        case .selfProfile:
            return "seecue://self"

        case .contact(
            let contactId,
            let openRelationDrawer,
            let relationTab,
            let simulationId,
            let openProposals,
            let cueMode,
            let openSocialCollector
        ):
            var path = "seecue://contact/\(encodePathSegment(contactId))"
            if let simulationId, !simulationId.isEmpty {
                path += "/sim/\(encodePathSegment(simulationId))"
            } else if let relationTab, validRelationTabs.contains(relationTab) {
                path += "/\(relationTab)"
            }

            var queryParts: [String] = []
            if openRelationDrawer == true && (relationTab == nil || !validRelationTabs.contains(relationTab!)) {
                queryParts.append("drawer=1")
            }
            if openProposals == true {
                queryParts.append("proposals=1")
            }
            if let cueMode {
                queryParts.append("mode=\(cueMode.rawValue)")
            }
            if openSocialCollector == true {
                queryParts.append("collector=1")
            }

            return queryParts.isEmpty ? path : "\(path)?\(queryParts.joined(separator: "&"))"

        case .settings(let settingsSection):
            let section = normalizeSettingsAlias(settingsSection)
            return "seecue://settings/\(section)"

        case .guide(let guideSection):
            if let guideSection, !guideSection.isEmpty {
                return "seecue://guide/\(encodePathSegment(guideSection))"
            }
            return "seecue://guide"

        case .about(let aboutTab):
            if let aboutTab, validAboutTabs.contains(aboutTab) {
                return "seecue://about/\(aboutTab)"
            }
            return "seecue://about"

        case .unknown(let view, _):
            return "seecue://\(encodePathSegment(view))"
        }
    }

    public static func parseSeeCueHref(_ href: String) -> AgentActionLinkTarget? {
        let trimmed = href.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.lowercased().hasPrefix("seecue://") else {
            return nil
        }
        guard let components = URLComponents(string: trimmed),
              components.scheme?.lowercased() == "seecue" else {
            return nil
        }

        let host = (components.host ?? "").lowercased()
        let segments = components.percentEncodedPath
            .split(separator: "/")
            .map { String($0).trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .compactMap { $0.removingPercentEncoding?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        func queryValue(_ name: String) -> String? {
            components.queryItems?.first(where: { $0.name == name })?.value
        }

        switch host {
        case "agent", "ask":
            let conversationId = segments.first ?? queryValue("id")?.trimmingCharacters(in: .whitespacesAndNewlines)
            let cleaned = conversationId.flatMap { $0.isEmpty ? nil : $0 }
            return .agent(conversationId: cleaned)

        case "cue":
            let modeRaw = (queryValue("mode") ?? segments.first ?? "").lowercased()
            let cueMode: SimulationMode?
            if modeRaw == "coach" {
                cueMode = .coach
            } else if modeRaw == "sandbox" {
                cueMode = .sandbox
            } else {
                cueMode = nil
            }
            return .cue(cueMode: cueMode)

        case "self":
            return .selfProfile

        case "contact":
            let contactId = (segments.first ?? queryValue("id") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !contactId.isEmpty else { return nil }

            var relationTab: String?
            var simulationId: String?
            var openRelationDrawer = queryValue("drawer") == "1"

            let seg1 = segments.count > 1 ? segments[1].lowercased() : nil
            if seg1 == "sim", segments.count > 2 {
                simulationId = segments[2]
                if openRelationDrawer {
                    relationTab = "history"
                }
            } else if let seg1, validRelationTabs.contains(seg1) {
                relationTab = seg1
                openRelationDrawer = true
            }

            let tabParam = (queryValue("tab") ?? "").lowercased()
            if relationTab == nil && validRelationTabs.contains(tabParam) {
                relationTab = tabParam
                openRelationDrawer = true
            }

            if simulationId == nil, let simParam = queryValue("sim")?.trimmingCharacters(in: .whitespacesAndNewlines), !simParam.isEmpty {
                simulationId = simParam
            }

            let proposalsRaw = (queryValue("proposals") ?? "").lowercased()
            let openProposals: Bool? = (proposalsRaw == "1" || proposalsRaw == "true") ? true : nil

            let modeParam = (queryValue("mode") ?? "").lowercased()
            let cueMode: SimulationMode? = validSimulationModes.contains(modeParam)
                ? SimulationMode(rawValue: modeParam)
                : nil

            let collectorRaw = (queryValue("collector") ?? "").lowercased()
            let openSocialCollector: Bool? = (collectorRaw == "1" || collectorRaw == "true") ? true : nil

            return .contact(
                contactId: contactId,
                openRelationDrawer: openRelationDrawer ? true : nil,
                relationTab: relationTab,
                simulationId: simulationId,
                openProposals: openProposals,
                cueMode: cueMode,
                openSocialCollector: openSocialCollector
            )

        case "settings":
            let rawSection = segments.first ?? queryValue("section") ?? "ai"
            return .settings(settingsSection: normalizeSettingsAlias(rawSection))

        case "guide":
            let guideSection = (segments.first ?? queryValue("section"))?.trimmingCharacters(in: .whitespacesAndNewlines)
            return .guide(guideSection: guideSection.flatMap { $0.isEmpty ? nil : $0 })

        case "about":
            let tabRaw = (segments.first ?? queryValue("tab") ?? "").lowercased()
            let aboutTab = validAboutTabs.contains(tabRaw) ? tabRaw : nil
            return .about(aboutTab: aboutTab)

        default:
            return nil
        }
    }

    public static func defaultIconKind(for target: AgentActionLinkTarget) -> AgentActionLinkIconKind {
        switch target {
        case .selfProfile:
            return .selfProfile
        case .cue, .agent:
            return .cue
        case .guide:
            return .guide
        case .about:
            return .about
        case .settings(let section):
            switch normalizeSettingsAlias(section) {
            case "collector": return .settingsCollector
            case "data": return .settingsData
            case "advanced": return .settingsAdvanced
            default: return .settingsAI
            }
        case .contact(_, _, let relationTab, _, _, _, _):
            switch relationTab {
            case "profile": return .profile
            case "memory": return .memory
            case "history": return .history
            default: return .contact
            }
        case .unknown:
            return .contact
        }
    }

    public static func createActionLink(
        id: String? = nil,
        label: String,
        target: AgentActionLinkTarget,
        iconKind: AgentActionLinkIconKind? = nil,
        contactId: String? = nil,
        contactNickname: String? = nil
    ) -> AgentActionLink {
        let resolvedContactId: String?
        if let contactId, !contactId.isEmpty {
            resolvedContactId = contactId
        } else if case .contact(let cid, _, _, _, _, _, _) = target {
            resolvedContactId = cid
        } else {
            resolvedContactId = nil
        }
        let trimmedLabel = label.trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedId = (id?.isEmpty == false)
            ? id!
            : "lnk_\(UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "").prefix(16))"
        let trimmedNick = contactNickname?.trimmingCharacters(in: .whitespacesAndNewlines)
        return AgentActionLink(
            id: resolvedId,
            label: trimmedLabel.isEmpty ? "查看详情" : trimmedLabel,
            href: buildSeeCueHref(target),
            iconKind: iconKind ?? defaultIconKind(for: target),
            contactId: resolvedContactId,
            contactNickname: (trimmedNick?.isEmpty == false) ? trimmedNick : nil,
            target: target
        )
    }

    public static func isActionLinkValid(
        _ link: AgentActionLink,
        whitelist: LinkValidationWhitelist
    ) -> Bool {
        if let cid = link.contactId, whitelist.deletedContactIds.contains(cid) {
            return false
        }
        if case .contact(let cid, _, _, let simulationId, _, _, _) = link.target {
            if whitelist.deletedContactIds.contains(cid) {
                return false
            }
            if !whitelist.validContactIds.contains(cid) {
                return false
            }
            if let simulationId, !simulationId.isEmpty,
               !whitelist.validSimulationIds.contains(simulationId) {
                return false
            }
        }
        return true
    }

    public static func sanitizeMarkdownAndResolveLinks(
        _ markdown: String,
        whitelist: LinkValidationWhitelist
    ) -> SanitizedMarkdownResult {
        let nsString = markdown as NSString
        let fullRange = NSRange(location: 0, length: nsString.length)
        let matches = markdownLinkRegex.matches(in: markdown, options: [], range: fullRange)

        guard !matches.isEmpty else {
            return SanitizedMarkdownResult(sanitizedMarkdown: markdown, extractedLinks: [])
        }

        // Collect extracted links in forward reading order
        var extractedLinks: [AgentActionLink] = []
        var seenHrefs = Set<String>()
        var replacements: [(range: NSRange, text: String)] = []
        replacements.reserveCapacity(matches.count)

        for match in matches {
            let fullMatch = nsString.substring(with: match.range)
            let rawLabel = nsString.substring(with: match.range(at: 1))
            let rawHref = nsString.substring(with: match.range(at: 2))
            let label = rawLabel.trimmingCharacters(in: .whitespacesAndNewlines)
            let href = rawHref.trimmingCharacters(in: .whitespacesAndNewlines)
            let hrefNSRange = NSRange(location: 0, length: (href as NSString).length)

            // Block dangerous schemes unconditionally
            if dangerousSchemeRegex.firstMatch(in: href, options: [], range: hrefNSRange) != nil {
                replacements.append((match.range, label))
                continue
            }

            if href.lowercased().hasPrefix("seecue://") {
                guard let target = parseSeeCueHref(href) else {
                    replacements.append((match.range, label))
                    continue
                }
                if case .contact(let cid, _, _, let simulationId, _, _, _) = target {
                    if whitelist.deletedContactIds.contains(cid) || !whitelist.validContactIds.contains(cid) {
                        replacements.append((match.range, label))
                        continue
                    }
                    if let simulationId, !simulationId.isEmpty,
                       !whitelist.validSimulationIds.contains(simulationId) {
                        replacements.append((match.range, label))
                        continue
                    }
                }

                let canonicalHref = buildSeeCueHref(target)
                if seenHrefs.insert(canonicalHref).inserted {
                    extractedLinks.append(createActionLink(label: label, target: target))
                }
                replacements.append((match.range, "[\(label)](\(canonicalHref))"))
                continue
            }

            let lowerHref = href.lowercased()
            if lowerHref.hasPrefix("http://")
                || lowerHref.hasPrefix("https://")
                || href.hasPrefix("#")
                || href.hasPrefix("/") {
                replacements.append((match.range, fullMatch))
            } else {
                replacements.append((match.range, label))
            }
        }

        let mutable = NSMutableString(string: markdown)
        for replacement in replacements.reversed() {
            mutable.replaceCharacters(in: replacement.range, with: replacement.text)
        }

        return SanitizedMarkdownResult(
            sanitizedMarkdown: mutable as String,
            extractedLinks: extractedLinks
        )
    }

    public static func dedupeActionLinks(
        _ links: [AgentActionLink],
        artifacts: [AgentArtifact],
        deletedContactIds: Set<String>? = nil,
        maxCount: Int = 3
    ) -> [AgentActionLink] {
        guard maxCount > 0 else { return [] }
        var artifactHrefs = Set<String>()
        for artifact in artifacts {
            if let href = artifact.link?.href, !href.isEmpty {
                artifactHrefs.insert(href)
            }
        }

        var out: [AgentActionLink] = []
        var seen = Set<String>()

        for link in links {
            guard !link.href.isEmpty else { continue }
            if let deletedContactIds {
                if let cid = link.contactId, deletedContactIds.contains(cid) {
                    continue
                }
                if case .contact(let cid, _, _, _, _, _, _) = link.target,
                   deletedContactIds.contains(cid) {
                    continue
                }
            }
            if artifactHrefs.contains(link.href) { continue }
            if !seen.insert(link.href).inserted { continue }
            out.append(link)
            if out.count >= maxCount { break }
        }

        return out
    }

    // MARK: - URL Encoding Helpers

    private static func encodePathSegment(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: pathSegmentAllowedCharacters) ?? value
    }

    private static func encodeQueryValue(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: pathSegmentAllowedCharacters) ?? value
    }
}
