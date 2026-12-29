import Foundation
import Tauri
import UIKit
import UniformTypeIdentifiers
import WebKit

@_cdecl("init_plugin_social_collector")
public func initPlugin() -> Plugin {
    return SocialCollectorPlugin()
}

private final class StartSessionArgs: Decodable {
    let jobId: String
    let platform: String
    let url: String
    let allowedHosts: [String]?
    let debugVisible: Bool?
}

private final class OpenVisibleArgs: Decodable {
    let jobId: String
    let title: String?
}

private final class JobIdArgs: Decodable {
    let jobId: String
}

private final class GetCookiesArgs: Decodable {
    let url: String
}

private final class ClearSessionArgs: Decodable {
    let platform: String?
}

private final class SaveBackupFileArgs: Decodable {
    let filename: String
    let dataBase64: String
    let mimeType: String?
}

private final class SetAppearanceArgs: Decodable {
    let mode: String
}

private final class SyncNativeChromeArgs: Decodable {
    let visible: Bool
    let activeTab: String
    let hasPendingProposals: Bool
    let needsKey: Bool
}

private struct ActiveSession {
    let jobId: String
    let platform: String
    let nonce: String
    let allowedHosts: [String]
    var windowVisible: Bool
    var rewrittenTargets: Set<String> = []
    var rewriteCount: Int = 0
}

private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var delegate: WKScriptMessageHandler?

    init(delegate: WKScriptMessageHandler) {
        self.delegate = delegate
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        delegate?.userContentController(userContentController, didReceive: message)
    }
}

public final class SocialCollectorPlugin: Plugin {
    private static let collectorStoreUUID = UUID(uuidString: "7B3E2A91-4C8F-4E21-9A5D-1F6C8B0E24A3")!
    private static let scriptHandlerName = "nmCollector"
    private static let maxBridgePayloadUTF16Length = 2 * 1024 * 1024
    private static let desktopSafariUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15"

    private static let canonicalPlatformHosts: [String: [String]] = [
        "douyin": ["douyin.com", "iesdouyin.com", "v.douyin.com"],
        "xiaohongshu": ["xiaohongshu.com", "xhslink.com"],
        "weibo": [
            "weibo.com",
            "weibo.cn",
            "m.weibo.cn",
            "passport.weibo.com",
            "login.sina.com.cn",
            "passport.sina.com.cn",
            "t.cn",
        ],
    ]

    private static let allCanonicalCookieHosts: [String] = {
        let platformHosts = canonicalPlatformHosts.values.flatMap { $0 }
        let extraCdnHosts = [
            "douyinpic.com",
            "douyinvod.com",
            "douyincdn.com",
            "byteimg.com",
            "pstatp.com",
            "snssdk.com",
            "amemv.com",
            "toutiaoimg.com",
            "toutiaovod.com",
            "ibytedtos.com",
            "bytecdn.cn",
            "zjcdn.com",
            "bytevcloudapi.com",
            "ixigua.com",
            "volccdn.com",
            "xhscdn.com",
            "sinaimg.cn",
            "weibocdn.com",
            "miaopai.com",
        ]
        var seen = Set<String>()
        return (platformHosts + extraCdnHosts).filter { seen.insert($0).inserted }
    }()

    private weak var tauriWebView: WKWebView?
    private var collectorWebView: WKWebView?
    private var offscreenContainer: UIView?
    private var modalVC: CollectorModalViewController?
    private var activeSession: ActiveSession?
    private var delayedCaptureWorkItem: DispatchWorkItem?
    private var didAttemptCrashReload = false

    private var nativeGlassTabBarObj: AnyObject?
    private var chromeVisible = false
    private var chromeActiveTab = "agent"
    private var chromeHasPendingProposals = false
    private var chromeNeedsKey = false
    private var isKeyboardVisible = false
    private var currentAppearanceStyle: UIUserInterfaceStyle = .unspecified

    private let backupLock = NSLock()
    private var pendingBackupInvoke: Invoke?
    private var pendingBackupTempDir: URL?

