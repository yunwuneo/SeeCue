import SwiftUI

#if os(macOS)
import AppKit
#endif

// MARK: - Artifact Detail Sheet Item

public enum AgentArtifactDetailItem: Identifiable {
    case coach(AgentCoachArtifact)
    case sandbox(AgentSandboxArtifact)
    case postmortem(AgentPostmortemArtifact)

    public var id: String {
        switch self {
        case .coach(let a): return "coach-\(a.id)"
        case .sandbox(let a): return "sandbox-\(a.id)"
        case .postmortem(let a): return "postmortem-\(a.id)"
        }
    }

    public var title: String {
        switch self {
        case .coach: return "回复建议详情"
        case .sandbox: return "发前看看详情"
        case .postmortem: return "聊后复盘详情"
        }
    }
}

// MARK: - Artifact Card Shell

public enum ArtifactCardTone {
    case neutral
    case warning
    case danger
}

public struct ArtifactCardShell<Trailing: View, Content: View, Footer: View>: View {
    public typealias Tone = ArtifactCardTone

    public let symbol: String
    public let title: String
    public var subtitle: String?
    public var tone: Tone
    public var showsFooter: Bool
    @ViewBuilder public var trailing: () -> Trailing
    @ViewBuilder public var content: () -> Content
    @ViewBuilder public var footer: () -> Footer

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var appeared = false

    public init(
        symbol: String,
        title: String,
        subtitle: String? = nil,
        tone: Tone = .neutral,
        showsFooter: Bool = (Footer.self != EmptyView.self),
        @ViewBuilder trailing: @escaping () -> Trailing,
        @ViewBuilder content: @escaping () -> Content,
        @ViewBuilder footer: @escaping () -> Footer
    ) {
        self.symbol = symbol
        self.title = title
        self.subtitle = subtitle
        self.tone = tone
        self.showsFooter = showsFooter
        self.trailing = trailing
        self.content = content
        self.footer = footer
    }

    private var borderColor: Color {
        switch tone {
        case .neutral: return SeeCueColor.line
        case .warning: return SeeCueColor.warningBorder
        case .danger: return SeeCueColor.dangerBorder
        }
    }

    private var symbolColor: Color {
        switch tone {
        case .neutral: return SeeCueColor.accentFg
        case .warning: return SeeCueColor.warning
        case .danger: return SeeCueColor.danger
        }
    }

    private var titleColor: Color {
        switch tone {
        case .neutral: return SeeCueColor.fgSecondary
        case .warning: return SeeCueColor.warning
        case .danger: return SeeCueColor.danger
        }
    }

    private var horizontalContentPadding: CGFloat {
        #if os(iOS)
        return 14
        #else
        return 16
        #endif
    }

    public var body: some View {
        let shape = RoundedRectangle(cornerRadius: SeeCueRadius.card, style: .continuous)

        VStack(alignment: .leading, spacing: 0) {
            // Header (40pt)
            HStack(spacing: SeeCueSpace.sm) {
                Image(systemName: symbol)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(symbolColor)

                Text(title)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(titleColor)

                if let subtitle, !subtitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Text("·")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(1)
                }

                Spacer(minLength: 8)

                trailing()
            }
            .padding(.horizontal, horizontalContentPadding)
            .frame(height: SeeCueLayout.artifactBarHeight)

            dividerLine

            // Body
            content()
                .padding(.horizontal, horizontalContentPadding)
                .padding(.vertical, 14)

            // Optional Footer (40pt)
            if showsFooter {
                dividerLine
                HStack(spacing: 12) {
                    footer()
                }
                .padding(.horizontal, horizontalContentPadding)
                .padding(.vertical, 6)
                .frame(minHeight: SeeCueLayout.artifactBarHeight)
            }
        }
        .background(SeeCueColor.surface, in: shape)
        .clipShape(shape)
        .overlay(shape.strokeBorder(borderColor, lineWidth: 1))
        .opacity(appeared ? 1 : 0)
        .offset(y: (appeared || reduceMotion) ? 0 : 6)
        .onAppear {
            withAnimation(reduceMotion ? .easeOut(duration: 0.14) : .easeOut(duration: 0.24)) {
                appeared = true
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(title)卡片")
    }

    private var dividerLine: some View {
        Rectangle()
            .fill(borderColor)
            .frame(height: 1)
            .accessibilityHidden(true)
    }
}

public extension ArtifactCardShell where Trailing == EmptyView {
    init(
        symbol: String,
        title: String,
        subtitle: String? = nil,
        tone: Tone = .neutral,
        showsFooter: Bool = (Footer.self != EmptyView.self),
        @ViewBuilder content: @escaping () -> Content,
        @ViewBuilder footer: @escaping () -> Footer
    ) {
        self.init(
            symbol: symbol,
            title: title,
            subtitle: subtitle,
            tone: tone,
            showsFooter: showsFooter,
            trailing: { EmptyView() },
            content: content,
            footer: footer
        )
    }
}

public extension ArtifactCardShell where Footer == EmptyView {
    init(
        symbol: String,
        title: String,
        subtitle: String? = nil,
        tone: Tone = .neutral,
        @ViewBuilder trailing: @escaping () -> Trailing,
        @ViewBuilder content: @escaping () -> Content
    ) {
        self.init(
            symbol: symbol,
            title: title,
            subtitle: subtitle,
            tone: tone,
            trailing: trailing,
            content: content,
            footer: { EmptyView() }
        )
    }
}

public extension ArtifactCardShell where Trailing == EmptyView, Footer == EmptyView {
    init(
        symbol: String,
        title: String,
        subtitle: String? = nil,
        tone: Tone = .neutral,
        @ViewBuilder content: @escaping () -> Content
    ) {
        self.init(
            symbol: symbol,
            title: title,
            subtitle: subtitle,
            tone: tone,
            trailing: { EmptyView() },
            content: content,
            footer: { EmptyView() }
        )
    }
}

// MARK: - Footer Link & Card Action Button Styles

public struct ArtifactFooterLink: View {
    public let title: String
    public var usesMonospacedDigit: Bool = false
    public let action: () -> Void

    public init(_ title: String, usesMonospacedDigit: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.usesMonospacedDigit = usesMonospacedDigit
        self.action = action
    }

