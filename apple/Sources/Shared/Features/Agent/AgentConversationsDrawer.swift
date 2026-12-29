import SwiftUI

// MARK: - AgentConversationsDrawer

/// 历史对话抽屉：置顶 / 今天 / 最近 7 天 / 更早 分组、搜索过滤、滑动与菜单操作。
public struct AgentConversationsDrawer: View {
    @Bindable public var controller: AgentSessionController
    public let contacts: [ContactSummary]
    public let onSelectConversation: (String) -> Void
    public let onNewConversation: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var searchQuery = ""
    @State private var renamingTarget: AgentConversationSummary?
    @State private var renameDraft = ""
    @State private var deletingTarget: AgentConversationSummary?

    public init(
        controller: AgentSessionController,
        contacts: [ContactSummary],
        onSelectConversation: @escaping (String) -> Void,
        onNewConversation: @escaping () -> Void
    ) {
        self.controller = controller
        self.contacts = contacts
        self.onSelectConversation = onSelectConversation
        self.onNewConversation = onNewConversation
    }

    private var groups: [AgentConversationGroup] {
        controller.groupedConversations(query: searchQuery, contacts: contacts)
    }

    private var nicknameById: [String: String] {
        Dictionary(uniqueKeysWithValues: contacts.map { ($0.id, $0.nickname) })
    }

    public var body: some View {
        NavigationStack {
            Group {
                if groups.isEmpty {
                    emptyView
                } else {
                    List {
                        ForEach(groups) { group in
                            Section {
                                ForEach(group.items) { item in
                                    rowView(item)
                                }
                            } header: {
                                if searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                                    Text(group.title)
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(SeeCueColor.fgSubtle)
                                        .textCase(nil)
                                }
                            }
                        }
                    }
                    .listStyle(.plain)
                    .scrollContentBackground(.hidden)
                    .background(SeeCueColor.canvas)
                }
            }
            .background(SeeCueColor.canvas)
            .searchable(
                text: $searchQuery,
                placement: {
                    #if os(iOS)
                    return .navigationBarDrawer(displayMode: .automatic)
                    #else
                    return .automatic
                    #endif
                }(),
                prompt: "找一下…"
            )
            .navigationTitle("历史对话")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("完成") {
                        dismiss()
                    }
                    .keyboardShortcut(.cancelAction)
                }
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        PlatformHaptics.selection()
                        onNewConversation()
                        dismiss()
                    } label: {
                        Image(systemName: "square.and.pencil")
                    }
                    .help("新对话")
                    .accessibilityLabel("新对话")
                }
            }
            .alert("重命名对话", isPresented: Binding(
                get: { renamingTarget != nil },
                set: { if !$0 { renamingTarget = nil } }
            )) {
                TextField("输入新标题", text: $renameDraft)
                Button("取消", role: .cancel) {
                    renamingTarget = nil
                }
                Button("保存") {
                    guard let target = renamingTarget else { return }
                    let cleaned = String(renameDraft.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
                    renamingTarget = nil
                    guard !cleaned.isEmpty else { return }
                    Task {
                        await controller.renameConversation(id: target.id, title: cleaned)
                    }
                }
            }
            .confirmationDialog(
                "删除「\(deletingTarget?.title ?? "这段对话")」？",
                isPresented: Binding(
                    get: { deletingTarget != nil },
                    set: { if !$0 { deletingTarget = nil } }
                ),
                titleVisibility: .visible
            ) {
                Button("删除", role: .destructive) {
                    guard let target = deletingTarget else { return }
                    deletingTarget = nil
                    Task {
                        await controller.deleteConversation(id: target.id)
                    }
                }
                Button("取消", role: .cancel) {
                    deletingTarget = nil
                }
            } message: {
                Text("这段对话和里面的回复会一起删掉，删了就找不回来。")
            }
            .task {
                await controller.loadConversations()
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 460, height: 620)
        #endif
    }

    private func rowView(_ item: AgentConversationSummary) -> some View {
        let isActive = controller.activeConversation?.id == item.id
        let isStreaming = controller.streamingConversationId == item.id
        let contactNick = item.lastContactNickname ?? item.lastContactId.flatMap { nicknameById[$0] }
        let titleText = item.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "新对话" : item.title

        let rowHeight: CGFloat = {
            #if os(iOS)
            return 52
            #else
            return 36
            #endif
        }()

        return Button {
            PlatformHaptics.selection()
            onSelectConversation(item.id)
            dismiss()
        } label: {
            HStack(spacing: SeeCueSpace.sm) {
                Text(titleText)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .lineLimit(1)
                    .truncationMode(.tail)

                if let contactId = item.lastContactId, let contactNick, !contactNick.isEmpty {
                    HStack(spacing: 4) {
                        ContactAvatarView(nickname: contactNick, contactId: contactId, size: 14)
                        Text(String(contactNick.prefix(4)))
                            .font(.caption2)
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 5)
                    .padding(.vertical, 2)
                    .background(SeeCueColor.surface2, in: Capsule())
                }

                Spacer(minLength: 8)

                if item.pinned {
                    Image(systemName: "pin.fill")
                        .font(.system(size: 9))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }

                if isStreaming {
                    SeeCueDotsView(active: true, dotSize: 4)
                } else {
                    Text(AgentCopy.formatRelativeTime(item.updatedAt))
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
            }
            .frame(minHeight: rowHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .listRowBackground(
            Group {
                if isActive {
                    RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous)
                        .fill(SeeCueColor.accentSoft)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                } else {
                    Color.clear
                }
            }
        )
        .listRowSeparatorTint(SeeCueColor.line)
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            Button {
                PlatformHaptics.selection()
                Task { await controller.togglePinConversation(id: item.id) }
            } label: {
                Label(item.pinned ? "取消置顶" : "置顶", systemImage: item.pinned ? "pin.slash" : "pin")
            }
            .tint(SeeCueColor.accent)
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                deletingTarget = item
            } label: {
                Label("删除", systemImage: "trash")
            }

            Button {
                renamingTarget = item
                renameDraft = item.title
            } label: {
                Label("重命名", systemImage: "pencil")
            }
            .tint(SeeCueColor.info)
        }
        .contextMenu {
            Button {
                renamingTarget = item
                renameDraft = item.title
            } label: {
                Label("重命名", systemImage: "pencil")
            }
            Button {
                Task { await controller.togglePinConversation(id: item.id) }
            } label: {
                Label(item.pinned ? "取消置顶" : "置顶", systemImage: item.pinned ? "pin.slash" : "pin")
            }
            Divider()
            Button(role: .destructive) {
                deletingTarget = item
            } label: {
                Label("删除", systemImage: "trash")
            }
        }
    }

    private var emptyView: some View {
        let isSearching = !searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return VStack(spacing: 8) {
            Text(isSearching ? "没找到相关对话" : "还没有对话")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
