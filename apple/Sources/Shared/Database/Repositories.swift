import Foundation

/// 便携备份 `database.json` 单元格无损 JSON 值类型。
public enum BackupJSONValue: Codable, Sendable, Equatable {
    case null
    case int(Int64)
    case double(Double)
    case string(String)
    case bool(Bool)

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let boolVal = try? container.decode(Bool.self) {
            self = .bool(boolVal)
        } else if let intVal = try? container.decode(Int64.self) {
            self = .int(intVal)
        } else if let doubleVal = try? container.decode(Double.self) {
            self = .double(doubleVal)
        } else if let stringVal = try? container.decode(String.self) {
            self = .string(stringVal)
        } else {
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "不支持的备份字段 JSON 类型"
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null:
            try container.encodeNil()
        case .int(let value):
            try container.encode(value)
        case .double(let value):
            try container.encode(value)
        case .string(let value):
            try container.encode(value)
        case .bool(let value):
            try container.encode(value)
        }
    }

    public var sqliteValue: SQLiteValue {
        switch self {
        case .null: return .null
        case .int(let v): return .integer(v)
        case .double(let v): return .real(v)
        case .string(let v): return .text(v)
        case .bool(let v): return .integer(v ? 1 : 0)
        }
    }

    public static func fromSQLite(_ value: SQLiteValue) -> BackupJSONValue {
        switch value {
        case .null: return .null
        case .integer(let v): return .int(v)
        case .real(let v): return .double(v)
        case .text(let v): return .string(v)
        case .blob(let data): return .string(data.base64EncodedString())
        }
    }

    public var stringValue: String? {
        if case .string(let s) = self { return s }
        return nil
    }
}

/// 跨端兼容的 SQLite 数据仓储实现（严格对齐 `DatabaseRepositoryProtocol`）。
public final class SQLiteRepository: DatabaseRepositoryProtocol, Sendable {
    public let database: SQLiteDatabase
    public let appPaths: AppPaths?

    private static let sevenDaysMs: Int64 = 7 * 24 * 60 * 60 * 1000
    private static let allSocialSectionKeys: [SocialSectionKey] = SocialSectionKey.allCases

    public init(database: SQLiteDatabase, appPaths: AppPaths? = nil) {
        self.database = database
        self.appPaths = appPaths
    }

    // MARK: - ID & JSON Helpers

    public static func newId(prefix: String) -> String {
        let hex = UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
        return "\(prefix)_\(hex.prefix(16))"
    }

    private static func encodeJSON<T: Encodable>(_ value: T) throws -> String {
        let encoder = JSONEncoder()
        let data = try encoder.encode(value)
        guard let str = String(data: data, encoding: .utf8) else {
            throw AppError.databaseError("JSON 序列化失败")
        }
        return str
    }

    private static func decodeJSON<T: Decodable>(_ type: T.Type, from json: String) throws -> T {
        guard let data = json.data(using: .utf8) else {
            throw AppError.databaseError("JSON 字符串编码无效")
        }
        return try JSONDecoder().decode(type, from: data)
    }

    private static func decodeJSONOptional<T: Decodable>(_ type: T.Type, from json: String?) -> T? {
        guard let json, !json.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let data = json.data(using: .utf8) else {
            return nil
        }
        return try? JSONDecoder().decode(type, from: data)
    }

    private static func nowMs() -> Int64 {
        Int64(Date().timeIntervalSince1970 * 1000)
    }

    // MARK: - 1. Self Profile & Style Samples

    public func fetchSelfProfile() async throws -> SelfProfileRecord {
        try await database.execute { exec in
            if let row = try exec.queryOne("SELECT * FROM self_profiles WHERE id = 'default'") {
                return try Self.mapSelfProfile(row)
            }
            if let fallback = try exec.queryOne("SELECT * FROM self_profiles LIMIT 1") {
                return try Self.mapSelfProfile(fallback)
            }
            let seed = SchemaSQL.defaultSelfProfileSeed
            return SelfProfileRecord(
                id: seed.id,
                name: seed.name,
                surfaceStyle: seed.surfaceStyle,
                corePersona: seed.corePersona,
                antiPatterns: seed.antiPatterns,
                lifeProfile: seed.lifeProfile,
                updatedAt: Self.nowMs()
            )
        }
    }

    public func saveSelfProfile(_ profile: SelfProfileRecord) async throws -> SelfProfileRecord {
        let id = profile.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "default" : profile.id
        let now = Self.nowMs()
        let surfaceJSON = try Self.encodeJSON(profile.surfaceStyle)
        let coreJSON = try Self.encodeJSON(profile.corePersona)
        let antiJSON = try Self.encodeJSON(profile.antiPatterns)
        let lifeJSON = try Self.encodeJSON(Self.normalizeLifeProfile(profile.lifeProfile))

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, life_profile, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  surface_style = excluded.surface_style,
                  core_persona = excluded.core_persona,
                  anti_patterns = excluded.anti_patterns,
                  life_profile = excluded.life_profile,
                  updated_at = excluded.updated_at
                """,
                bindings: [
                    .text(id),
                    .text(profile.name),
                    .text(surfaceJSON),
                    .text(coreJSON),
                    .text(antiJSON),
                    .text(lifeJSON),
                    .integer(now),
                ]
            )
            guard let row = try exec.queryOne("SELECT * FROM self_profiles WHERE id = ?", bindings: [.text(id)]) else {
                throw AppError.databaseError("保存自我画像后无法读取记录")
            }
            return try Self.mapSelfProfile(row)
        }
    }

    public func fetchStyleSamples(profileId: String) async throws -> [StyleSampleRecord] {
        try await database.execute { exec in
            let rows = try exec.query(
                "SELECT * FROM self_style_samples WHERE profile_id = ? ORDER BY created_at DESC",
                bindings: [.text(profileId)]
            )
            return rows.map(Self.mapStyleSample)
        }
    }

    public func createStyleSample(_ sample: StyleSampleRecord) async throws -> StyleSampleRecord {
        let id = sample.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "ss")
            : sample.id
        let profileId = sample.profileId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? "default"
            : sample.profileId
        let now = sample.createdAt > 0 ? sample.createdAt : Self.nowMs()

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO self_style_samples
                (id, profile_id, scenario_tag, context_prompt, my_actual_reply, why_it_works, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                bindings: [
                    .text(id),
                    .text(profileId),
                    .text(sample.scenarioTag),
                    .text(sample.contextPrompt),
                    .text(sample.myActualReply),
                    SQLiteValue(sample.whyItWorks),
                    .integer(now),
                ]
            )
            return StyleSampleRecord(
                id: id,
                profileId: profileId,
                scenarioTag: sample.scenarioTag,
                contextPrompt: sample.contextPrompt,
                myActualReply: sample.myActualReply,
                whyItWorks: sample.whyItWorks,
                createdAt: now
            )
        }
    }

    public func deleteStyleSample(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM self_style_samples WHERE id = ?", bindings: [.text(id)])
        }
    }

    public func mergeSelfStyleSnapshot(
        profile: SelfProfileRecord,
        newSamples: [StyleSampleRecord],
        snapshotId: String?,
        summary: SocialSnapshotSummary?
    ) async throws -> SelfProfileRecord {
        let profileId = profile.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "default" : profile.id
        let now = Self.nowMs()
        var mergedLife = Self.normalizeLifeProfile(profile.lifeProfile)

        if let snapshotId, !snapshotId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            var ids = mergedLife.sourceSummary?.mergedSnapshotIds ?? []
            if !ids.contains(snapshotId) {
                ids.append(snapshotId)
            }
            if ids.count > 50 {
                ids = Array(ids.suffix(50))
            }
            mergedLife.sourceSummary = SelfLifeProfileSourceSummary(
                lastMergedAt: now,
                mergedSnapshotIds: ids
            )
        }

        let surfaceJSON = try Self.encodeJSON(profile.surfaceStyle)
        let coreJSON = try Self.encodeJSON(profile.corePersona)
        let antiJSON = try Self.encodeJSON(profile.antiPatterns)
        let lifeJSON = try Self.encodeJSON(mergedLife)
        let summaryJSON = try summary.map { try Self.encodeJSON($0) }

        return try await database.inTransaction { exec in
            try exec.run(
                """
                INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, life_profile, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  surface_style = excluded.surface_style,
                  core_persona = excluded.core_persona,
                  anti_patterns = excluded.anti_patterns,
                  life_profile = excluded.life_profile,
                  updated_at = excluded.updated_at
                """,
                bindings: [
                    .text(profileId),
                    .text(profile.name),
                    .text(surfaceJSON),
                    .text(coreJSON),
                    .text(antiJSON),
                    .text(lifeJSON),
                    .integer(now),
                ]
            )

            for sample in newSamples {
                let sampleId = sample.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    ? Self.newId(prefix: "ss")
                    : sample.id
                let createdAt = sample.createdAt > 0 ? sample.createdAt : now
                try exec.run(
                    """
                    INSERT OR REPLACE INTO self_style_samples
                    (id, profile_id, scenario_tag, context_prompt, my_actual_reply, why_it_works, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    bindings: [
                        .text(sampleId),
                        .text(profileId),
                        .text(sample.scenarioTag),
                        .text(sample.contextPrompt),
                        .text(sample.myActualReply),
                        SQLiteValue(sample.whyItWorks),
                        .integer(createdAt),
                    ]
                )
            }

            if let snapshotId, let summaryJSON {
                try exec.run(
                    """
                    UPDATE social_snapshots
                    SET summary_json = ?, status = 'built', updated_at = ?
                    WHERE id = ? AND owner_type = 'self'
                    """,
                    bindings: [.text(summaryJSON), .integer(now), .text(snapshotId)]
                )
            }

