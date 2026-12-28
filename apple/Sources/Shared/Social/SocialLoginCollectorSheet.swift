import Foundation
import SwiftUI
import WebKit

#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

/// 传给 `SocialLoginCollectorSheet` 的单次弹出参数（配合 `.sheet(item:)` 使用，避免双 `@State` 竞态导致空白弹窗）。
public struct SocialCollectorPresentation: Identifiable {
    public let id = UUID()
    public let url: URL
    public let platform: SocialPlatform
    public let options: SocialCollectOptions

    public init(url: URL, platform: SocialPlatform, options: SocialCollectOptions) {
        self.url = url
        self.platform = platform
        self.options = options
    }
}

/// 全应用唯一按需创建的隔离社媒登录与主页提取 Sheet。
/// 顶部采用纯原生 SwiftUI OS 26 Liquid Glass 工具栏（左「取消」、中平台名与进度、右「立即提取当前页」`.buttonStyle(.glassProminent)`）。
public struct SocialLoginCollectorSheet: View {
    private let initialURL: URL
    private let platform: SocialPlatform
    private let options: SocialCollectOptions
    private let onCompleted: (SocialCollectedPayload) -> Void
    private let onCancel: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @StateObject private var controller: SocialCollectorController

    public init(
        initialURL: URL,
        platform: SocialPlatform,
        options: SocialCollectOptions,
        onCompleted: @escaping (SocialCollectedPayload) -> Void,
        onCancel: @escaping () -> Void
    ) {
        self.initialURL = initialURL
        self.platform = platform
        self.options = options
        self.onCompleted = onCompleted
        self.onCancel = onCancel
        _controller = StateObject(
            wrappedValue: SocialCollectorController(
                initialURL: initialURL,
                platform: platform,
                options: options
            )
        )
    }

    public var body: some View {
        NavigationStack {
            ZStack(alignment: .bottom) {
                IsolatedCollectorWebView(controller: controller)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .ignoresSafeArea(edges: .bottom)

                if let banner = controller.statusBanner {
                    HStack(spacing: 8) {
                        Image(systemName: banner.isError ? "exclamationmark.triangle.fill" : "info.circle.fill")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(banner.isError ? .orange : .secondary)
                        Text(banner.text)
                            .font(.footnote)
                            .lineLimit(2)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .padding(.horizontal, 16)
                    .padding(.bottom, 16)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(SeeCueColor.canvas)
            .animation(reduceMotion ? .easeInOut(duration: 0.14) : .snappy(duration: 0.24), value: controller.statusBanner)
            .navigationTitle(platform.displayName)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        controller.teardown()
                        onCancel()
                    }
                }

                ToolbarItem(placement: .principal) {
                    VStack(spacing: 2) {
                        HStack(spacing: 4) {
                            Image(systemName: controller.isSecurePage ? "lock.fill" : "globe")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.secondary)
                            Text(controller.headerTitle)
                                .font(.subheadline.weight(.semibold))
                                .lineLimit(1)
                        }
                        if controller.isLoading {
                            ProgressView(value: max(0.05, controller.estimatedProgress), total: 1.0)
                                .progressViewStyle(.linear)
                                .frame(width: 96)
                        } else if controller.capturedAPICount > 0 {
                            Text("已捕获 \(controller.capturedAPICount) 段数据")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                        }
                    }
                }

                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task {
                            if let payload = await controller.extractCurrentPage() {
                                onCompleted(payload)
                            }
                        }
                    } label: {
                        if controller.isExtracting {
                            HStack(spacing: 6) {
                                ProgressView()
                                    .controlSize(.small)
                                Text("提取中…")
                            }
                        } else {
                            #if os(iOS)
                            Text("提取此页")
                            #else
                            Text("提取当前页")
                            #endif
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(controller.isExtracting || controller.hasCompleted)
                }
            }
        }
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        .interactiveDismissDisabled(true)
        #endif
        #if os(macOS)
        .frame(minWidth: 760, idealWidth: 880, minHeight: 580, idealHeight: 680)
        #endif
        .onDisappear {
            controller.teardown()
        }
    }
}

// MARK: - Cross-Platform Representable

#if os(iOS)
private struct IsolatedCollectorWebView: UIViewRepresentable {
    @ObservedObject var controller: SocialCollectorController

