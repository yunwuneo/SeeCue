import SwiftUI

/// 用文字或截图获取回复建议、检查待发草稿、复盘聊天。
public struct QuickCueView: View {
    @Bindable public var store: AppStore

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var quickMode: SimulationMode = .coach
    @State private var quickStage: RelationshipStage = .initial
    @State private var coachDraft = CueCoachDraft()
    @State private var sandboxDraft = CueSandboxDraft()
    @State private var postmortemDraft = CuePostmortemDraft()
    @State private var errorMessage: String?
    @State private var isComposerFocused = false
    @State private var showFollowUpSheet = false
    @State private var refineDraft: String = ""
    @State private var refineFocusTrigger: Int = 0
    @State private var isRefineFocused: Bool = false
    @State private var scrollToCueHeaderToken: Int = 0

    public init(store: AppStore) {
        self.store = store
    }

    private var hasImages: Bool {
        switch quickMode {
        case .coach: !coachDraft.images.isEmpty
        case .sandbox: !sandboxDraft.images.isEmpty
        case .postmortem: !postmortemDraft.images.isEmpty
        }
    }

    private var hasText: Bool {
        let fields = switch quickMode {
        case .coach: [coachDraft.context, coachDraft.goal]
        case .sandbox: [sandboxDraft.draft, sandboxDraft.background, sandboxDraft.worry]
        case .postmortem: [postmortemDraft.context, postmortemDraft.focus]
        }
        return fields.contains { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    private var heroTitle: String {
        switch quickMode {
        case .coach: "发来什么了？贴给我看看"
        case .sandbox: "准备发什么？发前先看看反应"
        case .postmortem: "贴一段聊天，看看哪里发生了转折"
        }
    }

    private var followUpCapsuleConfig: (title: String, systemImage: String) {
        switch quickMode {
        case .coach: return ("TA 又回了", "plus.bubble")
        case .sandbox: return ("换个草稿", "square.and.pencil")
        case .postmortem: return ("再贴一段", "doc.on.clipboard")
        }
    }

    private var quickModeBinding: Binding<SimulationMode> {
        Binding(
            get: { quickMode },
            set: { target in
                guard target != quickMode else { return }
                quickMode = target
                errorMessage = nil
                refineDraft = ""
                isRefineFocused = false
                if let result = store.quickCueResult, result.mode != target {
                    store.resetQuickCue()
                }
            }
        )
    }

    private func quickModePicker(_ title: LocalizedStringKey) -> some View {
        Picker(title, selection: quickModeBinding) {
            Text("帮我回").tag(SimulationMode.coach)
            Text("发前看看").tag(SimulationMode.sandbox)
            Text("事后复盘").tag(SimulationMode.postmortem)
        }
        .pickerStyle(.segmented)
        .disabled(store.isRunningQuickCue)
    }

    public var body: some View {
        VStack(spacing: 0) {
            #if os(iOS)
            quickModePicker("选择方式")
                .padding(.horizontal, 16)
                .padding(.vertical, 10)

            HairlineDivider()
            #endif

            ZStack(alignment: .bottomTrailing) {
                if store.isRunningQuickCue {
                    CueLoadingView(
                        stages: CueCopy.loadingStages(mode: quickMode, hasImages: hasImages)
                    )
                    .transition(.opacity)
                } else if let result = store.quickCueResult {
                    resultView(result)
                        .transition(SeeCueMotion.swapTransition(reduceMotion))
                } else {
                    heroEmptyView
                        .id(quickMode)
                        .transition(.opacity)
                }

                if !store.isRunningQuickCue && store.quickCueResult != nil && !isRefineFocused && !store.isRefiningQuickCue {
                    FollowUpGlassCapsule(
                        title: followUpCapsuleConfig.title,
                        systemImage: followUpCapsuleConfig.systemImage
                    ) {
                        showFollowUpSheet = true
                    }
                    .padding(.trailing, 20)
                    .padding(.bottom, 18)
                    .transition(.scale(scale: 0.92).combined(with: .opacity))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: store.isRunningQuickCue)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: store.quickCueResult != nil)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22), value: quickMode)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.2), value: isRefineFocused)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.2), value: store.isRefiningQuickCue)
        }
        .background(SeeCueColor.canvas)
        .navigationTitle("召唤军师")
        .inlineNavigationTitle()
        .toolbar {
            #if os(macOS)
            ToolbarItem(placement: .principal) {
                quickModePicker("选择方式")
                    .frame(maxWidth: 270)
            }
            #endif

            if store.quickCueResult != nil && !store.isRunningQuickCue {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        PlatformHaptics.selection()
                        resetAll()
                    } label: {
                        Text("新一句")
                    }
                }
                ToolbarSpacer(.fixed, placement: .primaryAction)
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        PlatformHaptics.lightImpact()
                        store.showSaveQuickCueSheet = true
                    } label: {
                        Text("存给 TA")
                            .fontWeight(.semibold)
                    }
                    .buttonStyle(.glassProminent)
                    .tint(SeeCueColor.accent)
                }
            }
        }
        .sheet(isPresented: $showFollowUpSheet) {
            followUpSheet
        }
        .onAppear {
            if let result = store.quickCueResult {
                quickMode = result.mode
                quickStage = result.stageSnapshot
            }
            consumePendingQuickCueMode()
        }
        .onChange(of: store.pendingQuickCueMode) { _, _ in
            consumePendingQuickCueMode()
        }
        .onChange(of: store.quickCueRefineSuccessSeq) { _, _ in
            refineDraft = ""
            scrollToCueHeaderToken += 1
        }
    }

    private func consumePendingQuickCueMode() {
        guard let target = store.pendingQuickCueMode else { return }
        store.pendingQuickCueMode = nil
        quickModeBinding.wrappedValue = target
        errorMessage = nil
        refineDraft = ""
        isRefineFocused = false
        if let result = store.quickCueResult, result.mode == target {
            quickStage = result.stageSnapshot
            showFollowUpSheet = false
            if target == .sandbox {
                let parsed = CueCopy.parseSandboxInputContext(result.resolvedInputContext)
                sandboxDraft = CueSandboxDraft(
                    draft: result.detectedDraft ?? parsed.draftMessage,
                    background: parsed.chatContext,
                    worry: result.userGoal ?? ""
                )
            }
        }
    }

    // MARK: - Empty Hero State

    private var heroEmptyView: some View {
        ScrollView {
            VStack(spacing: 0) {
                Spacer(minLength: 28)

                Text(heroTitle)
                    .font(.title2.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .multilineTextAlignment(.center)

                if store.needsAIKey {
                    Button {
                        PlatformHaptics.selection()
                        store.showQuickKeySheet = true
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "key.fill")
                                .font(.system(size: 11, weight: .semibold))
                            Text("还没连上 AI · 填写 API Key 就能用")
                                .font(.caption.weight(.medium))
                            Image(systemName: "arrow.right")
                                .font(.system(size: 10, weight: .semibold))
                        }
                        .foregroundStyle(SeeCueColor.warning)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(SeeCueColor.warningSoft, in: Capsule())
                        .overlay(
                            Capsule()
                                .strokeBorder(SeeCueColor.warningBorder, lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 12)
                }

                VStack(spacing: -14) {
                    SeeCueCatPeekView(
                        isObserving: isComposerFocused || hasText,
                        mood: hasImages ? .thinking : .idle
                    )
                    .zIndex(1)

                    CueComposerPanel(
                        style: .hero,
                        mode: quickMode,
                        isQuickCue: true,
                        stage: $quickStage,
                        coachDraft: $coachDraft,
                        sandboxDraft: $sandboxDraft,
                        postmortemDraft: $postmortemDraft,
                        isRunning: store.isRunningQuickCue,
                        errorMessage: errorMessage,
                        onFocusChange: { focused in
                            withAnimation(.snappy(duration: 0.22)) {
                                isComposerFocused = focused
                            }
                        },
                        onSubmit: {
                            Task { await submitQuickCue() }
                        }
                    )
                }
                .padding(.top, 14)

                shortcutsRow
                    .padding(.top, 20)

                Spacer(minLength: 40)
            }
            .frame(maxWidth: 620)
            .padding(.horizontal, 18)
            .frame(maxWidth: .infinity, minHeight: 520)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(SeeCueColor.canvas)
    }

    private var shortcutsRow: some View {
        let recent = Array(store.contacts.prefix(3))
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                if !recent.isEmpty {
                    Text("或直接帮 TA 回")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .fixedSize()

                    ForEach(recent) { contact in
                        Button {
                            PlatformHaptics.selection()
                            Task {
                                await store.openContactWorkspace(contact.id)
                            }
                        } label: {
                            HStack(spacing: 6) {
                                ContactAvatarView(nickname: contact.nickname, contactId: contact.id, size: 18)
                                Text(contact.nickname)
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.fgSecondary)
                                    .lineLimit(1)
                                if contact.pendingProposalsCount > 0 {
                                    Circle()
                                        .fill(SeeCueColor.warning)
                                        .frame(width: 5, height: 5)
                                }
                            }
                            .padding(.horizontal, 9)
                            .padding(.vertical, 5)
                            .background(SeeCueColor.surface, in: Capsule())
                            .overlay(Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1))
                            .fixedSize()
                        }
                        .buttonStyle(.plain)
                    }
                } else if quickMode == .coach {
                    Text("试试这样贴")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .fixedSize()

                    ForEach(CueCopy.exampleChips, id: \.label) { chip in
                        Button {
                            PlatformHaptics.selection()
                            quickMode = .coach
                            coachDraft.context = chip.text
                        } label: {
                            Text(chip.label)
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(SeeCueColor.surface, in: Capsule())
                                .overlay(Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1))
                                .fixedSize()
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(.horizontal, 2)
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: - Result View

    private func resultView(_ result: QuickCueResult) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HStack(spacing: 6) {
                        Text(result.mode.displayName)
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SeeCueColor.fgSecondary)
                        Text("·")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                        AIDisclosureNote(.inline)
                        Spacer()
                    }

                    switch result.output {
                    case .coach(let output):
                        let versions = store.quickCueVersions
                        let currentIdx = store.activeQuickCueVersionIndex ?? max(0, versions.count - 1)
                        let currentEntry = store.activeQuickCueVersionEntry
                        let maxVer = versions.map(\.version).max() ?? 1
                        let isAtLimit = maxVer >= CoachRefinementConstants.maxRefinementVersion
                        let versionSummary: String = {
                            if (currentEntry?.version ?? 1) <= 1 {
                                return "最初的建议"
                            }
                            if let s = output.refinementSummary?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
                                return s
                            }
                            return "已按你的要求微调"
                        }()
                        let versionState: CueVersionState? = versions.isEmpty ? nil : CueVersionState(
                            index: currentIdx + 1,
                            total: versions.count,
                            summary: versionSummary,
                            onPrev: {
                                guard currentIdx > 0 else { return }
                                store.selectQuickCueVersion(localId: versions[currentIdx - 1].localId)
                            },
                            onNext: {
                                guard currentIdx < versions.count - 1 else { return }
                                store.selectQuickCueVersion(localId: versions[currentIdx + 1].localId)
                            }
                        )
                        CoachResultView(
                            output: output,
                            version: versionState,
                            isRefining: store.isRefiningQuickCue,
                            onTestDraft: { option in
                                sandboxDraft = CueSandboxDraft(
                                    draft: option.messages.joined(separator: "\n"),
                                    background: result.resolvedInputContext,
                                    worry: result.userGoal ?? "",
                                    images: [],
                                    originLabel: option.riskLabel
                                )
                                quickMode = .sandbox
                                errorMessage = nil
                                showFollowUpSheet = true
                            },
                            onRefineFromOption: { option in
                                refineDraft = "按「\(option.riskLabel)」那档，"
                                refineFocusTrigger += 1
                            },
                            onCopied: { _ in
                                store.showToast("已复制这句回复", tone: .success)
                            },
                            refineBar: AnyView(
                                CueRefineBar(
                                    text: $refineDraft,
                                    isRefining: store.isRefiningQuickCue,
                                    refiningSummary: store.refiningQuickCueSummary,
                                    errorMessage: store.quickCueRefineError,
                                    isAtLimit: isAtLimit,
                                    focusTrigger: refineFocusTrigger,
                                    onFocusChange: { focused in
                                        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                                            isRefineFocused = focused
                                        }
                                        if focused {
                                            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                                                withAnimation(.easeOut(duration: 0.22)) {
                                                    proxy.scrollTo("__cue_refine_bar__", anchor: .bottom)
                                                }
                                            }
                                        }
                                    },
                                    onSubmit: { instruction in
                                        store.refineQuickCue(instruction: instruction)
                                    },
                                    onCancel: {
                                        store.cancelQuickCueCoachRefinement()
                                    },
                                    onHandoff: {
                                        let handoff = AgentCoachHandoffDraft(
                                            contactId: nil,
                                            contactNickname: nil,
                                            simulationId: nil,
                                            stageSnapshot: result.stageSnapshot,
                                            version: currentEntry?.version ?? 1,
                                            userGoal: result.userGoal,
                                            inputContext: result.resolvedInputContext,
                                            output: output
                                        )
                                        store.openAgentWithCoachHandoff(handoff)
                                    }
                                )
                            )
                        )
                    case .sandbox(let output):
                        if let detectedDraft = result.detectedDraft {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("从截图读到的草稿")
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                Text(detectedDraft)
                                    .textSelection(.enabled)
                            }
                        }
                        SandboxResultView(
                            output: output,
                            onRetestRewrite: { lines in
                                let parsed = CueCopy.parseSandboxInputContext(result.resolvedInputContext)
                                sandboxDraft.draft = lines.joined(separator: "\n")
                                if !parsed.chatContext.isEmpty {
                                    sandboxDraft.background = parsed.chatContext
                                }
                                sandboxDraft.worry = result.userGoal ?? ""
                                quickMode = .sandbox
                                errorMessage = nil
                                showFollowUpSheet = true
                            },
                            onCopied: { _ in
                                store.showToast("已复制改写内容", tone: .success)
                            }
                        )
                    case .postmortem(let output):
                        PostmortemResultView(
                            contactId: "",
                            output: output,
                            lessons: [],
                            onSaveLesson: { _ in
                                store.showSaveQuickCueSheet = true
                            },
                            onCopied: { _ in
                                store.showToast("已复制备选说法", tone: .success)
                            }
                        )
                    }

                    if !result.selfStyleApplied {
                        Button {
                            store.activeTab = .selfProfile
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: "person.wave.2")
                                    .font(.caption)
                                Text("未设置个人风格 · 去「我的」校准专属口吻")
                                    .font(.caption)
                            }
                            .foregroundStyle(SeeCueColor.fgSubtle)
                        }
                        .buttonStyle(.plain)
                        .padding(.top, 4)
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        HairlineDivider()
                        AIDisclosureNote(.standard)
                    }
                }
                .frame(maxWidth: 700, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.top, 22)
                .padding(.bottom, 86)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(SeeCueColor.canvas)
            .onChange(of: scrollToCueHeaderToken) { _, _ in
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                    withAnimation(.easeOut(duration: 0.26)) {
                        proxy.scrollTo("__cue_section_header__", anchor: .top)
                    }
                }
            }
        }
    }

    // MARK: - Follow-up Composer Sheet

    private var followUpSheet: some View {
        NavigationStack {
            VStack(spacing: 0) {
                quickModePicker("切换模式")
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)

                HairlineDivider()

                CueComposerPanel(
                    style: .sheet,
                    mode: quickMode,
                    isQuickCue: true,
                    stage: $quickStage,
                    coachDraft: $coachDraft,
                    sandboxDraft: $sandboxDraft,
                    postmortemDraft: $postmortemDraft,
                    isRunning: store.isRunningQuickCue,
                    errorMessage: errorMessage,
                    onSubmit: {
                        showFollowUpSheet = false
                        Task { await submitQuickCue() }
                    }
                )
            }
            .background(SeeCueColor.canvas)
            .navigationTitle(followUpCapsuleConfig.title)
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("收起") {
                        showFollowUpSheet = false
                    }
                }
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(minWidth: 460, minHeight: 380)
        #endif
    }

    // MARK: - Actions

    private func submitQuickCue() async {
        errorMessage = nil
        let modeAtSubmit = quickMode
        let sandboxDraftAtSubmit = sandboxDraft
        let runToken = UUID()
        let request: QuickCueRequest

        switch modeAtSubmit {
        case .coach:
            request = QuickCueRequest(
                mode: .coach,
                inputContext: coachDraft.context,
                userGoal: coachDraft.goal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : coachDraft.goal,
                relationshipStage: quickStage,
                imageDataList: coachDraft.images
            )
        case .sandbox:
            request = QuickCueRequest(
                mode: .sandbox,
                inputContext: sandboxDraft.background,
                draftMessage: sandboxDraft.draft,
                userGoal: sandboxDraft.worry.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : sandboxDraft.worry,
                relationshipStage: quickStage,
                imageDataList: sandboxDraft.images
            )
        case .postmortem:
            request = QuickCueRequest(
                mode: .postmortem,
                inputContext: postmortemDraft.context,
                userGoal: postmortemDraft.focus.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : postmortemDraft.focus,
                relationshipStage: quickStage,
                imageDataList: postmortemDraft.images
            )
        }

        do {
            let result = try await store.runQuickCue(request: request, runToken: runToken)
            guard store.isCurrentQuickCueRun(runToken) else { return }
            switch modeAtSubmit {
            case .coach: coachDraft.images = []
            case .sandbox:
                guard sandboxDraft == sandboxDraftAtSubmit else { return }
                sandboxDraft.images = []
                if let detectedDraft = result.detectedDraft {
                    sandboxDraft.draft = detectedDraft
                    sandboxDraft.background = CueCopy.parseSandboxInputContext(result.resolvedInputContext).chatContext
                }
            case .postmortem: postmortemDraft.images = []
            }
        } catch let appError as AppError {
            guard store.isCurrentQuickCueRun(runToken), !appError.isComplianceCancelledOrRequired else { return }
            if case .sandboxDraftMissing(let transcript) = appError {
                guard sandboxDraft == sandboxDraftAtSubmit else { return }
                sandboxDraft.images = []
                sandboxDraft.background = transcript
                if store.quickCueResult != nil {
                    showFollowUpSheet = true
                }
            }
            errorMessage = appError.errorDescription
        } catch {
            guard store.isCurrentQuickCueRun(runToken) else { return }
            errorMessage = error.localizedDescription
        }
    }

    private func resetAll() {
        store.resetQuickCue()
        errorMessage = nil
        isComposerFocused = false
        isRefineFocused = false
        refineDraft = ""
        coachDraft = CueCoachDraft()
        sandboxDraft = CueSandboxDraft()
        postmortemDraft = CuePostmortemDraft()
    }
}
