import Foundation

/// 已解析的运行时 AI 调用凭证（内部使用，不序列化到磁盘）。
public struct ResolvedAIClientConfig: Sendable {
    public let apiKey: String
    public let baseURL: String
    public let model: String

    public init(apiKey: String, baseURL: String, model: String) {
        self.apiKey = apiKey
        self.baseURL = baseURL
        self.model = model
    }
}

/// 本地 AI 配置、社媒深挖策略与外观偏好的持久化存储。
/// 配置保存在 `AppPaths.configFileURL`，若注入 `DatabaseRepositoryProtocol` 则同步写入 `app_settings`。
public final class LocalAIConfigStore: AIConfigStoreProtocol, Sendable {
    private struct PersistedConfigFile: Codable, Sendable {
        var configSchemaVersion: Int = 1
        var ai: AIConfiguration
        var socialDeepDive: SocialDeepDivePolicy
        var theme: ThemePreference

        enum CodingKeys: String, CodingKey {
            case configSchemaVersion
            case ai
            case socialDeepDive
            case theme
        }

        init(
            configSchemaVersion: Int = LocalAIConfigStore.currentConfigSchemaVersion,
            ai: AIConfiguration,
            socialDeepDive: SocialDeepDivePolicy,
            theme: ThemePreference
        ) {
            self.configSchemaVersion = configSchemaVersion
            self.ai = ai
            self.socialDeepDive = socialDeepDive
            self.theme = theme
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            self.configSchemaVersion = try container.decodeIfPresent(Int.self, forKey: .configSchemaVersion) ?? 1
            self.ai = try container.decodeIfPresent(AIConfiguration.self, forKey: .ai) ?? .default
            self.socialDeepDive = try container.decodeIfPresent(SocialDeepDivePolicy.self, forKey: .socialDeepDive) ?? .default
            self.theme = try container.decodeIfPresent(ThemePreference.self, forKey: .theme) ?? .system
        }

        static let `default` = PersistedConfigFile(
            configSchemaVersion: LocalAIConfigStore.currentConfigSchemaVersion,
            ai: .default,
            socialDeepDive: .default,
            theme: .system
        )
    }

    public static let currentConfigSchemaVersion = 2
    public static let legacyDefaultModels: Set<String> = ["deepseek-chat", "deepseek-reasoner"]
    public static let defaultBaseURL = "https://api.deepseek.com"
    public static let defaultChatModel = "deepseek-flash"
    public static let defaultReasonerModel = "deepseek-flash"
    public static let defaultVisionModel = "deepseek-flash"

    private static let aiSettingKey = "ai_configuration"
    private static let deepDiveSettingKey = "social_media_analysis"
    private static let themeSettingKey = "theme_preference"

    private let appPaths: AppPaths
    private let secretStore: any SecretStoreProtocol
    private let repository: (any DatabaseRepositoryProtocol)?
    private let lock = NSLock()
    private var inMemoryComplianceConsent: ComplianceConsentRecord = .empty

    public init(
        appPaths: AppPaths = .default,
        secretStore: any SecretStoreProtocol,
        repository: (any DatabaseRepositoryProtocol)? = nil
    ) {
        self.appPaths = appPaths
        self.secretStore = secretStore
        self.repository = repository
    }

    // MARK: - Same-Origin & Compliance Origin Utilities

    /// 判断两个 URL 是否同源（scheme + host + effective port 完全一致）。
    public static func isSameOriginURL(_ urlA: String, _ urlB: String) -> Bool {
        guard let originA = canonicalOrigin(for: urlA),
              let originB = canonicalOrigin(for: urlB) else {
            return false
        }
        return originA == originB
    }

    /// 归一化 URL 的 Origin：
    /// - 仅允许 `http` / `https`
    /// - 拒绝包含 user / password 的 URL
    /// - `scheme` 与 `host` 小写，IPv6 字面量加方括号
    /// - 省略默认端口（`https:443` / `http:80`），保留非默认端口
    public static func canonicalOrigin(for rawURL: String) -> String? {
        let trimmed = rawURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let components = URLComponents(string: trimmed),
              components.user == nil,
              components.password == nil,
              let scheme = components.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let rawHost = components.host?.lowercased(),
              !rawHost.isEmpty else {
            return nil
        }

        let formattedHost: String
        if rawHost.contains(":") && !(rawHost.hasPrefix("[") && rawHost.hasSuffix("]")) {
            formattedHost = "[\(rawHost)]"
        } else {
            formattedHost = rawHost
        }

        let defaultPort = scheme == "https" ? 443 : 80
        if let port = components.port, port != defaultPort {
            return "\(scheme)://\(formattedHost):\(port)"
        }
        return "\(scheme)://\(formattedHost)"
    }