    public var body: some View {
        Button {
            PlatformHaptics.selection()
            action()
        } label: {
            HStack(spacing: 4) {
                Text(title)
                    .font(usesMonospacedDigit ? .caption.weight(.medium).monospacedDigit() : .caption.weight(.medium))
                Image(systemName: "arrow.right")
                    .font(.system(size: 10, weight: .semibold))
            }
            .foregroundStyle(SeeCueColor.accentFg)
            .contentShape(Rectangle())
        }
        .buttonStyle(OpacityPressButtonStyle())
    }
}

private struct OpacityPressButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? 0.6 : 1.0)
    }
}

public struct ArtifactSubtleButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    public init() {}

    public func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.caption.weight(.medium))
            .foregroundStyle(isEnabled ? SeeCueColor.fg : SeeCueColor.fgSubtle)
            .padding(.horizontal, 10)
            .frame(height: 30)
            .background(
                configuration.isPressed ? SeeCueColor.surface : SeeCueColor.surface2,
                in: Capsule()
            )
            .overlay(Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1))
            .opacity(isEnabled ? 1.0 : 0.6)
    }
}

public struct ArtifactGhostButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    public init() {}

    public func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.caption)
            .foregroundStyle(isEnabled ? SeeCueColor.fgMuted : SeeCueColor.fgSubtle)
            .padding(.horizontal, 8)
            .frame(height: 28)
            .background(
                configuration.isPressed ? SeeCueColor.surface2 : Color.clear,
                in: RoundedRectangle(cornerRadius: SeeCueRadius.row, style: .continuous)
            )
            .opacity(isEnabled ? 1.0 : 0.55)
    }
}

// MARK: - 1. CoachArtifactCard

public struct CoachArtifactCard: View {
    public let artifact: AgentCoachArtifact
    public var contactExists: Bool
    public let onTestDraft: (String) -> Void
    public let onSaveToContact: ((AgentCoachArtifact) -> Void)?
    public let onOpenDetail: () -> Void
    public let onOpenLink: (URL) -> Void

    @State private var copyFeedback = CueCopyFeedback()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var revealCount: Int = 3
    @State private var hasAnimatedReveal = false

    public init(
        artifact: AgentCoachArtifact,
        contactExists: Bool = true,
        onTestDraft: @escaping (String) -> Void,
        onSaveToContact: ((AgentCoachArtifact) -> Void)? = nil,
        onOpenDetail: @escaping () -> Void,
        onOpenLink: @escaping (URL) -> Void
    ) {
        self.artifact = artifact
        self.contactExists = contactExists
        self.onTestDraft = onTestDraft
        self.onSaveToContact = onSaveToContact
        self.onOpenDetail = onOpenDetail
        self.onOpenLink = onOpenLink
    }

    public var body: some View {
        let analysis = artifact.output.situationAnalysis
        ArtifactCardShell(
            symbol: "arrowshape.turn.up.left",
            title: "回复建议",
            subtitle: artifact.contactNickname,
            trailing: {
                WarmTagPill(
                    text: analysis.emotionalTemperature,
                    systemImage: "thermometer.medium"
                )
            },
            content: {
                VStack(alignment: .leading, spacing: 12) {
                    Text(analysis.subtext)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(SeeCueColor.fg)
                        .lineSpacing(3)
                        .lineLimit(3)

                    if let firstAlert = artifact.output.antiPitfallAlerts.first, !firstAlert.isEmpty {
                        HStack(alignment: .firstTextBaseline, spacing: 4) {
                            Text("先别：\(firstAlert)")
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.danger)
                                .lineLimit(2)
                            if artifact.output.antiPitfallAlerts.count > 1 {
                                Text("等 \(artifact.output.antiPitfallAlerts.count) 条")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                            }
                        }
                    }

                    if !artifact.output.options.isEmpty {
                        HairlineDivider()

                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(Array(artifact.output.options.enumerated()), id: \.offset) { idx, option in
                                if idx > 0 {
                                    HairlineDivider()
                                        .padding(.vertical, 12)
                                }
                                CueReplyOptionBlock(
                                    option: option,
                                    index: idx,
                                    keyPrefix: "art-coach-\(artifact.id)",
                                    copyFeedback: copyFeedback,
                                    showsReason: false,
                                    showsHeaderTestButton: false,
                                    onTestDraft: { picked in
                                        let joined = picked.messages.joined(separator: " ")
                                        onTestDraft(joined)
                                    }
                                )
                                .opacity(idx < revealCount ? 1 : 0)
                                .offset(y: (idx < revealCount || reduceMotion) ? 0 : 4)
                            }
                        }
                    }
                }
            },
            footer: {
                if artifact.contactId == nil, let onSaveToContact {
                    Button {
                        PlatformHaptics.selection()
                        onSaveToContact(artifact)
                    } label: {
                        Label("存给某个人", systemImage: "bookmark")
                    }
                    .buttonStyle(ArtifactGhostButtonStyle())
                }
                Spacer(minLength: 8)
                ArtifactFooterLink("看完整分析") {
                    if contactExists, let link = artifact.link, artifact.contactId != nil, let url = URL(string: link.href) {
                        onOpenLink(url)
                    } else {
                        onOpenDetail()
                    }
                }
            }
        )
        .onAppear {
            guard !hasAnimatedReveal, !reduceMotion, artifact.output.options.count > 1 else { return }
            hasAnimatedReveal = true
            revealCount = 0
            for idx in 0..<artifact.output.options.count {
                let delayMs = (idx + 1) * 55
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(delayMs))
                    withAnimation(.easeOut(duration: 0.2)) {
                        revealCount = max(revealCount, idx + 1)
                    }
                }
            }
        }
    }
}

// MARK: - 2. SandboxArtifactCard

public struct SandboxArtifactCard: View {
    public let artifact: AgentSandboxArtifact
    public var contactExists: Bool
    public let onRetestRewrite: (String) -> Void
    public let onOpenDetail: () -> Void
    public let onOpenLink: (URL) -> Void

    @State private var copyFeedback = CueCopyFeedback()

