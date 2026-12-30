import SwiftUI

// MARK: - Self Style Learner Sheet (Native 2-Step NavigationStack)

public struct SelfStyleLearnerSheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    enum NavRoute: Hashable {
        case mergePreview
    }

    @State private var navPath: [NavRoute] = []
    @State private var sourceMode: SelfStyleSourceMode
    @State private var rawText = ""
    @State private var selectedImages: [Data] = []
    @State private var socialLinkInput = ""
    @State private var collectOptions: SocialCollectOptions = SocialCollectOptions(ownerType: .selfProfile)

    @State private var isAnalyzing = false
    @State private var statusMessageIndex = 0
    @State private var errorMessage: String?

    private enum ActiveSheet: Identifiable {
        case collector(SocialCollectorPresentation)
        case quickKey

        var id: String {
            switch self {
            case .collector(let item): return "collector-\(item.id.uuidString)"
            case .quickKey: return "quickKey"
            }
        }
    }

    @State private var activeSheet: ActiveSheet?
    @State private var pendingSocialPayload: SocialCollectedPayload?
    @State private var activeSnapshotId: String?

    // Preview state
    @State private var distillResult: SelfStyleDistillResult?
    @State private var includeSurfaceStyle = true
    @State private var includeCorePersona = true
    @State private var selectedCatchphrases: Set<String> = []
    @State private var selectedAntiPatterns: Set<String> = []
    @State private var selectedInterests: Set<String> = []
    @State private var selectedSuggestionIDs: Set<String> = []
    @State private var selectedSampleIDs: Set<String> = []
    @State private var isMerging = false

    private let thinkingMessages = [
        "正在细读你的用词节奏和句长…",
        "留意你的标点习惯与情绪温度…",
        "挑出最有你味道的几句原话…",
        "整理可以顺手合入的说话习惯…",
    ]

    public init(store: AppStore) {
        self.store = store
        self._sourceMode = State(initialValue: store.styleLearnerInitialMode)
    }

    private var canStartAction: Bool {
        guard !isAnalyzing else { return false }
        switch sourceMode {
        case .text:
            return !rawText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        case .screenshots:
            return !selectedImages.isEmpty
        case .socialLink:
            return store.socialCollector.parseShareTextOrURL(socialLinkInput) != nil
        }
    }

    private var parsedSocialLink: ParsedSocialLink? {
        store.socialCollector.parseShareTextOrURL(socialLinkInput)
    }

    private var selectedMergeCount: Int {
        guard let result = distillResult else { return 0 }
        var total = 0
        if includeSurfaceStyle && result.surfaceStyle != nil { total += 1 }
        if includeCorePersona && result.corePersona != nil { total += 1 }
        total += selectedCatchphrases.count
        total += selectedAntiPatterns.count
        total += selectedInterests.count
        total += selectedSuggestionIDs.count
        total += selectedSampleIDs.count
        return total
    }

    public var body: some View {
        NavigationStack(path: $navPath) {
            Group {
                if isAnalyzing {
                    analyzingStepView
                        .transition(SeeCueMotion.swapTransition(reduceMotion))
                } else {
                    inputStepView
                        .transition(SeeCueMotion.swapTransition(reduceMotion))
                }
            }
            .animation(.snappy(duration: 0.28), value: isAnalyzing)
            .background(SeeCueColor.canvas)
            .navigationTitle("学习我的风格")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(sourceMode == .socialLink ? "读取主页" : "开始提炼") {
                        Task { await handleStartAction() }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!canStartAction)
                }
            }
            .navigationDestination(for: NavRoute.self) { route in
                switch route {
                case .mergePreview:
                    mergePreviewStepView
                }
            }
        }
        .sheet(item: $activeSheet, onDismiss: {
            if let payload = pendingSocialPayload {
                pendingSocialPayload = nil
                Task { await processCollectedSocialPayload(payload) }
            }
        }) { sheet in
            switch sheet {
            case .collector(let item):
                SocialLoginCollectorSheet(
                    initialURL: item.url,
                    platform: item.platform,
                    options: item.options,
                    onCompleted: { payload in
                        guard case .collector(let current) = activeSheet, current.id == item.id else { return }
                        pendingSocialPayload = payload
                        activeSheet = nil
                    },
                    onCancel: {
                        pendingSocialPayload = nil
                        activeSheet = nil
                    }
                )
                .id(item.id)
            case .quickKey:
                QuickKeySheet(store: store)
            }
        }
        .onAppear {
            sourceMode = store.styleLearnerInitialMode
        }
        .task(id: isAnalyzing) {
            guard isAnalyzing else { return }
            statusMessageIndex = 0
            while isAnalyzing && !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1.8))
                if isAnalyzing {
                    withAnimation(.snappy(duration: 0.26)) {
                        statusMessageIndex = (statusMessageIndex + 1) % thinkingMessages.count
                    }
                }
            }
        }
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 620, height: 640)
        #endif
    }

    // MARK: - Step 1: Material Input

    private var inputStepView: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Picker("学习素材来源", selection: $sourceMode.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.24))) {
                    ForEach(SelfStyleSourceMode.allCases) { mode in
                        Text(mode.rawValue).tag(mode)
                    }
                }
                .pickerStyle(.segmented)

                Group {
                    switch sourceMode {
                    case .text:
                        textInputSection
                    case .screenshots:
                        screenshotInputSection
                    case .socialLink:
                        socialLinkInputSection
                    }
                }
                .transition(SeeCueMotion.swapTransition(reduceMotion))
                .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.24), value: sourceMode)

                if let errorMessage, !errorMessage.isEmpty {
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(SeeCueColor.danger)
                            .font(.footnote)
                        Text(errorMessage)
                            .font(.footnote)
                            .foregroundStyle(SeeCueColor.danger)
                        Spacer(minLength: 0)
                    }
                    .padding(12)
                    .background(SeeCueColor.danger.opacity(0.08), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(SeeCueColor.danger.opacity(0.25), lineWidth: 1))
                }
            }
            .padding(20)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var textInputSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("贴几段你平时的聊天原话，建议标出「我：」方便认出你的句子。")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)

            TextEditor(text: $rawText)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fg)
                .scrollContentBackground(.hidden)
                .padding(12)
                .frame(minHeight: 240)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                )
                .overlay(alignment: .topLeading) {
                    if rawText.isEmpty {
                        Text("例如：\nTA：周末有空出来喝咖啡吗\n我：看你时间哈哈 这周六下午应该行\n我：别找太吵的店就行")
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .padding(.horizontal, 17)
                            .padding(.vertical, 20)
                            .allowsHitTesting(false)
                    }
                }

            HStack {
                Text("已输入 \(rawText.count) 字")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .monospacedDigit()
                    .contentTransition(.numericText())
                Spacer()
                Button {
                    if let pasted = PlatformClipboard.readText(), !pasted.isEmpty {
                        rawText = rawText.isEmpty ? pasted : rawText + "\n" + pasted
                    }
                } label: {
                    Label("粘贴文字", systemImage: "doc.on.clipboard")
                        .font(.caption.weight(.medium))
                }
                .buttonStyle(.glass)
            }
        }
    }

    private var screenshotInputSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("选几张自己的聊天截图，SeeCue 会分清左右气泡并总结你的说话节奏。")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)

            ImageAttachmentBar(images: $selectedImages, maxCount: 6)
                .padding(14)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                )

            Text("截图仅在你点击「开始提炼」时发往你配置的 AI 服务，分析后可勾选再合入。")
                .font(.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
    }

    private var socialLinkInputSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("贴入你自己的小红书、抖音或微博主页链接，补充生活兴趣与公开印象，不会盖掉私聊口吻。")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)

            HStack(spacing: 8) {
                TextField("粘贴主页链接或分享口令…", text: $socialLinkInput, axis: .vertical)
                    .lineLimit(1...3)
                    .font(.subheadline)
                    .foregroundStyle(SeeCueColor.fg)
                Button {
                    if let pasted = PlatformClipboard.readText(), !pasted.isEmpty {
                        socialLinkInput = pasted
                    }
                } label: {
                    Image(systemName: "doc.on.clipboard")
                        .font(.subheadline)
                }
                .buttonStyle(.glass)
            }
            .padding(12)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
            )

            if let parsed = parsedSocialLink {
                HStack(spacing: 8) {
                    Image(systemName: parsed.platform.symbolName)
                        .foregroundStyle(SeeCueColor.accent)
                    Text("已识别：\(parsed.platform.displayName)")
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(SeeCueColor.fg)
                    Spacer()
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(SeeCueColor.success)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(SeeCueColor.accentSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            } else if !socialLinkInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Text("暂未识别出支持的主页链接（支持小红书 / 抖音 / 微博）")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.warning)
            }

            HairlineDivider()

            VStack(alignment: .leading, spacing: 10) {
                Text("本次读取板块")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                HStack(spacing: 12) {
                    Toggle("作品", isOn: $collectOptions.includePosts)
                    Toggle("喜欢", isOn: $collectOptions.includeLikes)
                    Toggle("收藏", isOn: $collectOptions.includeFavorites)
                }
                .toggleStyle(.switch)
                .tint(SeeCueColor.accent)
                .font(.footnote)
            }
        }
    }

    // MARK: - Step 1.5: Thinking Transition

    private var analyzingStepView: some View {
        VStack(spacing: 18) {
            Spacer()
            SeeCueCatHeadView(mood: .thinking, size: 78)
            Text(thinkingMessages[statusMessageIndex])
                .font(.headline)
                .foregroundStyle(SeeCueColor.fg)
                .multilineTextAlignment(.center)
                .id(statusMessageIndex)
                .transition(SeeCueMotion.swapTransition(reduceMotion))
            Text("请稍候几秒，马上帮你整理出可勾选的风格预览")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(24)
    }

    // MARK: - Step 2: Merge Preview (Native Push)

    private var mergePreviewStepView: some View {
        Group {
            if let result = distillResult {
                List {
                    if !result.summaryNote.isEmpty {
                        Section {
                            HStack(alignment: .top, spacing: 10) {
                                Image(systemName: "sparkles")
                                    .foregroundStyle(SeeCueColor.accent)
                                Text(result.summaryNote)
                                    .font(.subheadline)
                                    .foregroundStyle(SeeCueColor.fg)
                            }
                            .padding(.vertical, 4)
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                    }

                    if let surface = result.surfaceStyle {
                        Section("表达节奏") {
                            Toggle(isOn: $includeSurfaceStyle) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("更新句长、标点与分条习惯")
                                        .font(.subheadline.weight(.medium))
                                        .foregroundStyle(SeeCueColor.fg)
                                    Text("\(surface.sentenceLength) · \(surface.punctuationHabit)")
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.fgMuted)
                                        .lineLimit(2)
                                }
                            }
                            .tint(SeeCueColor.accent)
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                    }

                    if let persona = result.corePersona {
                        Section("说话底色") {
                            Toggle(isOn: $includeCorePersona) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("更新幽默方式与整体气质")
                                        .font(.subheadline.weight(.medium))
                                        .foregroundStyle(SeeCueColor.fg)
                                    Text("\(persona.humorStyle) · \(persona.socialVibe)")
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.fgMuted)
                                        .lineLimit(2)
                                }
                            }
                            .tint(SeeCueColor.accent)
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                    }

                    if !result.suggestedCatchphrases.isEmpty {
                        Section("发现的口头禅") {
                            selectableCapsuleGroup(
                                items: result.suggestedCatchphrases,
                                selection: $selectedCatchphrases
                            )
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                    }

                    if !result.antiPatterns.isEmpty {
                        Section("不想说的雷区") {
                            selectableCapsuleGroup(
                                items: result.antiPatterns,
                                selection: $selectedAntiPatterns
                            )
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                    }

                    if !result.suggestedInterests.isEmpty {
                        Section("兴趣爱好") {
                            selectableCapsuleGroup(
                                items: result.suggestedInterests,
                                selection: $selectedInterests
                            )
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                    }

                    if !result.suggestions.isEmpty {
                        Section("公开形象补充") {
                            ForEach(result.suggestions) { suggestion in
                                Toggle(isOn: Binding(
                                    get: { selectedSuggestionIDs.contains(suggestion.id) },
                                    set: { isOn in
                                        if isOn {
                                            selectedSuggestionIDs.insert(suggestion.id)
                                        } else {
                                            selectedSuggestionIDs.remove(suggestion.id)
                                        }
                                    }
                                )) {
                                    VStack(alignment: .leading, spacing: 4) {
                                        HStack(spacing: 6) {
                                            Text(suggestion.label)
                                                .font(.subheadline.weight(.medium))
                                                .foregroundStyle(SeeCueColor.fg)
                                            Text(suggestion.changeType.displayName)
                                                .font(.caption2.weight(.medium))
                                                .foregroundStyle(SeeCueColor.accentFg)
                                                .padding(.horizontal, 6)
                                                .padding(.vertical, 2)
                                                .background(SeeCueColor.accentSoft, in: Capsule())
                                        }
                                        Text(suggestion.suggestedValue.displayText)
                                            .font(.caption)
                                            .foregroundStyle(SeeCueColor.fgMuted)
                                            .lineLimit(3)
                                    }
                                }
                                .tint(SeeCueColor.accent)
                            }
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                    }

                    if !result.suggestedSamples.isEmpty {
                        Section("挑出的好句子") {
                            ForEach(result.suggestedSamples) { sample in
                                Toggle(isOn: Binding(
                                    get: { selectedSampleIDs.contains(sample.id) },
                                    set: { isOn in
                                        if isOn {
                                            selectedSampleIDs.insert(sample.id)
                                        } else {
                                            selectedSampleIDs.remove(sample.id)
                                        }
                                    }
                                )) {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(sample.scenarioTag)
                                            .font(.caption2.weight(.medium))
                                            .foregroundStyle(SeeCueColor.accentFg)
                                        Text(sample.myActualReply)
                                            .font(.subheadline)
                                            .foregroundStyle(SeeCueColor.fg)
                                        if !sample.whyItWorks.isEmpty {
                                            Text(sample.whyItWorks)
                                                .font(.caption2)
                                                .foregroundStyle(SeeCueColor.fgSubtle)
                                        }
                                    }
                                }
                                .tint(SeeCueColor.accent)
                            }
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                    }
                }
                .listStyle(.plain)
                .warmPaperCanvas()
            } else {
                ContentUnavailableView("暂无预览结果", systemImage: "sparkles")
                    .warmPaperCanvas()
            }
        }
        .navigationTitle("风格融合预览")
        .inlineNavigationTitle()
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button {
                    Task { await commitMerge() }
                } label: {
                    if isMerging {
                        ProgressView().controlSize(.small)
                    } else {
                        HStack(spacing: 4) {
                            Text("一键合入")
                            Text("(\(selectedMergeCount))")
                                .monospacedDigit()
                                .contentTransition(.numericText())
                        }
                    }
                }
                .buttonStyle(.glassProminent)
                .disabled(selectedMergeCount == 0 || isMerging)
            }
        }
    }

    private func selectableCapsuleGroup(items: [String], selection: Binding<Set<String>>) -> some View {
        SelfProfileTagFlowLayout(spacing: 8) {
            ForEach(items, id: \.self) { item in
                let isSelected = selection.wrappedValue.contains(item)
                Button {
                    withAnimation(.snappy(duration: 0.2)) {
                        if isSelected {
                            selection.wrappedValue.remove(item)
                        } else {
                            selection.wrappedValue.insert(item)
                        }
                    }
                } label: {
                    HStack(spacing: 5) {
                        Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                            .font(.caption)
                            .foregroundStyle(isSelected ? SeeCueColor.onAccent : SeeCueColor.fgMuted)
                        Text(item)
                            .font(.caption.weight(.medium))
                            .foregroundStyle(isSelected ? SeeCueColor.onAccent : SeeCueColor.fg)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(isSelected ? SeeCueColor.accent : SeeCueColor.surface2, in: Capsule())
                    .overlay(
                        Capsule().strokeBorder(isSelected ? SeeCueColor.accent : SeeCueColor.line, lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.vertical, 4)
    }

    // MARK: - Actions

    private func handleStartAction() async {
        guard activeSheet == nil, !isAnalyzing else { return }
        errorMessage = nil
        dismissKeyboard()
        if store.needsAIKey {
            activeSheet = .quickKey
            return
        }
        if sourceMode == .socialLink {
            guard let link = parsedSocialLink else {
                errorMessage = "没有识别出有效的主页链接，请粘贴小红书、抖音或微博主页链接。"
                return
            }
            guard let url = URL(string: link.urlString) else {
                errorMessage = "主页链接格式无效，请检查后重试。"
                PlatformHaptics.warning()
                return
            }
            let noticeAccepted = await store.requestSocialCollectNoticeIfNeeded()
            guard noticeAccepted else { return }
            var opts = collectOptions
            opts.ownerType = .selfProfile
            pendingSocialPayload = nil
            activeSheet = .collector(
                SocialCollectorPresentation(
                    url: url,
                    platform: link.platform,
                    options: opts
                )
            )
            return
        }

        isAnalyzing = true
        defer { isAnalyzing = false }

        do {
            let result = try await store.distillSelfStyle(
                rawText: sourceMode == .text ? rawText : "",
                images: sourceMode == .screenshots ? selectedImages : []
            )
            activeSnapshotId = nil
            preparePreview(with: result)
            navPath.append(.mergePreview)
        } catch let appError as AppError where appError.isComplianceCancelledOrRequired {
            return
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }

    private func dismissKeyboard() {
        #if os(iOS)
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        #endif
    }

    private func processCollectedSocialPayload(_ payload: SocialCollectedPayload) async {
        guard !isAnalyzing else { return }
        if store.needsAIKey {
            activeSheet = .quickKey
            return
        }

        isAnalyzing = true
        errorMessage = nil
        defer { isAnalyzing = false }

        do {
            let snapshot = try await store.socialCollector.buildSnapshot(
                from: payload,
                ownerType: .selfProfile,
                ownerId: store.selfProfile.id
            )
            activeSnapshotId = snapshot.id
            let result = try await store.distillSocialSnapshotForSelf(snapshotId: snapshot.id)
            preparePreview(with: result)
            navPath.append(.mergePreview)
        } catch let appError as AppError where appError.isComplianceCancelledOrRequired {
            return
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }

    private func preparePreview(with result: SelfStyleDistillResult) {
        distillResult = result
        includeSurfaceStyle = result.surfaceStyle != nil
        includeCorePersona = result.corePersona != nil
        selectedCatchphrases = Set(result.suggestedCatchphrases)
        selectedAntiPatterns = Set(result.antiPatterns)
        selectedInterests = Set(result.suggestedInterests)
        selectedSuggestionIDs = Set(result.suggestions.map(\.id))
        selectedSampleIDs = Set(result.suggestedSamples.map(\.id))
    }

    private func commitMerge() async {
        guard let result = distillResult, !isMerging else { return }
        isMerging = true
        defer { isMerging = false }

        var updated = store.selfProfile

        if includeSurfaceStyle, let surface = result.surfaceStyle {
            updated.surfaceStyle.sentenceLength = surface.sentenceLength
            updated.surfaceStyle.punctuationHabit = surface.punctuationHabit
            updated.surfaceStyle.emojiHabit = surface.emojiHabit
            updated.surfaceStyle.chunkingHabit = surface.chunkingHabit
        }
        if includeCorePersona, let persona = result.corePersona {
            updated.corePersona = persona
        }

        for phrase in selectedCatchphrases where !updated.surfaceStyle.catchphrases.contains(phrase) {
            updated.surfaceStyle.catchphrases.append(phrase)
        }
        for rule in selectedAntiPatterns where !updated.antiPatterns.contains(rule) {
            updated.antiPatterns.append(rule)
        }
        for interest in selectedInterests where !updated.lifeProfile.interests.contains(interest) {
            updated.lifeProfile.interests.append(interest)
        }

        for suggestion in result.suggestions where selectedSuggestionIDs.contains(suggestion.id) {
            applySuggestion(suggestion, to: &updated)
        }

        if let snapId = activeSnapshotId {
            var mergedIds = updated.lifeProfile.sourceSummary?.mergedSnapshotIds ?? []
            if !mergedIds.contains(snapId) {
                mergedIds.append(snapId)
            }
            updated.lifeProfile.sourceSummary = SelfLifeProfileSourceSummary(
                lastMergedAt: .nowUnixMilliseconds(),
                mergedSnapshotIds: mergedIds
            )
        }
        updated.updatedAt = .nowUnixMilliseconds()

        let newSamples: [StyleSampleRecord] = result.suggestedSamples
            .filter { selectedSampleIDs.contains($0.id) }
            .map { draft in
                StyleSampleRecord(
                    profileId: updated.id,
                    scenarioTag: draft.scenarioTag,
                    contextPrompt: draft.contextPrompt,
                    myActualReply: draft.myActualReply,
                    whyItWorks: draft.whyItWorks.isEmpty ? nil : draft.whyItWorks
                )
            }

        var summary: SocialSnapshotSummary?
        if let snapId = activeSnapshotId {
            let now = Int64.nowUnixMilliseconds()
            if var existingSummary = (try? await store.repository.fetchSocialSnapshot(id: snapId))?.summary {
                existingSummary.selfFusion?.status = .merged
                existingSummary.selfFusion?.mergedAt = now
                existingSummary.selfFusion?.mergedCount = selectedMergeCount
                summary = existingSummary
            } else {
                summary = SocialSnapshotSummary(
                    summaryKind: "self_merge",
                    personaCautionNote: result.summaryNote,
                    builtAt: now
                )
            }
        }

        do {
            try await store.applySelfStyleMerge(
                updatedProfile: updated,
                newSamples: newSamples,
                snapshotId: activeSnapshotId,
                summary: summary
            )
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }

    private func applySuggestion(_ suggestion: SelfSocialFusionSuggestionItem, to profile: inout SelfProfileRecord) {
        switch suggestion.field {
        case .lifeProfileInterests:
            let items = suggestion.suggestedValue.listValue ?? [suggestion.suggestedValue.displayText]
            for item in items where !item.isEmpty && !profile.lifeProfile.interests.contains(item) {
                profile.lifeProfile.interests.append(item)
            }
        case .lifeProfileLifestyle:
            profile.lifeProfile.lifestyle = suggestion.suggestedValue.displayText
        case .lifeProfileAppearanceAndStyle:
            profile.lifeProfile.appearanceAndStyle = suggestion.suggestedValue.displayText
        case .lifeProfilePublicExpressionStyle:
            profile.lifeProfile.publicExpressionStyle = suggestion.suggestedValue.displayText
        case .lifeProfilePublicImpression:
            profile.lifeProfile.publicImpression = suggestion.suggestedValue.displayText
        case .lifeProfileValueHighlights:
            let items = suggestion.suggestedValue.listValue ?? [suggestion.suggestedValue.displayText]
            for item in items where !item.isEmpty && !profile.lifeProfile.valueHighlights.contains(item) {
                profile.lifeProfile.valueHighlights.append(item)
            }
        case .lifeProfileSelfBioSummary:
            profile.lifeProfile.selfBioSummary = suggestion.suggestedValue.displayText
        case .corePersonaHumorStyle:
            profile.corePersona.humorStyle = suggestion.suggestedValue.displayText
        case .corePersonaExpressionBoundary:
            profile.corePersona.expressionBoundary = suggestion.suggestedValue.displayText
        case .corePersonaSocialVibe:
            profile.corePersona.socialVibe = suggestion.suggestedValue.displayText
        case .antiPatterns:
            let items = suggestion.suggestedValue.listValue ?? [suggestion.suggestedValue.displayText]
            for item in items where !item.isEmpty && !profile.antiPatterns.contains(item) {
                profile.antiPatterns.append(item)
            }
        }
    }
}
