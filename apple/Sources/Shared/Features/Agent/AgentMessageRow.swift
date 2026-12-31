import SwiftUI

#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

// MARK: - Image Viewer State

public struct AgentImageViewerState: Identifiable {
    public let id = UUID()
    public let images: [Data]
    public let initialIndex: Int

    public init(images: [Data], initialIndex: Int = 0) {
        self.images = images
        self.initialIndex = max(0, min(initialIndex, max(0, images.count - 1)))
    }
}

// MARK: - AgentImageViewerSheet

public struct AgentImageViewerSheet: View {
    public let state: AgentImageViewerState
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @State private var currentIndex: Int = 0
    @State private var zoomScale: CGFloat = 1.0

    public init(state: AgentImageViewerState) {
        self.state = state
        _currentIndex = State(initialValue: state.initialIndex)
    }

    public var body: some View {
        #if os(iOS)
        ZStack(alignment: .top) {
            Color.black.ignoresSafeArea()

            TabView(selection: $currentIndex) {
                ForEach(Array(state.images.enumerated()), id: \.offset) { idx, data in
                    ZoomableImageSlide(data: data)
                        .tag(idx)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))

            HStack {
                Button {
                    dismiss()
                } label: {
                    let icon = Image(systemName: "xmark")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 44, height: 44)
                    if reduceTransparency {
                        icon
                            .background(Color.black.opacity(0.65), in: Circle())
                            .overlay(Circle().strokeBorder(Color.white.opacity(0.25), lineWidth: 1))
                    } else {
                        icon
                            .glassEffect(.regular.interactive(), in: .circle)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityLabel("关闭")

                Spacer()

                Text("\(currentIndex + 1) / \(state.images.count)")
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(.white.opacity(0.9))

                Spacer()

                Color.clear.frame(width: 44, height: 44)
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
        }
        #else
        NavigationStack {
            ZStack {
                SeeCueColor.canvas
                if state.images.indices.contains(currentIndex),
                   let nsImage = NSImage(data: state.images[currentIndex]) {
                    Image(nsImage: nsImage)
                        .resizable()
                        .scaledToFit()
                        .padding(20)
                }
            }
            .navigationTitle("查看截图（\(currentIndex + 1) / \(state.images.count)）")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("完成") { dismiss() }
                        .keyboardShortcut(.cancelAction)
                }
                if state.images.count > 1 {
                    ToolbarItemGroup(placement: .primaryAction) {
                        Button {
                            currentIndex = max(0, currentIndex - 1)
                        } label: {
                            Image(systemName: "chevron.left")
                        }
                        .disabled(currentIndex == 0)
                        .keyboardShortcut(.leftArrow, modifiers: [])

                        Button {
                            currentIndex = min(state.images.count - 1, currentIndex + 1)
                        } label: {
                            Image(systemName: "chevron.right")
                        }
                        .disabled(currentIndex >= state.images.count - 1)
                        .keyboardShortcut(.rightArrow, modifiers: [])
                    }
                }
            }
        }
        .frame(width: 760, height: 580)
        #endif
    }
}

#if os(iOS)
private struct ZoomableImageSlide: View {
    let data: Data
    @State private var scale: CGFloat = 1.0
    @State private var lastScale: CGFloat = 1.0

    var body: some View {
        if let uiImage = UIImage(data: data) {
            Image(uiImage: uiImage)
                .resizable()
                .scaledToFit()
                .scaleEffect(scale)
                .gesture(
                    MagnificationGesture()
                        .onChanged { value in
                            scale = max(1.0, min(4.0, lastScale * value))
                        }
                        .onEnded { _ in
                            lastScale = scale
                            if scale <= 1.05 {
                                withAnimation(.snappy(duration: 0.2)) {
                                    scale = 1.0
                                    lastScale = 1.0
                                }
                            }
                        }
                )
                .onTapGesture(count: 2) {
                    withAnimation(.snappy(duration: 0.2)) {
                        if scale > 1.2 {
                            scale = 1.0
                            lastScale = 1.0
                        } else {
                            scale = 2.2
                            lastScale = 2.2
                        }
                    }
                }
        }
    }
}
#endif

