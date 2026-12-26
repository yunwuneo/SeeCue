import Foundation
import Security

/// 系统 Keychain 密钥存储实现。
/// 在无签名构建或模拟器环境触发 `-34018` / `-25293` / `-25308` 时，
/// 自动无缝回退至受 `0600` 权限保护的本机 `.secrets.json` 文件。
public final class KeychainSecretStore: SecretStoreProtocol, Sendable {
    public static let defaultService = "cn.neo7.seecue.secrets"
    public static let placeholderKey = "sk-your-deepseek-api-key"

    private static let fallbackStatuses: Set<OSStatus> = [
        errSecMissingEntitlement,      // -34018
        errSecAuthFailed,              // -25293
        errSecInteractionNotAllowed,   // -25308
    ]

    private let service: String
    private let appPaths: AppPaths
    private let lock = NSLock()

    public init(service: String = defaultService, appPaths: AppPaths = .default) {
        self.service = service
        self.appPaths = appPaths
    }

    // MARK: - SecretStoreProtocol

    public func readSecret(for key: SecretKey) async throws -> String? {
        try withLock {
            try readSecretLocked(for: key)
        }
    }

    public func saveSecret(_ value: String, for key: SecretKey) async throws {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed != Self.placeholderKey else {
            try await deleteSecret(for: key)
            return
        }
        try withLock {
            try saveSecretLocked(trimmed, for: key)
        }
    }

    public func deleteSecret(for key: SecretKey) async throws {
        try withLock {
            try deleteSecretLocked(for: key)
        }
    }

    public func hasSecret(for key: SecretKey) async throws -> Bool {
        guard let value = try await readSecret(for: key) else { return false }
        return !value.isEmpty && value != Self.placeholderKey
    }

    public func maskedSecret(for key: SecretKey) async throws -> String? {
        guard let raw = try await readSecret(for: key), !raw.isEmpty else {
            return nil
        }
        return Self.mask(raw)
    }

