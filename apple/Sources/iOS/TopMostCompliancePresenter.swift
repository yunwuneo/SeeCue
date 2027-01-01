import SwiftUI
import UIKit

/// iOS 顶层合规弹窗挂载修饰符：纯 SwiftUI `ViewModifier` + 异步主线程合并调度，
/// 彻底避免向 SwiftUI 布局树插入 `UIViewControllerRepresentable`，并绕开兄弟 `.sheet` 嵌套限制与 `NSISEngine` 重入崩溃。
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

private final class ComplianceHostingController<Content: View>: UIHostingController<Content> {
    var onUnexpectedDismiss: (() -> Void)?

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || presentingViewController == nil {
            onUnexpectedDismiss?()
        }
    }
}

@MainActor
final class TopMostCompliancePresenter: NSObject, UIAdaptivePresentationControllerDelegate {
    weak var store: AppStore?

    private var currentHostingController: ComplianceHostingController<AnyView>?
    private var currentSheetId: UUID?
    private var currentSheet: ActiveComplianceSheet?
    private var isPresenting: Bool = false
    private var isDismissing: Bool = false
    private var isSyncScheduled: Bool = false
    private var cancelToken: Int = 0
    private var syncToken: Int = 0
    private var retryTask: Task<Void, Never>?

    deinit {
        retryTask?.cancel()
    }

    func cancelPendingRetry() {
        syncToken += 1
        cancelToken += 1
        isSyncScheduled = false
        retryTask?.cancel()
        retryTask = nil
    }

    /// 合并并异步调度弹窗状态同步，严格脱离 SwiftUI 当前布局/更新周期与 `NSISEngine` 求解栈。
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

        let uiStyle = Self.userInterfaceStyle(for: themePreference)
        currentHostingController?.overrideUserInterfaceStyle = uiStyle

        guard let sheet = activeSheet else {
            syncToken += 1
            guard let hosted = currentHostingController else {
                currentSheetId = nil
                currentSheet = nil
                isPresenting = false
                isDismissing = false
                store.completeActiveComplianceSheetDismiss(fallbackResult: false)
                return
            }
            if isPresenting {
                // 等待 present 动画完成回调中自动触发 dismiss，避免同帧警告
                return
            }
            dismissHosted(hosted, store: store)
            return
        }

        // 同一个弹窗 ID（如并发请求合并了 missingOrigins / isTriggeredByAction）：仅当内容变更时刷新 rootView
        if currentSheetId == sheet.id, let hosted = currentHostingController {
            if currentSheet != sheet {
                currentSheet = sheet
                hosted.rootView = makeRootView(for: sheet, store: store)
            }
            hosted.overrideUserInterfaceStyle = uiStyle
            return
        }

        // 防御：若当前还挂着不同 ID 的弹窗，先等旧弹窗 dismiss 完成，再在回调里重新 sync 新弹窗
        if let existing = currentHostingController {
            if !isPresenting {
                dismissHosted(existing, store: store)
            }
            return
        }

        guard let rootViewController = resolveRootViewController() else {
            scheduleDeferredSync(delayMilliseconds: 50)
            return
        }

        let top = Self.topMostViewController(from: rootViewController)
        if top.isBeingDismissed || top.isBeingPresented || top.transitionCoordinator != nil {
            waitForTransitionAndResync(on: top)
            return
        }

        let hosted = ComplianceHostingController(rootView: makeRootView(for: sheet, store: store))
        hosted.sizingOptions = []
        hosted.modalPresentationStyle = .pageSheet
        hosted.overrideUserInterfaceStyle = uiStyle
        hosted.view.tintColor = UIColor(SeeCueColor.accent)
        hosted.view.backgroundColor = UIColor(SeeCueColor.canvas)

        let isModal = {
            if case .privacyPolicy = sheet { return true }
            return false
        }()
        hosted.isModalInPresentation = isModal

        if let sheetPresentation = hosted.sheetPresentationController {
            switch sheet {
            case .privacyPolicy:
                sheetPresentation.detents = [.large()]
                sheetPresentation.prefersGrabberVisible = false
            case .aiConsent:
                let preferredDetent = UISheetPresentationController.Detent.custom(
                    identifier: .init("seecue.aiConsent68")
                ) { context in
                    context.maximumDetentValue * 0.68
                }
                sheetPresentation.detents = [preferredDetent, .large()]
                sheetPresentation.prefersGrabberVisible = true
            case .socialCollectNotice:
                sheetPresentation.detents = [.medium(), .large()]
                sheetPresentation.prefersGrabberVisible = true
            case .desktopCaptureConsent:
                sheetPresentation.detents = [.large()]
                sheetPresentation.prefersGrabberVisible = true
            }
            sheetPresentation.preferredCornerRadius = 24
        }

