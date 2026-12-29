import SwiftUI

// MARK: - Markdown Block AST

private enum AgentMarkdownBlock: Identifiable {
    case heading(id: Int, level: Int, text: AttributedString)
    case paragraph(id: Int, text: AttributedString)
    case bullet(id: Int, items: [AttributedString])
    case ordered(id: Int, start: Int, items: [AttributedString])
    case quote(id: Int, text: AttributedString)
    case code(id: Int, language: String?, text: String)
    case linkChip(id: Int, label: String, url: URL)
    case divider(id: Int)

    var id: Int {
        switch self {
        case .heading(let id, _, _),
             .paragraph(let id, _),
             .bullet(let id, _),
             .ordered(let id, _, _),
             .quote(let id, _),
             .code(let id, _, _),
             .linkChip(let id, _, _),
             .divider(let id):
            return id
        }
    }
}

// MARK: - AgentMarkdownView

/// 轻量级块级 + 行内 Markdown 渲染视图。
/// 支持标题、列表、引用、代码围栏（流式未闭合安全）、加粗/斜体/行内代码/链接，
/// 并拦截 `seecue://` 走站内路由，拒绝其他未知 scheme。
public struct AgentMarkdownView: View {
    public let markdown: String
    public var isStreaming: Bool
    public let onOpenSeeCueLink: (URL) -> Void

    @State private var blocks: [AgentMarkdownBlock] = []
    @State private var lastParsedAt: Date = .distantPast
    @State private var pendingThrottleTask: Task<Void, Never>?
    @State private var copyFeedback = CueCopyFeedback()