    private lazy var collectorDataStore: WKWebsiteDataStore = {
        if #available(iOS 17.0, *) {
            return WKWebsiteDataStore(forIdentifier: Self.collectorStoreUUID)
        }
        return WKWebsiteDataStore.default()
    }()

    private var keyboardObservers: [NSObjectProtocol] = []

    deinit {
        let observers = keyboardObservers
        keyboardObservers.removeAll()
        for observer in observers {
            NotificationCenter.default.removeObserver(observer)
        }
        cleanupPendingBackupTempDir()
        delayedCaptureWorkItem?.cancel()
    }

    @objc public override func load(webview: WKWebView) {
        self.tauriWebView = webview
        purgeStaleBackupTempDirsAsync()

        let setup: @MainActor () -> Void = { [weak self, weak webview] in
            guard let self, let webview else { return }
            webview.scrollView.bounces = false

            let osMajor = ProcessInfo.processInfo.operatingSystemVersion.majorVersion
            let nativeGlass: String
            if #available(iOS 26.0, *) {
                nativeGlass = "ios"
            } else {
                nativeGlass = "none"
            }

            let shellScript = """
            (function(){
              window.__NEWMEET_MOBILE_OS__ = "ios";
              window.__NEWMEET_NATIVE_SHELL__ = { platform: "ios", nativeGlass: "\(nativeGlass)", osMajor: \(osMajor) };
              if (document.documentElement) {
                document.documentElement.dataset.platform = "ios";
                document.documentElement.dataset.nativeGlass = "\(nativeGlass)";
              } else {
                document.addEventListener("DOMContentLoaded", function() {
                  if (document.documentElement) {
                    document.documentElement.dataset.platform = "ios";
                    document.documentElement.dataset.nativeGlass = "\(nativeGlass)";
                  }
                }, { once: true });
              }
              window.dispatchEvent(new Event("seecue:native-shell-ready"));
            })();
            """

            let userScript = WKUserScript(
                source: shellScript,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
            webview.configuration.userContentController.addUserScript(userScript)
            webview.evaluateJavaScript(shellScript, completionHandler: nil)

            self.installKeyboardObservers()
            if #available(iOS 26.0, *) {
                self.ensureNativeTabBarInstalled()
            }
        }

        if Thread.isMainThread {
            MainActor.assumeIsolated {
                setup()
            }
        } else {
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    setup()
                }
            }
        }
    }

    // MARK: - Plugin Commands

    @objc public func getStatus(_ invoke: Invoke) {
        DispatchQueue.main.async { [weak self] in
            guard let self else {
                invoke.reject("Plugin instance deallocated")
                return
            }
            invoke.resolve([
                "available": true,
                "webviewVersion": "iOS \(UIDevice.current.systemVersion)",
                "browserRunning": self.collectorWebView != nil,
                "windowVisible": self.activeSession?.windowVisible == true,
            ])
        }
    }

    @objc public func startSession(_ invoke: Invoke) {
        let args: StartSessionArgs
        do {
            args = try invoke.parseArgs(StartSessionArgs.self)
        } catch {
            invoke.reject("Invalid startSession args: \(error.localizedDescription)")
            return
        }

        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else {
                    invoke.reject("Plugin instance deallocated")
                    return
                }

                let platform = args.platform.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                guard let allowedHosts = Self.canonicalPlatformHosts[platform] else {
                    invoke.reject("Unsupported collector platform: \(platform)")
                    return
                }

                guard let rawStartURL = URL(string: args.url) else {
                    invoke.reject("Blocked non-allowlisted start URL")
                    return
                }
                let startURL = self.normalizeDesktopProfileURL(rawStartURL, platform: platform, allowedHosts: allowedHosts) ?? rawStartURL
                guard self.isAllowedUrl(startURL.absoluteString, platform: platform, allowedHosts: allowedHosts) else {
                    invoke.reject("Blocked non-allowlisted start URL")
                    return
                }

                guard let rootView = self.resolveRootViewController()?.view else {
                    invoke.reject("Root view controller unavailable")
                    return
                }

                self.destroyCollectorSessionLocked()

                let session = ActiveSession(
                    jobId: args.jobId,
                    platform: platform,
                    nonce: UUID().uuidString.replacingOccurrences(of: "-", with: ""),
                    allowedHosts: allowedHosts,
                    windowVisible: false
                )
                self.activeSession = session
                self.didAttemptCrashReload = false

                let webView = self.createCollectorWebView(session: session)
                self.collectorWebView = webView

                let container = UIView()
                container.translatesAutoresizingMaskIntoConstraints = false
                container.alpha = 0.01
                container.transform = CGAffineTransform(translationX: 10000, y: 0)
                container.isUserInteractionEnabled = false
                container.accessibilityElementsHidden = true
                rootView.addSubview(container)

                webView.translatesAutoresizingMaskIntoConstraints = false
                container.addSubview(webView)

                NSLayoutConstraint.activate([
                    container.topAnchor.constraint(equalTo: rootView.topAnchor),
                    container.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
                    container.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
                    container.bottomAnchor.constraint(equalTo: rootView.bottomAnchor),

                    webView.topAnchor.constraint(equalTo: container.topAnchor),
                    webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                    webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
                    webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),
                ])
                self.offscreenContainer = container

                if args.debugVisible == true {
                    self.openVisibleInternal(title: self.defaultTitleForPlatform(platform))
                }

                webView.load(URLRequest(url: startURL))
                invoke.resolve(["ok": true, "started": true])
            }
        }
    }

    @objc public func openVisible(_ invoke: Invoke) {
        let args: OpenVisibleArgs
        do {
            args = try invoke.parseArgs(OpenVisibleArgs.self)
        } catch {
            invoke.reject("Invalid openVisible args: \(error.localizedDescription)")
            return
        }

        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else {
                    invoke.reject("Plugin instance deallocated")
                    return
                }
                guard self.collectorWebView != nil,
                      let session = self.activeSession,
                      session.jobId == args.jobId
                else {
                    invoke.reject("No active collector session for job \(args.jobId)")
                    return
                }
                let title: String
                if let custom = args.title?.trimmingCharacters(in: .whitespacesAndNewlines), !custom.isEmpty {
                    title = custom
                } else {
                    title = self.defaultTitleForPlatform(session.platform)
                }
                self.openVisibleInternal(title: title)
                invoke.resolve(["ok": true])
            }
        }
    }

    @objc public func hideVisible(_ invoke: Invoke) {
        let args: JobIdArgs
        do {
            args = try invoke.parseArgs(JobIdArgs.self)
        } catch {
            invoke.reject("Invalid hideVisible args: \(error.localizedDescription)")
            return
        }

        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else {
                    invoke.reject("Plugin instance deallocated")
                    return
                }
                if self.activeSession?.jobId == args.jobId {
                    self.hideVisibleInternal()
                }
                invoke.resolve(["ok": true])
            }
        }
    }

    @objc public func triggerCapture(_ invoke: Invoke) {
        let args: JobIdArgs
        do {
            args = try invoke.parseArgs(JobIdArgs.self)
        } catch {
            invoke.reject("Invalid triggerCapture args: \(error.localizedDescription)")
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self else {
                invoke.reject("Plugin instance deallocated")
                return
            }
            guard let webView = self.collectorWebView,
                  let session = self.activeSession,
                  session.jobId == args.jobId
            else {
                invoke.reject("No active collector session for job \(args.jobId)")
                return
            }
            let script = self.buildCaptureScript(nonce: session.nonce, platform: session.platform)
            webView.evaluateJavaScript(script, completionHandler: nil)
            invoke.resolve(["ok": true, "triggered": true])
        }
    }

    @objc public func getCookies(_ invoke: Invoke) {
        let args: GetCookiesArgs
        do {
            args = try invoke.parseArgs(GetCookiesArgs.self)
        } catch {
            invoke.reject("Invalid getCookies args: \(error.localizedDescription)")
            return
        }

        guard isAllowedUrl(args.url, platform: "douyin", allowedHosts: Self.allCanonicalCookieHosts),
              let components = URLComponents(string: args.url),
              let rawHost = components.host
        else {
            invoke.reject("Blocked getCookies for non-allowlisted or non-HTTPS URL")
            return
        }

        let reqScheme = (components.scheme ?? "https").lowercased()
        let reqHost = Self.normalizeHost(rawHost)
        let reqPath = components.path.isEmpty ? "/" : components.path

        DispatchQueue.main.async { [weak self] in
            guard let self else {
                invoke.reject("Plugin instance deallocated")
                return
            }
            self.collectorDataStore.httpCookieStore.getAllCookies { cookies in
                let now = Date()
                let headerPairs = cookies.compactMap { cookie -> String? in
                    if let expires = cookie.expiresDate, expires <= now {
                        return nil
                    }
                    if cookie.isSecure && reqScheme != "https" {
                        return nil
                    }
                    if !Self.cookieDomainMatches(cookieDomain: cookie.domain, requestHost: reqHost) {
                        return nil
                    }
                    if !Self.cookiePathMatches(cookiePath: cookie.path, requestPath: reqPath) {
                        return nil
                    }
                    return "\(cookie.name)=\(cookie.value)"
                }
                invoke.resolve(["cookies": headerPairs.joined(separator: "; ")])
            }
        }
    }

    @objc public func stopSession(_ invoke: Invoke) {
        let args: JobIdArgs
        do {
            args = try invoke.parseArgs(JobIdArgs.self)
        } catch {
            invoke.reject("Invalid stopSession args: \(error.localizedDescription)")
            return
        }

        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else {
                    invoke.reject("Plugin instance deallocated")
                    return
                }
                if self.activeSession == nil || self.activeSession?.jobId == args.jobId || args.jobId == "*" {
                    self.destroyCollectorSessionLocked()
                }
                invoke.resolve(["ok": true])
            }
        }
    }

    @objc public func clearSession(_ invoke: Invoke) {
        let args = try? invoke.parseArgs(ClearSessionArgs.self)
        let platform = args?.platform?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        DispatchQueue.main.async { [weak self] in
            guard let self else {
                invoke.reject("Plugin instance deallocated")
                return
            }

            let store = self.collectorDataStore
            let allTypes = WKWebsiteDataStore.allWebsiteDataTypes()

            guard let platform, !platform.isEmpty else {
                store.removeData(ofTypes: allTypes, modifiedSince: .distantPast) {
                    invoke.resolve(["ok": true])
                }
                return
            }

            let targetDomains: [String]
            switch platform {
            case "douyin":
                targetDomains = ["douyin.com", "iesdouyin.com", "v.douyin.com"]
            case "xiaohongshu":
                targetDomains = ["xiaohongshu.com", "xhslink.com"]
            case "weibo":
                targetDomains = ["weibo.com", "weibo.cn", "sina.com.cn", "t.cn"]
            default:
                invoke.resolve(["ok": true])
                return
            }

            let group = DispatchGroup()

            group.enter()
            store.httpCookieStore.getAllCookies { cookies in
                let toDelete = cookies.filter { cookie in
                    let bare = Self.normalizeHost(cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")))
                    return targetDomains.contains { domain in
                        bare == domain || bare.hasSuffix(".\(domain)")
                    }
                }
                if toDelete.isEmpty {
                    group.leave()
                    return
                }
                let cookieGroup = DispatchGroup()
                for cookie in toDelete {
                    cookieGroup.enter()
                    store.httpCookieStore.delete(cookie) {
                        cookieGroup.leave()
                    }
                }
                cookieGroup.notify(queue: .main) {
                    group.leave()
                }
            }

            group.enter()
            store.fetchDataRecords(ofTypes: allTypes) { records in
                let matching = records.filter { record in
                    let name = Self.normalizeHost(record.displayName)
                    return targetDomains.contains { domain in
                        name == domain || name.hasSuffix(".\(domain)")
                    }
                }
                if matching.isEmpty {
                    group.leave()
                    return
                }
                store.removeData(ofTypes: allTypes, for: matching) {
                    group.leave()
                }
            }

            group.notify(queue: .main) {
                invoke.resolve(["ok": true])
            }
        }
    }

    @objc public func saveBackupFile(_ invoke: Invoke) {
        let args: SaveBackupFileArgs
        do {
            args = try invoke.parseArgs(SaveBackupFileArgs.self)
        } catch {
            invoke.reject("Invalid saveBackupFile args: \(error.localizedDescription)")
            return
        }

        let safeFilename = Self.sanitizeBackupFilename(args.filename)
        guard let decodedData = Data(base64Encoded: args.dataBase64, options: [.ignoreUnknownCharacters]) else {
            invoke.reject("Invalid base64 backup data")
            return
        }

        backupLock.lock()
        if pendingBackupInvoke != nil {
            backupLock.unlock()
            invoke.reject("Another backup save dialog is already open")
            return
        }
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("nm-backup-\(UUID().uuidString)", isDirectory: true)
        pendingBackupInvoke = invoke
        pendingBackupTempDir = tempDir
        backupLock.unlock()

        let tempFileURL = tempDir.appendingPathComponent(safeFilename, isDirectory: false)
        do {
            try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
            try decodedData.write(to: tempFileURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            let pending = self.finishPendingBackup()
            pending?.reject("Failed to prepare backup file: \(error.localizedDescription)")
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self else {
                try? FileManager.default.removeItem(at: tempDir)
                return
            }
            guard let presenter = self.resolveTopViewController() else {
                let pending = self.finishPendingBackup()
                pending?.reject("Cannot present document picker without active view controller")
                return
            }
            guard presenter.presentedViewController == nil && presenter.viewIfLoaded?.window != nil else {
                let pending = self.finishPendingBackup()
                pending?.reject("Cannot present document picker right now")
                return
            }

            let picker = UIDocumentPickerViewController(forExporting: [tempFileURL], asCopy: true)
            picker.delegate = self
            picker.presentationController?.delegate = self
            picker.overrideUserInterfaceStyle = self.currentAppearanceStyle
            if let popover = picker.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(
                    x: presenter.view.bounds.midX,
                    y: presenter.view.bounds.midY,
                    width: 1,
                    height: 1
                )
                popover.permittedArrowDirections = []
            }
            presenter.present(picker, animated: true)
        }
    }

    @objc public func setAppearance(_ invoke: Invoke) {
        let args: SetAppearanceArgs
        do {
            args = try invoke.parseArgs(SetAppearanceArgs.self)
        } catch {
            invoke.reject("Invalid setAppearance args: \(error.localizedDescription)")
            return
        }

        let style: UIUserInterfaceStyle
        switch args.mode.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "light":
            style = .light
        case "dark":
            style = .dark
        case "system":
            style = .unspecified
        default:
            invoke.reject("Unsupported appearance mode: \(args.mode)")
            return
        }

        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else {
                    invoke.reject("Plugin instance deallocated")
                    return
                }
                self.currentAppearanceStyle = style

                for scene in UIApplication.shared.connectedScenes {
                    guard let windowScene = scene as? UIWindowScene else { continue }
                    for window in windowScene.windows {
                        window.overrideUserInterfaceStyle = style
                    }
                }
                self.modalVC?.overrideUserInterfaceStyle = style
                if #available(iOS 26.0, *), let tabBar = self.nativeGlassTabBarObj as? NativeGlassTabBarView {
                    tabBar.overrideUserInterfaceStyle = style
                    tabBar.refreshAppearance()
                }
                invoke.resolve(["ok": true])
            }
        }
    }

    @objc public func syncNativeChrome(_ invoke: Invoke) {
        let args: SyncNativeChromeArgs
        do {
            args = try invoke.parseArgs(SyncNativeChromeArgs.self)
        } catch {
            invoke.reject("Invalid syncNativeChrome args: \(error.localizedDescription)")
            return
        }

        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else {
                    invoke.reject("Plugin instance deallocated")
                    return
                }
                self.chromeVisible = args.visible
                self.chromeActiveTab = args.activeTab
                self.chromeHasPendingProposals = args.hasPendingProposals
                self.chromeNeedsKey = args.needsKey

                if #available(iOS 26.0, *) {
                    self.ensureNativeTabBarInstalled()
                    self.applyNativeChromeState()
                }
                invoke.resolve(["ok": true])
            }
        }
    }

    // MARK: - Native Glass Tab Bar (iOS 26+)

    @available(iOS 26.0, *)
    @MainActor
    private func ensureNativeTabBarInstalled() {
        guard nativeGlassTabBarObj == nil else { return }
        guard let rootView = resolveRootViewController()?.view else { return }

        let tabBar = NativeGlassTabBarView()
        tabBar.overrideUserInterfaceStyle = currentAppearanceStyle
        tabBar.onSelectTab = { [weak self] tab in
            DispatchQueue.main.async {
                self?.trigger("native-nav-select", data: ["tab": tab])
            }
        }
        rootView.addSubview(tabBar)

        let preferredWidth = tabBar.widthAnchor.constraint(
            equalTo: rootView.safeAreaLayoutGuide.widthAnchor,
            constant: -32
        )
        preferredWidth.priority = .defaultHigh

        NSLayoutConstraint.activate([
            tabBar.centerXAnchor.constraint(equalTo: rootView.safeAreaLayoutGuide.centerXAnchor),
            tabBar.bottomAnchor.constraint(equalTo: rootView.safeAreaLayoutGuide.bottomAnchor, constant: -6),
            tabBar.leadingAnchor.constraint(greaterThanOrEqualTo: rootView.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            tabBar.trailingAnchor.constraint(lessThanOrEqualTo: rootView.safeAreaLayoutGuide.trailingAnchor, constant: -16),
            tabBar.widthAnchor.constraint(lessThanOrEqualToConstant: 396),
            preferredWidth,
        ])

        nativeGlassTabBarObj = tabBar
        applyNativeChromeState()
    }

    @available(iOS 26.0, *)
    @MainActor
    private func applyNativeChromeState() {
        guard let tabBar = nativeGlassTabBarObj as? NativeGlassTabBarView else { return }
        let shouldShow = chromeVisible && !isKeyboardVisible && activeSession?.windowVisible != true
        tabBar.applyState(
            visible: shouldShow,
            activeTab: chromeActiveTab,
            hasPendingProposals: chromeHasPendingProposals,
            needsKey: chromeNeedsKey
        )
    }

    private func installKeyboardObservers() {
        guard keyboardObservers.isEmpty else { return }
        let center = NotificationCenter.default
        let showObs = center.addObserver(
            forName: UIResponder.keyboardWillShowNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.isKeyboardVisible = true
                if #available(iOS 26.0, *) {
                    self.applyNativeChromeState()
                }
            }
        }
        let hideObs = center.addObserver(
            forName: UIResponder.keyboardWillHideNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.isKeyboardVisible = false
                if #available(iOS 26.0, *) {
                    self.applyNativeChromeState()
                }
            }
        }
        keyboardObservers = [showObs, hideObs]
    }

    // MARK: - Collector WebView Lifecycle

    private func createCollectorWebView(session: ActiveSession) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = collectorDataStore
        config.allowsInlineMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.defaultWebpagePreferences.preferredContentMode = .desktop

        let controller = WKUserContentController()
        let weakHandler = WeakScriptMessageHandler(delegate: self)
        controller.add(weakHandler, name: Self.scriptHandlerName)

        let hookScript = buildNetworkHookScript(nonce: session.nonce, platform: session.platform)
        controller.addUserScript(
            WKUserScript(
                source: hookScript,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )
        config.userContentController = controller

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.customUserAgent = Self.desktopSafariUserAgent
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic
        return webView
    }

    @MainActor
    private func openVisibleInternal(title: String) {
        guard let webView = collectorWebView,
              let presenter = resolveTopViewController()
        else { return }

        let modal: CollectorModalViewController
        if let existing = modalVC, !existing.isBeingDismissed {
            modal = existing
        } else {
            let vc = CollectorModalViewController()
            vc.overrideUserInterfaceStyle = currentAppearanceStyle
            vc.onClose = { [weak self] in
                guard let self, let jobId = self.activeSession?.jobId else { return }
                self.hideVisibleInternal()
                self.trigger("modal-action", data: ["jobId": jobId, "action": "closed"])
            }
            vc.onDone = { [weak self] in
                guard let self, let jobId = self.activeSession?.jobId else { return }
                self.hideVisibleInternal()
                self.trigger("modal-action", data: ["jobId": jobId, "action": "resume"])
            }
            modalVC = vc
            modal = vc
        }

        modal.overrideUserInterfaceStyle = currentAppearanceStyle
        modal.setTitleText(title)
        modal.attachWebView(webView)

        if activeSession != nil {
            activeSession?.windowVisible = true
        }
        if #available(iOS 26.0, *) {
            applyNativeChromeState()
        }

        if modal.presentingViewController == nil && presenter !== modal {
            presenter.present(modal, animated: true)
        }
    }

    @MainActor
    private func hideVisibleInternal() {
        if let modal = modalVC {
            let wv = modal.detachWebView() ?? collectorWebView
            if let wv, let container = offscreenContainer {
                reattachToOffscreen(webView: wv, container: container)
            }
            let dismissingModal = modal
            if dismissingModal.presentingViewController != nil {
                dismissingModal.dismiss(animated: true) { [weak self] in
                    guard let self else { return }
                    if self.modalVC === dismissingModal {
                        self.modalVC = nil
                    }
                }
            } else if modalVC === dismissingModal {
                modalVC = nil
            }
        } else if let wv = collectorWebView, let container = offscreenContainer {
            reattachToOffscreen(webView: wv, container: container)
        }

        if activeSession != nil {
            activeSession?.windowVisible = false
        }
        if #available(iOS 26.0, *) {
            applyNativeChromeState()
        }
    }

    private func reattachToOffscreen(webView: WKWebView, container: UIView) {
        if webView.superview === container { return }
        webView.removeFromSuperview()
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.alpha = 1.0
        webView.transform = .identity
        webView.isUserInteractionEnabled = false
        webView.accessibilityElementsHidden = true
        container.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),
        ])
    }

    @MainActor
    private func destroyCollectorSessionLocked() {
        delayedCaptureWorkItem?.cancel()
        delayedCaptureWorkItem = nil

        if let modal = modalVC {
            _ = modal.detachWebView()
            if modal.presentingViewController != nil {
                modal.dismiss(animated: false)
            }
            modalVC = nil
        }

        if let webView = collectorWebView {
            webView.stopLoading()
            webView.navigationDelegate = nil
            webView.uiDelegate = nil
            let controller = webView.configuration.userContentController
            controller.removeScriptMessageHandler(forName: Self.scriptHandlerName)
            controller.removeAllUserScripts()
            webView.removeFromSuperview()
            collectorWebView = nil
        }

        offscreenContainer?.removeFromSuperview()
        offscreenContainer = nil
        activeSession = nil
        didAttemptCrashReload = false

        if #available(iOS 26.0, *) {
            applyNativeChromeState()
        }
    }

    // MARK: - Helpers

    private func resolveRootViewController() -> UIViewController? {
        if let vc = manager.viewController {
            return vc
        }
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene else { continue }
            if let key = windowScene.windows.first(where: { $0.isKeyWindow })?.rootViewController {
                return key
            }
            if let first = windowScene.windows.first?.rootViewController {
                return first
            }
        }
        return nil
    }

    private func resolveTopViewController() -> UIViewController? {
        var top = resolveRootViewController()
        while let presented = top?.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }

    private func finishPendingBackup() -> Invoke? {
        backupLock.lock()
        let invoke = pendingBackupInvoke
        let tempDir = pendingBackupTempDir
        pendingBackupInvoke = nil
        pendingBackupTempDir = nil
        backupLock.unlock()

        if let tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }
        return invoke
    }

    private func cleanupPendingBackupTempDir() {
        backupLock.lock()
        let tempDir = pendingBackupTempDir
        pendingBackupTempDir = nil
        pendingBackupInvoke = nil
        backupLock.unlock()

        if let tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }
    }

    private func purgeStaleBackupTempDirsAsync() {
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let fm = FileManager.default
            let tmpRoot = fm.temporaryDirectory
            guard let entries = try? fm.contentsOfDirectory(
                at: tmpRoot,
                includingPropertiesForKeys: [.isDirectoryKey],
                options: [.skipsHiddenFiles]
            ) else { return }
            var activeDir: URL?
            if let self {
                self.backupLock.lock()
                activeDir = self.pendingBackupTempDir?.standardizedFileURL
                self.backupLock.unlock()
            }
            for url in entries where url.lastPathComponent.hasPrefix("nm-backup-") {
                if let activeDir, url.standardizedFileURL == activeDir {
                    continue
                }
                try? fm.removeItem(at: url)
            }
        }
    }

    private static func sanitizeBackupFilename(_ raw: String) -> String {
        let disallowed = CharacterSet(charactersIn: "\\/:*?\"<>|\u{7f}")
            .union(.controlCharacters)
        let replaced = raw.unicodeScalars.map { scalar -> Character in
            disallowed.contains(scalar) ? "_" : Character(scalar)
        }
        let cleaned = String(replaced)
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: "."))
        if cleaned.isEmpty {
            return "seecue-backup.seecue"
        }
        let lower = cleaned.lowercased()
        if lower.hasSuffix(".seecue") || lower.hasSuffix(".newmeet") {
            return cleaned
        }
        return "\(cleaned).seecue"
    }

    private func defaultTitleForPlatform(_ platform: String) -> String {
        switch platform {
        case "douyin":
            return "登录抖音"
        case "xiaohongshu":
            return "登录小红书"
        case "weibo":
            return "登录微博"
        default:
            return "登录账号"
        }
    }

    private static func normalizeHost(_ raw: String) -> String {
        raw.trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
    }

    private func isAllowedUrl(_ urlString: String, platform: String, allowedHosts: [String]) -> Bool {
        if urlString.contains("\\") { return false }
        guard let components = URLComponents(string: urlString) else { return false }
        if components.user != nil || components.password != nil { return false }
        if components.port != nil { return false }
        guard let scheme = components.scheme?.lowercased() else { return false }
        let allowHttp = platform.lowercased() == "weibo"
        guard scheme == "https" || (allowHttp && scheme == "http") else { return false }
        guard let rawHost = components.host else { return false }
        let host = Self.normalizeHost(rawHost)
        if host.isEmpty || host.hasSuffix(".") { return false }
        if host == "localhost"
            || host.hasSuffix(".localhost")
            || host.hasSuffix(".local")
            || host.hasSuffix(".internal")
            || host.hasSuffix(".home.arpa")
        {
            return false
        }
        if host.contains(":") { return false }
        if host.allSatisfy({ $0.isASCII && $0.isNumber }) { return false }
        if host.hasPrefix("0x") && host.count > 2 && host.dropFirst(2).allSatisfy({ $0.isHexDigit }) {
            return false
        }
        let ipv4Regex = try? NSRegularExpression(pattern: #"^\d{1,3}(\.\d{1,3}){3}$"#)
        if let ipv4Regex,
           ipv4Regex.firstMatch(in: host, range: NSRange(host.startIndex..., in: host)) != nil
        {
            return false
        }
        return allowedHosts.contains { allowed in
            host == allowed || host.hasSuffix(".\(allowed)")
        }
    }

    private static func hostMatchesAny(_ host: String, domains: [String]) -> Bool {
        let clean = normalizeHost(host)
        return domains.contains { clean == $0 || clean.hasSuffix(".\($0)") }
    }

    private static func isAuthOrChallengeURL(_ url: URL) -> Bool {
        let host = url.host.map(normalizeHost) ?? ""
        if host.hasPrefix("passport.")
            || host.hasPrefix("login.")
            || host.hasPrefix("sso.")
            || host == "sec.douyin.com"
            || host.hasSuffix(".sec.douyin.com")
            || host.hasPrefix("verify.")
        {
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

    private func upgradeToHTTPS(_ url: URL) -> URL {
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.scheme?.lowercased() == "http"
        else {
            return url
        }
        components.scheme = "https"
        return components.url ?? url
    }

    private func normalizeDesktopProfileURL(
        _ url: URL,
        platform: String,
        allowedHosts: [String]
    ) -> URL? {
        let abs = url.absoluteString
        if abs.contains("\\") { return nil }
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.user == nil,
              components.password == nil,
              components.port == nil,
              let scheme = components.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let rawHost = components.host
        else {
            return nil
        }
        let host = Self.normalizeHost(rawHost)
        if host.isEmpty || host.hasSuffix(".") { return nil }
        if Self.isAuthOrChallengeURL(url) {
            return isAllowedUrl(abs, platform: platform, allowedHosts: allowedHosts) ? url : nil
        }

        let path = url.path
        let pathLower = path.lowercased()
        let segs = path.split(separator: "/").map(String.init)
        let plat = platform.lowercased()

        let candidate: URL
        switch plat {
        case "douyin":
            guard Self.hostMatchesAny(host, domains: ["douyin.com", "iesdouyin.com", "v.douyin.com"]) else {
                return nil
            }
            let upgraded = upgradeToHTTPS(url)
            if Self.hostMatchesAny(host, domains: ["iesdouyin.com"]),
               segs.count == 3,
               segs[0].lowercased() == "share",
               !segs[2].isEmpty,
               segs[2].allSatisfy({ $0.isASCII && $0.isNumber })
            {
                let kind = segs[1].lowercased()
                if kind == "video", let mapped = URL(string: "https://www.douyin.com/video/\(segs[2])") {
                    return isAllowedUrl(mapped.absoluteString, platform: platform, allowedHosts: allowedHosts) ? mapped : nil
                }
                if (kind == "note" || kind == "slides"),
                   let mapped = URL(string: "https://www.douyin.com/note/\(segs[2])")
                {
                    return isAllowedUrl(mapped.absoluteString, platform: platform, allowedHosts: allowedHosts) ? mapped : nil
                }
            }

            let hasModalId = components.queryItems?.contains { $0.name == "modal_id" } ?? false
            if hasModalId
                || pathLower.contains("/video/")
                || pathLower.contains("/note/")
                || pathLower.contains("/slides/")
                || pathLower.contains("/share/video/")
                || pathLower.contains("/share/note/")
                || pathLower.contains("/aweme/")
                || pathLower.contains("/api/")
            {
                candidate = upgraded
            } else {
                var rewritten: URL?
                if Self.hostMatchesAny(host, domains: ["douyin.com", "iesdouyin.com"]),
                   let range = path.range(of: "/share/user/", options: .caseInsensitive)
                {
                    let after = path[range.upperBound...]
                    let id = String(after.split(separator: "/").first ?? "")
                    if Self.isSafeProfileId(id) {
                        rewritten = URL(string: "https://www.douyin.com/user/\(id)")
                    }
                }
                if rewritten == nil,
                   Self.hostMatchesAny(host, domains: ["iesdouyin.com"])
                   || host == "m.douyin.com"
                   || pathLower.hasPrefix("/share/user")
                   || pathLower.hasPrefix("/share/profile")
                {
                    let secUid = components.queryItems?.first(where: { $0.name == "sec_uid" || $0.name == "sec_user_id" })?.value
                    if Self.isSafeProfileId(secUid), let secUid {
                        rewritten = URL(string: "https://www.douyin.com/user/\(secUid)")
                    }
                }
                candidate = rewritten ?? upgraded
            }

        case "weibo":
            guard Self.hostMatchesAny(host, domains: allowedHosts) else { return nil }
            let isSinglePost: Bool = {
                if pathLower.contains("/detail/") || pathLower.contains("/status/") {
                    return true
                }
                if segs.count >= 2,
                   segs[0].allSatisfy({ $0.isASCII && $0.isNumber }),
                   segs[1].allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber) })
                {
                    let sub = segs[1].lowercased()
                    return !["profile", "fans", "follow", "home", "info"].contains(sub)
                }
                return false
            }()
            if isSinglePost {
                candidate = Self.hostMatchesAny(host, domains: ["weibo.com"]) ? upgradeToHTTPS(url) : url
            } else if Self.hostMatchesAny(host, domains: ["m.weibo.cn", "weibo.cn"]),
                      !Self.hostMatchesAny(host, domains: ["passport.weibo.cn"])
            {
                var rewritten: URL?
                if segs.count == 2,
                   segs[0].lowercased() == "u" || segs[0].lowercased() == "profile",
                   Self.isDigitsMin(segs[1], minLen: 5)
                {
                    rewritten = URL(string: "https://weibo.com/u/\(segs[1])")
                } else if segs.count == 2 || segs.count == 3,
                          segs[0].lowercased() == "p",
                          segs.count == 2 || ["home", "weibo", "album", "info"].contains(segs[2].lowercased())
                {
                    let pid = segs[1]
                    let uid: String?
                    if pid.hasPrefix("100505") {
                        uid = String(pid.dropFirst(6))
                    } else if pid.hasPrefix("107603") {
                        uid = String(pid.dropFirst(6))
                    } else {
                        uid = nil
                    }
                    if Self.isDigitsMin(uid, minLen: 5), let uid {
                        rewritten = URL(string: "https://weibo.com/u/\(uid)")
                    }
                } else if segs.count == 2,
                          segs[0].lowercased() == "p",
                          segs[1].lowercased() == "index",
                          let cid = components.queryItems?.first(where: { $0.name.lowercased() == "containerid" })?.value
                {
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
                } else if host == "weibo.cn", segs.count == 1, Self.isDigitsMin(segs[0], minLen: 5) {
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
                        && !segLower.contains("%5c")
                    {
                        var c = URLComponents()
                        c.scheme = "https"
                        c.host = "weibo.com"
                        c.path = "/n/\(seg)"
                        rewritten = c.url
                    }
                }
                candidate = rewritten ?? url
            } else {
                candidate = Self.hostMatchesAny(host, domains: ["weibo.com"]) ? upgradeToHTTPS(url) : url
            }

        case "xiaohongshu":
            guard Self.hostMatchesAny(host, domains: ["xiaohongshu.com", "xhslink.com"]) else {
                return nil
            }
            let upgraded = upgradeToHTTPS(url)
            if pathLower.contains("/explore/")
                || pathLower.contains("/discovery/item/")
                || pathLower.contains("/search_result/")
            {
                candidate = upgraded
            } else {
                let isMobileOrBare = host == "m.xiaohongshu.com" || host == "xiaohongshu.com"
                let isXhs = Self.hostMatchesAny(host, domains: ["xiaohongshu.com"])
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
                   Self.isHexNonEmpty(hexId),
                   isMobileOrBare || (isXhs && isH5),
                   var comp = URLComponents(url: upgraded, resolvingAgainstBaseURL: false)
                {
                    comp.scheme = "https"
                    comp.host = "www.xiaohongshu.com"
                    comp.path = "/user/profile/\(hexId)"
                    comp.fragment = nil
                    if let items = comp.percentEncodedQueryItems {
                        let kept = items.filter { item in
                            let lower = (item.name.removingPercentEncoding ?? item.name).lowercased()
                            return !lower.hasPrefix("utm_") && lower != "xhsshare"
                        }
                        comp.percentEncodedQueryItems = kept.isEmpty ? nil : kept
                    }
                    candidate = comp.url ?? upgraded
                } else {
                    candidate = upgraded
                }
            }

        default:
            return nil
        }

        return isAllowedUrl(candidate.absoluteString, platform: platform, allowedHosts: allowedHosts) ? candidate : nil
    }

    private static func cookieDomainMatches(cookieDomain: String, requestHost: String) -> Bool {
        let normalizedCookieDomain = normalizeHost(cookieDomain)
        let isDomainCookie = normalizedCookieDomain.hasPrefix(".")
        let bare = isDomainCookie ? String(normalizedCookieDomain.dropFirst()) : normalizedCookieDomain
        guard !bare.isEmpty else { return false }
        if requestHost == bare {
            return true
        }
        return isDomainCookie && requestHost.hasSuffix(".\(bare)")
    }

    private static func cookiePathMatches(cookiePath: String, requestPath: String) -> Bool {
        let cPath = cookiePath.isEmpty ? "/" : cookiePath
        let rPath = requestPath.isEmpty ? "/" : requestPath
        if rPath == cPath {
            return true
        }
        guard rPath.hasPrefix(cPath) else {
            return false
        }
        if cPath.hasSuffix("/") {
            return true
        }
        let nextIndex = rPath.index(rPath.startIndex, offsetBy: cPath.count)
        return nextIndex < rPath.endIndex && rPath[nextIndex] == "/"
    }

    private static func jsQuoted(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [value], options: []),
              let arr = String(data: data, encoding: .utf8),
              arr.count >= 2
        else {
            return "\"\""
        }
        return String(arr.dropFirst().dropLast())
    }

    private func buildNetworkHookScript(nonce: String, platform: String) -> String {
        let safeNonce = Self.jsQuoted(nonce)
        let safePlatform = Self.jsQuoted(platform)
        return #"""
(function(){
  try {
    var NONCE = \#(safeNonce);
    var PLATFORM = \#(safePlatform);
    if (window.__nmHookInstalled) return;
    window.__nmHookInstalled = true;
    var MAX_BODY = 2097152;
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
    function emitApi(url, status, text) {
      try {
        var handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nmCollector;
        if (!handler || !text) return;
        if (text.length > MAX_BODY) return;
        var t = text.trim();
        if (t[0] !== '{' && t[0] !== '[') return;
        handler.postMessage({
          type: 'api',
          nonce: NONCE,
          url: String(url),
          status: Number(status || 200),
          bodyText: t
        });
      } catch (e) {}
    }
    var origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = function() {
        var reqUrl = '';
        try {
          var arg0 = arguments[0];
          reqUrl = typeof arg0 === 'string' ? arg0 : (arg0 && arg0.url) || '';
        } catch (e) {}
        return origFetch.apply(this, arguments).then(function(resp) {
          try {
            var fullUrl = (resp && resp.url) || reqUrl;
            if (resp && resp.ok && matched(fullUrl)) {
              resp.clone().text().then(function(txt) {
                emitApi(fullUrl, resp.status, txt);
              }).catch(function(){});
            }
          } catch (e) {}
          return resp;
        });
      };
    }
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url) {
      try { this.__nmUrl = String(url || ''); } catch (e) {}
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function() {
      var xhr = this;
      try {
        xhr.addEventListener('load', function() {
          try {
            var u = xhr.responseURL || xhr.__nmUrl || '';
            if (xhr.status >= 200 && xhr.status < 300 && matched(u)) {
              var rt = xhr.responseType || '';
              if (rt === '' || rt === 'text') {
                emitApi(u, xhr.status, xhr.responseText || '');
              } else if (rt === 'json' && xhr.response) {
                emitApi(u, xhr.status, JSON.stringify(xhr.response));
              }
            }
          } catch (e) {}
        });
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
  } catch (e) {}
})();
"""#
    }

    private func buildCaptureScript(nonce: String, platform: String) -> String {
        let safeNonce = Self.jsQuoted(nonce)
        let safePlatform = Self.jsQuoted(platform)
        return #"""
(function(){
  try {
    var NONCE = \#(safeNonce);
    var PLATFORM = \#(safePlatform);
    var url = String(window.location.href || '');
    var title = String(document.title || '');
    var bodyText = String((document.body && document.body.innerText) || '').slice(0, 3000);
    var combined = title + '\n' + bodyText;

    var hasCaptcha = /验证码|安全验证|人机验证|拖动滑块|完成拼图|请点击下图|旋转图片|环境异常|访问频次过高/.test(combined)
      || /captcha|verifycenter|sec\.douyin|baxia/i.test(url);
    var hasLoginWall = /扫码登录|请先登录|登录后查看更多|立即登录|手机验证码登录|账号登录|登录\/注册/.test(combined)
      || /passport\.weibo\.com|login\.sina\.com\.cn|\/login\b/i.test(url);
    var isSinglePost = false;
    if (PLATFORM === 'douyin') isSinglePost = /\/(?:video|note|slides|share\/video|share\/note)\//.test(url);
    else if (PLATFORM === 'xiaohongshu') isSinglePost = /\/(?:explore|discovery\/item|search_result)\//.test(url);
    else if (PLATFORM === 'weibo') isSinglePost = /\/(?:detail|status)\//.test(url);

    var isPrivateHint = /设为私密|已设为私密|暂不公开|隐私保护|内容不可见|私密账号|对方已隐藏|仅自己可见|暂无权限/.test(bodyText);

    function pick(sels) {
      for (var i = 0; i < sels.length; i++) {
        var el = document.querySelector(sels[i]);
        var t = el && (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) return t;
      }
      return undefined;
    }

    var profile = { stats: [], tags: [] };
    var cards = [];
    var ssrState = null;

    if (PLATFORM === 'douyin') {
      profile.nickname = pick(['[data-e2e="user-info"] h1', 'main h1', 'h1', '.nickname', '[class*="user-name"]']);
      profile.bio = pick(['[data-e2e="user-info-desc"]', '[class*="signature"]', '[class*="desc"]']);
      var ipm = bodyText.match(/IP属地[:：]\s*([^\s\n]+)/);
      if (ipm) profile.ipLocation = ipm[1];
      var hm = bodyText.match(/抖音号[:：]\s*([A-Za-z0-9._-]+)/);
      if (hm) profile.handle = hm[1];
      try {
        var rdEl = document.getElementById('RENDER_DATA');
        if (rdEl && rdEl.textContent) {
          ssrState = ssrState || {};
          ssrState.renderData = JSON.parse(decodeURIComponent(rdEl.textContent));
        }
      } catch (e) {}
      try {
        if (window._ROUTER_DATA && typeof window._ROUTER_DATA === 'object') {
          ssrState = ssrState || {};
          ssrState.routerData = window._ROUTER_DATA;
        }
      } catch (e) {}
      var dyLinks = document.querySelectorAll('a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"]');
      var dySeen = {};
      for (var i = 0; i < dyLinks.length && cards.length < 20; i++) {
        var a = dyLinks[i];
        var txt = (a.textContent || '').replace(/\s+/g, ' ').trim();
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
      if (rid) profile.handle = rid.replace(/小红书号[:：]\s*/i, '').trim();
      var xip = pick(['.user-IP', '[class*="user-IP"]']);
      if (xip) profile.ipLocation = xip.replace(/IP属地[:：]\s*/i, '').trim();
      try {
        if (window.__INITIAL_STATE__ && typeof window.__INITIAL_STATE__ === 'object') {
          ssrState = { initialState: window.__INITIAL_STATE__ };
        }
      } catch (e) {}
      var xCards = document.querySelectorAll('section.note-item, .note-item, [class*="note-item"]');
      var xSeen = {};
      for (var j = 0; j < xCards.length && cards.length < 20; j++) {
        var xc = xCards[j];
        var tEl = xc.querySelector('.title, .footer .title, a.title');
        var xTitle = tEl ? (tEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
        var xText = xTitle || (xc.textContent || '').replace(/\s+/g, ' ').trim();
        if (xText.length < 2) continue;
        var xKey = xText.slice(0, 60);
        if (xSeen[xKey]) continue;
        xSeen[xKey] = true;
        var xa = xc.querySelector('a[href*="/explore/"]');
        var xImg = xc.querySelector('img');
        cards.push({
          title: xTitle ? xTitle.slice(0, 120) : undefined,
          text: xText.slice(0, 240),
          url: xa ? xa.href : undefined,
          coverUrl: xImg ? xImg.src : undefined
        });
      }
    } else if (PLATFORM === 'weibo') {
      profile.nickname = pick(['[class*="ProfileHeader_name"]', '.profile-name', '.txt-shadow', 'h1']);
      profile.bio = pick(['[class*="ProfileHeader_intro"]', '[class*="ProfileHeader_desc"]', '.profile-desc', '.item-info-page .m-text-cut']);
      var wip = bodyText.match(/IP属地[:：]\s*([^\s\n]+)/);
      if (wip) profile.ipLocation = wip[1];
      var wCards = document.querySelectorAll('article, [class*="Feed_body"], .wb-text, .weibo-text');
      var wSeen = {};
      for (var k = 0; k < wCards.length && cards.length < 20; k++) {
        var wc = wCards[k];
        var wText = (wc.textContent || '').replace(/\s+/g, ' ').trim();
        if (wText.length < 4) continue;
        var wKey = wText.slice(0, 60);
        if (wSeen[wKey]) continue;
        wSeen[wKey] = true;
        var wImg = wc.querySelector('img');
        cards.push({
          text: wText.slice(0, 240),
          coverUrl: wImg ? wImg.src : undefined
        });
      }
    }

    var safeSsr = null;
    if (ssrState) {
      try {
        var s = JSON.stringify(ssrState);
        if (s.length <= 1500000) safeSsr = JSON.parse(s);
      } catch (e) {}
    }

    var payload = {
      pageUrl: url,
      pageTitle: title,
      signals: {
        hasLoginWall: hasLoginWall,
        hasCaptcha: hasCaptcha,
        isSinglePost: isSinglePost
      },
      ssrState: safeSsr,
      domSnapshot: {
        profile: profile,
        cards: cards,
        bodyTextSample: bodyText.slice(0, 2000),
        isPrivateHint: isPrivateHint
      }
    };

    var handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nmCollector;
    if (handler) {
      handler.postMessage({
        type: 'page-state',
        nonce: NONCE,
        payloadJson: JSON.stringify(payload)
      });
    }
  } catch (e) {}
})();
"""#
    }
}

// MARK: - WKScriptMessageHandler

extension SocialCollectorPlugin: WKScriptMessageHandler {
    public func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.scriptHandlerName,
              message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any],
              let type = body["type"] as? String,
              let nonce = body["nonce"] as? String
        else { return }

        guard let session = activeSession, session.nonce == nonce else { return }

        switch type {
        case "api":
            guard let url = body["url"] as? String,
                  let bodyText = body["bodyText"] as? String,
                  !url.isEmpty,
                  !bodyText.isEmpty,
                  bodyText.utf16.count <= Self.maxBridgePayloadUTF16Length,
                  isAllowedUrl(url, platform: session.platform, allowedHosts: session.allowedHosts)
            else { return }
            let status = (body["status"] as? NSNumber)?.intValue ?? 200
            let jobId = session.jobId
            DispatchQueue.main.async { [weak self] in
                guard let self, let current = self.activeSession,
                      current.nonce == nonce, current.jobId == jobId
                else { return }
                self.trigger("api-response", data: [
                    "jobId": jobId,
                    "url": url,
                    "status": status,
                    "bodyText": bodyText,
                ])
            }

        case "page-state":
            guard let frameUrl = message.frameInfo.request.url?.absoluteString,
                  isAllowedUrl(frameUrl, platform: session.platform, allowedHosts: session.allowedHosts),
                  let payloadJson = body["payloadJson"] as? String,
                  !payloadJson.isEmpty,
                  payloadJson.utf16.count <= Self.maxBridgePayloadUTF16Length
            else { return }
            let jobId = session.jobId
            DispatchQueue.main.async { [weak self] in
                guard let self, let current = self.activeSession,
                      current.nonce == nonce, current.jobId == jobId
                else { return }
                self.trigger("page-state", data: [
                    "jobId": jobId,
                    "payloadJson": payloadJson,
                ])
            }

        default:
            break
        }
    }
}

// MARK: - WKNavigationDelegate & WKUIDelegate

extension SocialCollectorPlugin: WKNavigationDelegate, WKUIDelegate {
    public func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let session = activeSession, let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        let abs = url.absoluteString
        if abs == "about:blank" || abs.hasPrefix("about:srcdoc") {
            decisionHandler(.allow)
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        guard scheme == "http" || scheme == "https" else {
            // Never launch external apps or custom schemes (snssdk1128://, xhsdiscover://, sinaweibo://, itms-apps://, etc.)
            decisionHandler(.cancel)
            return
        }

        let isMainOrNew = navigationAction.targetFrame == nil || navigationAction.targetFrame?.isMainFrame == true
        let isGet = (navigationAction.request.httpMethod ?? "GET").uppercased() == "GET"
        if isMainOrNew && isGet,
           let normalized = normalizeDesktopProfileURL(url, platform: session.platform, allowedHosts: session.allowedHosts),
           normalized.absoluteString != abs
        {
            if var mutableSession = activeSession,
               mutableSession.nonce == session.nonce,
               mutableSession.rewriteCount < 5,
               !mutableSession.rewrittenTargets.contains(normalized.absoluteString)
            {
                mutableSession.rewrittenTargets.insert(normalized.absoluteString)
                mutableSession.rewriteCount += 1
                activeSession = mutableSession
                let expectedNonce = session.nonce
                decisionHandler(.cancel)
                DispatchQueue.main.async { [weak self, weak webView] in
                    guard let self, let webView,
                          self.activeSession?.nonce == expectedNonce,
                          self.collectorWebView === webView
                    else { return }
                    webView.load(URLRequest(url: normalized))
                }
                return
            }
        }
        if !isAllowedUrl(abs, platform: session.platform, allowedHosts: session.allowedHosts) {
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    public func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let session = activeSession,
           let url = navigationAction.request.url,
           isAllowedUrl(url.absoluteString, platform: session.platform, allowedHosts: session.allowedHosts)
        {
            let target = normalizeDesktopProfileURL(url, platform: session.platform, allowedHosts: session.allowedHosts) ?? url
            webView.load(URLRequest(url: target))
        }
        return nil
    }

    public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let session = activeSession, webView === collectorWebView else { return }
        didAttemptCrashReload = false
        guard let urlString = webView.url?.absoluteString,
              isAllowedUrl(urlString, platform: session.platform, allowedHosts: session.allowedHosts)
        else { return }

        let hookScript = buildNetworkHookScript(nonce: session.nonce, platform: session.platform)
        let captureScript = buildCaptureScript(nonce: session.nonce, platform: session.platform)
        webView.evaluateJavaScript(hookScript, completionHandler: nil)
        webView.evaluateJavaScript(captureScript, completionHandler: nil)

        delayedCaptureWorkItem?.cancel()
        let expectedNonce = session.nonce
        let work = DispatchWorkItem { [weak self, weak webView] in
            guard let self, let webView,
                  let current = self.activeSession,
                  current.nonce == expectedNonce,
                  self.collectorWebView === webView
            else { return }
            let delayedScript = self.buildCaptureScript(nonce: current.nonce, platform: current.platform)
            webView.evaluateJavaScript(delayedScript, completionHandler: nil)
        }
        delayedCaptureWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.2, execute: work)
    }

    public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard let session = activeSession, webView === collectorWebView else { return }
        guard !didAttemptCrashReload,
              let url = webView.url,
              isAllowedUrl(url.absoluteString, platform: session.platform, allowedHosts: session.allowedHosts)
        else { return }
        didAttemptCrashReload = true
        webView.reload()
    }
}

// MARK: - UIDocumentPickerDelegate & UIAdaptivePresentationControllerDelegate

extension SocialCollectorPlugin: UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
    public func documentPicker(
        _ controller: UIDocumentPickerViewController,
        didPickDocumentsAt urls: [URL]
    ) {
        let pending = finishPendingBackup()
        pending?.resolve(["saved": true, "cancelled": false])
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        let pending = finishPendingBackup()
        pending?.resolve(["saved": false, "cancelled": true])
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        let pending = finishPendingBackup()
        pending?.resolve(["saved": false, "cancelled": true])
    }
}
