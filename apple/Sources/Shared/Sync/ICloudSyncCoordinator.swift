import CloudKit
import Foundation
import Network
import Observation

/// Apple 双端（iOS 26 / macOS 26）iCloud 云同步总协调器。
/// 负责权限探针、网络监听、账号变更、防抖推送、前后台联动、备份恢复协同与 UI 状态快照输出。
@Observable
@MainActor
public final class ICloudSyncCoordinator {
    // MARK: - Public Observable State

    public private(set) var snapshot: ICloudSyncSnapshot = .disabled
    public private(set) var isEnabled: Bool = false
    public private(set) var syncMediaEnabled: Bool = true
    public private(set) var capabilityStatus: CloudKitCapabilityStatus = .unavailable(.missingEntitlement)

    // MARK: - Integration Hooks (wired in AppStore / App lifecycle)

    public var onApplySummary: ((ICloudSyncApplySummary) async -> Void)?
    public var isConversationBusy: ((String) -> Bool)?
    public var hasAnyBusyConversation: (() -> Bool)?
    public var onToast: ((String, ToastTone) -> Void)?

    // MARK: - Dependencies

    public let database: SQLiteDatabase
    public let appPaths: AppPaths
    public let store: ICloudSyncStore
    public let engine: ICloudSyncEngineAdapter
    private weak var backupService: LocalBackupService?

    // MARK: - Internal State

    private var hasBootstrapped = false
    private var isSyncInFlight = false
    private var isCheckingAccount = false
    private var isOffline = false
    private var isPausedForRestore = false
    private var hasVerifiedCurrentAccount = false
    private var lastSyncedAt: Date?
    private var lastFetchedAt: Date?
    private var lastFailure: ICloudSyncFailure?
    private var currentRunFailure: ICloudSyncFailure?
    private var pendingCount = 0
    private var bufferedInboundCount = 0

    private final class TeardownBox: @unchecked Sendable {
        private let lock = NSLock()
        var pathMonitor: NWPathMonitor?
        var accountChangedObserver: NSObjectProtocol?
        var debounceTask: Task<Void, Never>?
        var maxWaitTask: Task<Void, Never>?

        func withLock<T>(_ body: (TeardownBox) -> T) -> T {
            lock.lock()
            defer { lock.unlock() }
            return body(self)
        }

        func cancelAll() {
            lock.lock()
            let monitor = pathMonitor
            let observer = accountChangedObserver
            let dTask = debounceTask
            let mTask = maxWaitTask
            pathMonitor = nil
            accountChangedObserver = nil
            debounceTask = nil
            maxWaitTask = nil
            lock.unlock()

            monitor?.cancel()
            if let observer {
                NotificationCenter.default.removeObserver(observer)
            }
            dTask?.cancel()
            mTask?.cancel()
        }
    }

    @ObservationIgnored private let teardown = TeardownBox()
    @ObservationIgnored private let pathQueue = DispatchQueue(label: "cn.neo7.seecue.icloud.network")
    @ObservationIgnored private var debounceFirstDirtyAt: Date?

    private var beforeRestoreHookId: UUID?
    private var afterRestoreResultHookId: UUID?

    private static let debounceIntervalSeconds: TimeInterval = 1.5
    private static let maxWaitIntervalSeconds: TimeInterval = 5.0
    private static let foregroundFetchCooldownSeconds: TimeInterval = 10.0

    public init(
        database: SQLiteDatabase,
        appPaths: AppPaths,
        backupService: LocalBackupService? = nil,
        containerIdentifier: String = ICloudSyncConstants.containerIdentifier
    ) {
        self.database = database
        self.appPaths = appPaths
        self.backupService = backupService
        self.capabilityStatus = CloudKitCapabilityProbe.check(containerIdentifier: containerIdentifier)
        self.store = ICloudSyncStore(database: database, appPaths: appPaths)
        self.engine = ICloudSyncEngineAdapter(
            store: self.store,
            appPaths: appPaths,
            containerIdentifier: containerIdentifier
        )
    }

    deinit {
        teardown.cancelAll()
    }

    // MARK: - Bootstrap & Lifecycle

