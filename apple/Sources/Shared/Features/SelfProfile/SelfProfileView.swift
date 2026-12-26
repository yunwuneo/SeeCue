import SwiftUI

// MARK: - Quick-Pick Style Workshop Presets

private enum StyleWorkshopPresets {
    struct LengthPreset: Identifiable, Equatable {
        let id: String
        let label: String
        let sentenceLength: String
        let chunkingHabit: String
        let punctuationHabit: String
    }

    struct EmojiPreset: Identifiable, Equatable {
        let id: String
        let label: String
        let emojiHabit: String
    }

    struct VibePreset: Identifiable, Equatable {
        let id: String
        let label: String
        let socialVibe: String
        let humorStyle: String
    }

    struct BoundaryPreset: Identifiable, Equatable {
        let id: String
        let label: String
        let clause: String
    }

    static let lengthOptions: [LengthPreset] = [
        LengthPreset(
            id: "short_burst",
            label: "短句连发（拆2-3条·不加句号）",
            sentenceLength: "短句为主，一般不超过 20 字，不喜欢发大段小作文",
            chunkingHabit: "习惯把完整意思自然拆成 2~3 条短消息发",
            punctuationHabit: "句尾不爱加句号，少用感叹号，倾向用空格或直接分条"
        ),
        LengthPreset(
            id: "mixed",
            label: "长短自然穿插（看话题定）",
            sentenceLength: "长短句自然穿插，随话题轻重调整",
            chunkingHabit: "有时一条说完，聊到兴头上会拆成 2 条短消息",
            punctuationHabit: "正常用空格和逗号，极少连发感叹号"
        ),
        LengthPreset(
            id: "structured",
            label: "一条把话说完（条理清晰）",
            sentenceLength: "偏向一句完整表达，信息清晰不零碎",
            chunkingHabit: "习惯组织好再一次发出，不爱刷屏连发",
            punctuationHabit: "标点规范克制，少用多余语气符号"
        ),
    ]

    static let emojiOptions: [EmojiPreset] = [
        EmojiPreset(
            id: "minimal",
            label: "几乎不用表情",
            emojiHabit: "几乎不用表情包和 emoji，靠文字本身表达情绪"
        ),
        EmojiPreset(
            id: "restrained",
            label: "克制点缀（偶尔狗头/笑哭调侃）",
            emojiHabit: "克制使用，偶尔发一两个调侃类表情，不连续堆砌 emoji"
        ),
        EmojiPreset(
            id: "expressive",
            label: "表情包氛围组（爱发表情接梗）",
            emojiHabit: "爱用表情包接梗活跃气氛，轻松自然但不过度油腻"
        ),
    ]

    static let vibeOptions: [VibePreset] = [
        VibePreset(
            id: "relaxed",
            label: "松弛随性",
            socialVibe: "自然、松弛、有自己节奏",
            humorStyle: "顺口接梗，带点轻松调侃"
        ),
        VibePreset(
            id: "warm",
            label: "温和真诚",
            socialVibe: "温和真诚、让人觉得踏实好相处",
            humorStyle: "暖意轻幽默，不刻薄不油腻"
        ),
        VibePreset(
            id: "reserved",
            label: "慢热克制",
            socialVibe: "慢热克制、分寸感强、不轻易交浅言深",
            humorStyle: "点到为止的淡幽默"
        ),
        VibePreset(
            id: "direct",
            label: "直爽干脆",
            socialVibe: "直爽干脆、利落不扭捏",
            humorStyle: "爽快直球，偶尔反差吐槽"
        ),
        VibePreset(
            id: "dry_wit",
            label: "冷幽默嘴贫",
            socialVibe: "略带钝感与冷幽默，有反差魅力",
            humorStyle: "轻微自嘲 + 适度冷幽默嘴贫"
        ),
    ]

    static let boundaryOptions: [BoundaryPreset] = [
        BoundaryPreset(id: "no_flattery", label: "不讨好不查户口", clause: "不讨好、不查户口"),
        BoundaryPreset(id: "self_deprecate", label: "轻微自嘲接梗", clause: "轻微自嘲接梗"),
        BoundaryPreset(id: "graceful", label: "留台阶有分寸", clause: "留台阶、有分寸与空间"),
        BoundaryPreset(id: "straight", label: "有话直说不绕弯", clause: "有话直说不绕弯"),
    ]

    static let catchphraseOptions: [String] = [
        "哈哈", "笑死", "确实", "行吧", "有一说一",
        "救命", "离谱", "看你时间", "问题不大", "先忙",
    ]

    static let tabooOptions: [String] = [
        "不叫亲爱的/宝贝",
        "不连发感叹号和波浪号",
        "不发大段深情小作文",
        "不追问怎么还不回",
        "不端着说教",
        "不用客服腔“好的呢”",
    ]

    static let interestOptions: [String] = [
        "咖啡探店", "看展摄影", "健身运动", "电影追剧", "音乐现场",
        "旅行徒步", "做饭美食", "数码游戏", "猫狗双全", "读书播客",
    ]

    static func matchLengthID(for style: SurfaceStyle) -> String {
        if style.chunkingHabit.contains("一次发出") || style.sentenceLength.contains("完整表达") {
            return "structured"
        }
        if style.sentenceLength.contains("长短句") || style.chunkingHabit.contains("有时一条") {
            return "mixed"
        }
        return "short_burst"
    }

    static func matchEmojiID(for style: SurfaceStyle) -> String {
        if style.emojiHabit.contains("几乎不用") {
            return "minimal"
        }
        if style.emojiHabit.contains("氛围组") || style.emojiHabit.contains("活跃气氛") {
            return "expressive"
        }
        return "restrained"
    }

