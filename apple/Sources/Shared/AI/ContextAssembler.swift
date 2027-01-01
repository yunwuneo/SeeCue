import Foundation

// MARK: - Assembled Context

/// 为联系人推演拼装的完整上下文包。
public struct AssembledContext: Sendable {
    public let selfProfile: SelfProfileRecord
    public let styleSamples: [StyleSampleRecord]
    public let contact: ContactRecord
    public let effectiveStage: RelationshipStage
    public let stageLabel: String
    public let verifiedTraits: [ContactTraitRecord]
    public let hypothesisTraits: [ContactTraitRecord]
    public let contradictedTraits: [ContactTraitRecord]
    public let negativeLessons: [EpisodicLessonRecord]
    public let positiveLessons: [EpisodicLessonRecord]
    public let relevantFacts: [MemoryFactRecord]
    public let recentMessages: [ChatMessageRecord]
    public let retrievedRefs: SimulationRetrievedRefs
}

// MARK: - Context Assembler

/// 100% 忠实移植自 `src/lib/ai/context-assembler.ts` 与 `src/lib/simulation-utils.ts`。
public enum ContextAssembler {
    public static let sandboxDraftPrefix = "【待测草稿】"
    public static let sandboxContextSeparator = "\n\n【聊天背景】\n"
    public static let maxQuickCueContextLength = 15_500

    public static let neutralQuickCueStyleBlock = """
    【表达风格纪律（用户尚未定制个人表达档案，保持自然中性）】
    - 优先观察当前对话上下文中“我”已经展现出的说话习惯（句长、标点、语气词与松弛度）；若上下文中没有“我”的发言，则使用克制、自然、像真人微信聊天的日常口语。
    - 严禁强行套用刻意口癖、网络热梗或固定语气词。
    - 每条建议回复尽量简短自然，可拆成 1~2 条短句（不要写成端庄长段落或小作文）。
    - 严禁出现典型 AI 腔与油腻表达（如“首先/其次/我完全理解你的感受/太棒了吧！！！/宝/亲爱的”），禁止连续查户口式提问。
    """

