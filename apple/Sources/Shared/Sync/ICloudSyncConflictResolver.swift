import Foundation

/// 冲突裁决双方候选快照。
public struct ICloudRowCandidate: Sendable {
    public let row: [String: BackupJSONValue]
    public let modifiedAt: Int64
    public let deviceId: String
    public let isDeleted: Bool

    public init(
        row: [String: BackupJSONValue],
        modifiedAt: Int64,
        deviceId: String,
        isDeleted: Bool = false
    ) {
        self.row = row
        self.modifiedAt = modifiedAt
        self.deviceId = deviceId
        self.isDeleted = isDeleted
    }
}

/// 冲突裁决结果。
public struct ICloudConflictResolution: Sendable {
    public enum Winner: Sendable, Equatable {
        case local
        case remote
        case merged
    }

    public let winner: Winner
    public let resolvedRow: [String: BackupJSONValue]?
    public let isDeleted: Bool
    public let modifiedAt: Int64
    public let deviceId: String
    /// 若为 `true`，说明本地或合并后的数据优于云端版本，需要重新推回云端。
    public let shouldPushBackToCloud: Bool

    public init(
        winner: Winner,
        resolvedRow: [String: BackupJSONValue]?,
        isDeleted: Bool,
        modifiedAt: Int64,
        deviceId: String,
        shouldPushBackToCloud: Bool
    ) {
        self.winner = winner
        self.resolvedRow = resolvedRow
        self.isDeleted = isDeleted
        self.modifiedAt = modifiedAt
        self.deviceId = deviceId
        self.shouldPushBackToCloud = shouldPushBackToCloud
    }
}

/// 同步冲突解决器：通用 LWW `(clientModifiedAt, originDeviceId)` + 4 类业务专用合并规则。
public enum ICloudSyncConflictResolver {
    // MARK: - Default Seed Detection

    /// 判断 `self_profiles` 行是否仍为未定制的默认种子（严格对齐 `ContextAssembler`）。
    public static func isDefaultSelfProfileRow(
        _ row: [String: BackupJSONValue],
        markedCustomized: Bool
    ) -> Bool {
        if markedCustomized { return false }
        let name = row["name"]?.stringValue ?? ""
        let defaultSeed = SchemaSQL.defaultSelfProfileSeed
        if !name.isEmpty && name != defaultSeed.name {
            return false
        }
        guard let surfaceJSON = row["surface_style"]?.stringValue,
              let coreJSON = row["core_persona"]?.stringValue,
              let antiJSON = row["anti_patterns"]?.stringValue,
              let surfaceData = surfaceJSON.data(using: .utf8),
              let coreData = coreJSON.data(using: .utf8),
              let antiData = antiJSON.data(using: .utf8),
              let surface = try? JSONDecoder().decode(SurfaceStyle.self, from: surfaceData),
              let core = try? JSONDecoder().decode(CorePersona.self, from: coreData),
              let anti = try? JSONDecoder().decode([String].self, from: antiData) else {
            return false
        }
        if surface != SurfaceStyle.default || core != CorePersona.default || anti != SelfProfileRecord.defaultAntiPatterns {
            return false
        }
        if let lifeJSON = row["life_profile"]?.stringValue,
           let lifeData = lifeJSON.data(using: .utf8),
           let life = try? JSONDecoder().decode(SelfLifeProfile.self, from: lifeData),
           ContextAssembler.hasSelfLifeProfileContent(life) {
            return false
        }
        return true
    }

    // MARK: - Main Entry

