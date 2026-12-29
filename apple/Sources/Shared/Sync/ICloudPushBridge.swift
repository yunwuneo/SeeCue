import Foundation
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

/// CloudKit 静默远程推送桥接（连接 `UIApplicationDelegate` / `NSApplicationDelegate` 与 `ICloudSyncCoordinator`）。
/// 严禁请求任何可见通知权限（绝不调用 `UNUserNotificationCenter.requestAuthorization`）。
@MainActor
public final class ICloudPushBridge {
    public static let shared = ICloudPushBridge()

    public weak var coordinator: ICloudSyncCoordinator?
    private var hasPendingRemoteNotification = false

    private init() {}

    /// 仅在当前构建具备合法 CloudKit 权限且用户已开启 iCloud 同步时，向系统注册静默远程推送。
    public func registerForRemoteNotificationsIfSupported() {
        guard CloudKitCapabilityProbe.check().isAvailable else { return }
        guard coordinator?.isEnabled == true else { return }
        #if os(iOS)
        UIApplication.shared.registerForRemoteNotifications()
        #elseif os(macOS)
        NSApplication.shared.registerForRemoteNotifications()
        #endif
    }

    /// 收到远程静默推送后转发给协调器判定并拉取 CloudKit 变更。
    @discardableResult
    public func handleRemoteNotification(_ userInfo: [AnyHashable: Any]) async -> Bool {
        guard let coordinator else {
            hasPendingRemoteNotification = true
            return false
        }
        return await coordinator.handleRemoteNotification(userInfo)
    }

    /// 消费冷启动期间暂存的远程静默推送标记。
    public func consumePendingRemoteNotification() -> Bool {
        guard hasPendingRemoteNotification else { return false }
        hasPendingRemoteNotification = false
        return true
    }
}
