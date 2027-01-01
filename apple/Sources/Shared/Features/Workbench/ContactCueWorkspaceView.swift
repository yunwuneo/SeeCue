import SwiftUI

/// 联系人对话工作台视图：
/// - iOS：NavigationStack Push 页（隐藏底栏），顶栏阶段 Menu + 档案 + `...` 菜单，顶栏下 3 分段 Picker，空白新建态直达输入区，结果态提供「新一次」与右下角「接着聊」液态玻璃胶囊。
/// - macOS：左右双栏工作台（左 340pt 输入栏 + 1px 竖分割线 + 右可滚动结果画布），Unified toolbar。
public struct ContactCueWorkspaceView: View {
    @Bindable public var store: AppStore
    public let contactId: String
    public let initialMode: SimulationMode
    public let initialSimulationId: String?

    @State private var activeMode: SimulationMode
    @State private var activeSimulationId: String?
    @State private var didValidateInitialSimulation = false
    @State private var coachDraft = CueCoachDraft()
    @State private var sandboxDraft = CueSandboxDraft()
    @State private var postmortemDraft = CuePostmortemDraft()
    @State private var errorMessage: String?
    @State private var showDeleteConfirm = false
    @State private var showCompactComposerSheet = false
    @State private var showLocalQuickKeySheet = false
    @State private var refineDraft: String = ""
    @State private var refineFocusTrigger: Int = 0
    @State private var isRefineFocused: Bool = false
    @State private var lastRefinedRootId: String?
    @State private var scrollToCueHeaderToken: Int = 0

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
        store: AppStore,
        contactId: String,
        initialMode: SimulationMode = .coach,
        initialSimulationId: String? = nil
    ) {
        self.store = store
        self.contactId = contactId
        self.initialMode = initialMode
        self.initialSimulationId = initialSimulationId
        self._activeMode = State(initialValue: initialMode)
        self._activeSimulationId = State(initialValue: initialSimulationId)
    }

    private var bundle: ContactBundle? {
        store.bundle(for: contactId)
    }

    private var contactSummary: ContactSummary? {
        store.contacts.first { $0.id == contactId }
    }

    private var nickname: String {
        bundle?.contact.nickname ?? contactSummary?.nickname ?? "联系人"
    }

    private var relationshipStage: RelationshipStage {
        bundle?.contact.relationshipStage ?? contactSummary?.relationshipStage ?? .initial
    }

    private var proposalsCount: Int {
        if let bundle {
            return bundle.proposals.filter { $0.status == .pending }.count
        }
        return contactSummary?.pendingProposalsCount ?? 0
    }

    private var traitsCount: Int {
        if let bundle {
            return bundle.traits.filter { $0.status == .verified || $0.status == .hypothesis }.count
        }
        return (contactSummary?.verifiedTraitsCount ?? 0) + (contactSummary?.hypothesisTraitsCount ?? 0)
    }

    private var factsCount: Int {
        bundle?.facts.filter { $0.isActive }.count ?? (contactSummary?.factsCount ?? 0)
    }

    private var lessons: [EpisodicLessonRecord] {
        bundle?.lessons ?? []
    }

    private var isRunning: Bool {
        store.runningContactSimIds.contains(contactId)
    }

    private var isRefiningCoach: Bool {
        store.isRefiningContactCoach(contactId)
    }

    private var activeSimulation: SimulationRecord? {
        guard let simId = activeSimulationId else { return nil }
        if let pinned = store.activeSimulationByContact[contactId], pinned.id == simId {
            return pinned
        }
        return bundle?.simulations.first(where: { $0.id == simId })
    }

    private func coachThread(for sim: SimulationRecord) -> [SimulationRecord] {
        guard sim.mode == .coach else { return [sim] }
        let rootId = sim.coachRootSimulationId
        var byId: [String: SimulationRecord] = [:]
        for item in bundle?.simulations ?? [] where item.mode == .coach && item.coachRootSimulationId == rootId {
            byId[item.id] = item
        }
        if let pinned = store.activeSimulationByContact[contactId],
           pinned.mode == .coach,
           pinned.coachRootSimulationId == rootId {
            byId[pinned.id] = pinned
        }
        byId[sim.id] = sim
        return byId.values.sorted { lhs, rhs in
            if lhs.coachVersionNumber != rhs.coachVersionNumber {
                return lhs.coachVersionNumber < rhs.coachVersionNumber
            }
            if lhs.createdAt != rhs.createdAt {
                return lhs.createdAt < rhs.createdAt
            }
            return lhs.id < rhs.id
        }
    }

    private var followUpCapsuleConfig: (title: String, systemImage: String) {
        switch activeMode {
        case .coach: return ("TA 又回了", "plus.bubble")
        case .sandbox: return ("换个草稿", "square.and.pencil")
        case .postmortem: return ("再贴一段", "doc.on.clipboard")
        }
    }

    private var latestSimulationForCurrentMode: SimulationRecord? {
        bundle?.simulations.first(where: { $0.mode == activeMode })
    }

    private var contextHint: String {
        if traitsCount > 0 || lessons.count > 0 || factsCount > 0 {
            return "带上了 \(traitsCount) 条印象 · \(lessons.count) 条经验 · \(factsCount) 件小事"
        }
        return "还没记 TA 的习惯 · 点此记几条"
    }

    private var stageBinding: Binding<RelationshipStage> {
        Binding(
            get: { relationshipStage },
            set: { newStage in
                Task {
                    await store.updateContactStage(contactId: contactId, stage: newStage)
                }
            }
        )
    }

    public var body: some View {
        Group {
            #if os(macOS)
            macOSWorkspace
            #else
            iOSWorkspace
            #endif
        }
        .background(SeeCueColor.canvas)
        .task(id: contactId) {
            await store.loadContactBundle(contactId: contactId)
            validateInitialSimulationIfNeeded()
        }
        .onChange(of: store.activeSimulationByContact[contactId]?.id) { oldId, newId in
            if let newId, let pinned = store.activeSimulationByContact[contactId], pinned.id == newId {
                activeSimulationId = newId
                activeMode = pinned.mode
                if oldId != nil && oldId != newId && pinned.coachVersionNumber > 1 {
                    lastRefinedRootId = pinned.coachRootSimulationId
                    scrollToCueHeaderToken += 1
                }
            } else if newId == nil {
                activeSimulationId = nil
            }
        }
        .onChange(of: store.contactRefineSuccessSeqById[contactId] ?? 0) { _, _ in
            refineDraft = ""
        }
        .confirmationDialog(
            "确认删除「\(nickname)」？",
            isPresented: $showDeleteConfirm,
            titleVisibility: .visible
        ) {
            Button("删除联系人", role: .destructive) {
                Task {
                    await store.deleteContact(id: contactId)
                }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("TA 的印象、记忆和军师记录会一并清除，无法撤销。")
        }
        #if os(iOS)
        .sheet(isPresented: $showCompactComposerSheet) {
            NavigationStack {
                composerPanel(style: .sheet)
                    .background(SeeCueColor.canvas)
                    .navigationTitle(followUpCapsuleConfig.title)
                    .inlineNavigationTitle()
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("收起") {
                                showCompactComposerSheet = false
                            }
                        }
                    }
            }
            .sheet(isPresented: $showLocalQuickKeySheet) {
                QuickKeySheet(store: store)
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .presentationBackground(SeeCueColor.canvas)
        }
        #endif
    }

    // MARK: - iOS Layout

    #if os(iOS)
    private var iOSWorkspace: some View {
        VStack(spacing: 0) {
            Picker("选择模式", selection: $activeMode.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22))) {
                ForEach(SimulationMode.allCases) { mode in
                    Text(mode.displayName).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .disabled(isRunning)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .onChange(of: activeMode) { _, newMode in
                errorMessage = nil
                if let sim = activeSimulation, sim.mode != newMode {
                    startFreshInput()
                }
            }

            HairlineDivider()

            Group {
                if isRunning {
                    CueLoadingView(stages: activeLoadingStages)
                        .transition(.opacity)
                } else if let sim = activeSimulation {
                    VStack(spacing: 0) {
                        resultMetaHeader(sim)
                        HairlineDivider()
                        resultScrollCanvas(for: sim)
                            .overlay(alignment: .bottomTrailing) {
                                if !isRefineFocused && !isRefiningCoach {
                                    FollowUpGlassCapsule(
                                        title: followUpCapsuleConfig.title,
                                        systemImage: followUpCapsuleConfig.systemImage
                                    ) {
                                        showCompactComposerSheet = true
                                    }
                                    .padding(.trailing, 18)
                                    .padding(.bottom, 14)
                                    .transition(.scale(scale: 0.92).combined(with: .opacity))
                                }
                            }
                            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.2), value: isRefineFocused)
                            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.2), value: isRefiningCoach)
                        FeedbackStripView(selectedFeedback: sim.userFeedback) { next in
                            let toggled: SimulationFeedback? = (sim.userFeedback == next) ? nil : next
                            Task {
                                await store.submitSimulationFeedback(
                                    simulationId: sim.id,
                                    contactId: contactId,
                                    optionIdx: sim.selectedOptionIdx,
                                    feedback: toggled,
                                    note: sim.feedbackNote
                                )
                            }
                        }
                    }
                    .transition(SeeCueMotion.swapTransition(reduceMotion))
                } else {
                    composerPanel(style: .sidebar)
                        .id(activeMode)
                        .transition(.opacity)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: isRunning)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: activeSimulation?.coachRootSimulationId)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22), value: activeMode)
        }
        .navigationTitle(nickname)
        .inlineNavigationTitle()
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .principal) {
                stageMenuButton
            }
            ToolbarItemGroup(placement: .topBarTrailing) {
                archiveToolbarButton
                moreMenuButton
            }
        }
    }
    #endif

    // MARK: - macOS Layout

    #if os(macOS)
    private var macOSWorkspace: some View {
        HStack(spacing: 0) {
            composerPanel(style: .sidebar)
                .frame(width: store.showRelationArchive ? 296 : 340)
                .frame(maxHeight: .infinity)
                .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22), value: store.showRelationArchive)

            HairlineDivider(axis: .vertical)

            Group {
                if isRunning {
                    CueLoadingView(stages: activeLoadingStages)
                        .transition(.opacity)
                } else if let sim = activeSimulation {
                    VStack(spacing: 0) {
                        resultMetaHeader(sim)
                        HairlineDivider()
                        resultScrollCanvas(for: sim)
                        FeedbackStripView(selectedFeedback: sim.userFeedback) { next in
                            let toggled: SimulationFeedback? = (sim.userFeedback == next) ? nil : next
                            Task {
                                await store.submitSimulationFeedback(
                                    simulationId: sim.id,
                                    contactId: contactId,
                                    optionIdx: sim.selectedOptionIdx,
                                    feedback: toggled,
                                    note: sim.feedbackNote
                                )
                            }
                        }
                    }
                    .transition(SeeCueMotion.swapTransition(reduceMotion))
                } else {
                    emptyResultPlaceholder
                        .id(activeMode)
                        .transition(.opacity)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: isRunning)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: activeSimulation?.coachRootSimulationId)
            .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22), value: activeMode)
        }
        .navigationTitle("")
        .toolbar {
            ToolbarItem(placement: .navigation) {
                stageMenuButton
            }
            ToolbarItem(placement: .principal) {
                Picker("选择模式", selection: $activeMode.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22))) {
                    ForEach(SimulationMode.allCases) { mode in
                        Text(mode.displayName).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .disabled(isRunning)
                .frame(maxWidth: 280)
                .onChange(of: activeMode) { _, newMode in
                    errorMessage = nil
                    if let sim = activeSimulation, sim.mode != newMode {
                        startFreshInput()
                    }
                }
            }
            ToolbarItemGroup(placement: .primaryAction) {
                archiveToolbarButton
                moreMenuButton
            }
        }
    }
    #endif

    // MARK: - Shared Toolbar Controls

    private var stageMenuButton: some View {
        Menu {
            ForEach(RelationshipStage.allCases) { item in
                Button {
                    Task {
                        await store.updateContactStage(contactId: contactId, stage: item)
                    }
                } label: {
                    Label {
                        VStack(alignment: .leading) {
                            Text(item.displayName)
                            Text(item.subtitle)
                        }
                    } icon: {
                        Image(systemName: item == relationshipStage ? "checkmark" : item.symbolName)
                    }
                }
            }
        } label: {
            HStack(spacing: 4) {
                Text(nickname)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fg)
                    .lineLimit(1)
                Text(relationshipStage.displayName)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(SeeCueColor.surface2, in: Capsule())
                Image(systemName: "chevron.down")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
        }
        #if os(macOS)
        .menuStyle(.borderlessButton)
        #endif
    }

    private var archiveToolbarButton: some View {
        Button {
            store.clearPendingArchiveActions()
            store.selectedContactId = contactId
            store.relationArchiveInitialTab = 0
            store.showRelationArchive = true
        } label: {
            HStack(spacing: 4) {
                Image(systemName: "person.text.rectangle")
                    .font(.system(size: 13))
                #if os(macOS)
                Text("TA 的档案")
                    .font(.caption.weight(.medium))
                #endif
                if proposalsCount > 0 {
                    Text("\(proposalsCount)")
                        .font(.caption2.weight(.semibold))
                        .monospacedDigit()
                        .foregroundStyle(SeeCueColor.warning)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1)
                        .background(SeeCueColor.warningSoft, in: Capsule())
                }
            }
        }
        .accessibilityLabel("TA 的档案")
    }

    private var moreMenuButton: some View {
        Menu {
            Button {
                store.clearPendingArchiveActions()
                store.selectedContactId = contactId
                store.relationArchiveInitialTab = 2
                store.showRelationArchive = true
            } label: {
                Label("军师记录", systemImage: "clock.arrow.circlepath")
            }

            if let sim = activeSimulation {
                Button {
                    fillBack(sim)
                } label: {
                    Label("填回输入框", systemImage: "arrow.uturn.backward")
                }
            }

            Divider()

            Button(role: .destructive) {
                showDeleteConfirm = true
            } label: {
                Label("删除联系人", systemImage: "trash")
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.system(size: 15, weight: .semibold))
        }
        .accessibilityLabel("更多操作")
    }

    // MARK: - Subviews

    private func composerPanel(style: CueComposerPanel.Style) -> some View {
        CueComposerPanel(
            style: style,
            mode: activeMode,
            isQuickCue: false,
            stage: stageBinding,
            coachDraft: $coachDraft,
            sandboxDraft: $sandboxDraft,
            postmortemDraft: $postmortemDraft,
            isRunning: isRunning,
            errorMessage: errorMessage,
            contextHint: contextHint,
            onContextHintTap: {
                store.clearPendingArchiveActions()
                store.selectedContactId = contactId
                store.relationArchiveInitialTab = 0
                store.showRelationArchive = true
            },
            onSubmit: {
                Task { await runSimulation() }
            }
        )
    }

    private func resultMetaHeader(_ sim: SimulationRecord) -> some View {
        HStack(spacing: 8) {
            Text(sim.mode.displayName)
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgSecondary)
            Text("·")
                .font(.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)
            Text(CueCopy.formatShortDateTime(sim.createdAt))
                .font(.caption)
                .monospacedDigit()
                .foregroundStyle(SeeCueColor.fgSubtle)
            Text("·")
                .font(.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)
            AIDisclosureNote(.inline)
            Spacer()
            #if os(macOS)
            Button {
                fillBack(sim)
            } label: {
                Label("填回输入框", systemImage: "arrow.uturn.backward")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
            }
            .buttonStyle(.plain)
            #endif

            Button {
                startFreshInput()
            } label: {
                Label("新一次", systemImage: "plus")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.accentFg)
            }
            .buttonStyle(.plain)
            .padding(.leading, 8)
        }
        .padding(.horizontal, 22)
        .padding(.vertical, 9)
        .background(SeeCueColor.canvas)
    }

    private func resultScrollCanvas(for sim: SimulationRecord) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    switch sim.outputJson {
                    case .coach(let output):
                        let thread = coachThread(for: sim)
                        let currentIdx = thread.firstIndex(where: { $0.id == sim.id }) ?? max(0, thread.count - 1)
                        let maxVer = thread.map(\.coachVersionNumber).max() ?? sim.coachVersionNumber
                        let isAtLimit = maxVer >= CoachRefinementConstants.maxRefinementVersion
                        let versionSummary: String = {
                            if sim.coachVersionNumber <= 1 {
                                return "最初的建议"
                            }
                            if let s = output.refinementSummary?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
                                return s
                            }
                            return "已按你的要求微调"
                        }()
                        let versionState = CueVersionState(
                            index: currentIdx + 1,
                            total: thread.count,
                            summary: versionSummary,
                            onPrev: {
                                guard currentIdx > 0 else { return }
                                let prevSim = thread[currentIdx - 1]
                                activeSimulationId = prevSim.id
                                store.selectSimulation(prevSim, for: contactId)
                                store.contactRefineErrorById.removeValue(forKey: contactId)
                            },
                            onNext: {
                                guard currentIdx < thread.count - 1 else { return }
                                let nextSim = thread[currentIdx + 1]
                                activeSimulationId = nextSim.id
                                store.selectSimulation(nextSim, for: contactId)
                                store.contactRefineErrorById.removeValue(forKey: contactId)
                            }
                        )
                        CoachResultView(
                            output: output,
                            version: versionState,
                            isRefining: isRefiningCoach,
                            onTestDraft: { option in
                                sandboxDraft = CueSandboxDraft(
                                    draft: option.messages.joined(separator: "\n"),
                                    background: sim.inputContext,
                                    worry: sim.userGoal ?? "",
                                    images: [],
                                    originSimId: sim.id,
                                    originLabel: option.riskLabel
                                )
                                startFreshInput()
                                activeMode = .sandbox
                                #if os(iOS)
                                showCompactComposerSheet = false
                                #endif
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
                                    isRefining: isRefiningCoach,
                                    refiningSummary: store.refiningContactSummaryById[contactId],
                                    errorMessage: store.contactRefineErrorById[contactId],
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
                                        store.refineContactCoach(
                                            contactId: contactId,
                                            parentSimulationId: sim.id,
                                            instruction: instruction
                                        )
                                    },
                                    onCancel: {
                                        store.cancelContactCoachRefinement(contactId: contactId)
                                    },
                                    onHandoff: {
                                        let handoff = AgentCoachHandoffDraft(
                                            contactId: contactId,
                                            contactNickname: nickname,
                                            simulationId: sim.id,
                                            stageSnapshot: RelationshipStage(rawValue: sim.stageSnapshot) ?? relationshipStage,
                                            version: sim.coachVersionNumber,
                                            userGoal: sim.userGoal,
                                            inputContext: sim.inputContext,
                                            output: output
                                        )
                                        store.openAgentWithCoachHandoff(handoff)
                                    }
                                )
                            )
                        )
                    case .sandbox(let output):
                        SandboxResultView(
                            output: output,
                            onRetestRewrite: { lines in
                                let parsed = CueCopy.parseSandboxInputContext(sim.inputContext)
                                sandboxDraft.draft = lines.joined(separator: "\n")
                                if !parsed.chatContext.isEmpty {
                                    sandboxDraft.background = parsed.chatContext
                                }
                                sandboxDraft.worry = sim.userGoal ?? ""
                                sandboxDraft.images = []
                                sandboxDraft.originSimId = nil
                                sandboxDraft.originLabel = nil
                                startFreshInput()
                                activeMode = .sandbox
                                #if os(iOS)
                                showCompactComposerSheet = false
                                #endif
                            },
                            onCopied: { _ in
                                store.showToast("已复制改写内容", tone: .success)
                            }
                        )
                    case .postmortem(let output):
                        PostmortemResultView(
                            contactId: contactId,
                            output: output,
                            lessons: lessons,
                            onSaveLesson: { suggested in
                                await store.saveLessonFromPostmortem(contactId: contactId, suggested: suggested)
                            },
                            onDeleteLesson: { lessonId in
                                await store.deleteEpisodicLesson(contactId: contactId, lessonId: lessonId)
                            },
                            onCopied: { _ in
                                store.showToast("已复制备选说法", tone: .success)
                            }
                        )
                    }

                    HairlineDivider()
                        .padding(.top, 20)
                        .padding(.bottom, 10)
                    AIDisclosureNote(.standard)
                }
                .frame(maxWidth: 700, alignment: .leading)
                .padding(.horizontal, 22)
                .padding(.top, 22)
                .padding(.bottom, 76)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(SeeCueColor.canvas)
            .onChange(of: scrollToCueHeaderToken) { _, _ in
                if lastRefinedRootId == sim.coachRootSimulationId {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                        withAnimation(.easeOut(duration: 0.26)) {
                            proxy.scrollTo("__cue_section_header__", anchor: .top)
                        }
                    }
                }
            }
        }
    }

    private var emptyResultPlaceholder: some View {
        VStack(spacing: 10) {
            Spacer()

            SeeCueCatHeadView(mood: .idle, size: 42)
            Text(
                activeMode == .coach
                    ? "贴一句 TA 刚发的话"
                    : (activeMode == .sandbox ? "把打算发的话先贴过来" : "贴一段对话，找清情绪转折")
            )
            .font(.subheadline.weight(.medium))
            .foregroundStyle(SeeCueColor.fgSecondary)

            Text(activeMode.subtitle)
                .font(.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 280)

            Spacer()

            if let latest = latestSimulationForCurrentMode {
                Button {
                    activeSimulationId = latest.id
                    store.selectSimulation(latest, for: contactId)
                } label: {
                    HStack(spacing: 3) {
                        Text("查看上次「\(activeMode.displayName)」记录")
                            .font(.caption)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 9, weight: .semibold))
                    }
                    .foregroundStyle(SeeCueColor.fgMuted)
                }
                .buttonStyle(.plain)
                .padding(.bottom, 8)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(32)
    }

    private var activeLoadingStages: [String] {
        let hasImages: Bool = switch activeMode {
        case .coach: !coachDraft.images.isEmpty
        case .sandbox: !sandboxDraft.images.isEmpty
        case .postmortem: !postmortemDraft.images.isEmpty
        }
        return CueCopy.loadingStages(mode: activeMode, hasImages: hasImages)
    }

    // MARK: - Actions

    private func runSimulation() async {
        errorMessage = nil
        let modeAtSubmit = activeMode
        let request: ContactSimulationRequest

        switch modeAtSubmit {
        case .coach:
            request = ContactSimulationRequest(
                contactId: contactId,
                mode: .coach,
                inputContext: coachDraft.context,
                userGoal: coachDraft.goal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : coachDraft.goal,
                imageDataList: coachDraft.images
            )
        case .sandbox:
            request = ContactSimulationRequest(
                contactId: contactId,
                mode: .sandbox,
                inputContext: sandboxDraft.background,
                draftMessage: sandboxDraft.draft,
                userGoal: sandboxDraft.worry.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : sandboxDraft.worry,
                imageDataList: sandboxDraft.images
            )
        case .postmortem:
            request = ContactSimulationRequest(
                contactId: contactId,
                mode: .postmortem,
                inputContext: postmortemDraft.context,
                userGoal: postmortemDraft.focus.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : postmortemDraft.focus,
                imageDataList: postmortemDraft.images
            )
        }

        if store.needsAIKey {
            errorMessage = "请先填写 API Key 后再试"
            #if os(iOS)
            if showCompactComposerSheet {
                showLocalQuickKeySheet = true
            } else {
                store.showQuickKeySheet = true
            }
            #else
            store.showQuickKeySheet = true
            #endif
            return
        }

        #if os(iOS)
        let launchedFromCompactSheet = showCompactComposerSheet
        showCompactComposerSheet = false
        #endif

        do {
            let saved = try await store.runContactSimulation(request: request)
            activeSimulationId = saved.id
            switch modeAtSubmit {
            case .coach: coachDraft.images = []
            case .sandbox:
                sandboxDraft.images = []
                if (request.draftMessage ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    let parsed = CueCopy.parseSandboxInputContext(saved.inputContext)
                    sandboxDraft.draft = parsed.draftMessage
                    sandboxDraft.background = parsed.chatContext
                }
            case .postmortem: postmortemDraft.images = []
            }
        } catch let appError as AppError {
            if appError.isComplianceCancelledOrRequired {
                #if os(iOS)
                if launchedFromCompactSheet {
                    showCompactComposerSheet = true
                }
                #endif
                return
            }
            if case .sandboxDraftMissing(let transcript) = appError {
                sandboxDraft.images = []
                sandboxDraft.background = transcript
            }
            errorMessage = appError.errorDescription
            #if os(iOS)
            if launchedFromCompactSheet && !appError.isConfigurationIssue {
                showCompactComposerSheet = true
            }
            #endif
        } catch {
            errorMessage = error.localizedDescription
            #if os(iOS)
            if launchedFromCompactSheet {
                showCompactComposerSheet = true
            }
            #endif
        }
    }

    private func fillBack(_ sim: SimulationRecord) {
        errorMessage = nil
        switch sim.mode {
        case .coach:
            coachDraft.context = sim.inputContext
            coachDraft.goal = sim.userGoal ?? ""
            coachDraft.images = []
            activeMode = .coach
        case .sandbox:
            let parsed = CueCopy.parseSandboxInputContext(sim.inputContext)
            sandboxDraft.draft = parsed.draftMessage
            sandboxDraft.background = parsed.chatContext
            sandboxDraft.worry = sim.userGoal ?? ""
            sandboxDraft.images = []
            sandboxDraft.originSimId = nil
            sandboxDraft.originLabel = nil
            activeMode = .sandbox
        case .postmortem:
            postmortemDraft.context = sim.inputContext
            postmortemDraft.focus = sim.userGoal ?? ""
            postmortemDraft.images = []
            activeMode = .postmortem
        }
        #if os(iOS)
        showCompactComposerSheet = true
        #endif
    }

    private func startFreshInput() {
        store.cancelContactCoachRefinement(contactId: contactId)
        errorMessage = nil
        refineDraft = ""
        isRefineFocused = false
        store.contactRefineErrorById.removeValue(forKey: contactId)
        activeSimulationId = nil
        store.activeSimulationByContact.removeValue(forKey: contactId)
    }

    private func validateInitialSimulationIfNeeded() {
        guard !didValidateInitialSimulation else { return }
        guard let targetSimId = initialSimulationId, !targetSimId.isEmpty else {
            didValidateInitialSimulation = true
            return
        }
        guard let loadedBundle = bundle else { return }
        didValidateInitialSimulation = true
        if let matched = loadedBundle.simulations.first(where: { $0.id == targetSimId }) {
            activeSimulationId = matched.id
            activeMode = matched.mode
            store.activeSimulationByContact[contactId] = matched
        } else {
            activeSimulationId = nil
            store.activeSimulationByContact.removeValue(forKey: contactId)
            store.showToast("没找到这条历史记录", tone: .warning)
        }
    }
}
