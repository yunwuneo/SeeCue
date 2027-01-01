import SwiftUI

// MARK: - External AI Memory Import Sheet

public struct ExternalMemoryImportSheet: View {
    @Bindable var store: AppStore
    public var onCompleted: ((AIMemoryImportApplyResult) -> Void)?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private enum Stage {
        case input
        case preview
    }

    @State private var stage: Stage = .input
    @State private var rawText: String = ""
    @State private var promptCopied: Bool = false
    @State private var copyResetTask: Task<Void, Never>?
    @State private var showPromptPreview: Bool = false

    @State private var isParsing: Bool = false
    @State private var showSlowParseHint: Bool = false
    @State private var slowParseHintTask: Task<Void, Never>?
    @State private var isImporting: Bool = false
    @State private var errorMessage: String?
    @State private var needsKeyPrompt: Bool = false
    @State private var showQuickKeySheet: Bool = false

    @State private var parseResult: AIMemoryImportParseResult?
    @State private var selfSelections = AIMemoryImportSelfSelections()
    @State private var contactPlans: [AIMemoryImportContactPlan] = []

    public init(
        store: AppStore,
        onCompleted: ((AIMemoryImportApplyResult) -> Void)? = nil
    ) {
        self.store = store
        self.onCompleted = onCompleted
    }

