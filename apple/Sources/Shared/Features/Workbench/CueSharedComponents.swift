import SwiftUI

// MARK: - Draft Models

struct CueCoachDraft: Equatable {
    var context: String = ""
    var goal: String = ""
    var images: [Data] = []
}

struct CueSandboxDraft: Equatable {
    var draft: String = ""
    var background: String = ""
    var worry: String = ""
    var images: [Data] = []
    var originSimId: String?
    var originLabel: String?
}

struct CuePostmortemDraft: Equatable {
    var context: String = ""
    var focus: String = ""
    var images: [Data] = []
}

// MARK: - Copy & Formatting Helpers

enum CueCopy {
    static let exampleChips: [(label: String, text: String)] = [
        (
            "对方只回“嗯嗯最近好忙”",
            "对方：嗯嗯最近好忙\n（之前聊到周末要不要一起吃饭，隔了半天只回了这句）"
        ),
        (
            "刚加上想自然开场",
            "刚通过好友，还没开始聊。对方朋友圈发了只很可爱的橘猫，也挺喜欢喝手冲。"
        ),
    ]

    static let postmortemFocusChips: [String] = [
        "从哪句开始变冷的",
        "我有没有太急或踩雷",
        "有没有错过拉近机会",
        "为什么这次聊得很顺",
    ]

    static func loadingStages(mode: SimulationMode, hasImages: Bool) -> [String] {
        switch (mode, hasImages) {
        case (.coach, true):
            return [
                "正在看你贴的聊天截图…",
                "先读懂 TA 这句话里的潜台词和温度…",
                "掂量一下现在说话的分寸…",
                "按你的口吻拟 3 句顺口的回法…",
            ]
        case (.coach, false):
            return [
                "先读懂 TA 这句话里的潜台词和温度…",
                "掂量一下现在说话的分寸…",
                "按你的口吻拟 3 句顺口的回法…",
            ]
        case (.sandbox, true):
            return [
                "正在看你贴的聊天截图…",
                "模拟 TA 看到这句时的第一反应…",
                "帮你看看有没有容易被误会的地方…",
                "顺手准备一版更顺口的改法…",
            ]
        case (.sandbox, false):
            return [
                "模拟 TA 看到这句时的第一反应…",
                "帮你看看有没有容易被误会的地方…",
                "顺手准备一版更顺口的改法…",
            ]
        case (.postmortem, true):
            return [
                "正在看你贴的聊天截图…",
                "顺着对话找情绪变化的那几句…",
                "整理下次可以直接用的经验…",
            ]
        case (.postmortem, false):
            return [
                "顺着对话找情绪变化的那几句…",
                "看看有没有错过的小信号…",
                "整理下次可以直接用的经验…",
            ]
        }
    }

    static func formatShortDateTime(_ unixMs: Int64) -> String {
        let formatter = DateFormatter()
        formatter.dateFormat = "MM-dd HH:mm"
        return formatter.string(from: unixMs.unixMillisecondsDate)
    }

    static func lessonFingerprint(polarity: LessonPolarity, rule: String) -> String {
        ContextAssembler.normalizeLessonRuleFingerprint(polarity: polarity, actionableRule: rule)
    }

    static func parseSandboxInputContext(_ raw: String) -> (draftMessage: String, chatContext: String) {
        let primaryMarker = ContextAssembler.sandboxDraftPrefix
        let fallbackMarker = "【我准备发】"
        let bgMarker = "【聊天背景】"
        let draftRange = raw.range(of: primaryMarker) ?? raw.range(of: fallbackMarker)
        if let draftRange {
            let afterDraft = raw[draftRange.upperBound...]
            if let sepRange = afterDraft.range(of: ContextAssembler.sandboxContextSeparator) {
                let draft = afterDraft[..<sepRange.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
                let bg = afterDraft[sepRange.upperBound...].trimmingCharacters(in: .whitespacesAndNewlines)
                return (draft, bg)
            }
            if let bgRange = afterDraft.range(of: bgMarker) {
                let draft = afterDraft[..<bgRange.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
                let bg = afterDraft[bgRange.upperBound...].trimmingCharacters(in: .whitespacesAndNewlines)
                return (draft, bg)
            }
            return (afterDraft.trimmingCharacters(in: .whitespacesAndNewlines), "")
        }
        return (raw.trimmingCharacters(in: .whitespacesAndNewlines), "")
    }
}

// MARK: - CueLoadingView

/// 黑猫思考态 + 三点标识 + 每 2.2s 平滑轮换阶段文案。
struct CueLoadingView: View {
    let stages: [String]
    @State private var stageIndex = 0

    var body: some View {
        VStack(spacing: 14) {
            SeeCueCatHeadView(mood: .thinking, size: 52)
            SeeCueDotsView(active: true, dotSize: 6)
            Text(stages.indices.contains(stageIndex) ? stages[stageIndex] : (stages.first ?? "正在想…"))
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fgMuted)
                .multilineTextAlignment(.center)
                .contentTransition(.opacity)
                .id(stageIndex)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(.horizontal, 24)
        .padding(.vertical, 60)
        .task(id: stages) {
            stageIndex = 0
            guard stages.count > 1 else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(2200))
                guard !Task.isCancelled else { return }
                withAnimation(.easeInOut(duration: 0.25)) {
                    stageIndex = (stageIndex + 1) % stages.count
                }
            }
        }
    }
}

