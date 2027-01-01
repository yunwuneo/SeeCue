import Foundation

// MARK: - Export Prompt

public enum AIMemoryImportPrompt {
    public static let schemaIdentifier = "seecue_ai_memory_v1"

    /// 与 Web 端 `AI_MEMORY_EXPORT_PROMPT` 保持一致的中文导出提示词：引导外部 AI 整理个人聊天风格与常聊联系人记忆。
    public static let exportPrompt: String = """
    请基于你对我的记忆、自定义指令和过往聊天，帮我整理一份适合导入「SeeCue 社交参谋」的记忆档案。

    请整理以下两部分内容：
    1. 我在日常人际聊天与社交沟通中的表达风格、核心性格画像、生活兴趣和真实高光回复示例；
    2. 我在聊天中提过或常联系的具体联系人，以及你确定记住的 TA 的特征、共同记忆和相处经验。

    请严格遵守以下要求：
    - 只提取日常社交与人际沟通风格，过滤掉写代码、办公排版、Markdown 分点、工作汇报等工作/编程指令偏好；
    - 只写你确定记住的内容，没有记忆的字段请留 "" 或 []，严禁猜测、补全或编造虚构联系人；
    - 排除一切高敏隐私信息（身份证号、手机号、银行卡号、密码、验证码、详细门牌地址等）；
    - 只输出单个 ```json ... ``` 代码块，不要在代码块前后添加多余解释，字段严格遵循下方 `seecue_ai_memory_v1` 格式：

    ```json
    {
      "schema": "seecue_ai_memory_v1",
      "sourceAi": "填写你的名称，例如 ChatGPT / Claude / Gemini / 豆包",
      "selfProfile": {
        "surfaceStyle": {
          "sentenceLength": "平时发消息的句子长短习惯",
          "punctuationHabit": "标点和断句习惯",
          "catchphrases": ["常说的口癖或语气词"],
          "emojiHabit": "表情或 emoji 使用习惯",
          "chunkingHabit": "习惯一次发一段还是拆成多条短消息"
        },
        "corePersona": {
          "humorStyle": "幽默方式，例如冷幽默、轻微自嘲、爱吐槽",
          "expressionBoundary": "聊天分寸与边界，例如不讨好、不急于解释",
          "socialVibe": "整体给人的社交气质关键词"
        },
        "antiPatterns": ["我绝对不想说出的话或讨厌的表达方式"],
        "lifeProfile": {
          "interests": ["日常兴趣爱好"],
          "lifestyle": "生活方式与作息习惯",
          "appearanceAndStyle": "穿搭审美与外在气质",
          "publicExpressionStyle": "在朋友圈/社媒上的表达特点",
          "publicImpression": "给人的第一印象",
          "valueHighlights": ["看重的事或闪光点"],
          "selfBioSummary": "一句话自我概括"
        },
        "styleSamples": [
          {
            "scenarioTag": "场景标签，如 破冰 / 接梗 / 拒绝",
            "contextPrompt": "对方当时说的话或情境",
            "myActualReply": "我真实的回复",
            "whyItWorks": "这句回复的风格要点（可选）"
          }
        ]
      },
      "contacts": [
        {
          "nickname": "联系人称呼或备注名",
          "relationshipStage": "枚举之一: initial | warming | flirting | cooling | dating | work | friend",
          "currentGoal": "我目前和 TA 的相处目标（可选）",
          "summaryNote": "简短备注（可选）",
          "traits": [
            {
              "category": "枚举之一: interest | aesthetic | personality | comm_style | boundary | background",
              "traitKey": "特征名称，如 饮食偏好",
              "traitValue": "具体特征内容",
              "evidence": "简短记忆依据（可选）"
            }
          ],
          "memoryFacts": [
            {
              "category": "枚举之一: preference | event | schedule | person | taboo",
              "factText": "具体记住的一件小事或事实",
              "importance": 3
            }
          ],
          "episodicLessons": [
            {
              "polarity": "枚举之一: positive | negative",
              "scenarioTag": "场景标签",
              "triggerAction": "当时做了什么或说了什么",
              "targetReaction": "TA 的反应",
              "actionableRule": "以后相处时可直接照做的经验规则"
            }
          ]
        }
      ]
    }
    ```
    """
}

// MARK: - Errors

public enum AIMemoryImportError: LocalizedError, Sendable, Equatable {
    case emptyInput
    case inputTooLong(maxCharacters: Int)
    case emptyMemoryContent
    case noStructuredJSON
    case aiFallbackRequiresKey
    case aiFallbackFailed(String)

    public var errorDescription: String? {
        switch self {
        case .emptyInput:
            return "请先粘贴来自其他 AI 的回复内容。"
        case .inputTooLong(let maxCharacters):
            return "粘贴的内容过长（最多支持 \(maxCharacters) 字），请精简后再试。"
        case .emptyMemoryContent:
            return "已识别出记忆格式，但里面没有可导入的有效内容。你可以换一段回复再试。"
        case .noStructuredJSON:
            return "没有在回复里识别出标准记忆格式。"
        case .aiFallbackRequiresKey:
            return "这段文字没有按固定格式输出，需要借助本机 AI 自动整理；请先填写 API Key。"
        case .aiFallbackFailed(let detail):
            return detail.isEmpty ? "自动整理失败，请稍后重试，或让对方按提示词重新输出。" : "自动整理失败：\(detail)"
        }
    }
}

// MARK: - Protocol Draft Models

public enum AIMemoryImportSource: String, Codable, Sendable, Equatable {
    case localJSON = "local_json"
    case aiFallback = "ai_fallback"

    public var badgeText: String {
        switch self {
        case .localJSON: return "本地直接解析，未消耗 AI 额度"
        case .aiFallback: return "已由本机 AI 自动整理"
        }
    }
}

public struct ImportedSurfaceStyleDraft: Codable, Sendable, Equatable {
    public var sentenceLength: String
    public var punctuationHabit: String
    public var catchphrases: [String]
    public var emojiHabit: String
    public var chunkingHabit: String

    public init(
        sentenceLength: String = "",
        punctuationHabit: String = "",
        catchphrases: [String] = [],
        emojiHabit: String = "",
        chunkingHabit: String = ""
    ) {
        self.sentenceLength = sentenceLength
        self.punctuationHabit = punctuationHabit
        self.catchphrases = catchphrases
        self.emojiHabit = emojiHabit
        self.chunkingHabit = chunkingHabit
    }

    public var isEmpty: Bool {
        sentenceLength.isEmpty
            && punctuationHabit.isEmpty
            && catchphrases.isEmpty
            && emojiHabit.isEmpty
            && chunkingHabit.isEmpty
    }
}

public struct ImportedCorePersonaDraft: Codable, Sendable, Equatable {
    public var humorStyle: String
    public var expressionBoundary: String
    public var socialVibe: String

