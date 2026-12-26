import SwiftUI

@main
struct SeeCuemacOSApp: App {
    @State private var store: AppStore?
    @State private var bootstrapError: String?
    @State private var pendingIncomingURL: URL?

    var body: some Scene {
        WindowGroup {
            Group {
                if let store {
                    MacRootSplitView(store: store)
                        .tint(SeeCueColor.accent)
                        .preferredColorScheme(store.preferredColorScheme)
                        .frame(minWidth: 960, minHeight: 640)
                        .task {
                            if !store.isBootstrapped {
                                await store.bootstrap()
                            }
                            if let url = pendingIncomingURL {
                                pendingIncomingURL = nil
                                store.handleIncomingFileURL(url)
                            }
                        }
                } else if let bootstrapError {
                    ContentUnavailableView(
                        "启动失败",
                        systemImage: "exclamationmark.triangle",
                        description: Text(bootstrapError)
                    )
                    .warmPaperCanvas()
                } else {
                    VStack(spacing: 14) {
                        SeeCueCatHeadView(mood: .idle, size: 64)
                        ProgressView()
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(SeeCueColor.canvas)
                    .task {
                        initializeStore()
                    }
                }
            }
            .onOpenURL { url in
                if let store {
                    store.handleIncomingFileURL(url)
                } else {
                    pendingIncomingURL = url
                }
            }
        }
        .defaultSize(width: 1280, height: 820)
        .commands {
            CommandGroup(after: .newItem) {
                Button("闪回提词") {
                    store?.activeTab = .cue
                }
                .keyboardShortcut("k", modifiers: .command)

                Button("新建联系人") {
                    store?.showNewContactSheet = true
                }
                .keyboardShortcut("n", modifiers: .command)
            }

            CommandGroup(after: .sidebar) {
                Button("切换 TA 的档案") {
                    guard let store, store.selectedContactId != nil else { return }
                    store.showRelationArchive.toggle()
                }
                .keyboardShortcut("]", modifiers: .command)
            }

            CommandGroup(after: .saveItem) {
                Button("保存当前改动") {
                    NotificationCenter.default.post(name: .seeCueSaveRequested, object: nil)
                }
                .keyboardShortcut("s", modifiers: .command)
            }

            CommandGroup(replacing: .appSettings) {
                Button("设置…") {
                    store?.activeTab = .settings
                }
                .keyboardShortcut(",", modifiers: .command)
            }
        }
    }

    @MainActor
    private func initializeStore() {
        guard store == nil else { return }
        do {
            let paths = AppPaths.default
            try paths.ensureDirectories()
            let database = try SQLiteDatabase(databaseURL: paths.databaseURL)
            let repository = SQLiteRepository(database: database, appPaths: paths)
            let mediaStore = LocalMediaStore(appPaths: paths)
            let backupService = LocalBackupService(
                database: database,
                repository: repository,
                mediaStore: mediaStore,
                appPaths: paths
            )
            let secretStore = KeychainSecretStore(appPaths: paths)
            let configStore = LocalAIConfigStore(
                appPaths: paths,
                secretStore: secretStore,
                repository: repository
            )
            let aiService = LiveAIWorkflowService(
                repository: repository,
                mediaStore: mediaStore,
                secretStore: secretStore,
                configStore: configStore
            )
            let socialCollector = WebKitSocialCollectorService(
                repository: repository,
                mediaStore: mediaStore
            )
            self.store = AppStore(
                repository: repository,
                mediaStore: mediaStore,
                backupService: backupService,
                secretStore: secretStore,
                configStore: configStore,
                aiService: aiService,
                socialCollector: socialCollector
            )
        } catch {
            self.bootstrapError = error.localizedDescription
        }
    }
}

extension Notification.Name {
    static let seeCueSaveRequested = Notification.Name("cn.neo7.seecue.saveRequested")
}

// MARK: - macOS Root Split View

struct MacRootSplitView: View {
    @Bindable var store: AppStore
    @State private var sidebarSearch = ""
    @State private var contactPendingDelete: ContactSummary?

    private var filteredContacts: [ContactSummary] {
        let query = sidebarSearch.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return store.contacts }
        return store.contacts.filter {
            $0.nickname.localizedCaseInsensitiveContains(query)
                || $0.relationshipStage.displayName.localizedCaseInsensitiveContains(query)
        }
    }