        hosted.presentationController?.delegate = self
        hosted.onUnexpectedDismiss = { [weak self, weak hosted] in
            guard let self, let hosted, self.currentHostingController === hosted else { return }
            guard !self.isDismissing else { return }
            self.finishDismissCleanupAndNotifyStore()
        }

        syncToken += 1
        currentHostingController = hosted
        currentSheetId = sheet.id
        currentSheet = sheet
        isPresenting = true
        isDismissing = false

        top.present(hosted, animated: true) { [weak self, weak hosted] in
            guard let self else { return }
            self.isPresenting = false
            guard let hosted, self.currentHostingController === hosted else { return }
            guard let store = self.store else { return }
            if store.activeComplianceSheet == nil || store.activeComplianceSheet?.id != self.currentSheetId {
                self.dismissHosted(hosted, store: store)
            }
        }

        if hosted.presentingViewController == nil && top.presentedViewController !== hosted {
            isPresenting = false
            currentHostingController = nil
            currentSheetId = nil
            currentSheet = nil
            scheduleDeferredSync(delayMilliseconds: 60)
            return
        }
        store.markComplianceSheetMounted(id: sheet.id)
    }

    // MARK: - UIAdaptivePresentationControllerDelegate

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        guard presentationController.presentedViewController === currentHostingController else { return }
        finishDismissCleanupAndNotifyStore()
    }

    // MARK: - Private Helpers

    private func dismissHosted(_ hosted: ComplianceHostingController<AnyView>, store: AppStore) {
        guard !isDismissing else { return }
        isDismissing = true
        syncToken += 1

        if hosted.presentingViewController == nil {
            finishDismissCleanupAndNotifyStore()
            return
        }

        if hosted.isBeingDismissed {
            if let coordinator = hosted.transitionCoordinator {
                coordinator.animate(alongsideTransition: nil) { [weak self, weak hosted] _ in
                    guard let self, let hosted, self.currentHostingController === hosted else { return }
                    self.finishDismissCleanupAndNotifyStore()
                }
            } else {
                Task { @MainActor [weak self, weak hosted] in
                    await Task.yield()
                    guard let self, let hosted, self.currentHostingController === hosted else { return }
                    self.finishDismissCleanupAndNotifyStore()
                }
            }
            return
        }

        hosted.dismiss(animated: true) { [weak self, weak hosted] in
            guard let self, let hosted, self.currentHostingController === hosted else { return }
            self.finishDismissCleanupAndNotifyStore()
        }
    }

    private func finishDismissCleanupAndNotifyStore() {
        currentHostingController = nil
        currentSheetId = nil
        currentSheet = nil
        isPresenting = false
        isDismissing = false
        guard let store else { return }
        store.completeActiveComplianceSheetDismiss(fallbackResult: false)
        if store.activeComplianceSheet != nil {
            scheduleSync(store: store)
        }
    }

    private func waitForTransitionAndResync(on viewController: UIViewController) {
        syncToken += 1
        let capturedToken = syncToken
        if let coordinator = viewController.transitionCoordinator {
            coordinator.animate(alongsideTransition: nil) { [weak self] _ in
                Task { @MainActor [weak self] in
                    guard let self, self.syncToken == capturedToken, let store = self.store else { return }
                    self.sync(
                        store: store,
                        activeSheet: store.activeComplianceSheet,
                        themePreference: store.themePreference
                    )
                }
            }
        } else {
            scheduleDeferredSync(delayMilliseconds: 60)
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

    private func resolveRootViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let preferredScenes = scenes.filter { $0.activationState == .foregroundActive } + scenes
        for scene in preferredScenes {
            if let key = scene.windows.first(where: { $0.isKeyWindow && $0.rootViewController != nil }) {
                return key.rootViewController
            }
            if let any = scene.windows.first(where: { $0.rootViewController != nil }) {
                return any.rootViewController
            }
        }
        return nil
    }

    private static func topMostViewController(from root: UIViewController) -> UIViewController {
        var current = root
        while let presented = current.presentedViewController {
            current = presented
        }
        return current
    }

    private static func userInterfaceStyle(for preference: ThemePreference) -> UIUserInterfaceStyle {
        switch preference {
        case .system: return .unspecified
        case .light: return .light
        case .dark: return .dark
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