    public init(
        artifact: AgentSandboxArtifact,
        contactExists: Bool = true,
        onRetestRewrite: @escaping (String) -> Void,
        onOpenDetail: @escaping () -> Void,
        onOpenLink: @escaping (URL) -> Void
    ) {
        self.artifact = artifact
        self.contactExists = contactExists
        self.onRetestRewrite = onRetestRewrite
        self.onOpenDetail = onOpenDetail
        self.onOpenLink = onOpenLink
    }

    private var topBranch: SandboxReaction? {
        artifact.output.branches.first
    }

    public var body: some View {
        let diagnosis = artifact.output.draftDiagnosis
        ArtifactCardShell(
            symbol: "checkmark.shield",
            title: "发前看看",
            subtitle: artifact.contactNickname,
            trailing: {
                CueSandboxRiskPill(risk: diagnosis.overallRisk, showsAlertCat: true)
            },
            content: {
                VStack(alignment: .leading, spacing: 12) {
                    Text("\(Text("听起来：").foregroundStyle(SeeCueColor.fgSubtle))\(Text(diagnosis.oocCheck).foregroundStyle(SeeCueColor.fg))")
                        .font(.subheadline)
                        .lineSpacing(3)

                    let risks = Array(diagnosis.risks.prefix(2))
                    let strengths = Array(diagnosis.strengths.prefix(1))
                    if !risks.isEmpty || !strengths.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(Array(risks.enumerated()), id: \.offset) { _, item in
                                compactBullet(text: item, dotColor: SeeCueColor.danger)
                            }
                            ForEach(Array(strengths.enumerated()), id: \.offset) { _, item in
                                compactBullet(text: item, dotColor: SeeCueColor.success)
                            }
                        }
                    }

                    if let branch = topBranch {
                        HairlineDivider()
                        VStack(alignment: .leading, spacing: 8) {
                            Text("TA 最可能这样回")
                                .font(.caption2)
                                .foregroundStyle(SeeCueColor.fgSubtle)

                            HStack(alignment: .firstTextBaseline) {
                                Text(branch.moodLabel)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(SeeCueColor.fg)
                                Spacer(minLength: 8)
                                Text("可能性 \(branch.probability)")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                            }

                            if let reply = branch.likelyReplies.first {
                                CueOtherBubble(text: reply)
                            }
                        }
                    }

                    if let rewrite = artifact.output.saferRewrite, !rewrite.isEmpty {
                        let copyKey = "art-sb-\(artifact.id)"
                        let isAllCopied = copyFeedback.isCopied(copyKey)
                        HairlineDivider()
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text("更顺口的改法")
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                Spacer()
                                CueCopyChip(
                                    isCopied: isAllCopied,
                                    bounceToken: copyFeedback.bounceToken
                                ) {
                                    copyFeedback.copy(key: copyKey, messages: rewrite)
                                }
                            }
                            VStack(alignment: .trailing, spacing: 6) {
                                ForEach(Array(rewrite.enumerated()), id: \.offset) { idx, line in
                                    let lineKey = "\(copyKey)-\(idx)"
                                    CueReplyBubble(
                                        text: line,
                                        isCopied: copyFeedback.isCopied(lineKey) || isAllCopied,
                                        showsTrailingCheckmark: copyFeedback.isCopied(lineKey),
                                        bounceToken: copyFeedback.bounceToken
                                    ) {
                                        copyFeedback.copy(key: lineKey, messages: [line])
                                    }
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .trailing)
                        }
                    }
                }
            },
            footer: {
                if let rewrite = artifact.output.saferRewrite, !rewrite.isEmpty {
                    Button {
                        PlatformHaptics.selection()
                        onRetestRewrite(rewrite.joined(separator: " "))
                    } label: {
                        Label("用改法再看看", systemImage: "arrow.counterclockwise")
                    }
                    .buttonStyle(ArtifactGhostButtonStyle())
                }
                Spacer(minLength: 8)
                let count = artifact.output.branches.count
                ArtifactFooterLink("看全部 \(count) 种反应", usesMonospacedDigit: true) {
                    if contactExists, let link = artifact.link, artifact.contactId != nil, let url = URL(string: link.href) {
                        onOpenLink(url)
                    } else {
                        onOpenDetail()
                    }
                }
            }
        )
    }

    private func compactBullet(text: String, dotColor: Color) -> some View {
        HStack(alignment: .top, spacing: 7) {
            Circle()
                .fill(dotColor)
                .frame(width: 5, height: 5)
                .padding(.top, 6)
            Text(text)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fgSecondary)
                .lineSpacing(3)
        }
    }
}

// MARK: - 3. PostmortemArtifactCard

public struct PostmortemArtifactCard: View {
    public let artifact: AgentPostmortemArtifact
    public var contactExists: Bool
    public let existingLessons: [EpisodicLessonRecord]
    public let onSaveLesson: ((String, SuggestedLesson) async throws -> Void)?
    public let onDeleteLesson: ((String, String) async throws -> Void)?
    public let onOpenDetail: () -> Void
    public let onOpenLink: (URL) -> Void

    @State private var savingKeys: Set<String> = []
    @State private var errorByKey: [String: String] = [:]

    public init(
        artifact: AgentPostmortemArtifact,
        contactExists: Bool = true,
        existingLessons: [EpisodicLessonRecord] = [],
        onSaveLesson: ((String, SuggestedLesson) async throws -> Void)? = nil,
        onDeleteLesson: ((String, String) async throws -> Void)? = nil,
        onOpenDetail: @escaping () -> Void,
        onOpenLink: @escaping (URL) -> Void
    ) {
        self.artifact = artifact
        self.contactExists = contactExists
        self.existingLessons = existingLessons
        self.onSaveLesson = onSaveLesson
        self.onDeleteLesson = onDeleteLesson
        self.onOpenDetail = onOpenDetail
        self.onOpenLink = onOpenLink
    }

    private var keyTurningPoint: TurningPoint? {
        artifact.output.turningPoints.first(where: { $0.impact != .positive })
            ?? artifact.output.turningPoints.first
    }

    private var lessonMap: [String: EpisodicLessonRecord] {
        var map: [String: EpisodicLessonRecord] = [:]
        for lesson in existingLessons {
            let key = CueCopy.lessonFingerprint(polarity: lesson.polarity, rule: lesson.actionableRule)
            if map[key] == nil { map[key] = lesson }
        }
        return map
    }

