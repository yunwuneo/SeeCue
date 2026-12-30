import Foundation
import WebKit

/// 临时内存缓存：用于在提取器与 `buildSnapshot` 之间传递抽样配图远程 URL，避免污染领域模型或落盘外链。
enum SocialEphemeralMediaRegistry {
    private static let lock = NSLock()
    private static var coverURLsByItemId: [String: String] = [:]

    static func store(coverURLs: [String: String]) {
        lock.lock()
        defer { lock.unlock() }
        for (itemId, rawURL) in coverURLs where !itemId.isEmpty && !rawURL.isEmpty {
            coverURLsByItemId[itemId] = rawURL
        }
    }

    static func takeCoverURL(for itemId: String) -> String? {
        lock.lock()
        defer { lock.unlock() }
        return coverURLsByItemId.removeValue(forKey: itemId)
    }

    static func removeCoverURLs(for itemIds: [String]) {
        guard !itemIds.isEmpty else { return }
        lock.lock()
        defer { lock.unlock() }
        for itemId in itemIds {
            coverURLsByItemId.removeValue(forKey: itemId)
        }
    }
}

/// 校验抽样配图下载过程中的 HTTP 重定向目标，杜绝 30x SSRF 绕过。
private final class SafeImageRedirectDelegate: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        guard let targetURL = request.url,
              SocialURLParser.isAllowedImageURL(targetURL) else {
            completionHandler(nil)
            return
        }
        completionHandler(request)
    }
}

/// 隔离持久 `WKWebsiteDataStore` 社媒采集服务。
/// 与主应用网络会话和系统浏览器完全隔离，并提供一键清空登录态能力。
public final class WebKitSocialCollectorService: SocialCollectorServiceProtocol, Sendable {
    /// 全应用唯一隔离社媒 WebView 的持久数据存储标识。
    public static let isolatedStoreIdentifier = UUID(uuidString: "7B3E2A91-4C8F-4E21-9A5D-1F6C8B0E24A3")!

    private static let maxSampledImagesPerSnapshot = 4
    private static let maxImageDownloadBytes = 5 * 1024 * 1024
    private static let redirectDelegate = SafeImageRedirectDelegate()

    private let repository: any DatabaseRepositoryProtocol
    private let mediaStore: any MediaStoreProtocol
    private let imageSession: URLSession

    public init(
        repository: any DatabaseRepositoryProtocol,
        mediaStore: any MediaStoreProtocol
    ) {
        self.repository = repository
        self.mediaStore = mediaStore

        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 12
        config.timeoutIntervalForResource = 15
        config.httpCookieAcceptPolicy = .never
        config.httpShouldSetCookies = false
        config.urlCache = nil
        self.imageSession = URLSession(
            configuration: config,
            delegate: Self.redirectDelegate,
            delegateQueue: nil
        )
    }

    /// 获取与主应用完全隔离的持久 `WKWebsiteDataStore`。
    @MainActor
    public static func makeIsolatedDataStore() -> WKWebsiteDataStore {
        WKWebsiteDataStore(forIdentifier: isolatedStoreIdentifier)
    }

    // MARK: - SocialCollectorServiceProtocol

    public func parseShareTextOrURL(_ input: String) -> ParsedSocialLink? {
        SocialURLParser.parseShareTextOrURL(input)
    }

    public func hasSavedLogin(for platform: SocialPlatform) async -> Bool {
        await checkSavedLogin(for: platform)
    }

    public func clearSessionData(for platform: SocialPlatform?) async throws {
        await clearSessionDataOnMain(for: platform)
    }

