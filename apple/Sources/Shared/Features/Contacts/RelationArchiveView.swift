import SwiftUI

// MARK: - Relation Archive View (TA 的档案)

public enum ArchiveSectionTab: String, CaseIterable, Identifiable, Hashable {
    case traits = "印象"
    case memory = "记忆"
    case simulations = "军师记录"

    public var id: String { rawValue }

    public static func from(index: Int) -> ArchiveSectionTab {
        switch index {
        case 1: return .memory
        case 2: return .simulations
        default: return .traits
        }
    }
}

public struct RelationArchiveView: View {
    @Bindable var store: AppStore
    public let contactId: String
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    enum TraitFilter: String, CaseIterable, Identifiable {
        case all = "全部"
        case verified = "已确认"
        case hypothesis = "待验证"
        case contradicted = "已停用"

        var id: String { rawValue }
    }

    enum MemorySubTab: String, CaseIterable, Identifiable {
        case lessons = "经验"
        case facts = "小事"
        case sessions = "聊天"

        var id: String { rawValue }
    }

    enum SimulationFilter: String, CaseIterable, Identifiable {
        case all = "全部"
        case coach = "帮我回"
        case sandbox = "发前看看"
        case postmortem = "聊后复盘"

        var id: String { rawValue }
    }

    @State private var activeTab: ArchiveSectionTab
    @State private var traitFilter: TraitFilter = .all
    @State private var memorySubTab: MemorySubTab = .lessons
    @State private var memoryQuery = ""
    @State private var searchedFacts: [MemoryFactRecord]?
    @State private var simFilter: SimulationFilter = .all

    @State private var showProposalReview = false
    @State private var showImportTargetSheet = false
    @State private var showAddTraitSheet = false
    @State private var showChatImportSheet = false
    @State private var pendingActionTask: Task<Void, Never>?

    public init(store: AppStore, contactId: String, initialTab: ArchiveSectionTab = .traits) {
        self.store = store
        self.contactId = contactId
        self._activeTab = State(initialValue: initialTab)
    }

    private var bundle: ContactBundle? {
        store.activeBundles[contactId]
    }

    private var pendingProposals: [ProfileChangeProposalRecord] {
        (bundle?.proposals ?? []).filter { $0.status == .pending }
    }

    private var filteredTraits: [ContactTraitRecord] {
        let all = (bundle?.traits ?? []).filter { $0.status != .archived }
        switch traitFilter {
        case .all: return all
        case .verified: return all.filter { $0.status == .verified }
        case .hypothesis: return all.filter { $0.status == .hypothesis }
        case .contradicted: return all.filter { $0.status == .contradicted }
        }
    }

