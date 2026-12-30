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

/// 传给纯登录模式 `SocialLoginCollectorSheet` 的单次弹出参数（配合 `.sheet(item:)` 使用）。
public struct SocialPlatformLoginPresentation: Identifiable {
    public let id = UUID()
    public let platform: SocialPlatform

    public init(platform: SocialPlatform) {
        self.platform = platform
    }
}

/// 全应用唯一按需创建的隔离社媒登录与主页提取 Sheet。
/// - `.collect` 模式：顶部采用纯原生 SwiftUI OS 26 Liquid Glass 工具栏（左「取消」、中平台名与进度、右「提取此页/提取当前页」）。
/// - `.loginOnly` 模式：极简纯登录视图（居中标题 `登录抖音/小红书/微博` + 右侧唯一 `完成` 按钮，绝不注入任何采集脚本）。
public struct SocialLoginCollectorSheet: View {
    public enum SheetMode: Sendable, Equatable {
        case collect
        case loginOnly
    }

    private let mode: SheetMode
    private let initialURL: URL
    private let platform: SocialPlatform
    private let options: SocialCollectOptions
    private let onCompleted: ((SocialCollectedPayload) -> Void)?
    private let onCancel: (() -> Void)?
    private let onCompletedLogin: (() -> Void)?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @StateObject private var controller: SocialCollectorController
    @State private var isCollectNoticeDismissed = false

    public init(
        initialURL: URL,
        platform: SocialPlatform,
        options: SocialCollectOptions,
        onCompleted: @escaping (SocialCollectedPayload) -> Void,
        onCancel: @escaping () -> Void
    ) {
        self.mode = .collect
        self.initialURL = initialURL
        self.platform = platform
        self.options = options
        self.onCompleted = onCompleted
        self.onCancel = onCancel
        self.onCompletedLogin = nil
        _controller = StateObject(
            wrappedValue: SocialCollectorController(
                mode: .collect,
                initialURL: initialURL,
                platform: platform,
                options: options
            )
        )
    }

    /// 独立纯登录模式便捷构造器：绝不注入采集 `WKUserScript`、不注册 `WKScriptMessageHandler`。
    public init(
        loginPlatform platform: SocialPlatform,
        onCompletedLogin: @escaping () -> Void
    ) {
        let entryURL = SocialURLParser.loginEntryURL(for: platform)
        let defaultOptions = SocialCollectOptions(ownerType: .contact)
        self.mode = .loginOnly
        self.initialURL = entryURL
        self.platform = platform
        self.options = defaultOptions
        self.onCompleted = nil
        self.onCancel = nil
        self.onCompletedLogin = onCompletedLogin
        _controller = StateObject(
            wrappedValue: SocialCollectorController(
                mode: .loginOnly,
                initialURL: entryURL,
                platform: platform,
                options: defaultOptions
            )
        )
    }

    private var loginTitle: String {
        "登录\(platform.displayName)"
    }