    public static func resolve(
        table: String,
        rowPK: String,
        local: ICloudRowCandidate,
        remote: ICloudRowCandidate,
        localSelfProfileCustomized: Bool = false,
        remoteSelfProfileCustomized: Bool = false
    ) -> ICloudConflictResolution {
        // 删除优先遵守 LWW（除 self_profiles:default 不可被误删覆写）
        if local.isDeleted || remote.isDeleted {
            if table == "self_profiles" && rowPK == "default" {
                let alive = local.isDeleted ? remote : local
                if !alive.isDeleted {
                    let sanitized = sanitizeRowIfNeeded(table: table, row: alive.row)
                    return ICloudConflictResolution(
                        winner: local.isDeleted ? .remote : .local,
                        resolvedRow: sanitized,
                        isDeleted: false,
                        modifiedAt: max(local.modifiedAt, remote.modifiedAt),
                        deviceId: alive.deviceId,
                        shouldPushBackToCloud: !local.isDeleted
                    )
                }
            }
            let localWins = isLocalNewerOrEqual(local: local, remote: remote)
            let chosen = localWins ? local : remote
            return ICloudConflictResolution(
                winner: localWins ? .local : .remote,
                resolvedRow: chosen.isDeleted ? nil : sanitizeRowIfNeeded(table: table, row: chosen.row),
                isDeleted: chosen.isDeleted,
                modifiedAt: chosen.modifiedAt,
                deviceId: chosen.deviceId,
                shouldPushBackToCloud: localWins && !sameState(local, remote)
            )
        }

        // 4 类专用合并规则
        if table == "self_profiles" && rowPK == "default" {
            return resolveSelfProfileDefault(
                local: local,
                remote: remote,
                localMarkedCustomized: localSelfProfileCustomized,
                remoteMarkedCustomized: remoteSelfProfileCustomized
            )
        }
        if table == "contacts" {
            return resolveContact(local: local, remote: remote)
        }
        if table == "app_settings" {
            return resolveAppSetting(key: rowPK, local: local, remote: remote)
        }

        // 通用 LWW (clientModifiedAt, originDeviceId)
        let localWins = isLocalNewerOrEqual(local: local, remote: remote)
        let winnerRow = sanitizeRowIfNeeded(table: table, row: (localWins ? local : remote).row)
        let chosen = localWins ? local : remote
        return ICloudConflictResolution(
            winner: localWins ? .local : .remote,
            resolvedRow: winnerRow,
            isDeleted: false,
            modifiedAt: chosen.modifiedAt,
            deviceId: chosen.deviceId,
            shouldPushBackToCloud: localWins && !sameRowContent(local.row, remote.row)
        )
    }

    public static func sanitizeRowIfNeeded(
        table: String,
        row: [String: BackupJSONValue]
    ) -> [String: BackupJSONValue] {
        // 规则 3：agent_messages 入站若遇异常 streaming 强制归档为 aborted
        if table == "agent_messages", row["status"]?.stringValue == "streaming" {
            var copy = row
            copy["status"] = .string("aborted")
            return copy
        }
        return row
    }

    // MARK: - Rule 1: self_profiles (id = 'default')

