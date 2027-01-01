import Foundation

// MARK: - Supporting Transfer Types

public enum SecretKey: String, Codable, Sendable, Hashable, CaseIterable {
    case deepseekApiKey = "DEEPSEEK_API_KEY"
    case visionApiKey = "VISION_API_KEY"
}

public struct SavedMediaFile: Codable, Sendable, Hashable {
    public var relativePath: String
    public var sha256: String
    public var byteCount: Int64
    public var mimeType: String
    public var fileExtension: String

    public init(
        relativePath: String,
        sha256: String,
        byteCount: Int64,
        mimeType: String,
        fileExtension: String
    ) {
        self.relativePath = relativePath
        self.sha256 = sha256
        self.byteCount = byteCount
        self.mimeType = mimeType
        self.fileExtension = fileExtension
    }
}

public struct ChatImportResult: Codable, Sendable, Hashable {
    public var session: ChatSessionRecord
    public var messages: [ChatMessageRecord]
    public var extraction: SessionMemoryExtractionResult?

    public init(
        session: ChatSessionRecord,
        messages: [ChatMessageRecord],
        extraction: SessionMemoryExtractionResult? = nil
    ) {
        self.session = session
        self.messages = messages
        self.extraction = extraction
    }
}

// MARK: - Database Repository Protocol

public protocol DatabaseRepositoryProtocol: Sendable {
    // Self Profile & Style Samples
    func fetchSelfProfile() async throws -> SelfProfileRecord
    func saveSelfProfile(_ profile: SelfProfileRecord) async throws -> SelfProfileRecord
    func fetchStyleSamples(profileId: String) async throws -> [StyleSampleRecord]
    func createStyleSample(_ sample: StyleSampleRecord) async throws -> StyleSampleRecord
    func deleteStyleSample(id: String) async throws
    func mergeSelfStyleSnapshot(
        profile: SelfProfileRecord,
        newSamples: [StyleSampleRecord],
        snapshotId: String?,
        summary: SocialSnapshotSummary?
    ) async throws -> SelfProfileRecord

    // Contacts
    func listContacts() async throws -> [ContactSummary]
    func fetchContact(id: String) async throws -> ContactRecord?
    func createContact(
        nickname: String,
        relationshipStage: RelationshipStage,
        currentGoal: String?,
        summaryNote: String?,
        avatarAssetId: String?
    ) async throws -> ContactRecord
    func updateContact(_ contact: ContactRecord) async throws -> ContactRecord
    func updateContactStage(
        id: String,
        stage: RelationshipStage,
        currentGoal: NullablePatch<String>
    ) async throws -> ContactRecord
    func deleteContact(id: String) async throws
    func fetchContactBundle(contactId: String) async throws -> ContactBundle
    func fetchContactDeletionImpact(contactId: String) async throws -> ContactDeletionImpact

    // Traits
    func listTraits(contactId: String, status: TraitStatus?) async throws -> [ContactTraitRecord]
    func fetchContactTrait(id: String) async throws -> ContactTraitRecord?
    func upsertTrait(_ trait: ContactTraitRecord) async throws -> ContactTraitRecord
    func updateTraitStatus(
        id: String,
        status: TraitStatus,
        confidence: ConfidenceLevel?
    ) async throws -> ContactTraitRecord
    func updateContactTraitForContact(
        contactId: String,
        traitId: String,
        patch: ContactTraitPatch
    ) async throws -> ContactTraitRecord?
    func deleteTrait(id: String) async throws
    func deleteContactTraitForContact(contactId: String, traitId: String) async throws -> Bool

    // Proposals
    func listProposals(contactId: String?, status: ProposalStatus?) async throws -> [ProfileChangeProposalRecord]
    func fetchProposal(id: String) async throws -> ProfileChangeProposalRecord?
    func createProposal(_ proposal: ProfileChangeProposalRecord) async throws -> ProfileChangeProposalRecord
    func acceptProposal(id: String) async throws -> ContactTraitRecord?
    func rejectProposal(id: String) async throws
    func resolveProposalForContact(
        contactId: String,
        proposalId: String,
        decision: ProposalDecision
    ) async throws -> ProfileChangeProposalRecord?

    // Memory Facts (Hybrid FTS5)
    func listMemoryFacts(contactId: String, includeInactive: Bool) async throws -> [MemoryFactRecord]
    func searchMemoryFacts(contactId: String, query: String, limit: Int) async throws -> [MemoryFactRecord]
    func searchMemoryFactsAcrossContacts(query: String, limit: Int) async throws -> [CrossContactMemoryFact]
    func upsertMemoryFact(_ fact: MemoryFactRecord) async throws -> MemoryFactRecord
    func deleteMemoryFact(id: String) async throws
    func deleteMemoryFactForContact(contactId: String, factId: String) async throws -> Bool

