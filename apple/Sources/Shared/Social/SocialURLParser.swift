import Foundation

/// 社交平台链接与分享口令安全解析器（忠实移植自 `src/lib/social/url-client.ts`）。
/// 负责：提取真实 `https://` 主页链接、识别平台、清洗追踪参数、拦截非白名单/内网/唤端 scheme。
public enum SocialURLParser {
    public static let desktopSafariUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15"

    public static func platformReferer(for platform: SocialPlatform) -> String? {
        switch platform {
        case .douyin: return "https://www.douyin.com/"
        case .xiaohongshu: return "https://www.xiaohongshu.com/"
        case .weibo: return "https://weibo.com/"
        case .unknown: return nil
        }
    }

    /// 供「设置 → 读 TA 主页 → 平台登录」使用的官方首页入口白名单（硬编码，不接受任意外部 URL）。
    public static func loginEntryURL(for platform: SocialPlatform) -> URL {
        switch platform {
        case .douyin:
            return URL(string: "https://www.douyin.com/")!
        case .xiaohongshu:
            return URL(string: "https://www.xiaohongshu.com/")!
        case .weibo:
            return URL(string: "https://weibo.com/")!
        case .unknown:
            return URL(string: "https://www.douyin.com/")!
        }
    }

    public static let supportedPlatforms: [SocialPlatform] = [.douyin, .xiaohongshu, .weibo]

    public static func entryHosts(for platform: SocialPlatform) -> [String] {
        switch platform {
        case .douyin: return ["v.douyin.com"]
        case .xiaohongshu: return ["xhslink.com"]
        case .weibo: return ["t.cn"]
        case .unknown: return []
        }
    }

    public static func allowedHosts(for platform: SocialPlatform) -> [String] {
        switch platform {
        case .douyin:
            return ["douyin.com", "iesdouyin.com", "v.douyin.com"]
        case .xiaohongshu:
            return ["xiaohongshu.com", "xhslink.com"]
        case .weibo:
            return [
                "weibo.com",
                "weibo.cn",
                "m.weibo.cn",
                "passport.weibo.com",
                "login.sina.com.cn",
                "passport.sina.com.cn",
                "t.cn",
            ]
        case .unknown:
            return []
        }
    }

    /// 常见社媒图片 CDN 白名单（仅用于快照抽样配图下载校验）。
    public static let allowedImageCDNHosts: [String] = [
        "douyinpic.com",
        "byteimg.com",
        "bytedance.com",
        "pstatp.com",
        "xhscdn.com",
        "xiaohongshu.com",
        "sinaimg.cn",
        "weibocdn.com",
    ]

    private static let protectedQueryParams: [SocialPlatform: Set<String>] = [
        .xiaohongshu: ["xsec_token", "xsec_source", "type", "channel_id"],
        .douyin: ["sec_uid", "sec_user_id", "uid", "user_id", "showTab", "vid"],
        .weibo: ["uid", "id", "tabtype", "containerid", "lfid"],
    ]

    private static let trackingParamExact: Set<String> = [
        "from", "spm", "app_version", "share_from_user_hidden", "apptime",
        "share_id", "xhsshare", "appuid", "author_share", "share_token",
        "xhs_share", "u_code", "iid", "did", "with_sec_did", "timestamp",
        "share_link_id", "scene", "from_aid", "from_ssr", "share_sign",
        "share_version", "ts", "activity_info", "tt_from", "share_track_info",
        "enter_from", "target_id", "share_platform", "s_trans", "s_channel",
        "wm", "jump_from", "launchid", "luicode", "featurecode", "refer",
        "source", "is_from_webapp", "sender_device", "web_id", "fbclid",
        "gclid", "msclkid", "spm_id_from", "vd_source", "bsource", "is_all",
        "sudaref", "display", "retcode", "t",
    ]

    private static let blockedCustomSchemes: Set<String> = [
        "snssdk1128", "snssdk2329", "aweme", "xhsdiscover", "xiaohongshu",
        "sinaweibo", "weibosdk", "weixin", "wechat", "mqq", "alipays",
        "intent", "itms-apps", "itms-appss", "tel", "sms", "mailto", "javascript", "data",
    ]

    private static let weiboProfileSubpaths: Set<String> = [
        "profile", "fans", "follow", "home", "info",
    ]