    public var body: some View {
        let lessons = Array((artifact.output.suggestedLessons ?? []).prefix(2))
        let currentMap = lessonMap

        ArtifactCardShell(
            symbol: "clock.arrow.circlepath",
            title: "聊后复盘",
            subtitle: artifact.contactNickname,
            content: {
                VStack(alignment: .leading, spacing: 12) {
                    Text(artifact.output.overallVerdict)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(SeeCueColor.fg)
                        .lineSpacing(3)
                        .lineLimit(3)

                    if let tp = keyTurningPoint {
                        HairlineDivider()
                        VStack(alignment: .leading, spacing: 6) {
                            Text("转折点")
                                .font(.caption2)
                                .foregroundStyle(SeeCueColor.fgSubtle)

                            if !tp.quote.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                                HStack(alignment: .top, spacing: 10) {
                                    Rectangle()
                                        .fill(SeeCueColor.accentBorder)
                                        .frame(width: 2)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("“\(tp.quote)”")
                                            .font(.subheadline)
                                            .foregroundStyle(SeeCueColor.fgSecondary)
                                            .lineLimit(2)
                                        Text("— \(tp.speaker == .me ? "我" : "TA")")
                                            .font(.caption2)
                                            .foregroundStyle(SeeCueColor.fgSubtle)
                                    }
                                }
                            }

                            Text(tp.analysis)
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .lineLimit(2)
                        }
                    }

                    if !lessons.isEmpty {
                        HairlineDivider()
                        VStack(alignment: .leading, spacing: 6) {
                            Text("可以记成经验")
                                .font(.caption2)
                                .foregroundStyle(SeeCueColor.fgSubtle)

                            ForEach(Array(lessons.enumerated()), id: \.offset) { idx, item in
                                let fp = CueCopy.lessonFingerprint(polarity: item.polarity, rule: item.actionableRule)
                                if idx > 0 { HairlineDivider() }
                                CueLessonRow(
                                    item: item,
                                    matched: currentMap[fp],
                                    isSaving: savingKeys.contains(fp),
                                    negativeDotColor: SeeCueColor.warning,
                                    compactAction: true,
                                    errorText: errorByKey[fp],
                                    onSave: {
                                        guard let onSaveLesson else { return }
                                        Task {
                                            savingKeys.insert(fp)
                                            errorByKey.removeValue(forKey: fp)
                                            do {
                                                try await onSaveLesson(artifact.contactId, item)
                                            } catch {
                                                errorByKey[fp] = "没记上，再点一次"
                                            }
                                            savingKeys.remove(fp)
                                        }
                                    },
                                    onDelete: onDeleteLesson.map { handler in
                                        { lessonId in
                                            Task {
                                                savingKeys.insert(fp)
                                                errorByKey.removeValue(forKey: fp)
                                                do {
                                                    try await handler(artifact.contactId, lessonId)
                                                } catch {
                                                    errorByKey[fp] = "没撤回成功，再试一次"
                                                }
                                                savingKeys.remove(fp)
                                            }
                                        }
                                    }
                                )
                            }
                        }
                    }
                }
            },
            footer: {
                Spacer(minLength: 8)
                ArtifactFooterLink("看完整复盘") {
                    if contactExists, let link = artifact.link, let url = URL(string: link.href) {
                        onOpenLink(url)
                    } else {
                        onOpenDetail()
                    }
                }
            }
        )
    }
}

// MARK: - 4. SocialCollectArtifactCard

public struct SocialCollectArtifactCard: View {
    public let artifact: AgentSocialCollectArtifact
    public let jobState: SocialCollectJobState
    public let analysisState: SocialCollectAnalysisState
    public let hasSavedLogin: Bool
    public let isSheetOpen: Bool
    public let needsAIKey: Bool
    public let onOpenSheet: () -> Void
    public let onCancel: () -> Void
    public let onUseScreenshot: () -> Void
    public let onAnalyzeSnapshot: () -> Void
    public let onOpenQuickKey: () -> Void
    public let onOpenLink: (URL) -> Void

    public init(
        artifact: AgentSocialCollectArtifact,
        jobState: SocialCollectJobState,
        analysisState: SocialCollectAnalysisState,
        hasSavedLogin: Bool,
        isSheetOpen: Bool,
        needsAIKey: Bool,
        onOpenSheet: @escaping () -> Void,
        onCancel: @escaping () -> Void = {},
        onUseScreenshot: @escaping () -> Void,
        onAnalyzeSnapshot: @escaping () -> Void,
        onOpenQuickKey: @escaping () -> Void,
        onOpenLink: @escaping (URL) -> Void
    ) {
        self.artifact = artifact
        self.jobState = jobState
        self.analysisState = analysisState
        self.hasSavedLogin = hasSavedLogin
        self.isSheetOpen = isSheetOpen
        self.needsAIKey = needsAIKey
        self.onOpenSheet = onOpenSheet
        self.onCancel = onCancel
        self.onUseScreenshot = onUseScreenshot
        self.onAnalyzeSnapshot = onAnalyzeSnapshot
        self.onOpenQuickKey = onOpenQuickKey
        self.onOpenLink = onOpenLink
    }

    private var extractButtonLabel: String {
        #if os(iOS)
        return "提取此页"
        #else
        return "提取当前页"
        #endif
    }

    private var hasFooterLink: Bool {
        switch analysisState {
        case .analyzed:
            if let cid = artifact.contactId, !cid.isEmpty { return true }
            return false
        case .analyzedSelf:
            return true
        default:
            return false
        }
    }

    private var titleText: String {
        artifact.ownerType == .selfProfile ? "读我的主页" : "读 TA 主页"
    }

    private var subtitleText: String {
        let target = artifact.ownerType == .selfProfile ? "我的" : (artifact.contactNickname ?? "TA")
        return "\(artifact.platform.displayName) · \(target)"
    }

    private var statusBadge: (label: String, tone: ToastTone?) {
        switch analysisState {
        case .saving: return ("整理中", .info)
        case .analyzing: return ("分析中", .info)
        case .analyzed: return ("已建档", .success)
        case .analyzedSelf: return ("已分析", .success)
        case .failed: return ("没成功", .error)
        case .idle:
            if isSheetOpen { return ("页面已打开", .info) }
            switch jobState.status {
            case .completed: return ("已读完", .success)
            case .failed: return ("没成功", .error)
            case .cancelled: return ("已取消", nil)
            case .collecting: return ("整理中", .info)
            case .launching, .navigating, .waitingForUser:
                return ("待开始", nil)
            }
        }
    }

