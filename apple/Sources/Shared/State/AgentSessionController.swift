import Foundation
import Observation
import SwiftUI

// MARK: - Supporting Types

public struct PendingImageAttachment: Identifiable, Sendable, Equatable {
    public let id: UUID
    public var data: Data
    public var mimeType: String

    public init(id: UUID = UUID(), data: Data, mimeType: String = "image/jpeg") {
        self.id = id
        self.data = data
        self.mimeType = mimeType
    }
}

public struct AgentConversationGroup: Identifiable, Sendable, Equatable {
    public let id: String
    public let title: String
    public let items: [AgentConversationSummary]

    public init(id: String, title: String, items: [AgentConversationSummary]) {
        self.id = id
        self.title = title
        self.items = items
    }
}

public struct SocialCollectSheetRequest: Identifiable {
    public let id = UUID()
    public let jobId: String
    public let conversationId: String
    public let messageId: String
    public let artifactId: String
    public let presentation: SocialCollectorPresentation
    public let ownerType: SocialOwnerType
    public let contactId: String?

    public init(
        jobId: String,
        conversationId: String,
        messageId: String,
        artifactId: String,
        presentation: SocialCollectorPresentation,
        ownerType: SocialOwnerType,
        contactId: String?
    ) {
        self.jobId = jobId
        self.conversationId = conversationId
        self.messageId = messageId
        self.artifactId = artifactId
        self.presentation = presentation
        self.ownerType = ownerType
        self.contactId = contactId
    }
}

public enum SocialCollectAnalysisState: Equatable, Sendable {
    case idle
    case saving
    case analyzing
    case analyzed(createdCount: Int, previews: [AgentTraitPreview])
    case analyzedSelf(suggestionsCount: Int)
    case failed(message: String)
}

public enum AgentStagePhase: Equatable, Sendable {
    case loading
    case empty
    case idle
    case sending
    case streaming(step: Int, label: String?)
    case awaitingConfirmation(id: String)
    case failed(message: String)
}

// MARK: - AgentSessionController

/// 「问问 SeeCue」全局会话状态与流式交互控制器。
/// 与 `AppStore` 解耦：通过注入回调触发全局数据刷新与轻提示。
@Observable
@MainActor
public final class AgentSessionController {
    public static let maxDraftImages = AgentEngine.maxImagesPerTurn

    // MARK: Dependencies

    public let repository: any DatabaseRepositoryProtocol
    public let mediaStore: any MediaStoreProtocol
    public let engine: AgentEngine
    public let socialCollectCoordinator: AppleSocialCollectJobCoordinator
    public let socialSnapshotBuilder: SocialSnapshotBuilder
    private let onDataInvalidated: @MainActor ([AgentInvalidatedScope], [String]) async -> Void
    private let onShowToast: @MainActor (String) -> Void
    public var onStreamFinished: ((String) -> Void)?
    public var onRequestPrivacyPolicy: (@MainActor (Bool) async -> Bool)?
    public var onRequestAIConsent: (@MainActor (AIConsentMissingReason, [String], [AIConsentEndpointInfo]) async -> Bool)?
    public var onRequestSocialCollectNotice: (@MainActor () async -> Bool)?

    // MARK: Conversation & Message State

    public var conversations: [AgentConversationSummary] = []
    public var activeConversation: AgentConversationRecord?
    public var messages: [AgentMessageRecord] = []
    public var focusContactId: String?

    public var isLoadingConversations: Bool = false
    public var isLoadingMessages: Bool = false
    public var hasLoadedInitial: Bool = false

    // MARK: Draft & Composer State

    public var draftText: String = ""
    public var draftImages: [PendingImageAttachment] = []
    public var pendingCoachHandoff: AgentCoachHandoffDraft?
    public var isComposerFocused: Bool = false
    public var composerFocusTrigger: Int = 0
    public var scrollToBottomTrigger: Int = 0
    public var softScrollToBottomTrigger: Int = 0
    public var pendingPhotoPickerTrigger: Int = 0
    public var transientLimitHint: String?

    // MARK: Streaming State

    public var streamingConversationId: String?
    public var liveStatusLabel: String?
    public var liveStatusStep: Int = 0
    public var liveTraces: [AgentToolTraceItem] = []
    public var liveArtifacts: [AgentArtifact] = []
    public var liveContent: String = ""
    public private(set) var activeAssistantMessageId: String?

    // MARK: Confirmation & Social Sheet State

    public var pendingConfirmIds: Set<String> = []
    public var confirmErrorsById: [String: String] = [:]
    public var activeSocialCollectSheetRequest: SocialCollectSheetRequest?
    public var socialCollectAnalysisByArtifactId: [String: SocialCollectAnalysisState] = [:]
    public var socialCollectSavedLoginByPlatform: [SocialPlatform: Bool] = [:]

    // MARK: Private Runtime State

    private var streamTask: Task<Void, Never>?
    private var stashedCollectedPayload: SocialCollectedPayload?
    private var stashedCollectedRequestId: UUID?
    private var lastPresentedSocialRequest: SocialCollectSheetRequest?
    private var attachmentCache: [String: Data] = [:]
    private var transientHintTask: Task<Void, Never>?

    // MARK: Init

    public init(
        repository: any DatabaseRepositoryProtocol,
        mediaStore: any MediaStoreProtocol,
        engine: AgentEngine,
        socialCollectCoordinator: AppleSocialCollectJobCoordinator,
        socialSnapshotBuilder: SocialSnapshotBuilder,
        onDataInvalidated: @escaping @MainActor ([AgentInvalidatedScope], [String]) async -> Void,
        onShowToast: @escaping @MainActor (String) -> Void
    ) {
        self.repository = repository
        self.mediaStore = mediaStore
        self.engine = engine
        self.socialCollectCoordinator = socialCollectCoordinator
        self.socialSnapshotBuilder = socialSnapshotBuilder
        self.onDataInvalidated = onDataInvalidated
        self.onShowToast = onShowToast
    }

    // MARK: Computed Properties

    public var isStreaming: Bool {
        streamingConversationId != nil
    }

    public func isBusy(conversationId: String) -> Bool {
        streamingConversationId == conversationId
    }

    public var hasAnyBusyConversation: Bool {
        streamingConversationId != nil
    }

    public var isStreamingCurrentConversation: Bool {
        guard let activeId = activeConversation?.id else {
            return streamingConversationId != nil && messages.last?.status == .streaming
        }
        return streamingConversationId == activeId
    }

    public var pendingConfirmationArtifact: AgentConfirmationArtifact? {
        for message in messages.reversed() {
            for artifact in message.artifacts {
                if case .confirmation(let conf) = artifact, conf.status == .pending {
                    let now = Int64.nowUnixMilliseconds()
                    if conf.expiresAt > now {
                        return conf
                    }
                }
            }
        }
        return nil
    }

    public var hasPendingConfirmation: Bool {
        pendingConfirmationArtifact != nil
    }