    var body: some View {
        ZStack {
            NavigationSplitView {
                sidebarContent
                    .navigationSplitViewColumnWidth(min: 220, ideal: 256, max: 320)
            } detail: {
                detailContent
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(SeeCueColor.canvas)
                    .inspector(isPresented: Binding(
                        get: { store.showRelationArchive && store.activeTab == .contacts && store.selectedContactId != nil },
                        set: { store.showRelationArchive = $0 }
                    )) {
                        if let contactId = store.selectedContactId {
                            RelationArchiveView(
                                store: store,
                                contactId: contactId,
                                initialTab: ArchiveSectionTab.from(index: store.relationArchiveInitialTab)
                            )
                            .id(contactId)
                            .inspectorColumnWidth(min: 320, ideal: 380, max: 460)
                        }
                    }
            }

            GlassToastOverlay(
                toast: store.toast,
                onDismiss: { store.dismissToast() },
                onUndo: store.toastUndoHandler
            )
        }
        .sheet(isPresented: $store.showQuickKeySheet) {
            QuickKeySheet(store: store)
        }
        .sheet(isPresented: $store.showNewContactSheet) {
            NewContactSheet(store: store)
        }
        .sheet(isPresented: $store.showSaveQuickCueSheet) {
            SaveQuickCueSheet(store: store)
        }
        .sheet(isPresented: $store.showStyleLearnerSheet) {
            SelfStyleLearnerSheet(store: store)
        }
        .sheet(isPresented: $store.showOnboardingSheet, onDismiss: {
            if store.openQuickKeyAfterOnboardingDismiss {
                store.openQuickKeyAfterOnboardingDismiss = false
                store.showQuickKeySheet = true
            }
        }) {
            OnboardingSheet(store: store)
        }
        .sheet(isPresented: Binding(
            get: { store.pendingImportBackupURL != nil },
            set: { if !$0 { store.pendingImportBackupURL = nil } }
        )) {
            if let url = store.pendingImportBackupURL {
                BackupImportConfirmSheet(store: store, url: url) {
                    store.pendingImportBackupURL = nil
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
                    Task { await store.deleteContact(id: target.id) }
                    contactPendingDelete = nil
                }
            }
            Button("取消", role: .cancel) { contactPendingDelete = nil }
        }
    }

    private var sidebarContent: some View {
        List {
            Section {
                sidebarNavButton(title: "闪回提词", icon: "sparkles", isActive: store.activeTab == .cue) {
                    store.activeTab = .cue
                }
                sidebarNavButton(title: "我的说话风格", icon: "person.text.rectangle", isActive: store.activeTab == .selfProfile) {
                    store.activeTab = .selfProfile
                }
                sidebarNavButton(title: "设置", icon: "gearshape", isActive: store.activeTab == .settings) {
                    store.activeTab = .settings
                }
            }

            Section {
                ForEach(filteredContacts) { summary in
                    Button {
                        store.activeTab = .contacts
                        Task { await store.selectContact(summary.id) }
                    } label: {
                        HStack(spacing: 10) {
                            ContactAvatarView(
                                nickname: summary.nickname,
                                contactId: summary.id,
                                size: 28
                            )
                            VStack(alignment: .leading, spacing: 1) {
                                Text(summary.nickname)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(SeeCueColor.fg)
                                    .lineLimit(1)
                                Text(summary.relationshipStage.displayName)
                                    .font(.caption2)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                            }
                            Spacer()
                            if summary.pendingProposalsCount > 0 {
                                Text("\(summary.pendingProposalsCount)")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(SeeCueColor.onAccent)
                                    .monospacedDigit()
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 1)
                                    .background(SeeCueColor.warning, in: Capsule())
                            }
                        }
                        .padding(.vertical, 3)
                        .padding(.horizontal, 6)
                        .contentShape(Rectangle())
                        .background(
                            (store.activeTab == .contacts && store.selectedContactId == summary.id)
                                ? SeeCueColor.accentSoft
                                : Color.clear,
                            in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                        )
                    }
                    .buttonStyle(.plain)
                    .contextMenu {
                        Button("打开 TA 的档案") {
                            store.activeTab = .contacts
                            Task {
                                await store.selectContact(summary.id)
                                store.showRelationArchive = true
                            }
                        }
                        Divider()
                        Button("删除联系人", role: .destructive) {
                            contactPendingDelete = summary
                        }
                    }
                }
            } header: {
                HStack {
                    Text("联系人")
                    Spacer()
                    Button {
                        store.showNewContactSheet = true
                    } label: {
                        Image(systemName: "plus")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.plain)
                    .help("新建联系人 (⌘N)")
                }
            }
        }
        .listStyle(.sidebar)
        .searchable(text: $sidebarSearch, placement: .sidebar, prompt: "筛选联系人")
    }

    private func sidebarNavButton(
        title: String,
        icon: String,
        isActive: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.subheadline.weight(isActive ? .semibold : .regular))
                .foregroundStyle(isActive ? SeeCueColor.accentFg : SeeCueColor.fg)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 4)
                .padding(.horizontal, 6)
                .contentShape(Rectangle())
                .background(
                    isActive ? SeeCueColor.accentSoft : Color.clear,
                    in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                )
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private var detailContent: some View {
        switch store.activeTab {
        case .cue:
            NavigationStack {
                QuickCueView(store: store)
            }
        case .contacts:
            if let contactId = store.selectedContactId {
                NavigationStack {
                    ContactCueWorkspaceView(store: store, contactId: contactId)
                        .id(contactId)
                }
            } else {
                VStack(spacing: 14) {
                    SeeCueCatHeadView(mood: .idle, size: 70)
                    Text("从左侧选择一位联系人")
                        .font(.headline)
                        .foregroundStyle(SeeCueColor.fg)
                    Button("新建联系人") {
                        store.showNewContactSheet = true
                    }
                    .buttonStyle(.glass)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        case .selfProfile:
            NavigationStack {
                SelfProfileView(store: store)
            }
        case .settings:
            NavigationStack {
                SettingsRootView(store: store)
            }
        }
    }
}
