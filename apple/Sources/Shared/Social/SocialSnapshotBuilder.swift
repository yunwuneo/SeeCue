import Foundation

// MARK: - Social Snapshot Build Outputs

public struct ContactSocialBuildOutput: Sendable, Hashable {
    public var snapshot: SocialSnapshotRecord
    public var createdTraits: [ContactTraitRecord]
    public var createdTraitIds: [String]
    public var deletedCount: Int
    public var personaCautionNote: String
    public var suggestedIcebreakers: [IcebreakerIdea]
    public var visualAnalysisStats: VisualAnalysisStats
    public var archiveDigestStats: SocialArchiveDigestStats?

    public init(
        snapshot: SocialSnapshotRecord,
        createdTraits: [ContactTraitRecord],
        createdTraitIds: [String],
        deletedCount: Int = 0,
        personaCautionNote: String,
        suggestedIcebreakers: [IcebreakerIdea] = [],
        visualAnalysisStats: VisualAnalysisStats,
        archiveDigestStats: SocialArchiveDigestStats? = nil
    ) {
        self.snapshot = snapshot
        self.createdTraits = createdTraits
        self.createdTraitIds = createdTraitIds
        self.deletedCount = deletedCount
        self.personaCautionNote = personaCautionNote
        self.suggestedIcebreakers = suggestedIcebreakers
        self.visualAnalysisStats = visualAnalysisStats
        self.archiveDigestStats = archiveDigestStats
    }
}

public struct SelfSocialBuildOutput: Sendable, Hashable {
    public var snapshot: SocialSnapshotRecord
    public var fusionDraft: SelfSocialFusionDraft
    public var mergedLifeProfile: SelfLifeProfile
    public var personaSummaryNote: String
    public var suggestions: [SelfSocialFusionSuggestionItem]
    public var visualAnalysisStats: VisualAnalysisStats
    public var archiveDigestStats: SocialArchiveDigestStats?

    public init(
        snapshot: SocialSnapshotRecord,
        fusionDraft: SelfSocialFusionDraft,
        mergedLifeProfile: SelfLifeProfile,
        personaSummaryNote: String,
        suggestions: [SelfSocialFusionSuggestionItem] = [],
        visualAnalysisStats: VisualAnalysisStats,
        archiveDigestStats: SocialArchiveDigestStats? = nil
    ) {
        self.snapshot = snapshot
        self.fusionDraft = fusionDraft
        self.mergedLifeProfile = mergedLifeProfile
        self.personaSummaryNote = personaSummaryNote
        self.suggestions = suggestions
        self.visualAnalysisStats = visualAnalysisStats
        self.archiveDigestStats = archiveDigestStats
    }
}

// MARK: - Unified Social Snapshot Builder

/// 跨场景复用的社媒快照建档与融合构建器（移植自 `src/lib/social/snapshot-builder.ts`）。
/// 供联系人导入弹窗、自我风格融合弹窗、社媒采集卡片与 Agent `analyze_social_snapshot` 工具共用。
public final class SocialSnapshotBuilder: Sendable {
    public let repository: any DatabaseRepositoryProtocol
    public let mediaStore: any MediaStoreProtocol
    public let aiService: any AIWorkflowServiceProtocol

    public init(
        repository: any DatabaseRepositoryProtocol,
        mediaStore: any MediaStoreProtocol,
        aiService: any AIWorkflowServiceProtocol
    ) {
        self.repository = repository
        self.mediaStore = mediaStore
        self.aiService = aiService
    }

    // MARK: - Contact Cold-Start Profile Build