    /// 脱敏展示密钥，例如 `sk-••••a1b2`。
    public static func mask(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "" }
        if trimmed.count <= 6 {
            return String(repeating: "•", count: max(4, trimmed.count))
        }
        let prefix: String
        if trimmed.hasPrefix("sk-") && trimmed.count > 8 {
            prefix = "sk-"
        } else {
            prefix = String(trimmed.prefix(2))
        }
        let suffix = String(trimmed.suffix(4))
        return "\(prefix)••••\(suffix)"
    }

    // MARK: - Keychain Operations

    private func baseQuery(for key: SecretKey) -> [String: Any] {
        // 严格不传 kSecAttrAccessGroup，不强开 kSecUseDataProtectionKeychain
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key.rawValue,
        ]
    }

    private func readSecretLocked(for key: SecretKey) throws -> String? {
        var query = baseQuery(for: key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)

        if status == errSecSuccess {
            guard let data = result as? Data,
                  let string = String(data: data, encoding: .utf8) else {
                return try readFromFallbackFile(for: key)
            }
            let trimmed = string.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty || trimmed == Self.placeholderKey {
                return try readFromFallbackFile(for: key)
            }
            return trimmed
        }

        if status == errSecItemNotFound {
            // 若此前曾写入回退文件，仍可平滑读取
            return try readFromFallbackFile(for: key)
        }

        if Self.fallbackStatuses.contains(status) {
            return try readFromFallbackFile(for: key)
        }

        throw AppError.secretStoreError("读取系统钥匙串失败（状态码 \(status)）")
    }

    private func saveSecretLocked(_ value: String, for key: SecretKey) throws {
        guard let data = value.data(using: .utf8) else {
            throw AppError.secretStoreError("密钥编码失败。")
        }

        let query = baseQuery(for: key)
        let updateAttributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]

        let updateStatus = SecItemUpdate(query as CFDictionary, updateAttributes as CFDictionary)
        if updateStatus == errSecSuccess {
            try? removeFromFallbackFile(for: key)
            return
        }

        if updateStatus == errSecItemNotFound {
            var addQuery = query
            addQuery[kSecValueData as String] = data
            addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly

            let addStatus = SecItemAdd(addQuery as CFDictionary, nil)
            if addStatus == errSecSuccess {
                try? removeFromFallbackFile(for: key)
                return
            }

            if Self.fallbackStatuses.contains(addStatus) {
                try writeToFallbackFile(value, for: key)
                return
            }

            throw AppError.secretStoreError("写入系统钥匙串失败（状态码 \(addStatus)）")
        }

        if Self.fallbackStatuses.contains(updateStatus) {
            try writeToFallbackFile(value, for: key)
            return
        }

        throw AppError.secretStoreError("更新系统钥匙串失败（状态码 \(updateStatus)）")
    }

    private func deleteSecretLocked(for key: SecretKey) throws {
        let query = baseQuery(for: key)
        let status = SecItemDelete(query as CFDictionary)
        var fallbackError: Error?

        do {
            try removeFromFallbackFile(for: key)
        } catch {
            fallbackError = error
        }

        if status == errSecSuccess || status == errSecItemNotFound {
            if let fallbackError { throw fallbackError }
            return
        }

        if Self.fallbackStatuses.contains(status) {
            if let fallbackError { throw fallbackError }
            return
        }

        throw AppError.secretStoreError("删除系统钥匙串条目失败（状态码 \(status)）")
    }

    // MARK: - Fallback `.secrets.json` (0600)

    private func loadFallbackDictionary() throws -> [String: String] {
        let url = appPaths.secretsFileURL
        guard FileManager.default.fileExists(atPath: url.path) else {
            return [:]
        }
        do {
            let data = try Data(contentsOf: url)
            if data.isEmpty { return [:] }
            return try JSONDecoder().decode([String: String].self, from: data)
        } catch {
            throw AppError.secretStoreError("读取本地回退密钥文件失败：\(error.localizedDescription)")
        }
    }

    private func persistFallbackDictionary(_ dict: [String: String]) throws {
        do {
            try appPaths.ensureDirectories()
            let url = appPaths.secretsFileURL
            if dict.isEmpty {
                if FileManager.default.fileExists(atPath: url.path) {
                    try FileManager.default.removeItem(at: url)
                }
                return
            }

            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let data = try encoder.encode(dict)

            let fm = FileManager.default
            let tempURL = url.deletingLastPathComponent()
                .appendingPathComponent(".secrets.\(UUID().uuidString.lowercased()).tmp")
            var attrs: [FileAttributeKey: Any] = [
                .posixPermissions: NSNumber(value: Int16(0o600)),
            ]
            #if os(iOS)
            attrs[.protectionKey] = FileProtectionType.completeUntilFirstUserAuthentication
            #endif

            guard fm.createFile(atPath: tempURL.path, contents: data, attributes: attrs) else {
                throw AppError.secretStoreError("无法创建本地回退密钥临时文件。")
            }
            defer {
                if fm.fileExists(atPath: tempURL.path) {
                    try? fm.removeItem(at: tempURL)
                }
            }

            var resourceValues = URLResourceValues()
            resourceValues.isExcludedFromBackup = true
            var mutableTempURL = tempURL
            try? mutableTempURL.setResourceValues(resourceValues)

            if fm.fileExists(atPath: url.path) {
                _ = try fm.replaceItemAt(url, withItemAt: tempURL)
            } else {
                try fm.moveItem(at: tempURL, to: url)
            }

            var mutableURL = url
            try? mutableURL.setResourceValues(resourceValues)
        } catch let appError as AppError {
            throw appError
        } catch {
            throw AppError.secretStoreError("保存本地回退密钥文件失败：\(error.localizedDescription)")
        }
    }

    private func readFromFallbackFile(for key: SecretKey) throws -> String? {
        let dict = try loadFallbackDictionary()
        guard let raw = dict[key.rawValue]?.trimmingCharacters(in: .whitespacesAndNewlines),
              !raw.isEmpty,
              raw != Self.placeholderKey else {
            return nil
        }
        return raw
    }

    private func writeToFallbackFile(_ value: String, for key: SecretKey) throws {
        var dict = (try? loadFallbackDictionary()) ?? [:]
        dict[key.rawValue] = value
        try persistFallbackDictionary(dict)
    }

    private func removeFromFallbackFile(for key: SecretKey) throws {
        let url = appPaths.secretsFileURL
        guard FileManager.default.fileExists(atPath: url.path) else { return }
        var dict = try loadFallbackDictionary()
        guard dict.removeValue(forKey: key.rawValue) != nil else { return }
        try persistFallbackDictionary(dict)
    }

    private func withLock<T>(_ body: () throws -> T) rethrows -> T {
        lock.lock()
        defer { lock.unlock() }
        return try body()
    }
}
