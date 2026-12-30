import AppKit
import SwiftUI

/// macOS 顶层合规弹窗挂载修饰符：纯 SwiftUI `ViewModifier` + 异步主线程合并调度，
/// 彻底避免向 SwiftUI 布局树插入 `NSViewRepresentable`，通过 AppKit `beginSheet` 挂载到窗口/Sheet 栈顶。
private struct ComplianceSheetPresenterModifier: ViewModifier {
    let store: AppStore
    @State private var presenter = TopMostCompliancePresenter()

    func body(content: Content) -> some View {
        content
            .onAppear {
                presenter.scheduleSync(store: store)
            }
            .onChange(of: store.activeComplianceSheet) { _, _ in
                presenter.scheduleSync(store: store)
            }
            .onChange(of: store.themePreference) { _, _ in
                presenter.scheduleSync(store: store)
            }
            .onDisappear {
                presenter.cancelPendingRetry()
            }
    }
}

extension View {
    func complianceSheetPresenter(store: AppStore) -> some View {
        modifier(ComplianceSheetPresenterModifier(store: store))
    }
}

private final class ComplianceSheetWindow: NSWindow {
    var isModalCompliance: Bool = false
    var onRequestCancel: (() -> Void)?

    override func cancelOperation(_ sender: Any?) {
        guard !isModalCompliance else { return }
        onRequestCancel?()
    }
}

@MainActor
final class TopMostCompliancePresenter: NSObject {
    weak var store: AppStore?

    private var currentSheetWindow: ComplianceSheetWindow?
    private var currentHostingController: NSHostingController<AnyView>?
    private weak var currentParentWindow: NSWindow?
    private var currentSheetId: UUID?
    private var currentSheet: ActiveComplianceSheet?
    private var isDismissing: Bool = false
    private var isSyncScheduled: Bool = false
    private var cancelToken: Int = 0
    private var syncToken: Int = 0
    private var retryTask: Task<Void, Never>?
    private var parentCloseObserver: NSObjectProtocol?

    deinit {
        retryTask?.cancel()
        if let parentCloseObserver {
            NotificationCenter.default.removeObserver(parentCloseObserver)
        }
    }

    func cancelPendingRetry() {
        syncToken += 1
        cancelToken += 1
        isSyncScheduled = false
        retryTask?.cancel()
        retryTask = nil
    }