// MARK: - User Message Row

public struct AgentUserMessageRow: View {
    public let message: AgentMessageRecord
    public let loadImageData: (String) async -> Data?
    public let onCopy: (String) -> Void
    public let onEditResend: (AgentMessageRecord) -> Void
    public let onOpenImages: ([Data], Int) -> Void
    public let onOpenSeeCueLink: ((URL) -> Void)?

    @State private var loadedImages: [Data] = []
    @State private var isHovered = false
    @State private var isHandoffExpanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
        message: AgentMessageRecord,
        loadImageData: @escaping (String) async -> Data?,
        onCopy: @escaping (String) -> Void,
        onEditResend: @escaping (AgentMessageRecord) -> Void,
        onOpenImages: @escaping ([Data], Int) -> Void,
        onOpenSeeCueLink: ((URL) -> Void)? = nil
    ) {
        self.message = message
        self.loadImageData = loadImageData
        self.onCopy = onCopy
        self.onEditResend = onEditResend
        self.onOpenImages = onOpenImages
        self.onOpenSeeCueLink = onOpenSeeCueLink
    }

    private var coachHandoffArtifact: AgentCoachHandoffArtifact? {
        for artifact in message.artifacts {
            if case .coachHandoff(let handoff) = artifact {
                return handoff
            }
        }
        return nil
    }

    public var body: some View {
        VStack(alignment: .trailing, spacing: SeeCueSpace.xs) {
            if let handoff = coachHandoffArtifact {
                coachHandoffPill(handoff)
            }

            if !message.attachments.isEmpty {
                imageGrid
            }

            if !message.content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                HStack(alignment: .center, spacing: 6) {
                    #if os(macOS)
                    if isHovered {
                        HStack(spacing: 2) {
                            hoverIconButton(symbol: "doc.on.doc", help: "复制") {
                                onCopy(message.content)
                            }
                            hoverIconButton(symbol: "pencil", help: "编辑后重发") {
                                onEditResend(message)
                            }
                        }
                        .transition(.opacity)
                    }
                    #endif

                    bubbleView
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        #if os(macOS)
        .onHover { hovering in
            withAnimation(reduceMotion ? .easeInOut(duration: 0.12) : .easeInOut(duration: 0.16)) {
                isHovered = hovering
            }
        }
        #endif
        .task(id: message.attachments.map(\.assetId)) {
            guard !message.attachments.isEmpty else {
                loadedImages = []
                return
            }
            var dataList: [Data] = []
            for attachment in message.attachments {
                if let data = await loadImageData(attachment.assetId) {
                    dataList.append(data)
                }
            }
            loadedImages = dataList
        }
    }

    private func coachHandoffPill(_ handoff: AgentCoachHandoffArtifact) -> some View {
        let rawWho = handoff.contactNickname?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let who = handoff.source == "contact_coach"
            ? (rawWho.isEmpty ? "联系人" : rawWho)
            : "召唤军师"
        let verNum = handoff.versionNumber ?? 1
        let versionPart = verNum > 1 ? " · 第 \(verNum) 版" : ""
        let previewText = ContextAssembler.clipForBudget(
            handoff.inputContext.split(whereSeparator: { $0.isWhitespace }).joined(separator: " "),
            maxLength: 160
        )
        return VStack(alignment: .trailing, spacing: 6) {
            Button {
                PlatformHaptics.selection()
                withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                    isHandoffExpanded.toggle()
                }
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "arrow.turn.down.right")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(SeeCueColor.accentFg)
                    Text("引用了「帮我回」· \(who)\(versionPart)")
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .monospacedDigit()
                    Image(systemName: isHandoffExpanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 9, weight: .semibold))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(SeeCueColor.surface, in: Capsule())
                .overlay(Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1))
            }
            .buttonStyle(.plain)

            if isHandoffExpanded {
                VStack(alignment: .leading, spacing: 8) {
                    if !previewText.isEmpty {
                        Text("\(Text("原话：").foregroundStyle(SeeCueColor.fgSubtle))\(Text(previewText).foregroundStyle(SeeCueColor.fgMuted))")
                            .font(.caption)
                            .lineLimit(4)
                    }
                    if !handoff.output.options.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            ForEach(Array(handoff.output.options.enumerated()), id: \.offset) { idx, opt in
                                let joined = opt.messages.joined(separator: " / ")
                                Text("\(Text("\(idx + 1). \(opt.riskLabel)：").foregroundStyle(SeeCueColor.fgSubtle))\(Text(joined).foregroundStyle(SeeCueColor.fgSecondary))")
                                    .font(.caption)
                                    .lineLimit(3)
                            }
                        }
                    }
                    if let link = handoff.link,
                       let url = URL(string: link.href),
                       let onOpenSeeCueLink {
                        Button {
                            PlatformHaptics.selection()
                            onOpenSeeCueLink(url)
                        } label: {
                            HStack(spacing: 4) {
                                Text(link.label)
                                Image(systemName: "arrow.right")
                                    .font(.system(size: 9, weight: .semibold))
                            }
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SeeCueColor.accentFg)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .frame(maxWidth: 320, alignment: .leading)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                )
                .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .topTrailing)))
            }
        }
    }

    private var bubbleView: some View {
        let shape = UnevenRoundedRectangle(
            topLeadingRadius: SeeCueRadius.bubble,
            bottomLeadingRadius: SeeCueRadius.bubble,
            bottomTrailingRadius: SeeCueRadius.bubble,
            topTrailingRadius: SeeCueRadius.bubbleTail
        )

        let textView = Text(message.content)
            .font(.body)
            .foregroundStyle(SeeCueColor.fg)
            .lineSpacing(4)
            .textSelection(.enabled)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(SeeCueColor.bubbleUserBg, in: shape)
            .contextMenu {
                Button {
                    onCopy(message.content)
                } label: {
                    Label("复制", systemImage: "doc.on.doc")
                }
                Button {
                    onEditResend(message)
                } label: {
                    Label("编辑后重发", systemImage: "pencil")
                }
            }

        #if os(iOS)
        return textView
            .containerRelativeFrame(.horizontal, alignment: .trailing) { width, _ in
                min(width * SeeCueLayout.bubbleMaxFraction, SeeCueLayout.readableWidth * SeeCueLayout.bubbleMaxFraction)
            }
        #else
        return textView
            .frame(maxWidth: SeeCueLayout.bubbleMaxWidthMac, alignment: .trailing)
        #endif
    }

    @ViewBuilder
    private var imageGrid: some View {
        let total = message.attachments.count
        let visibleCount = min(4, loadedImages.count)
        let extra = max(0, total - 4)

        if loadedImages.isEmpty {
            HStack(spacing: 6) {
                ForEach(0..<min(4, total), id: \.self) { _ in
                    RoundedRectangle(cornerRadius: SeeCueRadius.thumb, style: .continuous)
                        .fill(SeeCueColor.surface2)
                        .frame(width: 72, height: 72)
                        .overlay(
                            Image(systemName: "photo")
                                .foregroundStyle(SeeCueColor.fgSubtle)
                        )
                }
            }
        } else if total == 1, let first = loadedImages.first {
            Button {
                onOpenImages(loadedImages, 0)
            } label: {
                PlatformDataImage(data: first)
                    .frame(maxWidth: 220, maxHeight: 280)
                    .clipShape(RoundedRectangle(cornerRadius: SeeCueRadius.thumb, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: SeeCueRadius.thumb, style: .continuous)
                            .strokeBorder(SeeCueColor.line, lineWidth: 1)
                    )
            }
            .buttonStyle(.plain)
            .accessibilityLabel("聊天截图 1，共 1 张")
        } else if total == 2 {
            let size: CGFloat = platformThumbSize(twoUp: true)
            HStack(spacing: 6) {
                ForEach(0..<visibleCount, id: \.self) { idx in
                    thumbButton(idx: idx, size: size, total: total, overlayCount: 0)
                }
            }
        } else {
            let size: CGFloat = platformThumbSize(twoUp: false)
            LazyVGrid(
                columns: [GridItem(.fixed(size), spacing: 6), GridItem(.fixed(size), spacing: 6)],
                spacing: 6
            ) {
                ForEach(0..<visibleCount, id: \.self) { idx in
                    let isLastWithExtra = (idx == 3 && extra > 0)
                    thumbButton(idx: idx, size: size, total: total, overlayCount: isLastWithExtra ? extra : 0)
                }
            }
            .frame(width: size * 2 + 6, alignment: .trailing)
        }
    }

    private func platformThumbSize(twoUp: Bool) -> CGFloat {
        #if os(iOS)
        return twoUp ? 112 : 96
        #else
        return twoUp ? 128 : 112
        #endif
    }

    private func thumbButton(idx: Int, size: CGFloat, total: Int, overlayCount: Int) -> some View {
        Button {
            onOpenImages(loadedImages, idx)
        } label: {
            ZStack {
                PlatformDataImage(data: loadedImages[idx])
                    .frame(width: size, height: size)
                if overlayCount > 0 {
                    SeeCueColor.fg.opacity(0.55)
                    Text("+\(overlayCount)")
                        .font(.caption.weight(.medium).monospacedDigit())
                        .foregroundStyle(SeeCueColor.onAccent)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: SeeCueRadius.thumb, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: SeeCueRadius.thumb, style: .continuous)
                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .accessibilityLabel("聊天截图 \(idx + 1)，共 \(total) 张")
    }

    private func hoverIconButton(symbol: String, help: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 12))
                .foregroundStyle(SeeCueColor.fgSubtle)
                .frame(width: 24, height: 24)
        }
        .buttonStyle(.plain)
        .help(help)
    }
}