    private static let trailingPunctuation = CharacterSet(charactersIn: "，。、；：！？）》】」』”’.,;:!?)}]>'\"`~ \t\r\n")

    // MARK: - Primary Entrypoint

    /// 从用户粘贴的分享口令文本或完整 URL 中提取并校验首个合法的社交平台链接。
    public static func parseShareTextOrURL(_ input: String) -> ParsedSocialLink? {
        let candidates = extractURLs(from: input)
        for candidate in candidates {
            guard let url = URL(string: candidate),
                  isSafePublicHTTPURL(url),
                  let host = url.host,
                  let platform = detectPlatform(fromHost: host) else {
                continue
            }
            let cleaned = normalizeDesktopProfileURL(url, platform: platform)
            return ParsedSocialLink(
                platform: platform,
                originalInput: input,
                urlString: cleaned.absoluteString
            )
        }
        return nil
    }

    /// 提取文本中的所有 `http://` / `https://` 候选链接，自动剔除短链尾部紧跟的中文分享文案。
    public static func extractURLs(from inputText: String) -> [String] {
        guard !inputText.isEmpty,
              let regex = try? NSRegularExpression(
                  pattern: #"https?://[^\s<>"'`\u3000]+"#,
                  options: [.caseInsensitive]
              ) else {
            return []
        }

        let nsRange = NSRange(inputText.startIndex..<inputText.endIndex, in: inputText)
        let matches = regex.matches(in: inputText, options: [], range: nsRange)

        var seen = Set<String>()
        var results: [String] = []

        for match in matches {
            guard let range = Range(match.range, in: inputText) else { continue }
            var cleaned = String(inputText[range]).trimmingCharacters(in: trailingPunctuation)

            if let probe = URL(string: cleaned), let host = probe.host {
                let isShortEntry = supportedPlatforms.contains { platform in
                    entryHosts(for: platform).contains { hostMatches(host, domain: $0) }
                }
                if isShortEntry {
                    cleaned = stripCJKSuffix(from: cleaned)
                }
            }

            // 升级常见平台 http 链接至 https，避免不必要的明文跳转
            if cleaned.lowercased().hasPrefix("http://"),
               let probe = URL(string: cleaned),
               let host = probe.host,
               detectPlatform(fromHost: host) != nil,
               var components = URLComponents(url: probe, resolvingAgainstBaseURL: false) {
                components.scheme = "https"
                if let upgraded = components.string {
                    cleaned = upgraded
                }
            }

            guard !cleaned.isEmpty, !seen.contains(cleaned),
                  let url = URL(string: cleaned),
                  let scheme = url.scheme?.lowercased(),
                  scheme == "http" || scheme == "https" else {
                continue
            }
            seen.insert(cleaned)
            results.append(cleaned)
        }

        return results
    }

    // MARK: - Navigation & Security Checks

    /// 校验 WebView 导航目标是否允许加载（拦截唤端 scheme、内网地址及非白名单域名）。
    public static func isAllowedNavigationURL(_ url: URL, platform: SocialPlatform) -> Bool {
        guard let scheme = url.scheme?.lowercased() else { return false }
        if blockedCustomSchemes.contains(scheme) { return false }
        guard scheme == "https" || scheme == "http" else { return false }
        guard isSafePublicHTTPURL(url), let host = url.host else { return false }
        return isAllowedHost(host, for: platform)
    }

