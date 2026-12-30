import SwiftUI

/// 第一屏闪回提词视图：无摩擦贴文字/截图即刻读懂 TA 并给出 3 档耳返回复。
public struct QuickCueView: View {
    @Bindable public var store: AppStore

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var quickMode: SimulationMode = .coach
    @State private var quickStage: RelationshipStage = .initial
    @State private var coachDraft = CueCoachDraft()
    @State private var sandboxDraft = CueSandboxDraft()
    @State private var unusedPostmortemDraft = CuePostmortemDraft()
    @State private var errorMessage: String?
    @State private var isComposerFocused = false
    @State private var showFollowUpSheet = false

    public init(store: AppStore) {
        self.store = store
    }

    private var hasImages: Bool {
        quickMode == .coach ? !coachDraft.images.isEmpty : !sandboxDraft.images.isEmpty
    }

    private var hasText: Bool {
        if quickMode == .coach {
            return !coachDraft.context.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                || !coachDraft.goal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        return !sandboxDraft.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !sandboxDraft.background.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !sandboxDraft.worry.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var quickModeBinding: Binding<SimulationMode> {
        Binding(
            get: { quickMode == .sandbox ? .sandbox : .coach },
            set: { next in
                quickMode = (next == .sandbox) ? .sandbox : .coach
                errorMessage = nil
            }
        )
    }

    public var body: some View {
        VStack(spacing: 0) {
            #if os(iOS)
            Picker("选择方式", selection: quickModeBinding) {
                Text("帮我回").tag(SimulationMode.coach)
                Text("发前看看").tag(SimulationMode.sandbox)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .disabled(store.isRunningQuickCue)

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

                if !store.isRunningQuickCue && store.quickCueResult != nil {
                    FollowUpGlassCapsule(title: "接着聊") {
                        showFollowUpSheet = true
                    }
                    .padding(.trailing, 20)
                    .padding(.bottom, 18)
                    .transition(.scale(scale: 0.92).combined(with: .opacity))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: store.isRunningQuickCue)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: store.quickCueResult?.generatedAt)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22), value: quickMode)
        }
        .background(SeeCueColor.canvas)
        .navigationTitle("召唤军师")
        .inlineNavigationTitle()
        .toolbar {
            #if os(macOS)
            ToolbarItem(placement: .principal) {
                Picker("选择方式", selection: quickModeBinding) {
                    Text("帮我回").tag(SimulationMode.coach)
                    Text("发前看看").tag(SimulationMode.sandbox)
                }
                .pickerStyle(.segmented)
                .frame(maxWidth: 190)
                .disabled(store.isRunningQuickCue)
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
            consumePendingQuickCueMode()
        }
        .onChange(of: store.pendingQuickCueMode) { _, _ in
            consumePendingQuickCueMode()
        }
    }

    private func consumePendingQuickCueMode() {
        guard let target = store.pendingQuickCueMode else { return }
        store.pendingQuickCueMode = nil
        if target == .coach || target == .sandbox {
            quickMode = target
            errorMessage = nil
        }
    }

    // MARK: - Empty Hero State

    private var heroEmptyView: some View {
        ScrollView {
            VStack(spacing: 0) {
                Spacer(minLength: 28)

                Text(quickMode == .coach ? "发来什么了？贴给我看看" : "准备发什么？发前先看看反应")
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
                        postmortemDraft: $unusedPostmortemDraft,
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
                } else {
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
                    CoachResultView(
                        output: output,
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
                        onCopied: { _ in
                            store.showToast("已复制这句回复", tone: .success)
                        }
                    )
                case .sandbox(let output):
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
        .background(SeeCueColor.canvas)
    }

    // MARK: - Follow-up Composer Sheet

    private var followUpSheet: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("切换模式", selection: quickModeBinding) {
                    Text("帮我回").tag(SimulationMode.coach)
                    Text("发前看看").tag(SimulationMode.sandbox)
                }
                .pickerStyle(.segmented)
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
                    postmortemDraft: $unusedPostmortemDraft,
                    isRunning: store.isRunningQuickCue,
                    errorMessage: errorMessage,
                    onSubmit: {
                        showFollowUpSheet = false
                        Task { await submitQuickCue() }
                    }
                )
            }
            .background(SeeCueColor.canvas)
            .navigationTitle("接着聊")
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
        let request: QuickCueRequest

        if modeAtSubmit == .coach {
            request = QuickCueRequest(
                mode: .coach,
                inputContext: coachDraft.context,
                userGoal: coachDraft.goal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : coachDraft.goal,
                relationshipStage: quickStage,
                imageDataList: coachDraft.images
            )
        } else {
            request = QuickCueRequest(
                mode: .sandbox,
                inputContext: sandboxDraft.background,
                draftMessage: sandboxDraft.draft,
                userGoal: sandboxDraft.worry.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : sandboxDraft.worry,
                relationshipStage: quickStage,
                imageDataList: sandboxDraft.images
            )
        }

        do {
            _ = try await store.runQuickCue(request: request)
            if modeAtSubmit == .coach {
                coachDraft.images = []
            } else {
                sandboxDraft.images = []
            }
        } catch let appError as AppError {
            if appError.isComplianceCancelledOrRequired {
                return
            }
            errorMessage = appError.errorDescription
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func resetAll() {
        store.resetQuickCue()
        errorMessage = nil
        isComposerFocused = false
        coachDraft = CueCoachDraft()
        sandboxDraft = CueSandboxDraft()
    }
}
