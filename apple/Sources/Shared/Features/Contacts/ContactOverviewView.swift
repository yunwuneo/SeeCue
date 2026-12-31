import SwiftUI

// MARK: - Contact Overview View (联系人概览页)

/// 联系人两级导航第一级：先看身份状态、计数直达、待审提案、场景入口与画像/提词速览，
/// 避免一进联系人就被历史提词结果占满整屏。
public struct ContactOverviewView: View {
    @Bindable public var store: AppStore
    public let contactId: String

    @State private var showEditSheet = false
    @State private var showDeleteConfirm = false
    @State private var isRetryingLoad = false

    #if os(iOS)
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    #endif

    public init(store: AppStore, contactId: String) {
        self.store = store
        self.contactId = contactId
    }

    // MARK: - Derived Data

    private var bundle: ContactBundle? {
        store.bundle(for: contactId)
    }

    private var summary: ContactSummary? {
        store.contacts.first { $0.id == contactId }
    }

    private var loadError: String? {
        store.contactBundleErrors[contactId]
    }

    private var nickname: String {
        bundle?.contact.nickname ?? summary?.nickname ?? "联系人"
    }

    private var relationshipStage: RelationshipStage {
        bundle?.contact.relationshipStage ?? summary?.relationshipStage ?? .initial
    }

    private var currentGoal: String? {
        let raw = bundle?.contact.currentGoal ?? summary?.currentGoal
        let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }

    private var summaryNote: String? {
        let raw = bundle?.contact.summaryNote ?? summary?.summaryNote
        let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }

    private var pendingProposalsCount: Int {
        if let bundle {
            return bundle.proposals.filter { $0.status == .pending }.count
        }
        return summary?.pendingProposalsCount ?? 0
    }

    private var activeTraits: [ContactTraitRecord] {
        (bundle?.traits ?? []).filter { $0.status == .verified || $0.status == .hypothesis }
    }

    private var verifiedTraitsCount: Int {
        if let bundle {
            return bundle.traits.filter { $0.status == .verified }.count
        }
        return summary?.verifiedTraitsCount ?? 0
    }

    private var hypothesisTraitsCount: Int {
        if let bundle {
            return bundle.traits.filter { $0.status == .hypothesis }.count
        }
        return summary?.hypothesisTraitsCount ?? 0
    }

    private var activeFacts: [MemoryFactRecord] {
        (bundle?.facts ?? []).filter(\.isActive)
    }

    private var lessons: [EpisodicLessonRecord] {
        bundle?.lessons ?? []
    }

    private var sessions: [ChatSessionRecord] {
        bundle?.sessions ?? []
    }

    private var snapshots: [SocialSnapshotRecord] {
        bundle?.snapshots ?? []
    }

    private var simulations: [SimulationRecord] {
        bundle?.simulations ?? []
    }

    private struct CollapsedSimulationRow: Identifiable {
        let id: String
        let latest: SimulationRecord
        let versionCount: Int
    }

