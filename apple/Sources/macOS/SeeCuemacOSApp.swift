import AppKit
import Observation
import SwiftUI

@MainActor
final class SeeCuemacOSAppDelegate: NSObject, NSApplicationDelegate {
    let container = MacAppContainer()

    func applicationDidFinishLaunching(_ notification: Notification) {
        container.start()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        container.openMainWindow()
        return false
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        container.syncScenePhase(.active)
    }

    func applicationWillResignActive(_ notification: Notification) {
        container.syncScenePhase(.background)
    }

    func applicationWillTerminate(_ notification: Notification) {
        container.desktopPetController?.clearSensitiveState()
    }

    func application(
        _ application: NSApplication,
        didReceiveRemoteNotification userInfo: [String: Any]
    ) {
        Task { @MainActor in
            await ICloudPushBridge.shared.handleRemoteNotification(userInfo)
        }
    }
}

@Observable
@MainActor
final class MacAppContainer {
    private(set) var store: AppStore?
    private(set) var desktopPetController: DesktopPetController?
    private(set) var bootstrapError: String?

    @ObservationIgnored private var database: SQLiteDatabase?
    @ObservationIgnored private var desktopPetWindowController: DesktopPetWindowController?
    @ObservationIgnored private var desktopPetStatusBarController: DesktopPetStatusBarController?
    @ObservationIgnored private var globalHotKeyManager: GlobalHotKeyManager?
    @ObservationIgnored private let compliancePresenter = TopMostCompliancePresenter()
    @ObservationIgnored private var hasStarted = false
    @ObservationIgnored private weak var mainWindow: NSWindow?
    @ObservationIgnored private var openWindowAction: OpenWindowAction?
    @ObservationIgnored private var pendingWindowOpen = false
    @ObservationIgnored private var pendingIncomingURLs: [URL] = []

    func start() {
        guard !hasStarted else { return }
        hasStarted = true

        do {
            let paths = AppPaths.default
            try paths.ensureDirectories()
            let database = try SQLiteDatabase(databaseURL: paths.databaseURL)
            self.database = database
            let repository = SQLiteRepository(database: database, appPaths: paths)
            let mediaStore = LocalMediaStore(appPaths: paths)
            let backupService = LocalBackupService(
                database: database, repository: repository, mediaStore: mediaStore, appPaths: paths
            )
            let secretStore = KeychainSecretStore(appPaths: paths)
            let configStore = LocalAIConfigStore(
                appPaths: paths, secretStore: secretStore, repository: repository
            )
            let aiService = LiveAIWorkflowService(
                repository: repository, mediaStore: mediaStore, secretStore: secretStore, configStore: configStore
            )
            let socialCollector = WebKitSocialCollectorService(repository: repository, mediaStore: mediaStore)
            let syncCoordinator = ICloudSyncCoordinator(
                database: database, appPaths: paths, backupService: backupService
            )
            ICloudPushBridge.shared.coordinator = syncCoordinator
            let store = AppStore(
                repository: repository,
                mediaStore: mediaStore,
                backupService: backupService,
                secretStore: secretStore,
                configStore: configStore,
                aiService: aiService,
                socialCollector: socialCollector,
                syncCoordinator: syncCoordinator
            )
            self.store = store

            let pet = DesktopPetController(
                store: store,
                captureService: DesktopScreenCaptureService(),
                privacyGate: AppStoreDesktopCapturePrivacyGate(store: store),
                openMainWindow: { [weak self] in self?.openMainWindow() }
            )
            desktopPetController = pet
            desktopPetWindowController = DesktopPetWindowController(controller: pet)
            let hotKey = GlobalHotKeyManager { [weak pet] in
                pet?.toggleSummon(fromScreen: NSScreen.desktopPetScreenUnderPointer)
            }
            globalHotKeyManager = hotKey
            desktopPetStatusBarController = DesktopPetStatusBarController(controller: pet, hasShortcut: hotKey.isRegistered)

            compliancePresenter.mainWindow = { [weak self] in self?.mainWindow }
            observeCompliance(store)
            Task {
                await store.bootstrap()
                let urls = pendingIncomingURLs
                pendingIncomingURLs.removeAll()
                for url in urls { routeIncomingURL(url) }
            }
        } catch {
            bootstrapError = error.localizedDescription
        }
    }