    private static func resolveSelfProfileDefault(
        local: ICloudRowCandidate,
        remote: ICloudRowCandidate,
        localMarkedCustomized: Bool,
        remoteMarkedCustomized: Bool
    ) -> ICloudConflictResolution {
        let localIsSeed = isDefaultSelfProfileRow(local.row, markedCustomized: localMarkedCustomized)
        let remoteIsSeed = isDefaultSelfProfileRow(remote.row, markedCustomized: remoteMarkedCustomized)

        // 未定制默认种子绝不覆盖已定制侧
        if localIsSeed && !remoteIsSeed {
            return ICloudConflictResolution(
                winner: .remote,
                resolvedRow: remote.row,
                isDeleted: false,
                modifiedAt: max(local.modifiedAt, remote.modifiedAt),
                deviceId: remote.deviceId,
                shouldPushBackToCloud: false
            )
        }
        if !localIsSeed && remoteIsSeed {
            return ICloudConflictResolution(
                winner: .local,
                resolvedRow: local.row,
                isDeleted: false,
                modifiedAt: max(local.modifiedAt, remote.modifiedAt),
                deviceId: local.deviceId,
                shouldPushBackToCloud: true
            )
        }

        // 双侧均已定制（或均为种子）：标量字段 LWW 且保留非空，列表字段做大小写不敏感去重并集
        let localPrimary = isLocalNewerOrEqual(local: local, remote: remote)
        let primary = localPrimary ? local : remote
        let secondary = localPrimary ? remote : local

        var merged = primary.row
        let mergedTime = max(local.modifiedAt, remote.modifiedAt)

        // name 保留非空
        merged["name"] = .string(nonEmptyScalar(primary.row["name"]?.stringValue, fallback: secondary.row["name"]?.stringValue) ?? SchemaSQL.defaultSelfProfileSeed.name)

        // surface_style 合并（catchphrases 去重并集，其余标量 LWW + 非空保留）
        if let pStyle = decode(SurfaceStyle.self, from: primary.row["surface_style"]),
           let sStyle = decode(SurfaceStyle.self, from: secondary.row["surface_style"]) {
            let combinedStyle = SurfaceStyle(
                sentenceLength: nonEmptyScalar(pStyle.sentenceLength, fallback: sStyle.sentenceLength) ?? pStyle.sentenceLength,
                punctuationHabit: nonEmptyScalar(pStyle.punctuationHabit, fallback: sStyle.punctuationHabit) ?? pStyle.punctuationHabit,
                catchphrases: mergeStringListCaseInsensitive(pStyle.catchphrases, sStyle.catchphrases),
                emojiHabit: nonEmptyScalar(pStyle.emojiHabit, fallback: sStyle.emojiHabit) ?? pStyle.emojiHabit,
                chunkingHabit: nonEmptyScalar(pStyle.chunkingHabit, fallback: sStyle.chunkingHabit) ?? pStyle.chunkingHabit
            )
            if let encoded = encodeJSONString(combinedStyle) {
                merged["surface_style"] = .string(encoded)
            }
        }

        // core_persona 合并（标量 LWW + 非空保留）
        if let pCore = decode(CorePersona.self, from: primary.row["core_persona"]),
           let sCore = decode(CorePersona.self, from: secondary.row["core_persona"]) {
            let combinedCore = CorePersona(
                humorStyle: nonEmptyScalar(pCore.humorStyle, fallback: sCore.humorStyle) ?? pCore.humorStyle,
                expressionBoundary: nonEmptyScalar(pCore.expressionBoundary, fallback: sCore.expressionBoundary) ?? pCore.expressionBoundary,
                socialVibe: nonEmptyScalar(pCore.socialVibe, fallback: sCore.socialVibe) ?? pCore.socialVibe
            )
            if let encoded = encodeJSONString(combinedCore) {
                merged["core_persona"] = .string(encoded)
            }
        }

        // anti_patterns 去重并集
        if let pAnti = decode([String].self, from: primary.row["anti_patterns"]),
           let sAnti = decode([String].self, from: secondary.row["anti_patterns"]) {
            let combinedAnti = mergeStringListCaseInsensitive(pAnti, sAnti)
            if let encoded = encodeJSONString(combinedAnti) {
                merged["anti_patterns"] = .string(encoded)
            }
        }

        // life_profile 合并（interests、valueHighlights、mergedSnapshotIds 并集；标量 LWW + 非空保留）
        let pLife = decode(SelfLifeProfile.self, from: primary.row["life_profile"]) ?? .empty
        let sLife = decode(SelfLifeProfile.self, from: secondary.row["life_profile"]) ?? .empty
        let pIds = pLife.sourceSummary?.mergedSnapshotIds ?? []
        let sIds = sLife.sourceSummary?.mergedSnapshotIds ?? []
        let mergedIds = Array(mergeStringListCaseInsensitive(pIds, sIds).suffix(50))
        let lastMergedAt: Int64? = {
            switch (pLife.sourceSummary?.lastMergedAt, sLife.sourceSummary?.lastMergedAt) {
            case (let a?, let b?): return max(a, b)
            case (let a?, nil): return a
            case (nil, let b?): return b
            case (nil, nil): return nil
            }
        }()
        let combinedLife = SelfLifeProfile(
            interests: mergeStringListCaseInsensitive(pLife.interests, sLife.interests),
            lifestyle: nonEmptyScalar(pLife.lifestyle, fallback: sLife.lifestyle) ?? "",
            appearanceAndStyle: nonEmptyScalar(pLife.appearanceAndStyle, fallback: sLife.appearanceAndStyle) ?? "",
            publicExpressionStyle: nonEmptyScalar(pLife.publicExpressionStyle, fallback: sLife.publicExpressionStyle) ?? "",
            publicImpression: nonEmptyScalar(pLife.publicImpression, fallback: sLife.publicImpression) ?? "",
            valueHighlights: mergeStringListCaseInsensitive(pLife.valueHighlights, sLife.valueHighlights),
            selfBioSummary: nonEmptyScalar(pLife.selfBioSummary, fallback: sLife.selfBioSummary) ?? "",
            sourceSummary: (lastMergedAt != nil || !mergedIds.isEmpty)
                ? SelfLifeProfileSourceSummary(lastMergedAt: lastMergedAt, mergedSnapshotIds: mergedIds)
                : nil
        )
        if let encoded = encodeJSONString(combinedLife) {
            merged["life_profile"] = .string(encoded)
        }

        merged["updated_at"] = .int(mergedTime)

        let changedFromRemote = !sameRowContent(merged, remote.row)
        return ICloudConflictResolution(
            winner: .merged,
            resolvedRow: merged,
            isDeleted: false,
            modifiedAt: mergedTime,
            deviceId: primary.deviceId,
            shouldPushBackToCloud: changedFromRemote
        )
    }