    private var optionsSummary: String {
        let req = jobState.requestedSections
        let options = SocialCollectOptions(
            includePosts: req[SocialSectionKey.posts.rawValue] ?? true,
            includeRecommends: req[SocialSectionKey.recommends.rawValue] ?? false,
            includeLikes: req[SocialSectionKey.likes.rawValue] ?? true,
            includeFavorites: req[SocialSectionKey.favorites.rawValue] ?? false,
            maxItemsPerSection: jobState.maxItemsPerSection ?? 30,
            ownerType: artifact.ownerType
        )
        return AgentCopy.sectionSummary(for: options)
    }

    public var body: some View {
        let badge = statusBadge
        ArtifactCardShell(
            symbol: "globe",
            title: titleText,
            subtitle: subtitleText,
            showsFooter: hasFooterLink,
            trailing: {
                WarmTagPill(text: badge.label, tone: badge.tone)
            },
            content: {
                stateContent
            },
            footer: {
                footerContent
            }
        )
    }

    @ViewBuilder
    private var stateContent: some View {
        switch analysisState {
        case .saving:
            progressContent("正在整理读到的内容…", showCat: false)

        case .analyzing:
            progressContent("正在分析主页内容…", showCat: true)

        case .analyzed(let createdCount, let previews):
            VStack(alignment: .leading, spacing: 10) {
                Text("新增 \(createdCount) 条待确认印象")
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgMuted)

                ForEach(Array(previews.prefix(3).enumerated()), id: \.offset) { _, preview in
                    HStack(alignment: .top, spacing: 6) {
                        WarmTagPill(text: "待确认", tone: .info)
                        Text("\(preview.traitKey)：\(preview.traitValue)")
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fgSecondary)
                            .lineLimit(2)
                    }
                }

                Text("新印象都先标成待确认，去档案里逐条确认就好")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }

        case .analyzedSelf(let suggestionsCount):
            Text("已生成 \(suggestionsCount) 条风格建议，去「我的说话风格」逐条核对后再合并")
                .font(.subheadline.monospacedDigit())
                .foregroundStyle(SeeCueColor.fgSecondary)
                .lineSpacing(3)

        case .failed(let message):
            failedContent(message)

        case .idle:
            if isSheetOpen {
                progressContent("页面已打开，登录后点右上角「\(extractButtonLabel)」", showCat: false)
            } else {
                switch jobState.status {
                case .completed:
                    collectedContent
                case .failed:
                    failedContent(jobState.errorMessage ?? "这次没能顺利读完，可以重试或改用截图")
                case .cancelled:
                    VStack(alignment: .leading, spacing: 10) {
                        Text("这次读取取消了")
                            .font(.footnote)
                            .foregroundStyle(SeeCueColor.fgMuted)
                        Button {
                            PlatformHaptics.selection()
                            onOpenSheet()
                        } label: {
                            Label("重新打开", systemImage: "arrow.counterclockwise")
                        }
                        .buttonStyle(ArtifactGhostButtonStyle())
                    }
                case .collecting:
                    progressContent("正在整理读到的内容…", showCat: false)
                case .launching, .navigating, .waitingForUser:
                    readyContent
                }
            }
        }
    }

    private var readyContent: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(hasSavedLogin
                 ? "上次的登录还在，打开后直接点右上角「\(extractButtonLabel)」就行"
                 : "需要你在弹出的页面里登录一下，登录后点右上角「\(extractButtonLabel)」")
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fgSecondary)
                .lineSpacing(3)

            Text(optionsSummary)
                .font(.caption.monospacedDigit())
                .foregroundStyle(SeeCueColor.fgSubtle)

            SeeCueFlowLayout(spacing: 8, rowSpacing: 6) {
                Button {
                    PlatformHaptics.lightImpact()
                    onOpenSheet()
                } label: {
                    Label(
                        hasSavedLogin ? "打开主页读取" : "打开主页登录读取",
                        systemImage: "rectangle.portrait.and.arrow.forward"
                    )
                }
                .buttonStyle(ArtifactSubtleButtonStyle())

                Button {
                    PlatformHaptics.selection()
                    onCancel()
                    onUseScreenshot()
                } label: {
                    Label("改用截图", systemImage: "photo")
                }
                .buttonStyle(ArtifactGhostButtonStyle())

                Button("取消") {
                    PlatformHaptics.selection()
                    onCancel()
                }
                .buttonStyle(ArtifactGhostButtonStyle())
            }
        }
    }

    private var collectedContent: some View {
        let total = jobState.snapshotMeta?.totalItems ?? 0
        let counts = jobState.snapshotMeta?.sectionCounts ?? [:]
        return VStack(alignment: .leading, spacing: 10) {
            Text("读到 \(total) 条内容")
                .font(.subheadline.weight(.medium).monospacedDigit())
                .foregroundStyle(SeeCueColor.fg)

            SeeCueFlowLayout(spacing: 14, rowSpacing: 6) {
                ForEach(SocialSectionKey.allCases) { key in
                    let count = counts[key.rawValue] ?? jobState.sectionProgress[key.rawValue]?.count ?? 0
                    let requested = jobState.requestedSections[key.rawValue] ?? false
                    if requested || count > 0 {
                        HStack(spacing: 4) {
                            Image(systemName: count > 0 ? "checkmark" : "minus.circle")
                                .font(.system(size: 10, weight: .semibold))
                                .foregroundStyle(count > 0 ? SeeCueColor.success : SeeCueColor.fgSubtle)
                            Text("\(AgentCopy.sectionLabel(for: key.rawValue)) \(count)")
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(count > 0 ? SeeCueColor.fgSecondary : SeeCueColor.fgSubtle)
                        }
                    }
                }
            }

            Button {
                PlatformHaptics.lightImpact()
                if needsAIKey {
                    onOpenQuickKey()
                } else {
                    onAnalyzeSnapshot()
                }
            } label: {
                Label(
                    artifact.ownerType == .selfProfile ? "立即分析我的风格" : "立即分析建档",
                    systemImage: "text.magnifyingglass"
                )
            }
            .buttonStyle(ArtifactSubtleButtonStyle())
        }
    }

    private func progressContent(_ text: String, showCat: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            ProgressView()
                .progressViewStyle(.linear)
                .tint(SeeCueColor.accent)
            HStack(spacing: 6) {
                if showCat {
                    SeeCueCatHeadView(mood: .thinking, size: 16)
                }
                Text(text)
                    .font(.footnote)
                    .foregroundStyle(SeeCueColor.fgMuted)
            }
        }
    }

    private func failedContent(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 6) {
                Image(systemName: "exclamationmark.circle")
                    .font(.system(size: 13))
                    .foregroundStyle(SeeCueColor.danger)
                    .padding(.top, 1)
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(SeeCueColor.danger)
            }
            HStack(spacing: 8) {
                Button {
                    PlatformHaptics.selection()
                    if let snapId = jobState.snapshotId, !snapId.isEmpty {
                        if needsAIKey {
                            onOpenQuickKey()
                        } else {
                            onAnalyzeSnapshot()
                        }
                    } else {
                        onOpenSheet()
                    }
                } label: {
                    Label("重试", systemImage: "arrow.counterclockwise")
                }
                .buttonStyle(ArtifactSubtleButtonStyle())

                Button {
                    PlatformHaptics.selection()
                    onUseScreenshot()
                } label: {
                    Label("改用截图", systemImage: "photo")
                }
                .buttonStyle(ArtifactGhostButtonStyle())
            }
        }
    }

    @ViewBuilder
    private var footerContent: some View {
        switch analysisState {
        case .analyzed:
            if let cid = artifact.contactId, !cid.isEmpty {
                Spacer(minLength: 8)
                ArtifactFooterLink("查看 TA 的档案") {
                    let href = AgentLinks.buildSeeCueHref(
                        .contact(contactId: cid, openRelationDrawer: true, relationTab: "profile")
                    )
                    if let url = URL(string: href) {
                        onOpenLink(url)
                    }
                }
            }
        case .analyzedSelf:
            Spacer(minLength: 8)
            ArtifactFooterLink("查看我的说话风格") {
                if let url = URL(string: "seecue://self") {
                    onOpenLink(url)
                }
            }
        default:
            EmptyView()
        }
    }
}