    // Episodic Lessons
    func listEpisodicLessons(contactId: String) async throws -> [EpisodicLessonRecord]
    func fetchEpisodicLesson(id: String) async throws -> EpisodicLessonRecord?
    func upsertEpisodicLesson(_ lesson: EpisodicLessonRecord) async throws -> EpisodicLessonRecord
    func createEpisodicLessonIdempotent(
        _ lesson: EpisodicLessonRecord
    ) async throws -> (lesson: EpisodicLessonRecord, deduplicated: Bool)
    func deleteEpisodicLesson(id: String) async throws
    func deleteEpisodicLessonForContact(contactId: String, lessonId: String) async throws -> Bool

    // Chat Sessions & Messages
    func listChatSessions(contactId: String) async throws -> [ChatSessionRecord]
    func fetchChatMessages(sessionId: String) async throws -> [ChatMessageRecord]
    func searchContactChatMessages(
        contactId: String,
        query: String,
        limit: Int
    ) async throws -> [MatchedChatMessage]
    func saveChatSession(
        session: ChatSessionRecord,
        messages: [ChatMessageRecord]
    ) async throws -> ChatSessionRecord
    func updateChatSessionExtraction(
        sessionId: String,
        title: String?,
        summary: String?,
        moodArc: String?,
        status: ExtractionStatus
    ) async throws
    func deleteChatSession(id: String) async throws

    // Simulations
    func listSimulations(contactId: String, limit: Int) async throws -> [SimulationRecord]
    func listSimulationThread(contactId: String, rootSimulationId: String) async throws -> [SimulationRecord]
    func fetchSimulation(id: String) async throws -> SimulationRecord?
    func saveSimulation(_ simulation: SimulationRecord) async throws -> SimulationRecord
    func savePostmortem(
        _ simulation: SimulationRecord,
        facts: [MemoryFactRecord],
        lessons: [EpisodicLessonRecord],
        proposals: [ProfileChangeProposalRecord]
    ) async throws -> SimulationRecord
    func saveQuickCueVersionChain(
        contactId: String,
        entries: [QuickCueVersionEntry],
        activeLocalId: String
    ) async throws -> (active: SimulationRecord, chain: [SimulationRecord])
    func updateSimulationFeedback(
        id: String,
        selectedOptionIdx: Int?,
        feedback: SimulationFeedback?,
        note: String?
    ) async throws -> SimulationRecord
    func updateSimulationFeedbackForContact(
        contactId: String,
        simulationId: String,
        selectedOptionIdx: NullablePatch<Int>,
        feedback: NullablePatch<SimulationFeedback>,
        note: NullablePatch<String>
    ) async throws -> SimulationRecord?
    func deleteSimulation(id: String) async throws

    // Social Snapshots
    func listSocialSnapshots(
        ownerType: SocialOwnerType,
        ownerId: String
    ) async throws -> [SocialSnapshotRecord]
    func fetchSocialSnapshot(id: String) async throws -> SocialSnapshotRecord?
    func saveSocialSnapshot(_ snapshot: SocialSnapshotRecord) async throws -> SocialSnapshotRecord
    func deleteSocialSnapshot(id: String) async throws
    func commitSocialSnapshotBuildTransaction(
        contactId: String,
        snapshotId: String,
        replaceExistingForSnapshot: Bool,
        traits: [SocialSnapshotTraitDraftInput],
        personaCautionNote: String,
        suggestedIcebreakers: [IcebreakerIdea],
        includedSections: [SocialSectionKey],
        supplementaryNote: String?,
        summaryKind: String?,
        visualAnalysisStats: VisualAnalysisStats?,
        archiveDigestStats: SocialArchiveDigestStats?
    ) async throws -> SocialSnapshotBuildCommitResult

    // Media Assets
    func listMediaAssets(contactId: String?) async throws -> [MediaAssetRecord]
    func fetchMediaAsset(id: String) async throws -> MediaAssetRecord?
    func fetchMediaAssets(ids: [String]) async throws -> [MediaAssetRecord]
    func fetchMediaAsset(bySha256 sha256: String) async throws -> MediaAssetRecord?
    func saveMediaAsset(_ asset: MediaAssetRecord) async throws -> MediaAssetRecord
    func updateMediaAssetVlmRaw(id: String, vlmRawJson: String?) async throws
    func deleteMediaAsset(id: String) async throws
    func allReferencedMediaFilePaths() async throws -> Set<String>

