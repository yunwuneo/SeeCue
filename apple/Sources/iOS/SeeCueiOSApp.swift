import SwiftUI
import UIKit

final class SeeCueiOSAppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any],
        fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
    ) {
        Task { @MainActor in
            let handled = await ICloudPushBridge.shared.handleRemoteNotification(userInfo)
            completionHandler(handled ? .newData : .noData)
        }
    }
}

@main
struct SeeCueiOSApp: App {
    @UIApplicationDelegateAdaptor(SeeCueiOSAppDelegate.self) private var appDelegate
    @Environment(\.scenePhase) private var scenePhase
    @State private var store: AppStore?
    @State private var bootstrapError: String?
    @State private var pendingIncomingURL: URL?

    var body: some Scene {
        WindowGroup {
            Group {
                if let store {
                    iOSRootTabView(store: store)
                        .tint(SeeCueColor.accent)
                        .preferredColorScheme(store.preferredColorScheme)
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
                        .task {
                            if !store.isBootstrapped {
                                await store.bootstrap()
                            }
                            if let url = pendingIncomingURL {
                                pendingIncomingURL = nil
                                routeIncomingURL(url, store: store)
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
                    routeIncomingURL(url, store: store)
                } else {
                    pendingIncomingURL = url
                }
            }
            .onChange(of: scenePhase) { _, newPhase in
                guard let store else { return }
                switch newPhase {
                case .active:
                    Task { await store.syncCoordinator.handleScenePhaseActive() }
                case .background:
                    flushICloudInBackground(store.syncCoordinator)
                default:
                    break
                }
            }
        }
    }

    @MainActor
    private func flushICloudInBackground(_ coordinator: ICloudSyncCoordinator) {
        let token = BackgroundTaskToken(name: "SeeCueICloudFlush")
        guard token.isValid else { return }
        Task { @MainActor in
            await coordinator.handleScenePhaseBackground()
            token.end()
        }
    }

    @MainActor
    private func routeIncomingURL(_ url: URL, store: AppStore) {
        if url.scheme?.lowercased() == "seecue" {
            store.handleSeeCueLink(url)
        } else {
            store.handleIncomingFileURL(url)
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
            let syncCoordinator = ICloudSyncCoordinator(
                database: database,
                appPaths: paths,
                backupService: backupService
            )
            ICloudPushBridge.shared.coordinator = syncCoordinator
            self.store = AppStore(
                repository: repository,
                mediaStore: mediaStore,
                backupService: backupService,
                secretStore: secretStore,
                configStore: configStore,
                aiService: aiService,
                socialCollector: socialCollector,
                syncCoordinator: syncCoordinator
            )
        } catch {
            self.bootstrapError = error.localizedDescription
        }
    }
}

// MARK: - Background Flush Task Guard

private final class BackgroundTaskToken: @unchecked Sendable {
    private let lock = NSLock()
    private var id: UIBackgroundTaskIdentifier = .invalid

    init(name: String) {
        let taskID = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            self?.end()
        }
        lock.lock()
        self.id = taskID
        lock.unlock()
    }

    var isValid: Bool {
        lock.lock()
        defer { lock.unlock() }
        return id != .invalid
    }

    func end() {
        lock.lock()
        let current = id
        id = .invalid
        lock.unlock()
        guard current != .invalid else { return }
        UIApplication.shared.endBackgroundTask(current)
    }
}

// MARK: - iOS Root Tab View

struct iOSRootTabView: View {
    @Bindable var store: AppStore

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                if store.complianceConsent.isPrivacyPolicyDeclined && !store.complianceConsent.isPrivacyPolicyAccepted {
                    OfflineBrowseBanner {
                        Task { _ = await store.requestPrivacyPolicyIfNeeded(triggeredByAction: false) }
                    }
                }

                TabView(selection: $store.activeTab) {
                    Tab("问问", systemImage: "bubble.left.and.text.bubble.right", value: AppStore.MainTab.agent) {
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
                    }

                    Tab("军师", systemImage: "lightbulb", value: AppStore.MainTab.cue) {
                        NavigationStack {
                            QuickCueView(store: store)
                        }
                    }

                    Tab("联系人", systemImage: "person.2", value: AppStore.MainTab.contacts) {
                        ContactsListView(store: store)
                    }
                    .badge(store.totalPendingProposalsCount)

                    Tab("我的", systemImage: "person.text.rectangle", value: AppStore.MainTab.selfProfile) {
                        NavigationStack {
                            SelfProfileView(store: store)
                        }
                    }

                    Tab("设置", systemImage: "gearshape", value: AppStore.MainTab.settings) {
                        SettingsRootView(store: store)
                    }
                }
                .tabBarMinimizeBehavior(.never)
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
        .sheet(isPresented: $store.showRelationArchive, onDismiss: {
            store.clearPendingArchiveActions()
        }) {
            if let contactId = store.selectedContactId {
                RelationArchiveView(
                    store: store,
                    contactId: contactId,
                    initialTab: ArchiveSectionTab.from(index: store.relationArchiveInitialTab)
                )
                .id(contactId)
            } else {
                ContentUnavailableView("请先选择一位联系人", systemImage: "person.crop.circle")
                    .warmPaperCanvas()
            }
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
        .complianceSheetPresenter(store: store)
    }
}