    public init(
        humorStyle: String = "",
        expressionBoundary: String = "",
        socialVibe: String = ""
    ) {
        self.humorStyle = humorStyle
        self.expressionBoundary = expressionBoundary
        self.socialVibe = socialVibe
    }

    public var isEmpty: Bool {
        humorStyle.isEmpty && expressionBoundary.isEmpty && socialVibe.isEmpty
    }
}

public struct ImportedLifeProfileDraft: Codable, Sendable, Equatable {
    public var interests: [String]
    public var lifestyle: String
    public var appearanceAndStyle: String
    public var publicExpressionStyle: String
    public var publicImpression: String
    public var valueHighlights: [String]
    public var selfBioSummary: String

    public init(
        interests: [String] = [],
        lifestyle: String = "",
        appearanceAndStyle: String = "",
        publicExpressionStyle: String = "",
        publicImpression: String = "",
        valueHighlights: [String] = [],
        selfBioSummary: String = ""
    ) {
        self.interests = interests
        self.lifestyle = lifestyle
        self.appearanceAndStyle = appearanceAndStyle
        self.publicExpressionStyle = publicExpressionStyle
        self.publicImpression = publicImpression
        self.valueHighlights = valueHighlights
        self.selfBioSummary = selfBioSummary
    }

    public var isEmpty: Bool {
        interests.isEmpty
            && lifestyle.isEmpty
            && appearanceAndStyle.isEmpty
            && publicExpressionStyle.isEmpty
            && publicImpression.isEmpty
            && valueHighlights.isEmpty
            && selfBioSummary.isEmpty
    }
}

public struct ImportedStyleSampleDraft: Identifiable, Codable, Sendable, Equatable {
    public var id: String
    public var scenarioTag: String
    public var contextPrompt: String
    public var myActualReply: String
    public var whyItWorks: String?

    public init(
        id: String = UUID().uuidString.lowercased(),
        scenarioTag: String,
        contextPrompt: String,
        myActualReply: String,
        whyItWorks: String? = nil
    ) {
        self.id = id
        self.scenarioTag = scenarioTag
        self.contextPrompt = contextPrompt
        self.myActualReply = myActualReply
        self.whyItWorks = whyItWorks
    }
}

public struct ImportedSelfProfileDraft: Codable, Sendable, Equatable {
    public var surfaceStyle: ImportedSurfaceStyleDraft
    public var corePersona: ImportedCorePersonaDraft
    public var antiPatterns: [String]
    public var lifeProfile: ImportedLifeProfileDraft
    public var styleSamples: [ImportedStyleSampleDraft]

    public init(
        surfaceStyle: ImportedSurfaceStyleDraft = ImportedSurfaceStyleDraft(),
        corePersona: ImportedCorePersonaDraft = ImportedCorePersonaDraft(),
        antiPatterns: [String] = [],
        lifeProfile: ImportedLifeProfileDraft = ImportedLifeProfileDraft(),
        styleSamples: [ImportedStyleSampleDraft] = []
    ) {
        self.surfaceStyle = surfaceStyle
        self.corePersona = corePersona
        self.antiPatterns = antiPatterns
        self.lifeProfile = lifeProfile
        self.styleSamples = styleSamples
    }

    public var hasSurfaceStyle: Bool { !surfaceStyle.isEmpty }
    public var hasCorePersona: Bool { !corePersona.isEmpty }
    public var hasAntiPatterns: Bool { !antiPatterns.isEmpty }
    public var hasLifeProfile: Bool { !lifeProfile.isEmpty }
    public var hasStyleSamples: Bool { !styleSamples.isEmpty }

    public var isEmpty: Bool {
        !hasSurfaceStyle && !hasCorePersona && !hasAntiPatterns && !hasLifeProfile && !hasStyleSamples
    }
}

public struct ImportedTraitDraft: Identifiable, Codable, Sendable, Equatable {
    public var id: String
    public var category: TraitCategory
    public var traitKey: String
    public var traitValue: String
    public var evidence: String?

    public init(
        id: String = UUID().uuidString.lowercased(),
        category: TraitCategory,
        traitKey: String,
        traitValue: String,
        evidence: String? = nil
    ) {
        self.id = id
        self.category = category
        self.traitKey = traitKey
        self.traitValue = traitValue
        self.evidence = evidence
    }
}

public struct ImportedMemoryFactDraft: Identifiable, Codable, Sendable, Equatable {
    public var id: String
    public var category: MemoryFactCategory
    public var factText: String
    public var importance: Int

    public init(
        id: String = UUID().uuidString.lowercased(),
        category: MemoryFactCategory,
        factText: String,
        importance: Int = 3
    ) {
        self.id = id
        self.category = category
        self.factText = factText
        self.importance = importance
    }
}

public struct ImportedEpisodicLessonDraft: Identifiable, Codable, Sendable, Equatable {
    public var id: String
    public var polarity: LessonPolarity
    public var scenarioTag: String
    public var triggerAction: String
    public var targetReaction: String
    public var actionableRule: String

    public init(
        id: String = UUID().uuidString.lowercased(),
        polarity: LessonPolarity,
        scenarioTag: String,
        triggerAction: String,
        targetReaction: String,
        actionableRule: String
    ) {
        self.id = id
        self.polarity = polarity
        self.scenarioTag = scenarioTag
        self.triggerAction = triggerAction
        self.targetReaction = targetReaction
        self.actionableRule = actionableRule
    }
}

public struct ImportedContactDraft: Identifiable, Codable, Sendable, Equatable {
    public var id: String
    public var nickname: String
    public var relationshipStage: RelationshipStage
    public var currentGoal: String
    public var summaryNote: String
    public var traits: [ImportedTraitDraft]
    public var memoryFacts: [ImportedMemoryFactDraft]
    public var episodicLessons: [ImportedEpisodicLessonDraft]

    public init(
        id: String = UUID().uuidString.lowercased(),
        nickname: String,
        relationshipStage: RelationshipStage = .initial,
        currentGoal: String = "",
        summaryNote: String = "",
        traits: [ImportedTraitDraft] = [],
        memoryFacts: [ImportedMemoryFactDraft] = [],
        episodicLessons: [ImportedEpisodicLessonDraft] = []
    ) {
        self.id = id
        self.nickname = nickname
        self.relationshipStage = relationshipStage
        self.currentGoal = currentGoal
        self.summaryNote = summaryNote
        self.traits = traits
        self.memoryFacts = memoryFacts
        self.episodicLessons = episodicLessons
    }

    public var totalEntryCount: Int {
        traits.count + memoryFacts.count + episodicLessons.count
    }
}

public struct AIMemoryImportDraft: Codable, Sendable, Equatable {
    public var sourceAi: String?
    public var selfProfile: ImportedSelfProfileDraft
    public var contacts: [ImportedContactDraft]

