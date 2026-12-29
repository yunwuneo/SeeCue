import Foundation
import Observation

// MARK: - Apple Native Social Collect Job Coordinator

/// 原生 Apple 端社媒主页采集任务协调器（管理单个共享 `WKWebView` 采集弹窗生命周期）。
/// 任务状态在内存实时更新，并在完成/取消/失败时同步回写对应 `agent_messages.artifacts_json`，
/// 保证切页、重启或导出备份后卡片状态不丢失。
@Observable
@MainActor
public final class AppleSocialCollectJobCoordinator {
    public private(set) var jobsById: [String: SocialCollectJobState] = [:]
    public private(set) var activeJobId: String?

    private let repository: any DatabaseRepositoryProtocol
    private let socialCollector: any SocialCollectorServiceProtocol

    public init(
        repository: any DatabaseRepositoryProtocol,
        socialCollector: any SocialCollectorServiceProtocol
    ) {
        self.repository = repository
        self.socialCollector = socialCollector
    }

    // MARK: - Queries

    public func job(for jobId: String) -> SocialCollectJobState? {
        jobsById[jobId]
    }

    public func activeJob() -> SocialCollectJobState? {
        guard let activeJobId else { return nil }
        return jobsById[activeJobId]
    }

    public func latestJob(ownerType: SocialOwnerType, contactId: String?) -> SocialCollectJobState? {
        let normalizedContactId = ownerType == .selfProfile ? "" : (contactId ?? "")
        return jobsById.values
            .filter { $0.ownerType == ownerType && $0.contactId == normalizedContactId }
            .sorted { $0.updatedAt > $1.updatedAt }
            .first
    }

    public func busyWithOtherOwner(ownerType: SocialOwnerType, contactId: String?) -> SocialCollectJobState? {
        guard let current = activeJob(), current.status == .collecting || current.windowVisible else {
            return nil
        }
        let targetContactId = ownerType == .selfProfile ? "" : (contactId ?? "")
        if current.ownerType == ownerType && current.contactId == targetContactId {
            return nil
        }
        return current
    }

    public func isBusy() -> Bool {
        guard let current = activeJob() else { return false }
        return current.status == .collecting || current.windowVisible
    }

    /// 当历史消息中的采集任务在 App 重启或备份恢复后重新打开时，补注册回内存表。
    public func ensureRegistered(_ job: SocialCollectJobState) {
        if jobsById[job.jobId] == nil {
            jobsById[job.jobId] = job
        }
    }

    public func hasSavedLogin(for platform: SocialPlatform) async -> Bool {
        await socialCollector.hasSavedLogin(for: platform)
    }

    // MARK: - Job Creation

