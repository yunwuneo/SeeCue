import Foundation
import Observation
import SwiftUI

/// 学习自我风格的素材来源模式（共享于 AppStore / SelfProfileView / SelfStyleLearnerSheet）。
public enum SelfStyleSourceMode: String, CaseIterable, Identifiable, Sendable {
    case socialLink = "读社交主页"
    case screenshots = "选聊天截图"
    case text = "贴聊天原话"

    public var id: String { rawValue }
}

/// 联系人两级导航路由（概览页 → 场景工作台）。
public enum ContactRoute: Hashable, Sendable {
    case overview(contactId: String)
    case workspace(contactId: String, mode: SimulationMode, simulationId: String?)
}

/// iOS 设置页 `NavigationStack(path:)` 路由目的地。
public enum SettingsRoute: Hashable, Sendable {
    case ai
    case deepDive
    case backup
    case storage
    case guide(section: String?)
    case about(tab: AboutNativeView.Tab)
}

/// 「清除本地所有数据」执行结果摘要。
public struct LocalResetResult: Sendable, Equatable {
    public let iCloudWasPaused: Bool
    public let apiKeysCleared: Bool
    public let socialSessionsCleared: Bool
    public let uploadsDeletedCount: Int
    public let backupsDeletedCount: Int

    public init(
        iCloudWasPaused: Bool,
        apiKeysCleared: Bool,
        socialSessionsCleared: Bool,
        uploadsDeletedCount: Int,
        backupsDeletedCount: Int
    ) {
        self.iCloudWasPaused = iCloudWasPaused
        self.apiKeysCleared = apiKeysCleared
        self.socialSessionsCleared = socialSessionsCleared
        self.uploadsDeletedCount = uploadsDeletedCount
        self.backupsDeletedCount = backupsDeletedCount
    }
}

/// 当前正在呈现的单一合规弹窗状态（串行队列，避免多弹窗并发死锁与过渡竞态）。
public enum ActiveComplianceSheet: Identifiable, Equatable, Sendable {
    case privacyPolicy(PrivacyPolicyGateContext)
    case aiConsent(AIConsentPromptContext)
    case socialCollectNotice(UUID)
    case desktopCaptureConsent(UUID)

    public var id: UUID {
        switch self {
        case .privacyPolicy(let context): return context.id
        case .aiConsent(let context): return context.id
        case .socialCollectNotice(let id), .desktopCaptureConsent(let id): return id
        }
    }
}

/// SeeCue 全局单向数据流状态仓库。
@Observable
@MainActor
public final class AppStore {
    public enum SensitiveStateClearReason {
        case all
        case desktopCaptureRevoked
    }

    private static let selfProfileCustomizedKey = "self_profile_customized"
    private static let deepDiveSettingKey = "social_media_analysis"
    private static let contactRelatedSyncTables: Set<String> = [
        "contacts",
        "contact_traits",
        "chat_sessions",
        "chat_messages",
        "memory_facts",
        "episodic_lessons",
        "profile_change_proposals",
        "simulations",
        "social_snapshots",
        "media_assets",
    ]

    @MainActor
    private final class WeakSelfBox {
        weak var store: AppStore?
    }

    // MARK: - Navigation

    public enum MainTab: String, CaseIterable, Hashable, Sendable {
        case agent
        case cue
        case contacts
        case selfProfile
        case settings
    }

    public var activeTab: MainTab = .agent
    public var isBootstrapped: Bool = false
    public var themePreference: ThemePreference = .system
    /// 联系人两级导航栈（iOS 根列表起算；macOS 右侧 detail 子栈起算）。
    public var contactNavigationPath: [ContactRoute] = []

    // MARK: - Agent & Deep-Link Routing State

    public var showAgentConversationsSheet: Bool = false
    public var pendingQuickCueMode: SimulationMode?
    public var pendingOpenProposalsContactId: String?
    public var pendingOpenSocialCollectorContactId: String?
    public var pendingOpenChatImportContactId: String?
    public var activeSettingsSection: SettingsRootView.SectionTab = .ai
    public var settingsNavigationPath: [SettingsRoute] = []
    public var activeGuideSection: String?
    public var activeAboutTab: AboutNativeView.Tab = .about
    public var showMacGuideSheet: Bool = false
    public var showMacAboutSheet: Bool = false