    /// 校验图片下载 URL 是否安全（允许平台域与已知图片 CDN）。
    public static func isAllowedImageURL(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" else {
            return false
        }
        guard isSafePublicHTTPURL(url), let host = url.host else { return false }
        if allowedImageCDNHosts.contains(where: { hostMatches(host, domain: $0) }) {
            return true
        }
        return detectPlatform(fromHost: host) != nil
    }

    public static func isAllowedHost(_ hostname: String, for platform: SocialPlatform) -> Bool {
        guard !isIPOrLocalHost(hostname) else { return false }
        if platform == .unknown { return false }
        return allowedHosts(for: platform).contains { hostMatches(hostname, domain: $0) }
    }

    public static func detectPlatform(fromHost hostname: String) -> SocialPlatform? {
        guard !isIPOrLocalHost(hostname) else { return nil }
        for platform in supportedPlatforms {
            if isAllowedHost(hostname, for: platform) {
                return platform
            }
        }
        return nil
    }

    /// 校验链接是否属于登录、访客或验证页，避免误重写。
    private static func isAuthOrChallengeURL(_ url: URL) -> Bool {
        let host = url.host.map(normalizeHostname) ?? ""
        if host.hasPrefix("passport.")
            || host.hasPrefix("login.")
            || host.hasPrefix("sso.")
            || host == "sec.douyin.com"
            || host.hasSuffix(".sec.douyin.com")
            || host.hasPrefix("verify.") {
            return true
        }
        let authSegments: Set<String> = [
            "visitor",
            "login",
            "newlogin",
            "passport",
            "captcha",
            "verifycenter",
            "website-login",
        ]
        return url.path.split(separator: "/").contains { authSegments.contains($0.lowercased()) }
    }

    private static func isSafeProfileId(_ value: String?) -> Bool {
        guard let value, !value.isEmpty, value.lowercased() != "self" else { return false }
        return value.unicodeScalars.allSatisfy { scalar in
            (scalar.value >= 0x30 && scalar.value <= 0x39)
                || (scalar.value >= 0x41 && scalar.value <= 0x5A)
                || (scalar.value >= 0x61 && scalar.value <= 0x7A)
                || scalar == "_"
                || scalar == "-"
        }
    }

    private static func isAllASCIIDigits(_ value: String) -> Bool {
        !value.isEmpty && value.unicodeScalars.allSatisfy { $0.value >= 0x30 && $0.value <= 0x39 }
    }

    private static func queryDouyinSecUid(in components: URLComponents?) -> String? {
        guard let items = components?.queryItems else { return nil }
        for key in ["sec_uid", "sec_user_id"] {
            if let raw = items.first(where: { $0.name == key })?.value {
                let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty && trimmed.lowercased() != "self" {
                    return trimmed
                }
            }
        }
        return nil
    }

    /// 从抖音 URL 提取 `sec_uid`（对齐 `src/lib/social/parsers/douyin.ts` 的账号隔离语义）。
    public static func extractDouyinSecUid(from urlString: String) -> String? {
        guard !urlString.isEmpty, let url = URL(string: urlString) else { return nil }
        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let path = url.path
        if let regex = try? NSRegularExpression(pattern: #"/(?:share/)?user/([^/?#]+)"#, options: [.caseInsensitive]) {
            let nsRange = NSRange(path.startIndex..<path.endIndex, in: path)
            if let match = regex.firstMatch(in: path, options: [], range: nsRange),
               match.numberOfRanges >= 2,
               let range = Range(match.range(at: 1), in: path) {
                let rawSeg = String(path[range])
                let decoded = rawSeg.removingPercentEncoding ?? rawSeg
                let seg = decoded.trimmingCharacters(in: .whitespacesAndNewlines)
                if seg.lowercased() == "self" {
                    if path.range(of: "/share/user/", options: .caseInsensitive) != nil {
                        return queryDouyinSecUid(in: components)
                    }
                    return nil
                }
                if isAllASCIIDigits(seg),
                   let qSec = queryDouyinSecUid(in: components),
                   !isAllASCIIDigits(qSec) {
                    return qSec
                }
                if !seg.isEmpty {
                    return seg
                }
            }
        }
        return queryDouyinSecUid(in: components)
    }

    /// 判断抖音 URL 是否指向登录用户自身主页（`/user/self` 或 `/share/user/self`）。
    public static func isDouyinSelfPath(_ urlString: String) -> Bool {
        guard !urlString.isEmpty else { return false }
        let path: String
        if let url = URL(string: urlString) {
            path = url.path
        } else {
            path = urlString
        }
        return path.range(
            of: #"/(?:share/)?user/self(?:[/?#]|$)"#,
            options: [.regularExpression, .caseInsensitive]
        ) != nil
    }

    private static func isDigitsMin(_ value: String?, minLen: Int) -> Bool {
        guard let value, value.count >= minLen else { return false }
        return value.unicodeScalars.allSatisfy { $0.value >= 0x30 && $0.value <= 0x39 }
    }

    private static func isHexNonEmpty(_ value: String?) -> Bool {
        guard let value, !value.isEmpty else { return false }
        return value.unicodeScalars.allSatisfy { scalar in
            (scalar.value >= 0x30 && scalar.value <= 0x39)
                || (scalar.value >= 0x41 && scalar.value <= 0x46)
                || (scalar.value >= 0x61 && scalar.value <= 0x66)
        }
    }

    private static func upgradeToHTTPS(_ url: URL) -> URL {
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.scheme?.lowercased() == "http" else {
            return url
        }
        components.scheme = "https"
        return components.url ?? url
    }

    /// 将移动端分享页/主页链接归一化为桌面版主页 URL，保留小红书 `xsec_token` 等受保护参数。
    public static func normalizeDesktopProfileURL(_ url: URL, platform: SocialPlatform) -> URL {
        let cleaned = cleanTrackingParams(in: url, platform: platform)
        guard !isAuthOrChallengeURL(cleaned), let rawHost = cleaned.host else {
            return cleaned
        }
        let host = normalizeHostname(rawHost)
        let path = cleaned.path
        let pathLower = path.lowercased()
        let segs = path.split(separator: "/").map(String.init)
        let components = URLComponents(url: cleaned, resolvingAgainstBaseURL: false)

        let candidate: URL
        switch platform {
        case .douyin:
            guard isAllowedHost(host, for: .douyin) else { return cleaned }
            let upgraded = upgradeToHTTPS(cleaned)

            if hostMatches(host, domain: "iesdouyin.com"),
               segs.count == 3,
               segs[0].lowercased() == "share",
               !segs[2].isEmpty,
               segs[2].allSatisfy({ $0.isASCII && $0.isNumber }) {
                let kind = segs[1].lowercased()
                if kind == "video", let mapped = URL(string: "https://www.douyin.com/video/\(segs[2])") {
                    return isAllowedNavigationURL(mapped, platform: platform) ? mapped : cleaned
                }
                if (kind == "note" || kind == "slides"),
                   let mapped = URL(string: "https://www.douyin.com/note/\(segs[2])") {
                    return isAllowedNavigationURL(mapped, platform: platform) ? mapped : cleaned
                }
            }

            if isSinglePostHint(upgraded, platform: .douyin)
                || pathLower.contains("/aweme/")
                || pathLower.contains("/api/") {
                candidate = upgraded
            } else {
                var rewritten: URL?
                if hostMatches(host, domain: "douyin.com") || hostMatches(host, domain: "iesdouyin.com"),
                   let range = path.range(of: "/share/user/", options: .caseInsensitive) {
                    let after = path[range.upperBound...]
                    let id = String(after.split(separator: "/").first ?? "")
                    let querySecUid = queryDouyinSecUid(in: components)
                    if isAllASCIIDigits(id),
                       let querySecUid,
                       isSafeProfileId(querySecUid),
                       !isAllASCIIDigits(querySecUid) {
                        rewritten = URL(string: "https://www.douyin.com/user/\(querySecUid)")
                    } else if isSafeProfileId(id) {
                        rewritten = URL(string: "https://www.douyin.com/user/\(id)")
                    }
                }
                if rewritten == nil,
                   hostMatches(host, domain: "iesdouyin.com")
                   || host == "m.douyin.com"
                   || pathLower.hasPrefix("/share/user")
                   || pathLower.hasPrefix("/share/profile") {
                    let secUid = components?.queryItems?.first(where: { $0.name == "sec_uid" || $0.name == "sec_user_id" })?.value
                    if isSafeProfileId(secUid), let secUid {
                        rewritten = URL(string: "https://www.douyin.com/user/\(secUid)")
                    }
                }
                candidate = rewritten ?? upgraded
            }

        case .weibo:
            guard isAllowedHost(host, for: .weibo) else { return cleaned }
            if isSinglePostHint(cleaned, platform: .weibo) {
                candidate = hostMatches(host, domain: "weibo.com") ? upgradeToHTTPS(cleaned) : cleaned
            } else if (hostMatches(host, domain: "m.weibo.cn") || hostMatches(host, domain: "weibo.cn")),
                      !hostMatches(host, domain: "passport.weibo.cn") {
                var rewritten: URL?
                if segs.count == 2,
                   segs[0].lowercased() == "u" || segs[0].lowercased() == "profile",
                   isDigitsMin(segs[1], minLen: 5) {
                    rewritten = URL(string: "https://weibo.com/u/\(segs[1])")
                } else if segs.count == 2 || segs.count == 3,
                          segs[0].lowercased() == "p",
                          segs.count == 2 || ["home", "weibo", "album", "info"].contains(segs[2].lowercased()) {
                    let pid = segs[1]
                    let uid: String?
                    if pid.hasPrefix("100505") {
                        uid = String(pid.dropFirst(6))
                    } else if pid.hasPrefix("107603") {
                        uid = String(pid.dropFirst(6))
                    } else {
                        uid = nil
                    }
                    if isDigitsMin(uid, minLen: 5), let uid {
                        rewritten = URL(string: "https://weibo.com/u/\(uid)")
                    }
                } else if segs.count == 2,
                          segs[0].lowercased() == "p",
                          segs[1].lowercased() == "index",
                          let cid = components?.queryItems?.first(where: { $0.name.lowercased() == "containerid" })?.value {
                    let rest: String?
                    if cid.hasPrefix("100505") {
                        rest = String(cid.dropFirst(6))
                    } else if cid.hasPrefix("107603") {
                        rest = String(cid.dropFirst(6))
                    } else {
                        rest = nil
                    }
                    if let rest {
                        let digits = String(rest.prefix { $0.isASCII && $0.isNumber })
                        let tail = rest.dropFirst(digits.count)
                        if digits.count >= 5 && (tail.isEmpty || tail.hasPrefix("_") || tail.hasPrefix("-")) {
                            rewritten = URL(string: "https://weibo.com/u/\(digits)")
                        }
                    }
                } else if host == "weibo.cn", segs.count == 1, isDigitsMin(segs[0], minLen: 5) {
                    rewritten = URL(string: "https://weibo.com/u/\(segs[0])")
                } else if segs.count == 2, segs[0].lowercased() == "n" {
                    let seg = segs[1]
                    let segLower = seg.lowercased()
                    if !seg.isEmpty
                        && !seg.contains("/")
                        && !seg.contains("\\")
                        && !seg.contains("@")
                        && !seg.contains("?")
                        && !seg.contains("#")
                        && !seg.contains("..")
                        && !segLower.contains("%2e")
                        && !segLower.contains("%40")
                        && !segLower.contains("%2f")
                        && !segLower.contains("%5c") {
                        var c = URLComponents()
                        c.scheme = "https"
                        c.host = "weibo.com"
                        c.path = "/n/\(seg)"
                        rewritten = c.url
                    }
                }
                candidate = rewritten ?? cleaned
            } else {
                candidate = hostMatches(host, domain: "weibo.com") ? upgradeToHTTPS(cleaned) : cleaned
            }

        case .xiaohongshu:
            guard isAllowedHost(host, for: .xiaohongshu) else { return cleaned }
            let upgraded = upgradeToHTTPS(cleaned)
            if isSinglePostHint(upgraded, platform: .xiaohongshu) {
                candidate = upgraded
            } else {
                let isMobileOrBare = host == "m.xiaohongshu.com" || host == "xiaohongshu.com"
                let isXhs = hostMatches(host, domain: "xiaohongshu.com")
                let isH5 = path.hasPrefix("/h5/user/profile/")
                let hexId: String?
                if path.hasPrefix("/h5/user/profile/") {
                    hexId = String(path.dropFirst("/h5/user/profile/".count)).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                } else if path.hasPrefix("/user/profile/") {
                    hexId = String(path.dropFirst("/user/profile/".count)).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                } else {
                    hexId = nil
                }
                if let hexId,
                   !hexId.contains("/"),
                   isHexNonEmpty(hexId),
                   isMobileOrBare || (isXhs && isH5),
                   var comp = URLComponents(url: upgraded, resolvingAgainstBaseURL: false) {
                    comp.scheme = "https"
                    comp.host = "www.xiaohongshu.com"
                    comp.path = "/user/profile/\(hexId)"
                    comp.fragment = nil
                    candidate = comp.url ?? upgraded
                } else {
                    candidate = upgraded
                }
            }

        case .unknown:
            return cleaned
        }

        return isAllowedNavigationURL(candidate, platform: platform) ? candidate : url
    }

    public static func isShortLink(_ url: URL, platform: SocialPlatform) -> Bool {
        guard let host = url.host else { return false }
        return entryHosts(for: platform).contains { hostMatches(host, domain: $0) }
    }

    public static func isSinglePostHint(_ url: URL, platform: SocialPlatform) -> Bool {
        let path = url.path.lowercased()
        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        switch platform {
        case .douyin:
            let hasModalId = components?.queryItems?.contains { $0.name == "modal_id" } ?? false
            return path.contains("/video/")
                || path.contains("/note/")
                || path.contains("/slides/")
                || path.contains("/share/video/")
                || path.contains("/share/note/")
                || hasModalId
        case .xiaohongshu:
            return path.contains("/explore/")
                || path.contains("/discovery/item/")
                || path.contains("/search_result/")
        case .weibo:
            if path.contains("/detail/") || path.contains("/status/") {
                return true
            }
            if let regex = try? NSRegularExpression(pattern: #"^/(\d+)/([a-z0-9]+)(?:/|$)"#, options: [.caseInsensitive]) {
                let nsRange = NSRange(url.path.startIndex..<url.path.endIndex, in: url.path)
                if let match = regex.firstMatch(in: url.path, options: [], range: nsRange),
                   match.numberOfRanges >= 3,
                   let subRange = Range(match.range(at: 2), in: url.path) {
                    return !weiboProfileSubpaths.contains(url.path[subRange].lowercased())
                }
            }
            return false
        case .unknown:
            return false
        }
    }

    public static func isIPOrLocalHost(_ rawHostname: String) -> Bool {
        let host = normalizeHostname(rawHostname)
        if host.isEmpty { return true }

        if host == "localhost"
            || host.hasSuffix(".localhost")
            || host.hasSuffix(".local")
            || host.hasSuffix(".internal")
            || host.hasSuffix(".home.arpa") {
            return true
        }

        // IPv6 字面量
        if host.contains(":") { return true }

        // 点分十进制 IPv4（拦截全部 IP 字面量）
        if host.range(of: #"^\d{1,3}(\.\d{1,3}){3}$"#, options: .regularExpression) != nil {
            return true
        }

        // 整数 / 十六进制 / 八进制混淆 IPv4 字面量
        if host.range(of: #"^(0x[0-9a-f]+|0[0-7]+|\d+)$"#, options: [.regularExpression, .caseInsensitive]) != nil {
            return true
        }

        return false
    }

    // MARK: - Helpers

    private static func isSafePublicHTTPURL(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
            return false
        }
        guard url.user == nil, url.password == nil else {
            return false
        }
        if let port = url.port, port != 80 && port != 443 {
            return false
        }
        guard let host = url.host, !isIPOrLocalHost(host) else {
            return false
        }
        return true
    }

    private static func cleanTrackingParams(in url: URL, platform: SocialPlatform) -> URL {
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let items = components.percentEncodedQueryItems,
              !items.isEmpty else {
            return url
        }
        let protected = protectedQueryParams[platform] ?? []
        let filtered = items.filter { item in
            let name = item.name.removingPercentEncoding ?? item.name
            let lower = name.lowercased()
            if protected.contains(name) || protected.contains(lower) {
                return true
            }
            if lower.hasPrefix("utm_") || lower.hasPrefix("share_") {
                return false
            }
            return !trackingParamExact.contains(lower)
        }
        components.percentEncodedQueryItems = filtered.isEmpty ? nil : filtered
        return components.url ?? url
    }

    private static func normalizeHostname(_ raw: String) -> String {
        var host = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if host.hasPrefix("[") { host.removeFirst() }
        if host.hasSuffix("]") { host.removeLast() }
        while host.hasSuffix(".") { host.removeLast() }
        return host
    }

    private static func hostMatches(_ hostname: String, domain: String) -> Bool {
        let host = normalizeHostname(hostname)
        let base = normalizeHostname(domain)
        guard !host.isEmpty, !base.isEmpty else { return false }
        return host == base || host.hasSuffix(".\(base)")
    }

    private static func stripCJKSuffix(from urlString: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: #"^(https?://[^\u4e00-\u9fff]+)"#, options: [.caseInsensitive]) else {
            return urlString
        }
        let nsRange = NSRange(urlString.startIndex..<urlString.endIndex, in: urlString)
        guard let match = regex.firstMatch(in: urlString, options: [], range: nsRange),
              match.numberOfRanges >= 2,
              let range = Range(match.range(at: 1), in: urlString) else {
            return urlString
        }
        return String(urlString[range]).trimmingCharacters(in: trailingPunctuation)
    }
}