    private var displayedFacts: [MemoryFactRecord] {
        if let searchedFacts, !memoryQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return searchedFacts
        }
        return (bundle?.facts ?? []).filter(\.isActive)
    }

    private struct CollapsedSimulationRow: Identifiable {
        let id: String
        let latest: SimulationRecord
        let versionCount: Int
    }

    private var collapsedSimulations: [CollapsedSimulationRow] {
        let all = bundle?.simulations ?? []
        let filtered: [SimulationRecord]
        switch simFilter {
        case .all: filtered = all
        case .coach: filtered = all.filter { $0.mode == .coach }
        case .sandbox: filtered = all.filter { $0.mode == .sandbox }
        case .postmortem: filtered = all.filter { $0.mode == .postmortem }
        }

        var coachGroups: [String: [SimulationRecord]] = [:]
        var rows: [CollapsedSimulationRow] = []
        for sim in filtered {
            if sim.mode == .coach {
                coachGroups[sim.coachRootSimulationId, default: []].append(sim)
            } else {
                rows.append(CollapsedSimulationRow(id: sim.id, latest: sim, versionCount: 1))
            }
        }
        for (rootId, group) in coachGroups {
            let sorted = group.sorted { lhs, rhs in
                if lhs.coachVersionNumber != rhs.coachVersionNumber {
                    return lhs.coachVersionNumber > rhs.coachVersionNumber
                }
                if lhs.createdAt != rhs.createdAt {
                    return lhs.createdAt > rhs.createdAt
                }
                return lhs.id > rhs.id
            }
            if let latest = sorted.first {
                rows.append(CollapsedSimulationRow(id: rootId, latest: latest, versionCount: sorted.count))
            }
        }
        return rows.sorted { lhs, rhs in
            if lhs.latest.createdAt != rhs.latest.createdAt {
                return lhs.latest.createdAt > rhs.latest.createdAt
            }
            return lhs.latest.id > rhs.latest.id
        }
    }

    public var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                #if os(macOS)
                macOSInspectorHeader
                #endif

                Picker("档案分区", selection: $activeTab.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.24))) {
                    ForEach(ArchiveSectionTab.allCases) { tab in
                        Text(tab.rawValue).tag(tab)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.top, 10)
                .padding(.bottom, 10)

                HairlineDivider()

                Group {
                    switch activeTab {
                    case .traits:
                        traitsSectionView
                    case .memory:
                        memorySectionView
                    case .simulations:
                        simulationsSectionView
                    }
                }
                .transition(SeeCueMotion.swapTransition(reduceMotion))
                .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.25), value: activeTab)
            }
            .background(SeeCueColor.canvas)
            #if os(iOS)
            .navigationTitle(bundle.map { "\($0.contact.nickname) 的档案" } ?? "TA 的档案")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
                if activeTab == .traits {
                    ToolbarItem(placement: .primaryAction) {
                        Button {
                            showAddTraitSheet = true
                        } label: {
                            Image(systemName: "plus")
                        }
                        .accessibilityLabel("手动添加印象")
                    }
                    ToolbarSpacer(.fixed, placement: .primaryAction)
                    ToolbarItem(placement: .primaryAction) {
                        Button("读 TA 主页") {
                            showImportTargetSheet = true
                        }
                        .buttonStyle(.glassProminent)
                    }
                } else if activeTab == .memory {
                    ToolbarItem(placement: .primaryAction) {
                        Button("导入聊天") {
                            showChatImportSheet = true
                        }
                        .buttonStyle(.glassProminent)
                    }
                }
            }
            #endif
            .onChange(of: store.relationArchiveInitialTab) { _, idx in
                activeTab = ArchiveSectionTab.from(index: idx)
            }
            .onChange(of: contactId) { _, _ in
                memoryQuery = ""
                searchedFacts = nil
            }
            .task(id: contactId) {
                await store.loadContactBundle(contactId: contactId, force: false)
                consumePendingArchiveActions()
            }
            .task(id: memoryQuery) {
                await performFactSearch()
            }
            .onChange(of: store.pendingOpenProposalsContactId) { _, _ in
                consumePendingArchiveActions()
            }
            .onChange(of: store.pendingOpenSocialCollectorContactId) { _, _ in
                consumePendingArchiveActions()
            }
            .onChange(of: store.pendingOpenChatImportContactId) { _, _ in
                consumePendingArchiveActions()
            }
            .onDisappear {
                pendingActionTask?.cancel()
                pendingActionTask = nil
            }
            .sheet(isPresented: $showProposalReview) {
                ProposalReviewSheet(store: store, contactId: contactId)
            }
            .sheet(isPresented: $showImportTargetSheet) {
                TargetMaterialImportSheet(store: store, contactId: contactId, initialTab: .socialLink)
            }
            .sheet(isPresented: $showAddTraitSheet) {
                AddManualTraitSheet(store: store, contactId: contactId)
            }
            .sheet(isPresented: $showChatImportSheet) {
                ChatImportSheet(store: store, contactId: contactId)
            }
        }
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #endif
    }

    private func consumePendingArchiveActions() {
        let targetAction: (() -> Void)?
        if store.pendingOpenProposalsContactId == contactId {
            store.pendingOpenProposalsContactId = nil
            activeTab = .traits
            targetAction = { showProposalReview = true }
        } else if store.pendingOpenSocialCollectorContactId == contactId {
            store.pendingOpenSocialCollectorContactId = nil
            activeTab = .traits
            targetAction = { showImportTargetSheet = true }
        } else if store.pendingOpenChatImportContactId == contactId {
            store.pendingOpenChatImportContactId = nil
            activeTab = .memory
            memorySubTab = .sessions
            targetAction = { showChatImportSheet = true }
        } else {
            targetAction = nil
        }

        guard let action = targetAction else { return }
        pendingActionTask?.cancel()
        #if os(iOS)
        pendingActionTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            action()
        }
        #else
        action()
        #endif
    }

    #if os(macOS)
    private var macOSInspectorHeader: some View {
        HStack(spacing: 8) {
            Text(bundle.map { "\($0.contact.nickname) 的档案" } ?? "TA 的档案")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(1)

            Spacer(minLength: 6)

            switch activeTab {
            case .traits:
                Button {
                    showAddTraitSheet = true
                } label: {
                    Image(systemName: "plus")
                }
                .buttonStyle(.glass)
                .accessibilityLabel("手动添加印象")

                Button("读 TA 主页") {
                    showImportTargetSheet = true
                }
                .buttonStyle(.glassProminent)
                .controlSize(.small)
            case .memory:
                Button("导入聊天") {
                    showChatImportSheet = true
                }
                .buttonStyle(.glassProminent)
                .controlSize(.small)
            case .simulations:
                EmptyView()
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 12)
        .padding(.bottom, 2)
    }
    #endif

    // MARK: - Traits Tab

    private var traitsSectionView: some View {
        List {
            if !pendingProposals.isEmpty {
                Section {
                    Button {
                        showProposalReview = true
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: "tray.full.fill")
                                .foregroundStyle(SeeCueColor.warning)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("有 \(pendingProposals.count) 条新印象变化待你确认")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(SeeCueColor.fg)
                                    .contentTransition(.numericText())
                                Text("点此查看前后差异并选择采纳或忽略")
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(SeeCueColor.fgSubtle)
                        }
                        .padding(12)
                        .background(SeeCueColor.warning.opacity(0.10), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(SeeCueColor.warning.opacity(0.35), lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                }
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }

            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(TraitFilter.allCases) { filter in
                            let selected = traitFilter == filter
                            Button {
                                withAnimation(.snappy(duration: 0.22)) {
                                    traitFilter = filter
                                }
                            } label: {
                                Text(filter.rawValue)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(selected ? SeeCueColor.onAccent : SeeCueColor.fgSecondary)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(selected ? SeeCueColor.accent : SeeCueColor.surface2, in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)

            if filteredTraits.isEmpty {
                Section {
                    ContentUnavailableView {
                        Label("还没有相关印象", systemImage: "person.text.rectangle")
                    } description: {
                        Text("点右上角「读 TA 主页」整理初始猜想，或点 + 手动记一条。")
                    }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                }
            } else {
                Section {
                    ForEach(filteredTraits) { trait in
                        NavigationLink {
                            TraitDetailView(store: store, contactId: contactId, trait: trait)
                        } label: {
                            traitRow(trait)
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)
                        .swipeActions(edge: .leading, allowsFullSwipe: true) {
                            if trait.status != .verified {
                                Button {
                                    Task {
                                        await store.updateTraitStatus(contactId: contactId, traitId: trait.id, status: .verified)
                                        PlatformHaptics.success()
                                    }
                                } label: {
                                    Label("确认", systemImage: "checkmark.circle.fill")
                                }
                                .tint(SeeCueColor.success)
                            }
                        }
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            Button(role: .destructive) {
                                Task {
                                    await store.deleteTrait(contactId: contactId, traitId: trait.id)
                                }
                            } label: {
                                Label("删除", systemImage: "trash")
                            }

                            if trait.status != .contradicted {
                                Button {
                                    Task {
                                        await store.updateTraitStatus(contactId: contactId, traitId: trait.id, status: .contradicted)
                                    }
                                } label: {
                                    Label("停用", systemImage: "xmark.circle")
                                }
                                .tint(SeeCueColor.warning)
                            }
                        }
                    }
                }

                if filteredTraits.contains(where: { $0.status == .hypothesis }) {
                    Section {
                        AIDisclosureNote(.profile)
                            .padding(.top, 2)
                    }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                }
            }
        }
        .listStyle(.plain)
        .warmPaperCanvas()
    }

    private func traitRow(_ trait: ContactTraitRecord) -> some View {
        let isHypothesis = trait.status == .hypothesis
        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Text(trait.traitKey)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(trait.status == .contradicted ? SeeCueColor.fgMuted : SeeCueColor.fg)
                    .strikethrough(trait.status == .contradicted)

                Text(trait.category.displayName)
                    .font(.caption2)
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Spacer()

                statusBadge(for: trait.status)
            }

            Text(trait.traitValue)
                .font(.footnote)
                .foregroundStyle(trait.status == .contradicted ? SeeCueColor.fgSubtle : SeeCueColor.fgSecondary)
                .lineLimit(2)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(
            isHypothesis ? SeeCueColor.surface.opacity(0.6) : SeeCueColor.surface,
            in: RoundedRectangle(cornerRadius: 12, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(
                    isHypothesis ? SeeCueColor.warning.opacity(0.55) : SeeCueColor.line,
                    style: isHypothesis ? StrokeStyle(lineWidth: 1, dash: [5, 4]) : StrokeStyle(lineWidth: 1)
                )
        )
    }

    private func statusBadge(for status: TraitStatus) -> some View {
        let color: Color = {
            switch status {
            case .verified: return SeeCueColor.success
            case .hypothesis: return SeeCueColor.warning
            case .contradicted: return SeeCueColor.danger
            case .archived: return SeeCueColor.fgMuted
            }
        }()
        return Text(status.displayName)
            .font(.caption2.weight(.medium))
            .foregroundStyle(color)
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .background(color.opacity(0.12), in: Capsule())
    }

    // MARK: - Memory Tab

    private var memorySectionView: some View {
        VStack(spacing: 0) {
            Picker("记忆分类", selection: $memorySubTab.animation(.snappy(duration: 0.22))) {
                ForEach(MemorySubTab.allCases) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)

            if memorySubTab == .facts {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                    TextField("搜索记住的小事…", text: $memoryQuery)
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fg)
                    if !memoryQuery.isEmpty {
                        Button {
                            memoryQuery = ""
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(SeeCueColor.fgSubtle)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
                .padding(.horizontal, 16)
                .padding(.bottom, 8)
            }

            List {
                switch memorySubTab {
                case .lessons:
                    lessonsListContent
                case .facts:
                    factsListContent
                case .sessions:
                    sessionsListContent
                }
            }
            .listStyle(.plain)
            .warmPaperCanvas()
        }
    }

    @ViewBuilder
    private var lessonsListContent: some View {
        let lessons = bundle?.lessons ?? []
        if lessons.isEmpty {
            ContentUnavailableView("还没有避坑或有效经验", systemImage: "lightbulb", description: Text("在「聊后复盘」或导入聊天后会自动沉淀。"))
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        } else {
            ForEach(lessons) { lesson in
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        Text(lesson.polarity.displayName)
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(lesson.polarity == .positive ? SeeCueColor.success : SeeCueColor.danger)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background((lesson.polarity == .positive ? SeeCueColor.success : SeeCueColor.danger).opacity(0.12), in: Capsule())
                        Text(lesson.scenarioTag)
                            .font(.caption2)
                            .foregroundStyle(SeeCueColor.fgMuted)
                        Spacer()
                    }
                    Text(lesson.actionableRule)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(SeeCueColor.fg)
                    Text("因为：\(lesson.triggerAction) → \(lesson.targetReaction)")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                }
                .padding(.vertical, 6)
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                    Button(role: .destructive) {
                        Task { await store.deleteEpisodicLesson(contactId: contactId, lessonId: lesson.id) }
                    } label: {
                        Label("删除", systemImage: "trash")
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var factsListContent: some View {
        if displayedFacts.isEmpty {
            ContentUnavailableView(
                memoryQuery.isEmpty ? "还没有记住的小事" : "没有找到匹配的小事",
                systemImage: "heart.text.square",
                description: Text(memoryQuery.isEmpty ? "导入聊天记录后会自动整理 TA 提过的喜好与行程。" : "试试换个关键词")
            )
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
        } else {
            ForEach(displayedFacts) { fact in
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: fact.category.symbolName)
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.accent)
                        .padding(.top, 2)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(fact.factText)
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fg)
                        HStack(spacing: 8) {
                            Text(fact.category.displayName)
                                .font(.caption2)
                                .foregroundStyle(SeeCueColor.fgSubtle)
                            Text(ContactsFormatters.relativeTime(from: fact.createdAt))
                                .font(.caption2)
                                .foregroundStyle(SeeCueColor.fgSubtle)
                                .monospacedDigit()
                        }
                    }
                    Spacer()
                }
                .padding(.vertical, 4)
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                    Button(role: .destructive) {
                        Task {
                            await store.deleteMemoryFact(contactId: contactId, factId: fact.id)
                            await performFactSearch()
                        }
                    } label: {
                        Label("删除", systemImage: "trash")
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var sessionsListContent: some View {
        let sessions = bundle?.sessions ?? []
        if sessions.isEmpty {
            ContentUnavailableView("还没有聊过的记录", systemImage: "bubble.left.and.bubble.right", description: Text("点右上角「导入聊天」粘贴文字或截图。"))
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        } else {
            ForEach(sessions) { session in
                NavigationLink {
                    ChatSessionDetailView(store: store, session: session)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(session.title?.isEmpty == false ? (session.title ?? "") : "聊天记录")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(SeeCueColor.fg)
                            Spacer()
                            if let count = session.messageCount {
                                Text("\(count) 条")
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                    .monospacedDigit()
                            }
                        }
                        if let summary = session.summary, !summary.isEmpty {
                            Text(summary)
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .lineLimit(2)
                        }
                        Text(ContactsFormatters.shortDateTime(from: session.createdAt))
                            .font(.caption2)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .monospacedDigit()
                    }
                    .padding(.vertical, 4)
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                    Button(role: .destructive) {
                        Task { await store.deleteChatSession(contactId: contactId, sessionId: session.id) }
                    } label: {
                        Label("删除", systemImage: "trash")
                    }
                }
            }
        }
    }

    // MARK: - Simulations Tab

    private var simulationsSectionView: some View {
        List {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(SimulationFilter.allCases) { filter in
                            let selected = simFilter == filter
                            Button {
                                withAnimation(.snappy(duration: 0.22)) {
                                    simFilter = filter
                                }
                            } label: {
                                Text(filter.rawValue)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(selected ? SeeCueColor.onAccent : SeeCueColor.fgSecondary)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(selected ? SeeCueColor.accent : SeeCueColor.surface2, in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)

            if collapsedSimulations.isEmpty {
                ContentUnavailableView("还没有军师记录", systemImage: "clock.arrow.circlepath", description: Text("在对话工作台发起分析后会自动留在这里。"))
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
            } else {
                ForEach(collapsedSimulations) { row in
                    let sim = row.latest
                    Button {
                        store.openSimulation(sim, for: contactId)
                        #if os(iOS)
                        dismiss()
                        #endif
                    } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack(spacing: 8) {
                                Label(sim.mode.displayName, systemImage: sim.mode.symbolName)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(SeeCueColor.accentFg)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(SeeCueColor.accentSoft, in: Capsule())
                                if row.versionCount > 1 {
                                    Text("共 \(row.versionCount) 版")
                                        .font(.caption2.weight(.medium))
                                        .monospacedDigit()
                                        .foregroundStyle(SeeCueColor.fgMuted)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 2)
                                        .background(SeeCueColor.surface2, in: Capsule())
                                }
                                Spacer()
                                Text(ContactsFormatters.shortDateTime(from: sim.createdAt))
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                    .monospacedDigit()
                            }
                            Text(simulationListSummary(sim))
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fg)
                                .lineLimit(2)
                            if let feedback = sim.userFeedback {
                                Text(feedback.displayName)
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                            }
                        }
                        .padding(.vertical, 4)
                    }
                    .buttonStyle(.plain)
                    .listRowBackground(Color.clear)
                    .listRowSeparatorTint(SeeCueColor.line)
                }
            }
        }
        .listStyle(.plain)
        .warmPaperCanvas()
    }

    // MARK: - Search

    private func simulationListSummary(_ sim: SimulationRecord) -> String {
        if sim.mode == .sandbox {
            let parsed = CueCopy.parseSandboxInputContext(sim.inputContext)
            let draft = parsed.draftMessage.trimmingCharacters(in: .whitespacesAndNewlines)
            if !draft.isEmpty {
                return draft
            }
        }
        return sim.inputContext
    }

    private func performFactSearch() async {
        let trimmed = memoryQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            searchedFacts = nil
            return
        }
        do {
            let results = try await store.repository.searchMemoryFacts(contactId: contactId, query: trimmed, limit: 40)
            searchedFacts = results
        } catch {
            searchedFacts = (bundle?.facts ?? []).filter { $0.factText.localizedCaseInsensitiveContains(trimmed) }
        }
    }
}