    public static func isOfficialDeepSeekBaseURL(_ rawURL: String) -> Bool {
        let trimmed = rawURL.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return true }
        return isSameOriginURL(trimmed, defaultBaseURL)
    }

    /// 判断主机名是否属于本机或局域网私网地址。
    public static func isLocalOrLANHost(_ rawHost: String) -> Bool {
        var host = rawHost.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if host.hasPrefix("[") && host.hasSuffix("]") {
            host = String(host.dropFirst().dropLast())
        }
        guard !host.isEmpty else { return false }

        if host == "localhost" || host == "127.0.0.1" || host == "::1"
            || host.hasSuffix(".local") || host.hasSuffix(".localhost") {
            return true
        }

        // IPv6 私有/链路本地地址（ULA fc00::/7 与 link-local fe80::/10）
        if host.contains(":") {
            if host.hasPrefix("fc") || host.hasPrefix("fd") || host.hasPrefix("fe80:") {
                return true
            }
            return false
        }

        // IPv4 私有网段
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        if parts.count == 4 {
            let octets = parts.compactMap { Int($0) }
            if octets.count == 4, octets.allSatisfy({ (0...255).contains($0) }) {
                let (a, b) = (octets[0], octets[1])
                if a == 10 || a == 127 { return true }
                if a == 192 && b == 168 { return true }
                if a == 169 && b == 254 { return true }
                if a == 172 && (16...31).contains(b) { return true }
            }
        }
        return false
    }

    public static func makeEndpointInfo(
        origin rawOrigin: String,
        roles: [AIConsentEndpointRole],
        models: [String]
    ) -> AIConsentEndpointInfo {
        let normalized = canonicalOrigin(for: rawOrigin) ?? rawOrigin.trimmingCharacters(in: .whitespacesAndNewlines)
        let officialOrigin = canonicalOrigin(for: defaultBaseURL) ?? defaultBaseURL
        let isDefaultOfficial = normalized == officialOrigin
        let host = URLComponents(string: normalized)?.host?.lowercased()
        let isLocalOrLan = !isDefaultOfficial && (host.map(isLocalOrLANHost) ?? false)
        let providerLabel: String
        if isDefaultOfficial {
            providerLabel = "DeepSeek 官方"
        } else if isLocalOrLan {
            providerLabel = "本机/局域网自建服务"
        } else {
            providerLabel = "自定义第三方服务"
        }
        let crossBorderRisk = !isDefaultOfficial && !isLocalOrLan
        return AIConsentEndpointInfo(
            origin: normalized,
            roles: roles,
            models: models,
            providerLabel: providerLabel,
            isDefaultOfficial: isDefaultOfficial,
            isLocalOrLan: isLocalOrLan,
            crossBorderRisk: crossBorderRisk
        )
    }

    // MARK: - AIConfigStoreProtocol

    public func loadConfiguration() async throws -> AIConfiguration {
        if let fileConfig = withLock({ loadPersistedFileOrNil() }) {
            let (migrated, didMigrate) = Self.migrateIfNeeded(fileConfig)
            let normalized = Self.normalized(migrated.ai)
            if didMigrate {
                var updated = migrated
                updated.ai = normalized
                updated.configSchemaVersion = Self.currentConfigSchemaVersion
                try? withLock { try savePersistedFile(updated) }
                if let repo = repository, let json = encodeJSONString(normalized) {
                    try? await repo.saveAppSetting(key: Self.aiSettingKey, valueJSON: json)
                }
            }
            return normalized
        }
        if let repo = repository,
           let json = try? await repo.fetchAppSetting(key: Self.aiSettingKey),
           let data = json.data(using: .utf8),
           let decoded = try? JSONDecoder().decode(AIConfiguration.self, from: data) {
            let legacyFile = PersistedConfigFile(
                configSchemaVersion: 1,
                ai: decoded,
                socialDeepDive: .default,
                theme: .system
            )
            let (migrated, _) = Self.migrateIfNeeded(legacyFile)
            let normalized = Self.normalized(migrated.ai)
            try? withLock {
                var file = loadPersistedFileOrDefault()
                file.configSchemaVersion = Self.currentConfigSchemaVersion
                file.ai = normalized
                try savePersistedFile(file)
            }
            return normalized
        }
        return .default
    }

    public func saveConfiguration(_ config: AIConfiguration) async throws {
        let normalized = Self.normalized(config)
        try withLock {
            var file = loadPersistedFileOrDefault()
            file.configSchemaVersion = Self.currentConfigSchemaVersion
            file.ai = normalized
            try savePersistedFile(file)
        }
        if let repo = repository,
           let json = encodeJSONString(normalized) {
            try? await repo.saveAppSetting(key: Self.aiSettingKey, valueJSON: json)
        }
    }

    public func computeRuntimeStatus() async throws -> AIRuntimeStatus {
        let config = try await loadConfiguration()
        let dsKey = Self.sanitizedSecret(try await secretStore.readSecret(for: .deepseekApiKey))
        let visionKey = Self.sanitizedSecret(try await secretStore.readSecret(for: .visionApiKey))

        let hasDsKey = dsKey != nil
        let effectiveBaseURL = config.baseURL.isEmpty ? Self.defaultBaseURL : config.baseURL
        let effectiveChatModel = config.chatModel.isEmpty ? Self.defaultChatModel : config.chatModel
        let effectiveReasonerModel = effectiveChatModel

        let trimmedVisionBaseURL = config.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveVisionBaseURL = trimmedVisionBaseURL.isEmpty ? effectiveBaseURL : trimmedVisionBaseURL
        let trimmedVisionModel = config.visionModel.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveVisionModel: String
        if !trimmedVisionModel.isEmpty {
            effectiveVisionModel = trimmedVisionModel
        } else if Self.isSameOriginURL(effectiveVisionBaseURL, Self.defaultBaseURL) {
            effectiveVisionModel = Self.defaultVisionModel
        } else {
            effectiveVisionModel = effectiveChatModel
        }

        // 严格同源隔离：仅当 visionBaseURL 为空或与 baseURL 同源（scheme + host + port 一致）时才允许复用 DEEPSEEK_API_KEY
        let sameOriginFallback = trimmedVisionBaseURL.isEmpty
            || Self.isSameOriginURL(trimmedVisionBaseURL, effectiveBaseURL)

        let visionConfigured = config.visionEnabled && (
            visionKey != nil || (sameOriginFallback && hasDsKey)
        )

        return AIRuntimeStatus(
            deepseekConfigured: hasDsKey,
            visionConfigured: visionConfigured,
            sameOriginVisionFallback: sameOriginFallback,
            effectiveBaseURL: effectiveBaseURL,
            chatModel: effectiveChatModel,
            reasonerModel: effectiveReasonerModel,
            effectiveVisionBaseURL: effectiveVisionBaseURL,
            effectiveVisionModel: effectiveVisionModel
        )
    }

    public func loadDeepDivePolicy() async throws -> SocialDeepDivePolicy {
        if let repo = repository,
           let json = try? await repo.fetchAppSetting(key: Self.deepDiveSettingKey),
           let data = json.data(using: .utf8),
           let decoded = try? JSONDecoder().decode(SocialDeepDivePolicy.self, from: data) {
            return Self.clamped(decoded)
        }
        if let fileConfig = withLock({ loadPersistedFileOrNil() }) {
            return Self.clamped(fileConfig.socialDeepDive)
        }
        return .default
    }

    public func saveDeepDivePolicy(_ policy: SocialDeepDivePolicy) async throws {
        let clamped = Self.clamped(policy)
        try withLock {
            var file = loadPersistedFileOrDefault()
            file.socialDeepDive = clamped
            try savePersistedFile(file)
        }
        if let repo = repository,
           let json = encodeJSONString(clamped) {
            try? await repo.saveAppSetting(key: Self.deepDiveSettingKey, valueJSON: json)
        }
    }

    /// 仅将社媒深挖策略同步写入 `config.json`（不回写 SQLite，防止触发 iCloud 同步回声）。
    public func syncDeepDivePolicyFileOnly(_ policy: SocialDeepDivePolicy) throws {
        let clamped = Self.clamped(policy)
        try withLock {
            var file = loadPersistedFileOrDefault()
            file.socialDeepDive = clamped
            try savePersistedFile(file)
        }
    }

    public func loadThemePreference() async throws -> ThemePreference {
        if let fileConfig = withLock({ loadPersistedFileOrNil() }) {
            return fileConfig.theme
        }
        if let repo = repository,
           let json = try? await repo.fetchAppSetting(key: Self.themeSettingKey),
           let data = json.data(using: .utf8),
           let decoded = try? JSONDecoder().decode(ThemePreference.self, from: data) {
            return decoded
        }
        return .system
    }

    public func saveThemePreference(_ preference: ThemePreference) async throws {
        try withLock {
            var file = loadPersistedFileOrDefault()
            file.theme = preference
            try savePersistedFile(file)
        }
        if let repo = repository,
           let json = encodeJSONString(preference) {
            try? await repo.saveAppSetting(key: Self.themeSettingKey, valueJSON: json)
        }
    }

    // MARK: - Compliance Consent Persistence (SQLite app_settings only)

    public func loadComplianceConsent() async throws -> ComplianceConsentRecord {
        guard let repo = repository else {
            return withLock { inMemoryComplianceConsent }
        }
        guard let json = try await repo.fetchAppSetting(key: ComplianceConstants.settingsKey),
              let data = json.data(using: .utf8),
              !data.isEmpty else {
            return .empty
        }
        return (try? JSONDecoder().decode(ComplianceConsentRecord.self, from: data)) ?? .empty
    }

    public func saveComplianceConsent(_ record: ComplianceConsentRecord) async throws {
        var mutable = record
        if mutable.updatedAt <= 0 {
            mutable.updatedAt = .nowUnixMilliseconds()
        }
        guard let repo = repository else {
            withLock { inMemoryComplianceConsent = mutable }
            return
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let data = try encoder.encode(mutable)
        guard let json = String(data: data, encoding: .utf8) else {
            throw AppError.databaseError("合规授权记录序列化失败")
        }
        try await repo.saveAppSetting(key: ComplianceConstants.settingsKey, valueJSON: json)
    }

    public func resolveAIConsentEndpoints(targets: [ConnectionTestTarget]) async -> [AIConsentEndpointInfo] {
        let targetList = targets.isEmpty ? [.chat] : targets
        let config = (try? await loadConfiguration()) ?? .default

        let effectiveChatBaseURL = config.baseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.defaultBaseURL
            : config.baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveChatModel = config.chatModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? Self.defaultChatModel
            : config.chatModel.trimmingCharacters(in: .whitespacesAndNewlines)

        let trimmedVisionBaseURL = config.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveVisionBaseURL = trimmedVisionBaseURL.isEmpty ? effectiveChatBaseURL : trimmedVisionBaseURL
        let trimmedVisionModel = config.visionModel.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveVisionModel: String
        if !trimmedVisionModel.isEmpty {
            effectiveVisionModel = trimmedVisionModel
        } else if Self.isSameOriginURL(effectiveVisionBaseURL, Self.defaultBaseURL) {
            effectiveVisionModel = Self.defaultVisionModel
        } else {
            effectiveVisionModel = effectiveChatModel
        }

        var orderedOrigins: [String] = []
        var rolesByOrigin: [String: [AIConsentEndpointRole]] = [:]
        var modelsByOrigin: [String: [String]] = [:]

        func appendEntry(rawURL: String, role: AIConsentEndpointRole, model: String) {
            let origin = Self.canonicalOrigin(for: rawURL) ?? rawURL.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !origin.isEmpty else { return }
            if !orderedOrigins.contains(origin) {
                orderedOrigins.append(origin)
            }
            var roles = rolesByOrigin[origin] ?? []
            if !roles.contains(role) {
                roles.append(role)
            }
            rolesByOrigin[origin] = roles

            var models = modelsByOrigin[origin] ?? []
            let cleanModel = model.trimmingCharacters(in: .whitespacesAndNewlines)
            if !cleanModel.isEmpty && !models.contains(cleanModel) {
                models.append(cleanModel)
            }
            modelsByOrigin[origin] = models
        }

        for target in targetList {
            switch target {
            case .chat:
                appendEntry(rawURL: effectiveChatBaseURL, role: .chat, model: effectiveChatModel)
            case .vision:
                appendEntry(rawURL: effectiveVisionBaseURL, role: .vision, model: effectiveVisionModel)
            }
        }

        return orderedOrigins.map { origin in
            Self.makeEndpointInfo(
                origin: origin,
                roles: rolesByOrigin[origin] ?? [],
                models: modelsByOrigin[origin] ?? []
            )
        }
    }

    public func assertPrivacyPolicyAccepted() async throws {
        let consent = try await loadComplianceConsent()
        guard consent.isPrivacyPolicyAccepted else {
            throw AppError.privacyPolicyRequired(requiredVersion: ComplianceConstants.currentPrivacyPolicyVersion)
        }
    }

    public func assertAIConsentAllowed(purpose: AIRequestPurpose, origins: [String]) async throws {
        try await assertPrivacyPolicyAccepted()
        if purpose == .connectivityProbe {
            return
        }

        var normalizedOrigins: [String] = []
        for raw in origins {
            guard let origin = Self.canonicalOrigin(for: raw) else {
                throw AppError.invalidInput("AI 接口地址格式无效：\(raw)")
            }
            if !normalizedOrigins.contains(origin) {
                normalizedOrigins.append(origin)
            }
        }

        let configuredEndpoints = await resolveAIConsentEndpoints(targets: [.chat, .vision])
        let configuredByOrigin = Dictionary(uniqueKeysWithValues: configuredEndpoints.map { ($0.origin, $0) })
        let fallbackEndpoints = normalizedOrigins.map { origin in
            configuredByOrigin[origin] ?? Self.makeEndpointInfo(origin: origin, roles: [.chat], models: [])
        }
        try await verifyAIConsentRecord(origins: normalizedOrigins, endpoints: fallbackEndpoints)
    }

    public func assertAIConsentAllowed(targets: [ConnectionTestTarget]) async throws {
        try await assertPrivacyPolicyAccepted()
        let endpoints = await resolveAIConsentEndpoints(targets: targets)
        let origins = endpoints.map(\.origin)
        try await verifyAIConsentRecord(origins: origins, endpoints: endpoints)
    }

    private func verifyAIConsentRecord(
        origins normalizedOrigins: [String],
        endpoints: [AIConsentEndpointInfo]
    ) async throws {
        guard !normalizedOrigins.isEmpty else { return }
        let consent = try await loadComplianceConsent()

        if let revokedAt = consent.aiConsentRevokedAt {
            let grantedAt = consent.aiConsentGrantedAt ?? 0
            if consent.aiConsentGrantedAt == nil || revokedAt >= grantedAt {
                throw AppError.aiConsentRequired(
                    reason: .revoked,
                    missingOrigins: normalizedOrigins,
                    endpoints: endpoints
                )
            }
        }

        guard consent.aiConsentGrantedAt != nil else {
            throw AppError.aiConsentRequired(
                reason: .neverGranted,
                missingOrigins: normalizedOrigins,
                endpoints: endpoints
            )
        }

        guard let consentVersion = consent.aiConsentVersion,
              consentVersion >= ComplianceConstants.currentAIConsentVersion else {
            throw AppError.aiConsentRequired(
                reason: .versionOutdated,
                missingOrigins: normalizedOrigins,
                endpoints: endpoints
            )
        }

        let consentedSet = Set(consent.aiConsentedOrigins.compactMap { Self.canonicalOrigin(for: $0) })
        let missingOrigins = normalizedOrigins.filter { !consentedSet.contains($0) }
        if !missingOrigins.isEmpty {
            let missingEndpoints = endpoints.filter { missingOrigins.contains($0.origin) }
            throw AppError.aiConsentRequired(
                reason: .newOrigin,
                missingOrigins: missingOrigins,
                endpoints: missingEndpoints.isEmpty ? endpoints : missingEndpoints
            )
        }
    }

    // MARK: - Runtime Credential Resolution

    /// 解析主对话 / 推理 / 视觉请求的实际调用配置，并强制执行同源密钥隔离。
    public func resolveClientConfig(
        target: ConnectionTestTarget,
        useReasoner: Bool = false
    ) async throws -> ResolvedAIClientConfig {
        let config = try await loadConfiguration()
        let status = try await computeRuntimeStatus()
        let dsKey = Self.sanitizedSecret(try await secretStore.readSecret(for: .deepseekApiKey))
        let visionKey = Self.sanitizedSecret(try await secretStore.readSecret(for: .visionApiKey))

        if target == .chat {
            guard let dsKey else {
                throw AppError.aiNotConfigured(
                    "还没连上 AI，请先前往「设置 → AI 连接」填写 API Key，保存后即可使用。"
                )
            }
            return ResolvedAIClientConfig(
                apiKey: dsKey,
                baseURL: status.effectiveBaseURL,
                model: status.chatModel
            )
        }

        // target == .vision
        guard config.visionEnabled else {
            throw AppError.visionNotConfigured(
                "当前已关闭看图能力，请前往「设置 → AI 连接」开启后再试，或改贴文字。"
            )
        }

        let effectiveKey: String?
        if let visionKey {
            effectiveKey = visionKey
        } else if status.sameOriginVisionFallback {
            effectiveKey = dsKey
        } else {
            throw AppError.visionNotConfigured(
                "看图服务和主服务地址不同源。为保护你的 API Key 安全，请在「设置 → AI 连接」中单独填写看图 API Key，或改贴文字。"
            )
        }

        guard let effectiveKey else {
            throw AppError.visionNotConfigured(
                "还不能直接读截图，请先前往「设置 → AI 连接」配置可用的看图服务或 API Key，或改贴文字。"
            )
        }

        return ResolvedAIClientConfig(
            apiKey: effectiveKey,
            baseURL: status.effectiveVisionBaseURL,
            model: status.effectiveVisionModel
        )
    }

    // MARK: - Helpers

    private static func sanitizedSecret(_ raw: String?) -> String? {
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              !trimmed.isEmpty,
              trimmed != KeychainSecretStore.placeholderKey else {
            return nil
        }
        return trimmed
    }

    private static func migrateIfNeeded(_ file: PersistedConfigFile) -> (PersistedConfigFile, Bool) {
        guard file.configSchemaVersion < currentConfigSchemaVersion else {
            return (file, false)
        }
        var copy = file
        if copy.ai.providerPreset == .deepseek && isOfficialDeepSeekBaseURL(copy.ai.baseURL) {
            let trimmedChat = copy.ai.chatModel.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmedChat.isEmpty || legacyDefaultModels.contains(trimmedChat.lowercased()) {
                copy.ai.chatModel = defaultChatModel
            } else {
                copy.ai.chatModel = trimmedChat
            }
            copy.ai.reasonerModel = copy.ai.chatModel
        }
        copy.configSchemaVersion = currentConfigSchemaVersion
        return (copy, true)
    }

    private static func normalized(_ config: AIConfiguration) -> AIConfiguration {
        var copy = config
        copy.baseURL = config.baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        if copy.baseURL.isEmpty {
            copy.baseURL = defaultBaseURL
        }
        copy.chatModel = config.chatModel.trimmingCharacters(in: .whitespacesAndNewlines)
        if copy.chatModel.isEmpty {
            copy.chatModel = defaultChatModel
        }
        // 统一路由：reasonerModel 始终镜像 chatModel，保留字段以维持向后兼容
        copy.reasonerModel = copy.chatModel
        copy.visionBaseURL = config.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        copy.visionModel = config.visionModel.trimmingCharacters(in: .whitespacesAndNewlines)
        copy.deepDiveImageLimit = max(0, min(20, config.deepDiveImageLimit))
        return copy
    }

    private static func clamped(_ policy: SocialDeepDivePolicy) -> SocialDeepDivePolicy {
        var copy = policy
        copy.maxItemsPerSnapshot = max(0, min(20, policy.maxItemsPerSnapshot))
        copy.maxImagesPerItem = max(1, min(6, policy.maxImagesPerItem))
        copy.maxFramesPerVideo = max(1, min(6, policy.maxFramesPerVideo))
        return copy
    }

    private func loadPersistedFileOrNil() -> PersistedConfigFile? {
        let url = appPaths.configFileURL
        guard FileManager.default.fileExists(atPath: url.path) else {
            return nil
        }
        guard let data = try? Data(contentsOf: url), !data.isEmpty else {
            return nil
        }
        return try? JSONDecoder().decode(PersistedConfigFile.self, from: data)
    }

    private func loadPersistedFileOrDefault() -> PersistedConfigFile {
        loadPersistedFileOrNil() ?? .default
    }

    private func savePersistedFile(_ file: PersistedConfigFile) throws {
        do {
            try appPaths.ensureDirectories()
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let data = try encoder.encode(file)
            try data.write(to: appPaths.configFileURL, options: [.atomic])

            var mutableURL = appPaths.configFileURL
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? mutableURL.setResourceValues(values)
        } catch {
            throw AppError.fileSystemError("保存配置文件失败：\(error.localizedDescription)")
        }
    }

    private func encodeJSONString<T: Encodable>(_ value: T) -> String? {
        guard let data = try? JSONEncoder().encode(value) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private func withLock<T>(_ body: () throws -> T) rethrows -> T {
        lock.lock()
        defer { lock.unlock() }
        return try body()
    }
}