    public func buildContactProfile(
        contactId: String,
        snapshotId: String? = nil,
        supplementaryNote: String? = nil,
        replacePrevious: Bool = false,
        selectedItemIds: [String]? = nil
    ) async throws -> ContactSocialBuildOutput {
        try Task.checkCancellation()

        guard let contact = try await repository.fetchContact(id: contactId) else {
            throw AppError.recordNotFound("联系人")
        }

        var snapshot = try await resolveContactSnapshot(contactId: contact.id, snapshotId: snapshotId)

        let (filteredSnapshot, includedSections, excludedItemIds, totalItems) = Self.filterSnapshot(
            snapshot,
            selectedItemIds: selectedItemIds
        )
        let hasProfileInfo = Self.hasProfileContent(snapshot.profile)
        let cleanNote = Self.nonEmpty(supplementaryNote)

        guard hasProfileInfo || totalItems > 0 || cleanNote != nil else {
            throw AppError.invalidInput(
                "当前选中的主页资料、内容条目与补充备注均为空，请至少保留一项后再生成画像。"
            )
        }

        // 在内存中过滤待替换的旧冷启动假设；严禁在 AI 成功返回前删库。
        let allTraits = try await repository.listTraits(contactId: contact.id, status: nil)
        let existingTraitKeys = allTraits.compactMap { trait -> String? in
            guard trait.status == .hypothesis || trait.status == .verified else { return nil }
            if replacePrevious,
               trait.status == .hypothesis,
               trait.sourceType == .coldStartSocial,
               let refJSON = trait.evidenceRef,
               let refData = refJSON.data(using: .utf8),
               let ref = try? JSONDecoder().decode(TraitEvidenceRef.self, from: refData),
               ref.snapshotId == snapshot.id {
                return nil
            }
            return trait.traitKey
        }

        var itemsAssetMap: [String: [String]] = [:]
        for key in includedSections {
            guard let section = filteredSnapshot.section(for: key) else { continue }
            for item in section.items {
                itemsAssetMap[item.id] = item.media?.capturedAssetIds ?? []
            }
        }

        // 1. 按需精选媒体视觉分析并增量缓存 visual_insights_json
        try Task.checkCancellation()
        let (updatedInsights, visualStats) = try await aiService.analyzeSnapshotMedia(
            snapshot: snapshot,
            includedSections: Set(includedSections),
            excludedItemIds: excludedItemIds
        )
        if updatedInsights != snapshot.visualInsights {
            snapshot.visualInsights = updatedInsights
            snapshot.updatedAt = .nowUnixMilliseconds()
            if let saved = try? await repository.saveSocialSnapshot(snapshot) {
                snapshot = saved
            }
        }

        var analysisSnapshot = filteredSnapshot
        analysisSnapshot.visualInsights = updatedInsights

        // 2. 调用纯 AI 提取生成 4~8 条低置信度假设
        try Task.checkCancellation()
        let extracted = try await aiService.extractColdStartFromSnapshot(
            contactNickname: contact.nickname,
            snapshot: analysisSnapshot,
            visualInsights: updatedInsights,
            existingTraitKeys: existingTraitKeys,
            supplementaryNote: cleanNote
        )

        try Task.checkCancellation()

        // 3. 单事务提交：按需清理同快照旧假设 -> 写入新假设 -> 更新快照摘要与状态
        let draftInputs: [SocialSnapshotTraitDraftInput] = extracted.traits.prefix(8).map { trait in
            var assetIds: [String] = []
            if let citedIds = trait.itemIds, !citedIds.isEmpty {
                var seen = Set<String>()
                for itemId in citedIds {
                    for assetId in itemsAssetMap[itemId] ?? [] {
                        if seen.insert(assetId).inserted {
                            assetIds.append(assetId)
                            if assetIds.count >= 4 { break }
                        }
                    }
                    if assetIds.count >= 4 { break }
                }
            }
            let rawSection = trait.sourceSection ?? .mixed
            let normalizedSection: SocialSourceSection = (snapshot.platform != .douyin && rawSection == .recommends)
                ? .mixed
                : rawSection
            return SocialSnapshotTraitDraftInput(
                category: trait.category,
                traitKey: trait.traitKey,
                traitValue: trait.traitValue,
                sourceSection: normalizedSection,
                evidenceSnippet: Self.nonEmpty(trait.evidenceSnippet),
                assetIds: assetIds.isEmpty ? nil : assetIds
            )
        }

        let commitResult = try await repository.commitSocialSnapshotBuildTransaction(
            contactId: contact.id,
            snapshotId: snapshot.id,
            replaceExistingForSnapshot: replacePrevious,
            traits: draftInputs,
            personaCautionNote: extracted.personaCautionNote,
            suggestedIcebreakers: extracted.suggestedIcebreakers,
            includedSections: includedSections,
            supplementaryNote: cleanNote,
            summaryKind: "contact_cold_start",
            visualAnalysisStats: visualStats,
            archiveDigestStats: nil
        )

        return ContactSocialBuildOutput(
            snapshot: commitResult.snapshot,
            createdTraits: commitResult.createdTraits,
            createdTraitIds: commitResult.createdTraitIds,
            deletedCount: commitResult.deletedCount,
            personaCautionNote: extracted.personaCautionNote,
            suggestedIcebreakers: extracted.suggestedIcebreakers,
            visualAnalysisStats: visualStats,
            archiveDigestStats: commitResult.snapshot.summary?.archiveDigestStats
        )
    }

