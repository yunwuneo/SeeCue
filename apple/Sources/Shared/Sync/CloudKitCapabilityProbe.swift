import Foundation
#if os(macOS)
import Security
#elseif os(iOS) && targetEnvironment(simulator)
import MachO
#endif

/// iCloud / CloudKit 当前构建可用性探测结果。
public enum CloudKitCapabilityStatus: Sendable, Equatable {
    case available
    case unavailable(CloudKitUnavailableReason)

    public var isAvailable: Bool {
        if case .available = self { return true }
        return false
    }
}

/// 不可用原因（严格面向内部判断与中文提示映射）。
public enum CloudKitUnavailableReason: String, Sendable, Equatable {
    case unsignedBuild
    case missingEntitlement
    case missingProvisioningProfile

    public var localizedMessage: String {
        "当前安装包未开启 iCloud 同步能力，可使用下方 .seecue 离线备份。"
    }
}

/// 在调用任何 `CKContainer` API 之前静态探测当前进程是否具备合法的 CloudKit 签名与 Entitlements，
/// 避免在无签名模拟器或未配置描述文件的 macOS 构建上触发 `SIGABRT` 崩溃。
public enum CloudKitCapabilityProbe {
    private static let icloudServicesKey = "com.apple.developer.icloud-services"
    private static let icloudContainersKey = "com.apple.developer.icloud-container-identifiers"
    private static let requiredService = "CloudKit"

    public static func check(
        containerIdentifier: String = ICloudSyncConstants.containerIdentifier
    ) -> CloudKitCapabilityStatus {
        #if os(macOS)
        return checkMacOS(containerIdentifier: containerIdentifier)
        #elseif os(iOS) && targetEnvironment(simulator)
        return checkIOSSimulator(containerIdentifier: containerIdentifier)
        #elseif os(iOS) && !targetEnvironment(simulator)
        return checkIOSDevice(containerIdentifier: containerIdentifier)
        #else
        return .unavailable(.missingEntitlement)
        #endif
    }

    // MARK: - Validation Helper

    private static func validateEntitlements(
        _ entitlements: [String: Any],
        containerIdentifier: String,
        allowWildcards: Bool
    ) -> Bool {
        let servicesMatch: Bool
        if let services = entitlements[icloudServicesKey] as? [String] {
            servicesMatch = services.contains { $0 == requiredService || (allowWildcards && $0 == "*") }
        } else if allowWildcards, let service = entitlements[icloudServicesKey] as? String {
            servicesMatch = (service == requiredService || service == "*")
        } else {
            servicesMatch = false
        }
        guard servicesMatch else { return false }

        let containersMatch: Bool
        if let containers = entitlements[icloudContainersKey] as? [String] {
            containersMatch = containers.contains { $0 == containerIdentifier || (allowWildcards && $0 == "*") }
        } else if allowWildcards, let container = entitlements[icloudContainersKey] as? String {
            containersMatch = (container == containerIdentifier || container == "*")
        } else {
            containersMatch = false
        }
        return containersMatch
    }

    // MARK: - macOS

    #if os(macOS)
    private static func checkMacOS(containerIdentifier: String) -> CloudKitCapabilityStatus {
        var codeRef: SecCode?
        guard SecCodeCopySelf(SecCSFlags(), &codeRef) == errSecSuccess, let code = codeRef else {
            return .unavailable(.unsignedBuild)
        }

        var staticCodeRef: SecStaticCode?
        guard SecCodeCopyStaticCode(code, SecCSFlags(), &staticCodeRef) == errSecSuccess,
              let staticCode = staticCodeRef else {
            return .unavailable(.unsignedBuild)
        }

        var infoRef: CFDictionary?
        let status = SecCodeCopySigningInformation(
            staticCode,
            SecCSFlags(rawValue: kSecCSSigningInformation),
            &infoRef
        )
        guard status == errSecSuccess,
              let info = infoRef as? [String: Any],
              let entitlements = info[kSecCodeInfoEntitlementsDict as String] as? [String: Any] else {
            return .unavailable(.missingEntitlement)
        }

        guard validateEntitlements(entitlements, containerIdentifier: containerIdentifier, allowWildcards: false) else {
            return .unavailable(.missingEntitlement)
        }

        let embeddedProfileURL = Bundle.main.bundleURL.appendingPathComponent("Contents/embedded.provisionprofile")
        let hasEmbeddedProfile = FileManager.default.fileExists(atPath: embeddedProfileURL.path)
        let masReceiptURL = Bundle.main.bundleURL.appendingPathComponent("Contents/_MASReceipt/receipt")
        let hasMASReceipt = FileManager.default.fileExists(atPath: masReceiptURL.path)
        guard hasEmbeddedProfile || hasMASReceipt else {
            return .unavailable(.missingProvisioningProfile)
        }

        return .available
    }
    #endif

    // MARK: - iOS Simulator

    #if os(iOS) && targetEnvironment(simulator)
    private static func checkIOSSimulator(containerIdentifier: String) -> CloudKitCapabilityStatus {
        guard let rawHeader = _dyld_get_image_header(0) else {
            return .unavailable(.unsignedBuild)
        }

        var sectionSize: UInt = 0
        let sectionDataPtr: UnsafeMutablePointer<UInt8>?
        #if arch(arm64) || arch(x86_64)
        sectionDataPtr = rawHeader.withMemoryRebound(to: mach_header_64.self, capacity: 1) { header64 in
            getsectiondata(header64, "__TEXT", "__entitlements", &sectionSize)
        }
        #else
        sectionDataPtr = getsectiondata(rawHeader, "__TEXT", "__entitlements", &sectionSize)
        #endif

        guard let ptr = sectionDataPtr, sectionSize > 0, sectionSize <= 1_048_576 else {
            return .unavailable(.unsignedBuild)
        }

        let data = Data(bytes: ptr, count: Int(sectionSize))
        guard let plist = try? PropertyListSerialization.propertyList(
            from: data,
            options: [],
            format: nil
        ) as? [String: Any] else {
            return .unavailable(.unsignedBuild)
        }

        guard validateEntitlements(plist, containerIdentifier: containerIdentifier, allowWildcards: false) else {
            return .unavailable(.missingEntitlement)
        }

        return .available
    }
    #endif

    // MARK: - iOS Device

    #if os(iOS) && !targetEnvironment(simulator)
    private static func checkIOSDevice(containerIdentifier: String) -> CloudKitCapabilityStatus {
        guard let profileURL = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision") else {
            // App Store / TestFlight 分发包不含 embedded.mobileprovision，系统已完成校验
            return .available
        }

        guard let rawData = try? Data(contentsOf: profileURL),
              let plistData = extractEmbeddedPlist(from: rawData),
              let plist = try? PropertyListSerialization.propertyList(
                from: plistData,
                options: [],
                format: nil
              ) as? [String: Any],
              let entitlements = plist["Entitlements"] as? [String: Any] else {
            return .unavailable(.missingProvisioningProfile)
        }

        guard validateEntitlements(entitlements, containerIdentifier: containerIdentifier, allowWildcards: true) else {
            return .unavailable(.missingEntitlement)
        }

        return .available
    }

    private static func extractEmbeddedPlist(from data: Data) -> Data? {
        let startMarker = Data("<plist".utf8)
        let endMarker = Data("</plist>".utf8)
        guard let startRange = data.range(of: startMarker),
              let endRange = data.range(of: endMarker, range: startRange.lowerBound..<data.endIndex) else {
            return nil
        }
        return data.subdata(in: startRange.lowerBound..<endRange.upperBound)
    }
    #endif
}
