import SwiftUI

@main
struct SeeCueiOSApp: App {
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

// MARK: - iOS Root Tab View

struct iOSRootTabView: View {
    @Bindable var store: AppStore

    var body: some View {
        ZStack {
            TabView(selection: $store.activeTab) {
                Tab("提词", systemImage: "sparkles", value: AppStore.MainTab.cue) {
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
        .sheet(isPresented: $store.showRelationArchive) {
            if let contactId = store.selectedContactId {
                RelationArchiveView(
                    store: store,
                    contactId: contactId,
                    initialTab: ArchiveSectionTab.from(index: store.relationArchiveInitialTab)
                )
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
    }
}