    public var preferredColorScheme: ColorScheme? {
        switch themePreference {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }

    // MARK: - Core Business State

    public var aiConfig: AIConfiguration
    public var aiStatus: AIRuntimeStatus
    public var deepDivePolicy: SocialDeepDivePolicy

    public var contacts: [ContactSummary] = [] {
        didSet {
            guard let onContactsUpdated else { return }
            let ids = Set(contacts.map(\.id))
            if ids != Set(oldValue.map(\.id)) {
                onContactsUpdated(ids)
            }
        }
    }
    public var selectedContactId: String?
    public var activeBundles: [String: ContactBundle] = [:]
    public var contactBundleErrors: [String: String] = [:]

    public var selfProfile: SelfProfileRecord
    public var styleSamples: [StyleSampleRecord] = []
    public var selfSnapshots: [SocialSnapshotRecord] = []
    public private(set) var hasMarkedSelfProfileCustomized: Bool = false
    public var selfProfileExternalSyncToken: Int = 0

    public var quickCueResult: QuickCueResult?
    public var lastQuickCueRequest: QuickCueRequest?
    public var isRunningQuickCue: Bool = false
    public var quickCueVersions: [QuickCueVersionEntry] = []
    public var activeQuickCueVersionLocalId: String?
    public var isRefiningQuickCue: Bool = false
    public var refiningQuickCueSummary: String?
    public var quickCueRefineError: String?
    public var quickCueRefineSuccessSeq: Int = 0
    @ObservationIgnored public var onSensitiveStateCleared: ((SensitiveStateClearReason) -> Void)?
    @ObservationIgnored public var onContactsUpdated: ((Set<String>) -> Void)?
    @ObservationIgnored public var waitForAuxiliaryTasksBeforeRestore: (() async -> Void)?
    public private(set) var isRestoringBackup = false

    public var runningContactSimIds: Set<String> = []
    public var activeSimulationByContact: [String: SimulationRecord] = [:]
    public var refiningContactIds: Set<String> = []
    public var refiningContactSummaryById: [String: String] = [:]
    public var contactRefineErrorById: [String: String] = [:]
    public var contactRefineSuccessSeqById: [String: Int] = [:]

    public var toast: GlassToastMessage?
    public var toastUndoHandler: (() -> Void)?

    // MARK: - Global Sheet Presentation State

    public var showQuickKeySheet: Bool = false
    public var showNewContactSheet: Bool = false
    struct QuickCueArchiveSnapshot {
        let id = UUID()
        let result: QuickCueResult
        let request: QuickCueRequest
        let coachVersions: [QuickCueVersionEntry]
        let activeVersionLocalId: String?
    }

    public var showSaveQuickCueSheet: Bool = false {
        didSet {
            guard showSaveQuickCueSheet != oldValue else { return }
            if showSaveQuickCueSheet, let result = quickCueResult {
                quickCueArchiveSnapshot = QuickCueArchiveSnapshot(
                    result: result,
                    request: lastQuickCueRequest ?? QuickCueRequest(
                        mode: result.mode,
                        inputContext: result.resolvedInputContext,
                        userGoal: result.userGoal,
                        relationshipStage: result.stageSnapshot
                    ),
                    coachVersions: quickCueVersions,
                    activeVersionLocalId: activeQuickCueVersionLocalId
                )
            } else {
                quickCueArchiveSnapshot = nil
            }
        }
    }
    private(set) var quickCueArchiveSnapshot: QuickCueArchiveSnapshot?
    public var showStyleLearnerSheet: Bool = false
    public var styleLearnerInitialMode: SelfStyleSourceMode = .socialLink
    public var showRelationArchive: Bool = false
    /// 0 印象 / 1 记忆 / 2 提词记录
    public var relationArchiveInitialTab: Int = 0
    public var showOnboardingSheet: Bool = false
    public var openQuickKeyAfterOnboardingDismiss: Bool = false
    public var pendingImportBackupURL: URL?

    // MARK: - Compliance & Consent Gate State

    public var complianceConsent: ComplianceConsentRecord = .empty
    public var activeComplianceSheet: ActiveComplianceSheet?

    // MARK: - Services

    public let repository: any DatabaseRepositoryProtocol
    public let mediaStore: any MediaStoreProtocol
    public let backupService: any BackupServiceProtocol
    public let secretStore: any SecretStoreProtocol
    public let configStore: any AIConfigStoreProtocol
    public let aiService: any AIWorkflowServiceProtocol
    public let socialCollector: any SocialCollectorServiceProtocol
    public let socialSnapshotBuilder: SocialSnapshotBuilder
    public let socialCollectCoordinator: AppleSocialCollectJobCoordinator
    public let agentEngine: AgentEngine
    public let agentController: AgentSessionController
    public let syncCoordinator: ICloudSyncCoordinator

    // MARK: - Private Tasks

    private var toastDismissTask: Task<Void, Never>?
    private var quickCueRunToken: UUID?
    private var quickCueRefineTask: Task<Void, Never>?
    private var quickCueRefineToken: UUID?
    private var contactRefineTasks: [String: Task<Void, Never>] = [:]
    private var contactRefineTokens: [String: UUID] = [:]
    private var navigationSeq: Int = 0
    private var bundleInvalidationSeq: [String: Int] = [:]
    private let beforeRestoreHookId: UUID
    private let afterRestoreHookId: UUID
    private struct QueuedComplianceRequest {
        var sheet: ActiveComplianceSheet
        var waiters: [CheckedContinuation<Bool, Never>]
    }

    private var didBootstrapICloudSync: Bool = false
    private var activeComplianceWaiters: [CheckedContinuation<Bool, Never>] = []
    private var activeCompliancePresentedId: UUID?
    private var mountedComplianceSheetId: UUID?
    private var pendingDismissOutcome: Bool?
    private var pendingComplianceQueue: [QueuedComplianceRequest] = []
    private var isSavingComplianceConsent = false
    private var complianceSaveWaiters: [CheckedContinuation<Void, Never>] = []
    private var complianceConsentRevision = 0
    private var isRevokingPrivacyPolicy = false
    private var isRevokingDesktopCaptureConsent = false

    public var canUseDesktopCapture: Bool {
        complianceConsent.isDesktopCaptureConsented
            && !isRevokingPrivacyPolicy && !isRevokingDesktopCaptureConsent
    }

    // MARK: - Init

    public init(
        repository: any DatabaseRepositoryProtocol,
        mediaStore: any MediaStoreProtocol,
        backupService: any BackupServiceProtocol,
        secretStore: any SecretStoreProtocol,
        configStore: any AIConfigStoreProtocol,
        aiService: any AIWorkflowServiceProtocol,
        socialCollector: any SocialCollectorServiceProtocol,
        syncCoordinator: ICloudSyncCoordinator,
        initialConfig: AIConfiguration = .default,
        initialStatus: AIRuntimeStatus = AIRuntimeStatus(
            deepseekConfigured: false,
            visionConfigured: false,
            sameOriginVisionFallback: true
        ),
        initialDeepDivePolicy: SocialDeepDivePolicy = .default,
        initialSelfProfile: SelfProfileRecord = SelfProfileRecord()
    ) {
        self.repository = repository
        self.mediaStore = mediaStore
        self.backupService = backupService
        self.secretStore = secretStore
        self.configStore = configStore
        self.aiService = aiService
        self.socialCollector = socialCollector
        self.aiConfig = initialConfig
        self.aiStatus = initialStatus
        self.deepDivePolicy = initialDeepDivePolicy
        self.selfProfile = initialSelfProfile

        let weakBox = WeakSelfBox()
        let liveWorkflows: LiveAIWorkflowService = (aiService as? LiveAIWorkflowService) ?? LiveAIWorkflowService(
            repository: repository,
            mediaStore: mediaStore,
            secretStore: secretStore,
            configStore: configStore
        )
        let snapshotBuilder = SocialSnapshotBuilder(
            repository: repository,
            mediaStore: mediaStore,
            aiService: aiService
        )
        let collectCoordinator = AppleSocialCollectJobCoordinator(
            repository: repository,
            socialCollector: socialCollector
        )
        let hostAdapter = AppleAgentHostAdapter(
            coordinator: collectCoordinator,
            socialCollector: socialCollector,
            snapshotBuilder: snapshotBuilder,
            configStore: configStore,
            themeDidChange: { pref in
                await MainActor.run {
                    weakBox.store?.themePreference = pref
                }
            }
        )
        let engine = AgentEngine(
            repository: repository,
            mediaStore: mediaStore,
            configStore: configStore,
            aiWorkflows: liveWorkflows,
            host: hostAdapter
        )
        let controller = AgentSessionController(
            repository: repository,
            mediaStore: mediaStore,
            engine: engine,
            socialCollectCoordinator: collectCoordinator,
            socialSnapshotBuilder: snapshotBuilder,
            onDataInvalidated: { scopes, affectedIds in
                await weakBox.store?.handleAgentInvalidation(
                    scopes: scopes,
                    affectedContactIds: affectedIds
                )
            },
            onShowToast: { text in
                weakBox.store?.showToast(text, tone: .info)
            }
        )

        self.socialSnapshotBuilder = snapshotBuilder
        self.socialCollectCoordinator = collectCoordinator
        self.agentEngine = engine
        self.agentController = controller
        self.syncCoordinator = syncCoordinator
        self.beforeRestoreHookId = backupService.registerBeforeRestoreHook {
            await weakBox.store?.prepareForBackupRestore()
            await engine.abortAllForBackupRestore()
        }
        self.afterRestoreHookId = backupService.registerAfterRestoreHook {
            await engine.finishBackupRestore()
            await MainActor.run { weakBox.store?.isRestoringBackup = false }
        }

        weakBox.store = self

        controller.onStreamFinished = { [weak self] conversationId in
            Task { @MainActor [weak self] in
                await self?.syncCoordinator.handleAgentStreamDidFinish(conversationId: conversationId)
            }
        }
        controller.onRequestPrivacyPolicy = { [weak self] triggeredByAction in
            guard let self else { return false }
            return await self.requestPrivacyPolicyIfNeeded(triggeredByAction: triggeredByAction)
        }
        controller.onRequestAIConsent = { [weak self] reason, missingOrigins, endpoints in
            guard let self else { return false }
            return await self.requestAIConsentIfNeeded(
                reason: reason,
                missingOrigins: missingOrigins,
                endpoints: endpoints
            )
        }
        controller.onRequestSocialCollectNotice = { [weak self] in
            guard let self else { return false }
            return await self.requestSocialCollectNoticeIfNeeded()
        }
        syncCoordinator.isConversationBusy = { [weak self] conversationId in
            self?.agentController.isBusy(conversationId: conversationId) ?? false
        }
        syncCoordinator.hasAnyBusyConversation = { [weak self] in
            self?.agentController.hasAnyBusyConversation ?? false
        }
        syncCoordinator.onToast = { [weak self] message, tone in
            self?.showToast(message, tone: tone)
        }
        syncCoordinator.onApplySummary = { [weak self] summary in
            await self?.handleICloudSyncApplySummary(summary)
        }
    }

    deinit {
        backupService.unregisterBeforeRestoreHook(id: beforeRestoreHookId)
        backupService.unregisterAfterRestoreHook(id: afterRestoreHookId)
    }

    // MARK: - Computed Properties

    public var totalPendingProposalsCount: Int {
        contacts.reduce(0) { $0 + $1.pendingProposalsCount }
    }

    public var needsAIKey: Bool {
        !aiStatus.deepseekConfigured
    }

    /// 是否已完成过个人风格定制（手动保存、点选保存、风格融合、有原话/主页快照、或相对默认种子有改动）。
    public var isSelfProfileCustomized: Bool {
        hasMarkedSelfProfileCustomized
            || !selfSnapshots.isEmpty
            || ContextAssembler.hasSelfLifeProfileContent(selfProfile.lifeProfile)
            || ContextAssembler.isSelfStyleCustomized(profile: selfProfile, samplesCount: styleSamples.count)
    }

    /// 本机是否已有用户业务数据（用于首次开启 iCloud 云同步时的确认弹窗文案分支）。
    public var hasLocalUserData: Bool {
        !contacts.isEmpty
            || isSelfProfileCustomized
            || !styleSamples.isEmpty
            || !selfSnapshots.isEmpty
            || !agentController.conversations.isEmpty
    }

    public func presentStyleLearner(mode: SelfStyleSourceMode = .socialLink) {
        styleLearnerInitialMode = mode
        showStyleLearnerSheet = true
    }

    public func clearPendingArchiveActions() {
        pendingOpenProposalsContactId = nil
        pendingOpenSocialCollectorContactId = nil
        pendingOpenChatImportContactId = nil
    }

    /// 进入联系人概览页（两级导航第一级）。
    public func openContactOverview(_ contactId: String, showToastMessage: String? = nil) async {
        navigationSeq += 1
        selectedContactId = contactId
        showRelationArchive = false
        clearPendingArchiveActions()
        activeTab = .contacts
        #if os(iOS)
        contactNavigationPath = [.overview(contactId: contactId)]
        #else
        contactNavigationPath = []
        #endif
        await loadContactBundle(contactId: contactId)
        if let showToastMessage {
            showToast(showToastMessage, tone: .success)
        }
    }

    /// 打开联系人场景工作台（如从闪回提词快捷入口直达「帮我回」）。
    public func openContactWorkspace(
        _ contactId: String,
        mode: SimulationMode = .coach,
        simulationId: String? = nil
    ) async {
        navigationSeq += 1
        selectedContactId = contactId
        showRelationArchive = false
        clearPendingArchiveActions()
        activeTab = .contacts
        if simulationId == nil {
            activeSimulationByContact.removeValue(forKey: contactId)
        }
        let target = ContactRoute.workspace(contactId: contactId, mode: mode, simulationId: simulationId)
        #if os(iOS)
        contactNavigationPath = [.overview(contactId: contactId), target]
        #else
        contactNavigationPath = [target]
        #endif
        await loadContactBundle(contactId: contactId)
    }

    /// 打开某条历史提词记录并回看其结果。
    public func openSimulation(_ record: SimulationRecord, for contactId: String) {
        navigationSeq += 1
        activeSimulationByContact[contactId] = record
        selectedContactId = contactId
        activeTab = .contacts
        let target = ContactRoute.workspace(contactId: contactId, mode: record.mode, simulationId: record.id)
        #if os(iOS)
        contactNavigationPath = [.overview(contactId: contactId), target]
        #else
        contactNavigationPath = [target]
        #endif
    }

    public func bundle(for contactId: String) -> ContactBundle? {
        activeBundles[contactId]
    }

    // MARK: - Lifecycle & Loading

    public func bootstrap() async {
        _ = try? await repository.recoverInterruptedStreamingMessages()
        await refreshAll()
        await agentController.bootstrapIfNeeded()
        if complianceConsent.isPrivacyPolicyAccepted {
            didBootstrapICloudSync = true
            await syncCoordinator.bootstrap()
        } else if !complianceConsent.isPrivacyPolicyDeclined {
            enqueuePassivePrivacyPolicyGateIfNeeded()
        }
        isBootstrapped = true
    }

    public func refreshAll() async {
        do {
            let consentRevision = complianceConsentRevision
            async let configTask = configStore.loadConfiguration()
            async let statusTask = configStore.computeRuntimeStatus()
            async let policyTask = configStore.loadDeepDivePolicy()
            async let themeTask = configStore.loadThemePreference()
            async let consentTask = configStore.loadComplianceConsent()
            async let contactsTask = repository.listContacts()
            async let profileTask = repository.fetchSelfProfile()
            async let customizedTask = repository.fetchAppSetting(key: Self.selfProfileCustomizedKey)

            let (loadedConfig, loadedStatus, loadedPolicy, loadedTheme, loadedConsent, loadedContacts, loadedProfile, customizedRaw) = try await (
                configTask,
                statusTask,
                policyTask,
                themeTask,
                consentTask,
                contactsTask,
                profileTask,
                customizedTask
            )

            let loadedSnapshots = (try? await repository.listSocialSnapshots(ownerType: .selfProfile, ownerId: loadedProfile.id)) ?? []

            aiConfig = loadedConfig
            aiStatus = loadedStatus
            deepDivePolicy = loadedPolicy
            themePreference = loadedTheme
            if consentRevision == complianceConsentRevision {
                complianceConsent = loadedConsent
            }
            contacts = loadedContacts
            selfProfile = loadedProfile
            selfSnapshots = loadedSnapshots
            hasMarkedSelfProfileCustomized = (customizedRaw?.trimmingCharacters(in: .whitespacesAndNewlines) == "true")

            styleSamples = (try? await repository.fetchStyleSamples(profileId: loadedProfile.id)) ?? []

            if let currentId = selectedContactId {
                if loadedContacts.contains(where: { $0.id == currentId }) {
                    await loadContactBundle(contactId: currentId, force: true)
                } else {
                    selectedContactId = nil
                }
            }
        } catch {
            showToast(errorMessage(error, fallback: "读取本地数据失败，请重试"), tone: .error)
        }
    }

    private func prepareForBackupRestore() async {
        isRestoringBackup = true
        cancelAllRefinementTasks()
        onSensitiveStateCleared?(.all)
        cancelAllComplianceSheets()
        await waitForAuxiliaryTasksBeforeRestore?()
    }

    /// 备份恢复完成后清空旧缓存并全面刷新配置与数据。
    public func reloadAfterBackupRestore() async {
        navigationSeq += 1
        cancelAllRefinementTasks()
        contactRefineSuccessSeqById.removeAll()
        resetQuickCue()
        for key in activeBundles.keys {
            bundleInvalidationSeq[key, default: 0] += 1
        }
        activeBundles.removeAll()
        contactBundleErrors.removeAll()
        activeSimulationByContact.removeAll()
        runningContactSimIds.removeAll()
        contactNavigationPath = []
        clearPendingArchiveActions()
        await refreshAll()
        await agentController.resetAfterBackupRestore()
        selfProfileExternalSyncToken += 1
    }

    // MARK: - Agent Invalidation, Actions & Deep Links

    public func handleAgentInvalidation(
        scopes: [AgentInvalidatedScope],
        affectedContactIds: [String]
    ) async {
        let scopeSet = Set(scopes)
        let affectedSet = Set(affectedContactIds.filter { !$0.isEmpty })

        if scopeSet.contains(.contacts) {
            if let reloaded = try? await repository.listContacts() {
                contacts = reloaded
                let aliveIds = Set(reloaded.map(\.id))
                for key in activeBundles.keys where !aliveIds.contains(key) {
                    bundleInvalidationSeq[key, default: 0] += 1
                }
                activeBundles = activeBundles.filter { aliveIds.contains($0.key) }
                activeSimulationByContact = activeSimulationByContact.filter { aliveIds.contains($0.key) }
                if let focusId = agentController.focusContactId, !aliveIds.contains(focusId) {
                    agentController.focusContactId = nil
                }
                if contactNavigationPathContains(where: { !aliveIds.contains($0) }) {
                    contactNavigationPath = []
                }
                if let currentId = selectedContactId, !aliveIds.contains(currentId) {
                    selectedContactId = nil
                    contactNavigationPath = []
                    showRelationArchive = false
                }
            }
        }

        if scopeSet.contains(.contactBundle) || !affectedSet.isEmpty {
            let targets: [String]
            if !affectedSet.isEmpty {
                targets = Array(affectedSet)
            } else if let currentId = selectedContactId {
                targets = [currentId]
            } else {
                targets = []
            }
            for cid in targets {
                if (try? await repository.fetchContact(id: cid)) != nil {
                    await loadContactBundle(contactId: cid, force: true)
                } else {
                    bundleInvalidationSeq[cid, default: 0] += 1
                    activeBundles.removeValue(forKey: cid)
                    contactBundleErrors.removeValue(forKey: cid)
                    activeSimulationByContact.removeValue(forKey: cid)
                    contacts.removeAll { $0.id == cid }
                    if agentController.focusContactId == cid {
                        agentController.focusContactId = nil
                    }
                    if contactNavigationPathContains(contactId: cid) {
                        contactNavigationPath = []
                    }
                    if selectedContactId == cid {
                        selectedContactId = nil
                        contactNavigationPath = []
                        showRelationArchive = false
                    }
                }
            }
        }

        if scopeSet.contains(.selfProfile) {
            if let loadedProfile = try? await repository.fetchSelfProfile() {
                selfProfile = loadedProfile
                styleSamples = (try? await repository.fetchStyleSamples(profileId: loadedProfile.id)) ?? styleSamples
                selfSnapshots = (try? await repository.listSocialSnapshots(ownerType: .selfProfile, ownerId: loadedProfile.id)) ?? selfSnapshots
            }
            if let customizedRaw = try? await repository.fetchAppSetting(key: Self.selfProfileCustomizedKey) {
                hasMarkedSelfProfileCustomized = (customizedRaw.trimmingCharacters(in: .whitespacesAndNewlines) == "true")
            }
            selfProfileExternalSyncToken += 1
        }

        if scopeSet.contains(.settings) {
            if let loadedConfig = try? await configStore.loadConfiguration() { aiConfig = loadedConfig }
            if let loadedStatus = try? await configStore.computeRuntimeStatus() { aiStatus = loadedStatus }
            if let loadedPolicy = try? await configStore.loadDeepDivePolicy() { deepDivePolicy = loadedPolicy }
            if let loadedTheme = try? await configStore.loadThemePreference() { themePreference = loadedTheme }
        }
    }

    /// 根据 iCloud 入站同步摘要做细粒度刷新，避免粗暴重置 UI 焦点或触发回写回声。
    public func handleICloudSyncApplySummary(_ summary: ICloudSyncApplySummary) async {
        if summary.didUpdateDeepDivePolicy {
            let loadedPolicy: SocialDeepDivePolicy
            if let json = try? await repository.fetchAppSetting(key: Self.deepDiveSettingKey),
               let data = json.data(using: .utf8),
               let decoded = try? JSONDecoder().decode(SocialDeepDivePolicy.self, from: data) {
                loadedPolicy = decoded
            } else {
                loadedPolicy = (try? await configStore.loadDeepDivePolicy()) ?? .default
            }
            deepDivePolicy = loadedPolicy
            try? (configStore as? LocalAIConfigStore)?.syncDeepDivePolicyFileOnly(loadedPolicy)
        }

        if summary.didUpdateSelfProfile {
            if let loadedProfile = try? await repository.fetchSelfProfile() {
                selfProfile = loadedProfile
                styleSamples = (try? await repository.fetchStyleSamples(profileId: loadedProfile.id)) ?? styleSamples
                selfSnapshots = (try? await repository.listSocialSnapshots(ownerType: .selfProfile, ownerId: loadedProfile.id)) ?? selfSnapshots
            }
            do {
                let customizedRaw = try await repository.fetchAppSetting(key: Self.selfProfileCustomizedKey)
                hasMarkedSelfProfileCustomized = (customizedRaw?.trimmingCharacters(in: .whitespacesAndNewlines) == "true")
            } catch {}
            selfProfileExternalSyncToken += 1
        }

        if !summary.affectedTables.isDisjoint(with: Self.contactRelatedSyncTables) {
            let reloadedContacts = (try? await repository.listContacts()) ?? contacts
            contacts = reloadedContacts
            let aliveIds = Set(reloadedContacts.map(\.id))

            for key in activeBundles.keys where !aliveIds.contains(key) {
                bundleInvalidationSeq[key, default: 0] += 1
            }
            activeBundles = activeBundles.filter { aliveIds.contains($0.key) }
            activeSimulationByContact = activeSimulationByContact.filter { aliveIds.contains($0.key) }
            if let focusId = agentController.focusContactId, !aliveIds.contains(focusId) {
                agentController.focusContactId = nil
            }
            if contactNavigationPathContains(where: { !aliveIds.contains($0) }) {
                contactNavigationPath = []
            }

            let affectedIds = summary.affectedContactIds
            if let currentId = selectedContactId {
                if !aliveIds.contains(currentId) {
                    selectedContactId = nil
                    contactNavigationPath = []
                    showRelationArchive = false
                } else {
                    let shouldReloadCurrent = affectedIds.isEmpty
                        || affectedIds.contains(currentId)
                        || summary.affectedTables.contains("media_assets")
                    if shouldReloadCurrent {
                        await loadContactBundle(contactId: currentId, force: true)
                    }
                }
            }

            // 未选中的受影响联系人仅失效缓存，避免一次性批量重载。
            for cid in affectedIds where cid != selectedContactId {
                activeBundles.removeValue(forKey: cid)
            }
        }

        if summary.didUpdateAgentData {
            await agentController.refreshFromSync()
        }
    }

    public func startNewAgentConversation(focusContactId: String? = nil) {
        activeTab = .agent
        agentController.startNewConversation(focusContactId: focusContactId)
    }

    public func openAgentWithCoachHandoff(_ handoff: AgentCoachHandoffDraft) {
        activeTab = .agent
        agentController.startNewConversation(
            focusContactId: handoff.contactId,
            pendingCoachHandoff: handoff
        )
    }

    public func prepareSaveQuickCueFromAgentCoach(_ artifact: AgentCoachArtifact) {
        cancelQuickCueCoachRefinement()
        quickCueRefineError = nil
        quickCueVersions = []
        activeQuickCueVersionLocalId = nil

        let context = artifact.inputSummary?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let resolvedContext = context.isEmpty ? "来自「问问 SeeCue」的回复建议" : context
        lastQuickCueRequest = QuickCueRequest(
            mode: .coach,
            inputContext: resolvedContext,
            userGoal: nil,
            relationshipStage: artifact.stageSnapshot
        )
        quickCueResult = QuickCueResult(
            mode: .coach,
            stageSnapshot: artifact.stageSnapshot,
            userGoal: nil,
            resolvedInputContext: resolvedContext,
            parsedTranscript: nil,
            output: .coach(artifact.output),
            usedVision: false,
            selfStyleApplied: true,
            latencyMs: 0,
            generatedAt: .nowUnixMilliseconds()
        )
        showSaveQuickCueSheet = true
    }

    public func savePostmortemLessonIdempotent(contactId: String, suggested: SuggestedLesson) async throws {
        let lesson = EpisodicLessonRecord(
            contactId: contactId,
            polarity: suggested.polarity,
            scenarioTag: suggested.scenarioTag,
            triggerAction: suggested.triggerAction,
            targetReaction: suggested.targetReaction,
            actionableRule: suggested.actionableRule
        )
        let (saved, deduplicated) = try await repository.createEpisodicLessonIdempotent(lesson)
        if var bundle = activeBundles[contactId] {
            if !bundle.lessons.contains(where: { $0.id == saved.id }) {
                bundle.lessons.insert(saved, at: 0)
            }
            activeBundles[contactId] = bundle
        } else {
            await loadContactBundle(contactId: contactId, force: true)
        }
        PlatformHaptics.success()
        showToast(deduplicated ? "这条经验已经记过了" : "已记住这条经验", tone: .success)
    }

    public func deletePostmortemLessonForContact(contactId: String, lessonId: String) async throws {
        let deleted = try await repository.deleteEpisodicLessonForContact(contactId: contactId, lessonId: lessonId)
        if deleted, var bundle = activeBundles[contactId] {
            bundle.lessons.removeAll { $0.id == lessonId }
            activeBundles[contactId] = bundle
        }
        showToast("已撤回这条经验", tone: .info)
    }

    public func handleSeeCueLink(_ url: URL) {
        guard let target = AgentLinks.parseSeeCueHref(url.absoluteString) else {
            return
        }
        navigate(to: target)
    }

    public func navigate(to target: AgentActionLinkTarget) {
        switch target {
        case .agent(let conversationId):
            navigationSeq += 1
            activeTab = .agent
            if let conversationId, !conversationId.isEmpty {
                Task { await agentController.selectConversation(id: conversationId) }
            }

        case .cue(let cueMode):
            navigationSeq += 1
            if let cueMode, (cueMode == .coach || cueMode == .sandbox) {
                pendingQuickCueMode = cueMode
            }
            activeTab = .cue

        case .selfProfile:
            navigationSeq += 1
            activeTab = .selfProfile

        case .contact(
            let contactId,
            let openRelationDrawer,
            let relationTab,
            let simulationId,
            let openProposals,
            let cueMode,
            let openSocialCollector
        ):
            navigationSeq += 1
            let seq = navigationSeq
            Task { @MainActor in
                let existsInMemory = contacts.contains(where: { $0.id == contactId })
                var existsInDB = existsInMemory
                if !existsInDB {
                    existsInDB = (try? await repository.fetchContact(id: contactId)) != nil
                }
                guard seq == navigationSeq else { return }
                guard existsInDB else {
                    showToast("该联系人已不存在或被删除", tone: .warning)
                    return
                }
                if !existsInMemory, let refreshed = try? await repository.listContacts() {
                    guard seq == navigationSeq else { return }
                    contacts = refreshed
                }

                selectedContactId = contactId
                activeTab = .contacts
                await loadContactBundle(contactId: contactId, force: false)
                guard seq == navigationSeq, activeTab == .contacts, selectedContactId == contactId else { return }

                let requestedArchive = (openProposals == true) || (openSocialCollector == true) || (openRelationDrawer == true) || (relationTab != nil)
                if !requestedArchive {
                    showRelationArchive = false
                    clearPendingArchiveActions()
                }

                if let simulationId, !simulationId.isEmpty {
                    var matched = activeBundles[contactId]?.simulations.first(where: { $0.id == simulationId })
                    if matched == nil {
                        await loadContactBundle(contactId: contactId, force: true)
                        guard seq == navigationSeq, activeTab == .contacts, selectedContactId == contactId else { return }
                        matched = activeBundles[contactId]?.simulations.first(where: { $0.id == simulationId })
                    }
                    if let matched {
                        activeSimulationByContact[contactId] = matched
                        let resolvedMode = matched.mode
                        let workspaceRoute = ContactRoute.workspace(
                            contactId: contactId,
                            mode: resolvedMode,
                            simulationId: matched.id
                        )
                        #if os(iOS)
                        contactNavigationPath = [.overview(contactId: contactId), workspaceRoute]
                        #else
                        contactNavigationPath = [workspaceRoute]
                        #endif
                    } else {
                        #if os(iOS)
                        contactNavigationPath = [.overview(contactId: contactId)]
                        #else
                        contactNavigationPath = []
                        #endif
                        showToast("没找到这条历史记录", tone: .warning)
                    }
                } else if let cueMode {
                    activeSimulationByContact.removeValue(forKey: contactId)
                    let workspaceRoute = ContactRoute.workspace(
                        contactId: contactId,
                        mode: cueMode,
                        simulationId: nil
                    )
                    #if os(iOS)
                    contactNavigationPath = [.overview(contactId: contactId), workspaceRoute]
                    #else
                    contactNavigationPath = [workspaceRoute]
                    #endif
                } else {
                    #if os(iOS)
                    contactNavigationPath = [.overview(contactId: contactId)]
                    #else
                    contactNavigationPath = []
                    #endif
                }

                guard seq == navigationSeq, activeTab == .contacts, selectedContactId == contactId else { return }

                if openProposals == true {
                    clearPendingArchiveActions()
                    relationArchiveInitialTab = 0
                    pendingOpenProposalsContactId = contactId
                    showRelationArchive = true
                } else if openSocialCollector == true {
                    clearPendingArchiveActions()
                    relationArchiveInitialTab = 0
                    pendingOpenSocialCollectorContactId = contactId
                    showRelationArchive = true
                } else if openRelationDrawer == true || relationTab != nil {
                    clearPendingArchiveActions()
                    switch relationTab?.lowercased() {
                    case "memory": relationArchiveInitialTab = 1
                    case "history": relationArchiveInitialTab = 2
                    default: relationArchiveInitialTab = 0
                    }
                    showRelationArchive = true
                }
            }

        case .settings(let rawSection):
            navigationSeq += 1
            let normalized = AgentLinks.normalizeSettingsAlias(rawSection)
            let sectionTab: SettingsRootView.SectionTab
            let route: SettingsRoute
            switch normalized {
            case "collector":
                sectionTab = .deepDive
                route = .deepDive
            case "data":
                sectionTab = .backup
                route = .backup
            case "advanced":
                sectionTab = .storage
                route = .storage
            default:
                sectionTab = .ai
                route = .ai
            }
            activeSettingsSection = sectionTab
            activeTab = .settings
            #if os(iOS)
            settingsNavigationPath = [route]
            #endif

        case .guide(let guideSection):
            navigationSeq += 1
            activeGuideSection = guideSection
            #if os(iOS)
            activeTab = .settings
            settingsNavigationPath = [.guide(section: guideSection)]
            #else
            showMacGuideSheet = true
            #endif

        case .about(let aboutTabRaw):
            navigationSeq += 1
            let tab: AboutNativeView.Tab = {
                switch aboutTabRaw?.lowercased() {
                case "privacy": return .privacy
                case "terms": return .terms
                default: return .about
                }
            }()
            activeAboutTab = tab
            #if os(iOS)
            activeTab = .settings
            settingsNavigationPath = [.about(tab: tab)]
            #else
            showMacAboutSheet = true
            #endif

        case .unknown:
            break
        }
    }

    public func loadContactBundle(contactId: String, force: Bool = false) async {
        if !force && activeBundles[contactId] != nil {
            contactBundleErrors.removeValue(forKey: contactId)
            return
        }
        let invSeq = bundleInvalidationSeq[contactId] ?? 0
        do {
            let bundle = try await repository.fetchContactBundle(contactId: contactId)
            guard (bundleInvalidationSeq[contactId] ?? 0) == invSeq,
                  contacts.contains(where: { $0.id == contactId }) else {
                return
            }
            activeBundles[contactId] = bundle
            contactBundleErrors.removeValue(forKey: contactId)

            if let activeSim = activeSimulationByContact[contactId] {
                if let updatedSim = bundle.simulations.first(where: { $0.id == activeSim.id }) {
                    activeSimulationByContact[contactId] = updatedSim
                } else {
                    activeSimulationByContact.removeValue(forKey: contactId)
                }
            }

            if let idx = contacts.firstIndex(where: { $0.id == contactId }) {
                let pending = bundle.proposals.filter { $0.status == .pending }.count
                let verified = bundle.traits.filter { $0.status == .verified }.count
                let hypothesis = bundle.traits.filter { $0.status == .hypothesis }.count
                let activeFacts = bundle.facts.filter { $0.isActive }.count
                contacts[idx] = ContactSummary(
                    id: bundle.contact.id,
                    nickname: bundle.contact.nickname,
                    avatarAssetId: bundle.contact.avatarAssetId,
                    relationshipStage: bundle.contact.relationshipStage,
                    currentGoal: bundle.contact.currentGoal,
                    summaryNote: bundle.contact.summaryNote,
                    updatedAt: bundle.contact.updatedAt,
                    pendingProposalsCount: pending,
                    verifiedTraitsCount: verified,
                    hypothesisTraitsCount: hypothesis,
                    factsCount: activeFacts,
                    sessionsCount: bundle.sessions.count
                )
            }
        } catch {
            let msg = errorMessage(error, fallback: "加载联系人档案失败")
            contactBundleErrors[contactId] = msg
            showToast(msg, tone: .error)
        }
    }

    public func selectContact(_ id: String?) async {
        navigationSeq += 1
        selectedContactId = id
        if let id {
            await loadContactBundle(contactId: id)
        }
    }

    // MARK: - Contacts

    @discardableResult
    public func createContact(
        nickname: String,
        stage: RelationshipStage,
        goal: String?,
        note: String?
    ) async throws -> ContactRecord {
        let trimmed = nickname.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw AppError.invalidInput("请先填写对方昵称")
        }
        let created = try await repository.createContact(
            nickname: trimmed,
            relationshipStage: stage,
            currentGoal: goal?.nilIfBlank,
            summaryNote: note?.nilIfBlank,
            avatarAssetId: nil
        )
        contacts = (try? await repository.listContacts()) ?? contacts
        await loadContactBundle(contactId: created.id, force: true)
        return created
    }