    public func buildSnapshot(
        from payload: SocialCollectedPayload,
        ownerType: SocialOwnerType,
        ownerId: String
    ) async throws -> SocialSnapshotRecord {
        let allPayloadItemIds = payload.sections.values.flatMap { $0.items.map(\.id) }
        defer {
            SocialEphemeralMediaRegistry.removeCoverURLs(for: allPayloadItemIds)
        }

        let normalizedOwnerId = ownerId.trimmingCharacters(in: .whitespacesAndNewlines)
        let contactId: String? = ownerType == .contact ? normalizedOwnerId : nil
        let selfProfileId: String? = ownerType == .selfProfile
            ? (normalizedOwnerId.isEmpty ? "default" : normalizedOwnerId)
            : nil

        var sections = payload.sections
        var downloadedCount = 0

        // 为前几条带封面链接的作品抽样下载图片并写入本地 MediaStore
        let sectionOrder: [SocialSectionKey] = [.posts, .recommends, .likes, .favorites]
        for sectionKey in sectionOrder {
            guard downloadedCount < Self.maxSampledImagesPerSnapshot else { break }
            guard var section = sections[sectionKey.rawValue], !section.items.isEmpty else { continue }

            for idx in section.items.indices {
                guard downloadedCount < Self.maxSampledImagesPerSnapshot else { break }
                let itemId = section.items[idx].id
                guard let remoteURLString = SocialEphemeralMediaRegistry.takeCoverURL(for: itemId),
                      let remoteURL = URL(string: remoteURLString),
                      SocialURLParser.isAllowedImageURL(remoteURL) else {
                    continue
                }

                if let asset = try? await downloadAndPersistImage(
                    from: remoteURL,
                    contactId: contactId,
                    platform: payload.platform
                ) {
                    var meta = section.items[idx].media ?? SocialItemMediaMeta(mediaType: .image)
                    meta.selectedForDeepDive = true
                    meta.selectionReason = .highValue
                    meta.selectionReasons = [.highValue]
                    meta.captureStatus = .captured
                    meta.capturedAssetIds = [asset.id]
                    meta.capturedMedia = [SocialCapturedMediaRef(assetId: asset.id, kind: .cover)]
                    section.items[idx].media = meta
                    downloadedCount += 1
                }
            }
            sections[sectionKey.rawValue] = section
        }

        let hasAnyItem = sections.values.contains { !$0.items.isEmpty }
        let snapshotStatus: SocialSnapshotStatus = hasAnyItem ? .collected : .partial

        let snapshot = SocialSnapshotRecord(
            ownerType: ownerType,
            contactId: contactId,
            selfProfileId: selfProfileId,
            platform: payload.platform,
            sourceUrl: payload.inputUrl,
            resolvedUrl: payload.resolvedUrl,
            profile: payload.profile,
            sections: sections,
            summary: nil,
            visualInsights: [:],
            archiveDigestCache: nil,
            screenshotAssetId: nil,
            status: snapshotStatus,
            createdAt: payload.collectedAt > 0 ? payload.collectedAt : .nowUnixMilliseconds(),
            updatedAt: .nowUnixMilliseconds()
        )

        return try await repository.saveSocialSnapshot(snapshot)
    }

    // MARK: - Isolated Data Store Helpers

    @MainActor
    private func fetchCookiesOnMain() async -> [HTTPCookie] {
        let store = Self.makeIsolatedDataStore()
        return await store.httpCookieStore.allCookies()
    }

    /// 统一 Cookie 登录态启发式判定（修复小红书 `a1` 与微博访客态 `SUB=_2Ak...` 假阳性）。
    public static func hasValidLoginCookies(_ cookies: [HTTPCookie], for platform: SocialPlatform) -> Bool {
        let now = Date()
        let expectedDomains: [String] = platform == .weibo
            ? ["weibo.com", "passport.weibo.com"]
            : SocialURLParser.allowedHosts(for: platform)
        guard !expectedDomains.isEmpty else { return false }

        let relevantCookies = cookies.filter { cookie in
            if let expires = cookie.expiresDate, expires < now { return false }
            let value = cookie.value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !value.isEmpty else { return false }
            let domain = cookie.domain.lowercased()
            return expectedDomains.contains { base in
                domain == base || domain == ".\(base)" || domain.hasSuffix(".\(base)")
            }
        }

        switch platform {
        case .xiaohongshu:
            // 仅认真实登录态凭证 web_session / id_token；严禁将访客设备标识 a1 视为已登录
            let hints: Set<String> = ["web_session", "id_token"]
            return relevantCookies.contains { hints.contains($0.name.lowercased()) }

        case .weibo:
            // 微博访客态也会下发 _2Ak 开头的 SUB；要求存在 SUB 且同时满足（存在 SUBP/ALF/SSOLoginState 或 SUB 不以 _2Ak 开头）
            guard let subCookie = relevantCookies.first(where: { $0.name.lowercased() == "sub" }) else {
                return false
            }
            let subValue = subCookie.value.trimmingCharacters(in: .whitespacesAndNewlines)
            if !subValue.hasPrefix("_2Ak") {
                return true
            }
            let secondaryHints: Set<String> = ["subp", "alf", "ssologinstate"]
            return relevantCookies.contains { secondaryHints.contains($0.name.lowercased()) }

        case .douyin:
            let hints: Set<String> = ["sessionid", "sessionid_ss", "sid_tt", "uid_tt"]
            return relevantCookies.contains { hints.contains($0.name.lowercased()) }

        case .unknown:
            return false
        }
    }