    public var stagePhase: AgentStagePhase {
        if isLoadingMessages && messages.isEmpty && activeConversation != nil {
            return .loading
        }
        if !hasLoadedInitial && isLoadingConversations {
            return .loading
        }
        if let pending = pendingConfirmationArtifact {
            return .awaitingConfirmation(id: pending.confirmationId)
        }
        if isStreamingCurrentConversation {
            if liveContent.isEmpty && liveTraces.isEmpty && liveArtifacts.isEmpty {
                return .sending
            }
            return .streaming(step: max(1, liveStatusStep), label: liveStatusLabel)
        }
        if messages.isEmpty {
            return .empty
        }
        if let last = messages.last, last.role == .assistant, last.status == .error {
            return .failed(message: last.errorMessage ?? "这次没连上，再试一次吧")
        }
        return .idle
    }

    // MARK: - Bootstrap & Loading

    public func bootstrapIfNeeded() async {
        guard !hasLoadedInitial else { return }
        await loadConversations()
        hasLoadedInitial = true
    }

    public func loadConversations(limit: Int = 80) async {
        isLoadingConversations = true
        defer { isLoadingConversations = false }
        do {
            conversations = try await repository.listAgentConversations(limit: limit)
            if let activeId = activeConversation?.id,
               !conversations.contains(where: { $0.id == activeId }) {
                activeConversation = nil
                messages = []
            }
        } catch {
            onShowToast("读取历史对话失败，请稍后重试")
        }
    }

    /// 从 iCloud 增量同步结果安全刷新会话列表与当前打开会话的消息；
    /// 绝不打断正在流式输出的会话，也不重置输入框焦点或草稿。
    public func refreshFromSync() async {
        guard let reloadedConversations = try? await repository.listAgentConversations(limit: 80) else {
            return
        }
        conversations = reloadedConversations

        guard let activeId = activeConversation?.id else { return }
        if isBusy(conversationId: activeId) {
            return
        }

        if let updatedRecord = try? await repository.fetchAgentConversation(id: activeId) {
            activeConversation = updatedRecord
            focusContactId = updatedRecord.lastContactId
            if let reloadedMessages = try? await repository.listAgentMessages(conversationId: activeId, limit: nil) {
                messages = reloadedMessages
                hydrateSocialCollectAnalysisStates(in: reloadedMessages)
            }
        } else if !reloadedConversations.contains(where: { $0.id == activeId }) {
            activeConversation = nil
            messages = []
            focusContactId = nil
            confirmErrorsById.removeAll()
            socialCollectAnalysisByArtifactId.removeAll()
        }
    }

    /// 历史对话分组（无搜索词时：置顶 / 今天 / 最近 7 天 / 更早；搜索时平铺结果）。
    public func groupedConversations(query: String, contacts: [ContactSummary] = []) -> [AgentConversationGroup] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let nicknameById = Dictionary(uniqueKeysWithValues: contacts.map { ($0.id, $0.nickname) })

        if !trimmed.isEmpty {
            let matched = conversations.filter { item in
                if item.title.lowercased().contains(trimmed) { return true }
                let nick = item.lastContactNickname ?? item.lastContactId.flatMap { nicknameById[$0] } ?? ""
                if nick.lowercased().contains(trimmed) { return true }
                if let preview = item.lastMessagePreview, preview.lowercased().contains(trimmed) { return true }
                return false
            }
            return matched.isEmpty ? [] : [AgentConversationGroup(id: "search", title: "找到的对话", items: matched)]
        }

        let calendar = Calendar.current
        let now = Date()
        let startOfToday = calendar.startOfDay(for: now)
        let sevenDaysAgo = calendar.date(byAdding: .day, value: -6, to: startOfToday) ?? startOfToday

        var pinned: [AgentConversationSummary] = []
        var today: [AgentConversationSummary] = []
        var recentWeek: [AgentConversationSummary] = []
        var earlier: [AgentConversationSummary] = []

        for item in conversations {
            if item.pinned {
                pinned.append(item)
                continue
            }
            let updatedDate = item.updatedAt.unixMillisecondsDate
            if updatedDate >= startOfToday {
                today.append(item)
            } else if updatedDate >= sevenDaysAgo {
                recentWeek.append(item)
            } else {
                earlier.append(item)
            }
        }