// MARK: - Trait Detail View

struct TraitDetailView: View {
    @Bindable var store: AppStore
    let contactId: String
    let trait: ContactTraitRecord
    @Environment(\.dismiss) private var dismiss

    @State private var showDeleteConfirm = false
    @State private var isSnippetExpanded = false
    @State private var loadedThumbs: [(id: String, data: Data)] = []
    @State private var previewImage: PreviewedAssetImage?

    private struct PreviewedAssetImage: Identifiable {
        let id: String
        let data: Data
    }

    private var parsedEvidence: ParsedTraitEvidence? {
        let snapshots = store.activeBundles[contactId]?.snapshots ?? []
        return TraitEvidenceDisplay.parse(evidenceRef: trait.evidenceRef, snapshots: snapshots)
    }

    var body: some View {
        Form {
            Section("印象内容") {
                LabeledContent("维度", value: trait.category.displayName)
                LabeledContent("关键词", value: trait.traitKey)
                VStack(alignment: .leading, spacing: 4) {
                    Text("具体描述")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                    Text(trait.traitValue)
                        .font(.body)
                        .foregroundStyle(SeeCueColor.fg)
                }
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section("来源与把握") {
                LabeledContent("当前状态", value: trait.status.displayName)
                LabeledContent("信息来源", value: trait.sourceType.displayName)
                LabeledContent("把握程度", value: trait.confidence.displayName)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            if let evidence = parsedEvidence,
               (evidence.sourceOriginText != nil || evidence.snippet != nil || !loadedThumbs.isEmpty) {
                Section("来源依据") {
                    VStack(alignment: .leading, spacing: 10) {
                        if let originText = evidence.sourceOriginText {
                            sourceOriginCapsule(originText: originText, evidence: evidence)
                        } else if !loadedThumbs.isEmpty {
                            sourceOriginCapsule(originText: "截图资料", evidence: evidence)
                        }

                        if let snippet = evidence.snippet {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(alignment: .top, spacing: 10) {
                                    RoundedRectangle(cornerRadius: 1)
                                        .fill(SeeCueColor.lineStrong)
                                        .frame(width: 2)
                                        .padding(.vertical, 2)

                                    Text("“\(snippet)”")
                                        .font(.footnote)
                                        .foregroundStyle(SeeCueColor.fgSecondary)
                                        .lineLimit(isSnippetExpanded ? nil : 4)
                                        .fixedSize(horizontal: false, vertical: true)
                                }

                                if snippet.count > 90
                                    || snippet.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).count > 4 {
                                    Button(isSnippetExpanded ? "收起" : "展开全文") {
                                        withAnimation(.snappy(duration: 0.2)) {
                                            isSnippetExpanded.toggle()
                                        }
                                    }
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(SeeCueColor.accentFg)
                                    .buttonStyle(.plain)
                                    .padding(.leading, 12)
                                }
                            }
                        }

                        if !loadedThumbs.isEmpty {
                            evidenceThumbnailStrip
                        }
                    }
                    .padding(.vertical, 2)
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
            }

            Section("核对状态") {
                HStack(spacing: 10) {
                    if trait.status != .verified {
                        Button {
                            Task {
                                await store.updateTraitStatus(contactId: contactId, traitId: trait.id, status: .verified)
                                PlatformHaptics.success()
                                dismiss()
                            }
                        } label: {
                            Label(trait.status == .contradicted ? "重新确认" : "标为已确认", systemImage: "checkmark.circle.fill")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.glassProminent)
                    }

                    if trait.status != .contradicted {
                        Button {
                            Task {
                                await store.updateTraitStatus(contactId: contactId, traitId: trait.id, status: .contradicted)
                                dismiss()
                            }
                        } label: {
                            Label("标为已停用", systemImage: "xmark.circle")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.glass)
                    }
                }

                Button(role: .destructive) {
                    showDeleteConfirm = true
                } label: {
                    Label("删除这条印象", systemImage: "trash")
                }
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        .navigationTitle("印象详情")
        .inlineNavigationTitle()
        .task(id: trait.id) {
            await loadEvidenceThumbnails()
        }
        .sheet(item: $previewImage) { item in
            NavigationStack {
                ZStack {
                    SeeCueColor.canvas.ignoresSafeArea()
                    PlatformDataImage(data: item.data)
                        .aspectRatio(contentMode: .fit)
                        .padding(16)
                }
                .navigationTitle("来源截图")
                .inlineNavigationTitle()
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("完成") { previewImage = nil }
                    }
                }
            }
            #if os(iOS)
            .presentationDetents([.large])
            .presentationDragIndicator(.visible)
            #else
            .frame(minWidth: 520, minHeight: 420)
            #endif
        }
        .confirmationDialog("删除这条印象？", isPresented: $showDeleteConfirm, titleVisibility: .visible) {
            Button("删除", role: .destructive) {
                Task {
                    await store.deleteTrait(contactId: contactId, traitId: trait.id)
                    dismiss()
                }
            }
            Button("取消", role: .cancel) {}
        }
    }

    private func sourceOriginCapsule(originText: String, evidence: ParsedTraitEvidence) -> some View {
        let dotColor: Color = {
            switch evidence.platform {
            case .douyin: return Color(red: 0.08, green: 0.65, blue: 0.67)
            case .xiaohongshu: return Color(red: 1.0, green: 0.14, blue: 0.26)
            case .weibo: return Color(red: 0.98, green: 0.45, blue: 0.09)
            default: return SeeCueColor.fgSubtle
            }
        }()
        let isEmphasized = evidence.isDouyinRecommend
        return HStack(spacing: 5) {
            if evidence.platform != nil {
                Circle()
                    .fill(dotColor)
                    .frame(width: 6, height: 6)
            }
            Text(originText)
                .font(.caption2.weight(.medium))
                .foregroundStyle(isEmphasized ? SeeCueColor.accentFg : SeeCueColor.fgSecondary)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 3.5)
        .background(isEmphasized ? SeeCueColor.accentSoft : SeeCueColor.surface2, in: Capsule())
        .overlay(
            Capsule()
                .strokeBorder(isEmphasized ? SeeCueColor.accentBorder : SeeCueColor.line, lineWidth: 1)
        )
    }

    private var evidenceThumbnailStrip: some View {
        let visible = Array(loadedThumbs.prefix(4))
        let overflowCount = max(0, loadedThumbs.count - visible.count)
        return HStack(spacing: 8) {
            ForEach(Array(visible.enumerated()), id: \.element.id) { index, thumb in
                Button {
                    previewImage = PreviewedAssetImage(id: thumb.id, data: thumb.data)
                } label: {
                    ZStack(alignment: .bottomTrailing) {
                        PlatformDataImage(data: thumb.data)
                            .frame(width: 56, height: 56)
                            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
                            )

                        if index == visible.count - 1 && overflowCount > 0 {
                            Text("+\(overflowCount)")
                                .font(.caption2.weight(.semibold).monospacedDigit())
                                .foregroundStyle(.white)
                                .padding(.horizontal, 5)
                                .padding(.vertical, 2)
                                .background(Color.black.opacity(0.62), in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                                .padding(3)
                        }
                    }
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func loadEvidenceThumbnails() async {
        guard let assetIds = parsedEvidence?.assetIds, !assetIds.isEmpty else {
            loadedThumbs = []
            return
        }
        var results: [(id: String, data: Data)] = []
        let assets = (try? await store.repository.fetchMediaAssets(ids: assetIds)) ?? []
        let byId = Dictionary(assets.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        for assetId in assetIds {
            guard let asset = byId[assetId], !asset.filePath.isEmpty else { continue }
            if let data = try? await store.mediaStore.readThumbnailData(relativePath: asset.filePath, maxPixelSize: 320),
               !data.isEmpty {
                results.append((id: asset.id, data: data))
            }
        }
        loadedThumbs = results
    }
}

// MARK: - Add Manual Trait Sheet

struct AddManualTraitSheet: View {
    @Bindable var store: AppStore
    let contactId: String
    @Environment(\.dismiss) private var dismiss

    @State private var category: TraitCategory = .interest
    @State private var traitKey = ""
    @State private var traitValue = ""
    @State private var evidence = ""
    @State private var isSaving = false
    @State private var errorMessage: String?
    @FocusState private var isKeyFocused: Bool

    private var canSave: Bool {
        !traitKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !traitValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !isSaving
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("维度", selection: $category) {
                        ForEach(TraitCategory.allCases) { item in
                            Label(item.displayName, systemImage: item.symbolName).tag(item)
                        }
                    }
                    .tint(SeeCueColor.accent)

                    TextField("标签", text: $traitKey, prompt: Text("简短标签（如：咖啡偏好）"))
                        .focused($isKeyFocused)

                    TextField("描述", text: $traitValue, prompt: Text("具体描述（如：只喝手冲浅烘，不加奶）"), axis: .vertical)
                        .lineLimit(2...4)

                    TextField("来源", text: $evidence, prompt: Text("来源依据（选填）"), axis: .vertical)
                        .lineLimit(1...3)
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
            .navigationTitle("手动添加印象")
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
            .onAppear { isKeyFocused = true }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 440, height: 340)
        #endif
    }

    private func save() async {
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }
        do {
            let trimmedEvidence = evidence.trimmingCharacters(in: .whitespacesAndNewlines)
            try await store.addManualTrait(
                contactId: contactId,
                category: category,
                key: traitKey.trimmingCharacters(in: .whitespacesAndNewlines),
                value: traitValue.trimmingCharacters(in: .whitespacesAndNewlines),
                evidence: trimmedEvidence.isEmpty ? nil : trimmedEvidence
            )
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }
}

// MARK: - Chat Session Detail View

struct ChatSessionDetailView: View {
    @Bindable var store: AppStore
    let session: ChatSessionRecord

    @State private var messages: [ChatMessageRecord] = []
    @State private var isLoading = true

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                if isLoading {
                    ProgressView()
                        .padding(.top, 40)
                } else if messages.isEmpty {
                    ContentUnavailableView("暂无对话消息", systemImage: "bubble.left")
                        .padding(.top, 40)
                } else {
                    ForEach(messages) { message in
                        bubbleRow(message)
                    }
                }
            }
            .padding(16)
        }
        .background(SeeCueColor.canvas)
        .navigationTitle(session.title?.isEmpty == false ? (session.title ?? "") : "聊天详情")
        .inlineNavigationTitle()
        .task {
            isLoading = true
            defer { isLoading = false }
            messages = (try? await store.repository.fetchChatMessages(sessionId: session.id)) ?? []
        }
    }

    @ViewBuilder
    private func bubbleRow(_ message: ChatMessageRecord) -> some View {
        if message.sender == .system {
            Text(message.content)
                .font(.caption2)
                .foregroundStyle(SeeCueColor.fgSubtle)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(SeeCueColor.surface2, in: Capsule())
                .frame(maxWidth: .infinity)
        } else {
            HStack {
                if message.sender == .me { Spacer(minLength: 48) }

                VStack(alignment: message.sender == .me ? .trailing : .leading, spacing: 3) {
                    Text(message.content)
                        .font(.subheadline)
                        .foregroundStyle(message.sender == .me ? SeeCueColor.onAccent : SeeCueColor.fg)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(
                            message.sender == .me ? SeeCueColor.accent : SeeCueColor.bubbleOtherBg,
                            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                        )
                    if let quoted = message.quotedContent, !quoted.isEmpty {
                        Text("引用：\(quoted)")
                            .font(.caption2)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                }

                if message.sender != .me { Spacer(minLength: 48) }
            }
        }
    }
}