    public init(
        sourceAi: String? = nil,
        selfProfile: ImportedSelfProfileDraft = ImportedSelfProfileDraft(),
        contacts: [ImportedContactDraft] = []
    ) {
        self.sourceAi = sourceAi
        self.selfProfile = selfProfile
        self.contacts = contacts
    }

    public var isEmpty: Bool {
        selfProfile.isEmpty && contacts.isEmpty
    }
}

// MARK: - Selection, Parse Result & Apply Contracts

public struct AIMemoryImportSelfSelections: Codable, Sendable, Equatable {
    public var includeSurfaceStyle: Bool
    public var includeCorePersona: Bool
    public var includeAntiPatterns: Bool
    public var includeLifeProfile: Bool
    public var includeStyleSamples: Bool

    public init(
        includeSurfaceStyle: Bool = true,
        includeCorePersona: Bool = true,
        includeAntiPatterns: Bool = true,
        includeLifeProfile: Bool = true,
        includeStyleSamples: Bool = true
    ) {
        self.includeSurfaceStyle = includeSurfaceStyle
        self.includeCorePersona = includeCorePersona
        self.includeAntiPatterns = includeAntiPatterns
        self.includeLifeProfile = includeLifeProfile
        self.includeStyleSamples = includeStyleSamples
    }

    public func selectedSectionCount(for profile: ImportedSelfProfileDraft) -> Int {
        var count = 0
        if profile.hasSurfaceStyle && includeSurfaceStyle { count += 1 }
        if profile.hasCorePersona && includeCorePersona { count += 1 }
        if profile.hasAntiPatterns && includeAntiPatterns { count += 1 }
        if profile.hasLifeProfile && includeLifeProfile { count += 1 }
        if profile.hasStyleSamples && includeStyleSamples { count += 1 }
        return count
    }
}

public enum AIMemoryImportContactTarget: Codable, Sendable, Equatable, Hashable {
    case create
    case merge(contactId: String)
}

public struct AIMemoryImportContactPlan: Codable, Sendable, Equatable {
    public var importContact: ImportedContactDraft
    public var included: Bool
    public var target: AIMemoryImportContactTarget

    public init(
        importContact: ImportedContactDraft,
        included: Bool = true,
        target: AIMemoryImportContactTarget = .create
    ) {
        self.importContact = importContact
        self.included = included
        self.target = target
    }
}

public struct AIMemoryImportParseResult: Sendable, Equatable {
    public var draft: AIMemoryImportDraft
    public var source: AIMemoryImportSource
    public var truncated: Bool
    public var matchedTargets: [String: AIMemoryImportContactTarget]

    public init(
        draft: AIMemoryImportDraft,
        source: AIMemoryImportSource,
        truncated: Bool = false,
        matchedTargets: [String: AIMemoryImportContactTarget] = [:]
    ) {
        self.draft = draft
        self.source = source
        self.truncated = truncated
        self.matchedTargets = matchedTargets
    }
}

public struct AIMemoryImportApplyRequest: Sendable, Equatable {
    public var sourceAi: String?
    public var selfProfile: ImportedSelfProfileDraft?
    public var selfSelections: AIMemoryImportSelfSelections
    public var contactPlans: [AIMemoryImportContactPlan]

    public init(
        sourceAi: String? = nil,
        selfProfile: ImportedSelfProfileDraft? = nil,
        selfSelections: AIMemoryImportSelfSelections = AIMemoryImportSelfSelections(),
        contactPlans: [AIMemoryImportContactPlan] = []
    ) {
        self.sourceAi = sourceAi
        self.selfProfile = selfProfile
        self.selfSelections = selfSelections
        self.contactPlans = contactPlans
    }
}

public struct AIMemoryImportApplyResult: Sendable, Equatable {
    public var selfProfileUpdated: Bool
    public var addedStyleSamplesCount: Int
    public var createdContactsCount: Int
    public var mergedContactsCount: Int
    public var addedTraitsCount: Int
    public var addedFactsCount: Int
    public var addedLessonsCount: Int
    public var skippedDuplicatesCount: Int
    public var affectedContactIds: [String]

    public init(
        selfProfileUpdated: Bool = false,
        addedStyleSamplesCount: Int = 0,
        createdContactsCount: Int = 0,
        mergedContactsCount: Int = 0,
        addedTraitsCount: Int = 0,
        addedFactsCount: Int = 0,
        addedLessonsCount: Int = 0,
        skippedDuplicatesCount: Int = 0,
        affectedContactIds: [String] = []
    ) {
        self.selfProfileUpdated = selfProfileUpdated
        self.addedStyleSamplesCount = addedStyleSamplesCount
        self.createdContactsCount = createdContactsCount
        self.mergedContactsCount = mergedContactsCount
        self.addedTraitsCount = addedTraitsCount
        self.addedFactsCount = addedFactsCount
        self.addedLessonsCount = addedLessonsCount
        self.skippedDuplicatesCount = skippedDuplicatesCount
        self.affectedContactIds = affectedContactIds
    }

    public var summaryText: String {
        var parts: [String] = []
        if selfProfileUpdated {
            parts.append("更新个人风格")
        }
        if addedStyleSamplesCount > 0 {
            parts.append("新增 \(addedStyleSamplesCount) 条示例语料")
        }
        if createdContactsCount > 0 {
            parts.append("新建 \(createdContactsCount) 位联系人")
        }
        if mergedContactsCount > 0 {
            parts.append("合并 \(mergedContactsCount) 位联系人")
        }
        let detailCount = addedTraitsCount + addedFactsCount + addedLessonsCount
        if detailCount > 0 {
            parts.append("补充 \(detailCount) 条记忆与特征")
        }
        if parts.isEmpty {
            return skippedDuplicatesCount > 0 ? "所有条目已存在，未重复添加" : "本次未写入新内容"
        }
        var text = "已" + parts.joined(separator: "，")
        if skippedDuplicatesCount > 0 {
            text += "（跳过 \(skippedDuplicatesCount) 条重复）"
        }
        return text
    }
}

// MARK: - Limits

public enum AIMemoryImportLimits {
    public static let maxRawInputLength = 100_000
    public static let maxFallbackTextLength = 24_000
    public static let fallbackHeadLength = 18_000
    public static let fallbackTailLength = 6_000

    public static let maxSourceAiLength = 40
    public static let maxStyleScalarLength = 200
    public static let maxCatchphrases = 20
    public static let maxCatchphraseLength = 40
    public static let maxAntiPatterns = 20
    public static let maxAntiPatternLength = 120