    func makeUIView(context: Context) -> WKWebView {
        controller.makeWebView()
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
#elseif os(macOS)
private struct IsolatedCollectorWebView: NSViewRepresentable {
    @ObservedObject var controller: SocialCollectorController

    func makeNSView(context: Context) -> WKWebView {
        controller.makeWebView()
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}
}
#endif

// MARK: - Collector Controller

@MainActor
private final class SocialCollectorController: NSObject, ObservableObject, WKNavigationDelegate, WKScriptMessageHandler {
    struct StatusBanner: Equatable {
        let text: String
        let isError: Bool
    }

    private struct CapturedAPIResponse {
        let url: String
        let status: Int
        let bodyText: String
    }

    private static let messageHandlerName = "scCollector"
    private static let maxBufferedAPIResponses = 40
    private static let maxProcessTerminationReloads = 2
    private static let processTerminationWindowSeconds: TimeInterval = 60

    let initialURL: URL
    let platform: SocialPlatform
    let options: SocialCollectOptions

    @Published var headerTitle: String
    @Published var isSecurePage: Bool = true
    @Published var isLoading: Bool = true
    @Published var estimatedProgress: Double = 0.0
    @Published var isExtracting: Bool = false
    @Published var hasCompleted: Bool = false
    @Published var capturedAPICount: Int = 0
    @Published var statusBanner: StatusBanner?

    private weak var webView: WKWebView?
    private let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "")
    private var apiResponses: [CapturedAPIResponse] = []
    private var rewrittenTargets: Set<String> = []
    private var rewriteCount: Int = 0
    private var isTornDown: Bool = false
    private var processTerminationTimestamps: [Date] = []
    private var isRecoveringFromTermination: Bool = false
    private var progressObservation: NSKeyValueObservation?
    private var titleObservation: NSKeyValueObservation?
    private var urlObservation: NSKeyValueObservation?
    private var loadingObservation: NSKeyValueObservation?

    init(initialURL: URL, platform: SocialPlatform, options: SocialCollectOptions) {
        self.initialURL = initialURL
        self.platform = platform
        self.options = options
        self.headerTitle = "\(platform.displayName)主页"
        super.init()
    }

    func makeWebView() -> WKWebView {
        if let existing = webView { return existing }

        let contentController = WKUserContentController()
        contentController.add(self, name: Self.messageHandlerName)
        let hookScript = WKUserScript(
            source: Self.buildNetworkHookScript(nonce: nonce),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: false
        )
        contentController.addUserScript(hookScript)

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = WebKitSocialCollectorService.makeIsolatedDataStore()
        configuration.userContentController = contentController
        #if os(iOS)
        configuration.allowsInlineMediaPlayback = true
        #endif
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.defaultWebpagePreferences.preferredContentMode = .desktop

        #if os(iOS)
        let initialFrame = CGRect(x: 0, y: 0, width: 393, height: 852)
        #elseif os(macOS)
        let initialFrame = CGRect(x: 0, y: 0, width: 880, height: 640)
        #endif
        let wv = WKWebView(frame: initialFrame, configuration: configuration)
        wv.customUserAgent = SocialURLParser.desktopSafariUserAgent
        wv.navigationDelegate = self
        #if os(iOS)
        wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        wv.isOpaque = true
        wv.backgroundColor = .systemBackground
        wv.scrollView.backgroundColor = .systemBackground
        wv.allowsBackForwardNavigationGestures = false
        wv.scrollView.keyboardDismissMode = .interactive
        #elseif os(macOS)
        wv.autoresizingMask = [.width, .height]
        wv.allowsBackForwardNavigationGestures = true
        #endif

        progressObservation = wv.observe(\.estimatedProgress, options: [.new]) { [weak self] view, _ in
            Task { @MainActor [weak self] in
                self?.estimatedProgress = view.estimatedProgress
            }
        }
        loadingObservation = wv.observe(\.isLoading, options: [.new]) { [weak self] view, _ in
            Task { @MainActor [weak self] in
                self?.isLoading = view.isLoading
            }
        }
        urlObservation = wv.observe(\.url, options: [.new]) { [weak self] view, _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.isSecurePage = (view.url?.scheme?.lowercased() ?? "https") == "https"
            }
        }
        titleObservation = wv.observe(\.title, options: [.new]) { [weak self] view, _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                if let t = view.title?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty {
                    self.headerTitle = t
                }
            }
        }

        self.webView = wv

        let normalizedInitial = SocialURLParser.normalizeDesktopProfileURL(initialURL, platform: platform)
        if SocialURLParser.isAllowedNavigationURL(normalizedInitial, platform: platform) {
            let request = URLRequest(url: normalizedInitial)
            wv.load(request)
        } else {
            statusBanner = StatusBanner(text: "该链接不在支持的安全域名范围内，已阻止加载。", isError: true)
        }