    // MARK: - Self Profile Social Fusion Build

    public func buildSelfProfile(
        snapshotId: String? = nil,
        supplementaryNote: String? = nil,
        selectedItemIds: [String]? = nil
    ) async throws -> SelfSocialBuildOutput {
        try Task.checkCancellation()

        let currentProfile = try await repository.fetchSelfProfile()
        var snapshot = try await resolveSelfSnapshot(selfProfileId: currentProfile.id, snapshotId: snapshotId)

        let (filteredSnapshot, includedSections, excludedItemIds, totalItems) = Self.filterSnapshot(
            snapshot,
            selectedItemIds: selectedItemIds
        )
        let hasProfileInfo = Self.hasProfileContent(snapshot.profile)
        let cleanNote = Self.nonEmpty(supplementaryNote)

        guard hasProfileInfo || totalItems > 0 || cleanNote != nil else {
            throw AppError.invalidInput(
                "至少需要保留 1 条作品或具备主页基础资料后再生成自身画像融合草案。"
            )
        }

        // 1. 按需视觉分析 + 增量缓存
        try Task.checkCancellation()
        let (updatedInsights, visualStats) = try await aiService.analyzeSnapshotMedia(
            snapshot: snapshot,
            includedSections: Set(includedSections),
            excludedItemIds: excludedItemIds
        )
        if updatedInsights != snapshot.visualInsights {
            snapshot.visualInsights = updatedInsights
            snapshot.updatedAt = .nowUnixMilliseconds()
            if let saved = try? await repository.saveSocialSnapshot(snapshot) {
                snapshot = saved
            }
        }

        var analysisSnapshot = filteredSnapshot
        analysisSnapshot.visualInsights = updatedInsights

        // 2. 纯 AI 提取融合草案（严禁修改 surfaceStyle）
        try Task.checkCancellation()
        let fusionDraft = try await aiService.extractSelfFusionFromSnapshot(
            currentProfile: currentProfile,
            snapshot: analysisSnapshot,
            visualInsights: updatedInsights,
            visualStats: visualStats,
            supplementaryNote: cleanNote
        )

        try Task.checkCancellation()

        let meaningfulSections = includedSections.filter { key in
            guard let sec = filteredSnapshot.section(for: key) else { return false }
            return !sec.items.isEmpty || sec.status == .collected || sec.status == .partial
        }

        let summary = SocialSnapshotSummary(
            summaryKind: "self_merge",
            personaCautionNote: fusionDraft.personaSummaryNote,
            suggestedIcebreakers: [],
            createdTraitIds: [],
            builtAt: fusionDraft.generatedAt,
            includedSections: meaningfulSections,
            supplementaryNote: cleanNote,
            selfFusion: fusionDraft,
            visualAnalysisStats: visualStats,
            archiveDigestStats: nil
        )

        snapshot.summary = summary
        snapshot.status = .built
        snapshot.updatedAt = .nowUnixMilliseconds()
        let savedSnapshot = (try? await repository.saveSocialSnapshot(snapshot)) ?? snapshot

        return SelfSocialBuildOutput(
            snapshot: savedSnapshot,
            fusionDraft: fusionDraft,
            mergedLifeProfile: fusionDraft.mergedLifeProfile,
            personaSummaryNote: fusionDraft.personaSummaryNote,
            suggestions: fusionDraft.suggestions,
            visualAnalysisStats: visualStats,
            archiveDigestStats: savedSnapshot.summary?.archiveDigestStats
        )
    }