    public init(
        markdown: String,
        isStreaming: Bool = false,
        onOpenSeeCueLink: @escaping (URL) -> Void
    ) {
        self.markdown = markdown
        self.isStreaming = isStreaming
        self.onOpenSeeCueLink = onOpenSeeCueLink
        _blocks = State(initialValue: Self.parseBlocks(markdown))
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(blocks) { block in
                blockView(block)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .environment(\.openURL, OpenURLAction { url in
            guard let scheme = url.scheme?.lowercased() else {
                return .discarded
            }
            if scheme == "seecue" {
                onOpenSeeCueLink(url)
                return .handled
            }
            if scheme == "https" || scheme == "http" {
                return .systemAction
            }
            return .discarded
        })
        .onChange(of: markdown) { _, newValue in
            scheduleParse(newValue)
        }
        .onChange(of: isStreaming) { _, streaming in
            if !streaming {
                pendingThrottleTask?.cancel()
                blocks = Self.parseBlocks(markdown)
                lastParsedAt = Date()
            }
        }
        .onDisappear {
            pendingThrottleTask?.cancel()
        }
    }

    private func scheduleParse(_ text: String) {
        if !isStreaming {
            pendingThrottleTask?.cancel()
            blocks = Self.parseBlocks(text)
            lastParsedAt = Date()
            return
        }

        let elapsed = Date().timeIntervalSince(lastParsedAt)
        if elapsed >= 0.08 {
            pendingThrottleTask?.cancel()
            blocks = Self.parseBlocks(text)
            lastParsedAt = Date()
            return
        }

        pendingThrottleTask?.cancel()
        let remainingMs = max(10, Int((0.08 - elapsed) * 1000))
        pendingThrottleTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(remainingMs))
            guard !Task.isCancelled else { return }
            self.blocks = Self.parseBlocks(self.markdown)
            self.lastParsedAt = Date()
        }
    }

    @ViewBuilder
    private func blockView(_ block: AgentMarkdownBlock) -> some View {
        switch block {
        case .heading(_, let level, let text):
            Text(text)
                .font(headingFont(for: level))
                .foregroundStyle(SeeCueColor.fg)
                .textSelection(.enabled)
                .padding(.top, 12)
                .padding(.bottom, 4)

        case .paragraph(_, let text):
            Text(text)
                .font(.body)
                .foregroundStyle(SeeCueColor.fg)
                .lineSpacing(5)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)

        case .bullet(_, let items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Circle()
                            .fill(SeeCueColor.fgSubtle)
                            .frame(width: 5, height: 5)
                            .alignmentGuide(.firstTextBaseline) { d in d[VerticalAlignment.center] + 3 }
                        Text(item)
                            .font(.body)
                            .foregroundStyle(SeeCueColor.fg)
                            .lineSpacing(4)
                            .textSelection(.enabled)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .padding(.leading, 2)

        case .ordered(_, let start, let items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { idx, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("\(start + idx).")
                            .font(.body.monospacedDigit())
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .frame(width: 22, alignment: .trailing)
                        Text(item)
                            .font(.body)
                            .foregroundStyle(SeeCueColor.fg)
                            .lineSpacing(4)
                            .textSelection(.enabled)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }

        case .quote(_, let text):
            HStack(alignment: .top, spacing: 10) {
                Rectangle()
                    .fill(SeeCueColor.accentBorder)
                    .frame(width: 2)
                Text(text)
                    .font(.subheadline)
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .lineSpacing(4)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, 2)

        case .code(let id, let language, let code):
            let copyKey = "code-\(id)"
            let isCopied = copyFeedback.isCopied(copyKey)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    Text((language?.isEmpty == false ? language! : "内容"))
                        .font(.caption2)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                    Spacer()
                    Button {
                        copyFeedback.copy(key: copyKey, messages: [code])
                    } label: {
                        Image(systemName: isCopied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 11, weight: isCopied ? .bold : .regular))
                            .foregroundStyle(isCopied ? SeeCueColor.success : SeeCueColor.fgMuted)
                            .frame(width: 24, height: 24)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("复制内容")
                }
                .padding(.horizontal, 10)
                .padding(.top, 6)

                ScrollView(.horizontal, showsIndicators: false) {
                    Text(code)
                        .font(.system(.footnote, design: .monospaced))
                        .foregroundStyle(SeeCueColor.fg)
                        .textSelection(.enabled)
                        .padding(.horizontal, 12)
                        .padding(.bottom, 10)
                        .padding(.top, 4)
                }
            }
            .background(
                SeeCueColor.surface,
                in: RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous)
                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
            )

        case .linkChip(_, let label, let url):
            let target = AgentLinks.parseSeeCueHref(url.absoluteString)
            let iconKind = target.map { AgentLinks.defaultIconKind(for: $0) } ?? .contact
            let contactId: String? = {
                if case .contact(let cid, _, _, _, _, _, _) = target { return cid }
                return nil
            }()
            SmartActionLinkChip(
                label: label,
                iconKind: iconKind,
                contactId: contactId,
                contactNickname: contactId != nil ? label : nil
            ) {
                onOpenSeeCueLink(url)
            }

        case .divider:
            HairlineDivider()
                .padding(.vertical, 8)
        }
    }

    private func headingFont(for level: Int) -> Font {
        switch level {
        case 1: return .headline
        case 2: return .subheadline.weight(.semibold)
        default: return .subheadline.weight(.medium)
        }
    }

    // MARK: - Block Parser

    private static let singleSeeCueLinkRegex: NSRegularExpression = {
        try! NSRegularExpression(pattern: #"^\[([^\]\n]+)\]\((seecue://[^)\s]+)\)$"#, options: [.caseInsensitive])
    }()

    private static let orderedItemRegex: NSRegularExpression = {
        try! NSRegularExpression(pattern: #"^(\d+)[.)]\s+(.*)$"#, options: [])
    }()

    private static let horizontalRuleRegex: NSRegularExpression = {
        try! NSRegularExpression(pattern: #"^(-{3,}|\*{3,}|_{3,})$"#, options: [])
    }()

    private static func parseBlocks(_ rawMarkdown: String) -> [AgentMarkdownBlock] {
        let normalized = rawMarkdown
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
        let lines = normalized.components(separatedBy: "\n")

        var result: [AgentMarkdownBlock] = []
        var nextId = 0
        var i = 0

        func makeId() -> Int {
            defer { nextId += 1 }
            return nextId
        }

        while i < lines.count {
            let line = lines[i]
            let trimmed = line.trimmingCharacters(in: .whitespaces)

            if trimmed.isEmpty {
                i += 1
                continue
            }

            // Code fence (supports unclosed fence during streaming)
            if trimmed.hasPrefix("```") {
                let lang = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
                var codeLines: [String] = []
                i += 1
                while i < lines.count {
                    if lines[i].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                        i += 1
                        break
                    }
                    codeLines.append(lines[i])
                    i += 1
                }
                result.append(.code(id: makeId(), language: lang.isEmpty ? nil : lang, text: codeLines.joined(separator: "\n")))
                continue
            }

            // Divider
            let trimmedRange = NSRange(location: 0, length: (trimmed as NSString).length)
            if horizontalRuleRegex.firstMatch(in: trimmed, range: trimmedRange) != nil {
                result.append(.divider(id: makeId()))
                i += 1
                continue
            }

            // Heading
            if trimmed.hasPrefix("#") {
                var level = 0
                for ch in trimmed {
                    if ch == "#" { level += 1 } else { break }
                }
                if (1...6).contains(level) {
                    let afterHashes = trimmed.dropFirst(level)
                    if afterHashes.first == " " || afterHashes.first == "\t" {
                        let content = afterHashes.trimmingCharacters(in: .whitespaces)
                        result.append(.heading(id: makeId(), level: level, text: parseInline(content)))
                        i += 1
                        continue
                    }
                }
            }

            // Blockquote
            if trimmed.hasPrefix(">") {
                var quoteLines: [String] = []
                while i < lines.count {
                    let qt = lines[i].trimmingCharacters(in: .whitespaces)
                    guard qt.hasPrefix(">") else { break }
                    let body = qt.dropFirst().trimmingCharacters(in: .whitespaces)
                    quoteLines.append(body)
                    i += 1
                }
                result.append(.quote(id: makeId(), text: parseInline(quoteLines.joined(separator: "\n"))))
                continue
            }

            // Unordered list
            if isBulletLine(trimmed) {
                var items: [AttributedString] = []
                while i < lines.count {
                    let bt = lines[i].trimmingCharacters(in: .whitespaces)
                    guard isBulletLine(bt) else { break }
                    items.append(parseInline(String(bt.dropFirst(2))))
                    i += 1
                }
                result.append(.bullet(id: makeId(), items: items))
                continue
            }

            // Ordered list
            if let first = parseOrderedLine(trimmed) {
                var items: [AttributedString] = [parseInline(first.body)]
                i += 1
                while i < lines.count {
                    let ot = lines[i].trimmingCharacters(in: .whitespaces)
                    guard let next = parseOrderedLine(ot) else { break }
                    items.append(parseInline(next.body))
                    i += 1
                }
                result.append(.ordered(id: makeId(), start: first.number, items: items))
                continue
            }

            // Single standalone seecue:// link upgrades to chip
            if let match = singleSeeCueLinkRegex.firstMatch(in: trimmed, range: trimmedRange) {
                let ns = trimmed as NSString
                let label = ns.substring(with: match.range(at: 1))
                let href = ns.substring(with: match.range(at: 2))
                if let url = URL(string: href) {
                    result.append(.linkChip(id: makeId(), label: label, url: url))
                    i += 1
                    continue
                }
            }

            // Paragraph
            var paragraphLines: [String] = []
            while i < lines.count {
                let pt = lines[i].trimmingCharacters(in: .whitespaces)
                if pt.isEmpty
                    || pt.hasPrefix("```")
                    || pt.hasPrefix(">")
                    || isBulletLine(pt)
                    || parseOrderedLine(pt) != nil
                    || isHeadingLine(pt) {
                    break
                }
                let ptRange = NSRange(location: 0, length: (pt as NSString).length)
                if horizontalRuleRegex.firstMatch(in: pt, range: ptRange) != nil
                    || singleSeeCueLinkRegex.firstMatch(in: pt, range: ptRange) != nil {
                    break
                }
                paragraphLines.append(lines[i])
                i += 1
            }

            let joined = paragraphLines.joined(separator: "\n")
            if !joined.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                result.append(.paragraph(id: makeId(), text: parseInline(joined)))
            } else {
                i += 1
            }
        }

        return result
    }

    private static func isBulletLine(_ trimmed: String) -> Bool {
        trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") || trimmed.hasPrefix("• ")
    }

    private static func isHeadingLine(_ trimmed: String) -> Bool {
        guard trimmed.hasPrefix("#") else { return false }
        var level = 0
        for ch in trimmed {
            if ch == "#" { level += 1 } else { break }
        }
        guard (1...6).contains(level) else { return false }
        let rest = trimmed.dropFirst(level)
        return rest.first == " " || rest.first == "\t"
    }

    private static func parseOrderedLine(_ trimmed: String) -> (number: Int, body: String)? {
        let ns = trimmed as NSString
        let range = NSRange(location: 0, length: ns.length)
        guard let match = orderedItemRegex.firstMatch(in: trimmed, range: range),
              let number = Int(ns.substring(with: match.range(at: 1))) else {
            return nil
        }
        return (number, ns.substring(with: match.range(at: 2)))
    }

    // MARK: - Inline Styling

    private static func parseInline(_ text: String) -> AttributedString {
        let options = AttributedString.MarkdownParsingOptions(
            interpretedSyntax: .inlineOnlyPreservingWhitespace
        )
        var attr = (try? AttributedString(markdown: text, options: options)) ?? AttributedString(text)

        for run in attr.runs {
            let range = run.range

            if let presentation = run.inlinePresentationIntent, presentation.contains(.code) {
                attr[range].font = .system(.callout, design: .monospaced)
                attr[range].backgroundColor = SeeCueColor.surface2
            }

            if let link = run.link {
                let scheme = link.scheme?.lowercased() ?? ""
                if scheme == "seecue" {
                    attr[range].foregroundColor = SeeCueColor.accentFg
                    attr[range].underlineStyle = .single
                } else if scheme == "https" || scheme == "http" {
                    attr[range].foregroundColor = SeeCueColor.accentFg
                    attr[range].underlineStyle = .single
                } else {
                    // 未知或危险 scheme 仅保留普通文字
                    attr[range].link = nil
                }
            }
        }

        return attr
    }
}