    private var currentStepIndex: Int {
        if stage == .preview { return 3 }
        if !rawText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return 2 }
        return 1
    }

    private var selectedItemCount: Int {
        guard let parseResult else { return 0 }
        let selfCount = selfSelections.selectedSectionCount(for: parseResult.draft.selfProfile)
        let contactCount = contactPlans.filter(\.included).count
        return selfCount + contactCount
    }

    private var canStartParse: Bool {
        !rawText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isParsing && !isImporting
    }

    private var canConfirmImport: Bool {
        selectedItemCount > 0 && !isImporting && !isParsing
    }

    public var body: some View {
        NavigationStack {
            Form {
                stepIndicatorSection

                if stage == .input {
                    promptSection
                    pasteSection
                } else if let parseResult {
                    previewBannerSection(parseResult)
                    if !parseResult.draft.selfProfile.isEmpty {
                        selfProfileSection(parseResult.draft.selfProfile)
                    }
                    if !parseResult.draft.contacts.isEmpty {
                        contactsSection
                    }
                }
            }
            .formStyle(.grouped)
            .warmPaperCanvas()
            .navigationTitle("从其他 AI 导入记忆")
            .inlineNavigationTitle()
            .toolbar {
                #if os(iOS)
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        dismiss()
                    }
                    .disabled(isParsing || isImporting)
                }
                if stage == .preview {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("重新粘贴") {
                            returnToInputStage()
                        }
                        .disabled(isImporting)
                    }
                }
                #endif
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                bottomActionBar
            }
            .sheet(isPresented: $showQuickKeySheet) {
                QuickKeySheet(store: store)
            }
            .onChange(of: store.needsAIKey) { _, needsKey in
                if !needsKey && needsKeyPrompt {
                    needsKeyPrompt = false
                    errorMessage = nil
                }
            }
        }
        .interactiveDismissDisabled(isParsing || isImporting)
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 540, height: 580)
        #endif
        .onDisappear {
            copyResetTask?.cancel()
            copyResetTask = nil
            slowParseHintTask?.cancel()
            slowParseHintTask = nil
            showSlowParseHint = false
        }
    }

    // MARK: - Step Indicator

    private var stepIndicatorSection: some View {
        Section {
            HStack(spacing: 6) {
                stepChip(number: 1, title: "复制提示词", isActive: currentStepIndex == 1, isDone: currentStepIndex > 1)
                Image(systemName: "chevron.right")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(SeeCueColor.fgSubtle)
                stepChip(number: 2, title: "粘贴回复", isActive: currentStepIndex == 2, isDone: currentStepIndex > 2)
                Image(systemName: "chevron.right")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(SeeCueColor.fgSubtle)
                stepChip(number: 3, title: "确认导入", isActive: currentStepIndex == 3, isDone: false)
            }
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(.vertical, 2)
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 2, trailing: 16))
    }

    private func stepChip(number: Int, title: String, isActive: Bool, isDone: Bool) -> some View {
        HStack(spacing: 4) {
            Text("\(number)")
                .font(.caption2.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(
                    isActive
                        ? SeeCueColor.onAccent
                        : (isDone ? SeeCueColor.accent : SeeCueColor.fgSubtle)
                )
                .frame(width: 16, height: 16)
                .background(
                    isActive
                        ? SeeCueColor.accent
                        : (isDone ? SeeCueColor.accentSoft : SeeCueColor.surface2),
                    in: Circle()
                )
            Text(title)
                .font(SettingsFont.captionMedium)
                .foregroundStyle(
                    isActive
                        ? SeeCueColor.fg
                        : (isDone ? SeeCueColor.fgSecondary : SeeCueColor.fgSubtle)
                )
                .lineLimit(1)
        }
    }

    // MARK: - Stage A: Copy Prompt & Paste Reply

    private var promptSection: some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                Text("把下面的提示词发给 ChatGPT、Claude、Gemini 或豆包，让它把记得的你和常聊的人整理出来。")
                    .font(SettingsFont.value)
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .fixedSize(horizontal: false, vertical: true)

                Button {
                    copyPrompt()
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: promptCopied ? "checkmark" : "doc.on.doc")
                            .font(SettingsFont.valueMedium)
                        Text(promptCopied ? "已复制" : "复制提示词")
                            .font(SettingsFont.rowTitleMedium)
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.glass)
                .tint(promptCopied ? SeeCueColor.success : nil)

                DisclosureGroup("查看提示词全文", isExpanded: $showPromptPreview) {
                    ScrollView {
                        Text(AIMemoryImportPrompt.exportPrompt)
                            .font(SettingsFont.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                    }
                    .frame(maxHeight: 160)
                    .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous)
                            .strokeBorder(SeeCueColor.line, lineWidth: 1)
                    )
                    .padding(.top, 6)
                }
                .font(SettingsFont.captionMedium)
                .foregroundStyle(SeeCueColor.fgMuted)
            }
            .padding(.vertical, 2)
        } header: {
            SettingsSectionHeader(title: "1. 复制提示词发给对方")
        } footer: {
            Text("提示词已提醒对方跳过工作指令与敏感隐私，只整理聊天风格和常聊的人。")
                .font(SettingsFont.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .listRowBackground(SeeCueColor.elevated)
        .listRowSeparatorTint(SeeCueColor.line)
    }

    private var pasteSection: some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Button {
                        pasteFromClipboard()
                    } label: {
                        Label("从剪贴板粘贴", systemImage: "doc.on.clipboard")
                            .font(SettingsFont.captionMedium)
                    }
                    .buttonStyle(.glass)
                    .controlSize(.small)
                    .disabled(isParsing || isImporting)

                    if !rawText.isEmpty {
                        Button {
                            rawText = ""
                            errorMessage = nil
                            needsKeyPrompt = false
                            PlatformHaptics.selection()
                        } label: {
                            Label("清空", systemImage: "xmark.circle")
                                .font(SettingsFont.captionMedium)
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .disabled(isParsing || isImporting)
                    }

                    Spacer(minLength: 0)

                    if !rawText.isEmpty {
                        Text("\(rawText.count) 字")
                            .font(SettingsFont.captionDigits)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                }

                ZStack(alignment: .topLeading) {
                    if rawText.isEmpty {
                        Text("把其他 AI 回复的内容整段粘贴到这里…")
                            .font(SettingsFont.value)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 8)
                            .allowsHitTesting(false)
                    }
                    TextEditor(text: $rawText)
                        .font(SettingsFont.value)
                        .foregroundStyle(SeeCueColor.fg)
                        .scrollContentBackground(.hidden)
                        .frame(minHeight: 150)
                        .disabled(isParsing || isImporting)
                        .onChange(of: rawText) { _, _ in
                            if errorMessage != nil && !needsKeyPrompt {
                                errorMessage = nil
                            }
                        }
                }
                .padding(4)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous)
                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                )
            }
            .padding(.vertical, 2)
        } header: {
            SettingsSectionHeader(title: "2. 粘贴对方整理后的回复")
        } footer: {
            Text("按提示词格式回复时会在本机直接整理，不消耗任何额度；如果是自由文字，也可以交给你的 AI 自动梳理。")
                .font(SettingsFont.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .listRowBackground(SeeCueColor.elevated)
        .listRowSeparatorTint(SeeCueColor.line)
    }

    // MARK: - Stage B: Preview & Confirm

    private func previewBannerSection(_ result: AIMemoryImportParseResult) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    WarmTagPill(
                        text: result.source.badgeText,
                        tone: result.source == .localJSON ? .success : .info,
                        systemImage: result.source == .localJSON ? "checkmark.shield" : "sparkles"
                    )
                    if let sourceAi = result.draft.sourceAi, !sourceAi.isEmpty {
                        WarmTagPill(text: sourceAi, tone: nil, systemImage: "bubble.left")
                    }
                }
                Text("仅补充空白项并追加新条目，不会覆盖你已有的设置。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSecondary)
                if result.truncated {
                    Text("内容较长，已自动选取首尾主要段落完成整理，导入前请顺手核对。")
                        .font(SettingsFont.caption)
                        .foregroundStyle(SeeCueColor.warning)
                }
            }
            .padding(.vertical, 2)
        }
        .listRowBackground(SeeCueColor.elevated)
        .listRowSeparatorTint(SeeCueColor.line)
    }

    private func selfProfileSection(_ profile: ImportedSelfProfileDraft) -> some View {
        Section {
            if profile.hasSurfaceStyle {
                selfSubmoduleRow(
                    title: "表达习惯",
                    summary: surfaceStyleSummary(profile.surfaceStyle),
                    isOn: $selfSelections.includeSurfaceStyle
                ) {
                    VStack(alignment: .leading, spacing: 4) {
                        detailLine("句长", profile.surfaceStyle.sentenceLength)
                        detailLine("标点", profile.surfaceStyle.punctuationHabit)
                        detailLine("分条", profile.surfaceStyle.chunkingHabit)
                        detailLine("表情", profile.surfaceStyle.emojiHabit)
                        if !profile.surfaceStyle.catchphrases.isEmpty {
                            detailLine("口头禅", profile.surfaceStyle.catchphrases.joined(separator: "、"))
                        }
                    }
                }
            }

            if profile.hasCorePersona {
                selfSubmoduleRow(
                    title: "核心人格",
                    summary: corePersonaSummary(profile.corePersona),
                    isOn: $selfSelections.includeCorePersona
                ) {
                    VStack(alignment: .leading, spacing: 4) {
                        detailLine("幽默方式", profile.corePersona.humorStyle)
                        detailLine("表达边界", profile.corePersona.expressionBoundary)
                        detailLine("整体气质", profile.corePersona.socialVibe)
                    }
                }
            }

            if profile.hasAntiPatterns {
                selfSubmoduleRow(
                    title: "绝对雷区",
                    summary: "共 \(profile.antiPatterns.count) 条不想出现的表达",
                    isOn: $selfSelections.includeAntiPatterns
                ) {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(profile.antiPatterns, id: \.self) { item in
                            Text("· \(item)")
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                        }
                    }
                }
            }

            if profile.hasLifeProfile {
                selfSubmoduleRow(
                    title: "生活画像",
                    summary: lifeProfileSummary(profile.lifeProfile),
                    isOn: $selfSelections.includeLifeProfile
                ) {
                    VStack(alignment: .leading, spacing: 4) {
                        if !profile.lifeProfile.interests.isEmpty {
                            detailLine("兴趣", profile.lifeProfile.interests.joined(separator: "、"))
                        }
                        detailLine("生活方式", profile.lifeProfile.lifestyle)
                        detailLine("外在风格", profile.lifeProfile.appearanceAndStyle)
                        detailLine("公开表达", profile.lifeProfile.publicExpressionStyle)
                        detailLine("第一印象", profile.lifeProfile.publicImpression)
                        if !profile.lifeProfile.valueHighlights.isEmpty {
                            detailLine("亮点", profile.lifeProfile.valueHighlights.joined(separator: "、"))
                        }
                        detailLine("自我定位", profile.lifeProfile.selfBioSummary)
                    }
                }
            }

            if profile.hasStyleSamples {
                selfSubmoduleRow(
                    title: "示例语料",
                    summary: "共 \(profile.styleSamples.count) 条真实回复示例",
                    isOn: $selfSelections.includeStyleSamples
                ) {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(profile.styleSamples) { sample in
                            VStack(alignment: .leading, spacing: 2) {
                                Text("[\(sample.scenarioTag)]")
                                    .font(SettingsFont.captionMedium)
                                    .foregroundStyle(SeeCueColor.accentFg)
                                Text("情境：\(sample.contextPrompt)")
                                    .font(SettingsFont.caption)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                                Text("回复：\(sample.myActualReply)")
                                    .font(SettingsFont.caption)
                                    .foregroundStyle(SeeCueColor.fgSecondary)
                            }
                        }
                    }
                }
            }
        } header: {
            SettingsSectionHeader(title: "我的表达与画像")
        }
        .listRowBackground(SeeCueColor.elevated)
        .listRowSeparatorTint(SeeCueColor.line)
    }

    private func selfSubmoduleRow<Details: View>(
        title: String,
        summary: String,
        isOn: Binding<Bool>,
        @ViewBuilder details: @escaping () -> Details
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Toggle(isOn: isOn) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(SettingsFont.rowTitleMedium)
                        .foregroundStyle(SeeCueColor.fg)
                    if !summary.isEmpty {
                        Text(summary)
                            .font(SettingsFont.captionDigits)
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .lineLimit(2)
                    }
                }
            }
            .tint(SeeCueColor.accent)

            DisclosureGroup("查看明细") {
                details()
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 4)
            }
            .font(SettingsFont.captionMedium)
            .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .padding(.vertical, 2)
    }

    private var contactsSection: some View {
        Section {
            ForEach($contactPlans, id: \.importContact.id) { $plan in
                contactPlanRow(plan: $plan)
            }
        } header: {
            SettingsSectionHeader(title: "联系人（共 \(contactPlans.count) 位）")
                .monospacedDigit()
        }
        .listRowBackground(SeeCueColor.elevated)
        .listRowSeparatorTint(SeeCueColor.line)
    }

    private func contactPlanRow(plan: Binding<AIMemoryImportContactPlan>) -> some View {
        let contact = plan.wrappedValue.importContact
        let hasExisting = !store.contacts.isEmpty

        return VStack(alignment: .leading, spacing: 8) {
            Toggle(isOn: plan.included) {
                HStack(spacing: 8) {
                    Text(contact.nickname)
                        .font(SettingsFont.rowTitleMedium)
                        .foregroundStyle(SeeCueColor.fg)
                    WarmTagPill(text: contact.relationshipStage.displayName)
                }
            }
            .tint(SeeCueColor.accent)

            HStack(spacing: 8) {
                Text("特征 \(contact.traits.count) · 记忆 \(contact.memoryFacts.count) · 经验 \(contact.episodicLessons.count)")
                    .font(SettingsFont.captionDigits)
                    .foregroundStyle(SeeCueColor.fgMuted)

                Spacer(minLength: 8)

                if hasExisting {
                    Picker("导入方式", selection: plan.target) {
                        Text("新建联系人").tag(AIMemoryImportContactTarget.create)
                        ForEach(store.contacts) { existing in
                            Text("合并到：\(existing.nickname)")
                                .tag(AIMemoryImportContactTarget.merge(contactId: existing.id))
                        }
                    }
                    .pickerStyle(.menu)
                    .labelsHidden()
                    .font(SettingsFont.caption)
                    .disabled(!plan.wrappedValue.included)
                } else {
                    WarmTagPill(text: "将新建")
                }
            }

            if contact.totalEntryCount > 0 || !contact.currentGoal.isEmpty || !contact.summaryNote.isEmpty {
                DisclosureGroup("查看明细") {
                    VStack(alignment: .leading, spacing: 6) {
                        detailLine("沟通目标", contact.currentGoal)
                        detailLine("备忘", contact.summaryNote)
                        if !contact.traits.isEmpty {
                            Text("特征")
                                .font(SettingsFont.captionMedium)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .padding(.top, 2)
                            ForEach(contact.traits) { trait in
                                Text("· \(trait.traitKey)：\(trait.traitValue)")
                                    .font(SettingsFont.caption)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                            }
                        }
                        if !contact.memoryFacts.isEmpty {
                            Text("共同记忆")
                                .font(SettingsFont.captionMedium)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .padding(.top, 2)
                            ForEach(contact.memoryFacts) { fact in
                                Text("· \(fact.factText)")
                                    .font(SettingsFont.caption)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                            }
                        }
                        if !contact.episodicLessons.isEmpty {
                            Text("相处经验")
                                .font(SettingsFont.captionMedium)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .padding(.top, 2)
                            ForEach(contact.episodicLessons) { lesson in
                                let prefix = lesson.polarity == .negative ? "避坑" : "有效"
                                Text("· [\(prefix)] \(lesson.actionableRule)")
                                    .font(SettingsFont.caption)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 4)
                }
                .font(SettingsFont.captionMedium)
                .foregroundStyle(SeeCueColor.fgSubtle)
            }
        }
        .padding(.vertical, 2)
    }

    // MARK: - Error & Status Banners

    private func errorBanner(message: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: needsKeyPrompt ? "key.fill" : "exclamationmark.triangle.fill")
                    .font(SettingsFont.caption)
                    .foregroundStyle(needsKeyPrompt ? SeeCueColor.warning : SeeCueColor.danger)
                    .padding(.top, 2)
                Text(sanitizeErrorMessage(message))
                    .font(SettingsFont.value)
                    .foregroundStyle(needsKeyPrompt ? SeeCueColor.fgSecondary : SeeCueColor.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }

            if needsKeyPrompt {
                Button {
                    showQuickKeySheet = true
                } label: {
                    Label("去填写 API Key", systemImage: "key")
                        .font(SettingsFont.captionMedium)
                }
                .buttonStyle(.glass)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, SeeCueSpace.lg)
        .padding(.vertical, 10)
        .background(needsKeyPrompt ? SeeCueColor.warningSoft : SeeCueColor.dangerSoft)
    }

    private var slowParseHintBanner: some View {
        HStack(spacing: 8) {
            ProgressView()
                .controlSize(.small)
            Text("未检测到标准格式，正在请本机 AI 帮你自动整理…")
                .font(SettingsFont.caption)
                .foregroundStyle(SeeCueColor.fgSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, SeeCueSpace.lg)
        .padding(.vertical, 10)
        .background(SeeCueColor.surface)
    }

    // MARK: - Bottom Action Bar

    private var bottomActionBar: some View {
        VStack(spacing: 0) {
            if let errorMessage, !errorMessage.isEmpty {
                HairlineDivider()
                errorBanner(message: errorMessage)
            } else if isParsing && showSlowParseHint {
                HairlineDivider()
                slowParseHintBanner
            }

            HairlineDivider()
            Group {
                #if os(iOS)
                primaryButton
                    .frame(maxWidth: .infinity)
                #else
                HStack(spacing: 10) {
                    Button("取消") {
                        dismiss()
                    }
                    .buttonStyle(.glass)
                    .keyboardShortcut(.cancelAction)
                    .disabled(isParsing || isImporting)

                    if stage == .preview {
                        Button("重新粘贴") {
                            returnToInputStage()
                        }
                        .buttonStyle(.glass)
                        .disabled(isParsing || isImporting)
                    }

                    Spacer(minLength: 0)
                    primaryButton
                }
                #endif
            }
            .padding(.horizontal, SeeCueSpace.lg)
            .padding(.vertical, SeeCueSpace.md)
        }
        .background(SeeCueColor.canvas)
    }

    @ViewBuilder
    private var primaryButton: some View {
        if stage == .input {
            Button {
                Task { await startParsing() }
            } label: {
                HStack(spacing: 6) {
                    if isParsing {
                        ProgressView().controlSize(.small)
                    } else {
                        Image(systemName: "sparkles")
                            .font(SettingsFont.valueMedium)
                    }
                    Text(isParsing ? "正在整理…" : "开始解析")
                        .font(SettingsFont.rowTitleMedium)
                }
                #if os(iOS)
                .frame(maxWidth: .infinity)
                #endif
            }
            .buttonStyle(.glassProminent)
            .disabled(!canStartParse)
        } else {
            Button {
                Task { await confirmImport() }
            } label: {
                HStack(spacing: 6) {
                    if isImporting {
                        ProgressView().controlSize(.small)
                    } else {
                        Image(systemName: "tray.and.arrow.down")
                            .font(SettingsFont.valueMedium)
                    }
                    Text(isImporting ? "正在导入…" : "确认导入（已选 \(selectedItemCount) 项）")
                        .font(SettingsFont.rowTitleMedium)
                        .monospacedDigit()
                }
                #if os(iOS)
                .frame(maxWidth: .infinity)
                #endif
            }
            .buttonStyle(.glassProminent)
            .disabled(!canConfirmImport)
        }
    }

    // MARK: - Actions

    private func copyPrompt() {
        PlatformClipboard.copyText(AIMemoryImportPrompt.exportPrompt)
        PlatformHaptics.selection()
        copyResetTask?.cancel()
        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
            promptCopied = true
        }
        copyResetTask = Task {
            try? await Task.sleep(for: .milliseconds(2200))
            guard !Task.isCancelled else { return }
            await MainActor.run {
                withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                    promptCopied = false
                }
            }
        }
    }

    private func pasteFromClipboard() {
        guard let pasted = PlatformClipboard.readText(),
              !pasted.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            errorMessage = "剪贴板里暂时没有可粘贴的文字。"
            needsKeyPrompt = false
            return
        }
        rawText = pasted
        errorMessage = nil
        needsKeyPrompt = false
        PlatformHaptics.selection()
    }

    private func returnToInputStage() {
        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.22)) {
            stage = .input
            errorMessage = nil
            needsKeyPrompt = false
        }
    }

    private func startParsing() async {
        isParsing = true
        errorMessage = nil
        needsKeyPrompt = false
        showSlowParseHint = false
        slowParseHintTask?.cancel()
        slowParseHintTask = Task {
            try? await Task.sleep(for: .milliseconds(800))
            guard !Task.isCancelled else { return }
            await MainActor.run {
                if isParsing {
                    withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                        showSlowParseHint = true
                    }
                }
            }
        }
        defer {
            slowParseHintTask?.cancel()
            slowParseHintTask = nil
            showSlowParseHint = false
            isParsing = false
        }

        do {
            let result = try await store.parseAIMemoryImport(
                rawText: rawText,
                allowAIFallback: true
            )
            applyParseResult(result)
            PlatformHaptics.selection()
        } catch AppError.cancelled {
            // 用户在合规弹窗中主动取消，静默返回
            return
        } catch AIMemoryImportError.aiFallbackRequiresKey {
            needsKeyPrompt = true
            errorMessage = AIMemoryImportError.aiFallbackRequiresKey.errorDescription
            PlatformHaptics.warning()
        } catch {
            errorMessage = sanitizeErrorMessage(error.localizedDescription)
            PlatformHaptics.warning()
        }
    }

    private func applyParseResult(_ result: AIMemoryImportParseResult) {
        parseResult = result
        selfSelections = AIMemoryImportSelfSelections()
        contactPlans = result.draft.contacts.map { contact in
            AIMemoryImportContactPlan(
                importContact: contact,
                included: true,
                target: result.matchedTargets[contact.id] ?? .create
            )
        }
        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.24)) {
            stage = .preview
        }
    }

    private func confirmImport() async {
        guard let parseResult else { return }
        isImporting = true
        errorMessage = nil
        defer { isImporting = false }

        let request = AIMemoryImportApplyRequest(
            sourceAi: parseResult.draft.sourceAi,
            selfProfile: parseResult.draft.selfProfile,
            selfSelections: selfSelections,
            contactPlans: contactPlans
        )

        do {
            let result = try await store.applyAIMemoryImport(request)
            PlatformHaptics.success()
            onCompleted?(result)
            dismiss()
            store.showToast(result.summaryText, tone: .success)
        } catch {
            errorMessage = sanitizeErrorMessage(error.localizedDescription)
            PlatformHaptics.warning()
        }
    }

    // MARK: - Formatting Helpers

    private func sanitizeErrorMessage(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let fallback = "没能顺利完成整理，请稍后重试，或让对方按提示词重新回复。"
        guard !trimmed.isEmpty else { return fallback }
        let pattern = #"(?i)(json|schema|prompt|token|fallback|llm|parse|merge)"#
        if trimmed.range(of: pattern, options: .regularExpression) != nil {
            return fallback
        }
        return trimmed
    }

    @ViewBuilder
    private func detailLine(_ label: String, _ value: String) -> some View {
        if !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            Text("\(label)：\(value)")
                .font(SettingsFont.caption)
                .foregroundStyle(SeeCueColor.fgMuted)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func surfaceStyleSummary(_ style: ImportedSurfaceStyleDraft) -> String {
        var parts: [String] = []
        if !style.sentenceLength.isEmpty { parts.append(style.sentenceLength) }
        if !style.catchphrases.isEmpty { parts.append("口头禅 \(style.catchphrases.count) 个") }
        return parts.isEmpty ? "已识别表达节奏与习惯" : parts.joined(separator: " · ")
    }

    private func corePersonaSummary(_ persona: ImportedCorePersonaDraft) -> String {
        [persona.humorStyle, persona.socialVibe, persona.expressionBoundary]
            .first { !$0.isEmpty } ?? ""
    }

    private func lifeProfileSummary(_ life: ImportedLifeProfileDraft) -> String {
        var parts: [String] = []
        if !life.interests.isEmpty { parts.append("兴趣 \(life.interests.count) 项") }
        if !life.selfBioSummary.isEmpty { parts.append(life.selfBioSummary) }
        return parts.isEmpty ? "已识别生活与兴趣信息" : parts.joined(separator: " · ")
    }
}