        var groups: [AgentConversationGroup] = []
        if !pinned.isEmpty {
            groups.append(AgentConversationGroup(id: "pinned", title: "置顶", items: pinned))
        }
        if !today.isEmpty {
            groups.append(AgentConversationGroup(id: "today", title: "今天", items: today))
        }
        if !recentWeek.isEmpty {
            groups.append(AgentConversationGroup(id: "week", title: "最近 7 天", items: recentWeek))
        }
        if !earlier.isEmpty {
            groups.append(AgentConversationGroup(id: "earlier", title: "更早", items: earlier))
        }
        return groups
    }

    // MARK: - Conversation Management

    public func startNewConversation(
        focusContactId: String? = nil,
        pendingCoachHandoff: AgentCoachHandoffDraft? = nil
    ) {
        activeConversation = nil
        messages = []
        draftText = ""
        draftImages = []
        self.pendingCoachHandoff = pendingCoachHandoff
        self.focusContactId = focusContactId ?? pendingCoachHandoff?.contactId
        if streamingConversationId == nil {
            clearLiveState()
        }
        confirmErrorsById.removeAll()
        socialCollectAnalysisByArtifactId.removeAll()
        composerFocusTrigger += 1
    }

    public func clearPendingCoachHandoff() {
        pendingCoachHandoff = nil
    }

    public func selectConversation(id: String) async {
        if activeConversation?.id == id && !messages.isEmpty {
            scrollToBottomTrigger += 1
            return
        }
        isLoadingMessages = true
        defer { isLoadingMessages = false }

        do {
            guard let record = try await repository.fetchAgentConversation(id: id) else {
                onShowToast("找不到这段对话，可能已被删除")
                await loadConversations()
                return
            }
            let loadedMessages = try await repository.listAgentMessages(conversationId: id, limit: nil)
            activeConversation = record
            messages = loadedMessages
            focusContactId = record.lastContactId
            pendingCoachHandoff = nil
            if streamingConversationId == id {
                syncLiveIntoActiveAssistantMessage(isViewing: true)
            } else {
                // 不清空正在后台流式运行中的 live 状态，避免切走再切回原会话时进度与内容断裂。
                if streamingConversationId == nil {
                    clearLiveState()
                }
            }
            hydrateSocialCollectAnalysisStates(in: loadedMessages)
            scrollToBottomTrigger += 1
            await refreshSavedLoginStatuses(in: loadedMessages)
        } catch {
            onShowToast("加载对话记录失败，请重试")
        }
    }

    public func renameConversation(id: String, title rawTitle: String) async {
        let trimmed = String(rawTitle.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
        guard !trimmed.isEmpty else { return }
        do {
            guard let updated = try await repository.updateAgentConversation(
                id: id,
                title: trimmed,
                pinned: nil,
                lastContactId: .unchanged
            ) else { return }
            if activeConversation?.id == id {
                activeConversation = updated
            }
            await loadConversations()
        } catch {
            onShowToast("重命名失败，请稍后重试")
        }
    }

    public func togglePinConversation(id: String) async {
        let currentPinned = conversations.first(where: { $0.id == id })?.pinned
            ?? (activeConversation?.id == id ? activeConversation?.pinned : false)
            ?? false
        let nextPinned = !currentPinned
        do {
            guard let updated = try await repository.updateAgentConversation(
                id: id,
                title: nil,
                pinned: nextPinned,
                lastContactId: .unchanged
            ) else { return }
            if activeConversation?.id == id {
                activeConversation = updated
            }
            await loadConversations()
            onShowToast(nextPinned ? "已置顶" : "已取消置顶")
        } catch {
            onShowToast("操作失败，请稍后重试")
        }
    }

    public func deleteConversation(id: String) async {
        if streamingConversationId == id {
            await stopStreaming()
        }
        do {
            let deleted = try await repository.deleteAgentConversation(id: id)
            guard deleted else { return }
            conversations.removeAll { $0.id == id }
            if activeConversation?.id == id {
                activeConversation = nil
                messages = []
                focusContactId = nil
                if streamingConversationId == nil {
                    clearLiveState()
                }
            }
            onShowToast("已删除这段对话")
        } catch {
            onShowToast("删除失败，请稍后重试")
        }
    }

    public func setFocusContact(id: String?) {
        focusContactId = id
        if let convId = activeConversation?.id {
            let patch: NullablePatch<String> = id.map { .set($0) } ?? .clear
            Task {
                if let updated = try? await repository.updateAgentConversation(
                    id: convId,
                    title: nil,
                    pinned: nil,
                    lastContactId: patch
                ) {
                    if self.activeConversation?.id == convId {
                        self.activeConversation = updated
                    }
                    await self.loadConversations()
                }
            }
        }
    }

    // MARK: - Draft Helpers

    public func addDraftImages(_ dataItems: [Data], mimeType: String = "image/jpeg") {
        let remaining = Self.maxDraftImages - draftImages.count
        guard remaining > 0 else {
            showTransientLimitHint("最多附 \(Self.maxDraftImages) 张截图")
            return
        }
        let slice = Array(dataItems.prefix(remaining))
        for raw in slice {
            draftImages.append(PendingImageAttachment(data: raw, mimeType: mimeType))
        }
        if dataItems.count > remaining {
            showTransientLimitHint("最多附 \(Self.maxDraftImages) 张截图，已保留前 \(Self.maxDraftImages) 张")
        }
        PlatformHaptics.selection()
    }

    public func removeDraftImage(id: UUID) {
        draftImages.removeAll { $0.id == id }
        PlatformHaptics.selection()
    }

    public func prefillPrompt(_ text: String, focus: Bool = true) {
        draftText = text
        if focus {
            composerFocusTrigger += 1
        }
    }

    public func requestPhotoPickerForScreenshotFallback(prefill: String? = "这是 TA 的主页截图，帮我建档：") {
        if let prefill, draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            draftText = prefill
        }
        composerFocusTrigger += 1
        pendingPhotoPickerTrigger += 1
    }

    private func showTransientLimitHint(_ text: String) {
        transientHintTask?.cancel()
        withAnimation(.easeInOut(duration: 0.18)) {
            transientLimitHint = text
        }
        transientHintTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(2400))
            guard !Task.isCancelled else { return }
            withAnimation(.easeInOut(duration: 0.18)) {
                if self.transientLimitHint == text {
                    self.transientLimitHint = nil
                }
            }
        }
    }

    // MARK: - Send, Stream, Stop, Retry

    public func sendDraft() async {
        let text = draftText.trimmingCharacters(in: .whitespacesAndNewlines)
        let images = draftImages
        let handoff = pendingCoachHandoff
        guard !text.isEmpty || !images.isEmpty else { return }
        guard !hasPendingConfirmation else {
            onShowToast("请先处理上面的确认卡片")
            return
        }
        guard !isStreaming else {
            if !isStreamingCurrentConversation {
                onShowToast("上一条对话还在回复中，请先等它说完或回去停止")
            }
            return
        }

        draftText = ""
        draftImages = []
        pendingCoachHandoff = nil
        await sendMessage(
            content: text,
            attachments: images,
            handoffContext: handoff,
            restoreDraftOnFailure: true
        )
    }

    public func sendMessage(
        content rawContent: String,
        attachments: [PendingImageAttachment] = [],
        handoffContext: AgentCoachHandoffDraft? = nil,
        restoreDraftOnFailure: Bool = false
    ) async {
        await sendMessageInternal(
            content: rawContent,
            attachments: attachments,
            handoffContext: handoffContext,
            restoreDraftOnFailure: restoreDraftOnFailure,
            didRetryPrivacy: false,
            didRetryAIConsent: false
        )
    }

    private func sendMessageInternal(
        content rawContent: String,
        attachments: [PendingImageAttachment],
        handoffContext: AgentCoachHandoffDraft?,
        restoreDraftOnFailure: Bool,
        didRetryPrivacy: Bool,
        didRetryAIConsent: Bool
    ) async {
        let content = rawContent.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !content.isEmpty || !attachments.isEmpty else { return }
        guard attachments.count <= Self.maxDraftImages else {
            onShowToast("一次最多附带 \(Self.maxDraftImages) 张截图")
            if restoreDraftOnFailure, let handoffContext { pendingCoachHandoff = handoffContext }
            return
        }
        guard !hasPendingConfirmation else {
            onShowToast("请先处理上面的确认卡片")
            if restoreDraftOnFailure, let handoffContext { pendingCoachHandoff = handoffContext }
            return
        }
        guard !isStreaming else {
            if restoreDraftOnFailure {
                draftText = content
                draftImages = attachments
                if let handoffContext { pendingCoachHandoff = handoffContext }
            }
            if !isStreamingCurrentConversation {
                onShowToast("上一条对话还在回复中，请先等它说完或回去停止")
            }
            return
        }

        // 确保存在活跃会话
        let conversation: AgentConversationRecord
        let didCreateConversation: Bool
        if let existing = activeConversation {
            conversation = existing
            didCreateConversation = false
        } else {
            do {
                let created = try await repository.createAgentConversation(
                    title: "新对话",
                    lastContactId: handoffContext?.contactId ?? focusContactId
                )
                activeConversation = created
                conversation = created
                didCreateConversation = true
                await loadConversations()
            } catch {
                if restoreDraftOnFailure {
                    draftText = content
                    draftImages = attachments
                    if let handoffContext { pendingCoachHandoff = handoffContext }
                }
                onShowToast("创建对话失败，请稍后重试")
                return
            }
        }

        let convId = conversation.id
        streamingConversationId = convId
        liveStatusLabel = "正在理解你的问题…"
        liveStatusStep = 1
        liveTraces = []
        liveArtifacts = []
        liveContent = ""
        activeAssistantMessageId = nil

        // 乐观插入临时用户消息与占位的流式助手消息，避免发送闪烁
        let tempUserId = "tmp_u_\(UUID().uuidString.lowercased())"
        let tempAssistantId = "tmp_a_\(UUID().uuidString.lowercased())"
        let now = Int64.nowUnixMilliseconds()
        let optimisticArtifacts: [AgentArtifact] = handoffContext.map { draft in
            let hasContactBinding = !(draft.contactId?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
                && !(draft.simulationId?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
            return [
                .coachHandoff(
                    AgentCoachHandoffArtifact(
                        id: "tmp_ho_\(tempUserId)",
                        source: hasContactBinding ? "contact_coach" : "quick_cue_coach",
                        contactId: hasContactBinding ? draft.contactId : nil,
                        contactNickname: hasContactBinding ? draft.contactNickname : nil,
                        simulationId: hasContactBinding ? draft.simulationId : nil,
                        stageSnapshot: draft.stageSnapshot,
                        inputContext: draft.inputContext,
                        userGoal: draft.userGoal,
                        versionNumber: draft.version,
                        refinementInstruction: draft.output.refinement?.instruction,
                        output: draft.output
                    )
                )
            ]
        } ?? []
        let optimisticUser = AgentMessageRecord(
            id: tempUserId,
            conversationId: convId,
            role: .user,
            content: content,
            status: .completed,
            artifacts: optimisticArtifacts,
            createdAt: now,
            updatedAt: now
        )
        let optimisticAssistant = AgentMessageRecord(
            id: tempAssistantId,
            conversationId: convId,
            role: .assistant,
            content: "",
            status: .streaming,
            createdAt: now + 1,
            updatedAt: now + 1
        )
        messages.append(optimisticUser)
        messages.append(optimisticAssistant)
        scrollToBottomTrigger += 1

        do {
            let stream = try await engine.startTurn(
                conversationId: convId,
                content: content,
                imageDataList: attachments.map(\.data),
                activeContactId: focusContactId,
                handoffContext: handoffContext
            )

            streamTask?.cancel()
            streamTask = Task { @MainActor [weak self] in
                guard let self else { return }
                var startedUserMessageId: String?
                var pendingComplianceError: AgentComplianceErrorDetail?
                for await event in stream {
                    if case .runStarted(_, let userMsg, _) = event {
                        startedUserMessageId = userMsg.id
                    }
                    if let retryDetail = self.handleStreamEvent(
                        event,
                        conversationId: convId,
                        tempUserId: tempUserId,
                        tempAssistantId: tempAssistantId,
                        startedUserMessageId: startedUserMessageId
                    ) {
                        pendingComplianceError = retryDetail
                    }
                }
                if self.streamingConversationId == convId {
                    self.clearLiveState()
                    self.streamingConversationId = nil
                }
                if let pendingComplianceError {
                    await self.handleMidStreamComplianceRetry(
                        pendingComplianceError,
                        conversationId: convId,
                        didCreateConversation: didCreateConversation,
                        content: content,
                        attachments: attachments,
                        handoffContext: handoffContext,
                        restoreDraftOnFailure: restoreDraftOnFailure,
                        didRetryPrivacy: didRetryPrivacy,
                        didRetryAIConsent: didRetryAIConsent
                    )
                    return
                }
                await self.loadConversations()
                self.onStreamFinished?(convId)
            }
        } catch AppError.privacyPolicyRequired {
            // 回滚乐观消息并恢复用户输入草稿、附件与带入上下文
            messages.removeAll { $0.id == tempUserId || $0.id == tempAssistantId }
            clearLiveState()
            streamingConversationId = nil
            if draftText.isEmpty { draftText = content }
            if draftImages.isEmpty { draftImages = attachments }
            if pendingCoachHandoff == nil { pendingCoachHandoff = handoffContext }

            guard !didRetryPrivacy, let handler = onRequestPrivacyPolicy else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: convId,
                    didCreate: didCreateConversation
                )
                return
            }
            let accepted = await handler(true)
            guard accepted else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: convId,
                    didCreate: didCreateConversation
                )
                return
            }
            guard activeConversation?.id == convId else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: convId,
                    didCreate: didCreateConversation
                )
                return
            }
            if draftText == content { draftText = "" }
            if draftImages == attachments { draftImages = [] }
            if pendingCoachHandoff == handoffContext { pendingCoachHandoff = nil }
            await sendMessageInternal(
                content: content,
                attachments: attachments,
                handoffContext: handoffContext,
                restoreDraftOnFailure: restoreDraftOnFailure,
                didRetryPrivacy: true,
                didRetryAIConsent: didRetryAIConsent
            )
        } catch AppError.aiConsentRequired(let reason, let missingOrigins, let endpoints) {
            // 回滚乐观消息并恢复用户输入草稿、附件与带入上下文
            messages.removeAll { $0.id == tempUserId || $0.id == tempAssistantId }
            clearLiveState()
            streamingConversationId = nil
            if draftText.isEmpty { draftText = content }
            if draftImages.isEmpty { draftImages = attachments }
            if pendingCoachHandoff == nil { pendingCoachHandoff = handoffContext }

            guard !didRetryAIConsent, let handler = onRequestAIConsent else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: convId,
                    didCreate: didCreateConversation
                )
                return
            }
            let granted = await handler(reason, missingOrigins, endpoints)
            guard granted else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: convId,
                    didCreate: didCreateConversation
                )
                return
            }
            guard activeConversation?.id == convId else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: convId,
                    didCreate: didCreateConversation
                )
                return
            }
            if draftText == content { draftText = "" }
            if draftImages == attachments { draftImages = [] }
            if pendingCoachHandoff == handoffContext { pendingCoachHandoff = nil }
            await sendMessageInternal(
                content: content,
                attachments: attachments,
                handoffContext: handoffContext,
                restoreDraftOnFailure: restoreDraftOnFailure,
                didRetryPrivacy: didRetryPrivacy,
                didRetryAIConsent: true
            )
        } catch AppError.cancelled {
            messages.removeAll { $0.id == tempUserId || $0.id == tempAssistantId }
            clearLiveState()
            streamingConversationId = nil
            if restoreDraftOnFailure {
                if draftText.isEmpty { draftText = content }
                if draftImages.isEmpty { draftImages = attachments }
                if pendingCoachHandoff == nil { pendingCoachHandoff = handoffContext }
            }
        } catch {
            // 回滚乐观消息并恢复草稿与带入上下文
            messages.removeAll { $0.id == tempUserId || $0.id == tempAssistantId }
            clearLiveState()
            streamingConversationId = nil
            if restoreDraftOnFailure {
                if draftText.isEmpty { draftText = content }
                if draftImages.isEmpty { draftImages = attachments }
                if pendingCoachHandoff == nil { pendingCoachHandoff = handoffContext }
            }
            onShowToast(Self.friendlyErrorMessage(error))
            onStreamFinished?(convId)
        }
    }

    public func stopStreaming() async {
        guard let convId = streamingConversationId else { return }
        _ = await engine.stopRun(conversationId: convId)
    }

    public func retryMessage(_ message: AgentMessageRecord) async {
        guard !isStreamingCurrentConversation else { return }
        // 查找该条助手消息之前最近的一条用户消息
        guard let idx = messages.firstIndex(where: { $0.id == message.id }) else { return }
        var userMsg: AgentMessageRecord?
        if message.role == .user {
            userMsg = message
        } else if idx > 0 {
            userMsg = messages[..<idx].last(where: { $0.role == .user })
        }
        guard let userMsg else { return }
        let loadedImages = await loadPendingAttachments(from: userMsg.attachments)
        await sendMessage(content: userMsg.content, attachments: loadedImages, restoreDraftOnFailure: false)
    }

    public func regenerateLastAssistantMessage() async {
        guard let lastAssistant = messages.last(where: { $0.role == .assistant }) else { return }
        await retryMessage(lastAssistant)
    }

    public func editAndResendUserMessage(_ message: AgentMessageRecord) async {
        let loadedImages = await loadPendingAttachments(from: message.attachments)
        draftText = message.content
        draftImages = loadedImages
        composerFocusTrigger += 1
    }

    // MARK: - Stream Event Handling

    private func handleMidStreamComplianceRetry(
        _ detail: AgentComplianceErrorDetail,
        conversationId: String,
        didCreateConversation: Bool,
        content: String,
        attachments: [PendingImageAttachment],
        handoffContext: AgentCoachHandoffDraft?,
        restoreDraftOnFailure: Bool,
        didRetryPrivacy: Bool,
        didRetryAIConsent: Bool
    ) async {
        guard activeConversation?.id == conversationId else {
            await cleanupEmptyCreatedConversationIfNeeded(
                conversationId: conversationId,
                didCreate: didCreateConversation
            )
            await loadConversations()
            return
        }

        if draftText.isEmpty { draftText = content }
        if draftImages.isEmpty { draftImages = attachments }
        if pendingCoachHandoff == nil { pendingCoachHandoff = handoffContext }

        switch detail {
        case .privacyPolicyRequired:
            guard !didRetryPrivacy, let handler = onRequestPrivacyPolicy else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: conversationId,
                    didCreate: didCreateConversation
                )
                await loadConversations()
                return
            }
            let accepted = await handler(true)
            guard accepted else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: conversationId,
                    didCreate: didCreateConversation
                )
                await loadConversations()
                return
            }
            guard activeConversation?.id == conversationId else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: conversationId,
                    didCreate: didCreateConversation
                )
                await loadConversations()
                return
            }
            if draftText == content { draftText = "" }
            if draftImages == attachments { draftImages = [] }
            if pendingCoachHandoff == handoffContext { pendingCoachHandoff = nil }
            await sendMessageInternal(
                content: content,
                attachments: attachments,
                handoffContext: handoffContext,
                restoreDraftOnFailure: restoreDraftOnFailure,
                didRetryPrivacy: true,
                didRetryAIConsent: didRetryAIConsent
            )

        case .aiConsentRequired(let reason, let missingOrigins, let endpoints):
            guard !didRetryAIConsent, let handler = onRequestAIConsent else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: conversationId,
                    didCreate: didCreateConversation
                )
                await loadConversations()
                return
            }
            let granted = await handler(reason, missingOrigins, endpoints)
            guard granted else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: conversationId,
                    didCreate: didCreateConversation
                )
                await loadConversations()
                return
            }
            guard activeConversation?.id == conversationId else {
                await cleanupEmptyCreatedConversationIfNeeded(
                    conversationId: conversationId,
                    didCreate: didCreateConversation
                )
                await loadConversations()
                return
            }
            if draftText == content { draftText = "" }
            if draftImages == attachments { draftImages = [] }
            if pendingCoachHandoff == handoffContext { pendingCoachHandoff = nil }
            await sendMessageInternal(
                content: content,
                attachments: attachments,
                handoffContext: handoffContext,
                restoreDraftOnFailure: restoreDraftOnFailure,
                didRetryPrivacy: didRetryPrivacy,
                didRetryAIConsent: true
            )
        }
    }

    private func cleanupEmptyCreatedConversationIfNeeded(
        conversationId: String,
        didCreate: Bool
    ) async {
        guard didCreate else { return }
        let existingMessages = (try? await repository.listAgentMessages(conversationId: conversationId, limit: 1)) ?? []
        guard existingMessages.isEmpty else { return }
        _ = try? await repository.deleteAgentConversation(id: conversationId)
        conversations.removeAll { $0.id == conversationId }
        if activeConversation?.id == conversationId {
            activeConversation = nil
            messages = []
            if streamingConversationId == nil {
                clearLiveState()
            }
        }
    }

    @discardableResult
    private func handleStreamEvent(
        _ event: AgentStreamEvent,
        conversationId: String,
        tempUserId: String,
        tempAssistantId: String,
        startedUserMessageId: String? = nil
    ) -> AgentComplianceErrorDetail? {
        let isViewing = activeConversation?.id == conversationId

        switch event {
        case .runStarted(_, let userMessage, let assistantMessageId):
            activeAssistantMessageId = assistantMessageId
            guard isViewing else { return nil }
            if let uIdx = messages.firstIndex(where: { $0.id == tempUserId }) {
                messages[uIdx] = userMessage
            } else {
                messages.append(userMessage)
            }
            if let aIdx = messages.firstIndex(where: { $0.id == tempAssistantId }) {
                var placeholder = messages[aIdx]
                placeholder.id = assistantMessageId
                placeholder.status = .streaming
                messages[aIdx] = placeholder
            }
            scrollToBottomTrigger += 1
            return nil

        case .conversationUpdated(let cid, let title, let lastContactId, let hasLastContactId, let updatedAt):
            if activeConversation?.id == cid {
                if let title { activeConversation?.title = title }
                if hasLastContactId {
                    activeConversation?.lastContactId = lastContactId
                    focusContactId = lastContactId
                }
                activeConversation?.updatedAt = updatedAt
            }
            if let idx = conversations.firstIndex(where: { $0.id == cid }) {
                if let title { conversations[idx].title = title }
                if hasLastContactId { conversations[idx].lastContactId = lastContactId }
                conversations[idx].updatedAt = updatedAt
            }
            return nil

        case .status(let label, let step):
            liveStatusLabel = label
            liveStatusStep = step
            return nil

        case .toolStart(let trace):
            liveStatusLabel = AgentCopy.runningLabel(for: trace.toolName, fallback: trace.displayLabel)
            liveStatusStep = max(liveStatusStep, trace.step)
            if let idx = liveTraces.firstIndex(where: { $0.callId == trace.callId }) {
                liveTraces[idx] = trace
            } else {
                liveTraces.append(trace)
            }
            syncLiveIntoActiveAssistantMessage(isViewing: isViewing)
            return nil

        case .toolEnd(let trace, let scopes, let affectedIds):
            if let idx = liveTraces.firstIndex(where: { $0.callId == trace.callId }) {
                liveTraces[idx] = trace
            } else {
                liveTraces.append(trace)
            }
            syncLiveIntoActiveAssistantMessage(isViewing: isViewing)
            if !scopes.isEmpty || !affectedIds.isEmpty {
                Task { await onDataInvalidated(scopes, affectedIds) }
            }
            return nil

        case .artifact(let artifact):
            if let idx = liveArtifacts.firstIndex(where: { $0.id == artifact.id }) {
                liveArtifacts[idx] = artifact
            } else {
                liveArtifacts.append(artifact)
            }
            if case .socialCollectJob(let jobArt) = artifact {
                Task { await refreshSavedLogin(for: jobArt.platform) }
            }
            syncLiveIntoActiveAssistantMessage(isViewing: isViewing)
            if isViewing {
                if case .confirmation = artifact {
                    scrollToBottomTrigger += 1
                } else {
                    softScrollToBottomTrigger += 1
                }
            }
            return nil

        case .textDelta(let delta):
            liveContent = delta
            syncLiveIntoActiveAssistantMessage(isViewing: isViewing)
            return nil

        case .done(let finalMessage, let scopes, let affectedIds):
            replaceAssistantMessage(finalMessage, tempAssistantId: tempAssistantId, isViewing: isViewing)
            clearLiveState()
            streamingConversationId = nil
            if !scopes.isEmpty || !affectedIds.isEmpty {
                Task { await onDataInvalidated(scopes, affectedIds) }
            }
            if isViewing { softScrollToBottomTrigger += 1 }
            return nil

        case .aborted(let finalMessage, let scopes, let affectedIds):
            replaceAssistantMessage(finalMessage, tempAssistantId: tempAssistantId, isViewing: isViewing)
            clearLiveState()
            streamingConversationId = nil
            if !scopes.isEmpty || !affectedIds.isEmpty {
                Task { await onDataInvalidated(scopes, affectedIds) }
            }
            return nil

        case .error(let message, let code, _, let partialMessage, let scopes, let affectedIds, let complianceDetail):
            let resolvedCompliance: AgentComplianceErrorDetail? = {
                if let complianceDetail { return complianceDetail }
                switch code {
                case "privacy_policy_required":
                    return .privacyPolicyRequired(requiredVersion: ComplianceConstants.currentPrivacyPolicyVersion)
                case "ai_consent_required":
                    return .aiConsentRequired(reason: .neverGranted, missingOrigins: [], endpoints: [])
                default:
                    return nil
                }
            }()
            if partialMessage == nil, let resolvedCompliance {
                let idsToRemove = Set([tempUserId, tempAssistantId, activeAssistantMessageId, startedUserMessageId].compactMap { $0 })
                if isViewing {
                    messages.removeAll { idsToRemove.contains($0.id) }
                }
                clearLiveState()
                streamingConversationId = nil
                return resolvedCompliance
            }
            if let partialMessage {
                replaceAssistantMessage(partialMessage, tempAssistantId: tempAssistantId, isViewing: isViewing)
            } else if isViewing {
                if let idx = messages.lastIndex(where: { $0.id == activeAssistantMessageId || $0.id == tempAssistantId }) {
                    messages[idx].status = .error
                    messages[idx].errorMessage = message
                }
            }
            clearLiveState()
            streamingConversationId = nil
            if !scopes.isEmpty || !affectedIds.isEmpty {
                Task { await onDataInvalidated(scopes, affectedIds) }
            }
            return nil
        }
    }

    private func syncLiveIntoActiveAssistantMessage(isViewing: Bool) {
        guard isViewing, let targetId = activeAssistantMessageId else { return }
        guard let idx = messages.firstIndex(where: { $0.id == targetId }) else { return }
        messages[idx].toolCalls = liveTraces
        messages[idx].artifacts = liveArtifacts
        if !liveContent.isEmpty {
            messages[idx].content = liveContent
        }
    }

    private func replaceAssistantMessage(
        _ finalMessage: AgentMessageRecord,
        tempAssistantId: String,
        isViewing: Bool
    ) {
        guard isViewing else { return }
        if let idx = messages.firstIndex(where: { $0.id == finalMessage.id }) {
            messages[idx] = finalMessage
        } else if let idx = messages.firstIndex(where: { $0.id == tempAssistantId }) {
            messages[idx] = finalMessage
        } else {
            messages.append(finalMessage)
        }
    }

    private func clearLiveState() {
        liveStatusLabel = nil
        liveStatusStep = 0
        liveTraces = []
        liveArtifacts = []
        liveContent = ""
        activeAssistantMessageId = nil
    }

    // MARK: - Confirmation Action

    public func confirmAction(
        messageId: String,
        confirmationId: String,
        decision: AgentConfirmationDecision
    ) async {
        guard let convId = activeConversation?.id else { return }
        guard !pendingConfirmIds.contains(confirmationId) else { return }

        pendingConfirmIds.insert(confirmationId)
        confirmErrorsById.removeValue(forKey: confirmationId)
        defer { pendingConfirmIds.remove(confirmationId) }

        do {
            let result = try await engine.confirmAction(
                conversationId: convId,
                messageId: messageId,
                confirmationId: confirmationId,
                decision: decision
            )
            if let idx = messages.firstIndex(where: { $0.id == result.message.id }) {
                messages[idx] = result.message
            }
            if !result.invalidatedScopes.isEmpty || !result.affectedContactIds.isEmpty {
                await onDataInvalidated(result.invalidatedScopes, result.affectedContactIds)
            }
            if decision == .confirm {
                PlatformHaptics.warning()
                onShowToast(result.artifact.resolutionNote ?? "已完成")
            } else {
                PlatformHaptics.selection()
                onShowToast("已取消这次操作")
            }
            await loadConversations()
        } catch let appErr as AppError {
            switch appErr {
            case .agentConfirmationExpired:
                markConfirmationExpiredLocally(messageId: messageId, confirmationId: confirmationId)
                onShowToast("确认卡片已过期，需要的话再说一次")
            case .agentConfirmationAlreadyResolved:
                if let refreshed = try? await repository.fetchAgentMessage(id: messageId),
                   let idx = messages.firstIndex(where: { $0.id == refreshed.id }) {
                    messages[idx] = refreshed
                }
            default:
                confirmErrorsById[confirmationId] = "操作没成功，再试一次"
            }
        } catch {
            confirmErrorsById[confirmationId] = "操作没成功，再试一次"
        }
    }

    public func markConfirmationExpiredLocally(messageId: String, confirmationId: String) {
        guard let mIdx = messages.firstIndex(where: { $0.id == messageId }) else { return }
        var updated = messages[mIdx].artifacts
        for aIdx in updated.indices {
            if case .confirmation(var conf) = updated[aIdx],
               conf.confirmationId == confirmationId,
               conf.status == .pending {
                conf.status = .expired
                conf.resolvedAt = Int64.nowUnixMilliseconds()
                conf.resolutionNote = "确认已过期，需要的话再跟我说一次"
                updated[aIdx] = .confirmation(conf)
                messages[mIdx].artifacts = updated
                break
            }
        }
    }

    // MARK: - Social Collect Sheet & Snapshot Analysis Closure

    public func openSocialCollectSheet(
        artifact: AgentSocialCollectArtifact,
        messageId: String
    ) {
        if let noticeHandler = onRequestSocialCollectNotice {
            Task { @MainActor [weak self] in
                let accepted = await noticeHandler()
                guard accepted, let self else { return }
                self.presentSocialCollectSheetNow(artifact: artifact, messageId: messageId)
            }
            return
        }
        presentSocialCollectSheetNow(artifact: artifact, messageId: messageId)
    }

    private func presentSocialCollectSheetNow(
        artifact: AgentSocialCollectArtifact,
        messageId: String
    ) {
        guard let convId = activeConversation?.id else { return }
        guard let url = URL(string: artifact.normalizedUrl)
            ?? URL(string: artifact.initialJob.resolvedUrl ?? "")
            ?? URL(string: artifact.initialJob.inputUrl) else {
            onShowToast("这个主页链接暂时打不开")
            return
        }

        let jobState = socialCollectCoordinator.job(for: artifact.jobId) ?? artifact.initialJob
        socialCollectCoordinator.ensureRegistered(jobState)
        let req = jobState.requestedSections
        let options = SocialCollectOptions(
            includePosts: req[SocialSectionKey.posts.rawValue] ?? true,
            includeRecommends: req[SocialSectionKey.recommends.rawValue] ?? (artifact.platform == .douyin),
            includeLikes: req[SocialSectionKey.likes.rawValue] ?? true,
            includeFavorites: req[SocialSectionKey.favorites.rawValue] ?? false,
            maxItemsPerSection: jobState.maxItemsPerSection ?? 30,
            ownerType: artifact.ownerType
        )

        let presentation = SocialCollectorPresentation(
            url: url,
            platform: artifact.platform,
            options: options
        )
        let request = SocialCollectSheetRequest(
            jobId: artifact.jobId,
            conversationId: convId,
            messageId: messageId,
            artifactId: artifact.id,
            presentation: presentation,
            ownerType: artifact.ownerType,
            contactId: artifact.contactId
        )
        socialCollectAnalysisByArtifactId[artifact.id] = .idle
        socialCollectCoordinator.markSheetOpened(jobId: artifact.jobId)
        lastPresentedSocialRequest = request
        activeSocialCollectSheetRequest = request
    }

    public func cancelSocialCollectJob(
        artifact: AgentSocialCollectArtifact,
        messageId: String
    ) {
        let convId = activeConversation?.id
        let jobState = socialCollectCoordinator.job(for: artifact.jobId) ?? artifact.initialJob
        socialCollectCoordinator.ensureRegistered(jobState)
        Task {
            await socialCollectCoordinator.markCancelled(
                jobId: artifact.jobId,
                conversationId: convId,
                messageId: messageId,
                artifactId: artifact.id
            )
            await syncMessageFromRepository(messageId: messageId)
        }
    }

    public func handleSocialCollectSheetCompleted(
        payload: SocialCollectedPayload,
        request: SocialCollectSheetRequest
    ) {
        stashedCollectedPayload = payload
        stashedCollectedRequestId = request.id
        lastPresentedSocialRequest = request
        activeSocialCollectSheetRequest = nil
    }

    public func handleSocialCollectSheetCancelled(request: SocialCollectSheetRequest) {
        stashedCollectedPayload = nil
        stashedCollectedRequestId = nil
        lastPresentedSocialRequest = nil
        activeSocialCollectSheetRequest = nil
        Task {
            await socialCollectCoordinator.markCancelled(
                jobId: request.jobId,
                conversationId: request.conversationId,
                messageId: request.messageId,
                artifactId: request.artifactId
            )
            await syncMessageFromRepository(messageId: request.messageId)
        }
    }

    public func handleSocialCollectSheetDismissed(request: SocialCollectSheetRequest? = nil) {
        let resolvedRequest = request ?? lastPresentedSocialRequest
        lastPresentedSocialRequest = nil
        guard let resolvedRequest else { return }

        guard stashedCollectedRequestId == resolvedRequest.id,
              let payload = stashedCollectedPayload else {
            // 下拉手势或 Esc 关闭 Sheet（未点内部取消/提取按钮），释放 windowVisible 锁
            socialCollectCoordinator.markSheetClosedWithoutCompletion(jobId: resolvedRequest.jobId)
            return
        }
        stashedCollectedPayload = nil
        stashedCollectedRequestId = nil

        socialCollectAnalysisByArtifactId[resolvedRequest.artifactId] = .saving
        Task {
            do {
                _ = try await socialCollectCoordinator.completeFromCollectedPayload(
                    jobId: resolvedRequest.jobId,
                    conversationId: resolvedRequest.conversationId,
                    messageId: resolvedRequest.messageId,
                    artifactId: resolvedRequest.artifactId,
                    payload: payload
                )
                await syncMessageFromRepository(messageId: resolvedRequest.messageId)
                await refreshSavedLogin(for: payload.platform)
                socialCollectAnalysisByArtifactId[resolvedRequest.artifactId] = .idle

                let scope: AgentInvalidatedScope = resolvedRequest.ownerType == .selfProfile ? .selfProfile : .contactBundle
                let affected = resolvedRequest.contactId.map { [$0] } ?? []
                await onDataInvalidated([scope], affected)
                PlatformHaptics.success()
                onShowToast("主页内容已读完，可以点「立即分析」整理印象")
            } catch {
                socialCollectAnalysisByArtifactId[resolvedRequest.artifactId] = .failed(
                    message: "这次没能顺利读完，可以重试或改用截图"
                )
                await syncMessageFromRepository(messageId: resolvedRequest.messageId)
            }
        }
    }

    public func analyzeCollectedSnapshot(
        job: SocialCollectJobState,
        artifactId: String,
        messageId: String
    ) async {
        await analyzeCollectedSnapshotInternal(
            job: job,
            artifactId: artifactId,
            messageId: messageId,
            didRetryPrivacy: false,
            didRetryAIConsent: false
        )
    }

    private func analyzeCollectedSnapshotInternal(
        job: SocialCollectJobState,
        artifactId: String,
        messageId: String,
        didRetryPrivacy: Bool,
        didRetryAIConsent: Bool
    ) async {
        guard let snapshotId = job.snapshotId, !snapshotId.isEmpty else {
            onShowToast("还没读到主页内容，请先打开网页提取")
            return
        }
        socialCollectAnalysisByArtifactId[artifactId] = .analyzing

        do {
            if job.ownerType == .selfProfile {
                let output = try await socialSnapshotBuilder.buildSelfProfile(snapshotId: snapshotId)
                socialCollectAnalysisByArtifactId[artifactId] = .analyzedSelf(
                    suggestionsCount: output.suggestions.count
                )
                let link = AgentLinks.createActionLink(label: "前往「我的档案」查看建议", target: .selfProfile)
                let analysisArtifact = AgentSocialAnalysisArtifact(
                    id: "art_\(UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "").prefix(12))",
                    ownerType: .selfProfile,
                    snapshotId: output.snapshot.id,
                    platform: output.snapshot.platform,
                    profileNickname: output.snapshot.profile.nickname,
                    personaCautionNote: output.personaSummaryNote,
                    selfSuggestionsCount: output.suggestions.count,
                    link: link
                )
                await persistSocialAnalysisArtifact(analysisArtifact, messageId: messageId)
                await onDataInvalidated([.selfProfile], [])
                PlatformHaptics.success()
                onShowToast("已生成 \(output.suggestions.count) 条风格建议")
            } else {
                guard !job.contactId.isEmpty else {
                    throw AppError.invalidInput("找不到要建档的联系人")
                }
                let output = try await socialSnapshotBuilder.buildContactProfile(
                    contactId: job.contactId,
                    snapshotId: snapshotId
                )
                let previews = output.createdTraits.prefix(3).map { trait in
                    AgentTraitPreview(
                        category: trait.category.rawValue,
                        traitKey: trait.traitKey,
                        traitValue: trait.traitValue
                    )
                }
                socialCollectAnalysisByArtifactId[artifactId] = .analyzed(
                    createdCount: output.createdTraits.count,
                    previews: previews
                )
                let link = AgentLinks.createActionLink(
                    label: "查看「\(job.contactNickname)」档案",
                    target: .contact(contactId: job.contactId, openRelationDrawer: true, relationTab: "profile"),
                    contactNickname: job.contactNickname
                )
                let analysisArtifact = AgentSocialAnalysisArtifact(
                    id: "art_\(UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "").prefix(12))",
                    ownerType: .contact,
                    snapshotId: output.snapshot.id,
                    contactId: job.contactId,
                    contactNickname: job.contactNickname,
                    platform: output.snapshot.platform,
                    profileNickname: output.snapshot.profile.nickname,
                    personaCautionNote: output.personaCautionNote,
                    createdTraitsCount: output.createdTraits.count,
                    traitPreviews: output.createdTraits.prefix(6).map {
                        AgentTraitPreview(category: $0.category.rawValue, traitKey: $0.traitKey, traitValue: $0.traitValue)
                    },
                    suggestedIcebreakers: output.suggestedIcebreakers,
                    link: link
                )
                await persistSocialAnalysisArtifact(analysisArtifact, messageId: messageId)
                await onDataInvalidated([.contacts, .contactBundle], [job.contactId])
                PlatformHaptics.success()
                onShowToast("已新增 \(output.createdTraits.count) 条待确认印象")
            }
        } catch AppError.privacyPolicyRequired {
            socialCollectAnalysisByArtifactId[artifactId] = .idle
            guard !didRetryPrivacy, let handler = onRequestPrivacyPolicy else { return }
            let accepted = await handler(true)
            guard accepted else { return }
            await analyzeCollectedSnapshotInternal(
                job: job,
                artifactId: artifactId,
                messageId: messageId,
                didRetryPrivacy: true,
                didRetryAIConsent: didRetryAIConsent
            )
        } catch AppError.aiConsentRequired(let reason, let missingOrigins, let endpoints) {
            socialCollectAnalysisByArtifactId[artifactId] = .idle
            guard !didRetryAIConsent, let handler = onRequestAIConsent else { return }
            let granted = await handler(reason, missingOrigins, endpoints)
            guard granted else { return }
            await analyzeCollectedSnapshotInternal(
                job: job,
                artifactId: artifactId,
                messageId: messageId,
                didRetryPrivacy: didRetryPrivacy,
                didRetryAIConsent: true
            )
        } catch AppError.cancelled {
            socialCollectAnalysisByArtifactId[artifactId] = .idle
        } catch {
            let text = Self.friendlyErrorMessage(error)
            socialCollectAnalysisByArtifactId[artifactId] = .failed(message: text)
            onShowToast(text)
        }
    }

    private func persistSocialAnalysisArtifact(
        _ analysisArtifact: AgentSocialAnalysisArtifact,
        messageId: String
    ) async {
        guard let message = try? await repository.fetchAgentMessage(id: messageId) else { return }
        var updatedArtifacts = message.artifacts
        if let existingIdx = updatedArtifacts.firstIndex(where: {
            if case .socialAnalysisResult(let item) = $0 {
                return item.snapshotId == analysisArtifact.snapshotId
            }
            return false
        }) {
            updatedArtifacts[existingIdx] = .socialAnalysisResult(analysisArtifact)
        } else {
            updatedArtifacts.append(.socialAnalysisResult(analysisArtifact))
        }
        if let saved = try? await repository.updateAgentMessage(
            id: messageId,
            patch: AgentMessagePatch(artifacts: .set(updatedArtifacts))
        ), let idx = messages.firstIndex(where: { $0.id == messageId }) {
            messages[idx] = saved
        }
    }

    private func hydrateSocialCollectAnalysisStates(in loadedMessages: [AgentMessageRecord]) {
        var analysisBySnapshotId: [String: AgentSocialAnalysisArtifact] = [:]
        for message in loadedMessages {
            for artifact in message.artifacts {
                if case .socialAnalysisResult(let item) = artifact, !item.snapshotId.isEmpty {
                    analysisBySnapshotId[item.snapshotId] = item
                }
            }
        }
        for message in loadedMessages {
            for artifact in message.artifacts {
                guard case .socialCollectJob(let jobArt) = artifact else { continue }
                let job = socialCollectCoordinator.job(for: jobArt.jobId) ?? jobArt.initialJob
                guard let snapId = job.snapshotId, !snapId.isEmpty,
                      let analysis = analysisBySnapshotId[snapId] else {
                    continue
                }
                if analysis.ownerType == .selfProfile {
                    socialCollectAnalysisByArtifactId[jobArt.id] = .analyzedSelf(
                        suggestionsCount: analysis.selfSuggestionsCount ?? 0
                    )
                } else {
                    socialCollectAnalysisByArtifactId[jobArt.id] = .analyzed(
                        createdCount: analysis.createdTraitsCount ?? 0,
                        previews: Array((analysis.traitPreviews ?? []).prefix(3))
                    )
                }
            }
        }
    }

    public func currentJobState(for artifact: AgentSocialCollectArtifact) -> SocialCollectJobState {
        socialCollectCoordinator.job(for: artifact.jobId) ?? artifact.initialJob
    }

    public func hasSavedLogin(for platform: SocialPlatform) -> Bool {
        socialCollectSavedLoginByPlatform[platform] ?? false
    }

    private func refreshSavedLogin(for platform: SocialPlatform) async {
        let saved = await socialCollectCoordinator.hasSavedLogin(for: platform)
        socialCollectSavedLoginByPlatform[platform] = saved
    }

    private func refreshSavedLoginStatuses(in messages: [AgentMessageRecord]) async {
        var platforms = Set<SocialPlatform>()
        for message in messages {
            for artifact in message.artifacts {
                if case .socialCollectJob(let jobArt) = artifact {
                    platforms.insert(jobArt.platform)
                }
            }
        }
        for platform in platforms {
            await refreshSavedLogin(for: platform)
        }
    }

    private func syncMessageFromRepository(messageId: String) async {
        guard let refreshed = try? await repository.fetchAgentMessage(id: messageId),
              let idx = messages.firstIndex(where: { $0.id == messageId }) else {
            return
        }
        messages[idx] = refreshed
    }

    // MARK: - Media Loading Cache

    public func loadAttachmentData(assetId: String) async -> Data? {
        if let cached = attachmentCache[assetId] {
            return cached
        }
        guard let asset = try? await repository.fetchMediaAsset(id: assetId),
              !asset.filePath.isEmpty,
              let data = try? await mediaStore.readImageData(relativePath: asset.filePath) else {
            return nil
        }
        if attachmentCache.count > 48 {
            attachmentCache.removeAll()
        }
        attachmentCache[assetId] = data
        return data
    }

    private func loadPendingAttachments(from attachments: [AgentMessageAttachment]) async -> [PendingImageAttachment] {
        var result: [PendingImageAttachment] = []
        for item in attachments.prefix(Self.maxDraftImages) {
            if let data = await loadAttachmentData(assetId: item.assetId) {
                result.append(PendingImageAttachment(data: data, mimeType: item.mimeType))
            }
        }
        return result
    }

    // MARK: - Backup Restore Reset

    public func resetAfterBackupRestore() async {
        streamTask?.cancel()
        streamTask = nil
        clearLiveState()
        streamingConversationId = nil
        activeSocialCollectSheetRequest = nil
        stashedCollectedPayload = nil
        stashedCollectedRequestId = nil
        pendingConfirmIds.removeAll()
        confirmErrorsById.removeAll()
        socialCollectAnalysisByArtifactId.removeAll()
        attachmentCache.removeAll()
        socialCollectCoordinator.clearInMemoryJobs()
        activeConversation = nil
        messages = []
        focusContactId = nil
        pendingCoachHandoff = nil
        await loadConversations()
    }

    // MARK: - Helpers

    private static func friendlyErrorMessage(_ error: Error) -> String {
        if let appError = error as? AppError {
            return appError.errorDescription ?? "这次没成功，再试一次吧"
        }
        return "这次没连上，再试一次吧"
    }
}