// MARK: - Assistant Message Row (Unboxed)

public struct AgentAssistantMessageRow: View {
    public let message: AgentMessageRecord
    public let isStreaming: Bool
    public let isLastAssistant: Bool
    public let liveStatusLabel: String?
    public let liveStatusStep: Int
    public let contacts: [ContactSummary]
    public let needsAIKey: Bool
    public let pendingConfirmIds: Set<String>
    public let confirmErrorsById: [String: String]
    public let lessonsForContact: (String) -> [EpisodicLessonRecord]
    public let jobStateForArtifact: (AgentSocialCollectArtifact) -> SocialCollectJobState
    public let analysisStateForArtifact: (String) -> SocialCollectAnalysisState
    public let hasSavedLoginForPlatform: (SocialPlatform) -> Bool
    public let activeSheetArtifactId: String?

    public let onOpenSeeCueLink: (URL) -> Void
    public let onOpenQuickKey: () -> Void
    public let onCopy: (String) -> Void
    public let onRetry: () -> Void
    public let onRegenerate: () -> Void
    public let onTestDraft: (String) -> Void
    public let onSaveCoachToContact: ((AgentCoachArtifact) -> Void)?
    public let onSaveLesson: ((String, SuggestedLesson) async throws -> Void)?
    public let onDeleteLesson: ((String, String) async throws -> Void)?
    public let onOpenDetail: (AgentArtifactDetailItem) -> Void
    public let onConfirmDecision: (String, AgentConfirmationDecision) -> Void
    public let onConfirmationExpired: (String) -> Void
    public let onOpenSocialSheet: (AgentSocialCollectArtifact) -> Void
    public let onCancelSocialJob: (AgentSocialCollectArtifact) -> Void
    public let onUseScreenshotFallback: () -> Void
    public let onAnalyzeSnapshot: (SocialCollectJobState, String) -> Void