    public static let maxLifeInterests = 12
    public static let maxLifeInterestLength = 60
    public static let maxLifeValueHighlights = 8
    public static let maxLifeValueHighlightLength = 80
    public static let maxLifeLifestyleLength = 200
    public static let maxLifeAppearanceLength = 200
    public static let maxLifePublicExpressionLength = 160
    public static let maxLifePublicImpressionLength = 200
    public static let maxLifeBioSummaryLength = 120

    public static let maxStyleSamples = 30
    public static let maxScenarioTagLength = 40
    public static let maxSampleContextLength = 300
    public static let maxSampleReplyLength = 300
    public static let maxSampleWhyLength = 200

    public static let maxContacts = 30
    public static let maxNicknameLength = 60
    public static let maxCurrentGoalLength = 300
    public static let maxSummaryNoteLength = 500

    public static let maxTraitsPerContact = 30
    public static let maxTraitKeyLength = 60
    public static let maxTraitValueLength = 240
    public static let maxTraitEvidenceLength = 200

    public static let maxFactsPerContact = 50
    public static let maxFactTextLength = 500

    public static let maxLessonsPerContact = 20
    public static let maxLessonTriggerLength = 300
    public static let maxLessonReactionLength = 300
    public static let maxLessonRuleLength = 400
}

// MARK: - Dual-Layer Parser & Normalizer

public enum AIMemoryImportParser {
    // MARK: Public Entrypoints