    func rememberMainWindow(_ window: NSWindow) {
        mainWindow = window
    }

    func configureMainWindowAction(_ action: OpenWindowAction) {
        openWindowAction = action
        if pendingWindowOpen {
            pendingWindowOpen = false
            openMainWindow()
        }
    }

    func openMainWindow() {
        NSApp.activate(ignoringOtherApps: true)
        if let mainWindow, mainWindow.isVisible || mainWindow.isMiniaturized {
            if mainWindow.isMiniaturized { mainWindow.deminiaturize(nil) }
            mainWindow.makeKeyAndOrderFront(nil)
        } else if let openWindowAction {
            openWindowAction(id: "main")
        } else {
            pendingWindowOpen = true
        }
    }

    func routeIncomingURL(_ url: URL) {
        guard let store, store.isBootstrapped else {
            pendingIncomingURLs.append(url)
            return
        }
        if url.scheme?.lowercased() == "seecue" {
            store.handleSeeCueLink(url)
        } else {
            store.handleIncomingFileURL(url)
        }
    }

    func syncScenePhase(_ phase: ScenePhase) {
        guard let store else { return }
        switch phase {
        case .active:
            Task { await store.syncCoordinator.handleScenePhaseActive() }
        case .background:
            Task { await store.syncCoordinator.handleScenePhaseBackground() }
        default:
            break
        }
    }

    private func observeCompliance(_ store: AppStore) {
        withObservationTracking {
            _ = store.activeComplianceSheet
            _ = store.themePreference
        } onChange: { [weak self, weak store] in
            Task { @MainActor in
                guard let self, let store else { return }
                self.observeCompliance(store)
            }
        }
        compliancePresenter.scheduleSync(store: store)
    }
}

private struct MainWindowRegistration: NSViewRepresentable {
    let container: MacAppContainer

    func makeNSView(context: Context) -> RegistrationView {
        let view = RegistrationView()
        view.container = container
        return view
    }

    func updateNSView(_ nsView: RegistrationView, context: Context) {}

    final class RegistrationView: NSView {
        weak var container: MacAppContainer?

        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let window { container?.rememberMainWindow(window) }
        }
    }
}

@main
struct SeeCuemacOSApp: App {
    @NSApplicationDelegateAdaptor(SeeCuemacOSAppDelegate.self) private var appDelegate
    @Environment(\.scenePhase) private var scenePhase

    private var store: AppStore? { appDelegate.container.store }

    var body: some Scene {
        Window("SeeCue", id: "main") {
            MainWindowContent(container: appDelegate.container)
                .onChange(of: scenePhase) { _, newPhase in
                    appDelegate.container.syncScenePhase(newPhase)
                }
        }
        .defaultSize(width: 1280, height: 820)
        .defaultLaunchBehavior(.presented)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("新对话") {
                    store?.startNewAgentConversation()
                }
                .keyboardShortcut("n", modifiers: .command)

                Button("新建联系人") {
                    store?.showNewContactSheet = true
                }
                .keyboardShortcut("n", modifiers: [.command, .shift])

                Divider()

                Button("召唤军师") {
                    store?.activeTab = .cue
                }
                .keyboardShortcut("k", modifiers: .command)
            }