    /// 创建 100% 对齐 TS `SocialCollectJobState` 契约的初始待操作任务。
    public func createPendingJob(
        ownerType: SocialOwnerType,
        contactId: String?,
        contactNickname: String?,
        platform: SocialPlatform,
        inputUrl: String,
        resolvedUrl: String,
        requestedSections: [SocialSectionKey: Bool],
        maxItemsPerSection: Int?,
        hasSavedLogin: Bool
    ) throws -> SocialCollectJobState {
        if let current = activeJob() {
            if current.status == .collecting || current.windowVisible {
                throw AppError.socialCollectionFailed(
                    "当前已有正在进行的主页读取任务（\(current.contactNickname) · \(current.platform.displayName)），请先完成或取消。"
                )
            }
            if Self.isBusyStatus(current.status) {
                var stale = current
                let now = Int64.nowUnixMilliseconds()
                stale.status = .cancelled
                stale.windowVisible = false
                stale.waitMessage = nil
                stale.updatedAt = now
                stale.finishedAt = now
                stale.logs.append(SocialCollectLogEntry(ts: now, level: .warn, text: "已发起新的主页读取任务，自动取消上一个未打开的待确认任务。"))
                Self.trimLogs(&stale.logs)
                jobsById[stale.jobId] = stale
                if activeJobId == stale.jobId { activeJobId = nil }
            }
        }

        let now = Int64.nowUnixMilliseconds()
        let jobId = "sjob_\(UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "").prefix(16))"
        let normalizedContactId = ownerType == .selfProfile ? "" : (contactId ?? "")
        let resolvedOwnerId = ownerType == .selfProfile ? "default" : normalizedContactId
        let trimmedNickname = (contactNickname ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let finalNickname: String
        if ownerType == .selfProfile {
            finalNickname = "我的画像"
        } else {
            finalNickname = trimmedNickname.isEmpty ? "联系人" : trimmedNickname
        }

        var sectionFlags: [String: Bool] = [:]
        for key in SocialSectionKey.allCases {
            if key == .recommends && platform != .douyin {
                sectionFlags[key.rawValue] = false
            } else {
                sectionFlags[key.rawValue] = requestedSections[key] ?? false
            }
        }
        let sectionProgress = SocialCollectJobState.defaultSectionProgress(
            for: sectionFlags,
            platform: platform
        )

        let waitMessage = hasSavedLogin
            ? "请点击下方按钮打开应用内网页读取主页，确认加载完成后点右上角「提取」。"
            : "尚未检测到\(platform.displayName)登录态。请点击下方按钮在应用内网页中登录后，再点右上角「提取」。"

        let initialJob = SocialCollectJobState(
            jobId: jobId,
            ownerType: ownerType,
            ownerId: resolvedOwnerId,
            ownerLabel: finalNickname,
            contactId: normalizedContactId,
            contactNickname: finalNickname,
            platform: platform,
            inputUrl: inputUrl,
            resolvedUrl: resolvedUrl,
            requestedSections: sectionFlags,
            status: .waitingForUser,
            phase: .navigating,
            browserMode: .visible,
            windowVisible: false,
            maxItemsPerSection: maxItemsPerSection,
            waitUrl: resolvedUrl,
            waitReason: hasSavedLogin ? .unknown : .login,
            waitMessage: waitMessage,
            currentUrl: resolvedUrl,
            sectionProgress: sectionProgress,
            logs: [
                SocialCollectLogEntry(
                    ts: now,
                    level: .info,
                    text: "已准备好读取\(platform.displayName)主页，等待你在应用内网页中确认并提取。"
                ),
            ],
            startedAt: now,
            updatedAt: now,
            finishedAt: nil
        )

        jobsById[jobId] = initialJob
        activeJobId = jobId
        return initialJob
    }

    // MARK: - UI Lifecycle Callbacks

    public func markSheetOpened(jobId: String) {
        guard var job = jobsById[jobId] else { return }
        let now = Int64.nowUnixMilliseconds()
        job.windowVisible = true
        if job.status == .failed || job.status == .cancelled {
            job.status = .waitingForUser
            job.errorCode = nil
            job.errorMessage = nil
        }
        if job.status == .waitingForUser || job.status == .navigating || job.status == .launching {
            #if os(iOS)
            let extractAction = "提取此页"
            #else
            let extractAction = "提取当前页"
            #endif
            job.waitMessage = "已打开应用内网页，登录或加载完成后请点击右上角「\(extractAction)」。"
        }
        job.updatedAt = now
        job.logs.append(SocialCollectLogEntry(ts: now, level: .info, text: "已打开应用内网页窗口。"))
        Self.trimLogs(&job.logs)
        jobsById[jobId] = job
        activeJobId = jobId
    }

    /// 当用户通过下拉手势或 Esc 关闭采集 Sheet 且未完成提取时，释放 `windowVisible` 锁。
    public func markSheetClosedWithoutCompletion(jobId: String) {
        guard var job = jobsById[jobId] else { return }
        let now = Int64.nowUnixMilliseconds()
        job.windowVisible = false
        job.updatedAt = now
        job.logs.append(SocialCollectLogEntry(ts: now, level: .info, text: "已关闭应用内网页窗口。"))
        Self.trimLogs(&job.logs)
        jobsById[jobId] = job
    }

    /// 接收 `SocialLoginCollectorSheet` 提取的数据包，落盘快照与抽样封面，
    /// 更新内存任务状态为 `.completed` 并回写 `agent_messages.artifacts_json`。
    @discardableResult
    public func completeFromCollectedPayload(
        jobId: String,
        conversationId: String?,
        messageId: String?,
        artifactId: String?,
        payload: SocialCollectedPayload
    ) async throws -> SocialSnapshotRecord {
        guard var job = jobsById[jobId] else {
            throw AppError.recordNotFound("主页读取任务")
        }

        let collectingAt = Int64.nowUnixMilliseconds()
        job.status = .collecting
        job.phase = .profile
        job.windowVisible = false
        job.waitMessage = nil
        job.waitReason = nil
        job.currentUrl = payload.resolvedUrl
        job.updatedAt = collectingAt
        job.logs.append(SocialCollectLogEntry(ts: collectingAt, level: .info, text: "正在保存主页内容与抽样配图…"))
        Self.trimLogs(&job.logs)
        jobsById[jobId] = job

        do {
            let ownerId = job.ownerType == .selfProfile ? "default" : job.contactId
            let snapshot = try await socialCollector.buildSnapshot(
                from: payload,
                ownerType: job.ownerType,
                ownerId: ownerId
            )

            let finishedAt = Int64.nowUnixMilliseconds()
            var sectionCounts: [String: Int] = [:]
            var totalItems = 0
            for key in SocialSectionKey.allCases {
                let sec = snapshot.section(for: key)
                let count = sec?.items.count ?? 0
                sectionCounts[key.rawValue] = count
                totalItems += count
                if let sec {
                    job.sectionProgress[key.rawValue] = SocialCollectSectionProgress(
                        status: sec.status.rawValue,
                        count: count,
                        message: sec.statusMessage
                    )
                }
            }

            let meta = SocialCollectSnapshotMeta(
                id: snapshot.id,
                platform: snapshot.platform,
                nickname: snapshot.profile.nickname,
                sectionCounts: sectionCounts,
                totalItems: totalItems,
                status: snapshot.status,
                finishedEarly: false
            )

            job.status = .completed
            job.phase = .posts
            job.windowVisible = false
            job.resolvedUrl = snapshot.resolvedUrl
            job.currentUrl = snapshot.resolvedUrl
            job.snapshotId = snapshot.id
            job.snapshotMeta = meta
            job.errorCode = nil
            job.errorMessage = nil
            job.updatedAt = finishedAt
            job.finishedAt = finishedAt
            job.logs.append(
                SocialCollectLogEntry(
                    ts: finishedAt,
                    level: .info,
                    text: "读取完成，共保存 \(totalItems) 条内容。"
                )
            )
            Self.trimLogs(&job.logs)
            jobsById[jobId] = job
            if activeJobId == jobId { activeJobId = nil }

            await persistJobStateToArtifact(
                job: job,
                conversationId: conversationId,
                messageId: messageId,
                artifactId: artifactId
            )
            return snapshot
        } catch {
            await markFailed(
                jobId: jobId,
                conversationId: conversationId,
                messageId: messageId,
                artifactId: artifactId,
                message: error.localizedDescription
            )
            throw error
        }
    }

    public func markCancelled(
        jobId: String,
        conversationId: String?,
        messageId: String?,
        artifactId: String?
    ) async {
        guard var job = jobsById[jobId] else { return }
        let now = Int64.nowUnixMilliseconds()
        job.status = .cancelled
        job.windowVisible = false
        job.waitMessage = nil
        job.updatedAt = now
        job.finishedAt = now
        job.logs.append(SocialCollectLogEntry(ts: now, level: .warn, text: "已取消本次主页读取。"))
        Self.trimLogs(&job.logs)
        jobsById[jobId] = job
        if activeJobId == jobId { activeJobId = nil }

        await persistJobStateToArtifact(
            job: job,
            conversationId: conversationId,
            messageId: messageId,
            artifactId: artifactId
        )
    }

    public func markFailed(
        jobId: String,
        conversationId: String?,
        messageId: String?,
        artifactId: String?,
        message: String
    ) async {
        guard var job = jobsById[jobId] else { return }
        let now = Int64.nowUnixMilliseconds()
        let safeMessage = message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? "读取主页时遇到问题，请重试。"
            : message
        job.status = .failed
        job.windowVisible = false
        job.waitMessage = nil
        job.errorCode = "collect_failed"
        job.errorMessage = safeMessage
        job.updatedAt = now
        job.finishedAt = now
        job.logs.append(SocialCollectLogEntry(ts: now, level: .error, text: safeMessage))
        Self.trimLogs(&job.logs)
        jobsById[jobId] = job
        if activeJobId == jobId { activeJobId = nil }

        await persistJobStateToArtifact(
            job: job,
            conversationId: conversationId,
            messageId: messageId,
            artifactId: artifactId
        )
    }

    /// 将最新任务状态同步写回 `agent_messages.artifacts_json` 中对应的 `social_collect_job` 卡片。
    public func persistJobStateToArtifact(
        job: SocialCollectJobState,
        conversationId: String?,
        messageId: String?,
        artifactId: String?
    ) async {
        guard let messageId, !messageId.isEmpty else { return }
        guard let message = try? await repository.fetchAgentMessage(id: messageId) else { return }
        if let conversationId, !conversationId.isEmpty, message.conversationId != conversationId {
            return
        }

        var updatedArtifacts = message.artifacts
        var changed = false
        for idx in updatedArtifacts.indices {
            guard case .socialCollectJob(var item) = updatedArtifacts[idx] else { continue }
            let matchesArtifact = artifactId.map { !$0.isEmpty && item.id == $0 } ?? false
            let matchesJob = item.jobId == job.jobId
            if matchesArtifact || matchesJob {
                item.initialJob = job
                if let resolved = job.resolvedUrl, !resolved.isEmpty {
                    item.normalizedUrl = resolved
                }
                updatedArtifacts[idx] = .socialCollectJob(item)
                changed = true
                break
            }
        }
        guard changed else { return }
        _ = try? await repository.updateAgentMessage(
            id: messageId,
            patch: AgentMessagePatch(artifacts: .set(updatedArtifacts))
        )
    }

    public func clearInMemoryJobs() {
        jobsById.removeAll()
        activeJobId = nil
    }

    // MARK: - Helpers

    private static func isBusyStatus(_ status: SocialCollectJobStatus) -> Bool {
        switch status {
        case .launching, .navigating, .waitingForUser, .collecting:
            return true
        case .completed, .failed, .cancelled:
            return false
        }
    }

    private static func trimLogs(_ logs: inout [SocialCollectLogEntry], maxCount: Int = 20) {
        if logs.count > maxCount {
            logs = Array(logs.suffix(maxCount))
        }
    }
}

// MARK: - Apple Agent Host Adapter

/// 原生 Apple 宿主适配器：将 `AppleSocialCollectJobCoordinator`、`SocialCollectorService`、
/// `SocialSnapshotBuilder`、`AIConfigStoreProtocol` 与应用外观偏好回调统一桥接给 `AgentTools`。
public final class AppleAgentHostAdapter: AgentHostAdapter, Sendable {
    public let runtimePlatform: RuntimePlatform
    public let coordinator: AppleSocialCollectJobCoordinator
    public let socialCollector: any SocialCollectorServiceProtocol
    public let snapshotBuilder: SocialSnapshotBuilder
    public let configStore: any AIConfigStoreProtocol
    private let themeDidChange: (@Sendable (ThemePreference) async -> Void)?