// MARK: - 5. SocialAnalysisArtifactCard

public struct SocialAnalysisArtifactCard: View {
    public let artifact: AgentSocialAnalysisArtifact
    public let onOpenLink: (URL) -> Void

    @State private var copyFeedback = CueCopyFeedback()

    public init(
        artifact: AgentSocialAnalysisArtifact,
        onOpenLink: @escaping (URL) -> Void
    ) {
        self.artifact = artifact
        self.onOpenLink = onOpenLink
    }

    private var titleText: String {
        artifact.ownerType == .selfProfile ? "主页风格分析" : "主页印象"
    }

    private var subtitleText: String {
        let name = artifact.profileNickname ?? artifact.contactNickname ?? "主页"
        return "\(artifact.platform.displayName) · \(name)"
    }

    public var body: some View {
        let badgeText: String = {
            if artifact.ownerType == .selfProfile {
                return "\(artifact.selfSuggestionsCount ?? 0) 条建议"
            }
            return "新增 \(artifact.createdTraitsCount ?? 0) 条"
        }()

        ArtifactCardShell(
            symbol: "text.magnifyingglass",
            title: titleText,
            subtitle: subtitleText,
            showsFooter: artifact.link != nil,
            trailing: {
                WarmTagPill(text: badgeText, tone: .info)
            },
            content: {
                VStack(alignment: .leading, spacing: 10) {
                    if let previews = artifact.traitPreviews, !previews.isEmpty {
                        ForEach(Array(previews.prefix(3).enumerated()), id: \.offset) { _, preview in
                            HStack(alignment: .top, spacing: 6) {
                                WarmTagPill(text: "待确认", tone: .info)
                                Text("\(preview.traitKey)：\(preview.traitValue)")
                                    .font(.subheadline)
                                    .foregroundStyle(SeeCueColor.fgSecondary)
                                    .lineLimit(2)
                            }
                        }
                    }

                    if let caution = artifact.personaCautionNote, !caution.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text("留意：\(caution)")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .lineSpacing(3)
                    }

                    if let icebreakers = artifact.suggestedIcebreakers, !icebreakers.isEmpty {
                        HairlineDivider()
                        VStack(alignment: .leading, spacing: 6) {
                            Text("可以拿来破冰")
                                .font(.caption2)
                                .foregroundStyle(SeeCueColor.fgSubtle)
                            ForEach(Array(icebreakers.prefix(2).enumerated()), id: \.offset) { idx, idea in
                                let key = "ice-\(artifact.id)-\(idx)"
                                let copied = copyFeedback.isCopied(key)
                                Button {
                                    copyFeedback.copy(key: key, messages: [idea.openerIdea])
                                } label: {
                                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                                        Text("“\(idea.openerIdea)”")
                                            .font(.subheadline)
                                            .foregroundStyle(SeeCueColor.fgSecondary)
                                            .multilineTextAlignment(.leading)
                                        if copied {
                                            Image(systemName: "checkmark")
                                                .font(.system(size: 10, weight: .bold))
                                                .foregroundStyle(SeeCueColor.success)
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    if artifact.ownerType == .contact {
                        Text("新印象都先标成待确认，去档案里逐条确认就好")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }

                    AIDisclosureNote(.profile)
                        .padding(.top, 2)
                }
            },
            footer: {
                if let link = artifact.link, let url = URL(string: link.href) {
                    Spacer(minLength: 8)
                    ArtifactFooterLink(link.label) {
                        onOpenLink(url)
                    }
                }
            }
        )
    }
}

// MARK: - 6. ConfirmationArtifactCard

public struct ConfirmationArtifactCard: View {
    public let artifact: AgentConfirmationArtifact
    public let isSubmitting: Bool
    public let errorMessage: String?
    public let onDecision: (AgentConfirmationDecision) -> Void
    public let onExpired: () -> Void
    public let onOpenLink: (URL) -> Void

    @State private var confirmLocked = true
    @State private var isUrgent = false
    @State private var timerResetToken = 0
    @FocusState private var isCancelFocused: Bool
    @Environment(\.scenePhase) private var scenePhase

    public init(
        artifact: AgentConfirmationArtifact,
        isSubmitting: Bool,
        errorMessage: String?,
        onDecision: @escaping (AgentConfirmationDecision) -> Void,
        onExpired: @escaping () -> Void,
        onOpenLink: @escaping (URL) -> Void
    ) {
        self.artifact = artifact
        self.isSubmitting = isSubmitting
        self.errorMessage = errorMessage
        self.onDecision = onDecision
        self.onExpired = onExpired
        self.onOpenLink = onOpenLink
    }

    private var expiresDate: Date {
        artifact.expiresAt.unixMillisecondsDate
    }

    private var isDanger: Bool {
        artifact.dangerLevel == .danger
    }

    public var body: some View {
        if artifact.status == .pending && expiresDate > Date() {
            pendingCard
                .task(id: artifact.confirmationId) {
                    // 出现后锁定 1 秒防误触，默认聚焦「取消」
                    confirmLocked = true
                    #if os(macOS)
                    isCancelFocused = true
                    #endif
                    AccessibilityNotification.Announcement("需要你确认：\(artifact.title)").post()
                    try? await Task.sleep(for: .milliseconds(1000))
                    guard !Task.isCancelled else { return }
                    confirmLocked = false
                }
                .task(id: "\(artifact.expiresAt)-\(timerResetToken)") {
                    let rawRemaining = expiresDate.timeIntervalSinceNow
                    if rawRemaining <= 0 {
                        onExpired()
                        return
                    }
                    // 钳位至一年内，防止异常外部备份 expiresAt 触发 UInt64 溢出
                    let remaining = min(rawRemaining, 86_400 * 365)
                    if remaining <= 60 {
                        isUrgent = true
                    } else {
                        isUrgent = false
                        let urgentDelay = remaining - 60
                        try? await Task.sleep(nanoseconds: UInt64(urgentDelay * 1_000_000_000))
                        guard !Task.isCancelled else { return }
                        isUrgent = true
                        let finalRemaining = min(max(0, expiresDate.timeIntervalSinceNow), 60)
                        if finalRemaining > 0 {
                            try? await Task.sleep(nanoseconds: UInt64(finalRemaining * 1_000_000_000))
                            guard !Task.isCancelled else { return }
                        }
                        onExpired()
                        return
                    }
                    try? await Task.sleep(nanoseconds: UInt64(remaining * 1_000_000_000))
                    guard !Task.isCancelled else { return }
                    onExpired()
                }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active {
                        let remaining = expiresDate.timeIntervalSinceNow
                        if remaining <= 0 {
                            onExpired()
                        } else {
                            if remaining <= 60 {
                                isUrgent = true
                            }
                            timerResetToken += 1
                        }
                    }
                }
        } else {
            receiptRow
        }
    }

    private var deleteHintAttributedString: AttributedString {
        var prefix = AttributedString("删掉就找不回来了，建议先去「")
        prefix.foregroundColor = SeeCueColor.fgSubtle

        var link = AttributedString("数据与备份")
        link.foregroundColor = SeeCueColor.accentFg
        link.link = URL(string: "seecue://settings/data")

        var suffix = AttributedString("」导出一份。")
        suffix.foregroundColor = SeeCueColor.fgSubtle

        prefix.append(link)
        prefix.append(suffix)
        return prefix
    }

    private var pendingCard: some View {
        let tone: ArtifactCardTone = isDanger ? .danger : .warning
        let countdownColor = (isUrgent || expiresDate.timeIntervalSinceNow < 60)
            ? SeeCueColor.danger
            : (isDanger ? SeeCueColor.danger : SeeCueColor.warning)

        return ArtifactCardShell(
            symbol: "exclamationmark.triangle",
            title: "需要你确认",
            tone: tone,
            trailing: {
                HStack(spacing: 3) {
                    Text("还剩")
                    Text(timerInterval: Date()...max(Date(), expiresDate), countsDown: true)
                }
                .font(.caption.monospacedDigit())
                .foregroundStyle(countdownColor)
            },
            content: {
                VStack(alignment: .leading, spacing: 10) {
                    Text(artifact.title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fg)

                    Text(artifact.summary)
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.fgSecondary)
                        .lineSpacing(3)

                    if let stats = artifact.impactStats, !stats.isEmpty {
                        HairlineDivider()
                        VStack(alignment: .leading, spacing: 6) {
                            ForEach(Array(stats.enumerated()), id: \.offset) { _, stat in
                                HStack {
                                    Text(stat.label)
                                        .font(.footnote)
                                        .foregroundStyle(SeeCueColor.fgSecondary)
                                    Spacer()
                                    Text("\(stat.count) \(stat.unit)")
                                        .font(.footnote.monospacedDigit())
                                        .foregroundStyle(SeeCueColor.fgMuted)
                                }
                            }
                        }
                    }

                    if case .applySelfStyleDistill(let distilled) = artifact.payload {
                        HairlineDivider()
                        VStack(alignment: .leading, spacing: 4) {
                            previewRow("句长风格", distilled.surfaceStyle.sentenceLength)
                            previewRow("社交气质", distilled.corePersona.socialVibe)
                            if !distilled.antiPatterns.isEmpty {
                                previewRow("绝对不说", distilled.antiPatterns.prefix(3).joined(separator: "、"))
                            }
                        }
                    }

                    if artifact.actionType == .deleteContact {
                        Text(deleteHintAttributedString)
                            .font(.caption)
                    }

                    if let errorMessage, !errorMessage.isEmpty {
                        HStack(spacing: 5) {
                            Image(systemName: "exclamationmark.circle")
                                .font(.caption)
                            Text(errorMessage)
                                .font(.caption)
                        }
                        .foregroundStyle(SeeCueColor.danger)
                    }
                }
            },
            footer: {
                Button("取消") {
                    PlatformHaptics.selection()
                    onDecision(.cancel)
                }
                .buttonStyle(ArtifactGhostButtonStyle())
                .keyboardShortcut(.cancelAction)
                #if os(macOS)
                .focusable()
                #endif
                .focused($isCancelFocused)
                .disabled(isSubmitting)

                Spacer(minLength: 24)

                Button {
                    PlatformHaptics.warning()
                    onDecision(.confirm)
                } label: {
                    HStack(spacing: 5) {
                        if isSubmitting || confirmLocked {
                            ProgressView()
                                .controlSize(.mini)
                        } else {
                            Image(systemName: isDanger ? "trash" : "checkmark")
                                .font(.system(size: 11, weight: .semibold))
                        }
                        Text(isDanger ? "确认删除" : "确认覆盖风格")
                            .font(.caption.weight(.medium))
                    }
                }
                .buttonStyle(.borderedProminent)
                .tint(isDanger ? SeeCueColor.danger : SeeCueColor.accent)
                .disabled(isSubmitting || confirmLocked)
            }
        )
    }

    private var receiptRow: some View {
        let resolvedStatus: AgentConfirmationStatus = (artifact.status == .pending) ? .expired : artifact.status
        let iconName = resolvedStatus == .confirmed ? "checkmark" : "minus.circle"
        let iconColor = resolvedStatus == .confirmed ? SeeCueColor.success : SeeCueColor.fgSubtle
        let prefix: String = switch resolvedStatus {
        case .confirmed: "已完成："
        case .cancelled: "已取消："
        case .expired, .pending: "确认已过期："
        }
        let suffix = resolvedStatus == .expired || resolvedStatus == .pending ? "，需要的话再跟我说一次" : ""

        return HStack(spacing: 8) {
            Image(systemName: iconName)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(iconColor)

            Text("\(prefix)\(artifact.title)\(suffix)")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)
                .lineLimit(2)

            Spacer(minLength: 8)

            if let ts = artifact.resolvedAt ?? (resolvedStatus == .expired ? artifact.expiresAt : nil) {
                Text(AgentCopy.formatRelativeTime(ts))
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .frame(minHeight: 36)
        .overlay(
            RoundedRectangle(cornerRadius: SeeCueRadius.thumb, style: .continuous)
                .strokeBorder(SeeCueColor.line, lineWidth: 1)
        )
    }

    private func previewRow(_ label: String, _ value: String) -> some View {
        Text("\(Text("\(label)：").foregroundStyle(SeeCueColor.fgSubtle))\(Text(value).foregroundStyle(SeeCueColor.fgSecondary))")
            .font(.caption)
            .lineLimit(2)
    }
}

// MARK: - 7. MutationStripView (No Card Wrapper)

public struct AgentMutationStripView: View {
    public let mutations: [AgentMutationArtifact]
    public let onOpenLink: (URL) -> Void

    @State private var showAll = false

    public init(
        mutations: [AgentMutationArtifact],
        onOpenLink: @escaping (URL) -> Void
    ) {
        self.mutations = mutations
        self.onOpenLink = onOpenLink
    }

    private var visibleMutations: [AgentMutationArtifact] {
        showAll ? mutations : Array(mutations.prefix(3))
    }

    public var body: some View {
        if !mutations.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(visibleMutations, id: \.id) { item in
                    HStack(spacing: 6) {
                        Image(systemName: Self.symbolName(for: item.mutationType))
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(SeeCueColor.success)

                        Text(item.summary)
                            .font(.footnote.monospacedDigit())
                            .foregroundStyle(SeeCueColor.fgSecondary)
                            .lineLimit(1)

                        if let link = item.link, let url = URL(string: link.href) {
                            Text("·")
                                .font(.footnote)
                                .foregroundStyle(SeeCueColor.fgSubtle)
                            ArtifactFooterLink(link.label) {
                                onOpenLink(url)
                            }
                        }

                        Spacer(minLength: 0)
                    }
                    .frame(minHeight: 28)
                }

                if !showAll && mutations.count > 3 {
                    Button("还有 \(mutations.count - 3) 项改动") {
                        withAnimation(.snappy(duration: 0.2)) {
                            showAll = true
                        }
                    }
                    .buttonStyle(ArtifactGhostButtonStyle())
                    .monospacedDigit()
                }
            }
        }
    }

    private static func symbolName(for type: AgentMutationType) -> String {
        switch type {
        case .contactCreated: return "person.badge.plus"
        case .proposalResolved: return "checkmark.circle"
        case .lessonChanged: return "bookmark"
        case .chatArchived: return "tray.and.arrow.down"
        case .selfUpdated: return "person.text.rectangle"
        default: return "checkmark"
        }
    }
}

// MARK: - Artifact Detail Sheet

public struct AgentArtifactDetailSheet: View {
    public let item: AgentArtifactDetailItem
    public let lessons: [EpisodicLessonRecord]
    public let onSaveLesson: ((String, SuggestedLesson) async -> Void)?
    public let onDeleteLesson: ((String, String) async -> Void)?
    public let onCopied: ((String) -> Void)?