    // MARK: - Rule 2: contacts

    private static func resolveContact(
        local: ICloudRowCandidate,
        remote: ICloudRowCandidate
    ) -> ICloudConflictResolution {
        let localSemantic = ICloudRecordCodec.contactsSemanticHash(for: local.row)
        let remoteSemantic = ICloudRecordCodec.contactsSemanticHash(for: remote.row)

        let localUpdated = int64Value(local.row["updated_at"]) ?? local.modifiedAt
        let remoteUpdated = int64Value(remote.row["updated_at"]) ?? remote.modifiedAt
        let maxUpdated = max(localUpdated, remoteUpdated)

        if localSemantic == remoteSemantic {
            var merged = remote.row
            merged["updated_at"] = .int(maxUpdated)
            return ICloudConflictResolution(
                winner: .merged,
                resolvedRow: merged,
                isDeleted: false,
                modifiedAt: max(local.modifiedAt, remote.modifiedAt),
                deviceId: isLocalNewerOrEqual(local: local, remote: remote) ? local.deviceId : remote.deviceId,
                shouldPushBackToCloud: false
            )
        }

        // 实质字段碰撞：按 LWW 选主侧，同时保留另一侧的非空 current_goal / summary_note / avatar_asset_id
        let localPrimary = isLocalNewerOrEqual(local: local, remote: remote)
        let primary = localPrimary ? local : remote
        let secondary = localPrimary ? remote : local

        var merged = primary.row
        for field in ["current_goal", "summary_note", "avatar_asset_id"] {
            if let value = nonEmptyScalar(primary.row[field]?.stringValue, fallback: secondary.row[field]?.stringValue) {
                merged[field] = .string(value)
            }
        }
        merged["nickname"] = .string(nonEmptyScalar(primary.row["nickname"]?.stringValue, fallback: secondary.row["nickname"]?.stringValue) ?? "")
        merged["updated_at"] = .int(maxUpdated)

        let shouldPush = !sameRowContent(merged, remote.row)
        return ICloudConflictResolution(
            winner: .merged,
            resolvedRow: merged,
            isDeleted: false,
            modifiedAt: max(local.modifiedAt, remote.modifiedAt),
            deviceId: primary.deviceId,
            shouldPushBackToCloud: shouldPush
        )
    }

    // MARK: - Rule 4: app_settings