    @State private var copyFeedback = CueCopyFeedback()
    @State private var isHovered = false

    public init(
        message: AgentMessageRecord,
        isStreaming: Bool,
        isLastAssistant: Bool,
        liveStatusLabel: String?,
        liveStatusStep: Int,
        contacts: [ContactSummary],
        needsAIKey: Bool,
        pendingConfirmIds: Set<String>,
        confirmErrorsById: [String: String],
        lessonsForContact: @escaping (String) -> [EpisodicLessonRecord],
        jobStateForArtifact: @escaping (AgentSocialCollectArtifact) -> SocialCollectJobState,
        analysisStateForArtifact: @escaping (String) -> SocialCollectAnalysisState,
        hasSavedLoginForPlatform: @escaping (SocialPlatform) -> Bool,
        activeSheetArtifactId: String?,
        onOpenSeeCueLink: @escaping (URL) -> Void,
        onOpenQuickKey: @escaping () -> Void,
        onCopy: @escaping (String) -> Void,
        onRetry: @escaping () -> Void,
        onRegenerate: @escaping () -> Void,
        onTestDraft: @escaping (String) -> Void,
        onSaveCoachToContact: ((AgentCoachArtifact) -> Void)? = nil,
        onSaveLesson: ((String, SuggestedLesson) async throws -> Void)? = nil,
        onDeleteLesson: ((String, String) async throws -> Void)? = nil,
        onOpenDetail: @escaping (AgentArtifactDetailItem) -> Void,
        onConfirmDecision: @escaping (String, AgentConfirmationDecision) -> Void,
        onConfirmationExpired: @escaping (String) -> Void,
        onOpenSocialSheet: @escaping (AgentSocialCollectArtifact) -> Void,
        onCancelSocialJob: @escaping (AgentSocialCollectArtifact) -> Void = { _ in },
        onUseScreenshotFallback: @escaping () -> Void,
        onAnalyzeSnapshot: @escaping (SocialCollectJobState, String) -> Void
    ) {
        self.message = message
        self.isStreaming = isStreaming
        self.isLastAssistant = isLastAssistant
        self.liveStatusLabel = liveStatusLabel
        self.liveStatusStep = liveStatusStep
        self.contacts = contacts
        self.needsAIKey = needsAIKey
        self.pendingConfirmIds = pendingConfirmIds
        self.confirmErrorsById = confirmErrorsById
        self.lessonsForContact = lessonsForContact
        self.jobStateForArtifact = jobStateForArtifact
        self.analysisStateForArtifact = analysisStateForArtifact
        self.hasSavedLoginForPlatform = hasSavedLoginForPlatform
        self.activeSheetArtifactId = activeSheetArtifactId
        self.onOpenSeeCueLink = onOpenSeeCueLink
        self.onOpenQuickKey = onOpenQuickKey
        self.onCopy = onCopy
        self.onRetry = onRetry
        self.onRegenerate = onRegenerate
        self.onTestDraft = onTestDraft
        self.onSaveCoachToContact = onSaveCoachToContact
        self.onSaveLesson = onSaveLesson
        self.onDeleteLesson = onDeleteLesson
        self.onOpenDetail = onOpenDetail
        self.onConfirmDecision = onConfirmDecision
        self.onConfirmationExpired = onConfirmationExpired
        self.onOpenSocialSheet = onOpenSocialSheet
        self.onCancelSocialJob = onCancelSocialJob
        self.onUseScreenshotFallback = onUseScreenshotFallback
        self.onAnalyzeSnapshot = onAnalyzeSnapshot
    }