    public func bootstrap() async {
        guard !hasBootstrapped else { return }
        hasBootstrapped = true

        // 1. 静态权限探针（未通过前绝不触碰 CKContainer）
        capabilityStatus = CloudKitCapabilityProbe.check()

        // 2. 读取持久化开关与时间戳
        isEnabled = (try? await store.loadBoolState(key: ICloudSyncConstants.StateKey.syncEnabled, default: false)) ?? false
        syncMediaEnabled = (try? await store.loadBoolState(key: ICloudSyncConstants.StateKey.syncMediaEnabled, default: true)) ?? true
        if let syncedMs = try? await store.loadInt64State(key: ICloudSyncConstants.StateKey.lastSyncedAtMs) {
            lastSyncedAt = syncedMs.unixMillisecondsDate
        }
        if let fetchedMs = try? await store.loadInt64State(key: ICloudSyncConstants.StateKey.lastFetchedAtMs) {
            lastFetchedAt = fetchedMs.unixMillisecondsDate
        }

        await refreshCounts()

        // 3. 绑定适配器回调与数据库本地变更监听
        await engine.setSyncMediaEnabled(syncMediaEnabled)
        await engine.setCallbacks(
            onEvent: { [weak self] event in
                await self?.handleEngineEvent(event)
            },
            filterBusyConversations: { [weak self] candidateIds in
                await self?.filterBusyConversationIds(candidateIds) ?? []
            }
        )

        await database.setLocalMutationObserver { [weak self] in
            Task { @MainActor [weak self] in
                self?.handleLocalDatabaseMutation()
            }
        }

        // 4. 绑定备份恢复钩子
        if let backupService {
            beforeRestoreHookId = backupService.addBeforeRestoreHook { [weak self] in
                await self?.prepareForBackupRestore()
            }
            afterRestoreResultHookId = backupService.addAfterRestoreResultHook { [weak self] succeeded in
                await self?.finishBackupRestore(succeeded: succeeded)
            }
        }

        // 5. 启动网络监听
        startNetworkMonitor()

        // 6. 仅当权限可用时监听 CKAccountChanged
        guard case .available = capabilityStatus else {
            if isEnabled, case .unavailable(let reason) = capabilityStatus {
                publishSnapshot(phase: .unavailable(.capabilityUnavailable(reason)))
            } else {
                publishSnapshot(phase: .disabled)
            }
            return
        }

        let observer = NotificationCenter.default.addObserver(
            forName: .CKAccountChanged,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.handleCKAccountChangedNotification()
            }
        }
        teardown.withLock { $0.accountChangedObserver = observer }

        // 7. 若已开启，检查账号并恢复同步引擎
        guard isEnabled else {
            publishSnapshot(phase: .disabled)
            return
        }

        do {
            guard await verifyAccountConsistency(allowOfflineSkip: true) else { return }

            try await engine.start(loadSavedSerialization: true)
            ICloudPushBridge.shared.registerForRemoteNotificationsIfSupported()
            await refreshCounts()
            publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : idlePhase())

