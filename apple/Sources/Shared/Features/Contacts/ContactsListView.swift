import SwiftUI

// MARK: - Contacts List View (iOS Root Tab)

public struct ContactsListView: View {
    @Bindable var store: AppStore

    @State private var searchText = ""
    @State private var contactPendingDelete: ContactSummary?

    public init(store: AppStore) {
        self.store = store
    }

    private var shouldEnableSearch: Bool {
        store.contacts.count >= 4
    }

    private var filteredContacts: [ContactSummary] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return store.contacts }
        return store.contacts.filter { summary in
            summary.nickname.localizedCaseInsensitiveContains(query)
                || summary.relationshipStage.displayName.localizedCaseInsensitiveContains(query)
                || (summary.currentGoal?.localizedCaseInsensitiveContains(query) ?? false)
        }
    }

    public var body: some View {
        NavigationStack(path: $store.contactNavigationPath) {
            Group {
                if store.contacts.isEmpty {
                    emptyStateView
                } else {
                    contactsListContent
                }
            }
            .background(SeeCueColor.canvas)
            .navigationTitle("联系人")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        store.showNewContactSheet = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .buttonStyle(.glassProminent)
                    .accessibilityLabel("新建联系人")
                }
            }
            .navigationDestination(for: ContactRoute.self) { route in
                switch route {
                case .overview(let contactId):
                    ContactOverviewView(store: store, contactId: contactId)
                        .id(contactId)
                        .task(id: contactId) {
                            await store.selectContact(contactId)
                        }
                case .workspace(let contactId, let mode, let simulationId):
                    ContactCueWorkspaceView(
                        store: store,
                        contactId: contactId,
                        initialMode: mode,
                        initialSimulationId: simulationId
                    )
                    .id("\(contactId)-\(mode.rawValue)-\(simulationId ?? "new")")
                    .task(id: contactId) {
                        await store.selectContact(contactId)
                    }
                }
            }
            .confirmationDialog(
                "删除「\(contactPendingDelete?.nickname ?? "TA")」？",
                isPresented: Binding(
                    get: { contactPendingDelete != nil },
                    set: { if !$0 { contactPendingDelete = nil } }
                ),
                titleVisibility: .visible
            ) {
                if let target = contactPendingDelete {
                    Button("删除联系人及全部记录", role: .destructive) {
                        Task {
                            await store.deleteContact(id: target.id)
                        }
                        contactPendingDelete = nil
                    }
                }
                Button("取消", role: .cancel) { contactPendingDelete = nil }
            } message: {
                Text("TA 的印象、聊天记录、记忆和军师记录会一并清除，无法恢复。")
            }
        }
    }

    private var contactsListContent: some View {
        List {
            ForEach(filteredContacts) { summary in
                NavigationLink(value: ContactRoute.overview(contactId: summary.id)) {
                    contactRow(summary)
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
                .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                    Button(role: .destructive) {
                        contactPendingDelete = summary
                    } label: {
                        Label("删除", systemImage: "trash")
                    }
                }
            }
        }
        .listStyle(.plain)
        .warmPaperCanvas()
        .refreshable {
            await store.refreshAll()
        }
        .modifier(ConditionalSearchableModifier(isEnabled: shouldEnableSearch, text: $searchText))
        .overlay {
            if filteredContacts.isEmpty && !searchText.isEmpty {
                ContentUnavailableView.search(text: searchText)
            }
        }
    }

    private func contactRow(_ summary: ContactSummary) -> some View {
        HStack(spacing: 12) {
            ContactAvatarView(
                nickname: summary.nickname,
                contactId: summary.id,
                size: 42
            )

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text(summary.nickname)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fg)
                        .lineLimit(1)

                    Text(summary.relationshipStage.displayName)
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgSecondary)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 2)
                        .background(SeeCueColor.surface2, in: Capsule())

                    if summary.pendingProposalsCount > 0 {
                        Text("\(summary.pendingProposalsCount)")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(SeeCueColor.onAccent)
                            .monospacedDigit()
                            .contentTransition(.numericText())
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(SeeCueColor.warning, in: Capsule())
                    }
                }

                HStack(spacing: 8) {
                    Text(summary.currentGoal?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
                         ? (summary.currentGoal ?? "")
                         : "印象 \(summary.verifiedTraitsCount + summary.hypothesisTraitsCount) · 记忆 \(summary.factsCount)")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(1)

                    Spacer(minLength: 4)

                    Text(ContactsFormatters.relativeTime(from: summary.updatedAt))
                        .font(.caption2)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .monospacedDigit()
                }
            }
        }
        .padding(.vertical, 4)
    }

    private var emptyStateView: some View {
        VStack(spacing: 14) {
            SeeCueCatHeadView(mood: .idle, size: 68)
            Text("还没有联系人")
                .font(.headline)
                .foregroundStyle(SeeCueColor.fg)
            Text("常聊的人收进这里，以后召唤军师会自动带上你们的记忆。")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
            Button {
                store.showNewContactSheet = true
            } label: {
                Label("新建联系人", systemImage: "plus")
            }
            .buttonStyle(.glass)
            .padding(.top, 4)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private struct ConditionalSearchableModifier: ViewModifier {
    let isEnabled: Bool
    @Binding var text: String

    func body(content: Content) -> some View {
        if isEnabled {
            content.searchable(text: $text, prompt: "搜索联系人或阶段")
        } else {
            content
        }
    }
}

enum ContactsFormatters {
    static func relativeTime(from unixMs: Int64) -> String {
        let date = unixMs.unixMillisecondsDate
        let interval = Date().timeIntervalSince(date)
        if interval < 60 { return "刚刚" }
        if interval < 3600 { return "\(Int(interval / 60))分钟前" }
        if interval < 86400 { return "\(Int(interval / 3600))小时前" }
        if interval < 86400 * 7 { return "\(Int(interval / 86400))天前" }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.dateFormat = "MM/dd"
        return formatter.string(from: date)
    }

    static func shortDateTime(from unixMs: Int64) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.dateFormat = "MM/dd HH:mm"
        return formatter.string(from: unixMs.unixMillisecondsDate)
    }
}