    /// 预处理并验证原始文本长度（去除 BOM、统一换行、移除控制字符与 Base64 图片载荷）。
    public static func preprocessRawInput(_ raw: String) throws -> String {
        var text = raw
        while text.hasPrefix("\u{FEFF}") {
            text.removeFirst()
        }
        text = text.replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
        text = stripControlCharacters(text, preserveNewlines: true)
        text = stripDataImagePayloads(text)

        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw AIMemoryImportError.emptyInput
        }
        guard trimmed.count <= AIMemoryImportLimits.maxRawInputLength else {
            throw AIMemoryImportError.inputTooLong(maxCharacters: AIMemoryImportLimits.maxRawInputLength)
        }
        return trimmed
    }

    /// 为 Layer 2 AI 兜底准备受限文本（折叠冗余空白，超过 24,000 字保留前 18,000 + 后 6,000）。
    public static func prepareFallbackText(_ preprocessed: String) -> (text: String, truncated: Bool) {
        let collapsedLines = preprocessed
            .replacingOccurrences(of: #"[ \t]+"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"\n{3,}"#, with: "\n\n", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)

        if collapsedLines.count <= AIMemoryImportLimits.maxFallbackTextLength {
            return (collapsedLines, false)
        }

        let head = String(collapsedLines.prefix(AIMemoryImportLimits.fallbackHeadLength))
        let tail = String(collapsedLines.suffix(AIMemoryImportLimits.fallbackTailLength))
        let marker = "\n\n…（中间过长内容已省略）…\n\n"
        return (head + marker + tail, true)
    }

    /// Layer 1 本地零成本解析。若存在合法结构化 JSON 但清洗后无有效内容，直接抛 `.emptyMemoryContent`。
    public static func parseLocalJSON(
        rawText: String,
        existingContacts: [ContactSummary] = []
    ) throws -> AIMemoryImportParseResult {
        let cleaned = try preprocessRawInput(rawText)
        guard let candidate = extractBestJSONObject(from: cleaned) else {
            throw AIMemoryImportError.noStructuredJSON
        }
        guard looksLikeMemorySchema(candidate) else {
            throw AIMemoryImportError.noStructuredJSON
        }

        let draft = normalizeDraft(from: candidate)
        if draft.isEmpty {
            throw AIMemoryImportError.emptyMemoryContent
        }

        let matched = matchExistingContacts(draftContacts: draft.contacts, existingContacts: existingContacts)
        return AIMemoryImportParseResult(
            draft: draft,
            source: .localJSON,
            truncated: false,
            matchedTargets: matched
        )
    }

    /// 将 Layer 2 返回的 JSON 字符串再次经过严格的本地归一化与硬上限裁剪管道。
    public static func normalizeFallbackJSON(
        jsonString: String,
        truncated: Bool,
        existingContacts: [ContactSummary] = []
    ) throws -> AIMemoryImportParseResult {
        let cleaned = jsonString
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
            .trimmingCharacters(in: .whitespacesAndNewlines)

        guard let candidate = extractBestJSONObject(from: cleaned) else {
            throw AIMemoryImportError.aiFallbackFailed("没能整理出可用的信息，请重试或让对方按提示词重新回复。")
        }

        let draft = normalizeDraft(from: candidate)
        if draft.isEmpty {
            throw AIMemoryImportError.emptyMemoryContent
        }

        let matched = matchExistingContacts(draftContacts: draft.contacts, existingContacts: existingContacts)
        return AIMemoryImportParseResult(
            draft: draft,
            source: .aiFallback,
            truncated: truncated,
            matchedTargets: matched
        )
    }

    /// 自动匹配已有联系人：仅当规范化昵称命中唯一已有联系人时默认 `.merge`，否则 `.create`。
    public static func matchExistingContacts(
        draftContacts: [ImportedContactDraft],
        existingContacts: [ContactSummary]
    ) -> [String: AIMemoryImportContactTarget] {
        var byNormalizedName: [String: [String]] = [:]
        for contact in existingContacts {
            let key = normalizeKey(contact.nickname)
            guard !key.isEmpty else { continue }
            byNormalizedName[key, default: []].append(contact.id)
        }

        var result: [String: AIMemoryImportContactTarget] = [:]
        for draft in draftContacts {
            let key = normalizeKey(draft.nickname)
            if let ids = byNormalizedName[key], ids.count == 1, let onlyId = ids.first {
                result[draft.id] = .merge(contactId: onlyId)
            } else {
                result[draft.id] = .create
            }
        }
        return result
    }

    // MARK: JSON Candidate Extraction

    private static func extractBestJSONObject(from text: String) -> [String: Any]? {
        var firstFallback: [String: Any]?

        // 1. 优先扫描 ```json ... ``` 代码块（仅当命中记忆结构时提前返回，避免无关 JSON 块短路）
        let jsonFencedBlocks = extractFencedBlocks(from: text, jsonOnly: true)
        if let best = selectBestObject(from: jsonFencedBlocks) {
            if looksLikeMemorySchema(best) {
                return best
            }
            firstFallback = best
        }

        // 2. 再扫描所有普通 ``` ... ``` 代码块（仅当命中记忆结构时提前返回）
        let anyFencedBlocks = extractFencedBlocks(from: text, jsonOnly: false)
        if let best = selectBestObject(from: anyFencedBlocks) {
            if looksLikeMemorySchema(best) {
                return best
            }
            if firstFallback == nil {
                firstFallback = best
            }
        }

        // 3. 字符串感知的括号平衡扫描器提取顶层 {...}
        let braceCandidates = extractTopLevelBraceObjects(from: text)
        if let best = selectBestObject(from: braceCandidates) {
            if looksLikeMemorySchema(best) {
                return best
            }
            return firstFallback ?? best
        }
        return firstFallback
    }

    private static func selectBestObject(from candidates: [String]) -> [String: Any]? {
        var bestSchemaObject: [String: Any]?
        var bestFallbackObject: [String: Any]?

        for candidate in candidates {
            guard let dict = parseJSONObjectWithRepair(candidate) else { continue }
            if looksLikeMemorySchema(dict) {
                // 同等条件下取最后一块
                bestSchemaObject = dict
            } else {
                bestFallbackObject = dict
            }
        }
        return bestSchemaObject ?? bestFallbackObject
    }

    private static func extractFencedBlocks(from text: String, jsonOnly: Bool) -> [String] {
        var blocks: [String] = []
        let pattern = jsonOnly
            ? #"```json[ \t]*\n([\s\S]*?)```"#
            : #"```(?:[A-Za-z0-9_-]*)[ \t]*\n([\s\S]*?)```"#

        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else {
            return blocks
        }
        let nsRange = NSRange(text.startIndex..<text.endIndex, in: text)
        let matches = regex.matches(in: text, options: [], range: nsRange)
        for match in matches {
            guard match.numberOfRanges >= 2,
                  let bodyRange = Range(match.range(at: 1), in: text) else { continue }
            let body = String(text[bodyRange]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !body.isEmpty {
                blocks.append(body)
            }
        }
        return blocks
    }

    /// 字符串感知的括号平衡扫描器：提取顶层 `{...}` 候选片段。
    private static func extractTopLevelBraceObjects(from text: String) -> [String] {
        var results: [String] = []
        var depth = 0
        var inString = false
        var isEscaped = false
        var startIndex: String.Index?

        var idx = text.startIndex
        while idx < text.endIndex {
            let ch = text[idx]
            if inString {
                if isEscaped {
                    isEscaped = false
                } else if ch == "\\" {
                    isEscaped = true
                } else if ch == "\"" {
                    inString = false
                }
            } else {
                if ch == "\"" {
                    if depth > 0 {
                        inString = true
                    }
                } else if ch == "{" {
                    if depth == 0 {
                        startIndex = idx
                    }
                    depth += 1
                } else if ch == "}" {
                    if depth > 0 {
                        depth -= 1
                        if depth == 0, let start = startIndex {
                            let end = text.index(after: idx)
                            results.append(String(text[start..<end]))
                            startIndex = nil
                        }
                    }
                }
            }
            idx = text.index(after: idx)
        }
        return results
    }

    private static func parseJSONObjectWithRepair(_ raw: String) -> [String: Any]? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix("{") else { return nil }

        if let dict = decodeJSONDictionary(trimmed) {
            return dict
        }

        // 仅对字符串外部的尾随逗号（,} / ,]）做轻度修复后重试
        let repaired = removeTrailingCommasOutsideStrings(trimmed)
        if repaired != trimmed, let dict = decodeJSONDictionary(repaired) {
            return dict
        }
        return nil
    }

    private static func decodeJSONDictionary(_ text: String) -> [String: Any]? {
        guard let data = text.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data, options: []),
              let dict = obj as? [String: Any] else {
            return nil
        }
        return dict
    }

    private static func removeTrailingCommasOutsideStrings(_ input: String) -> String {
        let chars = Array(input)
        var output: [Character] = []
        output.reserveCapacity(chars.count)

        var inString = false
        var isEscaped = false
        var i = 0

        while i < chars.count {
            let ch = chars[i]
            if inString {
                output.append(ch)
                if isEscaped {
                    isEscaped = false
                } else if ch == "\\" {
                    isEscaped = true
                } else if ch == "\"" {
                    inString = false
                }
                i += 1
                continue
            }

            if ch == "\"" {
                inString = true
                output.append(ch)
                i += 1
                continue
            }

            if ch == "," {
                var j = i + 1
                while j < chars.count && chars[j].isWhitespace {
                    j += 1
                }
                if j < chars.count && (chars[j] == "}" || chars[j] == "]") {
                    i += 1
                    continue
                }
            }

            output.append(ch)
            i += 1
        }
        return String(output)
    }

    private static func looksLikeMemorySchema(_ dict: [String: Any]) -> Bool {
        if let schema = firstString(in: dict, keys: ["schema", "schemaVersion", "schema_version", "version"]) {
            let lower = schema.lowercased()
            if lower.contains("seecue") || lower.contains("memory") {
                return true
            }
        }
        if (dict["selfProfile"] as? [String: Any]) != nil
            || (dict["self_profile"] as? [String: Any]) != nil
            || (dict["contacts"] as? [Any]) != nil {
            return true
        }
        return false
    }

    // MARK: Normalization

    private static func normalizeDraft(from root: [String: Any]) -> AIMemoryImportDraft {
        let sourceAiRaw = firstString(in: root, keys: ["sourceAi", "sourceAI", "source_ai"])
        let sourceAi = sourceAiRaw.flatMap { nonEmptyClipped($0, maxLength: AIMemoryImportLimits.maxSourceAiLength) }

        let selfDict = firstDict(in: root, keys: ["selfProfile", "self_profile"]) ?? [:]
        let selfDraft = normalizeSelfProfile(from: selfDict)

        let rawContacts = firstArray(in: root, keys: ["contacts"]) ?? []
        var contacts: [ImportedContactDraft] = []
        contacts.reserveCapacity(min(rawContacts.count, AIMemoryImportLimits.maxContacts))

        for item in rawContacts {
            guard contacts.count < AIMemoryImportLimits.maxContacts else { break }
            guard let dict = item as? [String: Any] else { continue }
            if let contact = normalizeContact(from: dict) {
                contacts.append(contact)
            }
        }

        return AIMemoryImportDraft(
            sourceAi: sourceAi,
            selfProfile: selfDraft,
            contacts: contacts
        )
    }

    private static func normalizeSelfProfile(from dict: [String: Any]) -> ImportedSelfProfileDraft {
        // surfaceStyle
        let surfaceDict = firstDict(in: dict, keys: ["surfaceStyle", "surface_style"]) ?? [:]
        let surfaceStyle = ImportedSurfaceStyleDraft(
            sentenceLength: cleanClipped(
                firstString(in: surfaceDict, keys: ["sentenceLength", "sentence_length"]) ?? "",
                maxLength: AIMemoryImportLimits.maxStyleScalarLength
            ),
            punctuationHabit: cleanClipped(
                firstString(in: surfaceDict, keys: ["punctuationHabit", "punctuation_habit"]) ?? "",
                maxLength: AIMemoryImportLimits.maxStyleScalarLength
            ),
            catchphrases: normalizeStringList(
                firstArray(in: surfaceDict, keys: ["catchphrases", "catch_phrases"]),
                maxItems: AIMemoryImportLimits.maxCatchphrases,
                maxItemLength: AIMemoryImportLimits.maxCatchphraseLength
            ),
            emojiHabit: cleanClipped(
                firstString(in: surfaceDict, keys: ["emojiHabit", "emoji_habit"]) ?? "",
                maxLength: AIMemoryImportLimits.maxStyleScalarLength
            ),
            chunkingHabit: cleanClipped(
                firstString(in: surfaceDict, keys: ["chunkingHabit", "chunking_habit"]) ?? "",
                maxLength: AIMemoryImportLimits.maxStyleScalarLength
            )
        )

        // corePersona
        let coreDict = firstDict(in: dict, keys: ["corePersona", "core_persona"]) ?? [:]
        let corePersona = ImportedCorePersonaDraft(
            humorStyle: cleanClipped(
                firstString(in: coreDict, keys: ["humorStyle", "humor_style"]) ?? "",
                maxLength: AIMemoryImportLimits.maxStyleScalarLength
            ),
            expressionBoundary: cleanClipped(
                firstString(in: coreDict, keys: ["expressionBoundary", "expression_boundary"]) ?? "",
                maxLength: AIMemoryImportLimits.maxStyleScalarLength
            ),
            socialVibe: cleanClipped(
                firstString(in: coreDict, keys: ["socialVibe", "social_vibe"]) ?? "",
                maxLength: AIMemoryImportLimits.maxStyleScalarLength
            )
        )

        // antiPatterns
        let antiPatterns = normalizeStringList(
            firstArray(in: dict, keys: ["antiPatterns", "anti_patterns", "taboos"]),
            maxItems: AIMemoryImportLimits.maxAntiPatterns,
            maxItemLength: AIMemoryImportLimits.maxAntiPatternLength
        )

        // lifeProfile
        let lifeDict = firstDict(in: dict, keys: ["lifeProfile", "life_profile"]) ?? [:]
        let lifeProfile = ImportedLifeProfileDraft(
            interests: normalizeStringList(
                firstArray(in: lifeDict, keys: ["interests"]),
                maxItems: AIMemoryImportLimits.maxLifeInterests,
                maxItemLength: AIMemoryImportLimits.maxLifeInterestLength
            ),
            lifestyle: cleanClipped(
                firstString(in: lifeDict, keys: ["lifestyle"]) ?? "",
                maxLength: AIMemoryImportLimits.maxLifeLifestyleLength
            ),
            appearanceAndStyle: cleanClipped(
                firstString(in: lifeDict, keys: ["appearanceAndStyle", "appearance_and_style"]) ?? "",
                maxLength: AIMemoryImportLimits.maxLifeAppearanceLength
            ),
            publicExpressionStyle: cleanClipped(
                firstString(in: lifeDict, keys: ["publicExpressionStyle", "public_expression_style"]) ?? "",
                maxLength: AIMemoryImportLimits.maxLifePublicExpressionLength
            ),
            publicImpression: cleanClipped(
                firstString(in: lifeDict, keys: ["publicImpression", "public_impression"]) ?? "",
                maxLength: AIMemoryImportLimits.maxLifePublicImpressionLength
            ),
            valueHighlights: normalizeStringList(
                firstArray(in: lifeDict, keys: ["valueHighlights", "value_highlights"]),
                maxItems: AIMemoryImportLimits.maxLifeValueHighlights,
                maxItemLength: AIMemoryImportLimits.maxLifeValueHighlightLength
            ),
            selfBioSummary: cleanClipped(
                firstString(in: lifeDict, keys: ["selfBioSummary", "self_bio_summary"]) ?? "",
                maxLength: AIMemoryImportLimits.maxLifeBioSummaryLength
            )
        )

        // styleSamples (alias: samples)
        let rawSamples = firstArray(in: dict, keys: ["styleSamples", "style_samples", "samples"]) ?? []
        var styleSamples: [ImportedStyleSampleDraft] = []
        styleSamples.reserveCapacity(min(rawSamples.count, AIMemoryImportLimits.maxStyleSamples))
        var seenSamples = Set<String>()

        for item in rawSamples {
            guard styleSamples.count < AIMemoryImportLimits.maxStyleSamples else { break }
            guard let sDict = item as? [String: Any] else { continue }
            let contextPrompt = cleanClipped(
                firstString(in: sDict, keys: ["contextPrompt", "context_prompt", "context"]) ?? "",
                maxLength: AIMemoryImportLimits.maxSampleContextLength
            )
            let myActualReply = cleanClipped(
                firstString(in: sDict, keys: ["myActualReply", "my_actual_reply", "reply"]) ?? "",
                maxLength: AIMemoryImportLimits.maxSampleReplyLength
            )
            guard !contextPrompt.isEmpty, !myActualReply.isEmpty else { continue }

            let rawTag = cleanClipped(
                firstString(in: sDict, keys: ["scenarioTag", "scenario_tag", "tag"]) ?? "",
                maxLength: AIMemoryImportLimits.maxScenarioTagLength
            )
            let scenarioTag = rawTag.isEmpty ? "日常沟通" : rawTag
            let whyItWorks = firstString(in: sDict, keys: ["whyItWorks", "why_it_works"])
                .flatMap { nonEmptyClipped($0, maxLength: AIMemoryImportLimits.maxSampleWhyLength) }

            let dedupKey = "\(normalizeKey(contextPrompt))::\(normalizeKey(myActualReply))"
            guard seenSamples.insert(dedupKey).inserted else { continue }

            styleSamples.append(
                ImportedStyleSampleDraft(
                    scenarioTag: scenarioTag,
                    contextPrompt: contextPrompt,
                    myActualReply: myActualReply,
                    whyItWorks: whyItWorks
                )
            )
        }

        return ImportedSelfProfileDraft(
            surfaceStyle: surfaceStyle,
            corePersona: corePersona,
            antiPatterns: antiPatterns,
            lifeProfile: lifeProfile,
            styleSamples: styleSamples
        )
    }

    private static func normalizeContact(from dict: [String: Any]) -> ImportedContactDraft? {
        let nickname = cleanClipped(
            firstString(in: dict, keys: ["nickname", "name"]) ?? "",
            maxLength: AIMemoryImportLimits.maxNicknameLength
        )
        guard !nickname.isEmpty else { return nil }

        let stageRaw = firstString(in: dict, keys: ["relationshipStage", "relationship_stage", "stage"]) ?? ""
        let stage = mapRelationshipStage(stageRaw)

        let currentGoal = cleanClipped(
            firstString(in: dict, keys: ["currentGoal", "current_goal", "goal"]) ?? "",
            maxLength: AIMemoryImportLimits.maxCurrentGoalLength
        )
        let summaryNote = cleanClipped(
            firstString(in: dict, keys: ["summaryNote", "summary_note", "note"]) ?? "",
            maxLength: AIMemoryImportLimits.maxSummaryNoteLength
        )

        // traits
        let rawTraits = firstArray(in: dict, keys: ["traits"]) ?? []
        var traits: [ImportedTraitDraft] = []
        traits.reserveCapacity(min(rawTraits.count, AIMemoryImportLimits.maxTraitsPerContact))
        var seenTraits = Set<String>()

        for item in rawTraits {
            guard traits.count < AIMemoryImportLimits.maxTraitsPerContact else { break }
            guard let tDict = item as? [String: Any] else { continue }
            let traitKey = cleanClipped(
                firstString(in: tDict, keys: ["traitKey", "trait_key", "key"]) ?? "",
                maxLength: AIMemoryImportLimits.maxTraitKeyLength
            )
            let traitValue = cleanClipped(
                firstString(in: tDict, keys: ["traitValue", "trait_value", "value"]) ?? "",
                maxLength: AIMemoryImportLimits.maxTraitValueLength
            )
            guard !traitKey.isEmpty, !traitValue.isEmpty else { continue }

            let category = mapTraitCategory(firstString(in: tDict, keys: ["category"]) ?? "")
            let evidence = firstString(in: tDict, keys: ["evidence", "evidenceSnippet", "evidence_snippet"])
                .flatMap { nonEmptyClipped($0, maxLength: AIMemoryImportLimits.maxTraitEvidenceLength) }

            let dedupKey = "\(category.rawValue)::\(normalizeKey(traitKey))::\(normalizeKey(traitValue))"
            guard seenTraits.insert(dedupKey).inserted else { continue }

            traits.append(
                ImportedTraitDraft(
                    category: category,
                    traitKey: traitKey,
                    traitValue: traitValue,
                    evidence: evidence
                )
            )
        }

        // memoryFacts (alias: facts)
        let rawFacts = firstArray(in: dict, keys: ["memoryFacts", "memory_facts", "facts"]) ?? []
        var facts: [ImportedMemoryFactDraft] = []
        facts.reserveCapacity(min(rawFacts.count, AIMemoryImportLimits.maxFactsPerContact))
        var seenFacts = Set<String>()

        for item in rawFacts {
            guard facts.count < AIMemoryImportLimits.maxFactsPerContact else { break }
            guard let fDict = item as? [String: Any] else { continue }
            let factText = cleanClipped(
                firstString(in: fDict, keys: ["factText", "fact_text", "text", "content"]) ?? "",
                maxLength: AIMemoryImportLimits.maxFactTextLength
            )
            guard !factText.isEmpty else { continue }

            let category = mapMemoryFactCategory(firstString(in: fDict, keys: ["category"]) ?? "")
            let rawImportance = parseInt(fDict["importance"]) ?? 3
            let importance = max(1, min(5, rawImportance))

            let dedupKey = normalizeFactKey(factText)
            guard seenFacts.insert(dedupKey).inserted else { continue }

            facts.append(
                ImportedMemoryFactDraft(
                    category: category,
                    factText: factText,
                    importance: importance
                )
            )
        }

        // episodicLessons (alias: lessons)
        let rawLessons = firstArray(in: dict, keys: ["episodicLessons", "episodic_lessons", "lessons"]) ?? []
        var lessons: [ImportedEpisodicLessonDraft] = []
        lessons.reserveCapacity(min(rawLessons.count, AIMemoryImportLimits.maxLessonsPerContact))
        var seenLessons = Set<String>()

        for item in rawLessons {
            guard lessons.count < AIMemoryImportLimits.maxLessonsPerContact else { break }
            guard let lDict = item as? [String: Any] else { continue }
            let actionableRule = cleanClipped(
                firstString(in: lDict, keys: ["actionableRule", "actionable_rule", "rule"]) ?? "",
                maxLength: AIMemoryImportLimits.maxLessonRuleLength
            )
            guard !actionableRule.isEmpty else { continue }

            let polarityRaw = firstString(in: lDict, keys: ["polarity"]) ?? ""
            let polarity = mapLessonPolarity(raw: polarityRaw, ruleText: actionableRule)

            let rawTag = cleanClipped(
                firstString(in: lDict, keys: ["scenarioTag", "scenario_tag", "tag"]) ?? "",
                maxLength: AIMemoryImportLimits.maxScenarioTagLength
            )
            let scenarioTag = rawTag.isEmpty ? "日常沟通" : rawTag

            let rawTrigger = cleanClipped(
                firstString(in: lDict, keys: ["triggerAction", "trigger_action", "trigger"]) ?? "",
                maxLength: AIMemoryImportLimits.maxLessonTriggerLength
            )
            let triggerAction = rawTrigger.isEmpty ? "历史互动" : rawTrigger

            let rawReaction = cleanClipped(
                firstString(in: lDict, keys: ["targetReaction", "target_reaction", "reaction"]) ?? "",
                maxLength: AIMemoryImportLimits.maxLessonReactionLength
            )
            let targetReaction = rawReaction.isEmpty ? "详见经验规则" : rawReaction

            let fp = ContextAssembler.normalizeLessonRuleFingerprint(
                polarity: polarity,
                actionableRule: actionableRule
            )
            guard seenLessons.insert(fp).inserted else { continue }

            lessons.append(
                ImportedEpisodicLessonDraft(
                    polarity: polarity,
                    scenarioTag: scenarioTag,
                    triggerAction: triggerAction,
                    targetReaction: targetReaction,
                    actionableRule: actionableRule
                )
            )
        }

        // 若完全没有任何资料也没有记忆条目，且目标/备忘都空，保留但允许用户取消勾选
        return ImportedContactDraft(
            nickname: nickname,
            relationshipStage: stage,
            currentGoal: currentGoal,
            summaryNote: summaryNote,
            traits: traits,
            memoryFacts: facts,
            episodicLessons: lessons
        )
    }

    // MARK: Enum Mappers

    public static func mapRelationshipStage(_ raw: String) -> RelationshipStage {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !key.isEmpty else { return .initial }
        if let exact = RelationshipStage(rawValue: key) {
            return exact
        }

        if containsAny(key, ["暧昧", "flirt", "crush", "心动", "撩"]) {
            return .flirting
        }
        if containsAny(key, ["在一起", "恋爱", "恋人", "伴侣", "对象", "女友", "男友", "老公", "老婆", "dating", "partner", "couple", "love"]) {
            return .dating
        }
        if containsAny(key, ["冷场", "冷战", "冷淡", "疏远", "cooling", "cold", "awkward"]) {
            return .cooling
        }
        if containsAny(key, ["工作", "同事", "领导", "老板", "客户", "合作", "商务", "职场", "work", "colleague", "boss", "client"]) {
            return .work
        }
        if containsAny(key, ["升温", "聊得还行", "熟悉", "渐熟", "warming", "warm", "getting_closer"]) {
            return .warming
        }
        if containsAny(key, ["普通朋友", "朋友", "闺蜜", "死党", "兄弟", "老友", "室友", "同学", "friend"]) {
            return .friend
        }
        if containsAny(key, ["刚认识", "初识", "新认识", "刚加", "破冰", "initial", "new", "stranger"]) {
            return .initial
        }
        return .initial
    }

    public static func mapTraitCategory(_ raw: String) -> TraitCategory {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !key.isEmpty else { return .personality }
        if key == "commstyle" || key == "comm_style" {
            return .commStyle
        }
        if let exact = TraitCategory(rawValue: key) {
            return exact
        }

        if containsAny(key, ["interest", "兴趣", "爱好", "喜好", "消遣"]) {
            return .interest
        }
        if containsAny(key, ["comm", "沟通", "聊天", "表达", "说话", "节奏"]) {
            return .commStyle
        }
        if containsAny(key, ["aesthetic", "审美", "氛围", "穿搭", "品味", "风格"]) {
            return .aesthetic
        }
        if containsAny(key, ["boundary", "边界", "雷区", "底线", "忌讳", "禁忌", "反感"]) {
            return .boundary
        }
        if containsAny(key, ["background", "背景", "生活", "经历", "职业", "城市", "家庭"]) {
            return .background
        }
        if containsAny(key, ["personality", "性格", "脾气", "特质", "气质"]) {
            return .personality
        }
        return .personality
    }

    public static func mapMemoryFactCategory(_ raw: String) -> MemoryFactCategory {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !key.isEmpty else { return .event }
        if let exact = MemoryFactCategory(rawValue: key) {
            return exact
        }

        if containsAny(key, ["taboo", "禁忌", "雷区", "忌讳", "讨厌", "过敏", "不能提"]) {
            return .taboo
        }
        if containsAny(key, ["preference", "偏好", "喜好", "喜欢", "习惯", "爱吃", "爱喝"]) {
            return .preference
        }
        if containsAny(key, ["schedule", "行程", "安排", "日程", "计划", "约定", "时间", "生日"]) {
            return .schedule
        }
        if containsAny(key, ["person", "人物", "身边", "家人", "朋友", "同事", "宠物"]) {
            return .person
        }
        if containsAny(key, ["event", "事件", "发生", "经历", "回忆", "一起"]) {
            return .event
        }
        return .event
    }

    public static func mapLessonPolarity(raw: String, ruleText: String) -> LessonPolarity {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if key == "negative" || containsAny(key, ["neg", "avoid", "bad", "pitfall", "负面", "避坑", "教训", "踩雷", "踩坑", "反面", "雷"]) {
            return .negative
        }
        if key == "positive" || containsAny(key, ["pos", "good", "effective", "正面", "有效", "加分", "经验"]) {
            return .positive
        }
        let rule = ruleText.lowercased()
        if containsAny(rule, ["不要", "避免", "别", "忌", "踩雷", "反感"]) {
            return .negative
        }
        return .positive
    }

    // MARK: Sanitization Utilities

    public static func normalizeKey(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .lowercased()
    }

    public static func normalizeFactKey(_ text: String) -> String {
        normalizeKey(text).replacingOccurrences(
            of: #"[\s。！!？?；;]+$"#,
            with: "",
            options: .regularExpression
        )
    }

    public static func stripControlCharacters(_ input: String, preserveNewlines: Bool) -> String {
        var scalars = String.UnicodeScalarView()
        scalars.reserveCapacity(input.unicodeScalars.count)
        for scalar in input.unicodeScalars {
            let v = scalar.value
            if v == 0x0A && preserveNewlines {
                scalars.append(scalar)
            } else if v == 0x09 {
                scalars.append(UnicodeScalar(0x20)!)
            } else if v < 0x20 || v == 0x7F {
                continue
            } else {
                scalars.append(scalar)
            }
        }
        return String(scalars)
    }

    public static func stripDataImagePayloads(_ input: String) -> String {
        let pattern = #"data:image/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=_\-]+"#
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else {
            return input
        }
        let range = NSRange(input.startIndex..<input.endIndex, in: input)
        return regex.stringByReplacingMatches(in: input, options: [], range: range, withTemplate: "[图片已省略]")
    }

    private static func cleanClipped(_ raw: String, maxLength: Int) -> String {
        let stripped = stripDataImagePayloads(stripControlCharacters(raw, preserveNewlines: true))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !stripped.isEmpty else { return "" }
        if stripped.count <= maxLength {
            return stripped
        }
        return String(stripped.prefix(maxLength))
    }

    private static func nonEmptyClipped(_ raw: String, maxLength: Int) -> String? {
        let cleaned = cleanClipped(raw, maxLength: maxLength)
        return cleaned.isEmpty ? nil : cleaned
    }

    private static func normalizeStringList(
        _ array: [Any]?,
        maxItems: Int,
        maxItemLength: Int
    ) -> [String] {
        guard let array else { return [] }
        var seen = Set<String>()
        var out: [String] = []
        out.reserveCapacity(min(array.count, maxItems))

        for item in array {
            guard out.count < maxItems else { break }
            guard let raw = item as? String else { continue }
            let cleaned = cleanClipped(raw, maxLength: maxItemLength)
            guard !cleaned.isEmpty else { continue }
            let key = normalizeKey(cleaned)
            if seen.insert(key).inserted {
                out.append(cleaned)
            }
        }
        return out
    }

    private static func firstString(in dict: [String: Any], keys: [String]) -> String? {
        for key in keys {
            if let str = dict[key] as? String {
                let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty {
                    return trimmed
                }
            }
        }
        return nil
    }

    private static func firstDict(in dict: [String: Any], keys: [String]) -> [String: Any]? {
        for key in keys {
            if let nested = dict[key] as? [String: Any] {
                return nested
            }
        }
        return nil
    }

    private static func firstArray(in dict: [String: Any], keys: [String]) -> [Any]? {
        for key in keys {
            if let arr = dict[key] as? [Any] {
                return arr
            }
        }
        return nil
    }

    private static func parseInt(_ raw: Any?) -> Int? {
        if let intVal = raw as? Int {
            return intVal
        }
        if let doubleVal = raw as? Double, doubleVal.isFinite {
            return Int(doubleVal.rounded())
        }
        if let num = raw as? NSNumber {
            return num.intValue
        }
        if let str = raw as? String, let parsed = Int(str.trimmingCharacters(in: .whitespacesAndNewlines)) {
            return parsed
        }
        return nil
    }

    private static func containsAny(_ text: String, _ keywords: [String]) -> Bool {
        for kw in keywords where text.contains(kw) {
            return true
        }
        return false
    }
}