    // Overview, App Settings & Diagnostics
    func fetchWorkspaceOverview() async throws -> WorkspaceOverview
    func fetchAppSetting(key: String) async throws -> String?
    func saveAppSetting(key: String, valueJSON: String) async throws
    func fetchUiPreferences() async throws -> UiPreferences
    func updateUiPreferences(
        debugMode: Bool?,
        lastBackupExportAt: NullablePatch<String>
    ) async throws -> UiPreferences
    func databaseStats() async throws -> DatabaseStats

    // Agent Conversations & Messages (Schema v4)
    func listAgentConversations(limit: Int) async throws -> [AgentConversationSummary]
    func fetchAgentConversation(id: String) async throws -> AgentConversationRecord?
    func createAgentConversation(
        title: String,
        lastContactId: String?
    ) async throws -> AgentConversationRecord
    func updateAgentConversation(
        id: String,
        title: String?,
        pinned: Bool?,
        lastContactId: NullablePatch<String>
    ) async throws -> AgentConversationRecord?
    func deleteAgentConversation(id: String) async throws -> Bool
    func listAgentMessages(
        conversationId: String,
        limit: Int?
    ) async throws -> [AgentMessageRecord]
    func fetchAgentMessage(id: String) async throws -> AgentMessageRecord?
    func createAgentMessage(_ message: AgentMessageRecord) async throws -> AgentMessageRecord
    func updateAgentMessage(
        id: String,
        patch: AgentMessagePatch
    ) async throws -> AgentMessageRecord?
    @discardableResult
    func deleteAgentMessage(id: String) async throws -> Bool
    func recoverInterruptedStreamingMessages() async throws -> Int
    func executeAgentConfirmation(
        conversationId: String,
        messageId: String,
        confirmationId: String,
        decision: AgentConfirmationDecision
    ) async throws -> AgentConfirmResult
    // Backup, Restore & Local Data Reset
    func resetAllLocalBusinessData(preserveAIConfiguration: Bool) async throws

    // External AI Memory Import
    func applyAIMemoryImport(_ request: AIMemoryImportApplyRequest) async throws -> AIMemoryImportApplyResult
}

// MARK: - Media Store Protocol

public protocol MediaStoreProtocol: Sendable {
    func saveImage(data: Data, preferredExtension: String?) async throws -> SavedMediaFile
    func readImageData(relativePath: String) async throws -> Data
    func readThumbnailData(relativePath: String, maxPixelSize: Int) async throws -> Data
    func fileURL(for relativePath: String) -> URL?
    func deleteFile(relativePath: String) async throws
    func pruneOrphanFiles(referencedPaths: Set<String>) async throws -> Int
}

// MARK: - Backup Service Protocol

public protocol BackupServiceProtocol: Sendable {
    func exportBackup(includeMedia: Bool) async throws -> URL
    func inspectBackup(at url: URL) async throws -> BackupInspectSummary
    func importBackup(from url: URL) async throws -> BackupImportResult
    func tryBeginMaintenance() async -> Bool
    func endMaintenance() async
    @discardableResult
    func registerBeforeRestoreHook(_ hook: @escaping @Sendable () async -> Void) -> UUID
    func unregisterBeforeRestoreHook(id: UUID)
    @discardableResult
    func registerAfterRestoreHook(_ hook: @escaping @Sendable () async -> Void) -> UUID
    func unregisterAfterRestoreHook(id: UUID)
}

// MARK: - Secret Store & AI Config Protocols

public protocol SecretStoreProtocol: Sendable {
    func readSecret(for key: SecretKey) async throws -> String?
    func saveSecret(_ value: String, for key: SecretKey) async throws
    func deleteSecret(for key: SecretKey) async throws
    func hasSecret(for key: SecretKey) async throws -> Bool
    func maskedSecret(for key: SecretKey) async throws -> String?
}

public protocol AIConfigStoreProtocol: Sendable {
    func loadConfiguration() async throws -> AIConfiguration
    func saveConfiguration(_ config: AIConfiguration) async throws
    func computeRuntimeStatus() async throws -> AIRuntimeStatus
    func loadDeepDivePolicy() async throws -> SocialDeepDivePolicy
    func saveDeepDivePolicy(_ policy: SocialDeepDivePolicy) async throws
    func loadThemePreference() async throws -> ThemePreference
    func saveThemePreference(_ preference: ThemePreference) async throws
    func loadComplianceConsent() async throws -> ComplianceConsentRecord
    func saveComplianceConsent(_ record: ComplianceConsentRecord) async throws
    func resolveAIConsentEndpoints(targets: [ConnectionTestTarget]) async -> [AIConsentEndpointInfo]
    func assertPrivacyPolicyAccepted() async throws
    func assertAIConsentAllowed(purpose: AIRequestPurpose, origins: [String]) async throws
    func assertAIConsentAllowed(targets: [ConnectionTestTarget]) async throws
}