    // MARK: - Private Helpers

    private func resolveContactSnapshot(
        contactId: String,
        snapshotId: String?
    ) async throws -> SocialSnapshotRecord {
        if let cleanId = Self.nonEmpty(snapshotId) {
            guard let snap = try await repository.fetchSocialSnapshot(id: cleanId),
                  snap.ownerType == .contact,
                  snap.contactId == contactId else {
                throw AppError.recordNotFound("采集快照")
            }
            return snap
        }
        let snapshots = try await repository.listSocialSnapshots(ownerType: .contact, ownerId: contactId)
        guard let latest = snapshots.first else {
            throw AppError.recordNotFound("该联系人的社媒采集快照")
        }
        return latest
    }

    private func resolveSelfSnapshot(
        selfProfileId: String,
        snapshotId: String?
    ) async throws -> SocialSnapshotRecord {
        if let cleanId = Self.nonEmpty(snapshotId) {
            guard let snap = try await repository.fetchSocialSnapshot(id: cleanId),
                  snap.ownerType == .selfProfile else {
                throw AppError.recordNotFound("本人社媒采集快照")
            }
            return snap
        }
        let snapshots = try await repository.listSocialSnapshots(ownerType: .selfProfile, ownerId: selfProfileId)
        guard let latest = snapshots.first else {
            throw AppError.recordNotFound("本人社媒采集快照")
        }
        return latest
    }

    private static func nonEmpty(_ raw: String?) -> String? {
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return nil
        }
        return trimmed
    }

    private static func hasProfileContent(_ profile: SocialProfileInfo) -> Bool {
        if nonEmpty(profile.nickname) != nil { return true }
        if nonEmpty(profile.handle) != nil { return true }
        if nonEmpty(profile.bio) != nil { return true }
        if nonEmpty(profile.ipLocation) != nil { return true }
        if nonEmpty(profile.verifiedText) != nil { return true }
        if !profile.tags.isEmpty { return true }
        if !profile.stats.isEmpty { return true }
        return false
    }

    private static func filterSnapshot(
        _ snapshot: SocialSnapshotRecord,
        selectedItemIds: [String]?
    ) -> (
        filteredSnapshot: SocialSnapshotRecord,
        includedSections: [SocialSectionKey],
        excludedItemIds: Set<String>,
        totalItems: Int
    ) {
        let selectedSet = selectedItemIds.map { Set($0) }
        var filteredSections: [String: SocialSectionResult] = [:]
        var includedSections: [SocialSectionKey] = []
        var excludedItemIds = Set<String>()
        var totalItems = 0

        for key in SocialSectionKey.allCases {
            if key == .recommends && snapshot.platform != .douyin {
                filteredSections[key.rawValue] = SocialSectionResult(
                    key: key,
                    status: .unsupported,
                    items: []
                )
                continue
            }

            includedSections.append(key)
            let original = snapshot.section(for: key)
                ?? SocialSectionResult(key: key, status: .empty, items: [])

            let keptItems: [SocialSectionItem]
            if let selectedSet {
                keptItems = original.items.filter { item in
                    if selectedSet.contains(item.id) {
                        return true
                    } else {
                        excludedItemIds.insert(item.id)
                        return false
                    }
                }
            } else {
                keptItems = original.items
            }
            totalItems += keptItems.count

            var nextSection = original
            nextSection.items = keptItems
            filteredSections[key.rawValue] = nextSection
        }

        var copy = snapshot
        copy.sections = filteredSections
        return (copy, includedSections, excludedItemIds, totalItems)
    }
}