    private var collapsedSimulations: [CollapsedSimulationRow] {
        var coachGroups: [String: [SimulationRecord]] = [:]
        var rows: [CollapsedSimulationRow] = []
        for sim in simulations {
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

    private var traitsCount: Int {
        if bundle != nil {
            return activeTraits.count
        }
        return (summary?.verifiedTraitsCount ?? 0) + (summary?.hypothesisTraitsCount ?? 0)
    }

    private var memoryCount: Int {
        if bundle != nil {
            return activeFacts.count + lessons.count + sessions.count
        }
        return (summary?.factsCount ?? 0) + (summary?.sessionsCount ?? 0)
    }

    private var isCompletelyEmpty: Bool {
        guard bundle != nil else { return false }
        return activeTraits.isEmpty
            && activeFacts.isEmpty
            && lessons.isEmpty
            && sessions.isEmpty
            && snapshots.isEmpty
            && simulations.isEmpty
    }

    private var isWideLayout: Bool {
        #if os(macOS)
        return true
        #else
        return horizontalSizeClass == .regular
        #endif
    }

    private var avatarSize: CGFloat {
        #if os(macOS)
        return 48
        #else
        return 44
        #endif
    }

    // MARK: - Pitfalls & Key Traits

    private enum PitfallSource {
        case tabooFact
        case boundaryTrait(id: String)
        case negativeLesson
    }

    private struct PitfallEntry: Identifiable {
        let id: String
        let text: String
        let source: PitfallSource
    }

    private var allPitfalls: [PitfallEntry] {
        var items: [PitfallEntry] = []

        let tabooFacts = activeFacts
            .filter { $0.category == .taboo }
            .sorted {
                if $0.importance != $1.importance {
                    return $0.importance > $1.importance
                }
                return $0.createdAt > $1.createdAt
            }
        for fact in tabooFacts {
            let text = fact.factText.trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty {
                items.append(PitfallEntry(id: "fact-\(fact.id)", text: text, source: .tabooFact))
            }
        }

        let boundaryTraits = activeTraits
            .filter { $0.category == .boundary }
            .sorted(by: traitSortOrder)
        for trait in boundaryTraits {
            let val = trait.traitValue.trimmingCharacters(in: .whitespacesAndNewlines)
            let key = trait.traitKey.trimmingCharacters(in: .whitespacesAndNewlines)
            let text = key.isEmpty ? val : (val.isEmpty ? key : "\(key)：\(val)")
            if !text.isEmpty {
                items.append(PitfallEntry(id: "trait-\(trait.id)", text: text, source: .boundaryTrait(id: trait.id)))
            }
        }

        let negativeLessons = lessons
            .filter { $0.polarity == .negative }
            .sorted {
                if $0.evidenceCount != $1.evidenceCount {
                    return $0.evidenceCount > $1.evidenceCount
                }
                return $0.createdAt > $1.createdAt
            }
        for lesson in negativeLessons {
            let rule = lesson.actionableRule.trimmingCharacters(in: .whitespacesAndNewlines)
            let trigger = lesson.triggerAction.trimmingCharacters(in: .whitespacesAndNewlines)
            let text = rule.isEmpty ? trigger : rule
            if !text.isEmpty {
                items.append(PitfallEntry(id: "lesson-\(lesson.id)", text: text, source: .negativeLesson))
            }
        }

        return items
    }

    private var displayedPitfalls: [PitfallEntry] {
        Array(allPitfalls.prefix(2))
    }

    private var remainingPitfallsCount: Int {
        max(0, allPitfalls.count - displayedPitfalls.count)
    }

    private var remainingPitfallsOpenMemoryTab: Bool {
        let extra = allPitfalls.dropFirst(2)
        return extra.contains {
            switch $0.source {
            case .tabooFact, .negativeLesson: return true
            case .boundaryTrait: return false
            }
        }
    }

    private var displayedBoundaryTraitIds: Set<String> {
        var ids = Set<String>()
        for entry in displayedPitfalls {
            if case .boundaryTrait(let id) = entry.source {
                ids.insert(id)
            }
        }
        return ids
    }

    private var eligibleKeyTraits: [ContactTraitRecord] {
        let excluded = displayedBoundaryTraitIds
        return activeTraits
            .filter { !excluded.contains($0.id) }
            .sorted(by: traitSortOrder)
    }

    private var displayedKeyTraits: [ContactTraitRecord] {
        Array(eligibleKeyTraits.prefix(4))
    }

    private func traitSortOrder(_ lhs: ContactTraitRecord, _ rhs: ContactTraitRecord) -> Bool {
        if lhs.status != rhs.status {
            return lhs.status == .verified
        }
        let lhsConf = confidenceRank(lhs.confidence)
        let rhsConf = confidenceRank(rhs.confidence)
        if lhsConf != rhsConf {
            return lhsConf > rhsConf
        }
        return lhs.updatedAt > rhs.updatedAt
    }

    private func confidenceRank(_ level: ConfidenceLevel) -> Int {
        switch level {
        case .high: return 3
        case .medium: return 2
        case .low: return 1
        }
    }

    // MARK: - Body

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                identityHeader

                archiveCountBar

                if pendingProposalsCount > 0 {
                    pendingProposalBanner
                }

                coreActionsSection

                bottomGlanceSection
            }
            .frame(maxWidth: isWideLayout ? 780 : .infinity, alignment: .leading)
            #if os(macOS)
            .padding(.horizontal, 28)
            .padding(.vertical, 24)
            #else
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 28)
            #endif
            .frame(maxWidth: .infinity)
        }
        .warmPaperCanvas()
        #if os(iOS)
        .navigationTitle("")
        .inlineNavigationTitle()
        .toolbar(.hidden, for: .tabBar)
        #else
        .navigationTitle("联系人概览")
        #endif
        .toolbar {
            #if os(iOS)
            ToolbarItemGroup(placement: .topBarTrailing) {
                archiveToolbarButton
                moreMenuButton
            }
            #else
            ToolbarItemGroup(placement: .primaryAction) {
                archiveToolbarButton
                moreMenuButton
            }
            #endif
        }
        .task(id: contactId) {
            await store.loadContactBundle(contactId: contactId)
        }
        .sheet(isPresented: $showEditSheet) {
            EditContactSheet(store: store, contactId: contactId)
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
    }

    // MARK: - Toolbar

    private var archiveToolbarButton: some View {
        Button {
            openArchive(tab: 0)
        } label: {
            HStack(spacing: 4) {
                Image(systemName: "person.text.rectangle")
                    .font(.system(size: 13))
                #if os(macOS)
                Text("TA 的档案")
                    .font(.caption.weight(.medium))
                #endif
                if pendingProposalsCount > 0 {
                    Text("\(pendingProposalsCount)")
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
                showEditSheet = true
            } label: {
                Label("编辑资料", systemImage: "pencil")
            }

            Button {
                openArchive(tab: 2)
            } label: {
                Label("查看军师记录", systemImage: "clock.arrow.circlepath")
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

    // MARK: - 1. Identity Header

    private var identityHeader: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center, spacing: 14) {
                ContactAvatarView(
                    nickname: nickname,
                    contactId: contactId,
                    size: avatarSize
                )

                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 8) {
                        Text(nickname)
                            .font(.title3.weight(.medium))
                            .foregroundStyle(SeeCueColor.fg)
                            .lineLimit(1)

                        stageMenuCapsule
                    }
                }

                Spacer(minLength: 8)

                #if os(macOS)
                Button {
                    showEditSheet = true
                } label: {
                    Label("编辑资料", systemImage: "pencil")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgSecondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(SeeCueColor.surface, in: Capsule())
                        .overlay(
                            Capsule()
                                .strokeBorder(SeeCueColor.line, lineWidth: 1)
                        )
                }
                .buttonStyle(.plain)
                #endif
            }

            Button {
                showEditSheet = true
            } label: {
                VStack(alignment: .leading, spacing: 4) {
                    if currentGoal != nil || summaryNote != nil {
                        if let currentGoal {
                            HStack(alignment: .top, spacing: 6) {
                                Image(systemName: "target")
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.accentFg)
                                    .padding(.top, 2)
                                Text(currentGoal)
                                    .font(.subheadline)
                                    .foregroundStyle(SeeCueColor.fgSecondary)
                                    .lineLimit(2)
                                    .multilineTextAlignment(.leading)
                            }
                        }
                        if let summaryNote {
                            Text(summaryNote)
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .lineLimit(1)
                        }
                    } else {
                        HStack(spacing: 5) {
                            Image(systemName: "pencil")
                                .font(.caption2)
                            Text("添加近期目标或备注")
                                .font(.footnote)
                        }
                        .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("编辑近期目标或备注")
        }
    }

    private var stageMenuCapsule: some View {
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
                Text(relationshipStage.displayName)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .lineLimit(1)
                Image(systemName: "chevron.down")
                    .font(.system(size: 8, weight: .semibold))
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, {
                #if os(iOS)
                return 6
                #else
                return 4
                #endif
            }())
            .background(SeeCueColor.surface2, in: Capsule())
            .fixedSize(horizontal: true, vertical: false)
            .contentShape(Capsule())
        }
        .fixedSize(horizontal: true, vertical: false)
        #if os(macOS)
        .menuStyle(.borderlessButton)
        #endif
    }

    // MARK: - 2. Archive Count Bar

    private var archiveCountBar: some View {
        VStack(spacing: 0) {
            HairlineDivider()

            HStack(spacing: 0) {
                countItem(
                    title: "印象",
                    value: bundle == nil ? nil : traitsCount,
                    action: { openArchive(tab: 0) }
                )
                countItem(
                    title: "记忆",
                    value: bundle == nil ? nil : memoryCount,
                    action: { openArchive(tab: 1) }
                )
                countItem(
                    title: "主页快照",
                    value: bundle == nil ? nil : snapshots.count,
                    action: { openArchive(tab: 0) }
                )
                countItem(
                    title: "军师记录",
                    value: bundle == nil ? nil : collapsedSimulations.count,
                    action: { openArchive(tab: 2) }
                )
            }
            .padding(.vertical, 12)

            HairlineDivider()
        }
    }

    private func countItem(title: String, value: Int?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 3) {
                if let value {
                    Text("\(value)")
                        .font(.headline.weight(.medium))
                        .monospacedDigit()
                        .foregroundStyle(value == 0 ? SeeCueColor.fgSubtle : SeeCueColor.fg)
                } else if loadError != nil {
                    Text("—")
                        .font(.headline.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                } else {
                    RoundedRectangle(cornerRadius: 4, style: .continuous)
                        .fill(SeeCueColor.surface2)
                        .frame(width: 22, height: 16)
                        .padding(.vertical, 2)
                }

                Text(title)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
            }
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: - 3. Pending Proposal Banner

    private var pendingProposalBanner: some View {
        Button {
            store.clearPendingArchiveActions()
            store.selectedContactId = contactId
            store.relationArchiveInitialTab = 0
            store.pendingOpenProposalsContactId = contactId
            store.showRelationArchive = true
        } label: {
            HStack(spacing: 10) {
                Image(systemName: "tray.full.fill")
                    .font(.subheadline)
                    .foregroundStyle(SeeCueColor.warning)

                Text("有 \(pendingProposalsCount) 条新印象变化待你确认")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .monospacedDigit()

                Spacer(minLength: 6)

                Text("去确认")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.warning)

                Image(systemName: "chevron.right")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(SeeCueColor.warning)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .background(
                SeeCueColor.warningSoft,
                in: RoundedRectangle(cornerRadius: SeeCueRadius.thumb, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: SeeCueRadius.thumb, style: .continuous)
                    .strokeBorder(SeeCueColor.warningBorder, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    // MARK: - 4. Core Actions Section

    private var coreActionsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("开始沟通")
                .font(.caption.weight(.semibold))
                .foregroundStyle(SeeCueColor.fgMuted)

            if isWideLayout {
                HStack(spacing: 12) {
                    primaryCoachButton
                        .frame(maxWidth: .infinity)
                    secondaryModeButton(
                        mode: .sandbox,
                        icon: "eye",
                        subtitle: "发前先看看反应"
                    )
                    .frame(maxWidth: .infinity)
                    secondaryModeButton(
                        mode: .postmortem,
                        icon: "clock.arrow.trianglehead.counterclockwise.rotate.90",
                        subtitle: "找转折点沉淀经验"
                    )
                    .frame(maxWidth: .infinity)
                }
            } else {
                VStack(spacing: 10) {
                    primaryCoachButton
                        .frame(maxWidth: .infinity)

                    HStack(spacing: 10) {
                        secondaryModeButton(
                            mode: .sandbox,
                            icon: "eye",
                            subtitle: "发前先看看反应"
                        )
                        .frame(maxWidth: .infinity)

                        secondaryModeButton(
                            mode: .postmortem,
                            icon: "clock.arrow.trianglehead.counterclockwise.rotate.90",
                            subtitle: "找转折点沉淀经验"
                        )
                        .frame(maxWidth: .infinity)
                    }
                }
            }

            HStack(spacing: 18) {
                secondaryToolButton(title: "读 TA 主页", systemImage: "person.crop.rectangle.stack") {
                    openSocialCollector()
                }
                secondaryToolButton(title: "导入聊天", systemImage: "square.and.arrow.down") {
                    openChatImport()
                }
                secondaryToolButton(title: "问问 SeeCue", systemImage: "bubble.left.and.text.bubble.right") {
                    store.startNewAgentConversation(focusContactId: contactId)
                }
                Spacer(minLength: 0)
            }
            .padding(.top, 2)
        }
    }

    private var primaryCoachButton: some View {
        Button {
            openWorkspace(mode: .coach)
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Image(systemName: "arrowshape.turn.up.left")
                        .font(.system(size: 15, weight: .semibold))
                    Text("帮我回")
                        .font(.headline.weight(.semibold))
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                        .opacity(0.75)
                }
                Text("贴 TA 刚发的话，拟 3 句回法")
                    .font(.caption)
                    .opacity(0.88)
                    .lineLimit(1)
            }
            .foregroundStyle(SeeCueColor.onAccent)
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                SeeCueColor.accent,
                in: RoundedRectangle(cornerRadius: SeeCueRadius.card, style: .continuous)
            )
        }
        .buttonStyle(.plain)
    }

    private func secondaryModeButton(
        mode: SimulationMode,
        icon: String,
        subtitle: String
    ) -> some View {
        Button {
            openWorkspace(mode: mode)
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    Image(systemName: icon)
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(SeeCueColor.fgSecondary)
                    Text(mode.displayName)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fg)
                        .lineLimit(1)
                }
                Text(subtitle)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .lineLimit(1)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                SeeCueColor.surface,
                in: RoundedRectangle(cornerRadius: SeeCueRadius.card, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: SeeCueRadius.card, style: .continuous)
                    .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func secondaryToolButton(
        title: String,
        systemImage: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 5) {
                Image(systemName: systemImage)
                    .font(.caption)
                Text(title)
                    .font(.caption.weight(.medium))
                    .lineLimit(1)
            }
            .foregroundStyle(SeeCueColor.fgSecondary)
            .padding(.vertical, {
                #if os(iOS)
                return 8
                #else
                return 4
                #endif
            }())
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: - 5. Bottom Glance Section

    @ViewBuilder
    private var bottomGlanceSection: some View {
        if let loadError, bundle == nil {
            loadFailureView(errorText: loadError)
        } else if bundle == nil {
            loadingPlaceholderSection
        } else if isCompletelyEmpty {
            coldStartEmptySection
        } else if isWideLayout {
            HStack(alignment: .top, spacing: 28) {
                profileGlanceColumn
                    .frame(maxWidth: .infinity, alignment: .leading)

                recentSimulationsColumn
                    .frame(width: 280, alignment: .leading)
            }
            .padding(.top, 4)
        } else {
            VStack(alignment: .leading, spacing: 24) {
                profileGlanceColumn
                HairlineDivider()
                recentSimulationsColumn
            }
            .padding(.top, 4)
        }
    }

    // MARK: State A: Cold Start

    private var coldStartEmptySection: some View {
        VStack(alignment: .leading, spacing: 8) {
            HairlineDivider()

            Text("先帮我认识 \(nickname)")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(1)
                .padding(.top, 8)

            VStack(spacing: 0) {
                coldStartActionRow(
                    icon: "person.crop.rectangle.stack",
                    title: "读 TA 的社交主页",
                    subtitle: "贴入小红书 / 抖音 / 微博链接，快速建立初步印象",
                    action: { openSocialCollector() }
                )

                HairlineDivider()

                coldStartActionRow(
                    icon: "square.and.arrow.down",
                    title: "导入一段聊过的记录",
                    subtitle: "粘贴聊天文字或截图，沉淀小事与经验",
                    action: { openChatImport() }
                )

                HairlineDivider()
            }
        }
    }

    private func coldStartActionRow(
        icon: String,
        title: String,
        subtitle: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 16, weight: .medium))
                    .foregroundStyle(SeeCueColor.accentFg)
                    .frame(width: 28)

                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(SeeCueColor.fg)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(2)
                }

                Spacer(minLength: 6)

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

    // MARK: State B/C/D: Profile Glance

    private var profileGlanceColumn: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("TA 的印象速览")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fg)
                Spacer()
                Button {
                    openArchive(tab: 0)
                } label: {
                    trailingChevronLabel("完整档案", color: SeeCueColor.fgMuted)
                }
                .buttonStyle(.plain)
            }

            if verifiedTraitsCount == 0 && hypothesisTraitsCount > 0 {
                Text("来自主页初步判断，实聊后可逐步确认")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }

            if !displayedPitfalls.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(displayedPitfalls) { item in
                        HStack(spacing: 8) {
                            Rectangle()
                                .fill(SeeCueColor.danger.opacity(0.65))
                                .frame(width: 2, height: 14)
                                .clipShape(Capsule())
                            Text(item.text)
                                .font(.footnote)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .lineLimit(1)
                        }
                    }

                    if remainingPitfallsCount > 0 {
                        Button {
                            openArchive(tab: remainingPitfallsOpenMemoryTab ? 1 : 0)
                        } label: {
                            trailingChevronLabel("还有 \(remainingPitfallsCount) 条避坑提醒", color: SeeCueColor.fgMuted, monospacedDigit: true)
                        }
                        .buttonStyle(.plain)
                        .padding(.leading, 10)
                    }
                }
            }

            if !displayedKeyTraits.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(displayedKeyTraits.enumerated()), id: \.element.id) { index, trait in
                        HStack(spacing: 8) {
                            Text(trait.traitKey)
                                .font(.footnote.weight(.medium))
                                .foregroundStyle(SeeCueColor.fg)
                                .lineLimit(1)
                                .frame(maxWidth: 96, alignment: .leading)

                            Text(trait.traitValue)
                                .font(.footnote)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .lineLimit(1)
                                .frame(maxWidth: .infinity, alignment: .leading)

                            if trait.status == .hypothesis {
                                Text("待验证")
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.warning)
                                    .lineLimit(1)
                                    .fixedSize(horizontal: true, vertical: false)
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 1)
                                    .background(SeeCueColor.warningSoft, in: Capsule())
                            }
                        }
                        .padding(.vertical, 8)

                        if index < displayedKeyTraits.count - 1 {
                            HairlineDivider()
                        }
                    }
                }

                if eligibleKeyTraits.count > displayedKeyTraits.count {
                    Button {
                        openArchive(tab: 0)
                    } label: {
                        trailingChevronLabel("查看全部 \(activeTraits.count) 条印象", color: SeeCueColor.fgMuted, monospacedDigit: true)
                    }
                    .buttonStyle(.plain)
                }
            } else if displayedPitfalls.isEmpty && snapshots.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("还没记下 TA 的印象，可以从主页或聊天里整理。")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.fgMuted)
                    Button {
                        openSocialCollector()
                    } label: {
                        trailingChevronLabel("读 TA 主页", color: SeeCueColor.accentFg, weight: .medium)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.vertical, 4)
            }

            if let latestSnapshot = snapshots.first {
                Button {
                    openArchive(tab: 0)
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: latestSnapshot.platform.symbolName)
                            .font(.caption2)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                        Text(snapshotSummaryText(latestSnapshot, totalCount: snapshots.count))
                            .font(.caption)
                            .monospacedDigit()
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .lineLimit(1)
                    }
                    .padding(.top, 2)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func snapshotSummaryText(_ snapshot: SocialSnapshotRecord, totalCount: Int) -> String {
        var parts: [String] = [snapshot.platform.displayName]
        if let handle = snapshot.profile.nickname?.trimmingCharacters(in: .whitespacesAndNewlines),
           !handle.isEmpty {
            parts.append(handle)
        }
        parts.append(ContactsFormatters.relativeTime(from: snapshot.updatedAt))
        let base = "主页来源：" + parts.joined(separator: " · ")
        return totalCount > 1 ? "\(base)（共 \(totalCount) 份）" : base
    }

    // MARK: State B/C/D: Recent Simulations

    private var recentSimulationsColumn: some View {
        let isShowingSessionFallback = simulations.isEmpty && !sessions.isEmpty
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(isShowingSessionFallback ? "最近聊天归档" : "最近军师记录")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fg)
                Spacer()
                Button {
                    openArchive(tab: isShowingSessionFallback ? 1 : 2)
                } label: {
                    trailingChevronLabel(isShowingSessionFallback ? "查看记忆" : "全部记录", color: SeeCueColor.fgMuted)
                }
                .buttonStyle(.plain)
            }

            let recentSims = Array(collapsedSimulations.prefix(3))
            if !recentSims.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(recentSims.enumerated()), id: \.element.id) { index, row in
                        let sim = row.latest
                        Button {
                            store.openSimulation(sim, for: contactId)
                        } label: {
                            HStack(spacing: 8) {
                                Text(sim.mode.displayName)
                                    .font(.caption2.weight(.medium))
                                    .foregroundStyle(SeeCueColor.accentFg)
                                    .lineLimit(1)
                                    .fixedSize(horizontal: true, vertical: false)
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(SeeCueColor.accentSoft, in: Capsule())

                                if row.versionCount > 1 {
                                    Text("共 \(row.versionCount) 版")
                                        .font(.caption2.monospacedDigit())
                                        .foregroundStyle(SeeCueColor.fgSubtle)
                                        .lineLimit(1)
                                        .fixedSize(horizontal: true, vertical: false)
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 1.5)
                                        .background(SeeCueColor.surface2, in: Capsule())
                                }

                                Text(simulationOneLineSummary(sim))
                                    .font(.footnote)
                                    .foregroundStyle(SeeCueColor.fgSecondary)
                                    .lineLimit(1)
                                    .frame(maxWidth: .infinity, alignment: .leading)

                                Text(ContactsFormatters.relativeTime(from: sim.createdAt))
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                    .monospacedDigit()
                                    .lineLimit(1)
                                    .fixedSize(horizontal: true, vertical: false)
                            }
                            .padding(.vertical, 9)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)

                        if index < recentSims.count - 1 {
                            HairlineDivider()
                        }
                    }
                }
            } else if !sessions.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    let recentSessions = Array(sessions.prefix(2))
                    ForEach(Array(recentSessions.enumerated()), id: \.element.id) { index, session in
                        Button {
                            openArchive(tab: 1)
                        } label: {
                            HStack(spacing: 8) {
                                Image(systemName: "bubble.left.and.bubble.right")
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgSubtle)

                                Text((session.title?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false)
                                     ? (session.title ?? "聊天记录")
                                     : "聊天记录")
                                    .font(.footnote)
                                    .foregroundStyle(SeeCueColor.fgSecondary)
                                    .lineLimit(1)
                                    .frame(maxWidth: .infinity, alignment: .leading)

                                Text(ContactsFormatters.relativeTime(from: session.createdAt))
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                    .monospacedDigit()
                                    .lineLimit(1)
                                    .fixedSize(horizontal: true, vertical: false)
                            }
                            .padding(.vertical, 9)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)

                        if index < recentSessions.count - 1 {
                            HairlineDivider()
                        }
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    Text("还没有军师记录")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(1)
                    Button {
                        openWorkspace(mode: .coach)
                    } label: {
                        trailingChevronLabel("去「帮我回」试第一句", color: SeeCueColor.accentFg, weight: .medium)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.vertical, 4)
            }
        }
    }

    private func trailingChevronLabel(
        _ title: String,
        color: Color,
        weight: Font.Weight = .regular,
        monospacedDigit: Bool = false
    ) -> some View {
        HStack(spacing: 3) {
            Group {
                if monospacedDigit {
                    Text(title).monospacedDigit()
                } else {
                    Text(title)
                }
            }
            .font(.caption.weight(weight))
            .lineLimit(1)
            Image(systemName: "chevron.right")
                .font(.system(size: 9, weight: .semibold))
        }
        .foregroundStyle(color)
    }

    private func simulationOneLineSummary(_ sim: SimulationRecord) -> String {
        let raw: String
        if sim.mode == .sandbox {
            let parsed = CueCopy.parseSandboxInputContext(sim.inputContext)
            raw = parsed.draftMessage.isEmpty ? sim.inputContext : parsed.draftMessage
        } else {
            raw = sim.inputContext
        }
        let collapsed = raw
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
        return collapsed.isEmpty ? sim.mode.displayName : collapsed
    }

    // MARK: State F: Loading & Failure

    @ViewBuilder
    private var loadingPlaceholderSection: some View {
        if isWideLayout {
            HStack(alignment: .top, spacing: 28) {
                loadingColumnSkeleton(rows: 3)
                    .frame(maxWidth: .infinity, alignment: .leading)
                loadingColumnSkeleton(rows: 2)
                    .frame(width: 280, alignment: .leading)
            }
            .padding(.top, 4)
            .accessibilityHidden(true)
        } else {
            loadingColumnSkeleton(rows: 3)
                .padding(.top, 4)
                .accessibilityHidden(true)
        }
    }

    private func loadingColumnSkeleton(rows: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            RoundedRectangle(cornerRadius: 6, style: .continuous)
                .fill(SeeCueColor.surface2)
                .frame(width: 120, height: 14)

            ForEach(0..<rows, id: \.self) { _ in
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(SeeCueColor.surface)
                    .frame(height: 30)
            }
        }
    }

    private func loadFailureView(errorText: String) -> some View {
        VStack(spacing: 10) {
            Image(systemName: "exclamationmark.circle")
                .font(.title2)
                .foregroundStyle(SeeCueColor.warning)

            Text("联系人资料没加载出来")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(SeeCueColor.fg)

            Text(errorText)
                .font(.caption)
                .foregroundStyle(SeeCueColor.fgMuted)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 320)

            Button {
                Task {
                    isRetryingLoad = true
                    defer { isRetryingLoad = false }
                    await store.loadContactBundle(contactId: contactId, force: true)
                }
            } label: {
                if isRetryingLoad {
                    ProgressView().controlSize(.small)
                } else {
                    Text("再试一次")
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(SeeCueColor.fg)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 7)
                        .background(SeeCueColor.surface, in: Capsule())
                        .overlay(
                            Capsule()
                                .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                        )
                }
            }
            .buttonStyle(.plain)
            .padding(.top, 2)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 28)
    }

    // MARK: - Navigation Actions

    private func openWorkspace(mode: SimulationMode) {
        store.activeSimulationByContact.removeValue(forKey: contactId)
        store.selectedContactId = contactId
        let route = ContactRoute.workspace(contactId: contactId, mode: mode, simulationId: nil)
        #if os(iOS)
        store.contactNavigationPath = [.overview(contactId: contactId), route]
        #else
        store.contactNavigationPath = [route]
        #endif
    }

    private func openArchive(tab: Int) {
        store.clearPendingArchiveActions()
        store.selectedContactId = contactId
        store.relationArchiveInitialTab = tab
        store.showRelationArchive = true
    }

    private func openSocialCollector() {
        store.clearPendingArchiveActions()
        store.selectedContactId = contactId
        store.relationArchiveInitialTab = 0
        store.pendingOpenSocialCollectorContactId = contactId
        store.showRelationArchive = true
    }

    private func openChatImport() {
        store.clearPendingArchiveActions()
        store.selectedContactId = contactId
        store.relationArchiveInitialTab = 1
        store.pendingOpenChatImportContactId = contactId
        store.showRelationArchive = true
    }
}