    /// 检查对应平台是否已在隔离沙箱中保存了有效登录态 Cookie。
    public func checkSavedLogin(for platform: SocialPlatform) async -> Bool {
        let cookies = await fetchCookiesOnMain()
        return Self.hasValidLoginCookies(cookies, for: platform)
    }

    @MainActor
    private func clearSessionDataOnMain(for platform: SocialPlatform?) async {
        let store = Self.makeIsolatedDataStore()
        let allTypes = WKWebsiteDataStore.allWebsiteDataTypes()

        if let platform {
            var domains = SocialURLParser.allowedHosts(for: platform)
            if platform == .weibo && !domains.contains("sina.com.cn") {
                domains.append("sina.com.cn")
            }
            let records = await store.dataRecords(ofTypes: allTypes)
            let matchedRecords = records.filter { record in
                let display = record.displayName.lowercased()
                return domains.contains { base in
                    display == base || display.hasSuffix(".\(base)") || base.hasSuffix(".\(display)")
                }
            }
            if !matchedRecords.isEmpty {
                await store.removeData(ofTypes: allTypes, for: matchedRecords)
            }

            let cookies = await store.httpCookieStore.allCookies()
            for cookie in cookies {
                let domain = cookie.domain.lowercased()
                let matches = domains.contains { base in
                    domain == base || domain == ".\(base)" || domain.hasSuffix(".\(base)")
                }
                if matches {
                    await store.httpCookieStore.deleteCookie(cookie)
                }
            }
        } else {
            await store.removeData(ofTypes: allTypes, modifiedSince: .distantPast)
            let cookies = await store.httpCookieStore.allCookies()
            for cookie in cookies {
                await store.httpCookieStore.deleteCookie(cookie)
            }
        }
    }

    private func downloadAndPersistImage(
        from url: URL,
        contactId: String?,
        platform: SocialPlatform
    ) async throws -> MediaAssetRecord? {
        var request = URLRequest(url: url)
        request.timeoutInterval = 12
        request.setValue(
            SocialURLParser.desktopSafariUserAgent,
            forHTTPHeaderField: "User-Agent"
        )
        if let referer = SocialURLParser.platformReferer(for: platform) {
            request.setValue(referer, forHTTPHeaderField: "Referer")
        }
        let (data, response) = try await imageSession.data(for: request)
        guard let http = response as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              !data.isEmpty,
              data.count <= Self.maxImageDownloadBytes else {
            return nil
        }

        let ext = Self.inferImageExtension(from: http.value(forHTTPHeaderField: "Content-Type"), url: url)
        let savedFile = try await mediaStore.saveImage(data: data, preferredExtension: ext)
        let asset = MediaAssetRecord(
            contactId: contactId,
            assetType: .socialItemImage,
            filePath: savedFile.relativePath,
            sha256: savedFile.sha256
        )
        return try await repository.saveMediaAsset(asset)
    }

    private static func inferImageExtension(from contentType: String?, url: URL) -> String {
        if let ct = contentType?.lowercased() {
            if ct.contains("png") { return "png" }
            if ct.contains("webp") { return "webp" }
            if ct.contains("gif") { return "gif" }
        }
        let pathExt = url.pathExtension.lowercased()
        if ["jpg", "jpeg", "png", "webp", "gif"].contains(pathExt) {
            return pathExt
        }
        return "jpg"
    }
}