            CommandGroup(after: .sidebar) {
                if let desktopPet = appDelegate.container.desktopPetController {
                    Button(desktopPet.isPetVisible ? "隐藏桌面小猫" : "显示桌面小猫") {
                        desktopPet.togglePetVisibility()
                    }
                    Divider()
                }

                Button("问问 SeeCue") {
                    store?.activeTab = .agent
                }
                .keyboardShortcut("1", modifiers: .command)

                Button("召唤军师") {
                    store?.activeTab = .cue
                }
                .keyboardShortcut("2", modifiers: .command)

                Button("常聊的人") {
                    store?.activeTab = .contacts
                }
                .keyboardShortcut("3", modifiers: .command)

                Button("我的说话风格") {
                    store?.activeTab = .selfProfile
                }
                .keyboardShortcut("4", modifiers: .command)

                Button("设置") {
                    store?.activeTab = .settings
                }
                .keyboardShortcut("5", modifiers: .command)

                Divider()

                Button("历史对话") {
                    guard let store else { return }
                    store.activeTab = .agent
                    store.showAgentConversationsSheet = true
                }
                .keyboardShortcut("h", modifiers: [.command, .shift])

                Button("返回联系人概览") {
                    guard let store, store.activeTab == .contacts, !store.contactNavigationPath.isEmpty else { return }
                    store.contactNavigationPath.removeLast()
                }
                .keyboardShortcut("[", modifiers: .command)
                .disabled(store?.activeTab != .contacts || store?.contactNavigationPath.isEmpty != false)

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

}

private struct MainWindowContent: View {
    let container: MacAppContainer
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Group {
            if let store = container.store {
                MacRootSplitView(store: store)
                    .tint(SeeCueColor.accent)
                    .preferredColorScheme(store.preferredColorScheme)
                    .frame(minWidth: 960, minHeight: 640)
                    .environment(\.openURL, OpenURLAction { url in
                        guard let scheme = url.scheme?.lowercased() else { return .discarded }
                        if scheme == "seecue" {
                            store.handleSeeCueLink(url)
                            return .handled
                        }
                        if scheme == "http" || scheme == "https" {
                            return .systemAction
                        }
                        return .discarded
                    })
            } else if let error = container.bootstrapError {
                ContentUnavailableView(
                    "启动失败", systemImage: "exclamationmark.triangle", description: Text(error)
                )
                .warmPaperCanvas()
            } else {
                VStack(spacing: 14) {
                    SeeCueCatHeadView(mood: .idle, size: 64)
                    ProgressView()
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(SeeCueColor.canvas)
            }
        }
        .background(MainWindowRegistration(container: container))
        .onAppear { container.configureMainWindowAction(openWindow) }
        .onOpenURL(perform: container.routeIncomingURL)
    }
}

extension Notification.Name {
    static let seeCueSaveRequested = Notification.Name("cn.neo7.seecue.saveRequested")
}

// MARK: - macOS Root Split View

struct MacRootSplitView: View {
    @Bindable var store: AppStore
    @AppStorage("sidebar.agentExpanded") private var agentExpanded = true
    @State private var sidebarSearch = ""
    @State private var contactPendingDelete: ContactSummary?
    @State private var conversationPendingRename: AgentConversationSummary?
    @State private var conversationRenameDraft = ""
    @State private var conversationPendingDelete: AgentConversationSummary?

    private var filteredContacts: [ContactSummary] {
        let query = sidebarSearch.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return store.contacts }
        return store.contacts.filter {
            $0.nickname.localizedCaseInsensitiveContains(query)
                || $0.relationshipStage.displayName.localizedCaseInsensitiveContains(query)
        }
    }