// MARK: - CueComposerPanel

/// 闪回提词与联系人工作台共用的输入面板（暖纸圆角盒 / 侧栏嵌入）。
struct CueComposerPanel: View {
    enum Style {
        case hero
        case sidebar
        case sheet
    }

    let style: Style
    let mode: SimulationMode
    let isQuickCue: Bool
    @Binding var stage: RelationshipStage
    @Binding var coachDraft: CueCoachDraft
    @Binding var sandboxDraft: CueSandboxDraft
    @Binding var postmortemDraft: CuePostmortemDraft

    let isRunning: Bool
    let errorMessage: String?
    let contextHint: String?
    let onContextHintTap: (() -> Void)?
    let onFocusChange: ((Bool) -> Void)?
    let onSubmit: () -> Void

    @State private var showExtraDetails = false
    @FocusState private var isPrimaryFieldFocused: Bool

    init(
        style: Style,
        mode: SimulationMode,
        isQuickCue: Bool,
        stage: Binding<RelationshipStage>,
        coachDraft: Binding<CueCoachDraft>,
        sandboxDraft: Binding<CueSandboxDraft>,
        postmortemDraft: Binding<CuePostmortemDraft>,
        isRunning: Bool,
        errorMessage: String?,
        contextHint: String? = nil,
        onContextHintTap: (() -> Void)? = nil,
        onFocusChange: ((Bool) -> Void)? = nil,
        onSubmit: @escaping () -> Void
    ) {
        self.style = style
        self.mode = mode
        self.isQuickCue = isQuickCue
        self._stage = stage
        self._coachDraft = coachDraft
        self._sandboxDraft = sandboxDraft
        self._postmortemDraft = postmortemDraft
        self.isRunning = isRunning
        self.errorMessage = errorMessage
        self.contextHint = contextHint
        self.onContextHintTap = onContextHintTap
        self.onFocusChange = onFocusChange
        self.onSubmit = onSubmit
    }

    private var canSubmit: Bool {
        switch mode {
        case .coach:
            return !coachDraft.context.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !coachDraft.images.isEmpty
        case .sandbox:
            return !sandboxDraft.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        case .postmortem:
            return !postmortemDraft.context.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !postmortemDraft.images.isEmpty
        }
    }

    private var submitTitle: String {
        switch mode {
        case .coach: return isRunning ? "正在拟回法…" : "帮我想怎么回"
        case .sandbox: return isRunning ? "正在看反应…" : "发前看看反应"
        case .postmortem: return isRunning ? "正在复盘…" : "开始复盘"
        }
    }

    private var placeholderText: String {
        switch mode {
        case .coach:
            return "粘贴 TA 刚发来的话，或者直接贴一张聊天截图…"
        case .sandbox:
            return "输入你准备发的那句话，我先帮你看看反应…"
        case .postmortem:
            return "贴一段聊完或聊冷的对话记录，找出情绪转折…"
        }
    }

    private var activeImagesBinding: Binding<[Data]> {
        switch mode {
        case .coach: return $coachDraft.images
        case .sandbox: return $sandboxDraft.images
        case .postmortem: return $postmortemDraft.images
        }
    }

    private var activeTextBinding: Binding<String> {
        switch mode {
        case .coach: return $coachDraft.context
        case .sandbox: return $sandboxDraft.draft
        case .postmortem: return $postmortemDraft.context
        }
    }

    private var editorMinHeight: CGFloat {
        switch style {
        case .hero: return 118
        case .sidebar: return 128
        case .sheet: return 112
        }
    }

