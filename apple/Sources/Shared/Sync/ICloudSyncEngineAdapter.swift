import CloudKit
import Foundation

/// 引擎上抛给 `ICloudSyncCoordinator` 的事件枚举。
public enum ICloudEngineCallbackEvent: Sendable {
    case accountChanged(CKSyncEngine.Event.AccountChange.ChangeType)
    case userDeletedZone
    case didApplyInbound(ICloudSyncApplySummary)
    case didCompleteSend(savedCount: Int, failure: ICloudSyncFailure?)
    case didEncounterFailure(ICloudSyncFailure)
    case syncStateBecameIdle
}

/// 严格隔离 CloudKit `CKContainer` 与 `CKSyncEngine` 的 Actor 适配器。
/// - 仅在 `CloudKitCapabilityProbe.check() == .available` 后才会懒创建 `CKContainer`，
///   确保无签名模拟器或缺失描述文件的构建绝对不会触发 `SIGABRT`。
public actor ICloudSyncEngineAdapter {
    public let store: ICloudSyncStore
    public let appPaths: AppPaths
    public let containerIdentifier: String

    private var container: CKContainer?
    private var syncEngine: CKSyncEngine?
    private var delegateBridge: DelegateBridge?
    private var syncMediaEnabled: Bool = true

    private var onEvent: (@Sendable (ICloudEngineCallbackEvent) async -> Void)?
    private var filterBusyConversations: (@Sendable (Set<String>) async -> Set<String>)?

    /// 记录正在发送的条目元信息（`recordName -> (table, pk, changedAtMs, contentHash)`），用于成功回调精准清脏。
    private var inFlightEntities: [String: (table: String, pk: String, changedAtMs: Int64, contentHash: String?, isDeleted: Bool)] = [:]
    private var inFlightMedia: [String: String] = [:] // recordName -> sha256
    private var tempAssetURLs: [URL] = []

    private var mediaRetryCounts: [String: Int] = [:]
    private var lastSendRoundSavedCount = 0
    private var lastSendRoundHadFailure = false
    private var initialLocalSelfProfileCustomized: Bool?

    private static let maxRecordRetryCount = ICloudSyncStore.maxRecordRetryCount
    private static let maxSendBatchRounds = 25
    private static let entityBatchLimit = 200
    private static let mediaBatchLimit = 20

    public init(
        store: ICloudSyncStore,
        appPaths: AppPaths,
        containerIdentifier: String = ICloudSyncConstants.containerIdentifier
    ) {
        self.store = store
        self.appPaths = appPaths
        self.containerIdentifier = containerIdentifier
    }

    public func setCallbacks(
        onEvent: (@Sendable (ICloudEngineCallbackEvent) async -> Void)?,
        filterBusyConversations: (@Sendable (Set<String>) async -> Set<String>)?
    ) {
        self.onEvent = onEvent
        self.filterBusyConversations = filterBusyConversations
    }

    public func setSyncMediaEnabled(_ enabled: Bool) {
        self.syncMediaEnabled = enabled
    }

    public func isRunning() -> Bool {
        syncEngine != nil
    }

    // MARK: - Container & Account

    private func ensureContainer() throws -> CKContainer {
        guard CloudKitCapabilityProbe.check(containerIdentifier: containerIdentifier) == .available else {
            let status = CloudKitCapabilityProbe.check(containerIdentifier: containerIdentifier)
            let reason: CloudKitUnavailableReason
            if case .unavailable(let r) = status {
                reason = r
            } else {
                reason = .missingEntitlement
            }
            throw ICloudSyncError(failure: ICloudSyncFailure(
                kind: .credentialsExpired,
                message: reason.localizedMessage,
                diagnosticCode: "CAP_\(reason.rawValue)"
            ))
        }
        if let container {
            return container
        }
        let created = CKContainer(identifier: containerIdentifier)
        self.container = created
        return created
    }

    public func checkAccountStatusAndUserRecordID() async throws -> (status: CKAccountStatus, userRecordID: String?) {
        let ckContainer = try ensureContainer()
        let status = try await ckContainer.accountStatus()
        guard status == .available else {
            return (status, nil)
        }
        let recordID = try? await ckContainer.userRecordID()
        return (status, recordID?.recordName)
    }

    // MARK: - Engine Lifecycle

    public func start(loadSavedSerialization: Bool = true) async throws {
        if syncEngine != nil { return }
        let ckContainer = try ensureContainer()

        var serialization: CKSyncEngine.State.Serialization?
        if loadSavedSerialization,
           let data = try? await store.loadStateBlob(key: ICloudSyncConstants.StateKey.engineStateSerialization),
           let decoded = try? JSONDecoder().decode(CKSyncEngine.State.Serialization.self, from: data) {
            serialization = decoded
        }

        let bridge = DelegateBridge(adapter: self)
        let config = CKSyncEngine.Configuration(
            database: ckContainer.privateCloudDatabase,
            stateSerialization: serialization,
            delegate: bridge
        )
        self.delegateBridge = bridge
        self.syncEngine = CKSyncEngine(config)
    }

    public func snapshotLocalSelfProfileCustomization() async {
        initialLocalSelfProfileCustomized = (try? await store.isLocalSelfProfileCustomized()) ?? false
    }

    public func clearInitialLocalSelfProfileSnapshot() {
        initialLocalSelfProfileCustomized = nil
    }

    public func resetRetryCounters() async {
        mediaRetryCounts.removeAll()
        try? await store.resetExhaustedDirtyRetries(threshold: Self.maxRecordRetryCount)
    }

    public func stop() {
        syncEngine = nil
        delegateBridge = nil
        inFlightEntities.removeAll()
        inFlightMedia.removeAll()
        mediaRetryCounts.removeAll()
        initialLocalSelfProfileCustomized = nil
        cleanupTempAssets()
    }

    public func ensureZoneExists() async throws {
        let ckContainer = try ensureContainer()
        let db = ckContainer.privateCloudDatabase
        let zone = CKRecordZone(zoneID: ICloudSyncConstants.zoneID)
        _ = try await db.save(zone)
        try await store.saveBoolState(key: ICloudSyncConstants.StateKey.zoneCreated, value: true)
    }

    public func fetchChanges() async throws {
        guard let engine = syncEngine else {
            try await start()
            guard let startedEngine = syncEngine else { return }
            try await startedEngine.fetchChanges()
            await drainInboundBuffer(allowNullifyMissingNullableFKs: true)
            return
        }
        try await engine.fetchChanges()
        await drainInboundBuffer(allowNullifyMissingNullableFKs: true)
    }

    @discardableResult
    public func enqueuePendingChangesFromStore() async throws -> Int {
        guard let engine = syncEngine else { return 0 }
        // 无论 syncMediaEnabled 是否开启，都检查已上传且引用归零的媒体并标为 delete_pending
        _ = try? await store.enqueueMediaAssetsForUploadIfNeeded(includeUploads: syncMediaEnabled)

        var pending: [CKSyncEngine.PendingRecordZoneChange] = []
        let zoneID = ICloudSyncConstants.zoneID

        let dirtyBatch = try await store.fetchDirtyBatch(
            limit: Self.entityBatchLimit,
            maxRetryCount: Self.maxRecordRetryCount
        )
        for entry in dirtyBatch where entry.retryCount < Self.maxRecordRetryCount {
            let meta = try await store.fetchMeta(table: entry.tableName, pk: entry.rowPK)
            let recordName = meta?.recordName ?? ICloudRecordCodec.entityRecordName(table: entry.tableName, rowPK: entry.rowPK)
            let recordID = CKRecord.ID(recordName: recordName, zoneID: zoneID)
            // 使用软删除墓碑（saveRecord + isDeleted=1）确保跨设备 LWW 一致性
            pending.append(.saveRecord(recordID))
        }

        if syncMediaEnabled {
            let mediaUploads = try await store.fetchPendingMediaUploads(limit: Self.mediaBatchLimit)
            for media in mediaUploads where (mediaRetryCounts[media.sha256] ?? 0) < Self.maxRecordRetryCount {
                let recordID = CKRecord.ID(recordName: media.recordName, zoneID: zoneID)
                pending.append(.saveRecord(recordID))
            }
        }

        let mediaDeletes = try await store.fetchPendingMediaDeletes(limit: Self.mediaBatchLimit)
        for media in mediaDeletes where (mediaRetryCounts[media.sha256] ?? 0) < Self.maxRecordRetryCount {
            let recordID = CKRecord.ID(recordName: media.recordName, zoneID: zoneID)
            pending.append(.deleteRecord(recordID))
        }

        if !pending.isEmpty {
            engine.state.add(pendingRecordZoneChanges: pending)
        }
        return pending.count
    }

    public func sendChanges() async throws {
        guard let engine = syncEngine else { return }
        for _ in 0..<Self.maxSendBatchRounds {
            let queued = try await enqueuePendingChangesFromStore()
            let hasEnginePending = !engine.state.pendingRecordZoneChanges.isEmpty
            guard queued > 0 || hasEnginePending else { break }

            lastSendRoundSavedCount = 0
            lastSendRoundHadFailure = false
            try await engine.sendChanges()

            if lastSendRoundHadFailure || lastSendRoundSavedCount == 0 {
                break
            }
        }
    }

    public func syncNow() async throws {
        if syncEngine == nil {
            try await start()
        }
        try await fetchChanges()
        try await sendChanges()
    }

    public func deleteCloudZone() async throws {
        let ckContainer = try ensureContainer()
        _ = try await ckContainer.privateCloudDatabase.deleteRecordZone(withID: ICloudSyncConstants.zoneID)
        try await store.saveBoolState(key: ICloudSyncConstants.StateKey.zoneCreated, value: false)
    }

    /// 识别并交由 `CKSyncEngine` 触发静默推送拉取。
    public func isSeeCueRemoteNotification(_ userInfo: [AnyHashable: Any]) -> Bool {
        guard let notification = CKNotification(fromRemoteNotificationDictionary: userInfo) else {
            return false
        }
        return notification.containerIdentifier == containerIdentifier
            || notification.notificationType == .database
            || notification.notificationType == .recordZone
    }

    // MARK: - Delegate Handling

    fileprivate func handleEngineEvent(_ event: CKSyncEngine.Event, from sourceEngine: CKSyncEngine) async {
        guard let active = syncEngine, active === sourceEngine else { return }
        switch event {
        case .stateUpdate(let update):
            if let data = try? JSONEncoder().encode(update.stateSerialization) {
                try? await store.saveStateBlob(
                    key: ICloudSyncConstants.StateKey.engineStateSerialization,
                    value: data
                )
            }

        case .accountChange(let change):
            await onEvent?(.accountChanged(change.changeType))

        case .fetchedDatabaseChanges(let fetched):
            for deletion in fetched.deletions {
                if deletion.zoneID == ICloudSyncConstants.zoneID {
                    await onEvent?(.userDeletedZone)
                }
            }

        case .fetchedRecordZoneChanges(let fetched):
            await processFetchedRecordZoneChanges(fetched)

        case .sentRecordZoneChanges(let sent):
            await processSentRecordZoneChanges(sent)

        case .didFetchChanges:
            await drainInboundBuffer(allowNullifyMissingNullableFKs: true)
            try? await store.saveInt64State(
                key: ICloudSyncConstants.StateKey.lastFetchedAtMs,
                value: Int64.nowUnixMilliseconds()
            )
            await onEvent?(.syncStateBecameIdle)

        case .didSendChanges:
            cleanupTempAssets()
            await onEvent?(.syncStateBecameIdle)

        default:
            break
        }
    }

    private func drainInboundBuffer(allowNullifyMissingNullableFKs: Bool) async {
        guard syncEngine != nil else { return }
        let bufferedCount = (try? await store.bufferedInboundCount()) ?? 0
        guard bufferedCount > 0 else { return }
        let candidateConvIds = (try? await store.fetchBufferedAgentConversationIds()) ?? []
        let busySet: Set<String>
        if !candidateConvIds.isEmpty, let filter = self.filterBusyConversations {
            busySet = await filter(candidateConvIds)
        } else {
            busySet = []
        }
        do {
            let summary = try await store.applyInboundBatch(
                [],
                isConversationBusy: { busySet.contains($0) },
                allowNullifyMissingNullableFKs: allowNullifyMissingNullableFKs,
                initialLocalSelfProfileCustomized: initialLocalSelfProfileCustomized
            )
            if summary.hasChanges || summary.encounteredNewerSchemaVersion != nil {
                await onEvent?(.didApplyInbound(summary))
            }
        } catch {
            await onEvent?(.didEncounterFailure(ICloudSyncErrorMapper.map(error)))
        }
    }

    private func processFetchedRecordZoneChanges(_ fetched: CKSyncEngine.Event.FetchedRecordZoneChanges) async {
        var inboundEntities: [ICloudInboundEntityRecord] = []
        var newerSchemaFound: Int?
        var summary = ICloudSyncApplySummary()

        for modification in fetched.modifications {
            let record = modification.record
            guard record.recordID.zoneID == ICloudSyncConstants.zoneID else { continue }

            if record.recordType == ICloudSyncConstants.entityRecordType {
                switch ICloudRecordCodec.decodeEntityRecord(record) {
                case .entity(let inbound):
                    inboundEntities.append(inbound)
                case .newerSchemaVersion(let found, _):
                    newerSchemaFound = max(newerSchemaFound ?? found, found)
                case .invalid:
                    continue
                }
            } else if record.recordType == ICloudSyncConstants.mediaRecordType {
                if !syncMediaEnabled {
                    if let rawSha = record[ICloudRecordCodec.FieldKey.sha256] as? String {
                        let sha = rawSha.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                        if sha.count == 64 {
                            let fileExt = (record[ICloudRecordCodec.FieldKey.fileExt] as? String) ?? "jpg"
                            let byteCount = (record[ICloudRecordCodec.FieldKey.byteCount] as? Int64) ?? 0
                            let systemFields = ICloudRecordCodec.archiveSystemFields(of: record)
                            try? await store.recordNeededMediaMetadata(
                                sha256: sha,
                                recordName: record.recordID.recordName,
                                fileExt: fileExt,
                                byteCount: byteCount,
                                systemFieldsBlob: systemFields
                            )
                        }
                    }
                    continue
                }
                if let installed = try? ICloudRecordCodec.decodeAndInstallMediaRecord(record, appPaths: appPaths) {
                    try? await store.recordDownloadedMedia(
                        sha256: installed.sha256,
                        recordName: record.recordID.recordName,
                        relativePath: installed.relativePath,
                        fileExt: installed.fileExt,
                        byteCount: installed.byteCount,
                        systemFieldsBlob: installed.systemFieldsBlob
                    )
                    summary.affectedTables.insert("media_assets")
                    summary.pulledChangeCount += 1
                }
            }
        }

        // 处理物理删除（如其他客户端清理的媒体记录）
        for deletion in fetched.deletions {
            guard deletion.recordID.zoneID == ICloudSyncConstants.zoneID else { continue }
            if deletion.recordType == ICloudSyncConstants.mediaRecordType {
                if let mediaState = try? await store.fetchMediaState(byRecordName: deletion.recordID.recordName) {
                    try? await store.markMediaDeleted(sha256: mediaState.sha256)
                }
            } else if deletion.recordType == ICloudSyncConstants.entityRecordType {
                if let meta = try? await store.fetchMeta(byRecordName: deletion.recordID.recordName) {
                    inboundEntities.append(
                        ICloudInboundEntityRecord(
                            recordName: deletion.recordID.recordName,
                            tableName: meta.tableName,
                            rowPK: meta.rowPK,
                            schemaVersion: SchemaSQL.currentSchemaVersion,
                            clientModifiedAt: Int64.nowUnixMilliseconds(),
                            originDeviceId: "",
                            payloadJSON: nil,
                            isDeleted: true,
                            systemFieldsBlob: nil
                        )
                    )
                }
            }
        }

        let bufferedCount = (try? await store.bufferedInboundCount()) ?? 0
        if !inboundEntities.isEmpty || bufferedCount > 0 {
            var candidateConvIds = Set<String>()
            for entity in inboundEntities where entity.tableName == "agent_messages" && !entity.isDeleted {
                if let json = entity.payloadJSON,
                   let row = try? ICloudRecordCodec.decodeRow(from: json),
                   let convId = row["conversation_id"]?.stringValue,
                   !convId.isEmpty {
                    candidateConvIds.insert(convId)
                }
            }
            if bufferedCount > 0, let bufferedConvIds = try? await store.fetchBufferedAgentConversationIds() {
                candidateConvIds.formUnion(bufferedConvIds)
            }
            let busySet: Set<String>
            if !candidateConvIds.isEmpty, let filter = self.filterBusyConversations {
                busySet = await filter(candidateConvIds)
            } else {
                busySet = []
            }
            do {
                let batchSummary = try await store.applyInboundBatch(
                    inboundEntities,
                    isConversationBusy: { busySet.contains($0) },
                    allowNullifyMissingNullableFKs: false,
                    initialLocalSelfProfileCustomized: initialLocalSelfProfileCustomized
                )
                summary.merge(batchSummary)
            } catch {
                await onEvent?(.didEncounterFailure(ICloudSyncErrorMapper.map(error)))
                return
            }
        }

        if let found = newerSchemaFound {
            summary.encounteredNewerSchemaVersion = max(summary.encounteredNewerSchemaVersion ?? found, found)
        }

        if summary.hasChanges || summary.encounteredNewerSchemaVersion != nil {
            await onEvent?(.didApplyInbound(summary))
        }
    }

    private func processSentRecordZoneChanges(_ sent: CKSyncEngine.Event.SentRecordZoneChanges) async {
        var savedCount = 0
        var firstFailure: ICloudSyncFailure?
        var shouldRecreateZone = false
        var retryPendingIDs: [CKSyncEngine.PendingRecordZoneChange] = []
        var conflictSummary = ICloudSyncApplySummary()

        for savedRecord in sent.savedRecords {
            let recordName = savedRecord.recordID.recordName
            let systemFields = ICloudRecordCodec.archiveSystemFields(of: savedRecord)
            if savedRecord.recordType == ICloudSyncConstants.entityRecordType {
                if let info = inFlightEntities.removeValue(forKey: recordName) {
                    let modAt = (savedRecord[ICloudRecordCodec.FieldKey.clientModifiedAt] as? Int64) ?? info.changedAtMs
                    try? await store.markEntitySent(
                        table: info.table,
                        pk: info.pk,
                        recordName: recordName,
                        systemFieldsBlob: systemFields,
                        modifiedAt: modAt,
                        isDeleted: info.isDeleted,
                        contentHash: info.contentHash,
                        sentChangedAtMs: info.changedAtMs
                    )
                    savedCount += 1
                }
            } else if savedRecord.recordType == ICloudSyncConstants.mediaRecordType {
                if let sha = inFlightMedia.removeValue(forKey: recordName) {
                    mediaRetryCounts.removeValue(forKey: sha)
                    try? await store.markMediaUploaded(
                        sha256: sha,
                        recordName: recordName,
                        systemFieldsBlob: systemFields
                    )
                    savedCount += 1
                }
            }
        }

        for deletedID in sent.deletedRecordIDs {
            let recordName = deletedID.recordName
            if let sha = inFlightMedia.removeValue(forKey: recordName) {
                mediaRetryCounts.removeValue(forKey: sha)
                try? await store.markMediaDeleted(sha256: sha)
                savedCount += 1
            }
        }

        for failedSave in sent.failedRecordSaves {
            let record = failedSave.record
            let recordName = record.recordID.recordName
            let error = failedSave.error

            if error.code == .serverRecordChanged, let serverRecord = error.serverRecord {
                if record.recordType == ICloudSyncConstants.mediaRecordType {
                    // 内容寻址不可变媒体：直接采纳 serverRecord 的 systemFields 并标为已上传，不报错
                    if let sha = inFlightMedia.removeValue(forKey: recordName) {
                        mediaRetryCounts.removeValue(forKey: sha)
                        let systemFields = ICloudRecordCodec.archiveSystemFields(of: serverRecord)
                        try? await store.markMediaUploaded(
                            sha256: sha,
                            recordName: recordName,
                            systemFieldsBlob: systemFields
                        )
                        savedCount += 1
                    }
                    continue
                }
                if record.recordType == ICloudSyncConstants.entityRecordType,
                   let info = inFlightEntities.removeValue(forKey: recordName) {
                    if case .entity(let serverInbound) = ICloudRecordCodec.decodeEntityRecord(serverRecord) {
                        if let resolution = try? await store.resolveServerRecordConflict(
                            table: info.table,
                            pk: info.pk,
                            serverInbound: serverInbound,
                            sentChangedAtMs: info.changedAtMs
                        ) {
                            if resolution.winner != .local {
                                Self.recordConflictSummary(
                                    table: info.table,
                                    pk: info.pk,
                                    row: resolution.resolvedRow,
                                    into: &conflictSummary
                                )
                            }
                            if resolution.shouldPushBackToCloud {
                                retryPendingIDs.append(.saveRecord(serverRecord.recordID))
                            } else {
                                savedCount += 1
                            }
                        }
                    }
                    continue
                }
            }

            if error.code == .zoneNotFound {
                shouldRecreateZone = true
                if record.recordType == ICloudSyncConstants.entityRecordType,
                   let info = inFlightEntities.removeValue(forKey: recordName) {
                    let retries = (try? await store.bumpDirtyRetry(table: info.table, pk: info.pk)) ?? Self.maxRecordRetryCount
                    if retries < Self.maxRecordRetryCount {
                        retryPendingIDs.append(.saveRecord(record.recordID))
                    } else if firstFailure == nil {
                        firstFailure = ICloudSyncErrorMapper.mapCKError(error)
                    }
                } else if record.recordType == ICloudSyncConstants.mediaRecordType,
                          let sha = inFlightMedia.removeValue(forKey: recordName) {
                    let retries = (mediaRetryCounts[sha] ?? 0) + 1
                    mediaRetryCounts[sha] = retries
                    if retries < Self.maxRecordRetryCount {
                        retryPendingIDs.append(.saveRecord(record.recordID))
                    } else {
                        try? await store.markMediaUploadFailed(sha256: sha)
                        if firstFailure == nil {
                            firstFailure = ICloudSyncErrorMapper.mapCKError(error)
                        }
                    }
                }
                continue
            }

            if error.code == .unknownItem {
                // 清空过期 system_fields_blob 后按重试上限重排上传
                if record.recordType == ICloudSyncConstants.entityRecordType,
                   let info = inFlightEntities.removeValue(forKey: recordName) {
                    try? await store.clearEntitySystemFields(table: info.table, pk: info.pk)
                    let retries = (try? await store.bumpDirtyRetry(table: info.table, pk: info.pk)) ?? Self.maxRecordRetryCount
                    if retries < Self.maxRecordRetryCount {
                        retryPendingIDs.append(.saveRecord(record.recordID))
                    } else if firstFailure == nil {
                        firstFailure = ICloudSyncErrorMapper.mapCKError(error)
                    }
                } else if record.recordType == ICloudSyncConstants.mediaRecordType,
                          let sha = inFlightMedia.removeValue(forKey: recordName) {
                    try? await store.clearMediaSystemFields(sha256: sha)
                    let retries = (mediaRetryCounts[sha] ?? 0) + 1
                    mediaRetryCounts[sha] = retries
                    if retries < Self.maxRecordRetryCount {
                        retryPendingIDs.append(.saveRecord(record.recordID))
                    } else {
                        try? await store.markMediaUploadFailed(sha256: sha)
                        if firstFailure == nil {
                            firstFailure = ICloudSyncErrorMapper.mapCKError(error)
                        }
                    }
                }
                continue
            }

            if let info = inFlightEntities.removeValue(forKey: recordName) {
                _ = try? await store.bumpDirtyRetry(table: info.table, pk: info.pk)
            } else if let sha = inFlightMedia.removeValue(forKey: recordName) {
                let retries = (mediaRetryCounts[sha] ?? 0) + 1
                mediaRetryCounts[sha] = retries
                if retries >= Self.maxRecordRetryCount {
                    try? await store.markMediaUploadFailed(sha256: sha)
                }
            }

            if firstFailure == nil {
                firstFailure = ICloudSyncErrorMapper.mapCKError(error)
            }
        }

        // 处理失败的记录删除（主要是媒体清理）
        for (recordID, error) in sent.failedRecordDeletes {
            let recordName = recordID.recordName
            if error.code == .unknownItem {
                if let sha = inFlightMedia.removeValue(forKey: recordName) {
                    mediaRetryCounts.removeValue(forKey: sha)
                    try? await store.markMediaDeleted(sha256: sha)
                    savedCount += 1
                } else if let media = try? await store.fetchMediaState(byRecordName: recordName) {
                    mediaRetryCounts.removeValue(forKey: media.sha256)
                    try? await store.markMediaDeleted(sha256: media.sha256)
                    savedCount += 1
                }
                continue
            }
            if error.code == .zoneNotFound {
                shouldRecreateZone = true
            }
            if let sha = inFlightMedia.removeValue(forKey: recordName) {
                let retries = (mediaRetryCounts[sha] ?? 0) + 1
                mediaRetryCounts[sha] = retries
                if error.code == .zoneNotFound && retries < Self.maxRecordRetryCount {
                    retryPendingIDs.append(.deleteRecord(recordID))
                }
            }
            if firstFailure == nil {
                firstFailure = ICloudSyncErrorMapper.mapCKError(error)
            }
        }

        if shouldRecreateZone {
            try? await store.clearAllSystemFieldsForZoneReset()
            syncEngine?.state.add(pendingDatabaseChanges: [.saveZone(CKRecordZone(zoneID: ICloudSyncConstants.zoneID))])
        }
        if !retryPendingIDs.isEmpty {
            syncEngine?.state.add(pendingRecordZoneChanges: retryPendingIDs)
        }

        lastSendRoundSavedCount += savedCount
        if firstFailure != nil {
            lastSendRoundHadFailure = true
        }

        if conflictSummary.hasChanges {
            await onEvent?(.didApplyInbound(conflictSummary))
        }

        if savedCount > 0 {
            try? await store.saveInt64State(
                key: ICloudSyncConstants.StateKey.lastSyncedAtMs,
                value: Int64.nowUnixMilliseconds()
            )
        }

        await onEvent?(.didCompleteSend(savedCount: savedCount, failure: firstFailure))
    }

    private static func recordConflictSummary(
        table: String,
        pk: String,
        row: [String: BackupJSONValue]?,
        into summary: inout ICloudSyncApplySummary
    ) {
        summary.affectedTables.insert(table)
        summary.pulledChangeCount += 1
        if table == "contacts" {
            summary.affectedContactIds.insert(pk)
        } else if let cid = row?["contact_id"]?.stringValue, !cid.isEmpty {
            summary.affectedContactIds.insert(cid)
        } else if let cid = row?["last_contact_id"]?.stringValue, !cid.isEmpty {
            summary.affectedContactIds.insert(cid)
        }
        if table == "self_profiles" || table == "self_style_samples" || (table == "social_snapshots" && row?["owner_type"]?.stringValue == "self") {
            summary.didUpdateSelfProfile = true
        }
        if table == "app_settings" && pk == "social_media_analysis" {
            summary.didUpdateDeepDivePolicy = true
        }
        if table == "app_settings" && pk == "self_profile_customized" {
            summary.didUpdateSelfProfile = true
        }
        if table == "agent_conversations" || table == "agent_messages" {
            summary.didUpdateAgentData = true
        }
    }

    fileprivate func buildNextRecordZoneChangeBatch(
        _ context: CKSyncEngine.SendChangesContext,
        from sourceEngine: CKSyncEngine
    ) async -> CKSyncEngine.RecordZoneChangeBatch? {
        guard let engine = syncEngine, engine === sourceEngine else { return nil }
        let pending = engine.state.pendingRecordZoneChanges.filter { change in
            context.options.scope.contains(change)
        }
        guard !pending.isEmpty else { return nil }

        let zoneID = ICloudSyncConstants.zoneID
        let deviceId = (try? await store.loadDeviceId()) ?? "dev_unknown"
        var filteredPending: [CKSyncEngine.PendingRecordZoneChange] = []
        var staleChanges: [CKSyncEngine.PendingRecordZoneChange] = []

        let dirtyBatch = (try? await store.fetchDirtyBatch(
            limit: Self.entityBatchLimit,
            maxRetryCount: Self.maxRecordRetryCount
        )) ?? []
        var dirtyByRecordName: [String: ICloudDirtyEntry] = [:]
        for entry in dirtyBatch where entry.retryCount < Self.maxRecordRetryCount {
            let meta = try? await store.fetchMeta(table: entry.tableName, pk: entry.rowPK)
            let name = meta?.recordName ?? ICloudRecordCodec.entityRecordName(table: entry.tableName, rowPK: entry.rowPK)
            dirtyByRecordName[name] = entry
        }

        let mediaUploads = syncMediaEnabled ? ((try? await store.fetchPendingMediaUploads(limit: Self.mediaBatchLimit)) ?? []) : []
        let mediaUploadByRecordName = Dictionary(
            uniqueKeysWithValues: mediaUploads
                .filter { (mediaRetryCounts[$0.sha256] ?? 0) < Self.maxRecordRetryCount }
                .map { ($0.recordName, $0) }
        )

        var entityCandidates: [CKRecord.ID: ICloudDirtyEntry] = [:]
        var mediaCandidates: [CKRecord.ID: ICloudMediaStateEntry] = [:]

        for change in pending {
            switch change {
            case .saveRecord(let recordID):
                guard recordID.zoneID == zoneID else { continue }
                let name = recordID.recordName

                if let entry = dirtyByRecordName[name] {
                    entityCandidates[recordID] = entry
                    filteredPending.append(change)
                } else if let media = mediaUploadByRecordName[name] {
                    guard let fileURL = appPaths.resolveUploadURL(for: media.relativePath),
                          FileManager.default.fileExists(atPath: fileURL.path) else {
                        try? await store.markMediaUploadFailed(sha256: media.sha256)
                        staleChanges.append(change)
                        continue
                    }
                    mediaCandidates[recordID] = media
                    filteredPending.append(change)
                } else {
                    // 不再在脏表或媒体待传集合中的陈旧 pending，及时清理
                    staleChanges.append(change)
                }

            case .deleteRecord(let recordID):
                guard recordID.zoneID == zoneID else { continue }
                if let media = try? await store.fetchMediaState(byRecordName: recordID.recordName),
                   media.uploadState == "delete_pending",
                   (mediaRetryCounts[media.sha256] ?? 0) < Self.maxRecordRetryCount {
                    inFlightMedia[recordID.recordName] = media.sha256
                    filteredPending.append(change)
                } else {
                    staleChanges.append(change)
                }

            @unknown default:
                continue
            }
        }

        if !staleChanges.isEmpty {
            engine.state.remove(pendingRecordZoneChanges: staleChanges)
        }

        guard !filteredPending.isEmpty else { return nil }
        let immutableEntityCandidates = entityCandidates
        let immutableMediaCandidates = mediaCandidates
        return await CKSyncEngine.RecordZoneChangeBatch(pendingChanges: filteredPending) { [weak self] recordID in
            guard let self else { return nil }
            return await self.encodeRecordOnDemand(
                recordID: recordID,
                deviceId: deviceId,
                zoneID: zoneID,
                entityEntry: immutableEntityCandidates[recordID],
                mediaEntry: immutableMediaCandidates[recordID]
            )
        }
    }

    /// 按需在 `recordProvider` 回调内编码单条记录、生成临时文件并登记 `inFlight*`。
    private func encodeRecordOnDemand(
        recordID: CKRecord.ID,
        deviceId: String,
        zoneID: CKRecordZone.ID,
        entityEntry: ICloudDirtyEntry?,
        mediaEntry: ICloudMediaStateEntry?
    ) async -> CKRecord? {
        let name = recordID.recordName
        if let entry = entityEntry {
            let meta = try? await store.fetchMeta(table: entry.tableName, pk: entry.rowPK)
            let isDelete = (entry.op == "delete")
            let row = isDelete ? nil : (try? await store.fetchRow(table: entry.tableName, pk: entry.rowPK))
            let effectiveIsDeleted = isDelete || (row == nil)
            let hash = row.map { ICloudRecordCodec.contentHash(for: $0) }

            guard let encoded = try? ICloudRecordCodec.encodeEntityRecord(
                table: entry.tableName,
                rowPK: entry.rowPK,
                recordName: name,
                systemFieldsBlob: meta?.systemFieldsBlob,
                payloadRow: row,
                isDeleted: effectiveIsDeleted,
                clientModifiedAt: entry.changedAtMs,
                originDeviceId: deviceId,
                zoneID: zoneID
            ) else {
                return nil
            }
            if let tempURL = encoded.tempAssetURL {
                tempAssetURLs.append(tempURL)
            }
            inFlightEntities[name] = (
                table: entry.tableName,
                pk: entry.rowPK,
                changedAtMs: entry.changedAtMs,
                contentHash: hash,
                isDeleted: effectiveIsDeleted
            )
            return encoded.record
        }

        if let media = mediaEntry {
            guard let fileURL = appPaths.resolveUploadURL(for: media.relativePath),
                  FileManager.default.fileExists(atPath: fileURL.path) else {
                try? await store.markMediaUploadFailed(sha256: media.sha256)
                return nil
            }
            let record = ICloudRecordCodec.encodeMediaRecord(
                sha256: media.sha256,
                recordName: name,
                fileExt: media.fileExt,
                fileURL: fileURL,
                byteCount: media.byteCount,
                systemFieldsBlob: media.systemFieldsBlob,
                zoneID: zoneID
            )
            inFlightMedia[name] = media.sha256
            return record
        }

        return nil
    }

    private func cleanupTempAssets() {
        let urls = tempAssetURLs
        tempAssetURLs.removeAll()
        for url in urls {
            try? FileManager.default.removeItem(at: url)
        }
    }
}

// MARK: - CKSyncEngineDelegate Bridge

private final class DelegateBridge: NSObject, CKSyncEngineDelegate, @unchecked Sendable {
    private weak var adapter: ICloudSyncEngineAdapter?

    init(adapter: ICloudSyncEngineAdapter) {
        self.adapter = adapter
    }

    func handleEvent(_ event: CKSyncEngine.Event, syncEngine: CKSyncEngine) async {
        await adapter?.handleEngineEvent(event, from: syncEngine)
    }

    func nextRecordZoneChangeBatch(
        _ context: CKSyncEngine.SendChangesContext,
        syncEngine: CKSyncEngine
    ) async -> CKSyncEngine.RecordZoneChangeBatch? {
        await adapter?.buildNextRecordZoneChangeBatch(context, from: syncEngine)
    }
}
