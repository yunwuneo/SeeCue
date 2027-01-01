import AppKit
import SwiftUI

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
    private weak var store: AppStore?
    var mainWindow: (() -> NSWindow?)?

    private var currentSheetWindow: ComplianceSheetWindow?
    private var currentHostingController: NSHostingController<AnyView>?
    private weak var currentParentWindow: NSWindow?
    private var currentSheetId: UUID?
    private var currentSheet: ActiveComplianceSheet?
    private var isDismissing: Bool = false
    private var isSyncScheduled: Bool = false
    private var parentCloseObserver: NSObjectProtocol?

    deinit {
        if let parentCloseObserver {
            NotificationCenter.default.removeObserver(parentCloseObserver)
        }
    }

    /// 合并并异步调度弹窗状态同步，严格脱离 SwiftUI 当前布局/更新周期。
    func scheduleSync(store: AppStore) {
        self.store = store
        guard !isSyncScheduled else { return }
        isSyncScheduled = true
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.isSyncScheduled = false
                guard let store = self.store else { return }
                self.sync(
                    store: store,
                    activeSheet: store.activeComplianceSheet,
                    themePreference: store.themePreference
                )
            }
        }
    }

    private func sync(
        store: AppStore,
        activeSheet: ActiveComplianceSheet?,
        themePreference: ThemePreference
    ) {
        self.store = store

        let appearance = Self.appearance(for: themePreference)
        currentSheetWindow?.appearance = appearance

        guard let sheet = activeSheet else {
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

        let baseWindow: NSWindow?
        if case .desktopCaptureConsent = sheet {
            baseWindow = nil
        } else {
            baseWindow = resolveBaseWindow()
        }
        let targetWindow = baseWindow.map(Self.topMostSheetWindow(from:))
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

        currentSheetWindow = window
        currentHostingController = hosting
        currentParentWindow = targetWindow
        currentSheetId = sheet.id
        currentSheet = sheet
        isDismissing = false

        if let targetWindow {
            if !NSApp.isActive {
                NSApp.activate(ignoringOtherApps: true)
                baseWindow?.orderFront(nil)
            }
            observeParentClose(targetWindow, presenting: window)
            targetWindow.beginSheet(window) { [weak self, weak window] _ in
                Task { @MainActor [weak self, weak window] in
                    guard let self, let window, self.currentSheetWindow === window else { return }
                    self.finishDismissCleanupAndNotifyStore()
                }
            }
        } else {
            window.level = .modalPanel
            window.center()
            NSApp.activate(ignoringOtherApps: true)
            window.makeKeyAndOrderFront(nil)
        }
        store.markComplianceSheetMounted(id: sheet.id)
    }

    private func dismissCurrent() {
        guard !isDismissing, let window = currentSheetWindow else { return }
        isDismissing = true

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

    private func observeParentClose(_ parent: NSWindow, presenting window: NSWindow) {
        if let parentCloseObserver {
            NotificationCenter.default.removeObserver(parentCloseObserver)
        }
        parentCloseObserver = NotificationCenter.default.addObserver(
            forName: NSWindow.willCloseNotification,
            object: parent,
            queue: .main
        ) { [weak self, weak window] _ in
            Task { @MainActor [weak self, weak window] in
                guard let self, let window, self.currentSheetWindow === window else { return }
                self.finishDismissCleanupAndNotifyStore()
            }
        }
    }

    private func resolveBaseWindow() -> NSWindow? {
        guard let window = mainWindow?(), window.isVisible, window.isOnActiveSpace, !window.isMiniaturized,
              !(window is DesktopPetAuxiliaryPanel) else { return nil }
        return window
    }

    private static func topMostSheetWindow(from base: NSWindow) -> NSWindow {
        var current = base
        while let next = current.sheets.last(where: { $0.isVisible && !($0 is DesktopPetAuxiliaryPanel) }) {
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
        case .desktopCaptureConsent:
            return AnyView(
                DesktopCaptureConsentSheet(store: store)
                    .tint(SeeCueColor.accent)
                    .preferredColorScheme(store.preferredColorScheme)
            )
        }
    }
}