    var body: some View {
        let inner = VStack(alignment: .leading, spacing: 12) {
            if let contextHint {
                Button {
                    onContextHintTap?()
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "sparkles")
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(SeeCueColor.accentFg)
                        Text(contextHint)
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .monospacedDigit()
                            .lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 2)
                }
                .buttonStyle(.plain)
            }

            if mode == .sandbox, let originLabel = sandboxDraft.originLabel {
                HStack(spacing: 6) {
                    WarmTagPill(text: "测一版：\(originLabel)", systemImage: "arrow.uturn.right")
                    Spacer(minLength: 0)
                    Button("清除") {
                        sandboxDraft.originLabel = nil
                        sandboxDraft.originSimId = nil
                    }
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .buttonStyle(.plain)
                }
            }

            // 主输入区（隐藏系统 TextEditor 默认底色）
            ZStack(alignment: .topLeading) {
                if activeTextBinding.wrappedValue.isEmpty {
                    Text(placeholderText)
                        .font(.body)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 8)
                        .allowsHitTesting(false)
                }

                TextEditor(text: activeTextBinding)
                    .font(.body)
                    .foregroundStyle(SeeCueColor.fg)
                    .scrollContentBackground(.hidden)
                    .background(Color.clear)
                    .frame(minHeight: editorMinHeight, maxHeight: style == .hero ? 200 : 240)
                    .focused($isPrimaryFieldFocused)
            }

            ImageAttachmentBar(images: activeImagesBinding, maxCount: 6)

            // 可展开的补充说明
            DisclosureGroup(isExpanded: $showExtraDetails) {
                VStack(alignment: .leading, spacing: 10) {
                    switch mode {
                    case .coach:
                        labeledInput(
                            title: "你想达成什么（可选）",
                            placeholder: "比如：自然接话别冷场 / 顺势约周末",
                            text: $coachDraft.goal
                        )
                    case .sandbox:
                        labeledInput(
                            title: "前面聊了什么（可选）",
                            placeholder: "简短补一句聊天背景，预判会更准",
                            text: $sandboxDraft.background
                        )
                        labeledInput(
                            title: "最担心什么（可选）",
                            placeholder: "比如：会不会显得太急或像查户口",
                            text: $sandboxDraft.worry
                        )
                    case .postmortem:
                        labeledInput(
                            title: "想重点看哪（可选）",
                            placeholder: "比如：从哪句开始变冷的",
                            text: $postmortemDraft.focus
                        )
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ForEach(CueCopy.postmortemFocusChips, id: \.self) { chip in
                                    Button {
                                        postmortemDraft.focus = chip
                                    } label: {
                                        Text(chip)
                                            .font(.caption)
                                            .foregroundStyle(SeeCueColor.fgMuted)
                                            .padding(.horizontal, 9)
                                            .padding(.vertical, 4)
                                            .background(SeeCueColor.surface, in: Capsule())
                                            .overlay(Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }
                }
                .padding(.top, 8)
            } label: {
                Text(mode == .sandbox ? "补一句背景或顾虑" : "补充一点想法")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .tint(SeeCueColor.fgSubtle)

            if let errorMessage, !errorMessage.isEmpty {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "exclamationmark.circle.fill")
                        .font(.system(size: 13))
                        .foregroundStyle(SeeCueColor.danger)
                        .padding(.top, 1)
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.danger)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(SeeCueColor.dangerSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }

            HairlineDivider()

            HStack(spacing: 10) {
                if isQuickCue {
                    Menu {
                        ForEach(RelationshipStage.allCases) { item in
                            Button {
                                PlatformHaptics.selection()
                                stage = item
                            } label: {
                                Label {
                                    VStack(alignment: .leading) {
                                        Text(item.displayName)
                                        Text(item.subtitle)
                                    }
                                } icon: {
                                    Image(systemName: item == stage ? "checkmark" : item.symbolName)
                                }
                            }
                        }
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: stage.symbolName)
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(SeeCueColor.accentFg)
                            Text(stage.displayName)
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SeeCueColor.fgSecondary)
                            Image(systemName: "chevron.down")
                                .font(.system(size: 9, weight: .semibold))
                                .foregroundStyle(SeeCueColor.fgSubtle)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(SeeCueColor.surface, in: Capsule())
                        .overlay(Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1))
                        .fixedSize()
                    }
                    #if os(macOS)
                    .menuStyle(.borderlessButton)
                    #endif
                } else {
                    Text(mode.subtitle)
                        .font(.caption2)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .lineLimit(1)
                }

                Spacer(minLength: 4)

                Button {
                    isPrimaryFieldFocused = false
                    PlatformHaptics.lightImpact()
                    onSubmit()
                } label: {
                    HStack(spacing: 6) {
                        if isRunning {
                            ProgressView()
                                .controlSize(.small)
                        } else {
                            Image(systemName: "sparkles")
                                .font(.system(size: 12, weight: .semibold))
                        }
                        Text(submitTitle)
                            .font(.subheadline.weight(.medium))
                    }
                    .padding(.horizontal, 4)
                    .padding(.vertical, 2)
                }
                .buttonStyle(.glassProminent)
                .tint(SeeCueColor.accent)
                .disabled(!canSubmit || isRunning)
            }
        }
        .onChange(of: isPrimaryFieldFocused) { _, focused in
            onFocusChange?(focused)
        }

        switch style {
        case .hero:
            inner
                .padding(16)
                .background(SeeCueColor.elevated, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .strokeBorder(isPrimaryFieldFocused ? SeeCueColor.accentBorder : SeeCueColor.lineStrong, lineWidth: 1)
                )
        case .sidebar:
            ScrollView {
                inner
                    .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(SeeCueColor.canvas)
        case .sheet:
            ScrollView {
                inner
                    .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .warmPaperCanvas()
        }
    }

    private func labeledInput(title: String, placeholder: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption2)
                .foregroundStyle(SeeCueColor.fgSubtle)
            TextField(placeholder, text: text)
                .textFieldStyle(.plain)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fg)
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                )
        }
    }
}