        return wv
    }

    func teardown() {
        isTornDown = true
        progressObservation?.invalidate()
        titleObservation?.invalidate()
        urlObservation?.invalidate()
        loadingObservation?.invalidate()
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: Self.messageHandlerName)
        webView?.stopLoading()
    }

    // MARK: - Extract Current Page

    func extractCurrentPage() async -> SocialCollectedPayload? {
        guard !isExtracting, !hasCompleted, !isTornDown else { return nil }
        guard let webView else {
            statusBanner = StatusBanner(text: "页面尚未准备就绪，请稍后再试。", isError: true)
            return nil
        }

        isExtracting = true
        statusBanner = nil
        defer { isExtracting = false }

        let script = Self.buildCaptureScript(platform: platform.rawValue)
        do {
            let rawResult = try await webView.evaluateJavaScript(script)
            guard !isTornDown, !hasCompleted else { return nil }
            guard let jsonString = rawResult as? String,
                  let data = jsonString.data(using: .utf8),
                  let domPayload = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                statusBanner = StatusBanner(text: "暂未读取到当前页面内容，请等待加载完成后重试。", isError: true)
                return nil
            }

            let resolvedURL = (domPayload["pageUrl"] as? String) ?? webView.url?.absoluteString ?? initialURL.absoluteString
            let parsed = buildCollectedPayload(
                resolvedURL: resolvedURL,
                domPayload: domPayload
            )

            let totalItems = parsed.sections.values.reduce(0) { $0 + $1.items.count }
            let hasProfile = (parsed.profile.nickname?.isEmpty == false) || (parsed.profile.bio?.isEmpty == false)
            if totalItems == 0 && !hasProfile {
                statusBanner = StatusBanner(
                    text: "未提取到主页资料或作品，请先登录/完成滑块验证并进入对方主页后再点击提取。",
                    isError: true
                )
                return nil
            }

            hasCompleted = true
            return parsed
        } catch {
            statusBanner = StatusBanner(
                text: "提取失败：\(error.localizedDescription)",
                isError: true
            )
            return nil
        }
    }

    // MARK: - WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == Self.messageHandlerName,
              let body = message.body as? [String: Any],
              (body["nonce"] as? String) == nonce,
              (body["type"] as? String) == "api",
              let url = body["url"] as? String,
              let bodyText = body["bodyText"] as? String,
              !bodyText.isEmpty else {
            return
        }
        let status = (body["status"] as? Int) ?? 200
        guard (200...299).contains(status) else { return }

        if apiResponses.count >= Self.maxBufferedAPIResponses {
            apiResponses.removeFirst()
        }
        apiResponses.append(CapturedAPIResponse(url: url, status: status, bodyText: bodyText))
        capturedAPICount = apiResponses.count
    }

    // MARK: - WKNavigationDelegate

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url,
              let scheme = url.scheme?.lowercased(),
              !scheme.isEmpty else {
            decisionHandler(.cancel)
            return
        }

        // 对所有 frame（主 frame、iframe、新窗口）统一拦截唤端及非白名单 scheme
        let allowedSchemes: Set<String> = ["http", "https", "about", "blob"]
        guard allowedSchemes.contains(scheme) else {
            decisionHandler(.cancel)
            return
        }

        if scheme == "about" || scheme == "blob" {
            decisionHandler(.allow)
            return
        }

        // 处理 target="_blank" 等新窗口点击：仅在白名单内时于当前页打开
        if navigationAction.targetFrame == nil {
            let isGet = (navigationAction.request.httpMethod ?? "GET").uppercased() == "GET"
            let normalized = SocialURLParser.normalizeDesktopProfileURL(url, platform: platform)
            let isEndpointRewrite = normalized.scheme?.lowercased() != url.scheme?.lowercased()
                || normalized.host?.lowercased() != url.host?.lowercased()
                || normalized.path != url.path
            let loadTarget: URL?
            if isGet,
               isEndpointRewrite,
               SocialURLParser.isAllowedNavigationURL(normalized, platform: platform),
               rewriteCount < 5,
               !rewrittenTargets.contains(normalized.absoluteString) {
                rewrittenTargets.insert(normalized.absoluteString)
                rewriteCount += 1
                loadTarget = normalized
            } else if SocialURLParser.isAllowedNavigationURL(url, platform: platform) {
                loadTarget = url
            } else {
                loadTarget = nil
            }
            decisionHandler(.cancel)
            if let loadTarget {
                DispatchQueue.main.async { [weak self] in
                    self?.webView?.load(URLRequest(url: loadTarget))
                }
            }
            return
        }

        if navigationAction.targetFrame?.isMainFrame == true {
            if !SocialURLParser.isAllowedNavigationURL(url, platform: platform) {
                let blockedHost = url.host ?? url.absoluteString
                statusBanner = StatusBanner(
                    text: "已拦截非白名单域名跳转：\(blockedHost)",
                    isError: true
                )
                decisionHandler(.cancel)
                return
            }
            if (navigationAction.request.httpMethod ?? "GET").uppercased() == "GET" {
                let normalized = SocialURLParser.normalizeDesktopProfileURL(url, platform: platform)
                let isEndpointRewrite = normalized.scheme?.lowercased() != url.scheme?.lowercased()
                    || normalized.host?.lowercased() != url.host?.lowercased()
                    || normalized.path != url.path
                if isEndpointRewrite,
                   SocialURLParser.isAllowedNavigationURL(normalized, platform: platform),
                   rewriteCount < 5,
                   !rewrittenTargets.contains(normalized.absoluteString) {
                    rewrittenTargets.insert(normalized.absoluteString)
                    rewriteCount += 1
                    decisionHandler(.cancel)
                    DispatchQueue.main.async { [weak self] in
                        self?.webView?.load(URLRequest(url: normalized))
                    }
                    return
                }
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        if statusBanner?.isError == true {
            statusBanner = nil
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if isRecoveringFromTermination {
            isRecoveringFromTermination = false
            if statusBanner?.isError == false {
                statusBanner = nil
            }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let nsError = error as NSError
        if nsError.code == NSURLErrorCancelled { return }
        statusBanner = StatusBanner(text: "页面加载失败（\(nsError.localizedDescription)），请检查网络后重试。", isError: true)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        let nsError = error as NSError
        if nsError.code == NSURLErrorCancelled { return }
        statusBanner = StatusBanner(text: "页面加载中断（\(nsError.localizedDescription)），请重试。", isError: true)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard !isTornDown else { return }
        let now = Date()
        processTerminationTimestamps = processTerminationTimestamps.filter {
            now.timeIntervalSince($0) < Self.processTerminationWindowSeconds
        }
        guard processTerminationTimestamps.count < Self.maxProcessTerminationReloads else {
            isRecoveringFromTermination = false
            statusBanner = StatusBanner(
                text: "网页渲染进程反复中断，已停止自动刷新，请关闭后重试。",
                isError: true
            )
            return
        }
        processTerminationTimestamps.append(now)
        isRecoveringFromTermination = true
        statusBanner = StatusBanner(text: "网页渲染进程意外中断，正在自动刷新…", isError: false)
        if webView.url != nil {
            webView.reload()
        } else {
            let normalizedInitial = SocialURLParser.normalizeDesktopProfileURL(initialURL, platform: platform)
            if SocialURLParser.isAllowedNavigationURL(normalizedInitial, platform: platform) {
                webView.load(URLRequest(url: normalizedInitial))
            }
        }
    }

    // MARK: - Unified Parser (API + SSR + DOM)

    private func buildCollectedPayload(
        resolvedURL: String,
        domPayload: [String: Any]
    ) -> SocialCollectedPayload {
        var profile = SocialProfileInfo()
        var coverURLs: [String: String] = [:]

        var postsItems: [SocialSectionItem] = []
        var recommendsItems: [SocialSectionItem] = []
        var likesItems: [SocialSectionItem] = []
        var favoritesItems: [SocialSectionItem] = []

        let signals = domPayload["signals"] as? [String: Any] ?? [:]
        let hasLoginWall = (signals["hasLoginWall"] as? Bool) ?? false
        let domSnapshot = domPayload["domSnapshot"] as? [String: Any] ?? [:]
        let isPrivateHint = (domSnapshot["isPrivateHint"] as? Bool) ?? false

        // 1. 解析拦截到的 API JSON 响应
        for resp in apiResponses {
            guard let data = resp.bodyText.data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                continue
            }
            let lowerURL = resp.url.lowercased()
            switch platform {
            case .douyin:
                parseDouyinAPI(
                    lowerURL: lowerURL,
                    json: json,
                    profile: &profile,
                    posts: &postsItems,
                    recommends: &recommendsItems,
                    likes: &likesItems,
                    favorites: &favoritesItems,
                    coverURLs: &coverURLs
                )
            case .xiaohongshu:
                parseXiaohongshuAPI(
                    lowerURL: lowerURL,
                    json: json,
                    posts: &postsItems,
                    likes: &likesItems,
                    favorites: &favoritesItems,
                    coverURLs: &coverURLs
                )
            case .weibo:
                parseWeiboAPI(
                    lowerURL: lowerURL,
                    json: json,
                    profile: &profile,
                    posts: &postsItems,
                    likes: &likesItems,
                    coverURLs: &coverURLs
                )
            case .unknown:
                break
            }
        }

        // 2. 解析小红书 SSR initialState（补充资料与笔记）
        if platform == .xiaohongshu,
           let ssr = domPayload["ssrState"] as? [String: Any],
           let initialState = ssr["initialState"] as? [String: Any] {
            parseXiaohongshuSSR(
                initialState: initialState,
                profile: &profile,
                posts: &postsItems,
                coverURLs: &coverURLs
            )
        }

        // 3. DOM 兜底（资料 + 列表卡片）
        if let domProfile = domSnapshot["profile"] as? [String: Any] {
            if profile.nickname == nil, let v = Self.nonEmptyString(domProfile["nickname"]) { profile.nickname = v }
            if profile.handle == nil, let v = Self.nonEmptyString(domProfile["handle"]) { profile.handle = v }
            if profile.bio == nil, let v = Self.nonEmptyString(domProfile["bio"]) { profile.bio = v }
            if profile.ipLocation == nil, let v = Self.nonEmptyString(domProfile["ipLocation"]) { profile.ipLocation = v }
        }

        if postsItems.isEmpty, let cards = domSnapshot["cards"] as? [[String: Any]] {
            let prefix = platform == .xiaohongshu ? "xhs_dom" : (platform == .weibo ? "wb_dom" : "dy_dom")
            for (idx, card) in cards.enumerated() {
                let text = Self.nonEmptyString(card["text"]) ?? Self.nonEmptyString(card["title"]) ?? ""
                guard !text.isEmpty else { continue }
                let itemId = "\(prefix)_\(idx + 1)_\(abs(text.hashValue % 100_000))"
                let cover = Self.normalizeImageURL(card["coverUrl"] as? String)
                if let cover { coverURLs[itemId] = cover }
                postsItems.append(
                    SocialSectionItem(
                        id: itemId,
                        title: Self.nonEmptyString(card["title"]),
                        text: String(text.prefix(240)),
                        tags: [],
                        url: Self.safeItemURL(card["url"] as? String, platform: platform),
                        media: cover != nil ? SocialItemMediaMeta(mediaType: .image) : nil
                    )
                )
            }
        }

        let maxItems = max(1, options.maxItemsPerSection)
        var sections: [String: SocialSectionResult] = [:]

        func finalizeSection(
            key: SocialSectionKey,
            requested: Bool,
            supported: Bool,
            rawItems: [SocialSectionItem],
            unsupportedMsg: String = "该平台暂不支持此板块"
        ) -> SocialSectionResult {
            guard supported else {
                return SocialSectionResult(key: key, status: .unsupported, statusMessage: unsupportedMsg, items: [])
            }
            guard requested else {
                return SocialSectionResult(key: key, status: .skipped, statusMessage: "未勾选采集", items: [])
            }
            let deduped = Self.dedupe(rawItems, maxItems: maxItems)
            if !deduped.isEmpty {
                return SocialSectionResult(key: key, status: .collected, statusMessage: "已采集 \(deduped.count) 条\(key.displayName)", items: deduped)
            }
            if hasLoginWall {
                return SocialSectionResult(key: key, status: .loginRequired, statusMessage: "查看「\(key.displayName)」可能需要登录", items: [])
            }
            if key != .posts && isPrivateHint {
                return SocialSectionResult(key: key, status: .private, statusMessage: "对方未公开「\(key.displayName)」列表", items: [])
            }
            return SocialSectionResult(key: key, status: .empty, statusMessage: "当前页未捕获到\(key.displayName)内容", items: [])
        }

        sections[SocialSectionKey.posts.rawValue] = finalizeSection(
            key: .posts,
            requested: options.includePosts,
            supported: true,
            rawItems: postsItems
        )
        sections[SocialSectionKey.recommends.rawValue] = finalizeSection(
            key: .recommends,
            requested: options.includeRecommends,
            supported: platform == .douyin,
            rawItems: recommendsItems,
            unsupportedMsg: "\(platform.displayName)不支持「推荐」板块"
        )
        sections[SocialSectionKey.likes.rawValue] = finalizeSection(
            key: .likes,
            requested: options.includeLikes,
            supported: true,
            rawItems: likesItems
        )
        sections[SocialSectionKey.favorites.rawValue] = finalizeSection(
            key: .favorites,
            requested: options.includeFavorites,
            supported: platform != .weibo,
            rawItems: favoritesItems,
            unsupportedMsg: "微博不支持查看他人收藏列表"
        )

        // 仅登记最终保留进 sections 的条目封面图 URL，供 buildSnapshot 抽样下载至 MediaStore
        let retainedIds = Set(sections.values.flatMap { $0.items.map(\.id) })
        let retainedCoverURLs = coverURLs.filter { retainedIds.contains($0.key) }
        if !retainedCoverURLs.isEmpty {
            SocialEphemeralMediaRegistry.store(coverURLs: retainedCoverURLs)
        }

        return SocialCollectedPayload(
            platform: platform,
            inputUrl: initialURL.absoluteString,
            resolvedUrl: resolvedURL,
            collectedAt: .nowUnixMilliseconds(),
            profile: profile,
            sections: sections
        )
    }

    // MARK: - Platform API Parsers

    private func parseDouyinAPI(
        lowerURL: String,
        json: [String: Any],
        profile: inout SocialProfileInfo,
        posts: inout [SocialSectionItem],
        recommends: inout [SocialSectionItem],
        likes: inout [SocialSectionItem],
        favorites: inout [SocialSectionItem],
        coverURLs: inout [String: String]
    ) {
        if lowerURL.contains("/aweme/v1/web/user/profile/"),
           let user = json["user"] as? [String: Any] {
            if profile.nickname == nil { profile.nickname = Self.nonEmptyString(user["nickname"]) }
            if profile.bio == nil { profile.bio = Self.nonEmptyString(user["signature"]) }
            if profile.ipLocation == nil { profile.ipLocation = Self.nonEmptyString(user["ip_label"]) }
            if profile.handle == nil {
                profile.handle = Self.nonEmptyString(user["unique_id"]) ?? Self.nonEmptyString(user["short_id"])
            }
            if profile.stats.isEmpty {
                var stats: [SocialStatItem] = []
                if let v = Self.formatCount(user["following_count"]) { stats.append(SocialStatItem(label: "关注", value: v)) }
                if let v = Self.formatCount(user["follower_count"]) { stats.append(SocialStatItem(label: "粉丝", value: v)) }
                if let v = Self.formatCount(user["total_favorited"]) { stats.append(SocialStatItem(label: "获赞", value: v)) }
                if let v = Self.formatCount(user["aweme_count"]) { stats.append(SocialStatItem(label: "作品", value: v)) }
                profile.stats = stats
            }
            return
        }

        let rawList = (json["aweme_list"] as? [[String: Any]])
            ?? (json["recommend_list"] as? [[String: Any]])
            ?? ((json["data"] as? [String: Any])?["aweme_list"] as? [[String: Any]])
            ?? []
        guard !rawList.isEmpty else { return }

        var parsed: [SocialSectionItem] = []
        for entry in rawList {
            let e = (entry["aweme_info"] as? [String: Any]) ?? (entry["aweme"] as? [String: Any]) ?? entry
            let awemeId = Self.nonEmptyString(e["aweme_id"]) ?? Self.nonEmptyString(e["item_id"]) ?? ""
            guard !awemeId.isEmpty else { continue }
            let itemId = "dy_\(awemeId)"
            let desc = Self.nonEmptyString(e["desc"]) ?? Self.nonEmptyString(e["preview_title"]) ?? "（无文案作品）"
            let stats = e["statistics"] as? [String: Any]
            let likesText = Self.formatCount(stats?["digg_count"])
            var tags: [String] = []
            if let textExtra = e["text_extra"] as? [[String: Any]] {
                for te in textExtra {
                    if let name = Self.nonEmptyString(te["hashtag_name"]) {
                        tags.append(name)
                    }
                }
            }

            let isImageSet = (e["aweme_type"] as? Int) == 68 || ((e["images"] as? [[String: Any]])?.isEmpty == false)
            var cover: String?
            if let images = e["images"] as? [[String: Any]], let first = images.first,
               let urlList = first["url_list"] as? [String] {
                cover = urlList.compactMap { Self.normalizeImageURL($0) }.first
            } else if let video = e["video"] as? [String: Any],
                      let coverObj = video["cover"] as? [String: Any],
                      let urlList = coverObj["url_list"] as? [String] {
                cover = urlList.compactMap { Self.normalizeImageURL($0) }.first
            }
            if let cover { coverURLs[itemId] = cover }

            parsed.append(
                SocialSectionItem(
                    id: itemId,
                    text: String(desc.prefix(240)),
                    likesText: likesText,
                    tags: Array(tags.prefix(8)),
                    url: isImageSet ? "https://www.douyin.com/note/\(awemeId)" : "https://www.douyin.com/video/\(awemeId)",
                    media: SocialItemMediaMeta(
                        mediaType: isImageSet ? .imageSet : .video,
                        isPinned: (e["is_top"] as? Int) == 1
                    )
                )
            )
        }

        if lowerURL.contains("/aweme/v1/web/aweme/post") {
            posts.append(contentsOf: parsed)
        } else if lowerURL.contains("/aweme/v1/web/aweme/favorite") {
            likes.append(contentsOf: parsed)
        } else if lowerURL.contains("/aweme/v1/web/aweme/listcollection") {
            favorites.append(contentsOf: parsed)
        } else if lowerURL.contains("recommend") || lowerURL.contains("repost") || lowerURL.contains("forward") || lowerURL.contains("familiar") {
            recommends.append(contentsOf: parsed)
        }
    }

    private func parseXiaohongshuAPI(
        lowerURL: String,
        json: [String: Any],
        posts: inout [SocialSectionItem],
        likes: inout [SocialSectionItem],
        favorites: inout [SocialSectionItem],
        coverURLs: inout [String: String]
    ) {
        let dataObj = (json["data"] as? [String: Any]) ?? json
        guard let notes = dataObj["notes"] as? [[String: Any]], !notes.isEmpty else { return }
        let items = parseXiaohongshuNotes(notes, coverURLs: &coverURLs)
        if lowerURL.contains("/user_posted") {
            posts.append(contentsOf: items)
        } else if lowerURL.contains("/like/page") {
            likes.append(contentsOf: items)
        } else if lowerURL.contains("/collect/page") {
            favorites.append(contentsOf: items)
        }
    }

    private func parseXiaohongshuSSR(
        initialState: [String: Any],
        profile: inout SocialProfileInfo,
        posts: inout [SocialSectionItem],
        coverURLs: inout [String: String]
    ) {
        guard let user = initialState["user"] as? [String: Any] else { return }
        if let pageData = user["userPageData"] as? [String: Any],
           let basic = pageData["basicInfo"] as? [String: Any] {
            if profile.nickname == nil { profile.nickname = Self.nonEmptyString(basic["nickname"]) }
            if profile.handle == nil { profile.handle = Self.nonEmptyString(basic["redId"]) }
            if profile.bio == nil { profile.bio = Self.nonEmptyString(basic["desc"]) }
            if profile.ipLocation == nil { profile.ipLocation = Self.nonEmptyString(basic["ipLocation"]) }
        }
        if let notesBuckets = user["notes"] as? [Any] {
            var flat: [[String: Any]] = []
            for bucket in notesBuckets {
                if let arr = bucket as? [[String: Any]] {
                    flat.append(contentsOf: arr)
                } else if let obj = bucket as? [String: Any] {
                    flat.append(obj)
                }
            }
            if !flat.isEmpty {
                posts.append(contentsOf: parseXiaohongshuNotes(flat, coverURLs: &coverURLs))
            }
        }
    }

    private func parseXiaohongshuNotes(
        _ notes: [[String: Any]],
        coverURLs: inout [String: String]
    ) -> [SocialSectionItem] {
        var items: [SocialSectionItem] = []
        for raw in notes {
            let n = (raw["noteCard"] as? [String: Any]) ?? (raw["note_card"] as? [String: Any]) ?? raw
            let noteId = Self.nonEmptyString(n["note_id"]) ?? Self.nonEmptyString(n["noteId"]) ?? Self.nonEmptyString(raw["id"]) ?? ""
            let title = Self.nonEmptyString(n["display_title"]) ?? Self.nonEmptyString(n["displayTitle"]) ?? Self.nonEmptyString(n["title"])
            let desc = Self.nonEmptyString(n["desc"]) ?? title ?? ""
            let interact = (n["interact_info"] as? [String: Any]) ?? (n["interactInfo"] as? [String: Any])
            let likesText = Self.formatCount(interact?["liked_count"] ?? interact?["likedCount"])
            let coverObj = n["cover"] as? [String: Any]
            let coverURL = Self.normalizeImageURL((coverObj?["url_default"] as? String) ?? (coverObj?["url_pre"] as? String) ?? (coverObj?["url"] as? String))

            guard !desc.isEmpty || coverURL != nil else { continue }
            let itemId = noteId.isEmpty ? "xhs_\(items.count)_\(abs(desc.hashValue % 100_000))" : "xhs_\(noteId)"
            if let coverURL { coverURLs[itemId] = coverURL }
            let isVideo = (n["type"] as? String) == "video"

            items.append(
                SocialSectionItem(
                    id: itemId,
                    title: title,
                    text: String(desc.prefix(240)),
                    likesText: likesText,
                    tags: [],
                    url: noteId.isEmpty ? nil : "https://www.xiaohongshu.com/explore/\(noteId)",
                    media: SocialItemMediaMeta(mediaType: isVideo ? .video : (coverURL != nil ? .image : .text))
                )
            )
        }
        return items
    }

    private func parseWeiboAPI(
        lowerURL: String,
        json: [String: Any],
        profile: inout SocialProfileInfo,
        posts: inout [SocialSectionItem],
        likes: inout [SocialSectionItem],
        coverURLs: inout [String: String]
    ) {
        let data = (json["data"] as? [String: Any]) ?? json

        if lowerURL.contains("/ajax/profile/info"), let user = data["user"] as? [String: Any] {
            if profile.nickname == nil { profile.nickname = Self.nonEmptyString(user["screen_name"]) }
            if profile.bio == nil { profile.bio = Self.nonEmptyString(user["description"]) }
            if profile.ipLocation == nil { profile.ipLocation = Self.nonEmptyString(user["location"]) }
            return
        }

        if lowerURL.contains("/ajax/statuses/mymblog") || lowerURL.contains("/ajax/statuses/likelist") {
            guard let list = data["list"] as? [[String: Any]] else { return }
            let isLikes = lowerURL.contains("/likelist")
            for status in list {
                let id = Self.nonEmptyString(status["idstr"]) ?? ""
                let text = Self.stripHTML(Self.nonEmptyString(status["text_raw"]) ?? Self.nonEmptyString(status["text"]) ?? "")
                guard !text.isEmpty else { continue }
                let itemId = id.isEmpty ? "wb_\(posts.count + likes.count)_\(abs(text.hashValue % 100_000))" : "wb_\(id)"
                let likesText = Self.formatCount(status["attitudes_count"])
                let isRepost = status["retweeted_status"] != nil
                let item = SocialSectionItem(
                    id: itemId,
                    text: String(text.prefix(240)),
                    likesText: likesText,
                    tags: [],
                    isRepost: isRepost ? true : nil,
                    media: SocialItemMediaMeta(mediaType: .text)
                )
                if isLikes { likes.append(item) } else { posts.append(item) }
            }
            return
        }

        if lowerURL.contains("/api/container/getindex") {
            if let userInfo = data["userInfo"] as? [String: Any] {
                if profile.nickname == nil { profile.nickname = Self.nonEmptyString(userInfo["screen_name"]) }
                if profile.bio == nil { profile.bio = Self.nonEmptyString(userInfo["description"]) }
            }
            if let cards = data["cards"] as? [[String: Any]] {
                for card in cards {
                    guard let mblog = card["mblog"] as? [String: Any] else { continue }
                    let id = Self.nonEmptyString(mblog["idstr"]) ?? ""
                    let text = Self.stripHTML(Self.nonEmptyString(mblog["text_raw"]) ?? Self.nonEmptyString(mblog["text"]) ?? "")
                    guard !text.isEmpty else { continue }
                    let itemId = id.isEmpty ? "wb_\(posts.count)_\(abs(text.hashValue % 100_000))" : "wb_\(id)"
                    var coverURL: String?
                    if let pics = mblog["pics"] as? [[String: Any]], let first = pics.first {
                        coverURL = Self.normalizeImageURL(first["url"] as? String)
                    }
                    if let coverURL { coverURLs[itemId] = coverURL }
                    posts.append(
                        SocialSectionItem(
                            id: itemId,
                            text: String(text.prefix(240)),
                            likesText: Self.formatCount(mblog["attitudes_count"]),
                            tags: [],
                            isRepost: mblog["retweeted_status"] != nil ? true : nil,
                            media: SocialItemMediaMeta(mediaType: coverURL != nil ? .image : .text)
                        )
                    )
                }
            }
        }
    }

    // MARK: - Helpers

    private static func dedupe(_ items: [SocialSectionItem], maxItems: Int) -> [SocialSectionItem] {
        var seenIds = Set<String>()
        var seenText = Set<String>()
        var out: [SocialSectionItem] = []
        for item in items {
            let key = "\(item.title ?? "")|\(item.text)".prefix(100)
            if !item.id.isEmpty && seenIds.contains(item.id) { continue }
            if item.id.isEmpty && seenText.contains(String(key)) { continue }
            if !item.id.isEmpty { seenIds.insert(item.id) }
            seenText.insert(String(key))
            out.append(item)
            if out.count >= maxItems { break }
        }
        return out
    }

    private static func nonEmptyString(_ value: Any?) -> String? {
        guard let str = value as? String else { return nil }
        let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    private static func stripHTML(_ raw: String) -> String {
        raw.replacingOccurrences(of: #"<[^>]+>"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func formatCount(_ value: Any?) -> String? {
        if let num = value as? Int {
            if num >= 10_000 {
                let val = Double(num) / 10_000.0
                return String(format: val.truncatingRemainder(dividingBy: 1) == 0 ? "%.0f万" : "%.1f万", val)
            }
            return String(num)
        }
        if let str = value as? String {
            return nonEmptyString(str)
        }
        return nil
    }

    private static func normalizeImageURL(_ raw: String?) -> String? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
            return nil
        }
        let candidate = raw.hasPrefix("//") ? "https:\(raw)" : raw
        guard let url = URL(string: candidate), SocialURLParser.isAllowedImageURL(url) else {
            return nil
        }
        return url.absoluteString
    }

    private static func safeItemURL(_ raw: String?, platform: SocialPlatform) -> String? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              let url = URL(string: raw),
              SocialURLParser.isAllowedNavigationURL(url, platform: platform) else {
            return nil
        }
        return url.absoluteString
    }

    // MARK: - Injected JavaScript

    private static func buildNetworkHookScript(nonce: String) -> String {
        let escapedNonce = nonce.replacingOccurrences(of: "'", with: "")
        return """
        (function(){
          try {
            var NONCE = '\(escapedNonce)';
            if (window.__scHookInstalled) return;
            window.__scHookInstalled = true;
            var MAX_BODY = 1572864;
            var PATTERNS = [
              '/aweme/v1/web/user/profile/',
              '/aweme/v1/web/aweme/post',
              '/aweme/v1/web/aweme/favorite',
              '/aweme/v1/web/aweme/listcollection',
              '/aweme/v1/web/aweme/recommend',
              '/aweme/v1/web/aweme/familiar',
              '/aweme/v1/web/aweme/repost',
              '/aweme/v1/web/aweme/forward',
              '/api/sns/web/v1/user_posted',
              '/api/sns/web/v1/note/like/page',
              '/api/sns/web/v1/note/collect/page',
              '/api/sns/web/v2/note/collect/page',
              '/ajax/profile/info',
              '/ajax/profile/detail',
              '/ajax/statuses/mymblog',
              '/ajax/statuses/likelist',
              '/api/container/getIndex',
              '/api/container/getindex'
            ];
            function matched(u) {
              if (!u || typeof u !== 'string') return false;
              var lu = u.toLowerCase();
              for (var i = 0; i < PATTERNS.length; i++) {
                if (lu.indexOf(PATTERNS[i].toLowerCase()) !== -1) return true;
              }
              return false;
            }
            function emit(url, status, text) {
              try {
                var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.\(messageHandlerName);
                if (!h || !text || text.length > MAX_BODY) return;
                var t = text.trim();
                if (t[0] !== '{' && t[0] !== '[') return;
                h.postMessage({ type: 'api', nonce: NONCE, url: String(url), status: Number(status || 200), bodyText: t });
              } catch (e) {}
            }
            var origFetch = window.fetch;
            if (typeof origFetch === 'function') {
              window.fetch = function() {
                var reqUrl = '';
                try { var a0 = arguments[0]; reqUrl = typeof a0 === 'string' ? a0 : (a0 && a0.url) || ''; } catch (e) {}
                return origFetch.apply(this, arguments).then(function(resp) {
                  try {
                    var full = (resp && resp.url) || reqUrl;
                    if (resp && resp.ok && matched(full)) {
                      resp.clone().text().then(function(txt){ emit(full, resp.status, txt); }).catch(function(){});
                    }
                  } catch (e) {}
                  return resp;
                });
              };
            }
            var origOpen = XMLHttpRequest.prototype.open;
            var origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.open = function(m, u) {
              try { this.__scUrl = String(u || ''); } catch (e) {}
              return origOpen.apply(this, arguments);
            };
            XMLHttpRequest.prototype.send = function() {
              var x = this;
              try {
                x.addEventListener('load', function() {
                  try {
                    var u = x.responseURL || x.__scUrl || '';
                    if (x.status >= 200 && x.status < 300 && matched(u)) {
                      var rt = x.responseType || '';
                      if (rt === '' || rt === 'text') emit(u, x.status, x.responseText || '');
                      else if (rt === 'json' && x.response) emit(u, x.status, JSON.stringify(x.response));
                    }
                  } catch (e) {}
                });
              } catch (e) {}
              return origSend.apply(this, arguments);
            };
          } catch (e) {}
        })();
        """
    }

    private static func buildCaptureScript(platform: String) -> String {
        let escapedPlatform = platform.replacingOccurrences(of: "'", with: "")
        return """
        (function(){
          var PLATFORM = '\(escapedPlatform)';
          var url = String(window.location.href || '');
          var title = String(document.title || '');
          var bodyText = String((document.body && document.body.innerText) || '').slice(0, 3000);
          var combined = title + '\\n' + bodyText;

          var hasCaptcha = /验证码|安全验证|人机验证|拖动滑块|完成拼图|旋转图片|环境异常|访问频次过高/.test(combined)
            || /captcha|verifycenter|sec\\.douyin|baxia/i.test(url);
          var hasLoginWall = /扫码登录|请先登录|登录后查看更多|立即登录|手机验证码登录|账号登录|登录\\/注册/.test(combined)
            || /passport\\.weibo\\.com|login\\.sina\\.com\\.cn|\\/login\\b/i.test(url);
          var isPrivateHint = /设为私密|已设为私密|暂不公开|隐私保护|内容不可见|私密账号|对方已隐藏|仅自己可见|暂无权限/.test(bodyText);

          function pick(sels) {
            for (var i = 0; i < sels.length; i++) {
              var el = document.querySelector(sels[i]);
              var t = el && (el.textContent || '').replace(/\\s+/g, ' ').trim();
              if (t) return t;
            }
            return undefined;
          }

          var profile = {};
          var cards = [];
          var ssrState = null;

          if (PLATFORM === 'douyin') {
            profile.nickname = pick(['[data-e2e="user-info"] h1', 'main h1', 'h1', '.nickname', '[class*="user-name"]']);
            profile.bio = pick(['[data-e2e="user-info-desc"]', '[class*="signature"]', '[class*="desc"]']);
            var ipm = bodyText.match(/IP属地[:：]\\s*([^\\s\\n]+)/);
            if (ipm) profile.ipLocation = ipm[1];
            var hm = bodyText.match(/抖音号[:：]\\s*([A-Za-z0-9._-]+)/);
            if (hm) profile.handle = hm[1];
            var dyLinks = document.querySelectorAll('a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"]');
            var dySeen = {};
            for (var i = 0; i < dyLinks.length && cards.length < 30; i++) {
              var a = dyLinks[i];
              var txt = (a.textContent || '').replace(/\\s+/g, ' ').trim();
              if (txt.length < 2) continue;
              var key = txt.slice(0, 60);
              if (dySeen[key]) continue;
              dySeen[key] = true;
              var img = a.querySelector('img');
              cards.push({ text: txt.slice(0, 200), url: a.href || undefined, coverUrl: img ? img.src : undefined });
            }
          } else if (PLATFORM === 'xiaohongshu') {
            profile.nickname = pick(['.user-name', '[class*="user-nickname"]', 'main h1', 'h1']);
            profile.bio = pick(['.user-desc', '[class*="user-desc"]']);
            var rid = pick(['.user-redId', '[class*="user-redId"]']);
            if (rid) profile.handle = rid.replace(/小红书号[:：]\\s*/i, '').trim();
            var xip = pick(['.user-IP', '[class*="user-IP"]']);
            if (xip) profile.ipLocation = xip.replace(/IP属地[:：]\\s*/i, '').trim();
            try {
              if (window.__INITIAL_STATE__ && typeof window.__INITIAL_STATE__ === 'object') {
                ssrState = { initialState: window.__INITIAL_STATE__ };
              }
            } catch (e) {}
            var xCards = document.querySelectorAll('section.note-item, .note-item, [class*="note-item"]');
            var xSeen = {};
            for (var j = 0; j < xCards.length && cards.length < 30; j++) {
              var xc = xCards[j];
              var tEl = xc.querySelector('.title, .footer .title, a.title');
              var xTitle = tEl ? (tEl.textContent || '').replace(/\\s+/g, ' ').trim() : '';
              var xText = xTitle || (xc.textContent || '').replace(/\\s+/g, ' ').trim();
              if (xText.length < 2) continue;
              var xKey = xText.slice(0, 60);
              if (xSeen[xKey]) continue;
              xSeen[xKey] = true;
              var xa = xc.querySelector('a[href*="/explore/"]');
              var xImg = xc.querySelector('img');
              cards.push({ title: xTitle ? xTitle.slice(0, 120) : undefined, text: xText.slice(0, 240), url: xa ? xa.href : undefined, coverUrl: xImg ? xImg.src : undefined });
            }
          } else if (PLATFORM === 'weibo') {
            profile.nickname = pick(['[class*="ProfileHeader_name"]', '.profile-name', '.txt-shadow', 'h1']);
            profile.bio = pick(['[class*="ProfileHeader_intro"]', '[class*="ProfileHeader_desc"]', '.profile-desc', '.item-info-page .m-text-cut']);
            var wip = bodyText.match(/IP属地[:：]\\s*([^\\s\\n]+)/);
            if (wip) profile.ipLocation = wip[1];
            var wCards = document.querySelectorAll('article, [class*="Feed_body"], .wb-text, .weibo-text');
            var wSeen = {};
            for (var k = 0; k < wCards.length && cards.length < 30; k++) {
              var wc = wCards[k];
              var wText = (wc.textContent || '').replace(/\\s+/g, ' ').trim();
              if (wText.length < 4) continue;
              var wKey = wText.slice(0, 60);
              if (wSeen[wKey]) continue;
              wSeen[wKey] = true;
              var wImg = wc.querySelector('img');
              cards.push({ text: wText.slice(0, 240), coverUrl: wImg ? wImg.src : undefined });
            }
          }

          var safeSsr = null;
          if (ssrState) {
            try {
              var s = JSON.stringify(ssrState);
              if (s.length <= 1500000) safeSsr = JSON.parse(s);
            } catch (e) {}
          }

          return JSON.stringify({
            pageUrl: url,
            pageTitle: title,
            signals: { hasLoginWall: hasLoginWall, hasCaptcha: hasCaptcha },
            ssrState: safeSsr,
            domSnapshot: { profile: profile, cards: cards, isPrivateHint: isPrivateHint }
          });
        })();
        """
    }
}