            guard let row = try exec.queryOne("SELECT * FROM self_profiles WHERE id = ?", bindings: [.text(profileId)]) else {
                throw AppError.databaseError("合并自我风格快照后无法读取记录")
            }
            return try Self.mapSelfProfile(row)
        }
    }

    // MARK: - 2. Contacts

    public func listContacts() async throws -> [ContactSummary] {
        try await database.execute { exec in
            let rows = try exec.query(
                """
                SELECT c.*,
                  (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
                  (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status = 'verified') AS verified_traits_count,
                  (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status = 'hypothesis') AS hypothesis_traits_count,
                  (SELECT COUNT(*) FROM memory_facts f WHERE f.contact_id = c.id AND f.is_active = 1) AS facts_count,
                  (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count
                FROM contacts c
                ORDER BY c.updated_at DESC
                """
            )
            return rows.map { row in
                ContactSummary(
                    id: row.string("id"),
                    nickname: row.string("nickname"),
                    avatarAssetId: row.optionalString("avatar_asset_id"),
                    relationshipStage: RelationshipStage(rawValue: row.string("relationship_stage")) ?? .initial,
                    currentGoal: row.optionalString("current_goal"),
                    summaryNote: row.optionalString("summary_note"),
                    updatedAt: row.int64("updated_at"),
                    pendingProposalsCount: row.int("pending_proposals_count"),
                    verifiedTraitsCount: row.int("verified_traits_count"),
                    hypothesisTraitsCount: row.int("hypothesis_traits_count"),
                    factsCount: row.int("facts_count"),
                    sessionsCount: row.int("sessions_count")
                )
            }
        }
    }

    public func fetchContact(id: String) async throws -> ContactRecord? {
        try await database.execute { exec in
            guard let row = try exec.queryOne(
                """
                SELECT c.*,
                  (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
                  (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
                  (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status IN ('hypothesis', 'verified')) AS traits_count
                FROM contacts c
                WHERE c.id = ?
                """,
                bindings: [.text(id)]
            ) else {
                return nil
            }
            return Self.mapContact(row)
        }
    }

    public func createContact(
        nickname: String,
        relationshipStage: RelationshipStage,
        currentGoal: String?,
        summaryNote: String?,
        avatarAssetId: String?
    ) async throws -> ContactRecord {
        let trimmedName = nickname.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            throw AppError.invalidInput("联系人昵称不能为空")
        }
        let id = Self.newId(prefix: "ct")
        let now = Self.nowMs()
        let goal = currentGoal?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        let note = summaryNote?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        let avatar = avatarAssetId?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO contacts
                (id, nickname, avatar_asset_id, relationship_stage, current_goal, summary_note, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                bindings: [
                    .text(id),
                    .text(trimmedName),
                    SQLiteValue(avatar),
                    .text(relationshipStage.rawValue),
                    SQLiteValue(goal),
                    SQLiteValue(note),
                    .integer(now),
                    .integer(now),
                ]
            )
            return ContactRecord(
                id: id,
                nickname: trimmedName,
                avatarAssetId: avatar,
                relationshipStage: relationshipStage,
                currentGoal: goal,
                summaryNote: note,
                createdAt: now,
                updatedAt: now,
                pendingProposalsCount: 0,
                sessionsCount: 0,
                traitsCount: 0
            )
        }
    }

    public func updateContact(_ contact: ContactRecord) async throws -> ContactRecord {
        let trimmedName = contact.nickname.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            throw AppError.invalidInput("联系人昵称不能为空")
        }
        let now = Self.nowMs()
        let goal = contact.currentGoal?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        let note = contact.summaryNote?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        let avatar = contact.avatarAssetId?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty

        return try await database.execute { exec in
            let changed = try exec.run(
                """
                UPDATE contacts
                SET nickname = ?, avatar_asset_id = ?, relationship_stage = ?, current_goal = ?, summary_note = ?, updated_at = ?
                WHERE id = ?
                """,
                bindings: [
                    .text(trimmedName),
                    SQLiteValue(avatar),
                    .text(contact.relationshipStage.rawValue),
                    SQLiteValue(goal),
                    SQLiteValue(note),
                    .integer(now),
                    .text(contact.id),
                ]
            )
            guard changed > 0, let row = try Self.fetchContactRow(id: contact.id, exec: exec) else {
                throw AppError.recordNotFound("联系人")
            }
            return Self.mapContact(row)
        }
    }

    public func updateContactStage(
        id: String,
        stage: RelationshipStage,
        currentGoal: String?
    ) async throws -> ContactRecord {
        let now = Self.nowMs()
        let goal = currentGoal?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty

        return try await database.execute { exec in
            let changed = try exec.run(
                """
                UPDATE contacts
                SET relationship_stage = ?, current_goal = ?, updated_at = ?
                WHERE id = ?
                """,
                bindings: [
                    .text(stage.rawValue),
                    SQLiteValue(goal),
                    .integer(now),
                    .text(id),
                ]
            )
            guard changed > 0, let row = try Self.fetchContactRow(id: id, exec: exec) else {
                throw AppError.recordNotFound("联系人")
            }
            return Self.mapContact(row)
        }
    }

    public func deleteContact(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM contacts WHERE id = ?", bindings: [.text(id)])
        }
    }

    public func fetchContactBundle(contactId: String) async throws -> ContactBundle {
        try await database.execute { exec in
            guard let contactRow = try Self.fetchContactRow(id: contactId, exec: exec) else {
                throw AppError.recordNotFound("联系人")
            }
            let contact = Self.mapContact(contactRow)
            let traits = try Self.listTraitsSync(contactId: contactId, status: nil, exec: exec)
            let proposals = try Self.listProposalsSync(contactId: contactId, status: nil, exec: exec)
            let facts = try Self.listMemoryFactsSync(contactId: contactId, includeInactive: true, exec: exec)
            let lessons = try Self.listEpisodicLessonsSync(contactId: contactId, exec: exec)
            let sessions = try Self.listChatSessionsSync(contactId: contactId, exec: exec)
            let simulations = try Self.listSimulationsSync(contactId: contactId, limit: 50, exec: exec)
            let snapshots = try Self.listSocialSnapshotsSync(ownerType: .contact, ownerId: contactId, exec: exec)

            return ContactBundle(
                contact: contact,
                traits: traits,
                proposals: proposals,
                facts: facts,
                lessons: lessons,
                sessions: sessions,
                simulations: simulations,
                snapshots: snapshots
            )
        }
    }

    // MARK: - 3. Traits

    public func listTraits(contactId: String, status: TraitStatus?) async throws -> [ContactTraitRecord] {
        try await database.execute { exec in
            try Self.listTraitsSync(contactId: contactId, status: status, exec: exec)
        }
    }

    public func upsertTrait(_ trait: ContactTraitRecord) async throws -> ContactTraitRecord {
        let id = trait.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "tr")
            : trait.id
        let now = Self.nowMs()
        let createdAt = trait.createdAt > 0 ? trait.createdAt : now

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO contact_traits
                (id, contact_id, category, trait_key, trait_value, source_type, confidence, status, evidence_ref, supersedes_trait_id, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  category = excluded.category,
                  trait_key = excluded.trait_key,
                  trait_value = excluded.trait_value,
                  source_type = excluded.source_type,
                  confidence = excluded.confidence,
                  status = excluded.status,
                  evidence_ref = excluded.evidence_ref,
                  supersedes_trait_id = excluded.supersedes_trait_id,
                  updated_at = excluded.updated_at
                """,
                bindings: [
                    .text(id),
                    .text(trait.contactId),
                    .text(trait.category.rawValue),
                    .text(trait.traitKey),
                    .text(trait.traitValue),
                    .text(trait.sourceType.rawValue),
                    .text(trait.confidence.rawValue),
                    .text(trait.status.rawValue),
                    SQLiteValue(trait.evidenceRef),
                    SQLiteValue(trait.supersedesTraitId),
                    .integer(createdAt),
                    .integer(now),
                ]
            )
            try exec.run(
                "UPDATE contacts SET updated_at = ? WHERE id = ?",
                bindings: [.integer(now), .text(trait.contactId)]
            )
            guard let row = try exec.queryOne("SELECT * FROM contact_traits WHERE id = ?", bindings: [.text(id)]) else {
                throw AppError.databaseError("保存画像条目后无法读取记录")
            }
            return Self.mapTrait(row)
        }
    }

    public func updateTraitStatus(
        id: String,
        status: TraitStatus,
        confidence: ConfidenceLevel?
    ) async throws -> ContactTraitRecord {
        let now = Self.nowMs()
        return try await database.execute { exec in
            guard let existingRow = try exec.queryOne(
                "SELECT * FROM contact_traits WHERE id = ?",
                bindings: [.text(id)]
            ) else {
                throw AppError.recordNotFound("画像条目")
            }
            let existing = Self.mapTrait(existingRow)
            let nextConfidence = confidence ?? existing.confidence
            try exec.run(
                "UPDATE contact_traits SET status = ?, confidence = ?, updated_at = ? WHERE id = ?",
                bindings: [
                    .text(status.rawValue),
                    .text(nextConfidence.rawValue),
                    .integer(now),
                    .text(id),
                ]
            )
            try exec.run(
                "UPDATE contacts SET updated_at = ? WHERE id = ?",
                bindings: [.integer(now), .text(existing.contactId)]
            )
            guard let updated = try exec.queryOne(
                "SELECT * FROM contact_traits WHERE id = ?",
                bindings: [.text(id)]
            ) else {
                throw AppError.databaseError("更新画像条目状态后无法读取记录")
            }
            return Self.mapTrait(updated)
        }
    }

    public func deleteTrait(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM contact_traits WHERE id = ?", bindings: [.text(id)])
        }
    }

    // MARK: - 4. Proposals (Human-in-the-loop Diff)

    public func listProposals(
        contactId: String?,
        status: ProposalStatus?
    ) async throws -> [ProfileChangeProposalRecord] {
        try await database.execute { exec in
            try Self.listProposalsSync(contactId: contactId, status: status, exec: exec)
        }
    }

    public func createProposal(_ proposal: ProfileChangeProposalRecord) async throws -> ProfileChangeProposalRecord {
        let id = proposal.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "pr")
            : proposal.id
        let now = proposal.createdAt > 0 ? proposal.createdAt : Self.nowMs()
        let payloadJSON = try Self.encodeJSON(proposal.proposedPayload)

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO profile_change_proposals
                (id, contact_id, source_session_id, action, target_trait_id, proposed_payload, reasoning, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                bindings: [
                    .text(id),
                    .text(proposal.contactId),
                    SQLiteValue(proposal.sourceSessionId),
                    .text(proposal.action.rawValue),
                    SQLiteValue(proposal.targetTraitId),
                    .text(payloadJSON),
                    .text(proposal.reasoning),
                    .text(proposal.status.rawValue),
                    .integer(now),
                ]
            )
            guard let row = try exec.queryOne(
                "SELECT * FROM profile_change_proposals WHERE id = ?",
                bindings: [.text(id)]
            ) else {
                throw AppError.databaseError("创建画像提案后无法读取记录")
            }
            return try Self.mapProposal(row)
        }
    }

    public func acceptProposal(id: String) async throws -> ContactTraitRecord? {
        try await database.inTransaction { exec in
            guard let row = try exec.queryOne(
                "SELECT * FROM profile_change_proposals WHERE id = ?",
                bindings: [.text(id)]
            ) else {
                throw AppError.recordNotFound("画像更新提案")
            }

            let proposal = try Self.mapProposal(row)
            guard proposal.status == .pending else {
                return nil
            }

            let now = Self.nowMs()
            let payload = proposal.proposedPayload
            let evidenceRef = TraitEvidenceRef(
                sessionId: proposal.sourceSessionId,
                snippet: payload.evidenceSnippet ?? proposal.reasoning
            )
            let evidenceRefJSON = try Self.encodeJSON(evidenceRef)

            var resultingTrait: ContactTraitRecord?

            switch proposal.action {
            case .add:
                let newTraitId = Self.newId(prefix: "tr")
                let status: TraitStatus = payload.status
                try exec.run(
                    """
                    INSERT INTO contact_traits
                    (id, contact_id, category, trait_key, trait_value, source_type, confidence, status, evidence_ref, supersedes_trait_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, 'real_chat', ?, ?, ?, NULL, ?, ?)
                    """,
                    bindings: [
                        .text(newTraitId),
                        .text(proposal.contactId),
                        .text(payload.category.rawValue),
                        .text(payload.traitKey),
                        .text(payload.traitValue),
                        .text(payload.confidence.rawValue),
                        .text(status.rawValue),
                        .text(evidenceRefJSON),
                        .integer(now),
                        .integer(now),
                    ]
                )
                if let traitRow = try exec.queryOne(
                    "SELECT * FROM contact_traits WHERE id = ?",
                    bindings: [.text(newTraitId)]
                ) {
                    resultingTrait = Self.mapTrait(traitRow)
                }

            case .verify:
                if let targetId = proposal.targetTraitId,
                   let existingRow = try exec.queryOne(
                       "SELECT * FROM contact_traits WHERE id = ?",
                       bindings: [.text(targetId)]
                   ) {
                    _ = existingRow
                    let upgradedConfidence: ConfidenceLevel = payload.confidence == .low ? .medium : payload.confidence
                    try exec.run(
                        """
                        UPDATE contact_traits
                        SET trait_value = ?, confidence = ?, status = 'verified', source_type = 'real_chat', evidence_ref = ?, updated_at = ?
                        WHERE id = ?
                        """,
                        bindings: [
                            .text(payload.traitValue),
                            .text(upgradedConfidence.rawValue),
                            .text(evidenceRefJSON),
                            .integer(now),
                            .text(targetId),
                        ]
                    )
                    if let updatedRow = try exec.queryOne(
                        "SELECT * FROM contact_traits WHERE id = ?",
                        bindings: [.text(targetId)]
                    ) {
                        resultingTrait = Self.mapTrait(updatedRow)
                    }
                }

            case .override:
                if let targetId = proposal.targetTraitId {
                    try exec.run(
                        "UPDATE contact_traits SET status = 'contradicted', updated_at = ? WHERE id = ?",
                        bindings: [.integer(now), .text(targetId)]
                    )
                }
                let isColdStartOverride = proposal.sourceSessionId == nil && payload.status == .hypothesis
                let effectiveSourceType: TraitSourceType = isColdStartOverride ? .coldStartSocial : .realChat
                let effectiveConfidence: ConfidenceLevel = isColdStartOverride ? .low : payload.confidence
                let effectiveStatus: TraitStatus = isColdStartOverride ? .hypothesis : .verified
                let newTraitId = Self.newId(prefix: "tr")
                try exec.run(
                    """
                    INSERT INTO contact_traits
                    (id, contact_id, category, trait_key, trait_value, source_type, confidence, status, evidence_ref, supersedes_trait_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    bindings: [
                        .text(newTraitId),
                        .text(proposal.contactId),
                        .text(payload.category.rawValue),
                        .text(payload.traitKey),
                        .text(payload.traitValue),
                        .text(effectiveSourceType.rawValue),
                        .text(effectiveConfidence.rawValue),
                        .text(effectiveStatus.rawValue),
                        .text(evidenceRefJSON),
                        SQLiteValue(proposal.targetTraitId),
                        .integer(now),
                        .integer(now),
                    ]
                )
                if let newRow = try exec.queryOne(
                    "SELECT * FROM contact_traits WHERE id = ?",
                    bindings: [.text(newTraitId)]
                ) {
                    resultingTrait = Self.mapTrait(newRow)
                }

            case .contradict:
                if let targetId = proposal.targetTraitId {
                    try exec.run(
                        "UPDATE contact_traits SET status = 'contradicted', updated_at = ? WHERE id = ?",
                        bindings: [.integer(now), .text(targetId)]
                    )
                    if let updatedRow = try exec.queryOne(
                        "SELECT * FROM contact_traits WHERE id = ?",
                        bindings: [.text(targetId)]
                    ) {
                        resultingTrait = Self.mapTrait(updatedRow)
                    }
                }
            }

            try exec.run(
                "UPDATE profile_change_proposals SET status = 'accepted' WHERE id = ?",
                bindings: [.text(id)]
            )
            try exec.run(
                "UPDATE contacts SET updated_at = ? WHERE id = ?",
                bindings: [.integer(now), .text(proposal.contactId)]
            )
            return resultingTrait
        }
    }

    public func rejectProposal(id: String) async throws {
        try await database.execute { exec in
            let changed = try exec.run(
                "UPDATE profile_change_proposals SET status = 'rejected' WHERE id = ?",
                bindings: [.text(id)]
            )
            if changed == 0 {
                let exists = try exec.scalarInt(
                    "SELECT COUNT(*) FROM profile_change_proposals WHERE id = ?",
                    bindings: [.text(id)]
                )
                if exists == 0 {
                    throw AppError.recordNotFound("画像更新提案")
                }
            }
        }
    }

    // MARK: - 5. Memory Facts (Hybrid FTS5 + Keyword Overlap + Importance)

    public func listMemoryFacts(
        contactId: String,
        includeInactive: Bool
    ) async throws -> [MemoryFactRecord] {
        try await database.execute { exec in
            try Self.listMemoryFactsSync(
                contactId: contactId,
                includeInactive: includeInactive,
                exec: exec
            )
        }
    }

    public func searchMemoryFacts(
        contactId: String,
        query: String,
        limit: Int
    ) async throws -> [MemoryFactRecord] {
        let safeLimit = max(1, min(50, limit))
        return try await database.execute { exec in
            let activeRows = try exec.query(
                """
                SELECT * FROM memory_facts
                WHERE contact_id = ? AND is_active = 1
                ORDER BY importance DESC, created_at DESC
                LIMIT 120
                """,
                bindings: [.text(contactId)]
            )
            let facts = activeRows.map(Self.mapMemoryFact)
            if facts.count <= safeLimit {
                return facts
            }

            // 1. FTS5 匹配（3 字符以上词段）
            var ftsHitIds = Set<String>()
            let cleaned = query
                .unicodeScalars
                .map { CharacterSet.alphanumerics.contains($0) ? String($0) : " " }
                .joined()
            let segments = cleaned
                .split(whereSeparator: { $0.isWhitespace })
                .map(String.init)
                .filter { $0.count >= 3 }
                .prefix(6)

            for seg in segments {
                let escaped = seg.replacingOccurrences(of: "\"", with: "")
                guard !escaped.isEmpty else { continue }
                let ftsQuery = "\"\(escaped)\""
                if let ftsRows = try? exec.query(
                    """
                    SELECT fact_id FROM memory_facts_fts
                    WHERE contact_id = ? AND memory_facts_fts MATCH ?
                    LIMIT 10
                    """,
                    bindings: [.text(contactId), .text(ftsQuery)]
                ) {
                    for row in ftsRows {
                        ftsHitIds.insert(row.string("fact_id"))
                    }
                }
            }

            // 2. 2-char CJK bigram 与英文/数字词重合
            var tokens = Set<String>()
            let cjkRuns = Self.extractCJKRuns(from: query)
            for run in cjkRuns {
                let chars = Array(run)
                if chars.count >= 2 {
                    for i in 0..<(chars.count - 1) {
                        tokens.insert(String(chars[i...i + 1]))
                    }
                } else if chars.count == 1 {
                    tokens.insert(String(chars[0]))
                }
            }
            for word in Self.extractLatinTokens(from: query) {
                tokens.insert(word)
            }

            // 3. 综合加权排序：importance * 1.5 + taboo(+4) + FTS(+6) + tokenOverlap(+2.5/hit)
            let scored: [(fact: MemoryFactRecord, score: Double)] = facts.map { fact in
                var score = Double(fact.importance) * 1.5
                if fact.category == .taboo {
                    score += 4.0
                }
                if ftsHitIds.contains(fact.id) {
                    score += 6.0
                }
                let lower = fact.factText.lowercased()
                for token in tokens where lower.contains(token) {
                    score += 2.5
                }
                return (fact, score)
            }

            return scored
                .sorted { lhs, rhs in
                    if lhs.score != rhs.score { return lhs.score > rhs.score }
                    if lhs.fact.importance != rhs.fact.importance {
                        return lhs.fact.importance > rhs.fact.importance
                    }
                    return lhs.fact.createdAt > rhs.fact.createdAt
                }
                .prefix(safeLimit)
                .map(\.fact)
        }
    }

    public func upsertMemoryFact(_ fact: MemoryFactRecord) async throws -> MemoryFactRecord {
        let id = fact.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "mf")
            : fact.id
        let importance = min(5, max(1, fact.importance))
        let createdAt = fact.createdAt > 0 ? fact.createdAt : Self.nowMs()

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO memory_facts
                (id, contact_id, category, fact_text, importance, is_active, source_session_id, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  category = excluded.category,
                  fact_text = excluded.fact_text,
                  importance = excluded.importance,
                  is_active = excluded.is_active,
                  source_session_id = excluded.source_session_id
                """,
                bindings: [
                    .text(id),
                    .text(fact.contactId),
                    .text(fact.category.rawValue),
                    .text(fact.factText),
                    .integer(Int64(importance)),
                    .integer(fact.isActive ? 1 : 0),
                    SQLiteValue(fact.sourceSessionId),
                    .integer(createdAt),
                ]
            )
            return MemoryFactRecord(
                id: id,
                contactId: fact.contactId,
                category: fact.category,
                factText: fact.factText,
                importance: importance,
                isActive: fact.isActive,
                sourceSessionId: fact.sourceSessionId,
                createdAt: createdAt
            )
        }
    }

    public func deleteMemoryFact(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM memory_facts WHERE id = ?", bindings: [.text(id)])
        }
    }

    // MARK: - 6. Episodic Lessons

    public func listEpisodicLessons(contactId: String) async throws -> [EpisodicLessonRecord] {
        try await database.execute { exec in
            try Self.listEpisodicLessonsSync(contactId: contactId, exec: exec)
        }
    }

    public func upsertEpisodicLesson(_ lesson: EpisodicLessonRecord) async throws -> EpisodicLessonRecord {
        let id = lesson.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "el")
            : lesson.id
        let evidenceCount = max(1, lesson.evidenceCount)
        let createdAt = lesson.createdAt > 0 ? lesson.createdAt : Self.nowMs()

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO episodic_lessons
                (id, contact_id, polarity, scenario_tag, trigger_action, target_reaction, actionable_rule, evidence_count, source_session_id, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  polarity = excluded.polarity,
                  scenario_tag = excluded.scenario_tag,
                  trigger_action = excluded.trigger_action,
                  target_reaction = excluded.target_reaction,
                  actionable_rule = excluded.actionable_rule,
                  evidence_count = excluded.evidence_count,
                  source_session_id = excluded.source_session_id
                """,
                bindings: [
                    .text(id),
                    .text(lesson.contactId),
                    .text(lesson.polarity.rawValue),
                    .text(lesson.scenarioTag),
                    .text(lesson.triggerAction),
                    .text(lesson.targetReaction),
                    .text(lesson.actionableRule),
                    .integer(Int64(evidenceCount)),
                    SQLiteValue(lesson.sourceSessionId),
                    .integer(createdAt),
                ]
            )
            return EpisodicLessonRecord(
                id: id,
                contactId: lesson.contactId,
                polarity: lesson.polarity,
                scenarioTag: lesson.scenarioTag,
                triggerAction: lesson.triggerAction,
                targetReaction: lesson.targetReaction,
                actionableRule: lesson.actionableRule,
                evidenceCount: evidenceCount,
                sourceSessionId: lesson.sourceSessionId,
                createdAt: createdAt
            )
        }
    }

    public func deleteEpisodicLesson(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM episodic_lessons WHERE id = ?", bindings: [.text(id)])
        }
    }

    // MARK: - 7. Chat Sessions & Messages

    public func listChatSessions(contactId: String) async throws -> [ChatSessionRecord] {
        try await database.execute { exec in
            try Self.listChatSessionsSync(contactId: contactId, exec: exec)
        }
    }

    public func fetchChatMessages(sessionId: String) async throws -> [ChatMessageRecord] {
        try await database.execute { exec in
            let rows = try exec.query(
                "SELECT * FROM chat_messages WHERE session_id = ? ORDER BY seq_order ASC",
                bindings: [.text(sessionId)]
            )
            return rows.map(Self.mapChatMessage)
        }
    }

    public func saveChatSession(
        session: ChatSessionRecord,
        messages: [ChatMessageRecord]
    ) async throws -> ChatSessionRecord {
        let sessionId = session.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "cs")
            : session.id
        let now = Self.nowMs()
        let createdAt = session.createdAt > 0 ? session.createdAt : now
        let occurredAt = session.occurredAt ?? createdAt

        return try await database.inTransaction { exec in
            try exec.run(
                """
                INSERT INTO chat_sessions
                (id, contact_id, source, title, summary, mood_arc, occurred_at, extraction_status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  source = excluded.source,
                  title = excluded.title,
                  summary = excluded.summary,
                  mood_arc = excluded.mood_arc,
                  occurred_at = excluded.occurred_at,
                  extraction_status = excluded.extraction_status
                """,
                bindings: [
                    .text(sessionId),
                    .text(session.contactId),
                    .text(session.source.rawValue),
                    SQLiteValue(session.title),
                    SQLiteValue(session.summary),
                    SQLiteValue(session.moodArc),
                    .integer(occurredAt),
                    .text(session.extractionStatus.rawValue),
                    .integer(createdAt),
                ]
            )

            try exec.run(
                "DELETE FROM chat_messages WHERE session_id = ?",
                bindings: [.text(sessionId)]
            )

            var previousSeq = 0
            for (index, message) in messages.enumerated() {
                let messageId = message.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    ? Self.newId(prefix: "cm")
                    : message.id
                let candidateSeq = message.seqOrder > 0 ? message.seqOrder : (index + 1)
                let seq = max(candidateSeq, previousSeq + 1)
                previousSeq = seq
                try exec.run(
                    """
                    INSERT INTO chat_messages
                    (id, session_id, contact_id, sender, msg_type, content, quoted_content, seq_order, sent_at_label)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    bindings: [
                        .text(messageId),
                        .text(sessionId),
                        .text(session.contactId),
                        .text(message.sender.rawValue),
                        .text(message.msgType.rawValue),
                        .text(message.content),
                        SQLiteValue(message.quotedContent),
                        .integer(Int64(seq)),
                        SQLiteValue(message.sentAtLabel),
                    ]
                )
            }

            try exec.run(
                "UPDATE contacts SET updated_at = ? WHERE id = ?",
                bindings: [.integer(now), .text(session.contactId)]
            )

            return ChatSessionRecord(
                id: sessionId,
                contactId: session.contactId,
                source: session.source,
                title: session.title,
                summary: session.summary,
                moodArc: session.moodArc,
                occurredAt: occurredAt,
                extractionStatus: session.extractionStatus,
                createdAt: createdAt,
                messageCount: messages.count
            )
        }
    }

    public func updateChatSessionExtraction(
        sessionId: String,
        title: String?,
        summary: String?,
        moodArc: String?,
        status: ExtractionStatus
    ) async throws {
        try await database.execute { exec in
            try exec.run(
                """
                UPDATE chat_sessions
                SET title = COALESCE(?, title),
                    summary = COALESCE(?, summary),
                    mood_arc = COALESCE(?, mood_arc),
                    extraction_status = ?
                WHERE id = ?
                """,
                bindings: [
                    SQLiteValue(title),
                    SQLiteValue(summary),
                    SQLiteValue(moodArc),
                    .text(status.rawValue),
                    .text(sessionId),
                ]
            )
        }
    }

    public func deleteChatSession(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM chat_sessions WHERE id = ?", bindings: [.text(id)])
        }
    }

    // MARK: - 8. Simulations

    public func listSimulations(contactId: String, limit: Int) async throws -> [SimulationRecord] {
        let safeLimit = max(1, min(100, limit))
        return try await database.execute { exec in
            try Self.listSimulationsSync(contactId: contactId, limit: safeLimit, exec: exec)
        }
    }

    public func saveSimulation(_ simulation: SimulationRecord) async throws -> SimulationRecord {
        let id = simulation.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "sm")
            : simulation.id
        let now = Self.nowMs()
        let createdAt = simulation.createdAt > 0 ? simulation.createdAt : now
        let refsJSON = try simulation.retrievedRefs.map { try Self.encodeJSON($0) }
        let outputJSON = try Self.encodeJSON(simulation.outputJson)

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO simulations
                (id, contact_id, mode, stage_snapshot, user_goal, input_context, retrieved_refs, output_json, selected_option_idx, user_feedback, feedback_note, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  user_goal = excluded.user_goal,
                  input_context = excluded.input_context,
                  retrieved_refs = excluded.retrieved_refs,
                  output_json = excluded.output_json,
                  selected_option_idx = excluded.selected_option_idx,
                  user_feedback = excluded.user_feedback,
                  feedback_note = excluded.feedback_note
                """,
                bindings: [
                    .text(id),
                    .text(simulation.contactId),
                    .text(simulation.mode.rawValue),
                    .text(simulation.stageSnapshot),
                    SQLiteValue(simulation.userGoal),
                    .text(simulation.inputContext),
                    SQLiteValue(refsJSON),
                    .text(outputJSON),
                    SQLiteValue(simulation.selectedOptionIdx),
                    SQLiteValue(simulation.userFeedback?.rawValue),
                    SQLiteValue(simulation.feedbackNote),
                    .integer(createdAt),
                ]
            )
            try exec.run(
                "UPDATE contacts SET updated_at = ? WHERE id = ?",
                bindings: [.integer(now), .text(simulation.contactId)]
            )
            var saved = simulation
            saved.id = id
            saved.createdAt = createdAt
            return saved
        }
    }

    public func updateSimulationFeedback(
        id: String,
        selectedOptionIdx: Int?,
        feedback: SimulationFeedback?,
        note: String?
    ) async throws -> SimulationRecord {
        try await database.execute { exec in
            let changed = try exec.run(
                """
                UPDATE simulations
                SET selected_option_idx = ?, user_feedback = ?, feedback_note = ?
                WHERE id = ?
                """,
                bindings: [
                    SQLiteValue(selectedOptionIdx),
                    SQLiteValue(feedback?.rawValue),
                    SQLiteValue(note),
                    .text(id),
                ]
            )
            guard changed > 0, let row = try exec.queryOne(
                "SELECT * FROM simulations WHERE id = ?",
                bindings: [.text(id)]
            ) else {
                throw AppError.recordNotFound("推演记录")
            }
            return try Self.mapSimulation(row)
        }
    }

    public func deleteSimulation(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM simulations WHERE id = ?", bindings: [.text(id)])
        }
    }

    // MARK: - 9. Social Snapshots

    public func listSocialSnapshots(
        ownerType: SocialOwnerType,
        ownerId: String
    ) async throws -> [SocialSnapshotRecord] {
        try await database.execute { exec in
            try Self.listSocialSnapshotsSync(ownerType: ownerType, ownerId: ownerId, exec: exec)
        }
    }

    public func fetchSocialSnapshot(id: String) async throws -> SocialSnapshotRecord? {
        try await database.execute { exec in
            guard let row = try exec.queryOne(
                "SELECT * FROM social_snapshots WHERE id = ?",
                bindings: [.text(id)]
            ) else {
                return nil
            }
            return try Self.mapSocialSnapshot(row)
        }
    }

    public func saveSocialSnapshot(_ snapshot: SocialSnapshotRecord) async throws -> SocialSnapshotRecord {
        let id = snapshot.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "sp")
            : snapshot.id
        let now = Self.nowMs()
        let createdAt = snapshot.createdAt > 0 ? snapshot.createdAt : now

        let contactId: String?
        let selfProfileId: String?
        if snapshot.ownerType == .selfProfile {
            contactId = nil
            selfProfileId = snapshot.selfProfileId?.nilIfEmpty ?? "default"
        } else {
            guard let cid = snapshot.contactId?.nilIfEmpty else {
                throw AppError.invalidInput("联系人社媒快照必须指定 contactId")
            }
            contactId = cid
            selfProfileId = nil
        }

        let profileJSON = try Self.encodeJSON(snapshot.profile)
        let sectionsJSON = try Self.encodeJSON(snapshot.sections)
        let summaryJSON = try snapshot.summary.map { try Self.encodeJSON($0) }
        let visualInsightsJSON = snapshot.visualInsights.isEmpty
            ? nil
            : try Self.encodeJSON(snapshot.visualInsights)
        let archiveDigestJSON = try snapshot.archiveDigestCache.map { try Self.encodeJSON($0) }

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO social_snapshots
                (id, owner_type, contact_id, self_profile_id, platform, source_url, resolved_url, profile_json, sections_json, summary_json, visual_insights_json, archive_digest_json, screenshot_asset_id, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  platform = excluded.platform,
                  source_url = excluded.source_url,
                  resolved_url = excluded.resolved_url,
                  profile_json = excluded.profile_json,
                  sections_json = excluded.sections_json,
                  summary_json = excluded.summary_json,
                  visual_insights_json = excluded.visual_insights_json,
                  archive_digest_json = excluded.archive_digest_json,
                  screenshot_asset_id = excluded.screenshot_asset_id,
                  status = excluded.status,
                  updated_at = excluded.updated_at
                """,
                bindings: [
                    .text(id),
                    .text(snapshot.ownerType.rawValue),
                    SQLiteValue(contactId),
                    SQLiteValue(selfProfileId),
                    .text(snapshot.platform.rawValue),
                    .text(String(snapshot.sourceUrl.prefix(1000))),
                    .text(String(snapshot.resolvedUrl.prefix(1000))),
                    .text(profileJSON),
                    .text(sectionsJSON),
                    SQLiteValue(summaryJSON),
                    SQLiteValue(visualInsightsJSON),
                    SQLiteValue(archiveDigestJSON),
                    SQLiteValue(snapshot.screenshotAssetId),
                    .text(snapshot.status.rawValue),
                    .integer(createdAt),
                    .integer(now),
                ]
            )
            if let contactId {
                try exec.run(
                    "UPDATE contacts SET updated_at = ? WHERE id = ?",
                    bindings: [.integer(now), .text(contactId)]
                )
            } else if let selfProfileId {
                try exec.run(
                    "UPDATE self_profiles SET updated_at = ? WHERE id = ?",
                    bindings: [.integer(now), .text(selfProfileId)]
                )
            }
            guard let row = try exec.queryOne(
                "SELECT * FROM social_snapshots WHERE id = ?",
                bindings: [.text(id)]
            ) else {
                throw AppError.databaseError("保存社媒快照后无法读取记录")
            }
            return try Self.mapSocialSnapshot(row)
        }
    }

    public func deleteSocialSnapshot(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM social_snapshots WHERE id = ?", bindings: [.text(id)])
        }
    }

    // MARK: - 10. Media Assets

    public func listMediaAssets(contactId: String?) async throws -> [MediaAssetRecord] {
        try await database.execute { exec in
            let rows: [SQLiteRow]
            if let contactId {
                rows = try exec.query(
                    "SELECT * FROM media_assets WHERE contact_id = ? ORDER BY created_at DESC",
                    bindings: [.text(contactId)]
                )
            } else {
                rows = try exec.query("SELECT * FROM media_assets ORDER BY created_at DESC")
            }
            return rows.map(Self.mapMediaAsset)
        }
    }

    public func fetchMediaAsset(id: String) async throws -> MediaAssetRecord? {
        try await database.execute { exec in
            guard let row = try exec.queryOne(
                "SELECT * FROM media_assets WHERE id = ?",
                bindings: [.text(id)]
            ) else {
                return nil
            }
            return Self.mapMediaAsset(row)
        }
    }

    public func fetchMediaAsset(bySha256 sha256: String) async throws -> MediaAssetRecord? {
        let normalized = sha256.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return try await database.execute { exec in
            guard let row = try exec.queryOne(
                "SELECT * FROM media_assets WHERE LOWER(sha256) = ? ORDER BY created_at DESC LIMIT 1",
                bindings: [.text(normalized)]
            ) else {
                return nil
            }
            return Self.mapMediaAsset(row)
        }
    }

    public func saveMediaAsset(_ asset: MediaAssetRecord) async throws -> MediaAssetRecord {
        let id = asset.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.newId(prefix: "ma")
            : asset.id
        let createdAt = asset.createdAt > 0 ? asset.createdAt : Self.nowMs()

        return try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO media_assets
                (id, contact_id, asset_type, file_path, sha256, vlm_raw_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  contact_id = excluded.contact_id,
                  asset_type = excluded.asset_type,
                  file_path = excluded.file_path,
                  sha256 = excluded.sha256,
                  vlm_raw_json = excluded.vlm_raw_json
                """,
                bindings: [
                    .text(id),
                    SQLiteValue(asset.contactId),
                    .text(asset.assetType.rawValue),
                    .text(asset.filePath),
                    .text(asset.sha256.lowercased()),
                    SQLiteValue(asset.vlmRawJson),
                    .integer(createdAt),
                ]
            )
            return MediaAssetRecord(
                id: id,
                contactId: asset.contactId,
                assetType: asset.assetType,
                filePath: asset.filePath,
                sha256: asset.sha256.lowercased(),
                vlmRawJson: asset.vlmRawJson,
                createdAt: createdAt
            )
        }
    }

    public func deleteMediaAsset(id: String) async throws {
        try await database.execute { exec in
            try exec.run("DELETE FROM media_assets WHERE id = ?", bindings: [.text(id)])
        }
    }

    public func allReferencedMediaFilePaths() async throws -> Set<String> {
        try await database.execute { exec in
            let rows = try exec.query("SELECT file_path FROM media_assets WHERE file_path != ''")
            var paths = Set<String>()
            for row in rows {
                let raw = row.string("file_path")
                if !raw.isEmpty {
                    paths.insert(raw)
                }
            }
            return paths
        }
    }

    // MARK: - 11. Workspace Overview, App Settings & Diagnostics

    public func fetchWorkspaceOverview() async throws -> WorkspaceOverview {
        try await database.execute { exec in
            let now = Self.nowMs()
            let sevenDaysAgo = now - Self.sevenDaysMs

            let selfRow = try exec.queryOne("SELECT * FROM self_profiles WHERE id = 'default' LIMIT 1")
                ?? (try exec.queryOne("SELECT * FROM self_profiles LIMIT 1"))
            let selfProfileId = selfRow?.string("id", default: "default") ?? "default"

            let statsRow = try exec.queryOne(
                """
                SELECT
                  (SELECT COUNT(*) FROM contacts) AS contacts_count,
                  (SELECT COUNT(*) FROM simulations) AS simulations_total,
                  (SELECT COUNT(*) FROM simulations WHERE created_at >= ?) AS simulations_last_7_days,
                  (SELECT COUNT(*) FROM profile_change_proposals WHERE status = 'pending') AS pending_proposals_count,
                  (SELECT COUNT(*) FROM contact_traits WHERE status = 'verified') AS traits_verified_count,
                  (SELECT COUNT(*) FROM contact_traits WHERE status = 'hypothesis') AS traits_hypothesis_count,
                  (SELECT COUNT(*) FROM memory_facts WHERE is_active = 1) AS memory_facts_active_count,
                  (SELECT COUNT(*) FROM episodic_lessons) AS episodic_lessons_count,
                  (SELECT COUNT(*) FROM chat_sessions) AS chat_sessions_count,
                  (SELECT COUNT(*) FROM self_style_samples) AS style_samples_count,
                  (SELECT COUNT(*) FROM self_style_samples WHERE profile_id = ?) AS self_style_sample_count,
                  (SELECT COUNT(*) FROM social_snapshots WHERE owner_type = 'self' AND self_profile_id = ?) AS self_social_snapshot_count
                """,
                bindings: [.integer(sevenDaysAgo), .text(selfProfileId), .text(selfProfileId)]
            )

            let contactsCount = statsRow?.int("contacts_count") ?? 0
            let simulationsTotal = statsRow?.int("simulations_total") ?? 0
            let selfStyleSampleCount = statsRow?.int("self_style_sample_count") ?? 0
            let selfSocialSnapshotCount = statsRow?.int("self_social_snapshot_count") ?? 0

            let selfProfileCustomized: Bool
            if let selfRow, let parsed = try? Self.mapSelfProfile(selfRow) {
                selfProfileCustomized = Self.isSelfProfileCustomized(
                    parsed,
                    sampleCount: selfStyleSampleCount,
                    snapshotCount: selfSocialSnapshotCount
                )
            } else {
                selfProfileCustomized = selfStyleSampleCount > 0 || selfSocialSnapshotCount > 0
            }

            let pendingRows = try exec.query(
                """
                SELECT
                  p.id,
                  p.contact_id,
                  c.nickname AS contact_nickname,
                  c.relationship_stage,
                  p.action,
                  p.proposed_payload,
                  p.reasoning,
                  p.created_at
                FROM profile_change_proposals p
                JOIN contacts c ON c.id = p.contact_id
                WHERE p.status = 'pending'
                ORDER BY p.created_at DESC
                LIMIT 5
                """
            )
            let pendingProposals: [OverviewPendingProposal] = pendingRows.map { row in
                let payload = Self.decodeJSONOptional(ProposalPayload.self, from: row.optionalString("proposed_payload"))
                return OverviewPendingProposal(
                    id: row.string("id"),
                    contactId: row.string("contact_id"),
                    contactNickname: row.string("contact_nickname"),
                    relationshipStage: RelationshipStage(rawValue: row.string("relationship_stage")) ?? .initial,
                    action: ProposalAction(rawValue: row.string("action")) ?? .add,
                    traitKey: payload?.traitKey.nilIfEmpty.map { Self.truncate($0, maxLen: 60) },
                    reasoning: Self.truncate(row.string("reasoning"), maxLen: 120),
                    createdAt: row.int64("created_at")
                )
            }

            let recentContactRows = try exec.query(
                """
                SELECT c.*,
                  (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
                  (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status = 'verified') AS verified_traits_count,
                  (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status = 'hypothesis') AS hypothesis_traits_count,
                  (SELECT COUNT(*) FROM memory_facts f WHERE f.contact_id = c.id AND f.is_active = 1) AS facts_count,
                  (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
                  MAX(
                    c.updated_at,
                    COALESCE((SELECT MAX(sim.created_at) FROM simulations sim WHERE sim.contact_id = c.id), 0),
                    COALESCE((SELECT MAX(cs.created_at) FROM chat_sessions cs WHERE cs.contact_id = c.id), 0)
                  ) AS last_activity_at
                FROM contacts c
                ORDER BY last_activity_at DESC, c.updated_at DESC
                LIMIT 6
                """
            )
            let recentContacts: [ContactSummary] = recentContactRows.map { row in
                ContactSummary(
                    id: row.string("id"),
                    nickname: row.string("nickname"),
                    avatarAssetId: row.optionalString("avatar_asset_id"),
                    relationshipStage: RelationshipStage(rawValue: row.string("relationship_stage")) ?? .initial,
                    currentGoal: row.optionalString("current_goal"),
                    summaryNote: row.optionalString("summary_note"),
                    updatedAt: row.int64("last_activity_at", default: row.int64("updated_at")),
                    pendingProposalsCount: row.int("pending_proposals_count"),
                    verifiedTraitsCount: row.int("verified_traits_count"),
                    hypothesisTraitsCount: row.int("hypothesis_traits_count"),
                    factsCount: row.int("facts_count"),
                    sessionsCount: row.int("sessions_count")
                )
            }

            let activityRows = try exec.query(
                """
                SELECT * FROM (
                  SELECT * FROM (
                    SELECT s.id AS id, 'simulation' AS kind, 'contact' AS owner_type,
                           s.contact_id AS contact_id, c.nickname AS contact_nickname,
                           s.mode AS subtype, COALESCE(s.user_goal, '') AS preview,
                           s.mode AS meta, s.created_at AS created_at
                    FROM simulations s
                    JOIN contacts c ON c.id = s.contact_id
                    ORDER BY s.created_at DESC LIMIT 12
                  )
                  UNION ALL
                  SELECT * FROM (
                    SELECT cs.id AS id, 'chat_session' AS kind, 'contact' AS owner_type,
                           cs.contact_id AS contact_id, c.nickname AS contact_nickname,
                           cs.source AS subtype,
                           COALESCE(NULLIF(TRIM(cs.summary), ''), NULLIF(TRIM(cs.title), ''), '') AS preview,
                           cs.source AS meta, cs.created_at AS created_at
                    FROM chat_sessions cs
                    JOIN contacts c ON c.id = cs.contact_id
                    ORDER BY cs.created_at DESC LIMIT 12
                  )
                  UNION ALL
                  SELECT * FROM (
                    SELECT p.id AS id, 'proposal' AS kind, 'contact' AS owner_type,
                           p.contact_id AS contact_id, c.nickname AS contact_nickname,
                           p.status AS subtype, p.reasoning AS preview,
                           p.action AS meta, p.created_at AS created_at
                    FROM profile_change_proposals p
                    JOIN contacts c ON c.id = p.contact_id
                    ORDER BY p.created_at DESC LIMIT 12
                  )
                  UNION ALL
                  SELECT * FROM (
                    SELECT sn.id AS id, 'social_snapshot' AS kind, sn.owner_type AS owner_type,
                           sn.contact_id AS contact_id, c.nickname AS contact_nickname,
                           sn.status AS subtype, '' AS preview,
                           sn.platform AS meta, sn.created_at AS created_at
                    FROM social_snapshots sn
                    LEFT JOIN contacts c ON c.id = sn.contact_id
                    ORDER BY sn.created_at DESC LIMIT 12
                  )
                )
                ORDER BY created_at DESC
                LIMIT 12
                """
            )
            let recentActivities: [OverviewActivityItem] = activityRows.map { row in
                let kind = OverviewActivityKind(rawValue: row.string("kind")) ?? .simulation
                let ownerType: SocialOwnerType = row.string("owner_type") == "self" ? .selfProfile : .contact
                let subtype = row.string("subtype")
                let preview = row.string("preview")
                let meta = row.string("meta")
                let title: String
                let summary: String

                switch kind {
                case .simulation:
                    let mode = SimulationMode(rawValue: subtype) ?? .coach
                    title = mode.displayName
                    summary = Self.truncate(preview.nilIfEmpty ?? mode.subtitle, maxLen: 80)
                case .chatSession:
                    title = "导入聊天记录"
                    let sourceLabel: String
                    switch subtype {
                    case "screenshot": sourceLabel = "截图导入"
                    case "text_paste": sourceLabel = "文本粘贴"
                    case "csv": sourceLabel = "CSV 导入"
                    default: sourceLabel = subtype
                    }
                    summary = Self.truncate(
                        preview.nilIfEmpty ?? (sourceLabel.isEmpty ? "已导入对话记录" : "通过\(sourceLabel)新增对话记录"),
                        maxLen: 80
                    )
                case .proposal:
                    switch subtype {
                    case "accepted": title = "画像更新已采纳"
                    case "rejected": title = "画像更新已忽略"
                    default: title = "待确认画像更新"
                    }
                    summary = Self.truncate(preview.nilIfEmpty ?? "检测到新的画像变更建议", maxLen: 80)
                case .socialSnapshot:
                    title = "主页采集完成"
                    let platformName = SocialPlatform(rawValue: meta)?.displayName ?? "社交平台"
                    let ownerLabel = ownerType == .selfProfile ? "自身" : "对方"
                    let statusLabel: String
                    switch subtype {
                    case "built": statusLabel = "已完成画像构建"
                    case "partial": statusLabel = "部分分区已采集"
                    default: statusLabel = "已完成主页采集"
                    }
                    summary = Self.truncate("\(ownerLabel)\(platformName)\(statusLabel)", maxLen: 80)
                }

                return OverviewActivityItem(
                    id: row.string("id"),
                    kind: kind,
                    ownerType: ownerType,
                    contactId: ownerType == .selfProfile ? nil : row.optionalString("contact_id"),
                    contactNickname: ownerType == .selfProfile ? nil : row.optionalString("contact_nickname"),
                    title: title,
                    summary: summary,
                    meta: meta.nilIfEmpty,
                    createdAt: row.int64("created_at")
                )
            }

            return WorkspaceOverview(
                stats: WorkspaceOverviewStats(
                    contactsCount: contactsCount,
                    simulationsTotal: simulationsTotal,
                    simulationsLast7Days: statsRow?.int("simulations_last_7_days") ?? 0,
                    pendingProposalsCount: statsRow?.int("pending_proposals_count") ?? 0,
                    traitsVerifiedCount: statsRow?.int("traits_verified_count") ?? 0,
                    traitsHypothesisCount: statsRow?.int("traits_hypothesis_count") ?? 0,
                    memoryFactsActiveCount: statsRow?.int("memory_facts_active_count") ?? 0,
                    episodicLessonsCount: statsRow?.int("episodic_lessons_count") ?? 0,
                    chatSessionsCount: statsRow?.int("chat_sessions_count") ?? 0,
                    styleSamplesCount: statsRow?.int("style_samples_count") ?? 0
                ),
                readiness: WorkspaceReadiness(
                    aiConfigured: false,
                    visionConfigured: false,
                    selfProfileCustomized: selfProfileCustomized,
                    selfStyleSampleCount: selfStyleSampleCount,
                    selfSocialSnapshotCount: selfSocialSnapshotCount,
                    hasContacts: contactsCount > 0,
                    hasSimulation: simulationsTotal > 0
                ),
                pendingProposals: pendingProposals,
                recentContacts: recentContacts,
                recentActivities: recentActivities,
                generatedAt: now
            )
        }
    }

    public func fetchAppSetting(key: String) async throws -> String? {
        try await database.execute { exec in
            let row = try exec.queryOne(
                "SELECT value_json FROM app_settings WHERE key = ?",
                bindings: [.text(key)]
            )
            return row?.optionalString("value_json")
        }
    }

    public func saveAppSetting(key: String, valueJSON: String) async throws {
        let now = Self.nowMs()
        try await database.execute { exec in
            try exec.run(
                """
                INSERT INTO app_settings (key, value_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                  value_json = excluded.value_json,
                  updated_at = excluded.updated_at
                """,
                bindings: [.text(key), .text(valueJSON), .integer(now)]
            )
        }
    }

    public func databaseStats() async throws -> DatabaseStats {
        let uploadsDir = appPaths?.uploadsDirectory
            ?? database.databaseURL.deletingLastPathComponent().appendingPathComponent("uploads", isDirectory: true)
        let dbBytes = database.fileSizeBytes()
        let uploadsBytes = Self.directoryByteSize(uploadsDir)

        return try await database.execute { exec in
            DatabaseStats(
                schemaVersion: SchemaSQL.currentSchemaVersion,
                contactsCount: try exec.scalarInt("SELECT COUNT(*) FROM contacts"),
                traitsCount: try exec.scalarInt("SELECT COUNT(*) FROM contact_traits"),
                proposalsCount: try exec.scalarInt("SELECT COUNT(*) FROM profile_change_proposals"),
                factsCount: try exec.scalarInt("SELECT COUNT(*) FROM memory_facts"),
                lessonsCount: try exec.scalarInt("SELECT COUNT(*) FROM episodic_lessons"),
                sessionsCount: try exec.scalarInt("SELECT COUNT(*) FROM chat_sessions"),
                messagesCount: try exec.scalarInt("SELECT COUNT(*) FROM chat_messages"),
                simulationsCount: try exec.scalarInt("SELECT COUNT(*) FROM simulations"),
                snapshotsCount: try exec.scalarInt("SELECT COUNT(*) FROM social_snapshots"),
                styleSamplesCount: try exec.scalarInt("SELECT COUNT(*) FROM self_style_samples"),
                mediaAssetsCount: try exec.scalarInt("SELECT COUNT(*) FROM media_assets"),
                databaseBytes: dbBytes,
                uploadsBytes: uploadsBytes
            )
        }
    }

    // MARK: - Backup Snapshot / Atomic Replace Helpers

    /// 在单个读事务内导出全部 15 张表的原始行数据（仅导出 `app_settings` 白名单键）。
    public func exportAllTablesForBackup() async throws -> [String: [[String: BackupJSONValue]]] {
        try await database.inTransaction { exec in
            var result: [String: [[String: BackupJSONValue]]] = [:]
            for table in SchemaSQL.backupTablesInOrder {
                guard let cols = SchemaSQL.tableColumns[table] else { continue }
                let colList = cols.joined(separator: ", ")
                let rows: [SQLiteRow]
                if table == "app_settings" {
                    let allowlist = SchemaSQL.backupAppSettingsAllowlist
                    let placeholders = allowlist.map { _ in "?" }.joined(separator: ", ")
                    rows = try exec.query(
                        "SELECT \(colList) FROM app_settings WHERE key IN (\(placeholders))",
                        bindings: allowlist.map { .text($0) }
                    )
                } else {
                    rows = try exec.query("SELECT \(colList) FROM \(table)")
                }

                var tableRows: [[String: BackupJSONValue]] = []
                tableRows.reserveCapacity(rows.count)
                for row in rows {
                    var dict: [String: BackupJSONValue] = [:]
                    dict.reserveCapacity(cols.count)
                    for col in cols {
                        dict[col] = BackupJSONValue.fromSQLite(row.value(col))
                    }
                    tableRows.append(dict)
                }
                result[table] = tableRows
            }
            return result
        }
    }

    /// 读取当前数据库中 15 张表计数（另附 `records` 汇总键，与 `src/lib/backup/importer.ts` 对齐）。
    public func readBackupTableCounts() async throws -> [String: Int] {
        try await database.execute { exec in
            var counts: [String: Int] = [:]
            for table in SchemaSQL.backupTablesInOrder {
                if table == "app_settings" {
                    let allowlist = SchemaSQL.backupAppSettingsAllowlist
                    let placeholders = allowlist.map { _ in "?" }.joined(separator: ", ")
                    counts[table] = try exec.scalarInt(
                        "SELECT COUNT(*) FROM app_settings WHERE key IN (\(placeholders))",
                        bindings: allowlist.map { .text($0) }
                    )
                } else {
                    counts[table] = try exec.scalarInt("SELECT COUNT(*) FROM \(table)")
                }
            }
            counts["records"] =
                (counts["chat_sessions"] ?? 0)
                + (counts["chat_messages"] ?? 0)
                + (counts["memory_facts"] ?? 0)
                + (counts["episodic_lessons"] ?? 0)
                + (counts["profile_change_proposals"] ?? 0)
                + (counts["simulations"] ?? 0)
                + (counts["social_snapshots"] ?? 0)
                + (counts["agent_conversations"] ?? 0)
                + (counts["agent_messages"] ?? 0)
            return counts
        }
    }

    /// 在单个同步事务内原子清空并恢复全部 15 张表，重建 FTS5 索引并校验外键完整性。
    public func restoreAllTablesAtomically(_ tables: [String: [[String: BackupJSONValue]]]) async throws {
        let seedJSON = try SchemaSQL.defaultSelfProfileSeedJSON()
        let seed = SchemaSQL.defaultSelfProfileSeed
        let now = Self.nowMs()

        try await database.inTransaction { exec in
            try exec.exec("PRAGMA defer_foreign_keys = ON;")

            // 1. 按反向外键依赖顺序清空
            let allowlist = SchemaSQL.backupAppSettingsAllowlist
            let settingsPlaceholders = allowlist.map { _ in "?" }.joined(separator: ", ")
            for table in SchemaSQL.backupTablesReverseOrder {
                if table == "app_settings" {
                    try exec.run(
                        "DELETE FROM app_settings WHERE key IN (\(settingsPlaceholders))",
                        bindings: allowlist.map { .text($0) }
                    )
                } else {
                    try exec.run("DELETE FROM \(table)")
                    if table == "memory_facts" {
                        try exec.exec("DELETE FROM memory_facts_fts;")
                    }
                }
            }

            // 2. 按正向拓扑顺序写入
            for table in SchemaSQL.backupTablesInOrder {
                guard let cols = SchemaSQL.tableColumns[table],
                      let rows = tables[table],
                      !rows.isEmpty else {
                    continue
                }
                let colList = cols.joined(separator: ", ")
                let placeholders = cols.map { _ in "?" }.joined(separator: ", ")
                let insertSQL = "INSERT INTO \(table) (\(colList)) VALUES (\(placeholders))"

                for row in rows {
                    if table == "app_settings" {
                        guard let key = row["key"]?.stringValue, allowlist.contains(key) else {
                            continue
                        }
                    }
                    let bindings: [SQLiteValue] = cols.map { col in
                        (row[col] ?? .null).sqliteValue
                    }
                    try exec.run(insertSQL, bindings: bindings)
                }
            }

            // 3. 确保至少存在一条 self_profiles 记录
            let selfCount = try exec.scalarInt("SELECT COUNT(*) FROM self_profiles")
            if selfCount == 0 {
                try exec.run(
                    """
                    INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, life_profile, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    bindings: [
                        .text(seed.id),
                        .text(seed.name),
                        .text(seedJSON.surfaceStyleJSON),
                        .text(seedJSON.corePersonaJSON),
                        .text(seedJSON.antiPatternsJSON),
                        .text(seedJSON.lifeProfileJSON),
                        .integer(now),
                    ]
                )
            }

            // 4. 重建 memory_facts_fts 全文索引
            try exec.exec("INSERT INTO memory_facts_fts(memory_facts_fts) VALUES('rebuild');")

            // 5. 严格校验外键完整性
            let fkViolations = try exec.query("PRAGMA foreign_key_check;")
            if !fkViolations.isEmpty {
                throw AppError.backupImportFailed("数据包存在无效的关联引用关系，已自动回滚，原数据未改动。")
            }
        }
    }

    // MARK: - Private Sync Query Helpers

    private static func fetchContactRow(id: String, exec: SQLiteExecutor) throws -> SQLiteRow? {
        try exec.queryOne(
            """
            SELECT c.*,
              (SELECT COUNT(*) FROM profile_change_proposals p WHERE p.contact_id = c.id AND p.status = 'pending') AS pending_proposals_count,
              (SELECT COUNT(*) FROM chat_sessions s WHERE s.contact_id = c.id) AS sessions_count,
              (SELECT COUNT(*) FROM contact_traits t WHERE t.contact_id = c.id AND t.status IN ('hypothesis', 'verified')) AS traits_count
            FROM contacts c
            WHERE c.id = ?
            """,
            bindings: [.text(id)]
        )
    }

    private static func listTraitsSync(
        contactId: String,
        status: TraitStatus?,
        exec: SQLiteExecutor
    ) throws -> [ContactTraitRecord] {
        let rows: [SQLiteRow]
        if let status {
            rows = try exec.query(
                """
                SELECT * FROM contact_traits
                WHERE contact_id = ? AND status = ?
                ORDER BY
                  CASE confidence WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                  updated_at DESC
                """,
                bindings: [.text(contactId), .text(status.rawValue)]
            )
        } else {
            rows = try exec.query(
                """
                SELECT * FROM contact_traits
                WHERE contact_id = ?
                ORDER BY
                  CASE status WHEN 'verified' THEN 1 WHEN 'hypothesis' THEN 2 WHEN 'contradicted' THEN 3 ELSE 4 END,
                  CASE confidence WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                  updated_at DESC
                """,
                bindings: [.text(contactId)]
            )
        }
        return rows.map(Self.mapTrait)
    }

    private static func listProposalsSync(
        contactId: String?,
        status: ProposalStatus?,
        exec: SQLiteExecutor
    ) throws -> [ProfileChangeProposalRecord] {
        var clauses: [String] = []
        var bindings: [SQLiteValue] = []
        if let contactId {
            clauses.append("contact_id = ?")
            bindings.append(.text(contactId))
        }
        if let status {
            clauses.append("status = ?")
            bindings.append(.text(status.rawValue))
        }
        let whereClause = clauses.isEmpty ? "" : "WHERE " + clauses.joined(separator: " AND ")
        let rows = try exec.query(
            "SELECT * FROM profile_change_proposals \(whereClause) ORDER BY created_at DESC",
            bindings: bindings
        )
        return try rows.map(Self.mapProposal)
    }

    private static func listMemoryFactsSync(
        contactId: String,
        includeInactive: Bool,
        exec: SQLiteExecutor
    ) throws -> [MemoryFactRecord] {
        let sql = includeInactive
            ? "SELECT * FROM memory_facts WHERE contact_id = ? ORDER BY is_active DESC, importance DESC, created_at DESC"
            : "SELECT * FROM memory_facts WHERE contact_id = ? AND is_active = 1 ORDER BY importance DESC, created_at DESC"
        let rows = try exec.query(sql, bindings: [.text(contactId)])
        return rows.map(Self.mapMemoryFact)
    }

    private static func listEpisodicLessonsSync(
        contactId: String,
        exec: SQLiteExecutor
    ) throws -> [EpisodicLessonRecord] {
        let rows = try exec.query(
            """
            SELECT * FROM episodic_lessons
            WHERE contact_id = ?
            ORDER BY polarity ASC, evidence_count DESC, created_at DESC
            """,
            bindings: [.text(contactId)]
        )
        return rows.map(Self.mapEpisodicLesson)
    }

    private static func listChatSessionsSync(
        contactId: String,
        exec: SQLiteExecutor
    ) throws -> [ChatSessionRecord] {
        let rows = try exec.query(
            """
            SELECT s.*,
              (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id) AS message_count
            FROM chat_sessions s
            WHERE s.contact_id = ?
            ORDER BY s.created_at DESC
            """,
            bindings: [.text(contactId)]
        )
        return rows.map(Self.mapChatSession)
    }

    private static func listSimulationsSync(
        contactId: String,
        limit: Int,
        exec: SQLiteExecutor
    ) throws -> [SimulationRecord] {
        let rows = try exec.query(
            """
            SELECT * FROM simulations
            WHERE contact_id = ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            bindings: [.text(contactId), .integer(Int64(limit))]
        )
        return rows.compactMap { row in
            try? Self.mapSimulation(row)
        }
    }

    private static func listSocialSnapshotsSync(
        ownerType: SocialOwnerType,
        ownerId: String,
        exec: SQLiteExecutor
    ) throws -> [SocialSnapshotRecord] {
        let rows: [SQLiteRow]
        if ownerType == .selfProfile {
            rows = try exec.query(
                """
                SELECT * FROM social_snapshots
                WHERE owner_type = 'self' AND self_profile_id = ?
                ORDER BY created_at DESC
                """,
                bindings: [.text(ownerId)]
            )
        } else {
            rows = try exec.query(
                """
                SELECT * FROM social_snapshots
                WHERE owner_type = 'contact' AND contact_id = ?
                ORDER BY created_at DESC
                """,
                bindings: [.text(ownerId)]
            )
        }
        return try rows.map(Self.mapSocialSnapshot)
    }

    // MARK: - Row Mappers

    private static func mapSelfProfile(_ row: SQLiteRow) throws -> SelfProfileRecord {
        let seed = SchemaSQL.defaultSelfProfileSeed
        let surface = decodeJSONOptional(SurfaceStyle.self, from: row.optionalString("surface_style")) ?? seed.surfaceStyle
        let core = decodeJSONOptional(CorePersona.self, from: row.optionalString("core_persona")) ?? seed.corePersona
        let anti = decodeJSONOptional([String].self, from: row.optionalString("anti_patterns")) ?? seed.antiPatterns
        let life = normalizeLifeProfile(
            decodeJSONOptional(SelfLifeProfile.self, from: row.optionalString("life_profile")) ?? .empty
        )
        return SelfProfileRecord(
            id: row.string("id", default: "default"),
            name: row.string("name", default: seed.name),
            surfaceStyle: surface,
            corePersona: core,
            antiPatterns: anti,
            lifeProfile: life,
            updatedAt: row.int64("updated_at")
        )
    }

    private static func mapStyleSample(_ row: SQLiteRow) -> StyleSampleRecord {
        StyleSampleRecord(
            id: row.string("id"),
            profileId: row.string("profile_id", default: "default"),
            scenarioTag: row.string("scenario_tag"),
            contextPrompt: row.string("context_prompt"),
            myActualReply: row.string("my_actual_reply"),
            whyItWorks: row.optionalString("why_it_works"),
            createdAt: row.int64("created_at")
        )
    }

    private static func mapContact(_ row: SQLiteRow) -> ContactRecord {
        ContactRecord(
            id: row.string("id"),
            nickname: row.string("nickname"),
            avatarAssetId: row.optionalString("avatar_asset_id"),
            relationshipStage: RelationshipStage(rawValue: row.string("relationship_stage")) ?? .initial,
            currentGoal: row.optionalString("current_goal"),
            summaryNote: row.optionalString("summary_note"),
            createdAt: row.int64("created_at"),
            updatedAt: row.int64("updated_at"),
            pendingProposalsCount: row.optionalInt("pending_proposals_count"),
            sessionsCount: row.optionalInt("sessions_count"),
            traitsCount: row.optionalInt("traits_count")
        )
    }

    private static func mapMediaAsset(_ row: SQLiteRow) -> MediaAssetRecord {
        MediaAssetRecord(
            id: row.string("id"),
            contactId: row.optionalString("contact_id"),
            assetType: MediaAssetType(rawValue: row.string("asset_type")) ?? .chatScreenshot,
            filePath: row.string("file_path"),
            sha256: row.string("sha256"),
            vlmRawJson: row.optionalString("vlm_raw_json"),
            createdAt: row.int64("created_at")
        )
    }

    private static func mapTrait(_ row: SQLiteRow) -> ContactTraitRecord {
        ContactTraitRecord(
            id: row.string("id"),
            contactId: row.string("contact_id"),
            category: TraitCategory(rawValue: row.string("category")) ?? .interest,
            traitKey: row.string("trait_key"),
            traitValue: row.string("trait_value"),
            sourceType: TraitSourceType(rawValue: row.string("source_type")) ?? .userManual,
            confidence: ConfidenceLevel(rawValue: row.string("confidence")) ?? .low,
            status: TraitStatus(rawValue: row.string("status")) ?? .hypothesis,
            evidenceRef: row.optionalString("evidence_ref"),
            supersedesTraitId: row.optionalString("supersedes_trait_id"),
            createdAt: row.int64("created_at"),
            updatedAt: row.int64("updated_at")
        )
    }

    private static func mapProposal(_ row: SQLiteRow) throws -> ProfileChangeProposalRecord {
        let payload = try decodeJSON(ProposalPayload.self, from: row.string("proposed_payload"))
        return ProfileChangeProposalRecord(
            id: row.string("id"),
            contactId: row.string("contact_id"),
            sourceSessionId: row.optionalString("source_session_id"),
            action: ProposalAction(rawValue: row.string("action")) ?? .add,
            targetTraitId: row.optionalString("target_trait_id"),
            proposedPayload: payload,
            reasoning: row.string("reasoning"),
            status: ProposalStatus(rawValue: row.string("status")) ?? .pending,
            createdAt: row.int64("created_at")
        )
    }

    private static func mapMemoryFact(_ row: SQLiteRow) -> MemoryFactRecord {
        MemoryFactRecord(
            id: row.string("id"),
            contactId: row.string("contact_id"),
            category: MemoryFactCategory(rawValue: row.string("category")) ?? .event,
            factText: row.string("fact_text"),
            importance: row.int("importance", default: 3),
            isActive: row.bool("is_active", default: true),
            sourceSessionId: row.optionalString("source_session_id"),
            createdAt: row.int64("created_at")
        )
    }

    private static func mapEpisodicLesson(_ row: SQLiteRow) -> EpisodicLessonRecord {
        EpisodicLessonRecord(
            id: row.string("id"),
            contactId: row.string("contact_id"),
            polarity: LessonPolarity(rawValue: row.string("polarity")) ?? .positive,
            scenarioTag: row.string("scenario_tag"),
            triggerAction: row.string("trigger_action"),
            targetReaction: row.string("target_reaction"),
            actionableRule: row.string("actionable_rule"),
            evidenceCount: row.int("evidence_count", default: 1),
            sourceSessionId: row.optionalString("source_session_id"),
            createdAt: row.int64("created_at")
        )
    }

    private static func mapChatSession(_ row: SQLiteRow) -> ChatSessionRecord {
        ChatSessionRecord(
            id: row.string("id"),
            contactId: row.string("contact_id"),
            source: ChatSource(rawValue: row.string("source")) ?? .textPaste,
            title: row.optionalString("title"),
            summary: row.optionalString("summary"),
            moodArc: row.optionalString("mood_arc"),
            occurredAt: row.optionalInt64("occurred_at"),
            extractionStatus: ExtractionStatus(rawValue: row.string("extraction_status")) ?? .pending,
            createdAt: row.int64("created_at"),
            messageCount: row.optionalInt("message_count")
        )
    }

    private static func mapChatMessage(_ row: SQLiteRow) -> ChatMessageRecord {
        ChatMessageRecord(
            id: row.string("id"),
            sessionId: row.string("session_id"),
            contactId: row.string("contact_id"),
            sender: ChatSender(rawValue: row.string("sender")) ?? .target,
            msgType: ChatMessageType(rawValue: row.string("msg_type")) ?? .text,
            content: row.string("content"),
            quotedContent: row.optionalString("quoted_content"),
            seqOrder: row.int("seq_order"),
            sentAtLabel: row.optionalString("sent_at_label")
        )
    }

    private static func mapSimulation(_ row: SQLiteRow) throws -> SimulationRecord {
        let output = try decodeJSON(SimulationOutput.self, from: row.string("output_json"))
        let refs = decodeJSONOptional(SimulationRetrievedRefs.self, from: row.optionalString("retrieved_refs"))
        return SimulationRecord(
            id: row.string("id"),
            contactId: row.string("contact_id"),
            mode: SimulationMode(rawValue: row.string("mode")) ?? output.mode,
            stageSnapshot: row.string("stage_snapshot"),
            userGoal: row.optionalString("user_goal"),
            inputContext: row.string("input_context"),
            retrievedRefs: refs,
            outputJson: output,
            selectedOptionIdx: row.optionalInt("selected_option_idx"),
            userFeedback: row.optionalString("user_feedback").flatMap { SimulationFeedback(rawValue: $0) },
            feedbackNote: row.optionalString("feedback_note"),
            createdAt: row.int64("created_at")
        )
    }

    private static func mapSocialSnapshot(_ row: SQLiteRow) throws -> SocialSnapshotRecord {
        let platform = SocialPlatform(rawValue: row.string("platform")) ?? .unknown
        let ownerType: SocialOwnerType = row.string("owner_type") == "self" ? .selfProfile : .contact
        let profile = decodeJSONOptional(SocialProfileInfo.self, from: row.optionalString("profile_json")) ?? SocialProfileInfo()
        var sections = decodeJSONOptional([String: SocialSectionResult].self, from: row.optionalString("sections_json")) ?? [:]
        for key in allSocialSectionKeys where sections[key.rawValue] == nil {
            let fallbackStatus: SocialSectionStatus = (key == .recommends && platform != .douyin) ? .unsupported : .skipped
            sections[key.rawValue] = SocialSectionResult(key: key, status: fallbackStatus, items: [])
        }
        let summary = decodeJSONOptional(SocialSnapshotSummary.self, from: row.optionalString("summary_json"))
        let visualInsights = decodeJSONOptional([String: CachedSocialItemVisualInsight].self, from: row.optionalString("visual_insights_json")) ?? [:]
        let archiveDigestCache = decodeJSONOptional(SocialArchiveDigestCache.self, from: row.optionalString("archive_digest_json"))

        return SocialSnapshotRecord(
            id: row.string("id"),
            ownerType: ownerType,
            contactId: row.optionalString("contact_id"),
            selfProfileId: row.optionalString("self_profile_id"),
            platform: platform,
            sourceUrl: row.string("source_url"),
            resolvedUrl: row.string("resolved_url"),
            profile: profile,
            sections: sections,
            summary: summary,
            visualInsights: visualInsights,
            archiveDigestCache: archiveDigestCache,
            screenshotAssetId: row.optionalString("screenshot_asset_id"),
            status: SocialSnapshotStatus(rawValue: row.string("status")) ?? .collected,
            createdAt: row.int64("created_at"),
            updatedAt: row.int64("updated_at")
        )
    }

    // MARK: - Normalization & Text Utilities

    private static func normalizeLifeProfile(_ profile: SelfLifeProfile) -> SelfLifeProfile {
        func normalizeList(_ items: [String], maxItems: Int, maxLen: Int) -> [String] {
            var seen = Set<String>()
            var out: [String] = []
            for raw in items {
                let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !trimmed.isEmpty else { continue }
                let clipped = trimmed.count > maxLen ? String(trimmed.prefix(maxLen - 1)) + "…" : trimmed
                let key = clipped.lowercased()
                if seen.insert(key).inserted {
                    out.append(clipped)
                    if out.count >= maxItems { break }
                }
            }
            return out
        }

        func clip(_ value: String, maxLen: Int) -> String {
            let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.count > maxLen ? String(trimmed.prefix(maxLen)) : trimmed
        }

        var sourceSummary = profile.sourceSummary
        if let rawIds = sourceSummary?.mergedSnapshotIds {
            let normalizedIds = normalizeList(rawIds, maxItems: 50, maxLen: 80)
            sourceSummary = (sourceSummary?.lastMergedAt != nil || !normalizedIds.isEmpty)
                ? SelfLifeProfileSourceSummary(lastMergedAt: sourceSummary?.lastMergedAt, mergedSnapshotIds: normalizedIds.isEmpty ? nil : normalizedIds)
                : nil
        }

        return SelfLifeProfile(
            interests: normalizeList(profile.interests, maxItems: 12, maxLen: 60),
            lifestyle: clip(profile.lifestyle, maxLen: 200),
            appearanceAndStyle: clip(profile.appearanceAndStyle, maxLen: 200),
            publicExpressionStyle: clip(profile.publicExpressionStyle, maxLen: 160),
            publicImpression: clip(profile.publicImpression, maxLen: 200),
            valueHighlights: normalizeList(profile.valueHighlights, maxItems: 8, maxLen: 80),
            selfBioSummary: clip(profile.selfBioSummary, maxLen: 120),
            sourceSummary: sourceSummary
        )
    }

    private static func isSelfProfileCustomized(
        _ profile: SelfProfileRecord,
        sampleCount: Int,
        snapshotCount: Int
    ) -> Bool {
        if sampleCount > 0 || snapshotCount > 0 { return true }
        let lp = profile.lifeProfile
        if !lp.interests.isEmpty || !lp.valueHighlights.isEmpty
            || !lp.lifestyle.isEmpty || !lp.appearanceAndStyle.isEmpty
            || !lp.publicExpressionStyle.isEmpty || !lp.publicImpression.isEmpty
            || !lp.selfBioSummary.isEmpty {
            return true
        }
        let seed = SchemaSQL.defaultSelfProfileSeed
        if profile.name.trimmingCharacters(in: .whitespacesAndNewlines) != seed.name { return true }
        if profile.surfaceStyle != seed.surfaceStyle { return true }
        if profile.corePersona != seed.corePersona { return true }
        if profile.antiPatterns != seed.antiPatterns { return true }
        return false
    }

    private static func extractCJKRuns(from text: String) -> [String] {
        var runs: [String] = []
        var current = ""
        for scalar in text.unicodeScalars {
            if (0x4E00...0x9FFF).contains(scalar.value) {
                current.unicodeScalars.append(scalar)
            } else if !current.isEmpty {
                runs.append(current)
                current = ""
            }
        }
        if !current.isEmpty {
            runs.append(current)
        }
        return runs
    }

    private static func extractLatinTokens(from text: String) -> [String] {
        var tokens: [String] = []
        var current = ""
        for scalar in text.lowercased().unicodeScalars {
            if (0x61...0x7A).contains(scalar.value) || (0x30...0x39).contains(scalar.value) {
                current.unicodeScalars.append(scalar)
            } else if !current.isEmpty {
                if current.count >= 2 {
                    tokens.append(current)
                }
                current = ""
            }
        }
        if current.count >= 2 {
            tokens.append(current)
        }
        return tokens
    }

    private static func truncate(_ raw: String, maxLen: Int) -> String {
        let collapsed = raw
            .split(whereSeparator: { $0.isWhitespace })
            .joined(separator: " ")
        guard collapsed.count > maxLen else { return collapsed }
        return String(collapsed.prefix(maxLen - 1)).trimmingCharacters(in: .whitespaces) + "…"
    }

    private static func directoryByteSize(_ url: URL) -> Int64 {
        let fm = FileManager.default
        guard let enumerator = fm.enumerator(
            at: url,
            includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey],
            options: [.skipsHiddenFiles]
        ) else {
            return 0
        }
        var total: Int64 = 0
        for case let fileURL as URL in enumerator {
            if let values = try? fileURL.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
               values.isRegularFile == true,
               let size = values.fileSize {
                total += Int64(size)
            }
        }
        return total
    }
}

private extension String {
    var nilIfEmpty: String? {
        isEmpty ? nil : self
    }
}
