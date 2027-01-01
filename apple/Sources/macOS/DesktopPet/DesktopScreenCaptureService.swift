import AppKit
import ImageIO
import ScreenCaptureKit

@MainActor
protocol DesktopCapturePrivacyGateProtocol {
    func ensureCaptureAllowed() async -> Bool
}

struct AppStoreDesktopCapturePrivacyGate: DesktopCapturePrivacyGateProtocol {
    let store: AppStore

    func ensureCaptureAllowed() async -> Bool {
        await store.requestDesktopCaptureConsentIfNeeded()
    }
}

enum DesktopCaptureError: LocalizedError {
    case permissionRequired
    case displayNotFound
    case captureFailed(String)

    var errorDescription: String? {
        switch self {
        case .permissionRequired:
            "请在系统设置中允许 SeeCue 录制屏幕。"
        case .displayNotFound:
            "找不到要截取的屏幕，请重试。"
        case .captureFailed(let message):
            message
        }
    }
}

struct DesktopCapturedImage {
    let data: Data
    let preview: NSImage
    let capturedAt: Date
    let displayID: CGDirectDisplayID?
    let maxPixelSize: Int
}

@MainActor
final class DesktopScreenCaptureService {
    static let imageMaxPixelSize = 2240

    private var hasRequestedPermission = false

    static func hasScreenCapturePermission() -> Bool {
        CGPreflightScreenCaptureAccess()
    }