// MARK: - AI Workflow Service Protocol

public protocol AIWorkflowServiceProtocol: Sendable {
    func testConnection(target: ConnectionTestTarget) async throws -> ConnectionTestResult
    func runQuickCue(_ request: QuickCueRequest) async throws -> QuickCueResult
    func runContactSimulation(_ request: ContactSimulationRequest) async throws -> SimulationRecord
    // Called after screenshot reading, with the unsent draft when one was detected.
    func runQuickCue(
        _ request: QuickCueRequest, onAnalysisStarted: (@Sendable (String?) async -> Void)?
    ) async throws -> QuickCueResult
    func runContactSimulation(
        _ request: ContactSimulationRequest, onAnalysisStarted: (@Sendable (String?) async -> Void)?
    ) async throws -> SimulationRecord
    func extractTargetMaterials(
        contactId: String,
        text: String,
        images: [Data],
        supplementaryNote: String?
    ) async throws -> ColdStartExtractionResult
    func parseChatPreview(
        contactId: String,
        rawText: String,
        images: [Data],
        source: ChatSource
    ) async throws -> (title: String?, messages: [ChatMessageRecord])
    func commitImportedChat(
        contactId: String,
        title: String?,
        messages: [ChatMessageRecord],
        source: ChatSource,
        autoExtractMemory: Bool
    ) async throws -> ChatImportResult
    func parseAndImportChat(
        contactId: String,
        rawText: String,
        images: [Data],
        source: ChatSource,
        autoExtractMemory: Bool
    ) async throws -> ChatImportResult
    func distillSelfStyle(
        rawText: String,
        images: [Data]
    ) async throws -> SelfStyleDistillResult
    func distillSocialSnapshotForSelf(snapshotId: String) async throws -> SelfStyleDistillResult
    func distillSocialSnapshotForTarget(
        snapshotId: String,
        contactId: String,
        supplementaryNote: String?
    ) async throws -> ColdStartExtractionResult
    func inspectAttachedImages(
        imageDataURLs: [String],
        focusQuestion: String?
    ) async throws -> AgentImageInspectionResult
    func analyzeSnapshotMedia(
        snapshot: SocialSnapshotRecord,
        includedSections: Set<SocialSectionKey>?,
        excludedItemIds: Set<String>
    ) async throws -> (updatedVisualInsights: [String: CachedSocialItemVisualInsight], stats: VisualAnalysisStats)
    func extractColdStartFromSnapshot(
        contactNickname: String,
        snapshot: SocialSnapshotRecord,
        visualInsights: [String: CachedSocialItemVisualInsight],
        existingTraitKeys: [String],
        supplementaryNote: String?
    ) async throws -> ColdStartExtractionResult
    func extractSelfFusionFromSnapshot(
        currentProfile: SelfProfileRecord,
        snapshot: SocialSnapshotRecord,
        visualInsights: [String: CachedSocialItemVisualInsight],
        visualStats: VisualAnalysisStats,
        supplementaryNote: String?
    ) async throws -> SelfSocialFusionDraft
    func extractAIMemoryImport(rawText: String) async throws -> String
}

public extension AIWorkflowServiceProtocol {
    func runQuickCue(
        _ request: QuickCueRequest, onAnalysisStarted: (@Sendable (String?) async -> Void)?
    ) async throws -> QuickCueResult {
        try await runQuickCue(request)
    }

    func runContactSimulation(
        _ request: ContactSimulationRequest, onAnalysisStarted: (@Sendable (String?) async -> Void)?
    ) async throws -> SimulationRecord {
        try await runContactSimulation(request)
    }
}

// MARK: - Social Collector Service Protocol

public protocol SocialCollectorServiceProtocol: Sendable {
    func parseShareTextOrURL(_ input: String) -> ParsedSocialLink?
    func hasSavedLogin(for platform: SocialPlatform) async -> Bool
    func clearSessionData(for platform: SocialPlatform?) async throws
    func buildSnapshot(
        from payload: SocialCollectedPayload,
        ownerType: SocialOwnerType,
        ownerId: String
    ) async throws -> SocialSnapshotRecord
}