    static func matchVibeID(for persona: CorePersona) -> String {
        if persona.socialVibe.contains("温和") || persona.socialVibe.contains("踏实") {
            return "warm"
        }
        if persona.socialVibe.contains("慢热") || persona.socialVibe.contains("克制") {
            return "reserved"
        }
        if persona.socialVibe.contains("直爽") || persona.socialVibe.contains("干脆") {
            return "direct"
        }
        if persona.socialVibe.contains("松弛") || persona.socialVibe.contains("随性") || persona.socialVibe.contains("自然") {
            return "relaxed"
        }
        if persona.socialVibe.contains("冷幽默") || persona.humorStyle.contains("嘴贫") || persona.humorStyle.contains("自嘲") {
            return "dry_wit"
        }
        return "relaxed"
    }
}

// MARK: - Self Profile View

public struct SelfProfileView: View {
    @Bindable var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    enum SectionTab: String, CaseIterable, Identifiable {
        case expression = "说话方式"
        case taboos = "绝对不说"
        case publicImage = "公开形象"
        case samples = "原话示例"

        var id: String { rawValue }
    }

    @State private var activeTab: SectionTab = .expression
    @State private var draftProfile: SelfProfileRecord = .init()
    @State private var isDirty = false
    @State private var isSaving = false
    @State private var hasHydrated = false

    // Workshop / progressive disclosure state
    @State private var showFullEditor = false
    @State private var showWorkshopManually = false
    @State private var showAdvancedTextEditors = false

    @State private var selectedLengthID = "short_burst"
    @State private var selectedEmojiID = "restrained"
    @State private var selectedVibeID = "relaxed"
    @State private var selectedBoundaryIDs: Set<String> = ["no_flattery"]

    @State private var newCatchphrase = ""
    @State private var newAntiPattern = ""
    @State private var newInterest = ""
    @State private var newHighlight = ""
    @State private var showAddSampleSheet = false
    @State private var showDiscardConfirm = false
    @State private var samplePendingDelete: StyleSampleRecord?

    public init(store: AppStore) {
        self.store = store
    }

    private var shouldShowWorkshop: Bool {
        showWorkshopManually || (!store.isSelfProfileCustomized && !showFullEditor)
    }

    private var changedFieldCount: Int {
        guard hasHydrated else { return 0 }
        let base = store.selfProfile
        var count = 0
        if draftProfile.name != base.name { count += 1 }
        if draftProfile.surfaceStyle != base.surfaceStyle { count += 1 }
        if draftProfile.corePersona != base.corePersona { count += 1 }
        if draftProfile.antiPatterns != base.antiPatterns { count += 1 }
        if draftProfile.lifeProfile.interests != base.lifeProfile.interests { count += 1 }
        if draftProfile.lifeProfile.lifestyle != base.lifeProfile.lifestyle { count += 1 }
        if draftProfile.lifeProfile.appearanceAndStyle != base.lifeProfile.appearanceAndStyle { count += 1 }
        if draftProfile.lifeProfile.publicExpressionStyle != base.lifeProfile.publicExpressionStyle { count += 1 }
        if draftProfile.lifeProfile.publicImpression != base.lifeProfile.publicImpression { count += 1 }
        if draftProfile.lifeProfile.valueHighlights != base.lifeProfile.valueHighlights { count += 1 }
        if draftProfile.lifeProfile.selfBioSummary != base.lifeProfile.selfBioSummary { count += 1 }
        return count
    }

    private var styleSummaryText: String {
        let len = StyleWorkshopPresets.lengthOptions.first(where: { $0.id == selectedLengthID })?.label.components(separatedBy: "（").first ?? "短句连发"
        let emoji = StyleWorkshopPresets.emojiOptions.first(where: { $0.id == selectedEmojiID })?.label.components(separatedBy: "（").first ?? "克制点缀"
        let vibe = StyleWorkshopPresets.vibeOptions.first(where: { $0.id == selectedVibeID })?.label ?? "松弛随性"
        return "\(len) · \(emoji) · \(vibe)"
    }