    public func updateContactStage(
        contactId: String,
        stage: RelationshipStage,
        goal: NullablePatch<String> = .unchanged
    ) async {
        do {
            let updated = try await repository.updateContactStage(
                id: contactId,
                stage: stage,
                currentGoal: goal
            )
            if var bundle = activeBundles[contactId] {
                bundle.contact = updated
                activeBundles[contactId] = bundle
            }
            if let idx = contacts.firstIndex(where: { $0.id == contactId }) {
                contacts[idx].relationshipStage = updated.relationshipStage
                contacts[idx].currentGoal = updated.currentGoal
                contacts[idx].updatedAt = updated.updatedAt
            }
            PlatformHaptics.selection()
            showToast("关系阶段已更新为「\(stage.displayName)」", tone: .success)
        } catch {
            showToast(errorMessage(error, fallback: "更新关系阶段失败"), tone: .error)
        }
    }

    public func updateContactProfile(
        contactId: String,
        nickname: String,
        relationshipStage: RelationshipStage,
        currentGoal: String?,
        summaryNote: String?
    ) async throws {
        let trimmedName = nickname.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            throw AppError.invalidInput("请先填写对方昵称")
        }
        var record: ContactRecord
        if let existing = activeBundles[contactId]?.contact {
            record = existing
        } else if let fetched = try await repository.fetchContact(id: contactId) {
            record = fetched
        } else {
            throw AppError.recordNotFound("联系人")
        }
        record.nickname = trimmedName
        record.relationshipStage = relationshipStage
        record.currentGoal = currentGoal?.nilIfBlank
        record.summaryNote = summaryNote?.nilIfBlank