    /// 合并并异步调度弹窗状态同步，严格脱离 SwiftUI 当前布局/更新周期。
    func scheduleSync(store: AppStore) {
        self.store = store
        guard !isSyncScheduled else { return }
        isSyncScheduled = true
        let capturedCancelToken = cancelToken
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.isSyncScheduled = false
                guard self.cancelToken == capturedCancelToken, let store = self.store else { return }
                self.sync(
                    store: store,
                    activeSheet: store.activeComplianceSheet,
                    themePreference: store.themePreference
                )
            }
        }
    }

    func sync(
        store: AppStore,
        activeSheet: ActiveComplianceSheet?,
        themePreference: ThemePreference
    ) {
        self.store = store
        retryTask?.cancel()
        retryTask = nil

        let appearance = Self.appearance(for: themePreference)
        currentSheetWindow?.appearance = appearance

        guard let sheet = activeSheet else {
            syncToken += 1
            guard currentSheetWindow != nil else {
                currentSheetId = nil
                currentSheet = nil
                isDismissing = false
                store.completeActiveComplianceSheetDismiss(fallbackResult: false)
                return
            }
            dismissCurrent()
            return
        }

        // 同一个弹窗 ID（如并发合并了 missingOrigins / isTriggeredByAction）：仅当内容变更时刷新 rootView
        if currentSheetId == sheet.id, let hosting = currentHostingController {
            if currentSheet != sheet {
                currentSheet = sheet
                hosting.rootView = makeRootView(for: sheet, store: store)
            }
            currentSheetWindow?.appearance = appearance
            return
        }

        // 防御：若当前仍挂着旧弹窗，先等旧弹窗结束动画后再呈递新弹窗
        if currentSheetWindow != nil {
            dismissCurrent()
            return
        }

        guard let baseWindow = resolveBaseWindow() else {
            scheduleDeferredSync(delayMilliseconds: 50)
            return
        }

        let targetWindow = Self.topMostSheetWindow(from: baseWindow, excluding: nil)
        let hosting = NSHostingController(rootView: makeRootView(for: sheet, store: store))
        hosting.sizingOptions = [.preferredContentSize]

        let isModal: Bool = {
            if case .privacyPolicy = sheet { return true }
            return false
        }()

        let window = ComplianceSheetWindow(
            contentRect: NSRect(x: 0, y: 0, width: 440, height: 520),
            styleMask: [.titled],
            backing: .buffered,
            defer: false
        )
        window.isReleasedWhenClosed = false
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.appearance = appearance
        window.backgroundColor = NSColor(SeeCueColor.canvas)
        window.isModalCompliance = isModal
        window.contentViewController = hosting
        window.onRequestCancel = { [weak self] in
            guard let self else { return }
            self.dismissCurrent()
        }

        let preferredSize = hosting.view.fittingSize
        if preferredSize.width > 100 && preferredSize.height > 100 {
            window.setContentSize(preferredSize)
        }

        syncToken += 1
        currentSheetWindow = window
        currentHostingController = hosting
        currentParentWindow = targetWindow
        currentSheetId = sheet.id
        currentSheet = sheet
        isDismissing = false

        observeParentClose(targetWindow)

        targetWindow.beginSheet(window) { [weak self, weak window] _ in
            Task { @MainActor [weak self, weak window] in
                guard let self, let window, self.currentSheetWindow === window else { return }
                self.finishDismissCleanupAndNotifyStore()
            }
        }
        store.markComplianceSheetMounted(id: sheet.id)
    }

    private func dismissCurrent() {
        guard !isDismissing, let window = currentSheetWindow else { return }
        isDismissing = true
        syncToken += 1

        if let parent = window.sheetParent ?? currentParentWindow, parent.sheets.contains(window) {
            parent.endSheet(window)
        } else {
            finishDismissCleanupAndNotifyStore()
        }
    }

    private func finishDismissCleanupAndNotifyStore() {
        if let parentCloseObserver {
            NotificationCenter.default.removeObserver(parentCloseObserver)
            self.parentCloseObserver = nil
        }
        currentSheetWindow?.orderOut(nil)
        currentSheetWindow = nil
        currentHostingController = nil
        currentParentWindow = nil
        currentSheetId = nil
        currentSheet = nil
        isDismissing = false

        guard let store else { return }
        store.completeActiveComplianceSheetDismiss(fallbackResult: false)
        if store.activeComplianceSheet != nil {
            scheduleSync(store: store)
        }
    }

    private func observeParentClose(_ parent: NSWindow) {
        if let parentCloseObserver {
            NotificationCenter.default.removeObserver(parentCloseObserver)
        }
        parentCloseObserver = NotificationCenter.default.addObserver(
            forName: NSWindow.willCloseNotification,
            object: parent,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, self.currentSheetWindow != nil else { return }
                self.finishDismissCleanupAndNotifyStore()
            }
        }
    }

    private func scheduleDeferredSync(delayMilliseconds: Int) {
        syncToken += 1
        let capturedToken = syncToken
        retryTask?.cancel()
        retryTask = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .milliseconds(delayMilliseconds))
            guard !Task.isCancelled, let self, self.syncToken == capturedToken, let store = self.store else { return }
            self.sync(
                store: store,
                activeSheet: store.activeComplianceSheet,
                themePreference: store.themePreference
            )
        }
    }

    private func resolveBaseWindow() -> NSWindow? {
        if let key = NSApp.keyWindow {
            return key
        }
        if let main = NSApp.mainWindow {
            return main
        }
        return NSApp.windows.first(where: { $0.isVisible && !$0.isSheet })
    }

    private static func topMostSheetWindow(from base: NSWindow, excluding excluded: NSWindow?) -> NSWindow {
        var current = base
        while let next = current.sheets.last(where: { $0 !== excluded && $0.isVisible }) {
            current = next
        }
        return current
    }

    private static func appearance(for preference: ThemePreference) -> NSAppearance? {
        switch preference {
        case .system: return nil
        case .light: return NSAppearance(named: .aqua)
        case .dark: return NSAppearance(named: .darkAqua)
        }
    }

    private func makeRootView(for sheet: ActiveComplianceSheet, store: AppStore) -> AnyView {
        let openURLAction = OpenURLAction { url in
            guard let scheme = url.scheme?.lowercased() else { return .discarded }
            if scheme == "seecue" {
                store.handleSeeCueLink(url)
                return .handled
            }
            if scheme == "http" || scheme == "https" {
                return .systemAction
            }
            return .discarded
        }

        switch sheet {
        case .privacyPolicy:
            return AnyView(
                PrivacyPolicyGateSheet(store: store)
                    .tint(SeeCueColor.accent)
                    .preferredColorScheme(store.preferredColorScheme)
                    .environment(\.openURL, openURLAction)
            )
        case .aiConsent(let context):
            return AnyView(
                AIPrivacyConsentSheet(store: store, context: context)
                    .tint(SeeCueColor.accent)
                    .preferredColorScheme(store.preferredColorScheme)
                    .environment(\.openURL, openURLAction)
            )
        case .socialCollectNotice:
            return AnyView(
                SocialCollectNoticeSheet(store: store)
                    .tint(SeeCueColor.accent)
                    .preferredColorScheme(store.preferredColorScheme)
                    .environment(\.openURL, openURLAction)
            )
        }
    }
}