    private var recentConversations: [AgentConversationSummary] {
        Array(store.agentController.conversations.prefix(5))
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
                    .safeAreaInset(edge: .top, spacing: 0) {
                        if store.complianceConsent.isPrivacyPolicyDeclined && !store.complianceConsent.isPrivacyPolicyAccepted {
                            OfflineBrowseBanner {
                                Task { _ = await store.requestPrivacyPolicyIfNeeded(triggeredByAction: false) }
                            }
                        }
                    }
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
        .sheet(isPresented: $store.showMacGuideSheet) {
            NavigationStack {
                GuideNativeView(store: store)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("完成") { store.showMacGuideSheet = false }
                                .keyboardShortcut(.cancelAction)
                        }
                    }
            }
            .frame(width: 680, height: 640)
        }
        .sheet(isPresented: $store.showMacAboutSheet) {
            NavigationStack {
                AboutNativeView(
                    initialTab: store.activeAboutTab,
                    onOpenPrivacySettings: {
                        store.showMacAboutSheet = false
                        store.activeSettingsSection = .storage
                        store.activeTab = .settings
                    }
                )
                    .id(store.activeAboutTab)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("完成") { store.showMacAboutSheet = false }
                                .keyboardShortcut(.cancelAction)
                        }
                    }
            }
            .frame(width: 560, height: 580)
        }
        .alert("重命名对话", isPresented: Binding(
            get: { conversationPendingRename != nil },
            set: { if !$0 { conversationPendingRename = nil } }
        )) {
            TextField("输入新标题", text: $conversationRenameDraft)
            Button("取消", role: .cancel) { conversationPendingRename = nil }
            Button("保存") {
                if let target = conversationPendingRename {
                    let cleaned = String(conversationRenameDraft.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
                    conversationPendingRename = nil
                    if !cleaned.isEmpty {
                        Task { await store.agentController.renameConversation(id: target.id, title: cleaned) }
                    }
                }
            }
        }
        .confirmationDialog(
            "删除「\(conversationPendingDelete?.title ?? "这段对话")」？",
            isPresented: Binding(
                get: { conversationPendingDelete != nil },
                set: { if !$0 { conversationPendingDelete = nil } }
            ),
            titleVisibility: .visible
        ) {
            if let target = conversationPendingDelete {
                Button("删除", role: .destructive) {
                    Task { await store.agentController.deleteConversation(id: target.id) }
                    conversationPendingDelete = nil
                }
            }
            Button("取消", role: .cancel) { conversationPendingDelete = nil }
        } message: {
            Text("这段对话和里面的回复会一起删掉，删了就找不回来。")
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
                DisclosureGroup(isExpanded: $agentExpanded) {
                    ForEach(recentConversations) { conv in
                        sidebarConversationRow(conv)
                    }

                    Button {
                        store.activeTab = .agent
                        store.showAgentConversationsSheet = true
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "clock.arrow.circlepath")
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.fgSubtle)
                            Text("全部对话…")
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                            Spacer()
                            Text("⌘⇧H")
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(SeeCueColor.fgSubtle)
                        }
                        .padding(.vertical, 3)
                        .padding(.horizontal, 6)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                } label: {
                    HStack(spacing: 6) {
                        Button {
                            store.activeTab = .agent
                        } label: {
                            Label("问问 SeeCue", systemImage: "bubble.left.and.text.bubble.right")
                                .font(.subheadline.weight(store.activeTab == .agent ? .semibold : .regular))
                                .foregroundStyle(store.activeTab == .agent ? SeeCueColor.accentFg : SeeCueColor.fg)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)

                        Button {
                            store.startNewAgentConversation()
                        } label: {
                            Image(systemName: "square.and.pencil")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SeeCueColor.fgMuted)
                        }
                        .buttonStyle(.plain)
                        .help("新对话 (⌘N)")
                        .accessibilityLabel("新对话")
                    }
                    .padding(.vertical, 3)
                    .padding(.horizontal, 4)
                    .background(
                        store.activeTab == .agent ? SeeCueColor.accentSoft : Color.clear,
                        in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                    )
                }

                sidebarNavButton(title: "召唤军师", icon: "lightbulb", isActive: store.activeTab == .cue) {
                    store.activeTab = .cue
                }
            }

            Section {
                ForEach(filteredContacts) { summary in
                    Button {
                        if store.activeTab == .contacts && store.selectedContactId == summary.id {
                            store.contactNavigationPath = []
                        } else {
                            store.activeTab = .contacts
                            store.selectedContactId = summary.id
                            store.contactNavigationPath = []
                            Task { await store.selectContact(summary.id) }
                        }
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
                            store.clearPendingArchiveActions()
                            store.activeTab = .contacts
                            store.contactNavigationPath = []
                            store.selectedContactId = summary.id
                            store.relationArchiveInitialTab = 0
                            store.showRelationArchive = true
                            Task { await store.selectContact(summary.id) }
                        }
                        Divider()
                        Button("删除联系人", role: .destructive) {
                            contactPendingDelete = summary
                        }
                    }
                }
            } header: {
                HStack(spacing: 6) {
                    Text("常聊的人")
                    if !store.contacts.isEmpty {
                        Text("\(store.contacts.count)")
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                    Spacer()
                    Button {
                        store.showNewContactSheet = true
                    } label: {
                        Image(systemName: "plus")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.plain)
                    .help("新建联系人 (⌘⇧N)")
                }
            }
        }
        .listStyle(.sidebar)
        .searchable(text: $sidebarSearch, placement: .sidebar, prompt: "筛选联系人")
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 0) {
                HairlineDivider()
                VStack(spacing: 2) {
                    sidebarNavButton(title: "我的说话风格", icon: "person.text.rectangle", isActive: store.activeTab == .selfProfile) {
                        store.activeTab = .selfProfile
                    }
                    sidebarNavButton(title: "设置", icon: "gearshape", isActive: store.activeTab == .settings) {
                        store.activeTab = .settings
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
            }
            .background(.regularMaterial)
        }
    }

    private func sidebarConversationRow(_ conv: AgentConversationSummary) -> some View {
        let isSelected = store.activeTab == .agent && store.agentController.activeConversation?.id == conv.id
        let isStreaming = store.agentController.streamingConversationId == conv.id
        let titleText = conv.title.trimmingCharacters(in: .whitespacesAndNewlines)
        return Button {
            store.activeTab = .agent
            Task { await store.agentController.selectConversation(id: conv.id) }
        } label: {
            HStack(spacing: 6) {
                if conv.pinned {
                    Image(systemName: "pin.fill")
                        .font(.system(size: 8))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
                Text(titleText.isEmpty ? "新对话" : titleText)
                    .font(.callout)
                    .foregroundStyle(isSelected ? SeeCueColor.accentFg : SeeCueColor.fgSecondary)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if isStreaming {
                    SeeCueDotsView(active: true, dotSize: 4)
                } else {
                    Text(ContactsFormatters.relativeTime(from: conv.updatedAt))
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
            }
            .padding(.vertical, 3)
            .padding(.horizontal, 6)
            .contentShape(Rectangle())
            .background(
                isSelected ? SeeCueColor.accentSoft : Color.clear,
                in: RoundedRectangle(cornerRadius: 6, style: .continuous)
            )
        }
        .buttonStyle(.plain)
        .contextMenu {
            Button("重命名") {
                conversationRenameDraft = conv.title
                conversationPendingRename = conv
            }
            Button(conv.pinned ? "取消置顶" : "置顶") {
                Task { await store.agentController.togglePinConversation(id: conv.id) }
            }
            Divider()
            Button("删除", role: .destructive) {
                conversationPendingDelete = conv
            }
        }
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
        case .agent:
            NavigationStack {
                AgentStageView(
                    controller: store.agentController,
                    contacts: store.contacts,
                    aiStatus: store.aiStatus,
                    lessonsForContact: { cid in
                        store.activeBundles[cid]?.lessons ?? []
                    },
                    showConversationsSheet: $store.showAgentConversationsSheet,
                    onOpenSeeCueLink: { url in
                        store.handleSeeCueLink(url)
                    },
                    onOpenQuickKey: {
                        store.showQuickKeySheet = true
                    },
                    onOpenAISettings: {
                        store.navigate(to: .settings(settingsSection: "ai"))
                    },
                    onSaveQuickCueFromCoach: { artifact in
                        store.prepareSaveQuickCueFromAgentCoach(artifact)
                    },
                    onSavePostmortemLesson: { cid, suggested in
                        try await store.savePostmortemLessonIdempotent(contactId: cid, suggested: suggested)
                    },
                    onDeletePostmortemLesson: { cid, lessonId in
                        try await store.deletePostmortemLessonForContact(contactId: cid, lessonId: lessonId)
                    },
                    onShowToast: { text, tone in
                        store.showToast(text, tone: tone)
                    }
                )
            }
            .onKeyPress(.escape) {
                guard store.agentController.isStreamingCurrentConversation else {
                    return .ignored
                }
                Task { await store.agentController.stopStreaming() }
                return .handled
            }
        case .cue:
            NavigationStack {
                QuickCueView(store: store)
            }
        case .contacts:
            if let contactId = store.selectedContactId {
                NavigationStack(path: $store.contactNavigationPath) {
                    ContactOverviewView(store: store, contactId: contactId)
                        .id(contactId)
                        .navigationDestination(for: ContactRoute.self) { route in
                            switch route {
                            case .overview(let routeContactId):
                                ContactOverviewView(store: store, contactId: routeContactId)
                                    .id(routeContactId)
                            case .workspace(let routeContactId, let mode, let simulationId):
                                ContactCueWorkspaceView(
                                    store: store,
                                    contactId: routeContactId,
                                    initialMode: mode,
                                    initialSimulationId: simulationId
                                )
                                .id("\(routeContactId)-\(mode.rawValue)-\(simulationId ?? "new")")
                            }
                        }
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