    public static func assembleContext(
        repository: any DatabaseRepositoryProtocol,
        contactId: String,
        queryText: String,
        stageOverride: RelationshipStage? = nil,
        userGoal: String? = nil
    ) async throws -> AssembledContext {
        guard let contact = try await repository.fetchContact(id: contactId) else {
            throw AppError.recordNotFound("联系人")
        }

        let selfProfile = try await repository.fetchSelfProfile()
        let allSamples = try await repository.fetchStyleSamples(profileId: selfProfile.id)
        let styleSamples = pickTopStyleSamples(
            allSamples: allSamples,
            searchText: "\(userGoal ?? "") \(queryText)",
            limit: 5
        )

        let allTraits = try await repository.listTraits(contactId: contact.id, status: nil)
        let verifiedTraits = allTraits.filter { $0.status == .verified }
        let hypothesisTraits = allTraits.filter { $0.status == .hypothesis }
        let contradictedTraits = Array(allTraits.filter { $0.status == .contradicted }.prefix(5))

        let allLessons = try await repository.listEpisodicLessons(contactId: contact.id)
        let sortLessons: (EpisodicLessonRecord, EpisodicLessonRecord) -> Bool = { lhs, rhs in
            if lhs.evidenceCount != rhs.evidenceCount {
                return lhs.evidenceCount > rhs.evidenceCount
            }
            return lhs.createdAt > rhs.createdAt
        }
        let negativeLessons = Array(
            allLessons.filter { $0.polarity == .negative }.sorted(by: sortLessons).prefix(6)
        )
        let positiveLessons = Array(
            allLessons.filter { $0.polarity == .positive }.sorted(by: sortLessons).prefix(6)
        )

        let factQuery = "\(userGoal ?? "") \(queryText)".trimmingCharacters(in: .whitespacesAndNewlines)
        let relevantFacts: [MemoryFactRecord]
        if factQuery.isEmpty {
            let active = try await repository.listMemoryFacts(contactId: contact.id, includeInactive: false)
            relevantFacts = Array(active.sorted {
                if $0.importance != $1.importance { return $0.importance > $1.importance }
                return $0.createdAt > $1.createdAt
            }.prefix(8))
        } else {
            let searched = try await repository.searchMemoryFacts(contactId: contact.id, query: factQuery, limit: 8)
            if searched.isEmpty {
                let active = try await repository.listMemoryFacts(contactId: contact.id, includeInactive: false)
                relevantFacts = Array(active.sorted {
                    if $0.importance != $1.importance { return $0.importance > $1.importance }
                    return $0.createdAt > $1.createdAt
                }.prefix(8))
            } else {
                relevantFacts = searched
            }
        }

        let recentMessages = try await fetchRecentMessages(
            repository: repository,
            contactId: contact.id,
            limit: 14
        )

        let effectiveStage = stageOverride ?? contact.relationshipStage
        let stageLabel = "\(effectiveStage.displayName)（\(effectiveStage.subtitle)）"

        let retrievedRefs = SimulationRetrievedRefs(
            factIds: relevantFacts.map(\.id),
            lessonIds: (negativeLessons + positiveLessons).map(\.id),
            sampleIds: styleSamples.map(\.id),
            traitIds: (verifiedTraits + hypothesisTraits).map(\.id)
        )

        return AssembledContext(
            selfProfile: selfProfile,
            styleSamples: styleSamples,
            contact: contact,
            effectiveStage: effectiveStage,
            stageLabel: stageLabel,
            verifiedTraits: verifiedTraits,
            hypothesisTraits: hypothesisTraits,
            contradictedTraits: contradictedTraits,
            negativeLessons: negativeLessons,
            positiveLessons: positiveLessons,
            relevantFacts: relevantFacts,
            recentMessages: recentMessages,
            retrievedRefs: retrievedRefs
        )
    }

    public static func pickTopStyleSamples(
        allSamples: [StyleSampleRecord],
        searchText: String,
        limit: Int = 5
    ) -> [StyleSampleRecord] {
        let lower = searchText.lowercased()
        let scored = allSamples.enumerated().map { idx, sample -> (StyleSampleRecord, Int, Int) in
            var score = 0
            if !sample.scenarioTag.isEmpty && lower.contains(sample.scenarioTag.lowercased()) {
                score += 5
            }
            if let why = sample.whyItWorks, !why.isEmpty {
                let snippet = String(why.prefix(4)).lowercased()
                if lower.contains(snippet) {
                    score += 1
                }
            }
            return (sample, score, idx)
        }
        return scored
            .sorted { lhs, rhs in
                if lhs.1 != rhs.1 { return lhs.1 > rhs.1 }
                return lhs.2 < rhs.2
            }
            .prefix(limit)
            .map(\.0)
    }

    private static func fetchRecentMessages(
        repository: any DatabaseRepositoryProtocol,
        contactId: String,
        limit: Int
    ) async throws -> [ChatMessageRecord] {
        let sessions = try await repository.listChatSessions(contactId: contactId)
            .sorted { ($0.occurredAt ?? $0.createdAt) > ($1.occurredAt ?? $1.createdAt) }

        var collected: [ChatMessageRecord] = []
        for session in sessions {
            if collected.count >= limit { break }
            let messages = try await repository.fetchChatMessages(sessionId: session.id)
                .sorted { $0.seqOrder < $1.seqOrder }
            if !messages.isEmpty {
                collected = messages + collected
            }
        }

        if collected.count > limit {
            return Array(collected.suffix(limit))
        }
        return collected
    }

    // MARK: - Self Background & Persona Formatting