    public var body: some View {
        Group {
            if shouldShowWorkshop {
                onboardingWorkshopView
                    .transition(SeeCueMotion.swapTransition(reduceMotion))
            } else {
                fullEditorView
                    .transition(SeeCueMotion.swapTransition(reduceMotion))
            }
        }
        .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: shouldShowWorkshop)
        .background(SeeCueColor.canvas)
        .navigationTitle("我的")
        .inlineNavigationTitle()
        .toolbar {
            if shouldShowWorkshop {
                #if os(macOS)
                if showWorkshopManually {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("返回") {
                            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.24)) {
                                showWorkshopManually = false
                                syncFromStore(force: true)
                            }
                        }
                    }
                }
                #else
                if showWorkshopManually {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("返回") {
                            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.24)) {
                                showWorkshopManually = false
                                syncFromStore(force: true)
                            }
                        }
                    }
                }
                #endif
            } else {
                #if os(iOS)
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        store.presentStyleLearner(mode: .socialLink)
                    } label: {
                        Label("学我风格", systemImage: "sparkles")
                    }
                    .tint(SeeCueColor.accent)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    saveToolbarButton
                }
                #else
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        store.presentStyleLearner(mode: .socialLink)
                    } label: {
                        Label("学我风格", systemImage: "sparkles")
                    }
                }
                if isDirty {
                    ToolbarItem(placement: .primaryAction) {
                        Button("放弃") {
                            showDiscardConfirm = true
                        }
                    }
                }
                ToolbarSpacer(.fixed, placement: .primaryAction)
                ToolbarItem(placement: .primaryAction) {
                    saveToolbarButton
                }
                #endif
            }
        }
        .confirmationDialog("放弃未保存的改动？", isPresented: $showDiscardConfirm, titleVisibility: .visible) {
            Button("放弃改动", role: .destructive) {
                syncFromStore(force: true)
            }
            Button("继续编辑", role: .cancel) {}
        }
        .confirmationDialog(
            "删除这条原话示例？",
            isPresented: Binding(
                get: { samplePendingDelete != nil },
                set: { if !$0 { samplePendingDelete = nil } }
            ),
            titleVisibility: .visible
        ) {
            if let sample = samplePendingDelete {
                Button("删除", role: .destructive) {
                    Task {
                        await store.deleteStyleSample(id: sample.id)
                    }
                    samplePendingDelete = nil
                }
            }
            Button("取消", role: .cancel) { samplePendingDelete = nil }
        }
        .sheet(isPresented: $showAddSampleSheet) {
            AddStyleSampleSheet(store: store)
        }
        .onAppear {
            syncFromStore(force: !hasHydrated)
        }
        .onChange(of: store.selfProfile) { _, _ in
            if !isDirty {
                syncFromStore(force: true)
            }
        }
        .onChange(of: store.selfProfileExternalSyncToken) { _, _ in
            syncFromStore(force: true)
        }
        .onChange(of: draftProfile) { _, newValue in
            guard hasHydrated else { return }
            isDirty = newValue != store.selfProfile
        }
        #if os(macOS)
        .onReceive(NotificationCenter.default.publisher(for: .seeCueSaveRequested)) { _ in
            guard store.activeTab == .selfProfile, !shouldShowWorkshop, isDirty, !isSaving else { return }
            Task { await performSave() }
        }
        #endif
    }

    // MARK: - Onboarding Tap-to-Pick Workshop (0 Empty Text Boxes)

    private var onboardingWorkshopView: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                // Header
                VStack(alignment: .leading, spacing: 6) {
                    Text("先让 SeeCue 认识你的说话方式")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fg)
                    Text("挑一个最省心的方式，之后每次给建议都更像你本人。")
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fgMuted)
                }

                // Upper Zone: Auto-learn shortcuts
                VStack(alignment: .leading, spacing: 10) {
                    Text("省心自动读懂我")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fgSecondary)

                    VStack(spacing: 0) {
                        autoLearnRow(
                            symbol: "globe",
                            title: "填公开社交主页，一键分析",
                            subtitle: "贴小红书 / 微博 / 抖音主页，自动提取生活兴趣与表达气质"
                        ) {
                            PlatformHaptics.selection()
                            store.presentStyleLearner(mode: .socialLink)
                        }

                        HairlineDivider()

                        autoLearnRow(
                            symbol: "photo.on.rectangle.angled",
                            title: "贴几张聊天截图或原话",
                            subtitle: "从真实对话里自动挑出你的口头禅和句长节奏"
                        ) {
                            PlatformHaptics.selection()
                            store.presentStyleLearner(mode: .screenshots)
                        }
                    }
                    .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .strokeBorder(SeeCueColor.line, lineWidth: 1)
                    )
                }

                HairlineDivider()

                // Lower Zone: 30s Tap-to-Pick Chips
                VStack(alignment: .leading, spacing: 22) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("或者，30 秒点一点捏出你的习惯")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(SeeCueColor.fg)
                        Text("不用打字，没填 AI 钥匙也能立刻定好口吻。")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    }

                    // 1. 平时发消息长短
                    workshopChipGroup(title: "平时发消息长短", hint: "单选") {
                        ForEach(StyleWorkshopPresets.lengthOptions) { preset in
                            selectableChip(
                                title: preset.label,
                                isSelected: selectedLengthID == preset.id
                            ) {
                                applyLengthPreset(preset)
                            }
                        }
                    }

                    // 2. 表情包与语气词浓度
                    workshopChipGroup(title: "表情包与语气词浓度", hint: "单选") {
                        ForEach(StyleWorkshopPresets.emojiOptions) { preset in
                            selectableChip(
                                title: preset.label,
                                isSelected: selectedEmojiID == preset.id
                            ) {
                                applyEmojiPreset(preset)
                            }
                        }
                    }

                    // 3. 我说话的底色
                    VStack(alignment: .leading, spacing: 12) {
                        workshopChipGroup(title: "我说话的底色", hint: "气质单选") {
                            ForEach(StyleWorkshopPresets.vibeOptions) { preset in
                                selectableChip(
                                    title: preset.label,
                                    isSelected: selectedVibeID == preset.id
                                ) {
                                    applyVibePreset(preset)
                                }
                            }
                        }

                        workshopChipGroup(title: "处事分寸", hint: "可多选") {
                            ForEach(StyleWorkshopPresets.boundaryOptions) { preset in
                                selectableChip(
                                    title: preset.label,
                                    isSelected: selectedBoundaryIDs.contains(preset.id)
                                ) {
                                    toggleBoundaryPreset(preset)
                                }
                            }
                        }
                    }

                    // 4. 顺嘴常说的口头禅
                    workshopChipGroup(title: "顺嘴常说的口头禅", hint: "点亮常用词") {
                        ForEach(StyleWorkshopPresets.catchphraseOptions, id: \.self) { phrase in
                            selectableChip(
                                title: phrase,
                                isSelected: draftProfile.surfaceStyle.catchphrases.contains(phrase)
                            ) {
                                toggleItem(phrase, in: &draftProfile.surfaceStyle.catchphrases)
                            }
                        }
                    }

                    // 5. 绝对不会说的话（雷区）
                    workshopChipGroup(title: "绝对不会说的话", hint: "可多选") {
                        ForEach(StyleWorkshopPresets.tabooOptions, id: \.self) { taboo in
                            selectableChip(
                                title: taboo,
                                isSelected: draftProfile.antiPatterns.contains(taboo),
                                tone: .danger
                            ) {
                                toggleItem(taboo, in: &draftProfile.antiPatterns)
                            }
                        }
                    }

                    // 6. 日常兴趣
                    workshopChipGroup(title: "日常兴趣", hint: "选填，帮找共同话题") {
                        ForEach(StyleWorkshopPresets.interestOptions, id: \.self) { interest in
                            selectableChip(
                                title: interest,
                                isSelected: draftProfile.lifeProfile.interests.contains(interest)
                            ) {
                                toggleItem(interest, in: &draftProfile.lifeProfile.interests)
                            }
                        }
                    }
                }

                // Single Primary CTA
                VStack(spacing: 12) {
                    Button {
                        Task { await commitWorkshopProfile() }
                    } label: {
                        HStack(spacing: 8) {
                            if isSaving {
                                ProgressView()
                                    .controlSize(.small)
                            } else {
                                Image(systemName: "checkmark")
                                    .font(.subheadline.weight(.semibold))
                            }
                            Text("就按这个风格来")
                                .font(.subheadline.weight(.semibold))
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                    }
                    .buttonStyle(.glassProminent)
                    .tint(SeeCueColor.accent)
                    .disabled(isSaving)

                    Button {
                        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.24)) {
                            showWorkshopManually = false
                            showFullEditor = true
                        }
                    } label: {
                        Text("想自己手写详细设定？直接展开完整编辑")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.top, 6)
            }
            .frame(maxWidth: 680, alignment: .leading)
            .padding(.horizontal, 18)
            .padding(.top, 18)
            .padding(.bottom, 32)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(SeeCueColor.canvas)
    }

    private func autoLearnRow(
        symbol: String,
        title: String,
        subtitle: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: symbol)
                    .font(.system(size: 16, weight: .medium))
                    .foregroundStyle(SeeCueColor.accent)
                    .frame(width: 34, height: 34)
                    .background(SeeCueColor.accentSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                VStack(alignment: .leading, spacing: 3) {
                    Text(title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fg)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(2)
                }

                Spacer(minLength: 8)

                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func workshopChipGroup<Content: View>(
        title: String,
        hint: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                Text(hint)
                    .font(.caption2)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            SelfProfileTagFlowLayout(spacing: 8) {
                content()
            }
        }
    }

    private enum ChipTone {
        case accent
        case danger
    }

    private func selectableChip(
        title: String,
        isSelected: Bool,
        tone: ChipTone = .accent,
        action: @escaping () -> Void
    ) -> some View {
        let activeFill = tone == .danger ? SeeCueColor.dangerSoft : SeeCueColor.accentSoft
        let activeBorder = tone == .danger ? SeeCueColor.dangerBorder : SeeCueColor.accentBorder
        let activeFg = tone == .danger ? SeeCueColor.danger : SeeCueColor.accentFg

        return Button {
            PlatformHaptics.selection()
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                action()
            }
        } label: {
            Text(title)
                .font(.caption.weight(isSelected ? .semibold : .regular))
                .foregroundStyle(isSelected ? activeFg : SeeCueColor.fgSecondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(isSelected ? activeFill : SeeCueColor.surface, in: Capsule())
                .overlay(
                    Capsule()
                        .strokeBorder(isSelected ? activeBorder : SeeCueColor.line, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
    }

    // MARK: - Full Customized Editor View

    private var fullEditorView: some View {
        VStack(spacing: 0) {
            Picker("我的风格分区", selection: $activeTab.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.24))) {
                ForEach(SectionTab.allCases) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, 12)

            HairlineDivider()

            Group {
                switch activeTab {
                case .expression:
                    expressionForm
                case .taboos:
                    taboosList
                case .publicImage:
                    publicImageForm
                case .samples:
                    samplesList
                }
            }
            .transition(SeeCueMotion.swapTransition(reduceMotion))
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.25), value: activeTab)
        }
    }

    // MARK: - Save Button

    private var saveToolbarButton: some View {
        Button {
            Task { await performSave() }
        } label: {
            if isSaving {
                ProgressView()
                    .controlSize(.small)
            } else if changedFieldCount > 0 {
                HStack(spacing: 4) {
                    Text("保存")
                    Text("(\(changedFieldCount))")
                        .monospacedDigit()
                        .contentTransition(.numericText())
                }
            } else {
                Text("保存")
            }
        }
        .buttonStyle(.glassProminent)
        .disabled(!isDirty || isSaving)
    }

    // MARK: - Expression Tab (Summary Card + Quick Chips + Progressive Disclosure)

    private var expressionForm: some View {
        Form {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(draftProfile.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "日常社交人格" : draftProfile.name)
                                .font(.headline)
                                .foregroundStyle(SeeCueColor.fg)
                            Text(styleSummaryText)
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                        }
                        Spacer()
                        Button {
                            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.24)) {
                                showWorkshopManually = true
                            }
                        } label: {
                            Label("重新点选", systemImage: "slider.horizontal.3")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SeeCueColor.accentFg)
                        }
                        .buttonStyle(.plain)
                    }

                    if !draftProfile.surfaceStyle.catchphrases.isEmpty {
                        SelfProfileTagFlowLayout(spacing: 6) {
                            ForEach(draftProfile.surfaceStyle.catchphrases.prefix(6), id: \.self) { phrase in
                                Text(phrase)
                                    .font(.caption2.weight(.medium))
                                    .foregroundStyle(SeeCueColor.fgSecondary)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(SeeCueColor.surface2, in: Capsule())
                            }
                        }
                    }
                }
                .padding(.vertical, 4)
            } header: {
                sectionHeader("当前风格名片", subtitle: "点一下下方标签就能快捷微调")
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                workshopChipGroup(title: "发消息长短", hint: "点选切换") {
                    ForEach(StyleWorkshopPresets.lengthOptions) { preset in
                        selectableChip(
                            title: preset.label.components(separatedBy: "（").first ?? preset.label,
                            isSelected: selectedLengthID == preset.id
                        ) {
                            applyLengthPreset(preset)
                        }
                    }
                }
                .padding(.vertical, 4)

                workshopChipGroup(title: "表情浓度", hint: "点选切换") {
                    ForEach(StyleWorkshopPresets.emojiOptions) { preset in
                        selectableChip(
                            title: preset.label.components(separatedBy: "（").first ?? preset.label,
                            isSelected: selectedEmojiID == preset.id
                        ) {
                            applyEmojiPreset(preset)
                        }
                    }
                }
                .padding(.vertical, 4)

                workshopChipGroup(title: "说话气质", hint: "点选切换") {
                    ForEach(StyleWorkshopPresets.vibeOptions) { preset in
                        selectableChip(
                            title: preset.label,
                            isSelected: selectedVibeID == preset.id
                        ) {
                            applyVibePreset(preset)
                        }
                    }
                }
                .padding(.vertical, 4)
            } header: {
                sectionHeader("快捷微调", subtitle: "不用打字，立刻调整整体语气")
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                SelfProfileTagFlowLayout(spacing: 8) {
                    ForEach(StyleWorkshopPresets.catchphraseOptions, id: \.self) { phrase in
                        selectableChip(
                            title: phrase,
                            isSelected: draftProfile.surfaceStyle.catchphrases.contains(phrase)
                        ) {
                            toggleItem(phrase, in: &draftProfile.surfaceStyle.catchphrases)
                        }
                    }
                }
                .padding(.vertical, 4)

                tagFlowSection(
                    items: $draftProfile.surfaceStyle.catchphrases,
                    inputText: $newCatchphrase,
                    placeholder: "添加自定义口头禅，回车确认",
                    emptyHint: "还没加口头禅"
                )
            } header: {
                sectionHeader("常用口头禅", subtitle: "\(draftProfile.surfaceStyle.catchphrases.count) 个词")
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                DisclosureGroup("展开文字细调（高阶）", isExpanded: $showAdvancedTextEditors) {
                    VStack(alignment: .leading, spacing: 14) {
                        labeledEditor(title: "称呼", placeholder: "日常社交人格", text: $draftProfile.name)
                        HairlineDivider()
                        labeledEditor(title: "句长", placeholder: "短句为主，一般不超过 20 字", text: $draftProfile.surfaceStyle.sentenceLength)
                        labeledEditor(title: "标点", placeholder: "句尾不爱加句号，少用感叹号", text: $draftProfile.surfaceStyle.punctuationHabit)
                        labeledEditor(title: "表情", placeholder: "克制使用，偶尔发一两个调侃类表情", text: $draftProfile.surfaceStyle.emojiHabit)
                        labeledEditor(title: "分条", placeholder: "习惯拆成 2~3 条短消息发", text: $draftProfile.surfaceStyle.chunkingHabit)
                        HairlineDivider()
                        labeledEditor(title: "幽默", placeholder: "轻微自嘲 + 适度调侃", text: $draftProfile.corePersona.humorStyle)
                        labeledEditor(title: "分寸", placeholder: "不讨好、不查户口、留有空间", text: $draftProfile.corePersona.expressionBoundary)
                        labeledEditor(title: "气质", placeholder: "自然、真诚、松弛", text: $draftProfile.corePersona.socialVibe)
                    }
                    .padding(.top, 10)
                }
                .font(.subheadline.weight(.medium))
                .foregroundStyle(SeeCueColor.fgSecondary)
                .tint(SeeCueColor.accent)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
    }

    // MARK: - Taboos Tab

    private var taboosList: some View {
        List {
            Section {
                SelfProfileTagFlowLayout(spacing: 8) {
                    ForEach(StyleWorkshopPresets.tabooOptions, id: \.self) { taboo in
                        selectableChip(
                            title: taboo,
                            isSelected: draftProfile.antiPatterns.contains(taboo),
                            tone: .danger
                        ) {
                            toggleItem(taboo, in: &draftProfile.antiPatterns)
                        }
                    }
                }
                .padding(.vertical, 4)
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)

                HStack(spacing: 10) {
                    TextField("", text: $newAntiPattern, prompt: Text("写一条绝对不说的话或做法…"))
                        .labelsHidden()
                        .foregroundStyle(SeeCueColor.fg)
                        .onSubmit(appendAntiPattern)
                    Button("添加") {
                        appendAntiPattern()
                    }
                    .buttonStyle(.glass)
                    .disabled(newAntiPattern.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
            } header: {
                sectionHeader("雷区清单", subtitle: "点一下常用雷区即可拦截，也可以手写补充")
            }

            if draftProfile.antiPatterns.isEmpty {
                Section {
                    ContentUnavailableView(
                        "还没有添加雷区",
                        systemImage: "shield",
                        description: Text("比如「不叫亲爱的/宝贝」「不连发感叹号」")
                    )
                    .listRowBackground(Color.clear)
                }
            } else {
                Section {
                    ForEach(draftProfile.antiPatterns, id: \.self) { rule in
                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: "nosign")
                                .font(.footnote.weight(.medium))
                                .foregroundStyle(SeeCueColor.danger)
                                .padding(.top, 2)
                            Text(rule)
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fg)
                            Spacer(minLength: 0)
                        }
                        .padding(.vertical, 4)
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                            Button(role: .destructive) {
                                withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.24)) {
                                    draftProfile.antiPatterns.removeAll { $0 == rule }
                                }
                            } label: {
                                Label("删除", systemImage: "trash")
                            }
                        }
                    }
                } header: {
                    HStack {
                        Text("已拦截")
                        Spacer()
                        Text("\(draftProfile.antiPatterns.count) 条")
                            .monospacedDigit()
                            .contentTransition(.numericText())
                    }
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                }
            }
        }
        .listStyle(.plain)
        .warmPaperCanvas()
    }

    // MARK: - Public Image Tab

    private var publicImageForm: some View {
        Form {
            if let lastMerged = draftProfile.lifeProfile.sourceSummary?.lastMergedAt {
                Section {
                    HStack(spacing: 10) {
                        Image(systemName: "clock.arrow.circlepath")
                            .foregroundStyle(SeeCueColor.accent)
                        Text("最近同步于 \(SelfProfileFormatters.shortDate(from: lastMerged))")
                            .font(.footnote)
                            .monospacedDigit()
                            .foregroundStyle(SeeCueColor.fgSecondary)
                        Spacer()
                        Button("再次分析") {
                            store.presentStyleLearner(mode: .socialLink)
                        }
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(SeeCueColor.accent)
                    }
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
            }

            Section {
                SelfProfileTagFlowLayout(spacing: 8) {
                    ForEach(StyleWorkshopPresets.interestOptions, id: \.self) { interest in
                        selectableChip(
                            title: interest,
                            isSelected: draftProfile.lifeProfile.interests.contains(interest)
                        ) {
                            toggleItem(interest, in: &draftProfile.lifeProfile.interests)
                        }
                    }
                }
                .padding(.vertical, 4)

                tagFlowSection(
                    items: $draftProfile.lifeProfile.interests,
                    inputText: $newInterest,
                    placeholder: "添加其他兴趣爱好，回车确认",
                    emptyHint: "还没填兴趣爱好"
                )
            } header: {
                sectionHeader("兴趣爱好", subtitle: "帮 AI 找共同话题，不会盖掉私聊口吻")
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                labeledEditor(title: "日常节奏", placeholder: "周末爱去咖啡店、偶尔夜跑", text: $draftProfile.lifeProfile.lifestyle)
                labeledEditor(title: "穿搭氛围", placeholder: "简约通勤、偏暖色调", text: $draftProfile.lifeProfile.appearanceAndStyle)
                labeledEditor(title: "公开表达", placeholder: "发动态偏随性图文记录", text: $draftProfile.lifeProfile.publicExpressionStyle)
                labeledEditor(title: "第一印象", placeholder: "好相处、有自己节奏", text: $draftProfile.lifeProfile.publicImpression)
                labeledEditor(title: "自我简介", placeholder: "用一两句话概括自己的生活状态", text: $draftProfile.lifeProfile.selfBioSummary)
            } header: {
                sectionHeader("生活与公开形象", subtitle: "可通过「学我风格」读社交主页自动补充")
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                tagFlowSection(
                    items: $draftProfile.lifeProfile.valueHighlights,
                    inputText: $newHighlight,
                    placeholder: "添加加分闪光点，回车确认",
                    emptyHint: "还没填闪光点"
                )
            } header: {
                sectionHeader("个人亮点", subtitle: "自然体现即可，不用刻意炫耀")
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
    }

    // MARK: - Style Samples Tab

    private var samplesList: some View {
        List {
            Section {
                HStack {
                    Text("记下你觉得聊得自然、很有自己味道的原话")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.fgMuted)
                    Spacer()
                    Button {
                        showAddSampleSheet = true
                    } label: {
                        Label("新增示例", systemImage: "plus")
                            .font(.footnote.weight(.medium))
                    }
                    .buttonStyle(.glass)
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
            }

            if store.styleSamples.isEmpty {
                Section {
                    ContentUnavailableView {
                        Label("还没有原话示例", systemImage: "quote.opening")
                    } description: {
                        Text("点右上角「学我风格」批量提炼，或点「新增示例」手动记一条。")
                    } actions: {
                        Button("学我风格") {
                            store.presentStyleLearner(mode: .screenshots)
                        }
                        .buttonStyle(.glass)
                    }
                    .listRowBackground(Color.clear)
                }
            } else {
                Section {
                    ForEach(store.styleSamples) { sample in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 8) {
                                Text(sample.scenarioTag)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(SeeCueColor.accentFg)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(SeeCueColor.accentSoft, in: Capsule())
                                Spacer()
                                Text(SelfProfileFormatters.shortDate(from: sample.createdAt))
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                    .monospacedDigit()
                            }

                            if !sample.contextPrompt.isEmpty {
                                Text("TA：\(sample.contextPrompt)")
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                                    .lineLimit(2)
                            }

                            Text(sample.myActualReply)
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fg)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 7)
                                .background(SeeCueColor.bubbleCueBg, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                            if let why = sample.whyItWorks, !why.isEmpty {
                                Text(why)
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                            }
                        }
                        .padding(.vertical, 6)
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                            Button(role: .destructive) {
                                samplePendingDelete = sample
                            } label: {
                                Label("删除", systemImage: "trash")
                            }
                        }
                    }
                } header: {
                    HStack {
                        Text("参考语料")
                        Spacer()
                        Text("\(store.styleSamples.count) 条")
                            .monospacedDigit()
                            .contentTransition(.numericText())
                    }
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                }
            }
        }
        .listStyle(.plain)
        .warmPaperCanvas()
    }

    // MARK: - Helpers

    private func sectionHeader(_ title: String, subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(SeeCueColor.fgSecondary)
            Text(subtitle)
                .font(.caption2)
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .textCase(nil)
    }

    private func labeledEditor(title: String, placeholder: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgMuted)
            TextField("", text: text, prompt: Text(placeholder), axis: .vertical)
                .labelsHidden()
                .lineLimit(1...4)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fg)
        }
        .padding(.vertical, 2)
    }

    private func tagFlowSection(
        items: Binding<[String]>,
        inputText: Binding<String>,
        placeholder: String,
        emptyHint: String
    ) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if items.wrappedValue.isEmpty {
                Text(emptyHint)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            } else {
                SelfProfileTagFlowLayout(spacing: 8) {
                    ForEach(items.wrappedValue, id: \.self) { tag in
                        HStack(spacing: 4) {
                            Text(tag)
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SeeCueColor.fg)
                            Button {
                                withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.22)) {
                                    items.wrappedValue.removeAll { $0 == tag }
                                }
                            } label: {
                                Image(systemName: "xmark")
                                    .font(.system(size: 9, weight: .bold))
                                    .foregroundStyle(SeeCueColor.fgMuted)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(SeeCueColor.surface2, in: Capsule())
                        .overlay(Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1))
                    }
                }
            }

            HStack(spacing: 8) {
                TextField("", text: inputText, prompt: Text(placeholder))
                    .labelsHidden()
                    .font(.subheadline)
                    .foregroundStyle(SeeCueColor.fg)
                    .onSubmit {
                        appendTag(from: inputText, into: items)
                    }
                Button("添加") {
                    appendTag(from: inputText, into: items)
                }
                .buttonStyle(.glass)
                .disabled(inputText.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(.vertical, 4)
    }

    private func applyLengthPreset(_ preset: StyleWorkshopPresets.LengthPreset) {
        selectedLengthID = preset.id
        draftProfile.surfaceStyle.sentenceLength = preset.sentenceLength
        draftProfile.surfaceStyle.chunkingHabit = preset.chunkingHabit
        draftProfile.surfaceStyle.punctuationHabit = preset.punctuationHabit
    }

    private func applyEmojiPreset(_ preset: StyleWorkshopPresets.EmojiPreset) {
        selectedEmojiID = preset.id
        draftProfile.surfaceStyle.emojiHabit = preset.emojiHabit
    }

    private func applyVibePreset(_ preset: StyleWorkshopPresets.VibePreset) {
        selectedVibeID = preset.id
        draftProfile.corePersona.socialVibe = preset.socialVibe
        draftProfile.corePersona.humorStyle = preset.humorStyle
    }

    private func toggleBoundaryPreset(_ preset: StyleWorkshopPresets.BoundaryPreset) {
        if selectedBoundaryIDs.contains(preset.id) {
            selectedBoundaryIDs.remove(preset.id)
        } else {
            selectedBoundaryIDs.insert(preset.id)
        }
        let clauses = StyleWorkshopPresets.boundaryOptions
            .filter { selectedBoundaryIDs.contains($0.id) }
            .map(\.clause)
        draftProfile.corePersona.expressionBoundary = clauses.joined(separator: "，")
    }

    private func toggleItem(_ item: String, in array: inout [String]) {
        if let idx = array.firstIndex(of: item) {
            array.remove(at: idx)
        } else {
            array.append(item)
        }
    }

    private func appendTag(from input: Binding<String>, into items: Binding<[String]>) {
        let trimmed = input.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if !items.wrappedValue.contains(trimmed) {
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.22)) {
                items.wrappedValue.append(trimmed)
            }
        }
        input.wrappedValue = ""
    }

    private func appendAntiPattern() {
        let trimmed = newAntiPattern.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if !draftProfile.antiPatterns.contains(trimmed) {
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.22)) {
                draftProfile.antiPatterns.append(trimmed)
            }
        }
        newAntiPattern = ""
    }

    private func syncFromStore(force: Bool) {
        guard force || !hasHydrated else { return }
        draftProfile = store.selfProfile
        selectedLengthID = StyleWorkshopPresets.matchLengthID(for: draftProfile.surfaceStyle)
        selectedEmojiID = StyleWorkshopPresets.matchEmojiID(for: draftProfile.surfaceStyle)
        selectedVibeID = StyleWorkshopPresets.matchVibeID(for: draftProfile.corePersona)
        var matchedBoundaries = Set<String>()
        for option in StyleWorkshopPresets.boundaryOptions {
            if draftProfile.corePersona.expressionBoundary.contains(String(option.clause.prefix(3))) {
                matchedBoundaries.insert(option.id)
            }
        }
        if matchedBoundaries.isEmpty && !store.isSelfProfileCustomized {
            matchedBoundaries.insert("no_flattery")
        }
        selectedBoundaryIDs = matchedBoundaries
        isDirty = false
        hasHydrated = true
    }

    private func commitWorkshopProfile() async {
        guard !isSaving else { return }
        isSaving = true
        defer { isSaving = false }
        var profileToSave = draftProfile
        if !store.isSelfProfileCustomized {
            let customOrSelectedTaboos = profileToSave.antiPatterns.filter {
                !SelfProfileRecord.defaultAntiPatterns.contains($0)
            }
            if !customOrSelectedTaboos.isEmpty {
                profileToSave.antiPatterns = customOrSelectedTaboos
            }
        }
        do {
            try await store.saveSelfProfile(profileToSave, markCustomized: true)
            draftProfile = store.selfProfile
            isDirty = false
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.26)) {
                showWorkshopManually = false
                showFullEditor = true
            }
        } catch {
            store.showToast(error.localizedDescription, tone: .error)
            PlatformHaptics.warning()
        }
    }

    private func performSave() async {
        guard !isSaving else { return }
        isSaving = true
        defer { isSaving = false }
        do {
            try await store.saveSelfProfile(draftProfile, markCustomized: true)
            isDirty = false
            draftProfile = store.selfProfile
        } catch {
            store.showToast(error.localizedDescription, tone: .error)
            PlatformHaptics.warning()
        }
    }
}