    public var body: some View {
        NavigationStack {
            ZStack(alignment: .bottom) {
                IsolatedCollectorWebView(controller: controller)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .ignoresSafeArea(edges: .bottom)

                if mode == .loginOnly {
                    VStack(spacing: 8) {
                        if let banner = controller.statusBanner, banner.isError {
                            statusBannerView(banner)
                        }
                        loginHintBar
                    }
                    .padding(.horizontal, 16)
                    .padding(.bottom, 16)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                } else if let banner = controller.statusBanner {
                    statusBannerView(banner)
                        .padding(.horizontal, 16)
                        .padding(.bottom, 16)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                } else if !isCollectNoticeDismissed {
                    collectNoticeBar
                        .padding(.horizontal, 16)
                        .padding(.bottom, 16)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .overlay(alignment: .top) {
                if mode == .loginOnly && controller.isLoading {
                    GeometryReader { proxy in
                        Rectangle()
                            .fill(SeeCueColor.accent)
                            .frame(width: max(proxy.size.width * 0.08, proxy.size.width * controller.estimatedProgress), height: 2)
                            .animation(.linear(duration: 0.16), value: controller.estimatedProgress)
                    }
                    .frame(height: 2)
                    .allowsHitTesting(false)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(SeeCueColor.canvas)
            .animation(reduceMotion ? .easeInOut(duration: 0.14) : .snappy(duration: 0.24), value: controller.statusBanner)
            .animation(reduceMotion ? .easeInOut(duration: 0.14) : .snappy(duration: 0.24), value: controller.detectedLogin)
            .navigationTitle(mode == .loginOnly ? loginTitle : platform.displayName)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                if mode == .loginOnly {
                    ToolbarItem(placement: .principal) {
                        Text(loginTitle)
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(1)
                    }

                    ToolbarItem(placement: .confirmationAction) {
                        if controller.detectedLogin {
                            Button("完成") {
                                controller.teardown()
                                onCompletedLogin?()
                            }
                            .buttonStyle(.glassProminent)
                            .tint(SeeCueColor.accent)
                        } else {
                            Button("完成") {
                                controller.teardown()
                                onCompletedLogin?()
                            }
                        }
                    }
                } else {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消") {
                            controller.teardown()
                            onCancel?()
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
                                    onCompleted?(payload)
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
        }
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        .interactiveDismissDisabled(true)
        #endif
        #if os(macOS)
        .frame(
            minWidth: 760,
            idealWidth: mode == .loginOnly ? 860 : 880,
            minHeight: mode == .loginOnly ? 560 : 580,
            idealHeight: mode == .loginOnly ? 660 : 680
        )
        #endif
        .onDisappear {
            controller.teardown()
        }
    }

    private func statusBannerView(_ banner: SocialCollectorController.StatusBanner) -> some View {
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
    }

    private var loginHintBar: some View {
        HStack(spacing: 7) {
            if controller.detectedLogin {
                Circle()
                    .fill(SeeCueColor.success)
                    .frame(width: 6, height: 6)
                Text("已检测到登录状态，点右上角「完成」即可返回")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    Text("完成登录后，点右上角「完成」返回")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSecondary)
                    Text("登录态仅留本机隔离网页空间，不上传云端")
                        .font(.caption2)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 9)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private var collectNoticeBar: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: "lock.shield")
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgMuted)
                .padding(.top, 1)
            Text("仅限整理公开或你合法可见的信息，请尊重他人隐私并遵守平台规范。登录态仅留本机。")
                .font(.caption2)
                .foregroundStyle(SeeCueColor.fgSecondary)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            Button {
                withAnimation(reduceMotion ? .easeInOut(duration: 0.14) : .snappy(duration: 0.2)) {
                    isCollectNoticeDismissed = true
                }
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .frame(width: 20, height: 20)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("收起提示")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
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
        let pageUrl: String?
        let postData: String?
        let byteCount: Int
    }

    private struct DouyinTargetContext {
        let selfSecUid: String?
        let selfUid: String?
        let pinnedInitialSecUid: String?
        let pageSecUid: String?
        let targetSecUid: String?
        let allowExplicitSelfTarget: Bool
        let isSelfModeTarget: Bool
    }

    private struct DouyinParseResult {
        let allowDomFallback: Bool
        let safeResolvedURL: String
    }

    private struct DouyinIdentityParams {
        var secUids: [String] = []
        var uids: [String] = []
        var hasEmptySecUidParam: Bool = false
        var hasEmptyPrimarySecUserId: Bool = false
    }

    private static let messageHandlerName = "scCollector"
    private static let maxBufferedAPIResponses = 80
    private static let maxAPIBodyBytes = 1_572_864
    private static let maxAPIPageURLLength = 4096
    private static let maxAPIPostDataLength = 65_536
    private static let maxTotalBufferedAPIBytes = 16 * 1024 * 1024
    private static let maxProcessTerminationReloads = 2
    private static let processTerminationWindowSeconds: TimeInterval = 60

    private static let douyinRecommendPaths: [String] = [
        "/aweme/v1/web/aweme/recommend",
        "/aweme/v1/web/aweme/familiar",
        "/aweme/v1/web/aweme/repost",
        "/aweme/v1/web/aweme/forward",
        "/aweme/v1/web/social/recommend",
        "/aweme/v1/web/repost/",
        "/aweme/v1/web/recommend/item",
        "/aweme/v1/web/user/repost",
        "/aweme/v1/web/profile/recommend",
    ]

    private static let douyinExcludedRecommendSubstrings: [String] = [
        "/user/recommend",
        "/familiar/feed",
        "/web/feed",
        "/aweme/post",
        "/aweme/favorite",
        "/aweme/listcollection",
        "/user/profile",
    ]

    private static let douyinSecUidParamKeys: Set<String> = [
        "sec_user_id", "secUserId", "sec_uid", "secUid",
        "to_sec_uid", "toSecUid",
        "target_sec_uid", "targetSecUid",
        "target_sec_user_id", "targetSecUserId",
        "owner_sec_uid", "ownerSecUid",
        "sec_target_uid", "secTargetUid",
    ]

    private static let douyinPrimarySecUidParamKeys: Set<String> = [
        "sec_user_id", "secUserId", "sec_uid", "secUid",
    ]

    private static let douyinUidParamKeys: Set<String> = [
        "user_id", "userId", "uid",
        "to_user_id", "toUserId",
        "target_user_id", "targetUserId",
        "owner_uid", "ownerUid",
    ]

    private static let douyinAwemeListKeys: [String] = [
        "aweme_list",
        "recommend_list",
        "recommend_item_list",
        "repost_list",
        "forward_list",
        "familiar_list",
        "item_list",
        "feed_list",
        "cards",
        "items",
        "list",
    ]

    private static let douyinAwemeUnwrapKeys: [String] = [
        "aweme_info",
        "aweme",
        "aweme_detail",
        "origin_aweme",
        "forward_aweme",
        "repost_aweme",
        "item_info",
        "recommend_aweme",
        "item",
    ]

    let mode: SocialLoginCollectorSheet.SheetMode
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
    @Published var detectedLogin: Bool = false
    @Published var statusBanner: StatusBanner?

    private weak var webView: WKWebView?
    private let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "")
    private var apiResponses: [CapturedAPIResponse] = []
    private var bufferedAPIBytes: Int = 0
    private var rewrittenTargets: Set<String> = []
    private var rewriteCount: Int = 0
    private var isTornDown: Bool = false
    private var detectedSelfSecUid: String?
    private var detectedSelfUid: String?
    private var initialTargetSecUid: String?
    private var resolvedInitialTargetSecUid: String?
    private var processTerminationTimestamps: [Date] = []
    private var isRecoveringFromTermination: Bool = false
    private var loginPollTask: Task<Void, Never>?
    private var progressObservation: NSKeyValueObservation?
    private var titleObservation: NSKeyValueObservation?
    private var urlObservation: NSKeyValueObservation?
    private var loadingObservation: NSKeyValueObservation?

    init(
        mode: SocialLoginCollectorSheet.SheetMode = .collect,
        initialURL: URL,
        platform: SocialPlatform,
        options: SocialCollectOptions
    ) {
        self.mode = mode
        self.initialURL = initialURL
        self.platform = platform
        self.options = options
        self.headerTitle = mode == .loginOnly ? "登录\(platform.displayName)" : "\(platform.displayName)主页"
        if mode == .collect && platform == .douyin {
            let normalized = SocialURLParser.normalizeDesktopProfileURL(initialURL, platform: .douyin)
            self.initialTargetSecUid = SocialURLParser.extractDouyinSecUid(from: normalized.absoluteString)
                ?? SocialURLParser.extractDouyinSecUid(from: initialURL.absoluteString)
        }
        super.init()
    }

    func makeWebView() -> WKWebView {
        if let existing = webView { return existing }

        let contentController = WKUserContentController()
        // 纯登录模式绝不注入采集 WKUserScript、绝不注册 WKScriptMessageHandler
        if mode == .collect {
            contentController.add(self, name: Self.messageHandlerName)
            let hookScript = WKUserScript(
                source: Self.buildNetworkHookScript(nonce: nonce),
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
            contentController.addUserScript(hookScript)
        }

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

        if mode == .loginOnly {
            startLoginStatePolling()
        }

        return wv
    }

    func teardown() {
        guard !isTornDown else { return }
        isTornDown = true
        loginPollTask?.cancel()
        loginPollTask = nil
        progressObservation?.invalidate()
        titleObservation?.invalidate()
        urlObservation?.invalidate()
        loadingObservation?.invalidate()
        if mode == .collect {
            webView?.configuration.userContentController.removeScriptMessageHandler(forName: Self.messageHandlerName)
        }
        webView?.stopLoading()
    }

    private func startLoginStatePolling() {
        loginPollTask?.cancel()
        loginPollTask = Task { @MainActor [weak self] in
            guard let self else { return }
            await self.refreshLoginState()
            while !Task.isCancelled && !self.isTornDown {
                try? await Task.sleep(for: .seconds(2))
                guard !Task.isCancelled && !self.isTornDown else { break }
                await self.refreshLoginState()
            }
        }
    }

    private func refreshLoginState() async {
        guard mode == .loginOnly, !isTornDown else { return }
        let dataStore = WebKitSocialCollectorService.makeIsolatedDataStore()
        let cookies = await dataStore.httpCookieStore.allCookies()
        guard !isTornDown else { return }
        let loggedIn = WebKitSocialCollectorService.hasValidLoginCookies(cookies, for: platform)
        if detectedLogin != loggedIn {
            detectedLogin = loggedIn
        }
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

            if platform == .douyin {
                let ctx = resolveDouyinTargetContext(for: resolvedURL)
                if !ctx.isSelfModeTarget {
                    if !ctx.allowExplicitSelfTarget && (
                        SocialURLParser.isDouyinSelfPath(resolvedURL)
                        || (ctx.selfSecUid != nil && ctx.pageSecUid == ctx.selfSecUid)
                    ) {
                        statusBanner = StatusBanner(
                            text: options.ownerType == .selfProfile
                                ? "当前页面停留在你的主账号抖音主页，与目标小号不一致，请返回小号主页后再点击提取。"
                                : "当前页面停留在你自己的抖音主页，请返回对方主页后再点击提取。",
                            isError: true
                        )
                        return nil
                    }
                    if let pinned = ctx.pinnedInitialSecUid, let pSec = ctx.pageSecUid, pSec != pinned {
                        statusBanner = StatusBanner(
                            text: "当前页面与最初打开的目标抖音主页不一致，请返回目标主页后再提取。",
                            isError: true
                        )
                        return nil
                    }
                } else if options.ownerType == .selfProfile,
                          SocialURLParser.isDouyinSelfPath(initialURL.absoluteString),
                          let pSec = ctx.pageSecUid,
                          ctx.selfSecUid == nil || pSec != ctx.selfSecUid {
                    statusBanner = StatusBanner(
                        text: "当前页面停留在他人抖音主页，请返回你自己的主页后再点击提取。",
                        isError: true
                    )
                    return nil
                }
            }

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
              message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any],
              (body["nonce"] as? String) == nonce,
              (body["type"] as? String) == "api",
              let url = body["url"] as? String,
              let parsedURL = URL(string: url),
              SocialURLParser.isAllowedNavigationURL(parsedURL, platform: platform),
              let bodyText = body["bodyText"] as? String,
              !bodyText.isEmpty else {
            return
        }
        let status = (body["status"] as? Int) ?? 200
        guard (200...299).contains(status) else { return }

        let bodyByteCount = bodyText.utf8.count
        guard bodyByteCount <= Self.maxAPIBodyBytes else { return }

        let rawPageUrl = (body["pageUrl"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let pageUrl: String? = {
            guard let s = rawPageUrl, !s.isEmpty else { return nil }
            return s.count > Self.maxAPIPageURLLength ? String(s.prefix(Self.maxAPIPageURLLength)) : s
        }()
        let rawPostData = body["postData"] as? String
        let postData: String? = {
            guard let s = rawPostData, !s.isEmpty else { return nil }
            return s.count > Self.maxAPIPostDataLength ? String(s.prefix(Self.maxAPIPostDataLength)) : s
        }()

        if platform == .douyin,
           url.lowercased().contains("/aweme/v1/web/user/profile/self"),
           let data = bodyText.data(using: .utf8),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let user = json["user"] as? [String: Any] {
            if let sec = Self.nonEmptyString(user["sec_uid"]), sec.lowercased() != "self" {
                detectedSelfSecUid = sec
                if initialTargetSecUid == nil, resolvedInitialTargetSecUid == detectedSelfSecUid {
                    resolvedInitialTargetSecUid = nil
                }
            }
            if let uid = Self.extractStrictNumericUid(user["uid_str"]) ?? Self.extractStrictNumericUid(user["uid"]) {
                detectedSelfUid = uid
            }
        }

        let entryByteCount = url.utf8.count
            + bodyByteCount
            + (pageUrl?.utf8.count ?? 0)
            + (postData?.utf8.count ?? 0)
        while !apiResponses.isEmpty && (
            apiResponses.count >= Self.maxBufferedAPIResponses
            || bufferedAPIBytes + entryByteCount > Self.maxTotalBufferedAPIBytes
        ) {
            let removed = apiResponses.removeFirst()
            bufferedAPIBytes = max(0, bufferedAPIBytes - removed.byteCount)
        }
        apiResponses.append(
            CapturedAPIResponse(
                url: url,
                status: status,
                bodyText: bodyText,
                pageUrl: pageUrl,
                postData: postData,
                byteCount: entryByteCount
            )
        )
        bufferedAPIBytes += entryByteCount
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
                recordResolvedInitialTargetIfNeeded(from: normalized)
                loadTarget = normalized
            } else if SocialURLParser.isAllowedNavigationURL(url, platform: platform) {
                if isGet {
                    recordResolvedInitialTargetIfNeeded(from: url)
                }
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
                    recordResolvedInitialTargetIfNeeded(from: normalized)
                    decisionHandler(.cancel)
                    DispatchQueue.main.async { [weak self] in
                        self?.webView?.load(URLRequest(url: normalized))
                    }
                    return
                }
                recordResolvedInitialTargetIfNeeded(from: url)
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        if statusBanner?.isError == true {
            statusBanner = nil
        }
        if mode == .loginOnly {
            Task { @MainActor [weak self] in
                await self?.refreshLoginState()
            }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if isRecoveringFromTermination {
            isRecoveringFromTermination = false
            if statusBanner?.isError == false {
                statusBanner = nil
            }
        }
        if mode == .loginOnly {
            Task { @MainActor [weak self] in
                await self?.refreshLoginState()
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

    // MARK: - Douyin Identity Helpers

    private func recordResolvedInitialTargetIfNeeded(from url: URL) {
        guard platform == .douyin,
              initialTargetSecUid == nil,
              resolvedInitialTargetSecUid == nil,
              !SocialURLParser.isDouyinSelfPath(initialURL.absoluteString) else {
            return
        }
        let urlString = url.absoluteString
        guard !SocialURLParser.isDouyinSelfPath(urlString),
              let candidateSecUid = SocialURLParser.extractDouyinSecUid(from: urlString),
              candidateSecUid != detectedSelfSecUid else {
            return
        }
        resolvedInitialTargetSecUid = candidateSecUid
    }

    private func resolveDouyinSelfIdentity() -> (secUid: String?, uid: String?) {
        var selfSecUid = detectedSelfSecUid
        var selfUid = detectedSelfUid
        for resp in apiResponses {
            guard (200...299).contains(resp.status),
                  resp.url.lowercased().contains("/aweme/v1/web/user/profile/self"),
                  let data = resp.bodyText.data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let user = json["user"] as? [String: Any] else {
                continue
            }
            if let sec = Self.nonEmptyString(user["sec_uid"]), sec.lowercased() != "self" {
                selfSecUid = sec
                detectedSelfSecUid = sec
            }
            if let uid = Self.extractStrictNumericUid(user["uid_str"]) ?? Self.extractStrictNumericUid(user["uid"]) {
                selfUid = uid
                detectedSelfUid = uid
            }
        }
        if initialTargetSecUid == nil,
           resolvedInitialTargetSecUid != nil,
           resolvedInitialTargetSecUid == detectedSelfSecUid {
            resolvedInitialTargetSecUid = nil
        }
        return (selfSecUid, selfUid)
    }

    private func resolveDouyinTargetContext(for resolvedURL: String) -> DouyinTargetContext {
        let (selfSecUid, selfUid) = resolveDouyinSelfIdentity()
        let ownerType = options.ownerType
        let isExplicitInitialSelfPath = (ownerType == .selfProfile && SocialURLParser.isDouyinSelfPath(initialURL.absoluteString))
        let effectiveResolvedInitial: String? = {
            guard !isExplicitInitialSelfPath,
                  let r = resolvedInitialTargetSecUid,
                  r != selfSecUid else { return nil }
            return r
        }()
        let pinnedInitialSecUid = initialTargetSecUid ?? effectiveResolvedInitial
        let allowExplicitSelfTarget = (ownerType == .contact && initialTargetSecUid != nil && selfSecUid != nil && initialTargetSecUid == selfSecUid)
        let pageSecUid = SocialURLParser.extractDouyinSecUid(from: resolvedURL)

        var targetSecUid: String?
        if isExplicitInitialSelfPath {
            targetSecUid = selfSecUid
        } else if let pinned = pinnedInitialSecUid {
            targetSecUid = pinned
        } else if ownerType == .selfProfile {
            targetSecUid = pageSecUid ?? selfSecUid
        } else if let pSec = pageSecUid, pSec != selfSecUid {
            targetSecUid = pSec
        }

        let isSelfModeTarget = (ownerType == .selfProfile && (targetSecUid == nil || (selfSecUid != nil && targetSecUid == selfSecUid)))

        return DouyinTargetContext(
            selfSecUid: selfSecUid,
            selfUid: selfUid,
            pinnedInitialSecUid: pinnedInitialSecUid,
            pageSecUid: pageSecUid,
            targetSecUid: targetSecUid,
            allowExplicitSelfTarget: allowExplicitSelfTarget,
            isSelfModeTarget: isSelfModeTarget
        )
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

        var allowDouyinDomFallback = (platform != .douyin)
        var safeResolvedURL = resolvedURL

        // 1. 解析拦截到的 API JSON 响应
        if platform == .douyin {
            let douyinResult = parseAllDouyinAPIs(
                resolvedURL: resolvedURL,
                hasLoginWall: hasLoginWall,
                profile: &profile,
                posts: &postsItems,
                recommends: &recommendsItems,
                likes: &likesItems,
                favorites: &favoritesItems,
                coverURLs: &coverURLs
            )
            allowDouyinDomFallback = douyinResult.allowDomFallback
            safeResolvedURL = douyinResult.safeResolvedURL
        } else {
            for resp in apiResponses {
                guard let data = resp.bodyText.data(using: .utf8),
                      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                    continue
                }
                let lowerURL = resp.url.lowercased()
                switch platform {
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
                case .douyin, .unknown:
                    break
                }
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

        // 3. DOM 兜底（资料 + 列表卡片；抖音严格受 isDouyinDomEligible 门禁保护）
        if allowDouyinDomFallback {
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
            resolvedUrl: safeResolvedURL,
            collectedAt: .nowUnixMilliseconds(),
            profile: profile,
            sections: sections
        )
    }

    // MARK: - Platform API Parsers

    private func parseAllDouyinAPIs(
        resolvedURL: String,
        hasLoginWall: Bool,
        profile: inout SocialProfileInfo,
        posts: inout [SocialSectionItem],
        recommends: inout [SocialSectionItem],
        likes: inout [SocialSectionItem],
        favorites: inout [SocialSectionItem],
        coverURLs: inout [String: String]
    ) -> DouyinParseResult {
        // Pass 0: 先扫描全部 profile/self 响应并结合 controller 持久化身份刷新自身身份
        let ctx = resolveDouyinTargetContext(for: resolvedURL)
        let selfSecUid = ctx.selfSecUid
        let selfUid = ctx.selfUid
        let ownerType = options.ownerType
        let allowExplicitSelfTarget = ctx.allowExplicitSelfTarget
        let pageSecUid = ctx.pageSecUid
        var targetSecUid = ctx.targetSecUid
        var targetUid: String? = nil
        let isSelfModeTarget = ctx.isSelfModeTarget

        // 预解码所有 2xx JSON 响应
        let decodedResponses: [(resp: CapturedAPIResponse, lowerURL: String, json: [String: Any])] = apiResponses.compactMap { resp in
            guard (200...299).contains(resp.status),
                  let data = resp.bodyText.data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                return nil
            }
            return (resp, resp.url.lowercased(), json)
        }

        // Pass 1: Profile 分离与锁定 targetSecUid / targetUid
        for entry in decodedResponses {
            let lowerURL = entry.lowerURL
            let isProfileSelf = lowerURL.contains("/aweme/v1/web/user/profile/self")
            let isProfileOther = lowerURL.contains("/aweme/v1/web/user/profile/other")
            guard isProfileSelf || isProfileOther,
                  let user = entry.json["user"] as? [String: Any] else {
                continue
            }

            if isProfileSelf {
                if isSelfModeTarget {
                    Self.mergeDouyinUserProfile(user, into: &profile)
                    if targetSecUid == nil, let sec = Self.nonEmptyString(user["sec_uid"]), sec.lowercased() != "self" {
                        targetSecUid = sec
                    }
                    if targetUid == nil,
                       let candidateUid = Self.extractStrictNumericUid(user["uid_str"]) ?? Self.extractStrictNumericUid(user["uid"]) {
                        targetUid = candidateUid
                    }
                }
                continue
            }

            // profile/other
            guard Self.isMatchingTargetDouyinAPI(
                reqUrl: entry.resp.url,
                postData: entry.resp.postData,
                respPageUrl: entry.resp.pageUrl,
                targetSecUid: targetSecUid,
                targetUid: targetUid,
                selfSecUid: selfSecUid,
                selfUid: selfUid,
                ownerType: ownerType,
                isSelfModeTarget: isSelfModeTarget,
                allowExplicitSelfTarget: allowExplicitSelfTarget,
                requireExplicitId: false
            ) else {
                continue
            }

            let respSecUid = Self.nonEmptyString(user["sec_uid"]) ?? ""
            if !isSelfModeTarget {
                guard !respSecUid.isEmpty, respSecUid.lowercased() != "self" else { continue }
                if !allowExplicitSelfTarget, let selfSecUid, respSecUid == selfSecUid {
                    continue
                }
                if let tSec = targetSecUid, respSecUid != tSec {
                    continue
                }
            } else if respSecUid.lowercased() == "self" {
                continue
            } else if let tSec = targetSecUid, !respSecUid.isEmpty, respSecUid != tSec {
                continue
            }

            if targetSecUid == nil && !respSecUid.isEmpty {
                targetSecUid = respSecUid
            }
            if targetUid == nil,
               let candidateUid = Self.extractStrictNumericUid(user["uid_str"]) ?? Self.extractStrictNumericUid(user["uid"]) {
                if isSelfModeTarget || allowExplicitSelfTarget || selfUid == nil || candidateUid != selfUid {
                    targetUid = candidateUid
                }
            }
            Self.mergeDouyinUserProfile(user, into: &profile)
        }

        // Pass 2: Section 严格过滤
        for entry in decodedResponses {
            let lowerURL = entry.lowerURL
            let resp = entry.resp
            let json = entry.json

            if lowerURL.contains("/aweme/v1/web/aweme/post") {
                guard Self.isMatchingTargetDouyinAPI(
                    reqUrl: resp.url,
                    postData: resp.postData,
                    respPageUrl: resp.pageUrl,
                    targetSecUid: targetSecUid,
                    targetUid: targetUid,
                    selfSecUid: selfSecUid,
                    selfUid: selfUid,
                    ownerType: ownerType,
                    isSelfModeTarget: isSelfModeTarget,
                    allowExplicitSelfTarget: allowExplicitSelfTarget,
                    requireExplicitId: false
                ) else {
                    continue
                }
                let parsed = Self.parseDouyinAwemeList(
                    json: json,
                    targetSecUid: targetSecUid,
                    selfSecUid: selfSecUid,
                    allowSelf: isSelfModeTarget || allowExplicitSelfTarget,
                    enforceAuthorMatch: true,
                    coverURLs: &coverURLs
                )
                posts.append(contentsOf: parsed)
                continue
            }

            if lowerURL.contains("/aweme/v1/web/aweme/favorite") {
                guard Self.isMatchingTargetDouyinAPI(
                    reqUrl: resp.url,
                    postData: resp.postData,
                    respPageUrl: resp.pageUrl,
                    targetSecUid: targetSecUid,
                    targetUid: targetUid,
                    selfSecUid: selfSecUid,
                    selfUid: selfUid,
                    ownerType: ownerType,
                    isSelfModeTarget: isSelfModeTarget,
                    allowExplicitSelfTarget: allowExplicitSelfTarget,
                    requireExplicitId: true
                ) else {
                    continue
                }
                let parsed = Self.parseDouyinAwemeList(
                    json: json,
                    targetSecUid: targetSecUid,
                    selfSecUid: selfSecUid,
                    allowSelf: isSelfModeTarget || allowExplicitSelfTarget,
                    enforceAuthorMatch: false,
                    coverURLs: &coverURLs
                )
                likes.append(contentsOf: parsed)
                continue
            }

            if lowerURL.contains("/aweme/v1/web/aweme/listcollection") {
                guard Self.isMatchingTargetDouyinAPI(
                    reqUrl: resp.url,
                    postData: resp.postData,
                    respPageUrl: resp.pageUrl,
                    targetSecUid: targetSecUid,
                    targetUid: targetUid,
                    selfSecUid: selfSecUid,
                    selfUid: selfUid,
                    ownerType: ownerType,
                    isSelfModeTarget: isSelfModeTarget,
                    allowExplicitSelfTarget: allowExplicitSelfTarget,
                    requireExplicitId: true
                ) else {
                    continue
                }
                let parsed = Self.parseDouyinAwemeList(
                    json: json,
                    targetSecUid: targetSecUid,
                    selfSecUid: selfSecUid,
                    allowSelf: isSelfModeTarget || allowExplicitSelfTarget,
                    enforceAuthorMatch: false,
                    coverURLs: &coverURLs
                )
                favorites.append(contentsOf: parsed)
                continue
            }

            if Self.isDouyinRecommendPath(lowerURL) {
                guard Self.isMatchingTargetDouyinAPI(
                    reqUrl: resp.url,
                    postData: resp.postData,
                    respPageUrl: resp.pageUrl,
                    targetSecUid: targetSecUid,
                    targetUid: targetUid,
                    selfSecUid: selfSecUid,
                    selfUid: selfUid,
                    ownerType: ownerType,
                    isSelfModeTarget: isSelfModeTarget,
                    allowExplicitSelfTarget: allowExplicitSelfTarget,
                    requireExplicitId: true
                ) else {
                    continue
                }
                let parsed = Self.parseDouyinAwemeList(
                    json: json,
                    targetSecUid: targetSecUid,
                    selfSecUid: selfSecUid,
                    allowSelf: isSelfModeTarget || allowExplicitSelfTarget,
                    enforceAuthorMatch: false,
                    coverURLs: &coverURLs
                )
                recommends.append(contentsOf: parsed)
            }
        }

        let isForbiddenSelfPage = !isSelfModeTarget && !allowExplicitSelfTarget && (
            SocialURLParser.isDouyinSelfPath(resolvedURL)
            || (selfSecUid != nil && pageSecUid == selfSecUid)
        )
        let isTargetMismatch: Bool = {
            guard let lockedTarget = targetSecUid else { return false }
            if isSelfModeTarget {
                return pageSecUid != nil && pageSecUid != lockedTarget
            }
            return pageSecUid != lockedTarget
        }()
        let safeResolvedURL: String = (isForbiddenSelfPage || isTargetMismatch)
            ? (ctx.pinnedInitialSecUid.map { "https://www.douyin.com/user/\($0)" } ?? initialURL.absoluteString)
            : resolvedURL

        // DOM 兜底严格门禁（对齐 src/lib/social/parsers/douyin.ts 的 isDouyinDomEligible）
        guard !resolvedURL.isEmpty,
              !hasLoginWall,
              let pageURLObj = URL(string: resolvedURL),
              !SocialURLParser.isSinglePostHint(pageURLObj, platform: .douyin) else {
            return DouyinParseResult(allowDomFallback: false, safeResolvedURL: safeResolvedURL)
        }
        let lowerPath = pageURLObj.path.lowercased()
        guard lowerPath.range(of: #"/(?:login|passport|verify|captcha)"#, options: .regularExpression) == nil else {
            return DouyinParseResult(allowDomFallback: false, safeResolvedURL: safeResolvedURL)
        }
        guard lowerPath.range(of: #"/(?:share/)?user/[^/?#]+"#, options: .regularExpression) != nil else {
            return DouyinParseResult(allowDomFallback: false, safeResolvedURL: safeResolvedURL)
        }
        if !isSelfModeTarget && !allowExplicitSelfTarget {
            if SocialURLParser.isDouyinSelfPath(resolvedURL) {
                return DouyinParseResult(allowDomFallback: false, safeResolvedURL: safeResolvedURL)
            }
            if let selfSecUid, pageSecUid == selfSecUid {
                return DouyinParseResult(allowDomFallback: false, safeResolvedURL: safeResolvedURL)
            }
        }
        if let tSec = targetSecUid {
            if let pSec = pageSecUid, pSec != tSec {
                return DouyinParseResult(allowDomFallback: false, safeResolvedURL: safeResolvedURL)
            }
            if pageSecUid == nil && !isSelfModeTarget {
                return DouyinParseResult(allowDomFallback: false, safeResolvedURL: safeResolvedURL)
            }
        }
        return DouyinParseResult(allowDomFallback: true, safeResolvedURL: safeResolvedURL)
    }

    private static func isDouyinRecommendPath(_ lowerURL: String) -> Bool {
        for excluded in douyinExcludedRecommendSubstrings where lowerURL.contains(excluded) {
            return false
        }
        let path: String
        if let comps = URLComponents(string: lowerURL) {
            path = comps.path.lowercased()
        } else {
            path = lowerURL.split(separator: "?").first.map(String.init) ?? lowerURL
        }
        return douyinRecommendPaths.contains { path.contains($0) }
    }

    private static func extractStrictNumericUid(_ raw: Any?) -> String? {
        if let str = raw as? String {
            let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
            guard trimmed.count >= 5,
                  trimmed.unicodeScalars.allSatisfy({ $0.value >= 0x30 && $0.value <= 0x39 }) else {
                return nil
            }
            return trimmed
        }
        if let num = raw as? NSNumber {
            guard CFGetTypeID(num) != CFBooleanGetTypeID() else { return nil }
            let typeChar = num.objCType.pointee
            let intTypes: Set<CChar> = [
                CChar(UnicodeScalar("c").value),
                CChar(UnicodeScalar("i").value),
                CChar(UnicodeScalar("s").value),
                CChar(UnicodeScalar("l").value),
                CChar(UnicodeScalar("q").value),
                CChar(UnicodeScalar("C").value),
                CChar(UnicodeScalar("I").value),
                CChar(UnicodeScalar("S").value),
                CChar(UnicodeScalar("L").value),
                CChar(UnicodeScalar("Q").value),
            ]
            if intTypes.contains(typeChar) {
                if typeChar == CChar(UnicodeScalar("Q").value) {
                    let u = num.uint64Value
                    return u >= 10_000 ? String(u) : nil
                }
                let i = num.int64Value
                return i >= 10_000 ? String(i) : nil
            }
            let d = num.doubleValue
            guard d.isFinite, d.rounded() == d, d >= 10_000, d <= 9_007_199_254_740_991 else {
                return nil
            }
            return String(Int64(d))
        }
        return nil
    }

    private static func extractStringOrInt64Id(_ raw: Any?) -> String? {
        if let str = raw as? String {
            let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }
        if let num = raw as? NSNumber {
            guard CFGetTypeID(num) != CFBooleanGetTypeID() else { return nil }
            let typeChar = num.objCType.pointee
            if typeChar == CChar(UnicodeScalar("Q").value) {
                return String(num.uint64Value)
            }
            let i = num.int64Value
            return i > 0 ? String(i) : nil
        }
        return nil
    }

    private static func isEmptyOrNullishToken(_ raw: Any?) -> Bool {
        if raw == nil || raw is NSNull { return true }
        if let str = raw as? String {
            let lower = str.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            return lower.isEmpty || lower == "null" || lower == "undefined"
        }
        return false
    }

    private static func extractDouyinIdentityParams(reqUrl: String, postData: String?) -> DouyinIdentityParams {
        var secUidSet = Set<String>()
        var uidSet = Set<String>()
        var result = DouyinIdentityParams()

        func pushEntry(key: String, value: Any?) {
            if douyinPrimarySecUidParamKeys.contains(key) && isEmptyOrNullishToken(value) {
                result.hasEmptyPrimarySecUserId = true
            }
            if douyinSecUidParamKeys.contains(key) && isEmptyOrNullishToken(value) {
                result.hasEmptySecUidParam = true
            }

            if key == "to_user_id" || key == "toUserId" {
                if let str = value as? String {
                    let s = str.trimmingCharacters(in: .whitespacesAndNewlines)
                    let isAllDigits = !s.isEmpty && s.unicodeScalars.allSatisfy { $0.value >= 0x30 && $0.value <= 0x39 }
                    if isAllDigits && s.count >= 5 {
                        uidSet.insert(s)
                    } else if !s.isEmpty && !isAllDigits {
                        let lower = s.lowercased()
                        if lower != "null" && lower != "undefined" {
                            secUidSet.insert(s)
                        }
                    }
                } else if let n = extractStrictNumericUid(value) {
                    uidSet.insert(n)
                }
                return
            }

            if douyinSecUidParamKeys.contains(key) {
                if let str = value as? String {
                    let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
                    let lower = trimmed.lowercased()
                    if !trimmed.isEmpty && lower != "null" && lower != "undefined" {
                        secUidSet.insert(trimmed)
                    }
                }
            } else if douyinUidParamKeys.contains(key) {
                if let n = extractStrictNumericUid(value) {
                    uidSet.insert(n)
                }
            }
        }

        if let comps = URLComponents(string: reqUrl), let items = comps.queryItems {
            for item in items {
                pushEntry(key: item.name, value: item.value ?? "")
            }
        }

        if let rawPost = postData?.trimmingCharacters(in: .whitespacesAndNewlines), !rawPost.isEmpty {
            if rawPost.hasPrefix("{"),
               let data = rawPost.data(using: .utf8),
               let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                for (k, v) in obj {
                    pushEntry(key: k, value: v)
                }
            } else if rawPost.contains("=") {
                for pair in rawPost.split(separator: "&", omittingEmptySubsequences: true) {
                    let rawKey: Substring
                    let rawValue: Substring
                    if let eqIndex = pair.firstIndex(of: "=") {
                        rawKey = pair[..<eqIndex]
                        rawValue = pair[pair.index(after: eqIndex)...]
                    } else {
                        rawKey = pair
                        rawValue = ""
                    }
                    let keyWithSpaces = rawKey.replacingOccurrences(of: "+", with: " ")
                    let valueWithSpaces = rawValue.replacingOccurrences(of: "+", with: " ")
                    let key = keyWithSpaces.removingPercentEncoding ?? keyWithSpaces
                    let value = valueWithSpaces.removingPercentEncoding ?? valueWithSpaces
                    if !key.isEmpty {
                        pushEntry(key: key, value: value)
                    }
                }
            }
        }

        result.secUids = Array(secUidSet)
        result.uids = Array(uidSet)
        return result
    }

    private static func isMatchingTargetDouyinAPI(
        reqUrl: String,
        postData: String?,
        respPageUrl: String?,
        targetSecUid: String?,
        targetUid: String?,
        selfSecUid: String?,
        selfUid: String?,
        ownerType: SocialOwnerType,
        isSelfModeTarget: Bool,
        allowExplicitSelfTarget: Bool,
        requireExplicitId: Bool
    ) -> Bool {
        let params = extractDouyinIdentityParams(reqUrl: reqUrl, postData: postData)

        if isSelfModeTarget {
            if !params.secUids.isEmpty {
                let effective = targetSecUid ?? selfSecUid
                guard params.secUids.allSatisfy({ $0.lowercased() == "self" || (effective != nil && $0 == effective) }) else {
                    return false
                }
            }
            if !params.uids.isEmpty, let effectiveSelfUid = selfUid {
                guard params.uids.allSatisfy({ $0 == effectiveSelfUid }) else {
                    return false
                }
            }
            if let pageUrl = respPageUrl?.trimmingCharacters(in: .whitespacesAndNewlines),
               !pageUrl.isEmpty,
               let respPageSec = SocialURLParser.extractDouyinSecUid(from: pageUrl),
               let effectiveSelfSec = selfSecUid ?? targetSecUid,
               respPageSec != effectiveSelfSec,
               params.secUids.isEmpty && params.uids.isEmpty {
                return false
            }
            return true
        }

        guard let targetSecUid, !targetSecUid.isEmpty else {
            return false
        }

        if let pageUrl = respPageUrl?.trimmingCharacters(in: .whitespacesAndNewlines), !pageUrl.isEmpty {
            if SocialURLParser.isDouyinSelfPath(pageUrl) {
                return false
            }
            let respPageSecUid = SocialURLParser.extractDouyinSecUid(from: pageUrl)
            if !allowExplicitSelfTarget,
               let selfSecUid,
               respPageSecUid == selfSecUid {
                return false
            }
            if let respPageSecUid,
               respPageSecUid != targetSecUid,
               params.secUids.isEmpty && params.uids.isEmpty {
                return false
            }
        }

        if params.hasEmptyPrimarySecUserId || (params.hasEmptySecUidParam && params.secUids.isEmpty) {
            return false
        }
        if params.secUids.contains(where: { $0.lowercased() == "self" }) {
            return false
        }
        if !allowExplicitSelfTarget, let selfSecUid,
           (targetSecUid == selfSecUid || params.secUids.contains(selfSecUid)) {
            return false
        }
        if !allowExplicitSelfTarget, let selfUid,
           (targetUid == selfUid || params.uids.contains(selfUid)) {
            return false
        }
        if params.secUids.contains(where: { $0 != targetSecUid }) {
            return false
        }
        if !params.uids.isEmpty {
            if let targetUid {
                if params.uids.contains(where: { $0 != targetUid }) {
                    return false
                }
            } else if params.secUids.isEmpty {
                return false
            }
        }

        if requireExplicitId {
            return !params.secUids.isEmpty || (!params.uids.isEmpty && targetUid != nil)
        }
        return true
    }

    private static func mergeDouyinUserProfile(_ user: [String: Any], into profile: inout SocialProfileInfo) {
        if profile.nickname == nil { profile.nickname = nonEmptyString(user["nickname"]) }
        if profile.bio == nil { profile.bio = nonEmptyString(user["signature"]) }
        if profile.ipLocation == nil { profile.ipLocation = nonEmptyString(user["ip_label"]) }
        if profile.handle == nil {
            profile.handle = nonEmptyString(user["unique_id"]) ?? nonEmptyString(user["short_id"])
        }
        if profile.stats.isEmpty {
            var stats: [SocialStatItem] = []
            if let v = formatCount(user["following_count"]) { stats.append(SocialStatItem(label: "关注", value: v)) }
            if let v = formatCount(user["follower_count"] ?? user["mplatform_followers_count"]) { stats.append(SocialStatItem(label: "粉丝", value: v)) }
            if let v = formatCount(user["total_favorited"]) { stats.append(SocialStatItem(label: "获赞", value: v)) }
            if let v = formatCount(user["aweme_count"]) { stats.append(SocialStatItem(label: "作品", value: v)) }
            profile.stats = stats
        }
    }

    private static func parseDouyinAwemeList(
        json: [String: Any],
        targetSecUid: String?,
        selfSecUid: String?,
        allowSelf: Bool,
        enforceAuthorMatch: Bool,
        coverURLs: inout [String: String]
    ) -> [SocialSectionItem] {
        var containers: [[String: Any]] = [json]
        if let data = json["data"] as? [String: Any] {
            containers.append(data)
        }
        if let extra = json["extra_data"] as? [String: Any] {
            containers.append(extra)
        }

        var rawList: [[String: Any]] = []
        outer: for key in douyinAwemeListKeys {
            for container in containers {
                if let candidate = container[key] as? [[String: Any]], !candidate.isEmpty {
                    rawList = candidate
                    break outer
                }
            }
        }
        guard !rawList.isEmpty else { return [] }

        var parsed: [SocialSectionItem] = []
        for entry in rawList {
            var e = entry
            for unwrapKey in douyinAwemeUnwrapKeys {
                if let candidate = entry[unwrapKey] as? [String: Any],
                   let candidateId = extractStringOrInt64Id(candidate["aweme_id"]) ?? extractStringOrInt64Id(candidate["item_id"]),
                   candidateId.count >= 6 {
                    e = candidate
                    break
                }
            }

            guard let awemeId = extractStringOrInt64Id(e["aweme_id"]) ?? extractStringOrInt64Id(e["item_id"]),
                  awemeId.count >= 6,
                  awemeId.unicodeScalars.allSatisfy({ $0.value >= 0x30 && $0.value <= 0x39 }) else {
                continue
            }

            let hasVideo = e["video"] is [String: Any]
            let hasImages = ((e["images"] as? [[String: Any]])?.isEmpty == false)
            let hasType = e["aweme_type"] is NSNumber
            let stats = e["statistics"] as? [String: Any]
            if !hasVideo && !hasImages && !hasType && stats == nil {
                continue
            }

            if enforceAuthorMatch,
               let author = e["author"] as? [String: Any],
               let authorSecUid = nonEmptyString(author["sec_uid"]) {
                if authorSecUid.lowercased() == "self" {
                    continue
                }
                if !allowSelf, let selfSecUid, authorSecUid == selfSecUid, targetSecUid != selfSecUid {
                    continue
                }
                if let targetSecUid, authorSecUid != targetSecUid {
                    continue
                }
            }

            let itemId = "dy_\(awemeId)"
            let desc = nonEmptyString(e["desc"]) ?? nonEmptyString(e["preview_title"]) ?? "（无文案作品）"
            let likesText = formatCount(stats?["digg_count"])
            var tags: [String] = []
            if let textExtra = e["text_extra"] as? [[String: Any]] {
                for te in textExtra {
                    if let name = nonEmptyString(te["hashtag_name"]) {
                        tags.append(name)
                    }
                }
            }

            let isImageSet = (e["aweme_type"] as? Int) == 68 || hasImages
            var cover: String?
            if let images = e["images"] as? [[String: Any]], let first = images.first,
               let urlList = first["url_list"] as? [String] {
                cover = urlList.compactMap { normalizeImageURL($0) }.first
            } else if let video = e["video"] as? [String: Any],
                      let coverObj = video["cover"] as? [String: Any],
                      let urlList = coverObj["url_list"] as? [String] {
                cover = urlList.compactMap { normalizeImageURL($0) }.first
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
                        isPinned: (e["is_top"] as? Int) == 1 || (e["is_top"] as? Bool) == true
                    )
                )
            )
        }
        return parsed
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
        if let num = value as? NSNumber {
            guard CFGetTypeID(num) != CFBooleanGetTypeID() else { return nil }
            let valDouble = num.doubleValue
            guard valDouble.isFinite, valDouble >= 0 else { return nil }
            if valDouble >= 10_000 {
                let wan = valDouble / 10_000.0
                return String(format: wan.truncatingRemainder(dividingBy: 1) == 0 ? "%.0f万" : "%.1f万", wan)
            }
            return String(num.int64Value)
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
            var MAX_POST_DATA = 65536;
            var PATTERNS = [
              '/aweme/v1/web/user/profile/',
              '/aweme/v1/web/aweme/post',
              '/aweme/v1/web/aweme/favorite',
              '/aweme/v1/web/aweme/listcollection',
              '/aweme/v1/web/aweme/recommend',
              '/aweme/v1/web/aweme/familiar',
              '/aweme/v1/web/aweme/repost',
              '/aweme/v1/web/aweme/forward',
              '/aweme/v1/web/social/recommend',
              '/aweme/v1/web/repost/',
              '/aweme/v1/web/recommend/item',
              '/aweme/v1/web/user/repost',
              '/aweme/v1/web/profile/recommend',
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
            function normalizeUrl(u) {
              try {
                if (!u) return '';
                return new URL(String(u), String(window.location.href || '')).href;
              } catch (e) {
                return String(u || '');
              }
            }
            function extractPostData(raw) {
              try {
                if (raw == null) return '';
                if (typeof raw === 'string') return raw.slice(0, MAX_POST_DATA);
                if (typeof URLSearchParams !== 'undefined' && raw instanceof URLSearchParams) {
                  return raw.toString().slice(0, MAX_POST_DATA);
                }
                if ((typeof Blob !== 'undefined' && raw instanceof Blob)
                    || (typeof FormData !== 'undefined' && raw instanceof FormData)) {
                  return '';
                }
                return '';
              } catch (e) {
                return '';
              }
            }
            function matched(u) {
              if (!u || typeof u !== 'string') return false;
              var lu = u.toLowerCase();
              for (var i = 0; i < PATTERNS.length; i++) {
                if (lu.indexOf(PATTERNS[i].toLowerCase()) !== -1) return true;
              }
              return false;
            }
            function emit(url, status, text, pageUrl, postData) {
              try {
                var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.\(messageHandlerName);
                if (!h || !text || text.length > MAX_BODY) return;
                var t = text.trim();
                if (t[0] !== '{' && t[0] !== '[') return;
                h.postMessage({
                  type: 'api',
                  nonce: NONCE,
                  url: String(url),
                  status: Number(status || 200),
                  bodyText: t,
                  pageUrl: String(pageUrl || ''),
                  postData: String(postData || '')
                });
              } catch (e) {}
            }
            var origFetch = window.fetch;
            if (typeof origFetch === 'function') {
              window.fetch = function() {
                var reqUrl = '';
                var reqPageUrl = String(window.location.href || '');
                var reqPostData = '';
                try {
                  var a0 = arguments[0];
                  var a1 = arguments[1];
                  reqUrl = normalizeUrl(typeof a0 === 'string' ? a0 : (a0 && a0.url) || '');
                  reqPostData = extractPostData(a1 && a1.body);
                } catch (e) {}
                return origFetch.apply(this, arguments).then(function(resp) {
                  try {
                    var full = normalizeUrl((resp && resp.url) || reqUrl);
                    if (resp && resp.ok && matched(full)) {
                      resp.clone().text().then(function(txt){
                        emit(full, resp.status, txt, reqPageUrl, reqPostData);
                      }).catch(function(){});
                    }
                  } catch (e) {}
                  return resp;
                });
              };
            }
            var origOpen = XMLHttpRequest.prototype.open;
            var origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.open = function(m, u) {
              try {
                this.__scUrl = normalizeUrl(u);
                this.__scPageUrl = String(window.location.href || '');
              } catch (e) {}
              return origOpen.apply(this, arguments);
            };
            XMLHttpRequest.prototype.send = function(body) {
              var x = this;
              var reqUrl = x.__scUrl || '';
              var reqPageUrl = String(window.location.href || x.__scPageUrl || '');
              var reqPostData = extractPostData(body);
              try {
                x.addEventListener('load', function() {
                  try {
                    var u = normalizeUrl(x.responseURL || reqUrl);
                    if (x.status >= 200 && x.status < 300 && matched(u)) {
                      var rt = x.responseType || '';
                      if (rt === '' || rt === 'text') emit(u, x.status, x.responseText || '', reqPageUrl, reqPostData);
                      else if (rt === 'json' && x.response) emit(u, x.status, JSON.stringify(x.response), reqPageUrl, reqPostData);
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
            var showTab = '';
            try {
              showTab = String(new URLSearchParams(window.location.search || '').get('showTab') || '').toLowerCase();
            } catch (e) {}
            var skipDomCards = (showTab === 'like' || showTab === 'favorite' || showTab === 'collect' || showTab === 'recommend' || showTab === 'repost' || showTab === 'forward');
            if (!skipDomCards) {
              var postContainer = document.querySelector('[data-e2e="user-post-list"]');
              var dyLinks = postContainer
                ? postContainer.querySelectorAll('a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"]')
                : document.querySelectorAll('a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"]');
              var dyExcludeSel = 'header, nav, aside, footer, [role="dialog"], [role="menu"], [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i], [data-e2e="user-like-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"], [data-e2e="user-recommend-list"], [data-e2e="user-repost-list"]';
              var dySeen = {};
              for (var i = 0; i < dyLinks.length && cards.length < 30; i++) {
                var a = dyLinks[i];
                if (!postContainer && a.closest && a.closest(dyExcludeSel)) continue;
                try {
                  if (a.hidden || a.getAttribute('aria-hidden') === 'true') continue;
                  var cs = window.getComputedStyle(a);
                  if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
                  var rc = a.getBoundingClientRect();
                  if (rc.width <= 0 || rc.height <= 0) continue;
                } catch (e) {}
                var txt = (a.textContent || '').replace(/\\s+/g, ' ').trim();
                if (txt.length < 2) continue;
                var key = txt.slice(0, 60);
                if (dySeen[key]) continue;
                dySeen[key] = true;
                var img = a.querySelector('img');
                cards.push({ text: txt.slice(0, 200), url: a.href || undefined, coverUrl: img ? img.src : undefined });
              }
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