    private static func resolveAppSetting(
        key: String,
        local: ICloudRowCandidate,
        remote: ICloudRowCandidate
    ) -> ICloudConflictResolution {
        if key == "self_profile_customized" {
            let localTrue = isTruthySetting(local.row["value_json"]?.stringValue)
            let remoteTrue = isTruthySetting(remote.row["value_json"]?.stringValue)
            let mergedTime = max(local.modifiedAt, remote.modifiedAt)
            if localTrue || remoteTrue {
                var row = localTrue ? local.row : remote.row
                row["key"] = .string(key)
                row["value_json"] = .string("true")
                row["updated_at"] = .int(mergedTime)
                return ICloudConflictResolution(
                    winner: .merged,
                    resolvedRow: row,
                    isDeleted: false,
                    modifiedAt: mergedTime,
                    deviceId: localTrue ? local.deviceId : remote.deviceId,
                    shouldPushBackToCloud: localTrue && !remoteTrue
                )
            }
        }

        // social_media_analysis 及其他白名单键按 LWW
        let localWins = isLocalNewerOrEqual(local: local, remote: remote)
        let chosen = localWins ? local : remote
        return ICloudConflictResolution(
            winner: localWins ? .local : .remote,
            resolvedRow: chosen.row,
            isDeleted: false,
            modifiedAt: chosen.modifiedAt,
            deviceId: chosen.deviceId,
            shouldPushBackToCloud: localWins && !sameRowContent(local.row, remote.row)
        )
    }

    // MARK: - Helpers

    private static func isLocalNewerOrEqual(local: ICloudRowCandidate, remote: ICloudRowCandidate) -> Bool {
        if local.modifiedAt != remote.modifiedAt {
            return local.modifiedAt > remote.modifiedAt
        }
        return local.deviceId >= remote.deviceId
    }

    private static func sameState(_ lhs: ICloudRowCandidate, _ rhs: ICloudRowCandidate) -> Bool {
        if lhs.isDeleted != rhs.isDeleted { return false }
        if lhs.isDeleted { return true }
        return sameRowContent(lhs.row, rhs.row)
    }

    private static func sameRowContent(
        _ lhs: [String: BackupJSONValue],
        _ rhs: [String: BackupJSONValue]
    ) -> Bool {
        lhs == rhs
    }

    private static func nonEmptyScalar(_ primary: String?, fallback: String?) -> String? {
        if let p = primary?.trimmingCharacters(in: .whitespacesAndNewlines), !p.isEmpty {
            return p
        }
        if let f = fallback?.trimmingCharacters(in: .whitespacesAndNewlines), !f.isEmpty {
            return f
        }
        return nil
    }

    private static func mergeStringListCaseInsensitive(_ primary: [String], _ secondary: [String]) -> [String] {
        var result: [String] = []
        var seen = Set<String>()
        for raw in primary + secondary {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { continue }
            let key = trimmed.lowercased()
            if seen.insert(key).inserted {
                result.append(trimmed)
            }
        }
        return result
    }

    private static func isTruthySetting(_ raw: String?) -> Bool {
        guard let raw else { return false }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return trimmed == "true" || trimmed == "\"true\"" || trimmed == "1"
    }

    private static func int64Value(_ value: BackupJSONValue?) -> Int64? {
        guard let value else { return nil }
        switch value {
        case .int(let v): return v
        case .double(let d): return Int64(d)
        case .string(let s): return Int64(s)
        case .null, .bool: return nil
        }
    }

    private static func decode<T: Decodable>(_ type: T.Type, from value: BackupJSONValue?) -> T? {
        guard let str = value?.stringValue,
              let data = str.data(using: .utf8) else {
            return nil
        }
        return try? JSONDecoder().decode(type, from: data)
    }

    private static func encodeJSONString<T: Encodable>(_ value: T) -> String? {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        guard let data = try? encoder.encode(value) else { return nil }
        return String(data: data, encoding: .utf8)
    }
}