// MARK: - Add Style Sample Sheet

struct AddStyleSampleSheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss

    @State private var scenarioTag = "日常接话"
    @State private var contextPrompt = ""
    @State private var myActualReply = ""
    @State private var whyItWorks = ""
    @State private var isSaving = false
    @State private var errorMessage: String?
    @FocusState private var isReplyFocused: Bool

    private let presetTags = ["日常接话", "化解冷场", "适度调侃", "邀约试探", "边界拒绝", "工作得体"]

    private var canSave: Bool {
        !myActualReply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isSaving
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(presetTags, id: \.self) { tag in
                                Button {
                                    PlatformHaptics.selection()
                                    scenarioTag = tag
                                } label: {
                                    Text(tag)
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(scenarioTag == tag ? SeeCueColor.onAccent : SeeCueColor.fgSecondary)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 6)
                                        .background(
                                            scenarioTag == tag ? SeeCueColor.accent : SeeCueColor.surface2,
                                            in: Capsule()
                                        )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    TextField("", text: $scenarioTag, prompt: Text("自定义场景标签"))
                        .labelsHidden()
                        .font(.subheadline)
                } header: {
                    Text("场景")
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)

                Section {
                    TextField("", text: $contextPrompt, prompt: Text("当时 TA 说了什么（选填）"), axis: .vertical)
                        .labelsHidden()
                        .lineLimit(2...4)
                        .font(.subheadline)
                    TextField("", text: $myActualReply, prompt: Text("我实际发的那句话"), axis: .vertical)
                        .labelsHidden()
                        .lineLimit(2...5)
                        .font(.subheadline)
                        .focused($isReplyFocused)
                } header: {
                    Text("原话内容")
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)

                Section {
                    TextField("", text: $whyItWorks, prompt: Text("为什么这句好使（选填）"), axis: .vertical)
                        .labelsHidden()
                        .lineLimit(1...3)
                        .font(.subheadline)
                } header: {
                    Text("小备注")
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)

                if let errorMessage, !errorMessage.isEmpty {
                    Section {
                        Text(errorMessage)
                            .font(.footnote)
                            .foregroundStyle(SeeCueColor.danger)
                    }
                    .listRowBackground(Color.clear)
                }
            }
            .formStyle(.grouped)
            .warmPaperCanvas()
            .navigationTitle("新增原话示例")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        Task { await save() }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!canSave)
                }
            }
            .onAppear { isReplyFocused = true }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(minWidth: 460, minHeight: 420)
        #endif
    }

    private func save() async {
        let reply = myActualReply.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !reply.isEmpty else { return }
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }

        let sample = StyleSampleRecord(
            profileId: store.selfProfile.id,
            scenarioTag: scenarioTag.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "日常接话" : scenarioTag.trimmingCharacters(in: .whitespacesAndNewlines),
            contextPrompt: contextPrompt.trimmingCharacters(in: .whitespacesAndNewlines),
            myActualReply: reply,
            whyItWorks: whyItWorks.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : whyItWorks.trimmingCharacters(in: .whitespacesAndNewlines)
        )
        do {
            try await store.addStyleSample(sample)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }
}

// MARK: - Tag Flow Layout & Formatters

struct SelfProfileTagFlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? 320
        var currentX: CGFloat = 0
        var currentY: CGFloat = 0
        var rowHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if currentX + size.width > maxWidth, currentX > 0 {
                currentX = 0
                currentY += rowHeight + spacing
                rowHeight = 0
            }
            currentX += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }

        return CGSize(width: maxWidth, height: currentY + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var currentX = bounds.minX
        var currentY = bounds.minY
        var rowHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if currentX + size.width > bounds.maxX, currentX > bounds.minX {
                currentX = bounds.minX
                currentY += rowHeight + spacing
                rowHeight = 0
            }
            subview.place(at: CGPoint(x: currentX, y: currentY), proposal: ProposedViewSize(size))
            currentX += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

enum SelfProfileFormatters {
    static func shortDate(from unixMs: Int64) -> String {
        let date = unixMs.unixMillisecondsDate
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.dateFormat = "MM/dd HH:mm"
        return formatter.string(from: date)
    }
}