    public init(
        runtimePlatform: RuntimePlatform = AppleAgentHostAdapter.currentRuntimePlatform,
        coordinator: AppleSocialCollectJobCoordinator,
        socialCollector: any SocialCollectorServiceProtocol,
        snapshotBuilder: SocialSnapshotBuilder,
        configStore: any AIConfigStoreProtocol,
        themeDidChange: (@Sendable (ThemePreference) async -> Void)? = nil
    ) {
        self.runtimePlatform = runtimePlatform
        self.coordinator = coordinator
        self.socialCollector = socialCollector
        self.snapshotBuilder = snapshotBuilder
        self.configStore = configStore
        self.themeDidChange = themeDidChange
    }

    public static var currentRuntimePlatform: RuntimePlatform {
        #if os(macOS)
        return .macos
        #else
        return .ios
        #endif
    }

    public func collectorBrowserStatus() async -> AgentCollectorBrowserStatus {
        let active = await MainActor.run { coordinator.activeJob() }
        return AgentCollectorBrowserStatus(
            available: true,
            browserName: "应用内网页",
            browserRunning: active != nil,
            windowVisible: active?.windowVisible ?? false
        )
    }

    public func startSocialCollect(_ request: AgentStartSocialCollectRequest) async throws -> SocialCollectJobState {
        let hasLogin = await socialCollector.hasSavedLogin(for: request.platform)
        return try await MainActor.run {
            try coordinator.createPendingJob(
                ownerType: request.ownerType,
                contactId: request.contactId,
                contactNickname: request.contactNickname,
                platform: request.platform,
                inputUrl: request.inputUrl,
                resolvedUrl: request.resolvedUrl,
                requestedSections: request.requestedSections,
                maxItemsPerSection: request.maxItemsPerSection,
                hasSavedLogin: hasLogin
            )
        }
    }