        let updated = try await repository.updateContact(record)
        if var bundle = activeBundles[contactId] {
            bundle.contact = updated
            activeBundles[contactId] = bundle
        }
        if let idx = contacts.firstIndex(where: { $0.id == contactId }) {
            contacts[idx].nickname = updated.nickname
            contacts[idx].relationshipStage = updated.relationshipStage
            contacts[idx].currentGoal = updated.currentGoal
            contacts[idx].summaryNote = updated.summaryNote
            contacts[idx].updatedAt = updated.updatedAt
        } else {
            contacts = (try? await repository.listContacts()) ?? contacts
        }
        PlatformHaptics.success()
        showToast("已更新联系人资料", tone: .success)
    }

    public func deleteContact(id: String) async {
        do {
            try await repository.deleteContact(id: id)
            cancelContactCoachRefinement(contactId: id)
            contactRefineErrorById.removeValue(forKey: id)
            contactRefineSuccessSeqById.removeValue(forKey: id)
            navigationSeq += 1
            bundleInvalidationSeq[id, default: 0] += 1
            activeBundles.removeValue(forKey: id)
            contactBundleErrors.removeValue(forKey: id)
            activeSimulationByContact.removeValue(forKey: id)
            runningContactSimIds.remove(id)
            contacts.removeAll { $0.id == id }
            if agentController.focusContactId == id {
                agentController.focusContactId = nil
            }
            if agentController.pendingCoachHandoff?.contactId == id {
                agentController.clearPendingCoachHandoff()
            }
            if contactNavigationPathContains(contactId: id) || selectedContactId == id {
                contactNavigationPath = []
            }
            if selectedContactId == id {
                selectedContactId = nil
                showRelationArchive = false
            }
            if pendingOpenProposalsContactId == id { pendingOpenProposalsContactId = nil }
            if pendingOpenSocialCollectorContactId == id { pendingOpenSocialCollectorContactId = nil }
            if pendingOpenChatImportContactId == id { pendingOpenChatImportContactId = nil }
            PlatformHaptics.warning()
            showToast("已删除联系人", tone: .info)
        } catch {
            showToast(errorMessage(error, fallback: "删除联系人失败"), tone: .error)
        }
    }

    /// 安全清除本机所有业务数据（含先断链 iCloud 防灾、VACUUM 擦除残余页、按正则清理自动备份与可选清 Key/登录态）。
    /// 绝不删除 iCloud 云端或其他设备的数据，且完成后绝不弹出新手引导。
    public func resetAllLocalData(
        clearApiKeys: Bool,
        clearSocialSessions: Bool
    ) async throws -> LocalResetResult {
        guard await backupService.tryBeginMaintenance() else {
            throw AppError.agentBusy("当前正在执行其他数据维护操作，请稍后再试。")
        }

        let iCloudWasEnabled = syncCoordinator.isEnabled
        var didDisconnectICloud = false
        var finishedCleanup = false

        func finishLocks() async {
            if didDisconnectICloud {
                syncCoordinator.finishLocalDataReset()
            }
            await agentEngine.finishBackupRestore()
            await backupService.endMaintenance()
        }

        do {
            // 1. 阻断并中止所有活跃 Agent 对话与在途微调任务
            cancelAllRefinementTasks()
            await agentEngine.abortAllForBackupRestore()

            // 2. 取消活跃社媒采集任务并清空内存任务表
            if let activeJobId = socialCollectCoordinator.activeJobId {
                await socialCollectCoordinator.markCancelled(
                    jobId: activeJobId,
                    conversationId: nil,
                    messageId: nil,
                    artifactId: nil
                )
            }
            socialCollectCoordinator.clearInMemoryJobs()

            // 3. 防灾红线：必须在删除任何业务表之前断开 iCloud 同步并清空同步元数据
            try await syncCoordinator.disconnectForLocalDataReset()
            didDisconnectICloud = true

            // 4. 原子清空 15 张业务表 + FTS5 + 重种空白默认自我画像 + 外键校验
            try await repository.resetAllLocalBusinessData(preserveAIConfiguration: !clearApiKeys)

            // 5. 事务外 VACUUM + WAL 截断，彻底擦除已删隐私页
            try await syncCoordinator.database.vacuumAndTruncateWAL()

            // 6. 清理本地 uploads / backups（严格正则白名单，拒跟随 symlink）及临时导出文件
            let appPaths = syncCoordinator.appPaths
            let uploadsDeleted = Self.clearDirectoryRegularFiles(
                at: appPaths.uploadsDirectory,
                sandboxRoot: appPaths.rootDirectory
            )
            let backupsDeleted = Self.clearAutoBackupFiles(
                at: appPaths.backupsDirectory,
                sandboxRoot: appPaths.rootDirectory
            )
            Self.clearTemporaryBackupExports()

            // 7. 可选清除 API Key 与模型配置（保留主题）；始终同步复位 config.json 中的社媒深挖策略
            if clearApiKeys {
                try await secretStore.deleteSecret(for: .deepseekApiKey)
                try await secretStore.deleteSecret(for: .visionApiKey)
                try await configStore.saveConfiguration(.default)
            }
            try? (configStore as? LocalAIConfigStore)?.syncDeepDivePolicyFileOnly(.default)

            // 8. 可选清除社交平台登录态与浏览器数据目录
            if clearSocialSessions {
                try await socialCollector.clearSessionData(for: nil)
                _ = Self.clearDirectoryRegularFiles(
                    at: appPaths.socialBrowserDataDirectory,
                    sandboxRoot: appPaths.rootDirectory,
                    removeSubdirectories: true
                )
            }

            finishedCleanup = true
            await finishLocks()

            // 9. 复位全部内存态并切回干净空态「问问 SeeCue」（绝不触发新手引导）
            cancelAllComplianceSheets()
            cancelAllRefinementTasks()
            resetQuickCue()
            isRunningQuickCue = false
            selectedContactId = nil
            showRelationArchive = false
            pendingImportBackupURL = nil
            settingsNavigationPath = []
            showMacGuideSheet = false
            showMacAboutSheet = false
            showOnboardingSheet = false
            await reloadAfterBackupRestore()
            if !complianceConsent.isPrivacyPolicyAccepted && !complianceConsent.isPrivacyPolicyDeclined {
                enqueuePassivePrivacyPolicyGateIfNeeded()
            }
            activeTab = .agent

            return LocalResetResult(
                iCloudWasPaused: iCloudWasEnabled,
                apiKeysCleared: clearApiKeys,
                socialSessionsCleared: clearSocialSessions,
                uploadsDeletedCount: uploadsDeleted,
                backupsDeletedCount: backupsDeleted
            )
        } catch {
            if !finishedCleanup {
                await finishLocks()
            }
            throw error
        }
    }

    private static func clearDirectoryRegularFiles(
        at directory: URL,
        sandboxRoot: URL,
        removeSubdirectories: Bool = false
    ) -> Int {
        let fm = FileManager.default
        let rootReal = sandboxRoot.resolvingSymlinksInPath().standardizedFileURL.path
        // 使用 resourceValues 拒绝根目录本身为 symlink，避免跟随符号链接误删沙箱外文件
        guard let dirValues = try? directory.resourceValues(forKeys: [.isSymbolicLinkKey, .isDirectoryKey]),
              dirValues.isSymbolicLink != true,
              dirValues.isDirectory == true else {
            return 0
        }
        let dirReal = directory.resolvingSymlinksInPath().standardizedFileURL.path
        guard dirReal.hasPrefix(rootReal + "/"), dirReal != rootReal else {
            return 0
        }
        guard let entries = try? fm.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: [.isSymbolicLinkKey, .isRegularFileKey, .isDirectoryKey],
            options: []
        ) else {
            return 0
        }
        var deleted = 0
        for entry in entries {
            guard let values = try? entry.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey, .isDirectoryKey]) else {
                continue
            }
            if values.isSymbolicLink == true {
                continue
            }
            if values.isRegularFile == true || (removeSubdirectories && values.isDirectory == true) {
                if (try? fm.removeItem(at: entry)) != nil {
                    deleted += 1
                }
            }
        }
        return deleted
    }

    private static func clearAutoBackupFiles(at directory: URL, sandboxRoot: URL) -> Int {
        let fm = FileManager.default
        let rootReal = sandboxRoot.resolvingSymlinksInPath().standardizedFileURL.path
        guard let dirValues = try? directory.resourceValues(forKeys: [.isSymbolicLinkKey, .isDirectoryKey]),
              dirValues.isSymbolicLink != true,
              dirValues.isDirectory == true else {
            return 0
        }
        let dirReal = directory.resolvingSymlinksInPath().standardizedFileURL.path
        guard dirReal.hasPrefix(rootReal + "/"), dirReal != rootReal else {
            return 0
        }
        let pattern = #"^pre-(?:restore|icloud-sync)-.*\.(?:db|sqlite)(?:-wal|-shm)?$"#
        guard let entries = try? fm.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: [.isSymbolicLinkKey, .isRegularFileKey],
            options: []
        ) else {
            return 0
        }
        var deleted = 0
        for entry in entries {
            let name = entry.lastPathComponent
            guard name.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil else {
                continue
            }
            guard let values = try? entry.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey]),
                  values.isSymbolicLink != true,
                  values.isRegularFile == true else {
                continue
            }
            if (try? fm.removeItem(at: entry)) != nil {
                deleted += 1
            }
        }
        return deleted
    }

    private static func clearTemporaryBackupExports() {
        let fm = FileManager.default
        let tempDir = fm.temporaryDirectory
        guard let entries = try? fm.contentsOfDirectory(at: tempDir, includingPropertiesForKeys: [.isRegularFileKey], options: []) else {
            return
        }
        for entry in entries {
            let name = entry.lastPathComponent.lowercased()
            let isBackupTemp = (name.hasPrefix("seecue-backup-") || name.hasPrefix("newmeet-backup-"))
                && (name.hasSuffix(".seecue") || name.hasSuffix(".newmeet"))
            if isBackupTemp {
                try? fm.removeItem(at: entry)
            }
        }
    }

    // MARK: - Compliance Gates & Explicit Consent Controls

    /// 确保 iCloud 同步协调器已完成一次引导（纯幂等）。
    public func ensureICloudSyncBootstrappedIfNeeded() async {
        guard !didBootstrapICloudSync else { return }
        didBootstrapICloudSync = true
        await syncCoordinator.bootstrap()
    }

    /// 开启 iCloud 云同步前的合规闸门封装：先确认隐私政策，再确保 syncCoordinator 已 bootstrap，最后开启同步。
    public func enableICloudSyncWithCompliance() async {
        let accepted = await requestPrivacyPolicyIfNeeded(triggeredByAction: true)
        guard accepted else { return }
        await ensureICloudSyncBootstrappedIfNeeded()
        await syncCoordinator.enableSync()
    }

    public func requestPrivacyPolicyIfNeeded(triggeredByAction: Bool) async -> Bool {
        _ = await reloadComplianceConsent()
        guard !Task.isCancelled, !isRestoringBackup else { return false }
        if complianceConsent.isPrivacyPolicyAccepted {
            return true
        }
        return await withCheckedContinuation { continuation in
            if case .privacyPolicy(var existing) = activeComplianceSheet, pendingDismissOutcome == nil {
                if triggeredByAction && !existing.isTriggeredByAction {
                    existing.isTriggeredByAction = true
                    activeComplianceSheet = .privacyPolicy(existing)
                }
                activeComplianceWaiters.append(continuation)
                return
            }
            if let qIdx = pendingComplianceQueue.firstIndex(where: {
                if case .privacyPolicy = $0.sheet { return true }
                return false
            }) {
                if case .privacyPolicy(var existing) = pendingComplianceQueue[qIdx].sheet,
                   triggeredByAction && !existing.isTriggeredByAction {
                    existing.isTriggeredByAction = true
                    pendingComplianceQueue[qIdx].sheet = .privacyPolicy(existing)
                }
                pendingComplianceQueue[qIdx].waiters.append(continuation)
                return
            }
            let context = PrivacyPolicyGateContext(
                requiredVersion: ComplianceConstants.currentPrivacyPolicyVersion,
                isTriggeredByAction: triggeredByAction
            )
            presentOrEnqueueComplianceSheet(.privacyPolicy(context), waiter: continuation)
        }
    }

    public func resolvePrivacyPolicyGate(accepted: Bool) {
        if case .privacyPolicy = activeComplianceSheet {
            beginDismissActiveComplianceSheet(result: accepted)
        }
        if !accepted {
            cancelQueuedComplianceSheets {
                if case .privacyPolicy = $0 { return true }
                return false
            }
        }
    }

    public func resolvePrivacyPolicyGateIfPending(accepted: Bool) {
        resolvePrivacyPolicyGate(accepted: accepted)
    }

    public func requestAIConsentIfNeeded(
        reason: AIConsentMissingReason,
        missingOrigins: [String],
        endpoints: [AIConsentEndpointInfo]
    ) async -> Bool {
        guard !Task.isCancelled, !isRestoringBackup else { return false }
        let canonicalMissing = Self.uniqueCanonicalOrigins(missingOrigins)
        return await withCheckedContinuation { continuation in
            if case .aiConsent(var existing) = activeComplianceSheet, pendingDismissOutcome == nil {
                existing = Self.mergeAIConsentContext(
                    existing,
                    missingOrigins: canonicalMissing,
                    endpoints: endpoints
                )
                activeComplianceSheet = .aiConsent(existing)
                activeComplianceWaiters.append(continuation)
                return
            }
            if let qIdx = pendingComplianceQueue.firstIndex(where: {
                if case .aiConsent = $0.sheet { return true }
                return false
            }) {
                if case .aiConsent(let existing) = pendingComplianceQueue[qIdx].sheet {
                    pendingComplianceQueue[qIdx].sheet = .aiConsent(
                        Self.mergeAIConsentContext(
                            existing,
                            missingOrigins: canonicalMissing,
                            endpoints: endpoints
                        )
                    )
                }
                pendingComplianceQueue[qIdx].waiters.append(continuation)
                return
            }
            let context = AIConsentPromptContext(
                reason: reason,
                missingOrigins: canonicalMissing,
                endpoints: endpoints
            )
            presentOrEnqueueComplianceSheet(.aiConsent(context), waiter: continuation)
        }
    }

    public func resolveAIConsentPrompt(granted: Bool) {
        if case .aiConsent = activeComplianceSheet {
            beginDismissActiveComplianceSheet(result: granted)
        }
        if !granted {
            cancelQueuedComplianceSheets {
                if case .aiConsent = $0 { return true }
                return false
            }
        }
    }

    public func resolveAIConsentPromptIfPending(granted: Bool) {
        resolveAIConsentPrompt(granted: granted)
    }

    public func requestSocialCollectNoticeIfNeeded() async -> Bool {
        guard await requestPrivacyPolicyIfNeeded(triggeredByAction: true) else {
            return false
        }
        _ = await reloadComplianceConsent()
        if complianceConsent.isSocialCollectNoticeAccepted {
            return true
        }
        return await withCheckedContinuation { continuation in
            if case .socialCollectNotice = activeComplianceSheet, pendingDismissOutcome == nil {
                activeComplianceWaiters.append(continuation)
                return
            }
            if let qIdx = pendingComplianceQueue.firstIndex(where: {
                if case .socialCollectNotice = $0.sheet { return true }
                return false
            }) {
                pendingComplianceQueue[qIdx].waiters.append(continuation)
                return
            }
            presentOrEnqueueComplianceSheet(.socialCollectNotice(UUID()), waiter: continuation)
        }
    }

    public func resolveSocialCollectNotice(accepted: Bool) {
        if case .socialCollectNotice = activeComplianceSheet {
            beginDismissActiveComplianceSheet(result: accepted)
        }
        if !accepted {
            cancelQueuedComplianceSheets {
                if case .socialCollectNotice = $0 { return true }
                return false
            }
        }
    }

    public func resolveSocialCollectNoticeIfPending(accepted: Bool) {
        resolveSocialCollectNotice(accepted: accepted)
    }

    public func requestDesktopCaptureConsentIfNeeded() async -> Bool {
        guard !isRevokingPrivacyPolicy, !isRevokingDesktopCaptureConsent,
              await requestPrivacyPolicyIfNeeded(triggeredByAction: true),
              await reloadComplianceConsent(),
              !Task.isCancelled, !isRestoringBackup,
              !isRevokingPrivacyPolicy, !isRevokingDesktopCaptureConsent,
              complianceConsent.isPrivacyPolicyAccepted else { return false }
        if canUseDesktopCapture { return true }

        let accepted = await withCheckedContinuation { continuation in
            if case .desktopCaptureConsent = activeComplianceSheet, pendingDismissOutcome == nil {
                activeComplianceWaiters.append(continuation)
                return
            }
            if let index = pendingComplianceQueue.firstIndex(where: {
                if case .desktopCaptureConsent = $0.sheet { return true }
                return false
            }) {
                pendingComplianceQueue[index].waiters.append(continuation)
                return
            }
            presentOrEnqueueComplianceSheet(.desktopCaptureConsent(UUID()), waiter: continuation)
        }
        return accepted && !Task.isCancelled && !isRestoringBackup && canUseDesktopCapture
    }

    public func resolveDesktopCaptureConsent(accepted: Bool) {
        if case .desktopCaptureConsent = activeComplianceSheet {
            beginDismissActiveComplianceSheet(result: accepted)
        }
        if !accepted {
            cancelQueuedComplianceSheets {
                if case .desktopCaptureConsent = $0 { return true }
                return false
            }
        }
    }

    /// 标记合规弹窗已实际挂载到宿主窗口/控制器（防未挂载即取消导致 Continuation 挂起）。
    public func markComplianceSheetMounted(id: UUID) {
        if activeCompliancePresentedId == id {
            mountedComplianceSheetId = id
        }
    }

    /// 统一收尾入口：在弹窗真正 dismiss 完毕（UIKit/AppKit completion 或 SwiftUI `onDismiss`）后调用，
    /// 一次性 resume 当前全部 waiters，并在下一轮主线程 tick 弹出队列中的下一个合规弹窗。
    public func completeActiveComplianceSheetDismiss(fallbackResult: Bool = false) {
        guard activeCompliancePresentedId != nil
            || !activeComplianceWaiters.isEmpty
            || pendingDismissOutcome != nil else {
            return
        }
        let outcome = pendingDismissOutcome ?? fallbackResult
        pendingDismissOutcome = nil
        activeCompliancePresentedId = nil
        mountedComplianceSheetId = nil
        if activeComplianceSheet != nil {
            activeComplianceSheet = nil
        }

        let waiters = activeComplianceWaiters
        activeComplianceWaiters.removeAll()
        for waiter in waiters {
            waiter.resume(returning: outcome)
        }

        if !pendingComplianceQueue.isEmpty {
            Task { @MainActor [weak self] in
                await Task.yield()
                self?.presentNextQueuedComplianceSheetIfIdle()
            }
        }
    }

    private func enqueuePassivePrivacyPolicyGateIfNeeded() {
        if case .privacyPolicy = activeComplianceSheet { return }
        if pendingComplianceQueue.contains(where: {
            if case .privacyPolicy = $0.sheet { return true }
            return false
        }) {
            return
        }
        let context = PrivacyPolicyGateContext(
            requiredVersion: ComplianceConstants.currentPrivacyPolicyVersion,
            isTriggeredByAction: false
        )
        presentOrEnqueueComplianceSheet(.privacyPolicy(context), waiter: nil)
    }

    private func presentOrEnqueueComplianceSheet(
        _ sheet: ActiveComplianceSheet,
        waiter: CheckedContinuation<Bool, Never>?
    ) {
        if activeComplianceSheet == nil && activeCompliancePresentedId == nil && pendingDismissOutcome == nil {
            pendingDismissOutcome = nil
            activeCompliancePresentedId = sheet.id
            mountedComplianceSheetId = nil
            if let waiter {
                activeComplianceWaiters.append(waiter)
            }
            activeComplianceSheet = sheet
        } else {
            pendingComplianceQueue.append(
                QueuedComplianceRequest(
                    sheet: sheet,
                    waiters: waiter.map { [$0] } ?? []
                )
            )
        }
    }

    private func presentNextQueuedComplianceSheetIfIdle() {
        guard activeComplianceSheet == nil,
              activeCompliancePresentedId == nil,
              pendingDismissOutcome == nil,
              !pendingComplianceQueue.isEmpty else {
            return
        }
        let next = pendingComplianceQueue.removeFirst()
        activeCompliancePresentedId = next.sheet.id
        mountedComplianceSheetId = nil
        activeComplianceWaiters = next.waiters
        activeComplianceSheet = next.sheet
    }

    private func beginDismissActiveComplianceSheet(result: Bool) {
        if activeComplianceSheet != nil {
            pendingDismissOutcome = result
            activeComplianceSheet = nil
            if mountedComplianceSheetId != activeCompliancePresentedId {
                completeActiveComplianceSheetDismiss(fallbackResult: result)
            }
            return
        }
        if pendingDismissOutcome != nil {
            // 正在等待上一轮 dismiss 动画结束，不覆盖已确定的结果。
            return
        }
        if !activeComplianceWaiters.isEmpty || activeCompliancePresentedId != nil {
            pendingDismissOutcome = result
            completeActiveComplianceSheetDismiss(fallbackResult: result)
        }
    }

    private func cancelQueuedComplianceSheets(where predicate: (ActiveComplianceSheet) -> Bool) {
        var remaining: [QueuedComplianceRequest] = []
        var cancelledWaiters: [CheckedContinuation<Bool, Never>] = []
        for entry in pendingComplianceQueue {
            if predicate(entry.sheet) {
                cancelledWaiters.append(contentsOf: entry.waiters)
            } else {
                remaining.append(entry)
            }
        }
        pendingComplianceQueue = remaining
        for waiter in cancelledWaiters {
            waiter.resume(returning: false)
        }
    }

    private func cancelAllComplianceSheets() {
        cancelQueuedComplianceSheets { _ in true }
        if activeComplianceSheet != nil {
            beginDismissActiveComplianceSheet(result: false)
        } else if !activeComplianceWaiters.isEmpty || activeCompliancePresentedId != nil {
            completeActiveComplianceSheetDismiss(fallbackResult: false)
        }
    }

    private func reloadComplianceConsent() async -> Bool {
        let revision = complianceConsentRevision
        guard let latest = try? await configStore.loadComplianceConsent() else { return false }
        if revision == complianceConsentRevision {
            complianceConsent = latest
        }
        return true
    }

    // 同意记录整条写回，更新必须串行，避免另一项同意覆盖刚撤回的授权。
    @discardableResult
    private func updateComplianceConsent(
        _ update: (inout ComplianceConsentRecord, Int64) -> Bool
    ) async throws -> Bool {
        if isSavingComplianceConsent {
            await withCheckedContinuation { complianceSaveWaiters.append($0) }
        } else {
            isSavingComplianceConsent = true
        }
        defer {
            if complianceSaveWaiters.isEmpty {
                isSavingComplianceConsent = false
            } else {
                complianceSaveWaiters.removeFirst().resume()
            }
        }

        var next = complianceConsent
        let now = Int64.nowUnixMilliseconds()
        guard update(&next, now) else { return false }
        next.updatedAt = now
        try await configStore.saveComplianceConsent(next)
        complianceConsentRevision += 1
        complianceConsent = next
        return true
    }

    public func acceptPrivacyPolicy() async {
        do {
            try await updateComplianceConsent { next, now in
                next.policyVersion = ComplianceConstants.currentPrivacyPolicyVersion
                next.privacyPolicyAcceptedAt = now
                next.privacyPolicyDeclinedAt = nil
                return true
            }
        } catch {
            showToast(errorMessage(error, fallback: "保存隐私政策同意状态失败，请重试"), tone: .error)
            resolvePrivacyPolicyGate(accepted: false)
            return
        }
        if !didBootstrapICloudSync {
            didBootstrapICloudSync = true
            let coordinator = syncCoordinator
            Task { @MainActor in
                await coordinator.bootstrap()
            }
        }
        resolvePrivacyPolicyGate(accepted: true)
    }

    public func declinePrivacyPolicy() async {
        await agentEngine.abortAllForConsentRevocation()

        if syncCoordinator.isEnabled {
            await syncCoordinator.disableSync()
        } else if syncCoordinator.snapshot.phase != .disabled {
            await syncCoordinator.disableSync(showToast: false)
        }

        do {
            try await updateComplianceConsent { next, now in
                next = Self.declinedPrivacyConsent(previous: next, now: now)
                return true
            }
            resolveDesktopCaptureConsent(accepted: false)
            onSensitiveStateCleared?(.desktopCaptureRevoked)
        } catch {
            showToast(errorMessage(error, fallback: "保存状态失败"), tone: .error)
        }
        resolvePrivacyPolicyGate(accepted: false)
    }

    public func grantAIConsent(origins: [String]) async {
        let canonicalOrigins = Self.uniqueCanonicalOrigins(origins)
        do {
            try await updateComplianceConsent { next, now in
                var mergedOrigins = next.aiConsentedOrigins.compactMap { LocalAIConfigStore.canonicalOrigin(for: $0) }
                var timestamps = next.aiConsentedOriginTimestamps ?? [:]
                for origin in canonicalOrigins {
                    if !mergedOrigins.contains(origin) {
                        mergedOrigins.append(origin)
                    }
                    timestamps[origin] = now
                }
                next.aiConsentVersion = ComplianceConstants.currentAIConsentVersion
                next.aiConsentGrantedAt = now
                next.aiConsentRevokedAt = nil
                next.aiConsentedOrigins = mergedOrigins
                next.aiConsentedOriginTimestamps = timestamps
                return true
            }
            resolveAIConsentPrompt(granted: true)
        } catch {
            showToast(errorMessage(error, fallback: "保存 AI 数据发送授权失败，请重试"), tone: .error)
            resolveAIConsentPrompt(granted: false)
        }
    }

    public func revokeAIConsent() async {
        onSensitiveStateCleared?(.all)
        await agentEngine.abortAllForConsentRevocation()

        do {
            try await updateComplianceConsent { next, now in
                next.aiConsentRevokedAt = now
                next.aiConsentGrantedAt = nil
                next.aiConsentedOrigins = []
                next.aiConsentedOriginTimestamps = [:]
                return true
            }
        } catch {
            showToast(errorMessage(error, fallback: "撤回授权失败，请重试"), tone: .error)
            return
        }
        resolveAIConsentPromptIfPending(granted: false)
        showToast("已撤回 AI 数据发送授权", tone: .info)
    }

    public func revokePrivacyPolicy() async {
        guard !isRevokingPrivacyPolicy else { return }
        isRevokingPrivacyPolicy = true
        defer { isRevokingPrivacyPolicy = false }
        resolveDesktopCaptureConsent(accepted: false)
        onSensitiveStateCleared?(.all)
        await agentEngine.abortAllForConsentRevocation()

        if syncCoordinator.isEnabled {
            await syncCoordinator.disableSync()
        } else if syncCoordinator.snapshot.phase != .disabled {
            await syncCoordinator.disableSync(showToast: false)
        }

        do {
            try await updateComplianceConsent { next, now in
                next = Self.declinedPrivacyConsent(previous: next, now: now)
                return true
            }
        } catch {
            showToast(errorMessage(error, fallback: "撤回同意失败，请重试"), tone: .error)
            return
        }
        cancelAllComplianceSheets()
        showToast("已撤回同意，已退回本机离线浏览模式", tone: .info)
    }

    private static func declinedPrivacyConsent(
        previous: ComplianceConsentRecord, now: Int64
    ) -> ComplianceConsentRecord {
        ComplianceConsentRecord(
            privacyPolicyDeclinedAt: now,
            aiConsentRevokedAt: previous.aiConsentGrantedAt != nil ? now : previous.aiConsentRevokedAt,
            desktopCaptureRevokedAt: previous.desktopCaptureConsentedAt != nil ? now : previous.desktopCaptureRevokedAt
        )
    }

    public func acceptSocialCollectNotice() async {
        _ = await reloadComplianceConsent()
        do {
            let accepted = try await updateComplianceConsent { next, now in
                guard next.isPrivacyPolicyAccepted else { return false }
                next.socialCollectNoticeVersion = ComplianceConstants.currentSocialCollectNoticeVersion
                next.socialCollectNoticeAcceptedAt = now
                return true
            }
            if !accepted {
                showToast("请先同意《隐私政策》与《用户须知》", tone: .info)
            }
            resolveSocialCollectNotice(accepted: accepted)
        } catch {
            showToast(errorMessage(error, fallback: "保存提示确认状态失败，请重试"), tone: .error)
            resolveSocialCollectNotice(accepted: false)
        }
    }

    public func acceptDesktopCaptureConsent() async {
        guard case .desktopCaptureConsent(let sheetID) = activeComplianceSheet else { return }
        do {
            let accepted = try await updateComplianceConsent { next, now in
                guard activeComplianceSheet?.id == sheetID, pendingDismissOutcome == nil,
                      !isRestoringBackup, !isRevokingPrivacyPolicy, !isRevokingDesktopCaptureConsent,
                      next.isPrivacyPolicyAccepted else { return false }
                next.desktopCaptureConsentVersion = ComplianceConstants.currentDesktopCaptureConsentVersion
                next.desktopCaptureConsentedAt = now
                next.desktopCaptureRevokedAt = nil
                return true
            }
            if activeComplianceSheet?.id == sheetID {
                resolveDesktopCaptureConsent(accepted: accepted && canUseDesktopCapture)
            }
        } catch {
            showToast(errorMessage(error, fallback: "保存桌面截屏授权失败，请重试"), tone: .error)
            if activeComplianceSheet?.id == sheetID {
                resolveDesktopCaptureConsent(accepted: false)
            }
        }
    }

    public func revokeDesktopCaptureConsent() async {
        guard !isRevokingDesktopCaptureConsent else { return }
        isRevokingDesktopCaptureConsent = true
        defer { isRevokingDesktopCaptureConsent = false }
        resolveDesktopCaptureConsent(accepted: false)
        onSensitiveStateCleared?(.desktopCaptureRevoked)

        do {
            try await updateComplianceConsent { next, now in
                next.desktopCaptureConsentVersion = nil
                next.desktopCaptureConsentedAt = nil
                next.desktopCaptureRevokedAt = now
                return true
            }
        } catch {
            showToast(errorMessage(error, fallback: "撤回桌面截屏授权失败，请重试"), tone: .error)
            return
        }
        onSensitiveStateCleared?(.desktopCaptureRevoked)
        showToast("已撤回桌面浮窗截屏授权，下次召唤桌宠时会重新请你确认", tone: .info)
    }

    private static func mergeAIConsentContext(
        _ existing: AIConsentPromptContext,
        missingOrigins: [String],
        endpoints: [AIConsentEndpointInfo]
    ) -> AIConsentPromptContext {
        var updated = existing
        var mergedOrigins = updated.missingOrigins
        for origin in missingOrigins where !mergedOrigins.contains(origin) {
            mergedOrigins.append(origin)
        }
        updated.missingOrigins = mergedOrigins
        updated.endpoints = mergeConsentEndpoints(updated.endpoints, endpoints)
        return updated
    }

    /// 统一合规执行包装器：遇到未同意隐私政策或未授权 AI Origin 时自动弹窗并在同意后最多续跑 1 次。
    /// 用户主动取消时抛出 `AppError.cancelled`（不弹错误红框）。
    public func withAIConsent<T>(
        targets: [ConnectionTestTarget]? = nil,
        operation: () async throws -> T
    ) async throws -> T {
        var privacyRetried = false
        var aiConsentRetried = false

        while true {
            do {
                try Task.checkCancellation()
                if let targets {
                    try await configStore.assertAIConsentAllowed(targets: targets)
                }
                return try await operation()
            } catch AppError.privacyPolicyRequired {
                guard !privacyRetried else { throw AppError.cancelled }
                privacyRetried = true
                let accepted = await requestPrivacyPolicyIfNeeded(triggeredByAction: true)
                guard accepted else { throw AppError.cancelled }
            } catch AppError.aiConsentRequired(let reason, let missingOrigins, let endpoints) {
                guard !aiConsentRetried else { throw AppError.cancelled }
                aiConsentRetried = true
                let granted = await requestAIConsentIfNeeded(
                    reason: reason,
                    missingOrigins: missingOrigins,
                    endpoints: endpoints
                )
                guard granted else { throw AppError.cancelled }
            }
        }
    }

    private static func uniqueCanonicalOrigins(_ origins: [String]) -> [String] {
        var result: [String] = []
        for raw in origins {
            let normalized = LocalAIConfigStore.canonicalOrigin(for: raw)
                ?? raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !normalized.isEmpty, !result.contains(normalized) else { continue }
            result.append(normalized)
        }
        return result
    }

    private static func mergeConsentEndpoints(
        _ existing: [AIConsentEndpointInfo],
        _ incoming: [AIConsentEndpointInfo]
    ) -> [AIConsentEndpointInfo] {
        var merged = existing
        for item in incoming {
            if let idx = merged.firstIndex(where: { $0.origin == item.origin }) {
                for role in item.roles where !merged[idx].roles.contains(role) {
                    merged[idx].roles.append(role)
                }
                for model in item.models where !merged[idx].models.contains(model) {
                    merged[idx].models.append(model)
                }
            } else {
                merged.append(item)
            }
        }
        return merged
    }

    // MARK: - Compliant AI Workflow Entry Points

    public func extractTargetMaterials(
        contactId: String,
        text: String,
        images: [Data],
        supplementaryNote: String?
    ) async throws -> ColdStartExtractionResult {
        try await withAIConsent(targets: images.isEmpty ? [.chat] : [.vision]) {
            try await aiService.extractTargetMaterials(
                contactId: contactId,
                text: text,
                images: images,
                supplementaryNote: supplementaryNote
            )
        }
    }

    public func parseChatPreview(
        contactId: String,
        rawText: String,
        images: [Data],
        source: ChatSource
    ) async throws -> (title: String?, messages: [ChatMessageRecord]) {
        try await withAIConsent(targets: images.isEmpty ? [.chat] : [.chat, .vision]) {
            try await aiService.parseChatPreview(
                contactId: contactId,
                rawText: rawText,
                images: images,
                source: source
            )
        }
    }

    public func commitImportedChat(
        contactId: String,
        title: String?,
        messages: [ChatMessageRecord],
        source: ChatSource,
        autoExtractMemory: Bool
    ) async throws -> ChatImportResult {
        if autoExtractMemory {
            return try await withAIConsent(targets: [.chat]) {
                try await aiService.commitImportedChat(
                    contactId: contactId,
                    title: title,
                    messages: messages,
                    source: source,
                    autoExtractMemory: true
                )
            }
        }
        return try await aiService.commitImportedChat(
            contactId: contactId,
            title: title,
            messages: messages,
            source: source,
            autoExtractMemory: false
        )
    }

    public func distillSelfStyle(
        rawText: String,
        images: [Data]
    ) async throws -> SelfStyleDistillResult {
        try await withAIConsent(targets: images.isEmpty ? [.chat] : [.vision]) {
            try await aiService.distillSelfStyle(rawText: rawText, images: images)
        }
    }

    public func distillSocialSnapshotForSelf(snapshotId: String) async throws -> SelfStyleDistillResult {
        try await withAIConsent {
            try await aiService.distillSocialSnapshotForSelf(snapshotId: snapshotId)
        }
    }

    public func distillSocialSnapshotForTarget(
        snapshotId: String,
        contactId: String,
        supplementaryNote: String?
    ) async throws -> ColdStartExtractionResult {
        try await withAIConsent {
            try await aiService.distillSocialSnapshotForTarget(
                snapshotId: snapshotId,
                contactId: contactId,
                supplementaryNote: supplementaryNote
            )
        }
    }

    // MARK: - Quick Cue

    public var activeQuickCueVersionIndex: Int? {
        guard let activeId = activeQuickCueVersionLocalId else {
            return quickCueVersions.isEmpty ? nil : quickCueVersions.count - 1
        }
        return quickCueVersions.firstIndex(where: { $0.localId == activeId })
    }

    public var activeQuickCueVersionEntry: QuickCueVersionEntry? {
        guard let idx = activeQuickCueVersionIndex, quickCueVersions.indices.contains(idx) else {
            return nil
        }
        return quickCueVersions[idx]
    }

    @discardableResult
    public func runQuickCue(request: QuickCueRequest, runToken: UUID = UUID()) async throws -> QuickCueResult {
        cancelQuickCueCoachRefinement()
        quickCueRefineError = nil
        quickCueRunToken = runToken
        isRunningQuickCue = true
        defer {
            if quickCueRunToken == runToken {
                isRunningQuickCue = false
            }
        }

        do {
            let policyOK = await requestPrivacyPolicyIfNeeded(triggeredByAction: true)
            guard policyOK, isCurrentQuickCueRun(runToken) else { throw AppError.cancelled }
            if needsAIKey {
                showQuickKeySheet = true
                throw AppError.aiNotConfigured("请先填写 API Key 后再试")
            }
            let targets: [ConnectionTestTarget] = request.imageDataList.isEmpty ? [.chat] : [.chat, .vision]
            let result = try await withAIConsent(targets: targets) {
                guard isCurrentQuickCueRun(runToken) else { throw AppError.cancelled }
                return try await aiService.runQuickCue(request)
            }
            guard isCurrentQuickCueRun(runToken) else { throw AppError.cancelled }
            setQuickCueResult(request: request, result: result)
            PlatformHaptics.success()
            return result
        } catch {
            guard isCurrentQuickCueRun(runToken) else { throw AppError.cancelled }
            throw error
        }
    }

    func isCurrentQuickCueRun(_ token: UUID) -> Bool {
        quickCueRunToken == token && !Task.isCancelled
    }

    public func adoptQuickCueFromDesktopPet(request: QuickCueRequest, result: QuickCueResult) {
        resetQuickCue()
        var textRequest = request
        textRequest.imageDataList = []
        setQuickCueResult(request: textRequest, result: result)
        pendingQuickCueMode = result.mode
        activeTab = .cue
    }

    private func setQuickCueResult(request: QuickCueRequest, result: QuickCueResult) {
        lastQuickCueRequest = request
        quickCueResult = result
        if result.mode == .coach {
            let rootLocalId = "qc_\(UUID().uuidString.lowercased().prefix(12))"
            let entry = QuickCueVersionEntry(
                localId: rootLocalId,
                rootLocalId: rootLocalId,
                parentLocalId: nil,
                version: 1,
                instruction: nil,
                result: result
            )
            quickCueVersions = [entry]
            activeQuickCueVersionLocalId = rootLocalId
        } else {
            quickCueVersions = []
            activeQuickCueVersionLocalId = nil
        }
    }

    public func selectQuickCueVersion(localId: String) {
        guard let entry = quickCueVersions.first(where: { $0.localId == localId }) else { return }
        activeQuickCueVersionLocalId = entry.localId
        quickCueResult = entry.result
        quickCueRefineError = nil
    }

    public func refineQuickCue(instruction rawInstruction: String) {
        let instruction = rawInstruction.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !instruction.isEmpty else { return }
        guard instruction.count <= CoachRefinementConstants.refinementInstructionMaxLength else {
            quickCueRefineError = "微调要求最多 \(CoachRefinementConstants.refinementInstructionMaxLength) 字，精简一下再试吧。"
            return
        }
        guard let parentEntry = activeQuickCueVersionEntry,
              case .coach(let parentCoach) = parentEntry.result.output else {
            return
        }
        let maxVersion = quickCueVersions.map(\.version).max() ?? 1
        guard maxVersion < CoachRefinementConstants.maxRefinementVersion else {
            quickCueRefineError = "已达到 \(CoachRefinementConstants.maxRefinementVersion) 版微调上限，可以带去「问问 SeeCue」继续深聊。"
            return
        }

        // 线性回溯祖先链构造 priorTurns（防止分支微调旁支污染）
        let byLocalId = Dictionary(uniqueKeysWithValues: quickCueVersions.map { ($0.localId, $0) })
        var ancestors: [QuickCueVersionEntry] = []
        var visited = Set<String>()
        var cursor: QuickCueVersionEntry? = parentEntry
        while let current = cursor, !visited.contains(current.localId) {
            visited.insert(current.localId)
            ancestors.append(current)
            if let pid = current.parentLocalId, pid != current.localId {
                cursor = byLocalId[pid]
            } else {
                cursor = nil
            }
        }
        let priorTurns: [QuickCueRefinementTurn] = ancestors
            .reversed()
            .compactMap { item in
                guard item.version >= 2,
                      let inst = item.instruction,
                      !inst.isEmpty else {
                    return nil
                }
                let summary: String?
                if case .coach(let c) = item.result.output {
                    summary = c.refinementSummary
                } else {
                    summary = nil
                }
                return QuickCueRefinementTurn(version: item.version, instruction: inst, summary: summary)
            }

        let rootEntry = byLocalId[parentEntry.rootLocalId] ?? ancestors.last ?? parentEntry
        let baseRequest = lastQuickCueRequest
        let request = QuickCueRequest(
            mode: .coach,
            inputContext: rootEntry.result.resolvedInputContext,
            userGoal: rootEntry.result.userGoal ?? baseRequest?.userGoal,
            relationshipStage: parentEntry.result.stageSnapshot,
            targetLabel: baseRequest?.targetLabel,
            imageDataList: [],
            refinement: QuickCueCoachRefinementInput(
                instruction: instruction,
                previousOutput: parentCoach,
                priorTurns: priorTurns
            )
        )

        quickCueRefineTask?.cancel()
        let runToken = UUID()
        quickCueRefineToken = runToken
        isRefiningQuickCue = true
        refiningQuickCueSummary = ContextAssembler.clipForBudget(instruction, maxLength: 16)
        quickCueRefineError = nil

        quickCueRefineTask = Task { @MainActor [weak self] in
            guard let self else { return }
            defer {
                if self.quickCueRefineToken == runToken {
                    self.isRefiningQuickCue = false
                    self.refiningQuickCueSummary = nil
                    self.quickCueRefineTask = nil
                    self.quickCueRefineToken = nil
                }
            }

            let policyOK = await self.requestPrivacyPolicyIfNeeded(triggeredByAction: true)
            guard policyOK, !Task.isCancelled, self.quickCueRefineToken == runToken else { return }
            if self.needsAIKey {
                self.showQuickKeySheet = true
                self.quickCueRefineError = "请先填写 API Key 后再试"
                return
            }

            do {
                let result = try await self.withAIConsent(targets: [.chat]) {
                    try await self.aiService.runQuickCue(request)
                }
                guard !Task.isCancelled, self.quickCueRefineToken == runToken else { return }
                let nextVersion = (self.quickCueVersions.map(\.version).max() ?? 1) + 1
                var fixedResult = result
                if case .coach(var coach) = fixedResult.output {
                    coach.refinement = CoachRefinementMeta(
                        rootSimulationId: parentEntry.rootLocalId,
                        parentSimulationId: parentEntry.localId,
                        instruction: instruction,
                        version: nextVersion
                    )
                    fixedResult.output = .coach(coach)
                }
                let newLocalId = "qc_\(UUID().uuidString.lowercased().prefix(12))"
                let newEntry = QuickCueVersionEntry(
                    localId: newLocalId,
                    rootLocalId: parentEntry.rootLocalId,
                    parentLocalId: parentEntry.localId,
                    version: nextVersion,
                    instruction: instruction,
                    result: fixedResult
                )
                self.quickCueVersions.append(newEntry)
                self.activeQuickCueVersionLocalId = newLocalId
                self.quickCueResult = fixedResult
                self.quickCueRefineError = nil
                self.quickCueRefineSuccessSeq += 1
                PlatformHaptics.success()
            } catch is CancellationError {
                return
            } catch let appError as AppError {
                if appError == .cancelled || appError.isComplianceCancelledOrRequired {
                    return
                }
                self.quickCueRefineError = appError.errorDescription
            } catch {
                self.quickCueRefineError = error.localizedDescription
            }
        }
    }

    public func resetQuickCue() {
        showSaveQuickCueSheet = false
        quickCueRunToken = nil
        isRunningQuickCue = false
        cancelQuickCueCoachRefinement()
        quickCueRefineError = nil
        quickCueResult = nil
        lastQuickCueRequest = nil
        quickCueVersions = []
        activeQuickCueVersionLocalId = nil
    }

    /// 保存速查结果并刷新联系人数据，供桌宠和主窗口共用。
    public func persistQuickCueToContact(
        contactId: String,
        request: QuickCueRequest,
        result: QuickCueResult,
        coachVersions: [QuickCueVersionEntry] = [],
        activeVersionLocalId: String? = nil
    ) async throws -> SimulationRecord {
        try Task.checkCancellation()
        let saved: SimulationRecord
        if result.mode == .coach, let latestVersion = coachVersions.last {
            let chainResult = try await repository.saveQuickCueVersionChain(
                contactId: contactId,
                entries: coachVersions,
                activeLocalId: activeVersionLocalId ?? latestVersion.localId
            )
            saved = chainResult.active
        } else {
            let savedContext: String
            if let parsed = result.parsedTranscript?.nilIfBlank {
                savedContext = result.resolvedInputContext.isEmpty ? parsed : result.resolvedInputContext
            } else {
                savedContext = result.resolvedInputContext.isEmpty ? request.inputContext : result.resolvedInputContext
            }

            let simRecord = SimulationRecord(
                contactId: contactId,
                mode: result.mode,
                stageSnapshot: result.stageSnapshot.rawValue,
                userGoal: result.userGoal ?? request.userGoal?.nilIfBlank,
                inputContext: savedContext,
                outputJson: result.output,
                createdAt: result.generatedAt
            )
            saved = try await repository.saveSimulation(simRecord)
        }
        contacts = (try? await repository.listContacts()) ?? contacts
        await loadContactBundle(contactId: contactId, force: true)
        return saved
    }

    func attributeQuickCue(
        toContactId contactId: String,
        snapshot: QuickCueArchiveSnapshot
    ) async throws {
        let saved = try await persistQuickCueToContact(
            contactId: contactId,
            request: snapshot.request,
            result: snapshot.result,
            coachVersions: snapshot.coachVersions,
            activeVersionLocalId: snapshot.activeVersionLocalId
        )
        if quickCueArchiveSnapshot?.id == snapshot.id {
            resetQuickCue()
            openSimulation(saved, for: contactId)
        }

        let nickname = contacts.first(where: { $0.id == contactId })?.nickname ?? "TA"
        PlatformHaptics.success()
        showToast("已保存到「\(nickname)」的军师记录", tone: .success)
    }

    // MARK: - Contact Simulations

    public func isRefiningContactCoach(_ contactId: String) -> Bool {
        refiningContactIds.contains(contactId)
    }

    public func cancelQuickCueCoachRefinement() {
        quickCueRefineTask?.cancel()
        quickCueRefineTask = nil
        quickCueRefineToken = nil
        isRefiningQuickCue = false
        refiningQuickCueSummary = nil
    }

    public func cancelContactCoachRefinement(contactId: String) {
        contactRefineTasks[contactId]?.cancel()
        contactRefineTasks.removeValue(forKey: contactId)
        contactRefineTokens.removeValue(forKey: contactId)
        refiningContactIds.remove(contactId)
        refiningContactSummaryById.removeValue(forKey: contactId)
    }

    private func cancelAllRefinementTasks() {
        quickCueRefineTask?.cancel()
        quickCueRefineTask = nil
        quickCueRefineToken = nil
        isRefiningQuickCue = false
        refiningQuickCueSummary = nil
        quickCueRefineError = nil
        for task in contactRefineTasks.values {
            task.cancel()
        }
        contactRefineTasks.removeAll()
        contactRefineTokens.removeAll()
        refiningContactIds.removeAll()
        refiningContactSummaryById.removeAll()
        contactRefineErrorById.removeAll()
    }

    public func refineContactCoach(
        contactId: String,
        parentSimulationId: String,
        instruction rawInstruction: String
    ) {
        let instruction = rawInstruction.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !instruction.isEmpty else { return }
        guard instruction.count <= CoachRefinementConstants.refinementInstructionMaxLength else {
            contactRefineErrorById[contactId] = "微调要求最多 \(CoachRefinementConstants.refinementInstructionMaxLength) 字，精简一下再试吧。"
            return
        }

        contactRefineTasks[contactId]?.cancel()
        let runToken = UUID()
        contactRefineTokens[contactId] = runToken
        refiningContactIds.insert(contactId)
        refiningContactSummaryById[contactId] = ContextAssembler.clipForBudget(instruction, maxLength: 16)
        contactRefineErrorById.removeValue(forKey: contactId)

        let request = ContactSimulationRequest(
            contactId: contactId,
            mode: .coach,
            inputContext: "",
            refinement: ContactCoachRefinementInput(
                parentSimulationId: parentSimulationId,
                instruction: instruction
            )
        )

        contactRefineTasks[contactId] = Task { @MainActor [weak self] in
            guard let self else { return }
            defer {
                if self.contactRefineTokens[contactId] == runToken {
                    self.refiningContactIds.remove(contactId)
                    self.refiningContactSummaryById.removeValue(forKey: contactId)
                    self.contactRefineTasks.removeValue(forKey: contactId)
                    self.contactRefineTokens.removeValue(forKey: contactId)
                }
            }

            let policyOK = await self.requestPrivacyPolicyIfNeeded(triggeredByAction: true)
            guard policyOK, !Task.isCancelled, self.contactRefineTokens[contactId] == runToken else { return }
            if self.needsAIKey {
                self.showQuickKeySheet = true
                self.contactRefineErrorById[contactId] = "请先填写 API Key 后再试"
                return
            }

            do {
                let saved = try await self.withAIConsent(targets: [.chat]) {
                    try await self.aiService.runContactSimulation(request)
                }
                guard !Task.isCancelled, self.contactRefineTokens[contactId] == runToken else { return }
                // 静默写回对应 contact 的 bundle，若用户已切走则不抢夺前台视图
                if var bundle = self.activeBundles[contactId] {
                    bundle.simulations.removeAll { $0.id == saved.id }
                    bundle.simulations.insert(saved, at: 0)
                    self.activeBundles[contactId] = bundle
                }
                if self.selectedContactId == contactId {
                    self.activeSimulationByContact[contactId] = saved
                    self.contactRefineSuccessSeqById[contactId, default: 0] += 1
                    PlatformHaptics.success()
                }
                await self.loadContactBundle(contactId: contactId, force: true)
            } catch is CancellationError {
                return
            } catch let appError as AppError {
                if appError == .cancelled || appError.isComplianceCancelledOrRequired {
                    return
                }
                self.contactRefineErrorById[contactId] = appError.errorDescription
            } catch {
                self.contactRefineErrorById[contactId] = error.localizedDescription
            }
        }
    }

    @discardableResult
    public func runContactSimulation(request: ContactSimulationRequest) async throws -> SimulationRecord {
        let policyOK = await requestPrivacyPolicyIfNeeded(triggeredByAction: true)
        guard policyOK else { throw AppError.cancelled }
        if needsAIKey {
            showQuickKeySheet = true
            throw AppError.aiNotConfigured("请先填写 API Key 后再试")
        }
        let contactId = request.contactId
        cancelContactCoachRefinement(contactId: contactId)
        contactRefineErrorById.removeValue(forKey: contactId)
        runningContactSimIds.insert(contactId)
        defer { runningContactSimIds.remove(contactId) }

        let targets: [ConnectionTestTarget] = request.imageDataList.isEmpty ? [.chat] : [.chat, .vision]
        let saved = try await withAIConsent(targets: targets) {
            try await aiService.runContactSimulation(request)
        }
        activeSimulationByContact[contactId] = saved
        if var bundle = activeBundles[contactId] {
            bundle.simulations.removeAll { $0.id == saved.id }
            bundle.simulations.insert(saved, at: 0)
            activeBundles[contactId] = bundle
        }
        await loadContactBundle(contactId: contactId, force: true)
        PlatformHaptics.success()
        return saved
    }

    public func selectSimulation(_ record: SimulationRecord, for contactId: String) {
        activeSimulationByContact[contactId] = record
    }

    public func submitSimulationFeedback(
        simulationId: String,
        contactId: String,
        optionIdx: Int?,
        feedback: SimulationFeedback?,
        note: String?
    ) async {
        do {
            let updated = try await repository.updateSimulationFeedback(
                id: simulationId,
                selectedOptionIdx: optionIdx,
                feedback: feedback,
                note: note
            )
            if var bundle = activeBundles[contactId],
               let idx = bundle.simulations.firstIndex(where: { $0.id == simulationId }) {
                bundle.simulations[idx] = updated
                activeBundles[contactId] = bundle
            }
            if activeSimulationByContact[contactId]?.id == simulationId {
                activeSimulationByContact[contactId] = updated
            }
            PlatformHaptics.selection()
            if let feedback {
                showToast("已记下反馈：\(feedback.displayName)", tone: .success)
            }
        } catch {
            showToast(errorMessage(error, fallback: "反馈没存上，稍后再试"), tone: .error)
        }
    }

    // MARK: - Self Profile & Style Samples

    public func saveSelfProfile(_ profile: SelfProfileRecord, markCustomized: Bool = true) async throws {
        var mutable = profile
        mutable.updatedAt = .nowUnixMilliseconds()
        let saved = try await repository.saveSelfProfile(mutable)
        selfProfile = saved
        if markCustomized {
            hasMarkedSelfProfileCustomized = true
            try? await repository.saveAppSetting(key: Self.selfProfileCustomizedKey, valueJSON: "true")
        }
        PlatformHaptics.success()
        showToast("已保存你的说话风格", tone: .success)
    }

    public func markSelfProfileCustomized() async {
        hasMarkedSelfProfileCustomized = true
        try? await repository.saveAppSetting(key: Self.selfProfileCustomizedKey, valueJSON: "true")
    }

    public func addStyleSample(_ sample: StyleSampleRecord) async throws {
        let created = try await repository.createStyleSample(sample)
        styleSamples.insert(created, at: 0)
        PlatformHaptics.success()
    }

    public func deleteStyleSample(id: String) async {
        do {
            try await repository.deleteStyleSample(id: id)
            styleSamples.removeAll { $0.id == id }
            showToast("已移除这条语料", tone: .info)
        } catch {
            showToast(errorMessage(error, fallback: "移除语料失败"), tone: .error)
        }
    }

    /// 原子合入自我风格融合结果，并在 5 秒 Toast 中提供「撤销」一键恢复旧画像与删除新增语料。
    public func applySelfStyleMerge(
        updatedProfile: SelfProfileRecord,
        newSamples: [StyleSampleRecord],
        snapshotId: String?,
        summary: SocialSnapshotSummary?
    ) async throws {
        let previousProfile = self.selfProfile
        let addedSampleIds = newSamples.map(\.id)

        let savedProfile = try await repository.mergeSelfStyleSnapshot(
            profile: updatedProfile,
            newSamples: newSamples,
            snapshotId: snapshotId,
            summary: summary
        )
        self.selfProfile = savedProfile
        self.hasMarkedSelfProfileCustomized = true
        self.selfProfileExternalSyncToken += 1
        try? await repository.saveAppSetting(key: Self.selfProfileCustomizedKey, valueJSON: "true")
        self.styleSamples = (try? await repository.fetchStyleSamples(profileId: savedProfile.id)) ?? styleSamples
        self.selfSnapshots = (try? await repository.listSocialSnapshots(ownerType: .selfProfile, ownerId: savedProfile.id)) ?? selfSnapshots

        PlatformHaptics.success()
        showToast(
            "已融合到你的风格档案",
            tone: .success,
            undoTitle: "撤销",
            onUndo: { [weak self] in
                guard let self else { return }
                Task { @MainActor in
                    do {
                        let restored = try await self.repository.saveSelfProfile(previousProfile)
                        for sampleId in addedSampleIds {
                            try? await self.repository.deleteStyleSample(id: sampleId)
                        }
                        self.selfProfile = restored
                        self.selfProfileExternalSyncToken += 1
                        self.styleSamples = (try? await self.repository.fetchStyleSamples(profileId: restored.id)) ?? []
                        self.selfSnapshots = (try? await self.repository.listSocialSnapshots(ownerType: .selfProfile, ownerId: restored.id)) ?? self.selfSnapshots
                        self.showToast("已撤销本次风格融合", tone: .info)
                    } catch {
                        self.showToast(self.errorMessage(error, fallback: "撤销失败，请手动核对"), tone: .error)
                    }
                }
            }
        )
    }

    // MARK: - Traits & Proposals

    public func updateTraitStatus(contactId: String, traitId: String, status: TraitStatus) async {
        do {
            let nextConfidence: ConfidenceLevel? = status == .verified ? .high : nil
            let updated = try await repository.updateTraitStatus(
                id: traitId,
                status: status,
                confidence: nextConfidence
            )
            if var bundle = activeBundles[contactId],
               let idx = bundle.traits.firstIndex(where: { $0.id == traitId }) {
                bundle.traits[idx] = updated
                activeBundles[contactId] = bundle
            }
            await refreshContactSummary(contactId: contactId)
            PlatformHaptics.selection()
        } catch {
            showToast(errorMessage(error, fallback: "更新印象状态失败"), tone: .error)
        }
    }

    public func addManualTrait(
        contactId: String,
        category: TraitCategory,
        key: String,
        value: String,
        evidence: String?
    ) async throws {
        let trimmedKey = key.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedVal = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedKey.isEmpty, !trimmedVal.isEmpty else {
            throw AppError.invalidInput("请填写印象关键词和具体描述")
        }
        let trait = ContactTraitRecord(
            contactId: contactId,
            category: category,
            traitKey: trimmedKey,
            traitValue: trimmedVal,
            sourceType: .userManual,
            confidence: .high,
            status: .verified,
            evidenceRef: evidence?.nilIfBlank
        )
        _ = try await repository.upsertTrait(trait)
        await loadContactBundle(contactId: contactId, force: true)
        PlatformHaptics.success()
        showToast("已记下这条印象", tone: .success)
    }

    public func deleteTrait(contactId: String, traitId: String) async {
        do {
            try await repository.deleteTrait(id: traitId)
            if var bundle = activeBundles[contactId] {
                bundle.traits.removeAll { $0.id == traitId }
                activeBundles[contactId] = bundle
            }
            await refreshContactSummary(contactId: contactId)
            showToast("已删除这条印象", tone: .info)
        } catch {
            showToast(errorMessage(error, fallback: "删除印象失败"), tone: .error)
        }
    }

    public func acceptProposal(contactId: String, proposalId: String) async {
        do {
            _ = try await repository.acceptProposal(id: proposalId)
            await loadContactBundle(contactId: contactId, force: true)
            PlatformHaptics.success()
            showToast("已采纳到 TA 的印象", tone: .success)
        } catch {
            showToast(errorMessage(error, fallback: "采纳提案失败"), tone: .error)
        }
    }

    public func rejectProposal(contactId: String, proposalId: String) async {
        do {
            try await repository.rejectProposal(id: proposalId)
            await loadContactBundle(contactId: contactId, force: true)
            showToast("已忽略这条提案", tone: .info)
        } catch {
            showToast(errorMessage(error, fallback: "忽略提案失败"), tone: .error)
        }
    }

    // MARK: - Memory Facts, Lessons & Sessions

    public func deleteMemoryFact(contactId: String, factId: String) async {
        do {
            try await repository.deleteMemoryFact(id: factId)
            if var bundle = activeBundles[contactId] {
                bundle.facts.removeAll { $0.id == factId }
                activeBundles[contactId] = bundle
            }
            await refreshContactSummary(contactId: contactId)
            showToast("已删除这条记忆", tone: .info)
        } catch {
            showToast(errorMessage(error, fallback: "删除记忆失败"), tone: .error)
        }
    }

    public func saveLessonFromPostmortem(contactId: String, suggested: SuggestedLesson) async {
        do {
            let lesson = EpisodicLessonRecord(
                contactId: contactId,
                polarity: suggested.polarity,
                scenarioTag: suggested.scenarioTag,
                triggerAction: suggested.triggerAction,
                targetReaction: suggested.targetReaction,
                actionableRule: suggested.actionableRule
            )
            let saved = try await repository.upsertEpisodicLesson(lesson)
            if var bundle = activeBundles[contactId] {
                if !bundle.lessons.contains(where: { $0.id == saved.id }) {
                    bundle.lessons.insert(saved, at: 0)
                }
                activeBundles[contactId] = bundle
            }
            PlatformHaptics.success()
            showToast("已记住这条经验", tone: .success)
        } catch {
            showToast(errorMessage(error, fallback: "没记住这条经验，稍后再试"), tone: .error)
        }
    }

    public func deleteEpisodicLesson(contactId: String, lessonId: String) async {
        do {
            try await repository.deleteEpisodicLesson(id: lessonId)
            if var bundle = activeBundles[contactId] {
                bundle.lessons.removeAll { $0.id == lessonId }
                activeBundles[contactId] = bundle
            }
            showToast("已撤回这条经验", tone: .info)
        } catch {
            showToast(errorMessage(error, fallback: "撤回经验失败"), tone: .error)
        }
    }

    public func deleteChatSession(contactId: String, sessionId: String) async {
        do {
            try await repository.deleteChatSession(id: sessionId)
            if var bundle = activeBundles[contactId] {
                bundle.sessions.removeAll { $0.id == sessionId }
                activeBundles[contactId] = bundle
            }
            await refreshContactSummary(contactId: contactId)
            showToast("已删除对话记录", tone: .info)
        } catch {
            showToast(errorMessage(error, fallback: "删除对话记录失败"), tone: .error)
        }
    }

    // MARK: - Settings & AI Connection

    public func saveAISettings(
        config: AIConfiguration,
        deepseekKey: String?,
        visionKey: String?,
        clearDeepseekKey: Bool = false,
        clearVisionKey: Bool = false
    ) async throws {
        let oldMainURL = aiConfig.baseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? LocalAIConfigStore.defaultBaseURL
            : aiConfig.baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let newMainURL = config.baseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? LocalAIConfigStore.defaultBaseURL
            : config.baseURL.trimmingCharacters(in: .whitespacesAndNewlines)

        let trimmedDeepseek = deepseekKey?.trimmingCharacters(in: .whitespacesAndNewlines)
        let willClearDeepseek = clearDeepseekKey || (trimmedDeepseek != nil && trimmedDeepseek!.isEmpty)
        let hasNewDeepseek = !(trimmedDeepseek ?? "").isEmpty

        if !LocalAIConfigStore.isSameOriginURL(oldMainURL, newMainURL)
            && !hasNewDeepseek
            && !willClearDeepseek {
            let hasExistingDeepseekKey = (try? await secretStore.hasSecret(for: .deepseekApiKey)) == true
            if hasExistingDeepseekKey {
                throw AppError.invalidInput("更换主服务域名时，请重新输入新服务的 API Key 或先清除旧 API Key，防止发往第三方")
            }
        }

        let oldVisionRaw = aiConfig.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let newVisionRaw = config.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let oldEffectiveVisionURL = oldVisionRaw.isEmpty ? oldMainURL : oldVisionRaw
        let newEffectiveVisionURL = newVisionRaw.isEmpty ? newMainURL : newVisionRaw

        let trimmedVision = visionKey?.trimmingCharacters(in: .whitespacesAndNewlines)
        let willClearVision = clearVisionKey || (trimmedVision != nil && trimmedVision!.isEmpty)
        let hasNewVision = !(trimmedVision ?? "").isEmpty

        if !LocalAIConfigStore.isSameOriginURL(oldEffectiveVisionURL, newEffectiveVisionURL)
            && !hasNewVision
            && !willClearVision {
            let hasExistingVisionKey = (try? await secretStore.hasSecret(for: .visionApiKey)) == true
            if hasExistingVisionKey {
                throw AppError.invalidInput("更换看图服务域名时，请重新输入新服务的看图 API Key 或先清除旧 API Key，防止发往第三方")
            }
        }

        if clearDeepseekKey {
            try await secretStore.deleteSecret(for: .deepseekApiKey)
        } else if let trimmedDeepseek {
            if trimmedDeepseek.isEmpty {
                try await secretStore.deleteSecret(for: .deepseekApiKey)
            } else {
                try await secretStore.saveSecret(trimmedDeepseek, for: .deepseekApiKey)
            }
        }

        if clearVisionKey {
            try await secretStore.deleteSecret(for: .visionApiKey)
        } else if let trimmedVision {
            if trimmedVision.isEmpty {
                try await secretStore.deleteSecret(for: .visionApiKey)
            } else {
                try await secretStore.saveSecret(trimmedVision, for: .visionApiKey)
            }
        }

        try await configStore.saveConfiguration(config)
        aiConfig = config
        aiStatus = try await configStore.computeRuntimeStatus()
        PlatformHaptics.success()
        showToast("已保存 AI 连接设置", tone: .success)
    }

    public func deleteAISecret(for key: SecretKey) async throws {
        try await secretStore.deleteSecret(for: key)
        aiStatus = try await configStore.computeRuntimeStatus()
        PlatformHaptics.selection()
        showToast(key == .deepseekApiKey ? "已清除主 API Key" : "已清除看图 API Key", tone: .info)
    }

    public func testAIConnection(target: ConnectionTestTarget) async throws -> ConnectionTestResult {
        let policyOK = await requestPrivacyPolicyIfNeeded(triggeredByAction: true)
        guard policyOK else {
            return ConnectionTestResult(
                ok: false,
                latencyMs: 0,
                model: "",
                message: "请先同意《隐私政策》与《用户须知》后再测试连接。",
                errorCode: "privacy_policy_required"
            )
        }
        return try await aiService.testConnection(target: target)
    }

    public func setTheme(_ pref: ThemePreference) async {
        themePreference = pref
        do {
            try await configStore.saveThemePreference(pref)
        } catch {
            showToast(errorMessage(error, fallback: "外观偏好保存失败"), tone: .error)
        }
    }

    public func saveDeepDivePolicy(_ policy: SocialDeepDivePolicy) async {
        deepDivePolicy = policy
        do {
            try await configStore.saveDeepDivePolicy(policy)
            PlatformHaptics.success()
            showToast("已保存主页读取策略", tone: .success)
        } catch {
            showToast(errorMessage(error, fallback: "保存策略失败"), tone: .error)
        }
    }

    // MARK: - Incoming File Import (.newmeet / .seecue)

    public func handleIncomingFileURL(_ url: URL) {
        guard url.isFileURL else { return }
        let ext = url.pathExtension.lowercased()
        guard ext == "newmeet" || ext == "seecue" else {
            showToast("暂不支持该文件格式，请选择 .seecue 或 .newmeet 备份包", tone: .warning)
            return
        }
        pendingImportBackupURL = url
        activeTab = .settings
    }

    // MARK: - Toast HUD

    public func showToast(
        _ text: String,
        tone: ToastTone = .info,
        undoTitle: String? = nil,
        onUndo: (() -> Void)? = nil
    ) {
        toastDismissTask?.cancel()
        toastUndoHandler = onUndo
        let message = GlassToastMessage(text: text, tone: tone, undoTitle: undoTitle)
        withAnimation(.snappy(duration: 0.26)) {
            toast = message
        }
        let duration: Duration = onUndo != nil ? .seconds(5) : .seconds(2.8)
        toastDismissTask = Task { @MainActor [weak self] in
            try? await Task.sleep(for: duration)
            guard !Task.isCancelled else { return }
            if self?.toast?.id == message.id {
                self?.dismissToast()
            }
        }
    }

    public func dismissToast() {
        toastDismissTask?.cancel()
        toastDismissTask = nil
        withAnimation(.snappy(duration: 0.22)) {
            toast = nil
            toastUndoHandler = nil
        }
    }

    // MARK: - External AI Memory Import

    public func parseAIMemoryImport(
        rawText: String,
        allowAIFallback: Bool
    ) async throws -> AIMemoryImportParseResult {
        let preprocessed = try AIMemoryImportParser.preprocessRawInput(rawText)

        // 先尝试 Layer 1 本地零成本解析
        do {
            return try AIMemoryImportParser.parseLocalJSON(
                rawText: preprocessed,
                existingContacts: contacts
            )
        } catch let error as AIMemoryImportError {
            // 若已命中结构化 JSON 但无有效内容，直接抛出，禁止触发 Layer 2
            if error != .noStructuredJSON {
                throw error
            }
        }

        // 未命中标准 JSON 时，检查是否允许 Layer 2 AI 兜底
        guard allowAIFallback else {
            throw AIMemoryImportError.noStructuredJSON
        }
        guard !needsAIKey else {
            throw AIMemoryImportError.aiFallbackRequiresKey
        }

        let prepared = AIMemoryImportParser.prepareFallbackText(preprocessed)
        let extractedJSON: String
        do {
            extractedJSON = try await withAIConsent(targets: [.chat]) {
                try await self.aiService.extractAIMemoryImport(rawText: prepared.text)
            }
        } catch AppError.cancelled {
            throw AppError.cancelled
        } catch is CancellationError {
            throw AppError.cancelled
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw AppError.cancelled
        } catch AppError.aiNotConfigured {
            throw AIMemoryImportError.aiFallbackRequiresKey
        } catch let importErr as AIMemoryImportError {
            throw importErr
        } catch {
            throw AIMemoryImportError.aiFallbackFailed(errorMessage(error, fallback: "请稍后重试。"))
        }

        return try AIMemoryImportParser.normalizeFallbackJSON(
            jsonString: extractedJSON,
            truncated: prepared.truncated,
            existingContacts: contacts
        )
    }

    public func applyAIMemoryImport(_ request: AIMemoryImportApplyRequest) async throws -> AIMemoryImportApplyResult {
        guard await backupService.tryBeginMaintenance() else {
            throw AppError.backupImportFailed("当前正在进行备份或恢复操作，请完成后再导入记忆。")
        }

        let result: AIMemoryImportApplyResult
        do {
            result = try await repository.applyAIMemoryImport(request)
        } catch {
            await backupService.endMaintenance()
            throw error
        }
        await backupService.endMaintenance()

        // 定向刷新状态（不调用 reloadAfterBackupRestore()，避免清空导航栈）
        if result.selfProfileUpdated || result.addedStyleSamplesCount > 0 {
            if let refreshedProfile = try? await repository.fetchSelfProfile() {
                selfProfile = refreshedProfile
            }
            if let refreshedSamples = try? await repository.fetchStyleSamples(profileId: selfProfile.id) {
                styleSamples = refreshedSamples
            }
            hasMarkedSelfProfileCustomized = true
            selfProfileExternalSyncToken += 1
        }

        if let refreshedContacts = try? await repository.listContacts() {
            contacts = refreshedContacts
        }

        for contactId in result.affectedContactIds where activeBundles[contactId] != nil {
            await loadContactBundle(contactId: contactId, force: true)
        }

        return result
    }

    // MARK: - Helpers

    private func contactNavigationPathContains(contactId: String) -> Bool {
        contactNavigationPathContains { $0 == contactId }
    }

    private func contactNavigationPathContains(where predicate: (String) -> Bool) -> Bool {
        contactNavigationPath.contains { route in
            switch route {
            case .overview(let cid), .workspace(let cid, _, _):
                return predicate(cid)
            }
        }
    }

    private func refreshContactSummary(contactId: String) async {
        if let updated = try? await repository.listContacts() {
            contacts = updated
        } else if let bundle = activeBundles[contactId],
                  let idx = contacts.firstIndex(where: { $0.id == contactId }) {
            contacts[idx].pendingProposalsCount = bundle.proposals.filter { $0.status == .pending }.count
            contacts[idx].verifiedTraitsCount = bundle.traits.filter { $0.status == .verified }.count
            contacts[idx].hypothesisTraitsCount = bundle.traits.filter { $0.status == .hypothesis }.count
            contacts[idx].factsCount = bundle.facts.filter { $0.isActive }.count
            contacts[idx].sessionsCount = bundle.sessions.count
        }
    }

    private func errorMessage(_ error: Error, fallback: String) -> String {
        if let appError = error as? AppError, let description = appError.errorDescription {
            return description
        }
        let desc = error.localizedDescription.trimmingCharacters(in: .whitespacesAndNewlines)
        return desc.isEmpty ? fallback : desc
    }
}

private extension String {
    var nilIfBlank: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