// MARK: - FeedbackStripView

/// 联系人推演结果底部的轻量反馈胶囊条。
struct FeedbackStripView: View {
    let selectedFeedback: SimulationFeedback?
    let onSelect: (SimulationFeedback) -> Void

    private static let options: [(value: SimulationFeedback, label: String, color: Color)] = [
        (.adopted, "顺口已发", SeeCueColor.accent),
        (.worked, "确实管用", SeeCueColor.success),
        (.ooc, "不像我会说的", SeeCueColor.warning),
        (.backfired, "翻车了", SeeCueColor.danger),
    ]

    var body: some View {
        VStack(spacing: 0) {
            HairlineDivider()
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    Text("这次感觉")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .padding(.trailing, 2)

                    ForEach(Self.options, id: \.value) { item in
                        let isSelected = selectedFeedback == item.value
                        Button {
                            PlatformHaptics.selection()
                            onSelect(item.value)
                        } label: {
                            HStack(spacing: 5) {
                                Circle()
                                    .fill(isSelected ? item.color : SeeCueColor.fgSubtle.opacity(0.6))
                                    .frame(width: 6, height: 6)
                                Text(item.label)
                                    .font(.caption)
                                    .fontWeight(isSelected ? .medium : .regular)
                            }
                            .foregroundStyle(isSelected ? SeeCueColor.fg : SeeCueColor.fgMuted)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(
                                isSelected ? SeeCueColor.elevated : Color.clear,
                                in: Capsule()
                            )
                            .overlay(
                                Capsule()
                                    .strokeBorder(
                                        isSelected ? SeeCueColor.lineStrong : SeeCueColor.line,
                                        lineWidth: 1
                                    )
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 9)
            }
            .background(SeeCueColor.canvas)
        }
    }
}

// MARK: - FollowUpGlassCapsule

/// 右下角 OS 26 原生 Liquid Glass「接着聊」悬浮胶囊。
struct FollowUpGlassCapsule: View {
    let title: String
    let action: () -> Void

    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    init(title: String = "接着聊", action: @escaping () -> Void) {
        self.title = title
        self.action = action
    }

    var body: some View {
        GlassEffectContainer(spacing: 12) {
            Button {
                PlatformHaptics.lightImpact()
                action()
            } label: {
                Label(title, systemImage: "bubble.left.and.text.bubble.right")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
            }
            .buttonStyle(.plain)
            .background {
                if reduceTransparency {
                    Capsule()
                        .fill(SeeCueColor.surface)
                        .overlay(Capsule().strokeBorder(SeeCueColor.lineStrong, lineWidth: 1))
                }
            }
            .modifier(OptionalGlassCapsuleModifier(enabled: !reduceTransparency))
        }
    }
}

private struct OptionalGlassCapsuleModifier: ViewModifier {
    let enabled: Bool

    func body(content: Content) -> some View {
        if enabled {
            content.glassEffect(.regular.interactive(), in: .capsule)
        } else {
            content
        }
    }
}