            _ = ICloudPushBridge.shared.consumePendingRemoteNotification()
            let initialDone = (try? await store.loadBoolState(key: ICloudSyncConstants.StateKey.initialSyncCompleted, default: false)) ?? false
            let captureActive = (try? await store.isCaptureEnabled()) ?? false
            if !isOffline {
                if !initialDone || !captureActive {
                    await completeInitialSyncStepsIfNeeded()
                } else {
                    await performBackgroundPullAndPush()
                }
            }
        } catch {
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            publishSnapshot(phase: .failed(failure))
        }
    }

    // MARK: - User Actions

    /// 首次或重新开启 iCloud 云同步（完整安全流程：校验 → 留底备份 → 建 Zone → 先拉后推）。
    public func enableSync() async {
        guard !isPausedForRestore, !isSyncInFlight else { return }

        capabilityStatus = CloudKitCapabilityProbe.check()
        if case .unavailable(let reason) = capabilityStatus {
            publishSnapshot(phase: .unavailable(.capabilityUnavailable(reason)))
            onToast?(reason.localizedMessage, .warning)
            return
        }

        if hasAnyBusyConversation?() == true {
            onToast?("当前有正在生成的对话，请等待完成后再开启 iCloud 同步。", .warning)
            return
        }

        isSyncInFlight = true
        lastFailure = nil
        currentRunFailure = nil
        publishSnapshot(phase: .initialMerging)

        defer {
            isSyncInFlight = false
        }

        do {
            let (accountStatus, userRecordID) = try await engine.checkAccountStatusAndUserRecordID()
            if let unavailable = ICloudSyncErrorMapper.mapAccountStatus(accountStatus) {
                publishSnapshot(phase: .unavailable(unavailable))
                onToast?(unavailable.message, .warning)
                return
            }

            // 1. 自动创建开启前安全快照（pre-icloud-sync-*.sqlite）
            _ = try await database.createPreICloudSyncBackup(in: appPaths.backupsDirectory, keepLatest: 3)

            // 2-4. 快照本机自我画像定制状态 → 建 Zone 并启动引擎 → 先全量拉取云端数据并智能合并
            try await withLocalSelfProfileSnapshot {
                try await engine.ensureZoneExists()
                try await engine.start(loadSavedSerialization: false)
                try await engine.fetchChanges()
            }
            lastFetchedAt = Date()

            if let runFailure = currentRunFailure {
                throw ICloudSyncError(failure: runFailure)
            }

            // 5. 开启本地变更捕获触发器
            try await store.setCaptureEnabled(true)

            // 6. 扫描本机独有记录与图片入队
            _ = try await store.enqueueReconciliationDiff(
                skipDefaultSelfProfile: true,
                includeTombstonesForMissingMeta: false
            )
            _ = try await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: syncMediaEnabled)

            // 7. 关键步骤全部成功后，再持久化账号标识与开启状态
            if let userRecordID, !userRecordID.isEmpty {
                try await store.saveStateText(key: ICloudSyncConstants.StateKey.userRecordID, value: userRecordID)
                hasVerifiedCurrentAccount = true
            } else {
                hasVerifiedCurrentAccount = false
            }
            try await store.saveBoolState(key: ICloudSyncConstants.StateKey.syncMediaEnabled, value: syncMediaEnabled)
            try await store.saveBoolState(key: ICloudSyncConstants.StateKey.syncEnabled, value: true)
            isEnabled = true
            ICloudPushBridge.shared.registerForRemoteNotificationsIfSupported()

            // 8. 推送待同步改动
            try await engine.sendChanges()
            guard isEnabled else { return }

            try await store.saveBoolState(key: ICloudSyncConstants.StateKey.initialSyncCompleted, value: true)
            await refreshCounts()

            if let runFailure = currentRunFailure {
                lastFailure = runFailure
                publishSnapshot(phase: .failed(runFailure))
                onToast?(runFailure.message, .warning)
                return
            }

            lastSyncedAt = Date()
            try? await store.saveInt64State(
                key: ICloudSyncConstants.StateKey.lastSyncedAtMs,
                value: Int64.nowUnixMilliseconds()
            )
            publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : .synced(lastSyncedAt: lastSyncedAt ?? Date()))
            onToast?("已开启 iCloud 云同步。", .success)
        } catch {
            // 任一关键前置步骤失败时彻底回滚，清干净同步元数据并保留用户原 syncMediaEnabled 开关
            let initialCompleted = (try? await store.loadBoolState(key: ICloudSyncConstants.StateKey.initialSyncCompleted, default: false)) ?? false
            if !initialCompleted {
                let preservedSyncMedia = syncMediaEnabled
                isEnabled = false
                hasVerifiedCurrentAccount = false
                pendingCount = 0
                bufferedInboundCount = 0
                lastSyncedAt = nil
                lastFetchedAt = nil
                await engine.stop()
                try? await store.clearAllSyncMetadata()
                try? await store.saveBoolState(key: ICloudSyncConstants.StateKey.syncMediaEnabled, value: preservedSyncMedia)
                syncMediaEnabled = preservedSyncMedia
            }
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            publishSnapshot(phase: .failed(failure))
            onToast?(failure.message, .error)
        }
    }

    /// 关闭 iCloud 云同步：停引擎、关捕获、清本地同步元数据；保留全部本地业务数据与云端数据。
    public func disableSync(showToast: Bool = true) async {
        cancelScheduledPush()
        await engine.stop()
        try? await store.clearAllSyncMetadata()
        isEnabled = false
        hasVerifiedCurrentAccount = false
        lastFailure = nil
        pendingCount = 0
        bufferedInboundCount = 0
        lastSyncedAt = nil
        lastFetchedAt = nil
        publishSnapshot(phase: .disabled)
        if showToast {
            onToast?("已关闭 iCloud 同步，本机数据均已保留。", .info)
        }
    }

    /// 切换“同步图片与截图”子开关。
    public func setSyncMediaEnabled(_ enabled: Bool) async {
        syncMediaEnabled = enabled
        try? await store.saveBoolState(key: ICloudSyncConstants.StateKey.syncMediaEnabled, value: enabled)
        await engine.setSyncMediaEnabled(enabled)

        if enabled && isEnabled && !isOffline && capabilityStatus.isAvailable {
            _ = try? await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: true)
            await refreshCounts()
            if !isSyncInFlight && lastFailure == nil {
                publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : idlePhase())
            }
            scheduleDebouncedPush()
        } else {
            await refreshCounts()
            if isEnabled && !isSyncInFlight && lastFailure == nil {
                publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : idlePhase())
            } else if case .pending(_, let offline) = snapshot.phase {
                publishSnapshot(phase: .pending(count: pendingCount, isOffline: offline))
            } else {
                publishSnapshot(phase: snapshot.phase)
            }
        }
    }

    /// 立即同步（支持用户手动点击或后台补偿调用）。
    public func syncNow(manual: Bool = true) async {
        guard isEnabled, !isPausedForRestore else { return }
        guard case .available = capabilityStatus else {
            if case .unavailable(let reason) = capabilityStatus {
                publishSnapshot(phase: .unavailable(.capabilityUnavailable(reason)))
                if manual { onToast?(reason.localizedMessage, .warning) }
            }
            return
        }
        guard !isOffline else {
            await refreshCounts()
            publishSnapshot(phase: .pending(count: pendingCount, isOffline: true))
            if manual {
                onToast?("当前离线，改动已安全保存在本机，联网后会自动同步。", .info)
            }
            return
        }
        guard !isSyncInFlight else { return }

        cancelScheduledPush()
        isSyncInFlight = true
        lastFailure = nil
        currentRunFailure = nil
        publishSnapshot(phase: .syncing)

        defer {
            isSyncInFlight = false
        }

        do {
            guard await verifyAccountConsistency(
                allowOfflineSkip: false,
                showToastOnUnavailable: manual
            ) else {
                return
            }

            if manual {
                await engine.resetRetryCounters()
            }

            let initialDone = (try? await store.loadBoolState(key: ICloudSyncConstants.StateKey.initialSyncCompleted, default: false)) ?? false
            let captureActive = (try? await store.isCaptureEnabled()) ?? false
            if !initialDone || !captureActive {
                try await engine.ensureZoneExists()
                guard isEnabled else { return }
                try await withLocalSelfProfileSnapshot {
                    try await engine.start(loadSavedSerialization: true)
                    guard isEnabled else { return }
                    try await engine.fetchChanges()
                }
                guard isEnabled else { return }
                lastFetchedAt = Date()
                if let runFailure = currentRunFailure, runFailure.kind == .schemaMismatch {
                    lastFailure = runFailure
                    await refreshCounts()
                    publishSnapshot(phase: .failed(runFailure))
                    if manual { onToast?(runFailure.message, .warning) }
                    return
                }
                try await store.setCaptureEnabled(true)
                _ = try await store.enqueueReconciliationDiff(
                    skipDefaultSelfProfile: true,
                    includeTombstonesForMissingMeta: false
                )
                _ = try? await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: syncMediaEnabled)
                try await engine.sendChanges()
                guard isEnabled else { return }
                try await store.saveBoolState(key: ICloudSyncConstants.StateKey.initialSyncCompleted, value: true)
            } else {
                _ = try? await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: syncMediaEnabled)
                try await engine.fetchChanges()
                guard isEnabled else { return }
                lastFetchedAt = Date()
                if let runFailure = currentRunFailure, runFailure.kind == .schemaMismatch {
                    lastFailure = runFailure
                    await refreshCounts()
                    publishSnapshot(phase: .failed(runFailure))
                    if manual { onToast?(runFailure.message, .warning) }
                    return
                }
                try await engine.sendChanges()
                guard isEnabled else { return }
            }

            await refreshCounts()
            if let runFailure = currentRunFailure {
                lastFailure = runFailure
                publishSnapshot(phase: .failed(runFailure))
                if manual {
                    onToast?(runFailure.message, .warning)
                }
                return
            }

            lastSyncedAt = Date()
            try? await store.saveInt64State(
                key: ICloudSyncConstants.StateKey.lastSyncedAtMs,
                value: Int64.nowUnixMilliseconds()
            )
            publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : .synced(lastSyncedAt: lastSyncedAt ?? Date()))
            if manual {
                onToast?("iCloud 同步已完成。", .success)
            }
        } catch {
            guard isEnabled else { return }
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            await refreshCounts()
            publishSnapshot(phase: .failed(failure))
            if manual {
                onToast?(failure.message, .error)
            }
        }
    }

    /// 重新检查当前构建的 iCloud 权限与 Apple 账号登录状态（供「重新检查」按钮调用）。
    public func recheckAvailability() async {
        guard !isPausedForRestore, !isSyncInFlight else { return }
        capabilityStatus = CloudKitCapabilityProbe.check()
        guard case .available = capabilityStatus else {
            if case .unavailable(let reason) = capabilityStatus {
                publishSnapshot(phase: isEnabled ? .unavailable(.capabilityUnavailable(reason)) : .disabled)
            }
            return
        }

        do {
            if !isEnabled {
                let (accountStatus, _) = try await engine.checkAccountStatusAndUserRecordID()
                if let unavailable = ICloudSyncErrorMapper.mapAccountStatus(accountStatus) {
                    publishSnapshot(phase: .unavailable(unavailable))
                    return
                }
                publishSnapshot(phase: .disabled)
                return
            }

            guard await verifyAccountConsistency(allowOfflineSkip: isOffline) else { return }

            if !(await engine.isRunning()) {
                try await engine.start(loadSavedSerialization: true)
            }
            ICloudPushBridge.shared.registerForRemoteNotificationsIfSupported()
            if !isOffline {
                await performBackgroundPullAndPush()
            } else {
                await refreshCounts()
                publishSnapshot(phase: .pending(count: pendingCount, isOffline: true))
            }
        } catch {
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            publishSnapshot(phase: .failed(failure))
        }
    }

    /// 彻底删除云端 SeeCue 同步空间并关闭本机同步（不影响本机业务数据）。
    public func deleteCloudDataAndDisable() async {
        guard case .available = capabilityStatus else {
            await disableSync()
            return
        }
        isSyncInFlight = true
        defer { isSyncInFlight = false }
        do {
            try await engine.deleteCloudZone()
            await disableSync()
            onToast?("已清除云端同步数据，本机数据仍完整保留。", .success)
        } catch {
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            publishSnapshot(phase: .failed(failure))
            onToast?(failure.message, .error)
        }
    }

    // MARK: - Scene, Notification & Mutation Hooks

    public func handleScenePhaseActive() async {
        guard isEnabled, !isPausedForRestore, !isOffline, capabilityStatus.isAvailable else { return }
        if let lastFetchedAt, Date().timeIntervalSince(lastFetchedAt) < Self.foregroundFetchCooldownSeconds {
            return
        }
        await performBackgroundPullAndPush()
    }

    public func handleScenePhaseBackground() async {
        guard isEnabled, !isPausedForRestore, !isOffline, capabilityStatus.isAvailable else { return }
        cancelScheduledPush()
        await refreshCounts()
        if pendingCount > 0 {
            await syncNow(manual: false)
        }
    }

    @discardableResult
    public func handleRemoteNotification(_ userInfo: [AnyHashable: Any]) async -> Bool {
        guard isEnabled, !isPausedForRestore, capabilityStatus.isAvailable else { return false }
        let matched = await engine.isSeeCueRemoteNotification(userInfo)
        guard matched else { return false }
        await performBackgroundPullAndPush()
        return true
    }

    public func handleLocalDatabaseMutation() {
        guard isEnabled, !isPausedForRestore, lastFailure?.kind != .schemaMismatch else { return }
        Task { @MainActor [weak self] in
            guard let self, self.isEnabled, !self.isPausedForRestore, self.lastFailure?.kind != .schemaMismatch else { return }
            await self.refreshCounts()
            guard self.pendingCount > 0 else { return }
            if self.isOffline {
                if !self.isSyncInFlight {
                    self.publishSnapshot(phase: .pending(count: self.pendingCount, isOffline: true))
                }
            } else {
                if !self.isSyncInFlight {
                    self.publishSnapshot(phase: .pending(count: self.pendingCount, isOffline: false))
                }
                self.scheduleDebouncedPush()
            }
        }
    }

    /// 当 Agent 某会话流式输出结束时，尝试重放缓冲中等待落库的云端消息。
    public func handleAgentStreamDidFinish(conversationId: String) async {
        guard isEnabled, !isPausedForRestore else { return }
        let buffered = (try? await store.bufferedInboundCount()) ?? 0
        guard buffered > 0 else { return }
        let candidateIds = (try? await store.fetchBufferedAgentConversationIds()) ?? []
        let busySet = filterBusyConversationIds(candidateIds)
        if let summary = try? await store.applyInboundBatch([], isConversationBusy: { busySet.contains($0) }),
           summary.hasChanges {
            await refreshCounts()
            await onApplySummary?(summary)
        }
    }

    // MARK: - Backup Restore Coordination

    public func prepareForBackupRestore() async {
        isPausedForRestore = true
        cancelScheduledPush()
        // 先停止引擎并等待在途同步退出，避免恢复替换库文件时发生并发写入
        await engine.stop()
        for _ in 0..<50 {
            if !isSyncInFlight { break }
            try? await Task.sleep(for: .milliseconds(100))
        }
        try? await database.beginExternalSyncSuppression()
    }

    public func finishBackupRestore(succeeded: Bool) async {
        try? await database.endExternalSyncSuppression()
        isPausedForRestore = false

        guard isEnabled else { return }
        if capabilityStatus.isAvailable {
            try? await engine.start(loadSavedSerialization: true)
        }
        guard succeeded else { return }

        // 恢复成功后全量差量对账（含被恢复包移除记录的墓碑），并推向云端
        _ = try? await store.enqueueReconciliationDiff(
            skipDefaultSelfProfile: true,
            includeTombstonesForMissingMeta: true
        )
        _ = try? await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: syncMediaEnabled)
        await refreshCounts()
        if !isOffline && capabilityStatus.isAvailable {
            await syncNow(manual: false)
        } else {
            publishSnapshot(phase: .pending(count: pendingCount, isOffline: isOffline))
        }
    }

    // MARK: - Local Data Reset Disconnection (Disaster Prevention)

    /// 清除本机全部数据前必须先调用：停引擎 → 等待在途同步落停（超时中止绝不强删）→ 关闭捕获并清空同步元数据。
    /// 绝不向云端发送墓碑，绝不影响用户存储在 iCloud 云端或其他 Apple 设备上的资料。
    public func disconnectForLocalDataReset() async throws {
        let wasEnabled = isEnabled
        isPausedForRestore = true
        cancelScheduledPush()
        await engine.stop()

        var settled = !isSyncInFlight
        if !settled {
            for _ in 0..<50 {
                try? await Task.sleep(for: .milliseconds(100))
                if !isSyncInFlight {
                    settled = true
                    break
                }
            }
        }
        guard settled else {
            isPausedForRestore = false
            if wasEnabled && capabilityStatus.isAvailable {
                try? await engine.start(loadSavedSerialization: true)
            }
            throw AppError.databaseError("iCloud 同步正在进行中，请稍后再试。")
        }

        _ = ICloudPushBridge.shared.consumePendingRemoteNotification()
        do {
            try await store.clearAllSyncMetadata()
        } catch {
            isPausedForRestore = false
            if wasEnabled && capabilityStatus.isAvailable {
                try? await engine.start(loadSavedSerialization: true)
            }
            throw error
        }

        isEnabled = false
        hasVerifiedCurrentAccount = false
        pendingCount = 0
        bufferedInboundCount = 0
        lastSyncedAt = nil
        lastFetchedAt = nil
        lastFailure = nil
        currentRunFailure = nil
        publishSnapshot(phase: .disabled)
    }

    /// 清除本机数据结束时解除暂停标志（因 `isEnabled == false`，绝不重启同步引擎）。
    public func finishLocalDataReset() {
        isPausedForRestore = false
    }

    // MARK: - Internal Scheduling & Events

    private func completeInitialSyncStepsIfNeeded() async {
        guard isEnabled, !isSyncInFlight, !isPausedForRestore, !isOffline else { return }
        isSyncInFlight = true
        currentRunFailure = nil
        publishSnapshot(phase: .initialMerging)
        defer { isSyncInFlight = false }

        do {
            if !hasVerifiedCurrentAccount {
                guard await verifyAccountConsistency(allowOfflineSkip: false) else { return }
            }
            try await engine.ensureZoneExists()
            guard isEnabled else { return }
            try await withLocalSelfProfileSnapshot {
                try await engine.start(loadSavedSerialization: true)
                guard isEnabled else { return }
                try await engine.fetchChanges()
            }
            guard isEnabled else { return }
            lastFetchedAt = Date()
            if let runFailure = currentRunFailure, runFailure.kind == .schemaMismatch {
                lastFailure = runFailure
                await refreshCounts()
                publishSnapshot(phase: .failed(runFailure))
                return
            }
            try await store.setCaptureEnabled(true)
            _ = try await store.enqueueReconciliationDiff(
                skipDefaultSelfProfile: true,
                includeTombstonesForMissingMeta: false
            )
            _ = try? await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: syncMediaEnabled)
            try await engine.sendChanges()
            guard isEnabled else { return }
            try await store.saveBoolState(key: ICloudSyncConstants.StateKey.initialSyncCompleted, value: true)
            await refreshCounts()

            if let runFailure = currentRunFailure {
                lastFailure = runFailure
                publishSnapshot(phase: .failed(runFailure))
                return
            }

            lastSyncedAt = Date()
            try? await store.saveInt64State(
                key: ICloudSyncConstants.StateKey.lastSyncedAtMs,
                value: Int64.nowUnixMilliseconds()
            )
            lastFailure = nil
            publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : idlePhase())
        } catch {
            guard isEnabled else { return }
            await engine.clearInitialLocalSelfProfileSnapshot()
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            await refreshCounts()
            publishSnapshot(phase: .failed(failure))
        }
    }

    private func performBackgroundPullAndPush() async {
        guard isEnabled, !isSyncInFlight, !isPausedForRestore, !isOffline else { return }
        isSyncInFlight = true
        currentRunFailure = nil
        publishSnapshot(phase: .syncing)
        defer { isSyncInFlight = false }

        do {
            if !hasVerifiedCurrentAccount {
                guard await verifyAccountConsistency(allowOfflineSkip: false) else { return }
            }
            try await engine.fetchChanges()
            guard isEnabled else { return }
            lastFetchedAt = Date()
            if let runFailure = currentRunFailure, runFailure.kind == .schemaMismatch {
                lastFailure = runFailure
                await refreshCounts()
                publishSnapshot(phase: .failed(runFailure))
                return
            }
            _ = try? await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: syncMediaEnabled)
            await refreshCounts()
            if pendingCount > 0 {
                try await engine.sendChanges()
                guard isEnabled else { return }
            }
            await refreshCounts()

            if let runFailure = currentRunFailure {
                lastFailure = runFailure
                publishSnapshot(phase: .failed(runFailure))
                return
            }

            if lastSyncedAt != nil || pendingCount == 0 {
                lastSyncedAt = Date()
                try? await store.saveInt64State(
                    key: ICloudSyncConstants.StateKey.lastSyncedAtMs,
                    value: Int64.nowUnixMilliseconds()
                )
            }
            lastFailure = nil
            publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : idlePhase())
        } catch {
            guard isEnabled else { return }
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            await refreshCounts()
            publishSnapshot(phase: .failed(failure))
        }
    }

    private func scheduleDebouncedPush() {
        teardown.withLock {
            $0.debounceTask?.cancel()
            $0.debounceTask = nil
        }
        if debounceFirstDirtyAt == nil {
            debounceFirstDirtyAt = Date()
            let maxTask = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .seconds(Self.maxWaitIntervalSeconds))
                guard !Task.isCancelled else { return }
                await self?.flushPendingPush()
            }
            teardown.withLock {
                $0.maxWaitTask?.cancel()
                $0.maxWaitTask = maxTask
            }
        }
        let dTask = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(Self.debounceIntervalSeconds))
            guard !Task.isCancelled else { return }
            await self?.flushPendingPush()
        }
        teardown.withLock { $0.debounceTask = dTask }
    }

    private func cancelScheduledPush() {
        teardown.withLock {
            $0.debounceTask?.cancel()
            $0.debounceTask = nil
            $0.maxWaitTask?.cancel()
            $0.maxWaitTask = nil
        }
        debounceFirstDirtyAt = nil
    }

    private func flushPendingPush() async {
        cancelScheduledPush()
        guard isEnabled, !isPausedForRestore, !isOffline, capabilityStatus.isAvailable,
              lastFailure?.kind != .schemaMismatch else {
            return
        }
        if isSyncInFlight {
            scheduleDebouncedPush()
            return
        }
        await refreshCounts()
        guard isEnabled, !isPausedForRestore, !isOffline, capabilityStatus.isAvailable,
              lastFailure?.kind != .schemaMismatch else {
            return
        }
        if isSyncInFlight {
            scheduleDebouncedPush()
            return
        }
        guard pendingCount > 0 else {
            if lastFailure == nil {
                publishSnapshot(phase: idlePhase())
            }
            return
        }
        isSyncInFlight = true
        currentRunFailure = nil
        publishSnapshot(phase: .syncing)
        defer { isSyncInFlight = false }

        do {
            if !hasVerifiedCurrentAccount {
                guard await verifyAccountConsistency(allowOfflineSkip: false) else { return }
            }
            if !(await engine.isRunning()) {
                try await engine.start(loadSavedSerialization: true)
                guard isEnabled else { return }
                ICloudPushBridge.shared.registerForRemoteNotificationsIfSupported()
            }
            _ = try? await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: syncMediaEnabled)
            await refreshCounts()
            guard pendingCount > 0 else {
                if lastFailure == nil {
                    publishSnapshot(phase: idlePhase())
                }
                return
            }
            try await engine.sendChanges()
            guard isEnabled else { return }
            await refreshCounts()

            if let runFailure = currentRunFailure {
                lastFailure = runFailure
                publishSnapshot(phase: .failed(runFailure))
                return
            }

            lastSyncedAt = Date()
            try? await store.saveInt64State(
                key: ICloudSyncConstants.StateKey.lastSyncedAtMs,
                value: Int64.nowUnixMilliseconds()
            )
            lastFailure = nil
            publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : .synced(lastSyncedAt: lastSyncedAt ?? Date()))
        } catch {
            guard isEnabled else { return }
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            await refreshCounts()
            publishSnapshot(phase: .failed(failure))
        }
    }

    private func handleEngineEvent(_ event: ICloudEngineCallbackEvent) async {
        switch event {
        case .accountChanged(let changeType):
            switch changeType {
            case .signIn:
                if isEnabled {
                    await handleCKAccountChangedNotification()
                }
            case .signOut:
                hasVerifiedCurrentAccount = false
                if isEnabled {
                    publishSnapshot(phase: .unavailable(.notSignedIn))
                }
            case .switchAccounts:
                if isEnabled {
                    await handleAccountSwitched()
                }
            @unknown default:
                break
            }

        case .userDeletedZone:
            cancelScheduledPush()
            await engine.stop()
            try? await store.clearAllSyncMetadata()
            isEnabled = false
            hasVerifiedCurrentAccount = false
            pendingCount = 0
            bufferedInboundCount = 0
            publishSnapshot(phase: .disabled)
            onToast?("检测到云端同步空间已被删除，已保留本机全部数据并关闭同步。", .warning)

        case .didApplyInbound(let summary):
            await refreshCounts()
            if summary.hasChanges {
                await onApplySummary?(summary)
            }
            if let newerVersion = summary.encounteredNewerSchemaVersion {
                let failure = ICloudSyncFailure(
                    kind: .schemaMismatch,
                    message: "云端数据由更新版本的 SeeCue 写入，请先更新应用后再同步。",
                    diagnosticCode: "SCHEMA_\(newerVersion)"
                )
                if currentRunFailure == nil {
                    currentRunFailure = failure
                }
                lastFailure = failure
                publishSnapshot(phase: .failed(failure))
            }

        case .didCompleteSend(let savedCount, let failure):
            guard isEnabled || isSyncInFlight else { return }
            await refreshCounts()
            if savedCount > 0 && failure == nil {
                lastSyncedAt = Date()
            }
            if let failure {
                if currentRunFailure == nil {
                    currentRunFailure = failure
                }
                lastFailure = failure
                publishSnapshot(phase: .failed(failure))
            } else if pendingCount == 0, let lastSyncedAt, currentRunFailure == nil {
                lastFailure = nil
                publishSnapshot(phase: .synced(lastSyncedAt: lastSyncedAt))
            }

        case .didEncounterFailure(let failure):
            guard isEnabled || isSyncInFlight else { return }
            if currentRunFailure == nil {
                currentRunFailure = failure
            }
            lastFailure = failure
            await refreshCounts()
            publishSnapshot(phase: .failed(failure))

        case .syncStateBecameIdle:
            guard isEnabled else { return }
            await refreshCounts()
            if !isSyncInFlight && lastFailure == nil {
                publishSnapshot(phase: pendingCount > 0 ? .pending(count: pendingCount, isOffline: isOffline) : idlePhase())
            }
        }
    }

    private func withLocalSelfProfileSnapshot<T>(_ operation: () async throws -> T) async rethrows -> T {
        await engine.snapshotLocalSelfProfileCustomization()
        do {
            let result = try await operation()
            await engine.clearInitialLocalSelfProfileSnapshot()
            return result
        } catch {
            await engine.clearInitialLocalSelfProfileSnapshot()
            throw error
        }
    }

    private func verifyAccountConsistency(
        allowOfflineSkip: Bool,
        showToastOnUnavailable: Bool = false
    ) async -> Bool {
        do {
            let (accountStatus, userRecordID) = try await engine.checkAccountStatusAndUserRecordID()
            guard isEnabled else { return false }
            if let unavailable = ICloudSyncErrorMapper.mapAccountStatus(accountStatus) {
                hasVerifiedCurrentAccount = false
                publishSnapshot(phase: .unavailable(unavailable))
                if showToastOnUnavailable { onToast?(unavailable.message, .warning) }
                return false
            }

            let previousUserID = try? await store.loadStateText(key: ICloudSyncConstants.StateKey.userRecordID)
            if let previousUserID, !previousUserID.isEmpty {
                guard let userRecordID, !userRecordID.isEmpty else {
                    hasVerifiedCurrentAccount = false
                    if allowOfflineSkip && isOffline {
                        return true
                    }
                    let cause: ICloudSyncUnavailableCause = .accountTemporarilyUnavailable
                    publishSnapshot(phase: .unavailable(cause))
                    if showToastOnUnavailable { onToast?(cause.message, .warning) }
                    return false
                }
                if previousUserID != userRecordID {
                    hasVerifiedCurrentAccount = false
                    await handleAccountSwitched()
                    return false
                }
                hasVerifiedCurrentAccount = true
                return true
            }

            guard let userRecordID, !userRecordID.isEmpty else {
                hasVerifiedCurrentAccount = false
                if allowOfflineSkip && isOffline {
                    return true
                }
                let cause: ICloudSyncUnavailableCause = .accountTemporarilyUnavailable
                publishSnapshot(phase: .unavailable(cause))
                if showToastOnUnavailable { onToast?(cause.message, .warning) }
                return false
            }
            try? await store.saveStateText(key: ICloudSyncConstants.StateKey.userRecordID, value: userRecordID)
            hasVerifiedCurrentAccount = true
            return true
        } catch {
            guard isEnabled else { return false }
            hasVerifiedCurrentAccount = false
            if allowOfflineSkip && isOffline {
                return true
            }
            let failure = ICloudSyncErrorMapper.map(error)
            lastFailure = failure
            await refreshCounts()
            publishSnapshot(phase: .failed(failure))
            if showToastOnUnavailable { onToast?(failure.message, .error) }
            return false
        }
    }

    private func handleCKAccountChangedNotification() async {
        guard isEnabled, !isPausedForRestore, capabilityStatus.isAvailable, !isCheckingAccount else { return }
        isCheckingAccount = true
        defer { isCheckingAccount = false }

        hasVerifiedCurrentAccount = false
        guard await verifyAccountConsistency(allowOfflineSkip: false) else { return }
        if !isOffline {
            await performBackgroundPullAndPush()
        }
    }

    private func handleAccountSwitched() async {
        cancelScheduledPush()
        await engine.stop()
        try? await store.clearAllSyncMetadata()
        isEnabled = false
        hasVerifiedCurrentAccount = false
        pendingCount = 0
        bufferedInboundCount = 0
        lastSyncedAt = nil
        lastFetchedAt = nil
        lastFailure = nil
        publishSnapshot(phase: .disabled)
        onToast?("检测到 iCloud 账号已切换，已安全暂停同步并保留本机全部数据。", .warning)
    }

    private func startNetworkMonitor() {
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            let offline = (path.status != .satisfied)
            Task { @MainActor [weak self] in
                guard let self else { return }
                let wasOffline = self.isOffline
                self.isOffline = offline
                guard self.isEnabled else { return }
                await self.refreshCounts()
                if offline {
                    if self.pendingCount > 0 {
                        self.publishSnapshot(phase: .pending(count: self.pendingCount, isOffline: true))
                    }
                } else if wasOffline && self.capabilityStatus.isAvailable {
                    await self.performBackgroundPullAndPush()
                }
            }
        }
        monitor.start(queue: pathQueue)
        teardown.withLock { $0.pathMonitor = monitor }
    }

    private func filterBusyConversationIds(_ candidateIds: Set<String>) -> Set<String> {
        guard let checker = isConversationBusy, !candidateIds.isEmpty else { return [] }
        return candidateIds.filter { checker($0) }
    }

    private func refreshCounts() async {
        pendingCount = (try? await store.pendingDirtyCount(includeMediaUploads: syncMediaEnabled)) ?? 0
        bufferedInboundCount = (try? await store.bufferedInboundCount()) ?? 0
    }

    private func idlePhase() -> ICloudSyncPhase {
        if let lastSyncedAt {
            return .synced(lastSyncedAt: lastSyncedAt)
        }
        return .pending(count: 0, isOffline: isOffline)
    }

    private func publishSnapshot(phase: ICloudSyncPhase) {
        let summaryText: String
        var detailText: String?
        var diagCode: String?

        switch phase {
        case .disabled:
            summaryText = "未开启"
            detailText = "开启后可通过你的私人 iCloud 在 iPhone、iPad 与 Mac 间端到端同步数据。"

        case .initialMerging:
            summaryText = "正在首次合并云端数据…"
            detailText = "已自动为本机数据创建安全快照，请稍候。"

        case .syncing:
            summaryText = "正在同步…"
            detailText = pendingCount > 0 ? "正在处理 \(pendingCount) 条本地改动。" : "正在检查云端最新更新。"

        case .synced(let date):
            let formatter = DateFormatter()
            formatter.locale = Locale(identifier: "zh_CN")
            formatter.dateFormat = "HH:mm"
            summaryText = "已同步 · \(formatter.string(from: date))"
            detailText = bufferedInboundCount > 0 ? "另有 \(bufferedInboundCount) 条关联记录等待补齐。" : nil

        case .pending(let count, let offline):
            if offline {
                summaryText = count > 0 ? "离线 · \(count) 条待同步" : "当前离线"
                detailText = "联网后会自动同步到你的 iCloud。"
            } else if count > 0 {
                summaryText = "有 \(count) 条改动待同步"
                detailText = "将在几秒内自动上传。"
            } else {
                summaryText = "已就绪"
            }

        case .unavailable(let cause):
            switch cause {
            case .notSignedIn: summaryText = "未登录 iCloud"
            case .restricted: summaryText = "iCloud 受限"
            case .quotaExceeded: summaryText = "iCloud 空间已满"
            case .capabilityUnavailable: summaryText = "当前版本暂不支持 iCloud"
            case .accountTemporarilyUnavailable: summaryText = "iCloud 暂不可用"
            }
            detailText = cause.message

        case .failed(let failure):
            switch failure.kind {
            case .network: summaryText = "网络不稳定，等待重试"
            case .rateLimited: summaryText = "iCloud 较忙，稍后重试"
            case .credentialsExpired: summaryText = "需要重新确认 iCloud 登录"
            case .quotaExceeded: summaryText = "iCloud 空间已满"
            case .schemaMismatch: summaryText = "需要更新 SeeCue"
            case .localBusy: summaryText = "本地任务繁忙"
            case .other: summaryText = "同步暂时失败"
            }
            detailText = failure.message
            diagCode = failure.diagnosticCode
        }

        self.snapshot = ICloudSyncSnapshot(
            phase: phase,
            isEnabled: isEnabled,
            syncMediaEnabled: syncMediaEnabled,
            pendingCount: pendingCount,
            bufferedInboundCount: bufferedInboundCount,
            lastSyncedAt: lastSyncedAt,
            isOffline: isOffline,
            summaryText: summaryText,
            detailText: detailText,
            diagnosticCode: diagCode
        )
    }
}