    public func socialCollectStatus(
        ownerType: SocialOwnerType,
        contactId: String?,
        jobId: String?
    ) async -> AgentSocialCollectStatusSnapshot {
        let (job, active, busyOther) = await MainActor.run { () -> (SocialCollectJobState?, SocialCollectJobState?, SocialCollectJobState?) in
            let matched = jobId.flatMap { coordinator.job(for: $0) }
                ?? coordinator.latestJob(ownerType: ownerType, contactId: contactId)
            let active = coordinator.activeJob()
            let busyOther = coordinator.busyWithOtherOwner(ownerType: ownerType, contactId: contactId)
            return (matched, active, busyOther)
        }

        let targetPlatform = job?.platform ?? active?.platform
        let savedLogin: Bool
        if let targetPlatform {
            savedLogin = await socialCollector.hasSavedLogin(for: targetPlatform)
        } else {
            savedLogin = false
        }

        let browser = AgentCollectorBrowserStatus(
            available: true,
            browserName: "应用内网页",
            browserRunning: active != nil,
            windowVisible: active?.windowVisible ?? false
        )

        return AgentSocialCollectStatusSnapshot(
            browser: browser,
            job: job,
            activeJob: active,
            busyWithOtherContact: busyOther,
            hasSavedLogin: savedLogin
        )
    }

    public func hasSavedLogin(for platform: SocialPlatform) async -> Bool {
        await socialCollector.hasSavedLogin(for: platform)
    }

    public func currentThemePreference() async -> ThemePreference {
        (try? await configStore.loadThemePreference()) ?? .system
    }

    public func applyThemePreference(_ preference: ThemePreference) async throws {
        try await configStore.saveThemePreference(preference)
        if let themeDidChange {
            await themeDidChange(preference)
        }
    }
}