    @Environment(\.dismiss) private var dismiss

    public init(
        item: AgentArtifactDetailItem,
        lessons: [EpisodicLessonRecord] = [],
        onSaveLesson: ((String, SuggestedLesson) async -> Void)? = nil,
        onDeleteLesson: ((String, String) async -> Void)? = nil,
        onCopied: ((String) -> Void)? = nil
    ) {
        self.item = item
        self.lessons = lessons
        self.onSaveLesson = onSaveLesson
        self.onDeleteLesson = onDeleteLesson
        self.onCopied = onCopied
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                Group {
                    switch item {
                    case .coach(let a):
                        CoachResultView(output: a.output, onCopied: onCopied)
                    case .sandbox(let a):
                        SandboxResultView(output: a.output, onCopied: onCopied)
                    case .postmortem(let a):
                        PostmortemResultView(
                            contactId: a.contactId,
                            output: a.output,
                            lessons: lessons,
                            onSaveLesson: { lesson in
                                await onSaveLesson?(a.contactId, lesson)
                            },
                            onDeleteLesson: onDeleteLesson.map { handler in
                                { lessonId in await handler(a.contactId, lessonId) }
                            },
                            onCopied: onCopied
                        )
                    }
                }
                .padding(20)
            }
            .warmPaperCanvas()
            .navigationTitle(item.title)
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(minWidth: 520, idealWidth: 560, minHeight: 540, idealHeight: 640)
        #endif
    }
}