    private var cardArtifacts: [AgentArtifact] {
        // 同一消息中若已包含对应 snapshotId 的社媒采集卡，该卡片内部会直接呈现分析结果，
        // 避免与持久化的同 snapshotId 分析卡上下叠出两张重复卡片。
        var collectSnapshotIds = Set<String>()
        for artifact in message.artifacts {
            if case .socialCollectJob(let jobArtifact) = artifact {
                let job = jobStateForArtifact(jobArtifact)
                if let sid = job.snapshotId, !sid.isEmpty {
                    collectSnapshotIds.insert(sid)
                }
                if let initialSid = jobArtifact.initialJob.snapshotId, !initialSid.isEmpty {
                    collectSnapshotIds.insert(initialSid)
                }
            }
        }
        return message.artifacts.filter {
            switch $0 {
            case .mutation, .coachHandoff, .unknown:
                return false
            case .socialAnalysisResult(let analysis):
                return !collectSnapshotIds.contains(analysis.snapshotId)
            default:
                return true
            }
        }
    }

    private var mutations: [AgentMutationArtifact] {
        message.artifacts.compactMap {
            if case .mutation(let m) = $0 { return m }
            return nil
        }
    }

    private var hasText: Bool {
        !message.content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: SeeCueSpace.md) {
            if isStreaming || !message.toolCalls.isEmpty {
                AgentToolTraceView(
                    traces: message.toolCalls,
                    isRunning: isStreaming,
                    liveStatusLabel: liveStatusLabel,
                    liveStatusStep: liveStatusStep
                )
            }

            if hasText {
                AgentMarkdownView(
                    markdown: message.content,
                    isStreaming: isStreaming,
                    onOpenSeeCueLink: onOpenSeeCueLink
                )
            } else if isStreaming && message.toolCalls.isEmpty && cardArtifacts.isEmpty {
                SeeCueDotsView(active: true, dotSize: 5)
                    .padding(.vertical, 6)
            }

            if !cardArtifacts.isEmpty {
                VStack(alignment: .leading, spacing: SeeCueSpace.md) {
                    ForEach(cardArtifacts) { artifact in
                        renderArtifact(artifact)
                    }
                }
            }

            if !mutations.isEmpty {
                AgentMutationStripView(
                    mutations: mutations,
                    onOpenLink: onOpenSeeCueLink
                )
            }

            if !message.links.isEmpty {
                AgentSmartActionLinksView(
                    links: message.links,
                    artifacts: message.artifacts,
                    contacts: contacts,
                    onOpenLink: onOpenSeeCueLink
                )
            }

            statusRow

            if !isStreaming && (hasText || isLastAssistant) {
                footerActions
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        #if os(macOS)
        .onHover { hovering in
            withAnimation(.easeInOut(duration: 0.15)) {
                isHovered = hovering
            }
        }
        #endif
    }

    @ViewBuilder
    private func renderArtifact(_ artifact: AgentArtifact) -> some View {
        switch artifact {
        case .coachResult(let a):
            let exists = a.contactId.map { cid in contacts.contains(where: { $0.id == cid }) } ?? false
            CoachArtifactCard(
                artifact: a,
                contactExists: exists,
                onTestDraft: { draft in onTestDraft("帮我看看这句发出去怎么样：「\(draft)」") },
                onSaveToContact: onSaveCoachToContact,
                onOpenDetail: { onOpenDetail(.coach(a)) },
                onOpenLink: onOpenSeeCueLink
            )

        case .sandboxResult(let a):
            let exists = a.contactId.map { cid in contacts.contains(where: { $0.id == cid }) } ?? false
            SandboxArtifactCard(
                artifact: a,
                contactExists: exists,
                onRetestRewrite: { rewrite in onTestDraft("再帮我看看这句：「\(rewrite)」") },
                onOpenDetail: { onOpenDetail(.sandbox(a)) },
                onOpenLink: onOpenSeeCueLink
            )

        case .postmortemResult(let a):
            let exists = contacts.contains(where: { $0.id == a.contactId })
            PostmortemArtifactCard(
                artifact: a,
                contactExists: exists,
                existingLessons: lessonsForContact(a.contactId),
                onSaveLesson: onSaveLesson,
                onDeleteLesson: onDeleteLesson,
                onOpenDetail: { onOpenDetail(.postmortem(a)) },
                onOpenLink: onOpenSeeCueLink
            )

        case .socialCollectJob(let a):
            let job = jobStateForArtifact(a)
            let analysis = analysisStateForArtifact(a.id)
            SocialCollectArtifactCard(
                artifact: a,
                jobState: job,
                analysisState: analysis,
                hasSavedLogin: hasSavedLoginForPlatform(a.platform),
                isSheetOpen: activeSheetArtifactId == a.id,
                needsAIKey: needsAIKey,
                onOpenSheet: { onOpenSocialSheet(a) },
                onCancel: { onCancelSocialJob(a) },
                onUseScreenshot: onUseScreenshotFallback,
                onAnalyzeSnapshot: { onAnalyzeSnapshot(job, a.id) },
                onOpenQuickKey: onOpenQuickKey,
                onOpenLink: onOpenSeeCueLink
            )

        case .socialAnalysisResult(let a):
            SocialAnalysisArtifactCard(
                artifact: a,
                onOpenLink: onOpenSeeCueLink
            )

        case .confirmation(let a):
            ConfirmationArtifactCard(
                artifact: a,
                isSubmitting: pendingConfirmIds.contains(a.confirmationId),
                errorMessage: confirmErrorsById[a.confirmationId],
                onDecision: { decision in
                    onConfirmDecision(a.confirmationId, decision)
                },
                onExpired: {
                    onConfirmationExpired(a.confirmationId)
                },
                onOpenLink: onOpenSeeCueLink
            )

        case .mutation, .coachHandoff, .unknown:
            EmptyView()
        }
    }

    @ViewBuilder
    private var statusRow: some View {
        if !isStreaming {
            switch message.status {
            case .aborted:
                HStack(spacing: 8) {
                    Text(message.errorMessage == "已停止生成" ? "已停止" : (message.errorMessage ?? "上次生成已中断"))
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                    if message.errorMessage != "已停止生成" {
                        Button {
                            onRetry()
                        } label: {
                            Label("重试", systemImage: "arrow.counterclockwise")
                        }
                        .buttonStyle(ArtifactGhostButtonStyle())
                    }
                }
            case .error:
                HStack(spacing: 8) {
                    Image(systemName: "exclamationmark.circle")
                        .font(.system(size: 13))
                        .foregroundStyle(SeeCueColor.danger)
                    Text(message.errorMessage ?? "这次没连上，再试一次吧")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.danger)
                    Button {
                        onRetry()
                    } label: {
                        Label("重试", systemImage: "arrow.counterclockwise")
                    }
                    .buttonStyle(ArtifactGhostButtonStyle())
                }
            case .streaming:
                // 残留 streaming 状态（例如异常退出后恢复）
                HStack(spacing: 8) {
                    Text("上次生成已中断")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                    Button {
                        onRetry()
                    } label: {
                        Label("重试", systemImage: "arrow.counterclockwise")
                    }
                    .buttonStyle(ArtifactGhostButtonStyle())
                }
            case .completed:
                EmptyView()
            }
        }
    }

    private var footerActions: some View {
        let shouldShow: Bool = {
            #if os(iOS)
            return true
            #else
            return isHovered
            #endif
        }()
        let copyKey = "msg-copy-\(message.id)"
        let copied = copyFeedback.isCopied(copyKey)

        return HStack(spacing: 4) {
            if hasText {
                Button {
                    copyFeedback.copy(key: copyKey, messages: [message.content]) { text in
                        onCopy(text)
                    }
                } label: {
                    Image(systemName: copied ? "checkmark" : "doc.on.doc")
                        .font(.system(size: 12, weight: copied ? .semibold : .regular))
                        .foregroundStyle(copied ? SeeCueColor.success : SeeCueColor.fgSubtle)
                        .symbolEffect(.bounce, value: copyFeedback.bounceToken)
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
                .help("复制正文")
                .accessibilityLabel("复制正文")
            }

            if isLastAssistant {
                Button {
                    PlatformHaptics.selection()
                    onRegenerate()
                } label: {
                    Image(systemName: "arrow.counterclockwise")
                        .font(.system(size: 12))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
                .help("重新生成")
                .accessibilityLabel("重新生成")
            }
        }
        .opacity(shouldShow ? 1 : 0)
        .frame(height: 28)
    }
}