    static func openScreenCaptureSystemSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
            NSWorkspace.shared.open(url)
        }
    }

    /// 轻量化检测当前前台是否为常见社交/聊天 App（零权限，仅读 `NSWorkspace.shared.frontmostApplication`）。
    /// 未命中或当前前台为 SeeCue 自身时返回 `nil`。
    static func detectFrontmostSocialAppName() -> String? {
        guard let app = NSWorkspace.shared.frontmostApplication else { return nil }
        if app.processIdentifier == ProcessInfo.processInfo.processIdentifier {
            return nil
        }

        if let bundleID = app.bundleIdentifier?.lowercased() {
            if let mapped = socialBundleMap[bundleID] {
                return mapped
            }
            if bundleID.contains("xinwechat") || bundleID.contains("wechat") { return "微信" }
            if bundleID.contains("wework") { return "企业微信" }
            if bundleID.contains("telegram") { return "Telegram" }
            if bundleID.contains("tencent.qq") || bundleID.contains("tencent.macqq") { return "QQ" }
            if bundleID.contains("whatsapp") { return "WhatsApp" }
            if bundleID.contains("discord") { return "Discord" }
            if bundleID.contains("dingtalk") { return "钉钉" }
            if bundleID.contains("feishu") || bundleID.contains("lark") { return "飞书" }
            if bundleID.contains("slack") { return "Slack" }
        }

        if let name = app.localizedName?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty {
            let lowered = name.lowercased()
            if lowered == "微信" || lowered == "wechat" { return "微信" }
            if lowered == "企业微信" || lowered == "wecom" { return "企业微信" }
            if lowered == "qq" { return "QQ" }
            if lowered.contains("telegram") { return "Telegram" }
            if lowered == "飞书" || lowered == "lark" { return "飞书" }
            if lowered == "钉钉" || lowered == "dingtalk" { return "钉钉" }
            if lowered == "whatsapp" { return "WhatsApp" }
            if lowered == "discord" { return "Discord" }
            if lowered == "slack" { return "Slack" }
            if lowered == "信息" || lowered == "messages" { return "信息" }
            if lowered == "line" { return "LINE" }
        }

        return nil
    }

    private static let socialBundleMap: [String: String] = [
        "com.tencent.xinwechat": "微信",
        "com.tencent.weworkmac": "企业微信",
        "com.tencent.qq": "QQ",
        "ru.keepcoder.telegram": "Telegram",
        "org.telegram.desktop": "Telegram",
        "com.apple.mobilesms": "信息",
        "com.electron.lark": "飞书",
        "com.bytedance.lark": "飞书",
        "com.alibaba.dingtalkmac": "钉钉",
        "net.whatsapp.whatsapp": "WhatsApp",
        "desktop.whatsapp": "WhatsApp",
        "com.hnc.discord": "Discord",
        "com.tinyspeck.slackmacgap": "Slack",
        "jp.naver.line.mac": "LINE",
    ]

    func capture(screen: NSScreen?) async throws -> DesktopCapturedImage {
        try Task.checkCancellation()
        guard Self.hasScreenCapturePermission() else {
            if !hasRequestedPermission {
                hasRequestedPermission = true
                CGRequestScreenCaptureAccess()
            }
            throw DesktopCaptureError.permissionRequired
        }
        guard let screen, let displayID = screen.desktopPetDisplayID else {
            throw DesktopCaptureError.displayNotFound
        }

        do {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            try Task.checkCancellation()
            guard let display = content.displays.first(where: { $0.displayID == displayID }) else {
                throw DesktopCaptureError.displayNotFound
            }

            let selfPID = ProcessInfo.processInfo.processIdentifier
            let selfApps = content.applications.filter { $0.processID == selfPID }
            let filter: SCContentFilter
            if selfApps.isEmpty {
                let ownWindowNumbers = Set(NSApp.windows.compactMap { CGWindowID(exactly: $0.windowNumber) })
                let windows = content.windows.filter {
                    $0.owningApplication?.processID == selfPID
                        || ownWindowNumbers.contains($0.windowID)
                }
                filter = SCContentFilter(display: display, excludingWindows: windows)
            } else {
                filter = SCContentFilter(display: display, excludingApplications: selfApps, exceptingWindows: [])
            }

            let pixelWidth = Double(display.width) * screen.backingScaleFactor
            let pixelHeight = Double(display.height) * screen.backingScaleFactor
            let limit = pixelWidth / max(pixelHeight, 1) > 2.2 ? 2560 : Self.imageMaxPixelSize
            let scale = min(1, Double(limit) / max(pixelWidth, pixelHeight, 1))
            let configuration = SCStreamConfiguration()
            configuration.width = max(1, Int((pixelWidth * scale).rounded(.down)))
            configuration.height = max(1, Int((pixelHeight * scale).rounded(.down)))
            configuration.scalesToFit = true
            configuration.showsCursor = false
            configuration.captureResolution = .best
            configuration.colorSpaceName = CGColorSpace.sRGB

            let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
            let capturedAt = Date()
            try Task.checkCancellation()
            let (data, thumbnail) = try await Self.encode(image, maxPixelSize: limit)
            try Task.checkCancellation()
            return DesktopCapturedImage(
                data: data, preview: NSImage(cgImage: thumbnail, size: .zero),
                capturedAt: capturedAt, displayID: displayID, maxPixelSize: limit
            )
        } catch is CancellationError {
            throw CancellationError()
        } catch let error as DesktopCaptureError {
            throw error
        } catch {
            let failure = error as NSError
            if failure.domain == SCStreamErrorDomain,
               failure.code == SCStreamError.Code.userDeclined.rawValue {
                throw DesktopCaptureError.permissionRequired
            }
            throw DesktopCaptureError.captureFailed("无法截取屏幕。请重试，也可以直接粘贴截图。")
        }
    }

    static func pastedImage(from pasteboard: NSPasteboard = .general) -> DesktopCapturedImage? {
        let imageTypes: [NSPasteboard.PasteboardType] = [.png, .tiff, .init("public.jpeg"), .init("public.heic")]
        for type in imageTypes {
            guard let pasted = pasteboard.data(forType: type),
                  let data = try? OpenAIImageEncoder.encodeResizedJPEG(
                      from: pasted, maxPixelSize: imageMaxPixelSize, quality: 0.85
                  ),
                  let thumbnail = thumbnail(from: data) else { continue }
            return DesktopCapturedImage(
                data: data, preview: NSImage(cgImage: thumbnail, size: .zero),
                capturedAt: Date(), displayID: nil, maxPixelSize: imageMaxPixelSize
            )
        }
        return nil
    }

    private nonisolated static func encode(_ image: CGImage, maxPixelSize: Int) async throws -> (Data, CGImage) {
        let data = try OpenAIImageEncoder.encodeCGImageToJPEG(image, maxPixelSize: maxPixelSize, quality: 0.85)
        guard let thumbnail = thumbnail(from: data) else {
            throw DesktopCaptureError.captureFailed("无法生成截图预览，请重试。")
        }
        return (data, thumbnail)
    }

    private nonisolated static func thumbnail(from data: Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: 480,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }
}

extension NSScreen {
    var desktopPetDisplayID: CGDirectDisplayID? {
        (deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
    }

    static var desktopPetScreenUnderPointer: NSScreen? {
        let pointer = NSEvent.mouseLocation
        return screens.first(where: { $0.frame.contains(pointer) }) ?? main ?? screens.first
    }
}
