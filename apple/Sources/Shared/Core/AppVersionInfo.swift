import Foundation

/// 应用版本号与构建号统一展示模型（读取主 Bundle Info.plist 并做空串降级）。
public struct AppVersionInfo: Sendable, Equatable, Hashable {
    public static let fallbackMarketingVersion = "0.1.0"

    public let marketingVersion: String
    public let buildNumber: String?

    public init(marketingVersion: String, buildNumber: String? = nil) {
        let trimmedVersion = marketingVersion.trimmingCharacters(in: .whitespacesAndNewlines)
        self.marketingVersion = trimmedVersion.isEmpty ? Self.fallbackMarketingVersion : trimmedVersion
        let trimmedBuild = buildNumber?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.buildNumber = (trimmedBuild?.isEmpty == false) ? trimmedBuild : nil
    }

    /// 从指定 Bundle 读取版本信息（默认为 `Bundle.main`）。
    public static func load(from bundle: Bundle = .main) -> AppVersionInfo {
        let info = bundle.infoDictionary
        let rawVersion = info?["CFBundleShortVersionString"] as? String ?? ""
        let rawBuild = info?["CFBundleVersion"] as? String
        return AppVersionInfo(marketingVersion: rawVersion, buildNumber: rawBuild)
    }

    /// 当前运行应用的版本信息。
    public static let current: AppVersionInfo = .load(from: .main)

    /// 紧凑版本文案：有 build 为 `"v0.1.0 (2)"`，无则为 `"v0.1.0"`。
    public var compactDisplay: String {
        Self.formatCompact(version: marketingVersion, build: buildNumber)
    }

    /// 完整版本文案：有 build 为 `"v0.1.0 · Build 2"`，无则为 `"v0.1.0"`。
    public var fullDisplay: String {
        if let buildNumber {
            return "v\(marketingVersion) · Build \(buildNumber)"
        }
        return "v\(marketingVersion)"
    }

    /// 含品牌名的完整版本文案：如 `"SeeCue v0.1.0 · Build 2"`。
    public var fullBrandDisplay: String {
        "SeeCue \(fullDisplay)"
    }

    /// 复制到剪贴板的环境摘要：如 `"SeeCue v0.1.0 (Build 2) · iOS 26.0"`。
    public var clipboardSummary: String {
        let versionPart: String
        if let buildNumber {
            versionPart = "v\(marketingVersion) (Build \(buildNumber))"
        } else {
            versionPart = "v\(marketingVersion)"
        }
        let osVersion = ProcessInfo.processInfo.operatingSystemVersion
        let osString: String
        if osVersion.patchVersion > 0 {
            osString = "\(osVersion.majorVersion).\(osVersion.minorVersion).\(osVersion.patchVersion)"
        } else {
            osString = "\(osVersion.majorVersion).\(osVersion.minorVersion)"
        }
        #if os(iOS)
        let platformLabel = "iOS"
        #elseif os(macOS)
        let platformLabel = "macOS"
        #else
        let platformLabel = "Apple"
        #endif
        return "SeeCue \(versionPart) · \(platformLabel) \(osString)"
    }

    /// 格式化任意版本与构建号（用于备份清单等历史版本展示）。
    public static func formatCompact(version: String, build: String?) -> String {
        let trimmedVersion = version.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedVersion = trimmedVersion.isEmpty ? fallbackMarketingVersion : trimmedVersion
        let displayVersion = normalizedVersion.hasPrefix("v") ? normalizedVersion : "v\(normalizedVersion)"
        if let rawBuild = build?.trimmingCharacters(in: .whitespacesAndNewlines), !rawBuild.isEmpty {
            return "\(displayVersion) (\(rawBuild))"
        }
        return displayVersion
    }
}