    public static func hasSelfLifeProfileContent(_ lifeProfile: SelfLifeProfile) -> Bool {
        !lifeProfile.interests.isEmpty
            || !lifeProfile.lifestyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !lifeProfile.appearanceAndStyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !lifeProfile.publicExpressionStyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !lifeProfile.publicImpression.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !lifeProfile.valueHighlights.isEmpty
            || !lifeProfile.selfBioSummary.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public static func isSelfStyleCustomized(profile: SelfProfileRecord, samplesCount: Int) -> Bool {
        if samplesCount > 0 { return true }
        let defStyle = SurfaceStyle.default
        let defCore = CorePersona.default
        if profile.surfaceStyle != defStyle { return true }
        if profile.corePersona != defCore { return true }
        if profile.antiPatterns != SelfProfileRecord.defaultAntiPatterns { return true }
        return false
    }

    /// 参谋脑 Stage 1 专用精简背景块：刻意排除 `surfaceStyle` 与原话示例，避免语言风格干扰战略推演。
    public static func formatSelfBackgroundForStrategy(_ profile: SelfProfileRecord) -> String {
        let lp = profile.lifeProfile
        guard hasSelfLifeProfileContent(lp) else { return "" }

        var lines: [String] = []
        if !lp.interests.isEmpty {
            lines.append("- 兴趣：\(clipForBudget(lp.interests.joined(separator: "、"), maxLength: 70))")
        }
        if !lp.lifestyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            lines.append("- 生活方式：\(clipForBudget(lp.lifestyle, maxLength: 55))")
        }
        if !lp.appearanceAndStyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            lines.append("- 外在气质：\(clipForBudget(lp.appearanceAndStyle, maxLength: 50))")
        }
        if !lp.publicImpression.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            lines.append("- 主页第一印象：\(clipForBudget(lp.publicImpression, maxLength: 55))")
        }
        if !lp.selfBioSummary.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            lines.append("- 自我定位：\(clipForBudget(lp.selfBioSummary, maxLength: 45))")
        }
        if !lp.valueHighlights.isEmpty && lines.joined(separator: "\n").count < 210 {
            lines.append("- 价值亮点：\(clipForBudget(lp.valueHighlights.joined(separator: "、"), maxLength: 50))")
        }
        if !lp.publicExpressionStyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && lines.joined(separator: "\n").count < 220 {
            lines.append("- 公开表达：\(clipForBudget(lp.publicExpressionStyle, maxLength: 40))")
        }

        guard !lines.isEmpty else { return "" }
        let header = "【我的真实背景参考（仅用于寻找共同话题与真实共鸣切入点）】"
        let body = lines.joined(separator: "\n")
        let full = "\(header)\n\(body)"
        return full.count > 290 ? "\(header)\n\(clipForBudget(body, maxLength: 260))" : full
    }

    public static func formatSelfPersonaBlock(
        profile: SelfProfileRecord,
        samples: [StyleSampleRecord]
    ) -> String {
        let catchphrases = profile.surfaceStyle.catchphrases.isEmpty
            ? "无特别限制"
            : profile.surfaceStyle.catchphrases.joined(separator: "、")

        var lines: [String] = [
            "【自我表达体系：\(profile.name)】",
            "- 句长与分条习惯：\(profile.surfaceStyle.sentenceLength)；\(profile.surfaceStyle.chunkingHabit)",
            "- 标点与断句：\(profile.surfaceStyle.punctuationHabit)",
            "- 高频口癖/语气词：\(catchphrases)",
            "- 表情使用习惯：\(profile.surfaceStyle.emojiHabit)",
            "- 幽默方式：\(profile.corePersona.humorStyle)",
            "- 表达边界：\(profile.corePersona.expressionBoundary)",
            "- 整体社交气质：\(profile.corePersona.socialVibe)",
            "- 【绝对禁止 / 油腻雷区（Anti-Patterns）】：",
        ]
        for pattern in profile.antiPatterns {
            lines.append("  * \(pattern)")
        }

        if !samples.isEmpty {
            lines.append("")
            lines.append("【我的真实高光回复示例（Few-Shot 语感锚定）】")
            for (index, sample) in samples.enumerated() {
                lines.append("示例 \(index + 1)（场景：\(sample.scenarioTag)）：")
                lines.append("  情境/对方说：\(sample.contextPrompt)")
                lines.append("  我的真实回复：\(sample.myActualReply)")
                if let why = sample.whyItWorks, !why.isEmpty {
                    lines.append("  风格要点：\(why)")
                }
            }
        }

        let lp = profile.lifeProfile
        if hasSelfLifeProfileContent(lp) {
            var lifeLines: [String] = []
            if !lp.interests.isEmpty {
                lifeLines.append("- 兴趣喜好：\(lp.interests.joined(separator: "、"))")
            }
            if !lp.lifestyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                lifeLines.append("- 生活方式：\(lp.lifestyle.trimmingCharacters(in: .whitespacesAndNewlines))")
            }
            if !lp.appearanceAndStyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                lifeLines.append("- 外在形象与气质：\(lp.appearanceAndStyle.trimmingCharacters(in: .whitespacesAndNewlines))")
            }
            if !lp.publicExpressionStyle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                lifeLines.append("- 公开社媒表达特点：\(lp.publicExpressionStyle.trimmingCharacters(in: .whitespacesAndNewlines))")
            }
            if !lp.publicImpression.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                lifeLines.append("- 主页第一印象：\(lp.publicImpression.trimmingCharacters(in: .whitespacesAndNewlines))")
            }
            if !lp.valueHighlights.isEmpty {
                lifeLines.append("- 价值亮点：\(lp.valueHighlights.joined(separator: "、"))")
            }
            if !lp.selfBioSummary.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                lifeLines.append("- 自我定位：\(lp.selfBioSummary.trimmingCharacters(in: .whitespacesAndNewlines))")
            }
            lines.append("")
            lines.append("【我的真实生活画像与公开展示面】")
            lines.append(contentsOf: lifeLines)
            lines.append("注：上述表层语言习惯、绝对禁止雷区与高光示例对私聊措辞拥有最高优先级；生活画像仅用于保持事实一致与避免人设违和，禁止把社媒文案腔带入私聊。")
        }

        return lines.joined(separator: "\n")
    }

    // MARK: - Target Context Formatting

    public static func formatTargetContextBlock(_ ctx: AssembledContext) -> String {
        var lines: [String] = [
            "【对方基础信息】",
            "- 昵称：\(ctx.contact.nickname)",
            "- 当前关系阶段：\(ctx.stageLabel)",
        ]
        if let goal = ctx.contact.currentGoal, !goal.isEmpty {
            lines.append("- 长期关系定位/目标：\(goal)")
        }
        if let note = ctx.contact.summaryNote, !note.isEmpty {
            lines.append("- 手动备忘：\(note)")
        }

        lines.append("")
        lines.append("【对方画像 —— 已确认印象（高/中置信度，可直接作为推演依据）】")
        if ctx.verifiedTraits.isEmpty {
            lines.append("（暂无经真实聊天验证的画像条目）")
        } else {
            for t in ctx.verifiedTraits {
                lines.append("- [\(t.category.rawValue)/\(t.confidence.rawValue)] \(t.traitKey)：\(t.traitValue)")
            }
        }

        lines.append("")
        lines.append("【对方画像 —— 冷启动待验证假设（低置信度 / 社交媒体精装展示面）】")
        lines.append("⚠️ 硬性约束：以下信息来自公开社媒，存在滤镜与精装人设偏差。仅可用于找破冰切入点或轻量试探，禁止当作既定事实做强判断！")
        if ctx.hypothesisTraits.isEmpty {
            lines.append("（暂无待验证的冷启动假设）")
        } else {
            for t in ctx.hypothesisTraits {
                lines.append("- [\(t.category.rawValue)/\(t.confidence.rawValue)-hypothesis] \(t.traitKey)：\(t.traitValue)")
            }
        }

        if !ctx.contradictedTraits.isEmpty {
            lines.append("")
            lines.append("【已停用的旧印象（请避免再按旧印象误判）】")
            for t in ctx.contradictedTraits {
                lines.append("- ~~\(t.traitKey)：\(t.traitValue)~~")
            }
        }

        lines.append("")
        lines.append("【实战红灯区 —— 避坑规则（最高优先级约束，严禁再犯！）】")
        if ctx.negativeLessons.isEmpty {
            lines.append("（暂无历史踩雷记录）")
        } else {
            for l in ctx.negativeLessons {
                lines.append("- [避坑·\(l.scenarioTag)·验证\(l.evidenceCount)次] 曾因「\(l.triggerAction)」导致对方「\(l.targetReaction)」 => 规则：\(l.actionableRule)")
            }
        }

        lines.append("")
        lines.append("【实战绿灯区 —— 已验证有效的沟通策略】")
        if ctx.positiveLessons.isEmpty {
            lines.append("（暂无历史有效策略记录）")
        } else {
            for l in ctx.positiveLessons {
                lines.append("- [有效·\(l.scenarioTag)·验证\(l.evidenceCount)次] 做过「\(l.triggerAction)」对方反应「\(l.targetReaction)」 => 规则：\(l.actionableRule)")
            }
        }

        lines.append("")
        lines.append("【记住的小事 —— 相关历史事实记忆（Facts）】")
        if ctx.relevantFacts.isEmpty {
            lines.append("（暂无相关历史事实）")
        } else {
            for f in ctx.relevantFacts {
                lines.append("- [\(f.category.rawValue)/重要度\(f.importance)] \(f.factText)")
            }
        }

        if !ctx.recentMessages.isEmpty {
            lines.append("")
            lines.append("【最近已归档的聊天片段（时间顺序）】")
            for m in ctx.recentMessages {
                let who: String
                switch m.sender {
                case .me: who = "我"
                case .target: who = ctx.contact.nickname
                case .system: who = "系统"
                }
                let quotePart = m.quotedContent.map { " (引用: \"\($0)\")" } ?? ""
                lines.append("\(who)\(quotePart)：\(m.content)")
            }
        }

        return lines.joined(separator: "\n")
    }

    // MARK: - Social Digest Formatting (Layered Recent Focus + Deterministic Stats)

    public static func buildSocialDigestBlocks(
        snapshot: SocialSnapshotRecord,
        visualInsights: [String: CachedSocialItemVisualInsight]
    ) -> (
        profileMetaJSON: String,
        deterministicStatsJSON: String,
        recentFocusJSON: String,
        earlierArchiveJSON: String,
        totalItems: Int,
        recentFocusCount: Int,
        archiveItemCount: Int,
        unavailableSections: [String]
    ) {
        let isDouyin = snapshot.platform == .douyin
        let orderedKeys: [SocialSectionKey] = [.posts, .recommends, .likes, .favorites]

        var sectionStatuses: [String: String] = [:]
        var unavailableSections: [String] = []
        var sectionCounts: [String: Int] = [:]
        var recentFocusBySection: [String: [[String: Any]]] = [:]
        var earlierArchiveBySection: [String: [[String: Any]]] = [:]
        var mediaDist: [String: Int] = ["text": 0, "image": 0, "image_set": 0, "video": 0]
        var activeTagCounts: [String: Int] = [:]
        var passiveTagCounts: [String: Int] = [:]
        var repostCount = 0
        var originalCount = 0
        var totalItems = 0
        var recentFocusCount = 0
        var archiveItemCount = 0

        for key in orderedKeys {
            if key == .recommends && !isDouyin { continue }
            guard let sec = snapshot.section(for: key) else { continue }
            sectionStatuses[key.rawValue] = sec.status.rawValue
            sectionCounts[key.rawValue] = sec.items.count

            if sec.items.isEmpty,
               [.private, .loginRequired, .unsupported, .skipped, .failed, .empty].contains(sec.status) {
                let message = sec.statusMessage.map { "（\($0)）" } ?? ""
                unavailableSections.append("\(sectionDisplayLabel(key, platform: snapshot.platform))：状态=\(sec.status.rawValue)\(message)")
            }

            var recentArr: [[String: Any]] = []
            var earlierArr: [[String: Any]] = []

            for (idx, item) in sec.items.enumerated() {
                totalItems += 1
                if item.isRepost == true { repostCount += 1 } else { originalCount += 1 }
                let mType = item.media?.mediaType.rawValue ?? "text"
                mediaDist[mType, default: 0] += 1

                for tag in item.tags {
                    let cleaned = tag.replacingOccurrences(of: "#", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
                    if cleaned.isEmpty { continue }
                    if key == .posts {
                        activeTagCounts[cleaned, default: 0] += 1
                    } else {
                        passiveTagCounts[cleaned, default: 0] += 1
                    }
                }

                let isPinned = item.media?.isPinned == true
                let inRecentWindow = idx < 20 || isPinned
                let projected = projectDigestItem(
                    section: key,
                    item: item,
                    visualInsight: visualInsights[item.id]?.insight,
                    maxTextLength: inRecentWindow ? 240 : 140
                )

                if inRecentWindow {
                    recentArr.append(projected)
                    recentFocusCount += 1
                } else if earlierArr.count < 60 {
                    earlierArr.append(projected)
                    archiveItemCount += 1
                } else {
                    archiveItemCount += 1
                }
            }

            if !recentArr.isEmpty { recentFocusBySection[key.rawValue] = recentArr }
            if !earlierArr.isEmpty { earlierArchiveBySection[key.rawValue] = earlierArr }
        }

        let topActiveTags = activeTagCounts.sorted { $0.value > $1.value }.prefix(15)
            .map { ["tag": $0.key, "count": $0.value] as [String: Any] }
        let topPassiveTags = passiveTagCounts.sorted { $0.value > $1.value }.prefix(15)
            .map { ["tag": $0.key, "count": $0.value] as [String: Any] }

        let sanitizedResolvedURL = stripQueryAndFragment(snapshot.resolvedUrl)
        let profileMetaDict: [String: Any] = [
            "platform": snapshot.platform.rawValue,
            "resolvedUrl": sanitizedResolvedURL,
            "profile": [
                "nickname": snapshot.profile.nickname ?? "",
                "handle": snapshot.profile.handle ?? "",
                "bio": snapshot.profile.bio ?? "",
                "ipLocation": snapshot.profile.ipLocation ?? "",
                "gender": snapshot.profile.gender ?? "",
                "verifiedText": snapshot.profile.verifiedText ?? "",
                "stats": snapshot.profile.stats.map { ["label": $0.label, "value": $0.value] },
                "tags": snapshot.profile.tags,
            ],
            "sectionStatuses": sectionStatuses,
        ]

        let statsDict: [String: Any] = [
            "totalItems": totalItems,
            "sectionCounts": sectionCounts,
            "originalCount": originalCount,
            "repostCount": repostCount,
            "repostRatio": totalItems > 0 ? Double(repostCount) / Double(totalItems) : 0.0,
            "mediaTypeDistribution": mediaDist,
            "topActiveTags": topActiveTags,
            "topPassiveTags": topPassiveTags,
        ]

        return (
            profileMetaJSON: prettyJSON(profileMetaDict),
            deterministicStatsJSON: prettyJSON(statsDict),
            recentFocusJSON: prettyJSON(recentFocusBySection),
            earlierArchiveJSON: prettyJSON(earlierArchiveBySection),
            totalItems: totalItems,
            recentFocusCount: recentFocusCount,
            archiveItemCount: archiveItemCount,
            unavailableSections: unavailableSections
        )
    }

    private static func projectDigestItem(
        section: SocialSectionKey,
        item: SocialSectionItem,
        visualInsight: SocialItemVisualInsight?,
        maxTextLength: Int
    ) -> [String: Any] {
        var dict: [String: Any] = [
            "id": item.id,
            "section": section.rawValue,
            "text": clipForBudget(item.text, maxLength: maxTextLength),
            "tags": Array(item.tags.prefix(6)),
        ]
        if let title = item.title, !title.isEmpty {
            dict["title"] = clipForBudget(title, maxLength: 100)
        }
        if let publishedAt = item.publishedAt, !publishedAt.isEmpty {
            dict["publishedAt"] = publishedAt
        }
        if let likesText = item.likesText, !likesText.isEmpty {
            dict["likesText"] = likesText
        }
        if item.isRepost == true {
            dict["isRepost"] = true
        }
        if item.media?.isPinned == true {
            dict["isPinned"] = true
        }
        if let insight = visualInsight {
            var vis: [String: Any] = [
                "visualSummary": insight.visualSummary,
                "sceneAndSetting": insight.sceneAndSetting,
                "aestheticAndVibe": insight.aestheticAndVibe,
                "lifestyleClues": insight.lifestyleClues,
                "personaRelevance": insight.personaRelevance.rawValue,
            ]
            if let subject = insight.subjectPresentation { vis["subjectPresentation"] = subject }
            if let textInImg = insight.textInImage { vis["textInImage"] = textInImg }
            dict["visualInsight"] = vis
        }
        return dict
    }

    private static func sectionDisplayLabel(_ key: SocialSectionKey, platform: SocialPlatform) -> String {
        switch (platform, key) {
        case (.xiaohongshu, .posts): return "笔记（posts）"
        case (.weibo, .posts): return "微博（posts）"
        case (.douyin, .posts): return "作品（posts）"
        case (.douyin, .recommends): return "推荐（recommends）"
        case (.xiaohongshu, .likes): return "赞过（likes）"
        case (.weibo, .likes): return "赞（likes）"
        case (.douyin, .likes): return "喜欢（likes）"
        case (_, .favorites): return "收藏（favorites）"
        default: return "\(key.displayName)（\(key.rawValue)）"
        }
    }

    // MARK: - String & Safety Helpers

    public static func escapePromptTagContent(_ text: String) -> String {
        text.replacingOccurrences(of: "<", with: "\\u003c")
    }

    public static func stripQueryAndFragment(_ rawURL: String) -> String {
        guard var components = URLComponents(string: rawURL) else {
            return rawURL.components(separatedBy: "?").first?.components(separatedBy: "#").first ?? rawURL
        }
        components.query = nil
        components.fragment = nil
        return components.string ?? rawURL
    }

    public static func clipForBudget(_ text: String, maxLength: Int) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.count <= maxLength { return trimmed }
        return String(trimmed.prefix(max(0, maxLength - 1))) + "…"
    }

    public static func truncateQuickCueContext(_ text: String, maxLength: Int = maxQuickCueContextLength) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.count <= maxLength { return trimmed }
        let suffix = "\n…（内容过长，已自动截断）"
        return String(trimmed.prefix(max(0, maxLength - suffix.count))) + suffix
    }

    public static func formatSandboxInputContext(draftMessage: String, chatContext: String = "") -> String {
        let draft = draftMessage.trimmingCharacters(in: .whitespacesAndNewlines)
        let ctx = chatContext.trimmingCharacters(in: .whitespacesAndNewlines)
        if !ctx.isEmpty {
            return "\(sandboxDraftPrefix)\(draft)\(sandboxContextSeparator)\(ctx)"
        }
        return "\(sandboxDraftPrefix)\(draft)"
    }

    public static func normalizeLessonRuleFingerprint(polarity: LessonPolarity, actionableRule: String) -> String {
        let trimmed = actionableRule
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: "。！!？?；;"))
            .lowercased()
        return "\(polarity.rawValue)::\(trimmed)"
    }

    private static func prettyJSON(_ object: Any) -> String {
        guard JSONSerialization.isValidJSONObject(object),
              let data = try? JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys]),
              let string = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return string
    }
}
