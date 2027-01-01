import Observation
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
            return !sandboxDraft.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !sandboxDraft.images.isEmpty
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
            return "输入想发的话，或贴一张输入框里有草稿的截图…"
        case .postmortem:
            return "粘贴聊天记录或截图，找出对话里的转折…"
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

/// 右下角 OS 26 原生 Liquid Glass 悬浮胶囊（语义图标随模式区分）。
struct FollowUpGlassCapsule: View {
    let title: String
    let systemImage: String
    let action: () -> Void

    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    init(
        title: String = "接着聊",
        systemImage: String = "plus.bubble",
        action: @escaping () -> Void
    ) {
        self.title = title
        self.systemImage = systemImage
        self.action = action
    }

    var body: some View {
        GlassEffectContainer(spacing: 12) {
            Button {
                PlatformHaptics.lightImpact()
                action()
            } label: {
                Label(title, systemImage: systemImage)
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

// MARK: - CueRefineBar (Content Layer, NO glassEffect)

/// 「帮我回」结果下方的原地微调条（内容层组件，严禁使用 `.glassEffect()`）。
public struct CueRefineBar: View {
    private static let maxInputLength = 200
    private static let countHintThreshold = 160

    @Binding public var text: String
    public let isRefining: Bool
    public let refiningSummary: String?
    public let errorMessage: String?
    public let isAtLimit: Bool
    public let focusTrigger: Int
    public let onFocusChange: ((Bool) -> Void)?
    public let onSubmit: (String) -> Void
    public let onCancel: (() -> Void)?
    public let onHandoff: () -> Void

    @FocusState private var isFieldFocused: Bool

    public init(
        text: Binding<String>,
        isRefining: Bool,
        refiningSummary: String? = nil,
        errorMessage: String? = nil,
        isAtLimit: Bool = false,
        focusTrigger: Int = 0,
        onFocusChange: ((Bool) -> Void)? = nil,
        onSubmit: @escaping (String) -> Void,
        onCancel: (() -> Void)? = nil,
        onHandoff: @escaping () -> Void
    ) {
        self._text = text
        self.isRefining = isRefining
        self.refiningSummary = refiningSummary
        self.errorMessage = errorMessage
        self.isAtLimit = isAtLimit
        self.focusTrigger = focusTrigger
        self.onFocusChange = onFocusChange
        self.onSubmit = onSubmit
        self.onCancel = onCancel
        self.onHandoff = onHandoff
    }

    private var trimmedDraft: String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var canSend: Bool {
        !isRefining && !isAtLimit && !trimmedDraft.isEmpty
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            // 标题行
            HStack(alignment: .center, spacing: 8) {
                Text("再改改这组回复")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Spacer(minLength: 8)

                Button {
                    PlatformHaptics.selection()
                    isFieldFocused = false
                    onHandoff()
                } label: {
                    Label("带去问问 SeeCue", systemImage: "bubble.left.and.text.bubble.right")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                }
                .buttonStyle(.plain)
            }

            // 4 个快捷词胶囊（横向无滚动条，点按直接触发微调）
            if !isAtLimit {
                HStack(spacing: 6) {
                    ForEach(CoachRefinementConstants.quickPills, id: \.label) { pill in
                        Button {
                            guard !isRefining else { return }
                            PlatformHaptics.selection()
                            isFieldFocused = false
                            onSubmit(pill.instruction)
                        } label: {
                            Text(pill.label)
                                .font(.caption.weight(.medium))
                                .foregroundStyle(isRefining ? SeeCueColor.fgSubtle : SeeCueColor.fgSecondary)
                                .lineLimit(1)
                                .minimumScaleFactor(0.85)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .frame(maxWidth: .infinity)
                                .background(SeeCueColor.surface, in: Capsule())
                                .overlay(
                                    Capsule()
                                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                                )
                        }
                        .buttonStyle(.plain)
                        .disabled(isRefining)
                    }
                }
            }

            // 输入框 / 微调中 / 已达上限
            if isRefining {
                HStack(spacing: 8) {
                    ProgressView()
                        .controlSize(.small)
                    Text("正在按「\(ContextAssembler.clipForBudget(refiningSummary ?? "你的要求", maxLength: 16))」改…")
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    if let onCancel {
                        Button("取消") {
                            PlatformHaptics.selection()
                            onCancel()
                        }
                        .font(.caption.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                )
            } else if isAtLimit {
                HStack(spacing: 8) {
                    Image(systemName: "info.circle")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                    Text("已经改到第 \(CoachRefinementConstants.maxRefinementVersion) 版啦，可以带去「问问 SeeCue」继续深聊。")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(2)
                    Spacer(minLength: 4)
                    Button("带去深聊") {
                        PlatformHaptics.selection()
                        onHandoff()
                    }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.accentFg)
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                )
            } else {
                HStack(spacing: 8) {
                    TextField("比如：第二档再短点，别太刻意", text: $text)
                        .textFieldStyle(.plain)
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fg)
                        .submitLabel(.send)
                        .focused($isFieldFocused)
                        .onChange(of: text) { _, newValue in
                            if newValue.count > Self.maxInputLength {
                                text = String(newValue.prefix(Self.maxInputLength))
                            }
                        }
                        .onSubmit {
                            sendIfValid()
                        }

                    if text.count > Self.countHintThreshold {
                        Text("\(text.count)/\(Self.maxInputLength)")
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(text.count >= Self.maxInputLength ? SeeCueColor.warning : SeeCueColor.fgSubtle)
                    }

                    Button {
                        sendIfValid()
                    } label: {
                        Image(systemName: "arrow.up")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(canSend ? SeeCueColor.accentFg : SeeCueColor.fgSubtle)
                            .frame(width: 28, height: 28)
                            .background(
                                canSend ? SeeCueColor.accentSoft : SeeCueColor.surface2,
                                in: Circle()
                            )
                    }
                    .buttonStyle(.plain)
                    .disabled(!canSend)
                    .accessibilityLabel("按要求微调")
                }
                .padding(.leading, 12)
                .padding(.trailing, 8)
                .padding(.vertical, 7)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(isFieldFocused ? SeeCueColor.accentBorder : SeeCueColor.line, lineWidth: 1)
                )
            }

            if let errorMessage, !errorMessage.isEmpty {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "exclamationmark.circle.fill")
                        .font(.system(size: 12))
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
        }
        .onChange(of: focusTrigger) { _, newValue in
            guard newValue > 0, !isRefining, !isAtLimit else { return }
            DispatchQueue.main.async {
                isFieldFocused = true
            }
        }
        .onChange(of: isFieldFocused) { _, focused in
            onFocusChange?(focused)
        }
    }

    private func sendIfValid() {
        guard canSend else { return }
        let payload = trimmedDraft
        PlatformHaptics.lightImpact()
        isFieldFocused = false
        onSubmit(payload)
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

// MARK: - Shared Result Subviews (Reused by Result Views & Ask SeeCue Cards)

/// 统一的「复制 → 对勾弹跳 → 1.6 秒后复原」反馈控制器。
@Observable
@MainActor
public final class CueCopyFeedback {
    public private(set) var copiedKey: String?
    public private(set) var bounceToken: Int = 0

    public init() {}

    public func isCopied(_ key: String) -> Bool {
        copiedKey == key
    }

    public func copy(
        key: String,
        messages: [String],
        onCopied: ((String) -> Void)? = nil
    ) {
        let joined = messages.joined(separator: "\n")
        PlatformClipboard.copyText(joined)
        PlatformHaptics.success()
        bounceToken += 1
        withAnimation(.snappy(duration: 0.2)) {
            copiedKey = key
        }
        onCopied?(joined)
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(1600))
            if self.copiedKey == key {
                withAnimation(.easeOut(duration: 0.2)) {
                    self.copiedKey = nil
                }
            }
        }
    }
}

/// 风险等级小圆点（稳妥 / 自然 / 推进）。
public struct CueRiskDot: View {
    public let level: CoachRiskLevel

    public init(level: CoachRiskLevel) {
        self.level = level
    }

    public static func color(for level: CoachRiskLevel) -> Color {
        switch level {
        case .conservative: return SeeCueColor.success
        case .balanced: return SeeCueColor.accent
        case .bold: return SeeCueColor.warning
        }
    }

    public var body: some View {
        Circle()
            .fill(Self.color(for: level))
            .frame(width: 6, height: 6)
            .accessibilityHidden(true)
    }
}

/// 发前看看风险分级胶囊（比较稳妥 / 稍微留意 / 容易踩雷）。
public struct CueSandboxRiskPill: View {
    public let risk: OverallRiskLevel
    public var showsAlertCat: Bool

    public init(risk: OverallRiskLevel, showsAlertCat: Bool = false) {
        self.risk = risk
        self.showsAlertCat = showsAlertCat
    }

    public static func tone(for risk: OverallRiskLevel) -> ToastTone {
        switch risk {
        case .low: return .success
        case .medium: return .warning
        case .high: return .error
        }
    }

    public static func label(for risk: OverallRiskLevel) -> String {
        switch risk {
        case .low: return "比较稳妥"
        case .medium: return "稍微留意"
        case .high: return "容易踩雷"
        }
    }

    public var body: some View {
        HStack(spacing: 6) {
            if showsAlertCat && risk == .high {
                SeeCueCatHeadView(mood: .alert, size: 20)
            }
            WarmTagPill(text: Self.label(for: risk), tone: Self.tone(for: risk))
        }
    }
}

/// 轻量的「复制 / 已复制」按钮。
public struct CueCopyChip: View {
    public let isCopied: Bool
    public let bounceToken: Int
    public var horizontalPadding: CGFloat
    public var verticalPadding: CGFloat
    public var iconTextSpacing: CGFloat
    public let action: () -> Void

    public init(
        isCopied: Bool,
        bounceToken: Int = 0,
        horizontalPadding: CGFloat = 0,
        verticalPadding: CGFloat = 0,
        iconTextSpacing: CGFloat = 4,
        action: @escaping () -> Void
    ) {
        self.isCopied = isCopied
        self.bounceToken = bounceToken
        self.horizontalPadding = horizontalPadding
        self.verticalPadding = verticalPadding
        self.iconTextSpacing = iconTextSpacing
        self.action = action
    }

    public var body: some View {
        Button(action: action) {
            HStack(spacing: iconTextSpacing) {
                Image(systemName: isCopied ? "checkmark" : "doc.on.doc")
                    .font(.system(size: 11, weight: isCopied ? .bold : .regular))
                    .symbolEffect(.bounce, value: bounceToken)
                Text(isCopied ? "已复制" : "复制")
                    .font(.caption)
            }
            .foregroundStyle(isCopied ? SeeCueColor.success : SeeCueColor.fgMuted)
            .padding(.horizontal, horizontalPadding)
            .padding(.vertical, verticalPadding)
        }
        .buttonStyle(.plain)
    }
}

/// 右对齐「我方拟回复」气泡（轻点复制）。
public struct CueReplyBubble: View {
    public let text: String
    public let isCopied: Bool
    public var showsTrailingCheckmark: Bool
    public var bounceToken: Int
    public var cornerRadius: CGFloat
    public var horizontalPadding: CGFloat
    public var verticalPadding: CGFloat
    public var maxWidth: CGFloat?
    public let onTap: () -> Void

    public init(
        text: String,
        isCopied: Bool = false,
        showsTrailingCheckmark: Bool = false,
        bounceToken: Int = 0,
        cornerRadius: CGFloat = SeeCueRadius.bubble,
        horizontalPadding: CGFloat = 14,
        verticalPadding: CGFloat = 10,
        maxWidth: CGFloat? = SeeCueLayout.replyBubbleMaxWidth,
        onTap: @escaping () -> Void
    ) {
        self.text = text
        self.isCopied = isCopied
        self.showsTrailingCheckmark = showsTrailingCheckmark
        self.bounceToken = bounceToken
        self.cornerRadius = cornerRadius
        self.horizontalPadding = horizontalPadding
        self.verticalPadding = verticalPadding
        self.maxWidth = maxWidth
        self.onTap = onTap
    }

    public var body: some View {
        let shape = UnevenRoundedRectangle(
            topLeadingRadius: cornerRadius,
            bottomLeadingRadius: cornerRadius,
            bottomTrailingRadius: SeeCueRadius.bubbleTail,
            topTrailingRadius: cornerRadius
        )
        let button = Button(action: onTap) {
            HStack(alignment: .bottom, spacing: 6) {
                Text(text)
                    .font(.subheadline)
                    .foregroundStyle(SeeCueColor.fg)
                    .multilineTextAlignment(.leading)
                    .lineSpacing(3)

                if showsTrailingCheckmark {
                    Image(systemName: "checkmark")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(SeeCueColor.success)
                        .symbolEffect(.bounce, value: bounceToken)
                }
            }
            .padding(.horizontal, horizontalPadding)
            .padding(.vertical, verticalPadding)
            .background(SeeCueColor.bubbleCueBg, in: shape)
            .overlay(
                shape.strokeBorder(
                    isCopied ? SeeCueColor.successBorder : SeeCueColor.lineStrong,
                    lineWidth: 1
                )
            )
        }
        .buttonStyle(.plain)
        .accessibilityHint("轻点复制这句话")

        if let maxWidth {
            button.frame(maxWidth: maxWidth, alignment: .trailing)
        } else {
            button
        }
    }
}

/// 左对齐「模拟对方会怎么回」气泡。
public struct CueOtherBubble: View {
    public let text: String
    public var maxWidth: CGFloat?

    public init(text: String, maxWidth: CGFloat? = SeeCueLayout.replyBubbleMaxWidth) {
        self.text = text
        self.maxWidth = maxWidth
    }

    public var body: some View {
        let shape = UnevenRoundedRectangle(
            topLeadingRadius: SeeCueRadius.bubble,
            bottomLeadingRadius: SeeCueRadius.bubbleTail,
            bottomTrailingRadius: SeeCueRadius.bubble,
            topTrailingRadius: SeeCueRadius.bubble
        )
        let bubble = Text(text)
            .font(.subheadline)
            .foregroundStyle(SeeCueColor.fgSecondary)
            .lineSpacing(3)
            .padding(.horizontal, 13)
            .padding(.vertical, 9)
            .background(SeeCueColor.bubbleOtherBg, in: shape)
            .overlay(shape.strokeBorder(SeeCueColor.line, lineWidth: 1))

        if let maxWidth {
            bubble.frame(maxWidth: maxWidth, alignment: .leading)
        } else {
            bubble
        }
    }
}

/// 单档回复建议块（风险圆点 + 策略名 + 复制 + 分条右对齐气泡 + 可选理由展开）。
public struct CueReplyOptionBlock: View {
    public let option: CoachReplyOption
    public let index: Int
    public let keyPrefix: String
    public let copyFeedback: CueCopyFeedback
    public let showsReason: Bool
    public let showsHeaderTestButton: Bool
    public let onTestDraft: ((CoachReplyOption) -> Void)?
    public let onRefineFromOption: ((CoachReplyOption) -> Void)?
    public let onCopied: ((String) -> Void)?
    public var bubbleMaxWidth: CGFloat?

    @State private var isReasonExpanded = false

    public init(
        option: CoachReplyOption,
        index: Int,
        keyPrefix: String = "coach",
        copyFeedback: CueCopyFeedback,
        showsReason: Bool = true,
        showsHeaderTestButton: Bool = true,
        bubbleMaxWidth: CGFloat? = SeeCueLayout.replyBubbleMaxWidth,
        onTestDraft: ((CoachReplyOption) -> Void)? = nil,
        onRefineFromOption: ((CoachReplyOption) -> Void)? = nil,
        onCopied: ((String) -> Void)? = nil
    ) {
        self.option = option
        self.index = index
        self.keyPrefix = keyPrefix
        self.copyFeedback = copyFeedback
        self.showsReason = showsReason
        self.showsHeaderTestButton = showsHeaderTestButton
        self.bubbleMaxWidth = bubbleMaxWidth
        self.onTestDraft = onTestDraft
        self.onRefineFromOption = onRefineFromOption
        self.onCopied = onCopied
    }

    public var body: some View {
        let groupKey = "\(keyPrefix)-\(index)"
        let isGroupCopied = copyFeedback.isCopied(groupKey)

        VStack(alignment: .leading, spacing: 11) {
            HStack(spacing: 7) {
                CueRiskDot(level: option.riskLevel)

                Text(option.riskLabel.isEmpty ? option.riskLevel.displayName : option.riskLabel)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)

                Text("·")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Text(option.strategyName)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .lineLimit(1)

                Spacer(minLength: 4)

                CueCopyChip(
                    isCopied: isGroupCopied,
                    bounceToken: copyFeedback.bounceToken,
                    horizontalPadding: 8,
                    verticalPadding: 4
                ) {
                    copyFeedback.copy(key: groupKey, messages: option.messages, onCopied: onCopied)
                }

                if showsHeaderTestButton, let onTestDraft {
                    Button {
                        PlatformHaptics.selection()
                        onTestDraft(option)
                    } label: {
                        HStack(spacing: 3) {
                            Image(systemName: "shield.lefthalf.filled.badge.checkmark")
                                .font(.system(size: 11))
                            Text("发前看看")
                                .font(.caption)
                        }
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                    }
                    .buttonStyle(.plain)
                }
            }

            VStack(alignment: .trailing, spacing: 7) {
                ForEach(Array(option.messages.enumerated()), id: \.offset) { mIdx, msg in
                    let bubbleKey = "\(groupKey)-msg-\(mIdx)"
                    let isBubbleExact = copyFeedback.isCopied(bubbleKey)
                    let isCopied = isBubbleExact || isGroupCopied

                    CueReplyBubble(
                        text: msg,
                        isCopied: isCopied,
                        showsTrailingCheckmark: isBubbleExact,
                        bounceToken: copyFeedback.bounceToken,
                        maxWidth: bubbleMaxWidth
                    ) {
                        copyFeedback.copy(key: bubbleKey, messages: [msg], onCopied: onCopied)
                    }
                    .contextMenu {
                        Button {
                            copyFeedback.copy(key: bubbleKey, messages: [msg], onCopied: onCopied)
                        } label: {
                            Label("复制", systemImage: "doc.on.doc")
                        }
                        if let onRefineFromOption {
                            Button {
                                PlatformHaptics.selection()
                                onRefineFromOption(option)
                            } label: {
                                Label("按这档再改改", systemImage: "slider.horizontal.3")
                            }
                        }
                        if let onTestDraft {
                            Button {
                                PlatformHaptics.selection()
                                onTestDraft(
                                    CoachReplyOption(
                                        riskLevel: option.riskLevel,
                                        riskLabel: option.riskLabel,
                                        strategyName: option.strategyName,
                                        strategicIntent: option.strategicIntent,
                                        pitfallCheck: option.pitfallCheck,
                                        messages: [msg],
                                        toneNotes: option.toneNotes
                                    )
                                )
                            } label: {
                                Label("拿这句发前看看", systemImage: "checkmark.shield")
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .trailing)

            if showsReason {
                DisclosureGroup("为什么这样说", isExpanded: $isReasonExpanded) {
                    HStack(alignment: .top, spacing: 10) {
                        Rectangle()
                            .fill(SeeCueColor.lineStrong)
                            .frame(width: 1)

                        VStack(alignment: .leading, spacing: 5) {
                            reasonRow(label: "意图", value: option.strategicIntent)
                            reasonRow(label: "语气", value: option.toneNotes)
                            reasonRow(label: "避开", value: option.pitfallCheck)
                        }
                    }
                    .padding(.top, 6)
                }
                .font(.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)
                .tint(SeeCueColor.fgSubtle)
            }
        }
    }

    private func reasonRow(label: String, value: String) -> some View {
        Text("\(Text("\(label)：").foregroundStyle(SeeCueColor.fgSubtle))\(Text(value).foregroundStyle(SeeCueColor.fgMuted))")
            .font(.caption)
            .lineSpacing(3)
    }
}

/// 复盘单条「建议记住的经验」行（支持记住 / 已记住撤回 / 可选失败提示）。
public struct CueLessonRow: View {
    public let item: SuggestedLesson
    public let matched: EpisodicLessonRecord?
    public let isSaving: Bool
    public var negativeDotColor: Color
    public var compactAction: Bool
    public var errorText: String?
    public let onSave: () -> Void
    public let onDelete: ((String) -> Void)?

    public init(
        item: SuggestedLesson,
        matched: EpisodicLessonRecord?,
        isSaving: Bool,
        negativeDotColor: Color = SeeCueColor.danger,
        compactAction: Bool = false,
        errorText: String? = nil,
        onSave: @escaping () -> Void,
        onDelete: ((String) -> Void)? = nil
    ) {
        self.item = item
        self.matched = matched
        self.isSaving = isSaving
        self.negativeDotColor = negativeDotColor
        self.compactAction = compactAction
        self.errorText = errorText
        self.onSave = onSave
        self.onDelete = onDelete
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 10) {
                Circle()
                    .fill(item.polarity == .positive ? SeeCueColor.success : negativeDotColor)
                    .frame(width: 6, height: 6)
                    .padding(.top, 6)

                VStack(alignment: .leading, spacing: 4) {
                    Text(item.actionableRule)
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fg)
                        .lineSpacing(3)
                    Text("\(item.triggerAction) → \(item.targetReaction)")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                if let matched {
                    Menu {
                        if let onDelete {
                            Button(role: .destructive) {
                                onDelete(matched.id)
                            } label: {
                                Label("撤回这条经验", systemImage: "trash")
                            }
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "checkmark")
                                .font(.system(size: 11, weight: .bold))
                            Text("已记住")
                                .font(.caption)
                        }
                        .foregroundStyle(SeeCueColor.success)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                    }
                    #if os(macOS)
                    .menuStyle(.borderlessButton)
                    #endif
                } else {
                    Button(action: onSave) {
                        if isSaving {
                            ProgressView()
                                .controlSize(.small)
                        } else if compactAction {
                            Label("记住这条", systemImage: "bookmark")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                        } else {
                            Label("记住这条", systemImage: "bookmark.fill")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SeeCueColor.accentFg)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 5)
                                .background(SeeCueColor.accentSoft, in: Capsule())
                        }
                    }
                    .buttonStyle(.plain)
                    .disabled(isSaving)
                }
            }

            if let errorText, !errorText.isEmpty {
                Text(errorText)
                    .font(.caption2)
                    .foregroundStyle(SeeCueColor.danger)
                    .padding(.leading, 16)
            }
        }
        .padding(.vertical, 4)
    }
}
