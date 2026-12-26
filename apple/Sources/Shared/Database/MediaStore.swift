import CoreGraphics
import CryptoKit
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// 已识别的安全位图格式信息。
public struct DetectedRasterImage: Sendable, Equatable {
    public let mimeType: String
    public let fileExtension: String

    public init(mimeType: String, fileExtension: String) {
        self.mimeType = mimeType
        self.fileExtension = fileExtension
    }
}

/// 跨平台本地内容寻址图片媒体库（基于 `CryptoKit` SHA-256 去重与 `ImageIO` 缩略图，iOS + macOS 通用）。
public final class LocalMediaStore: MediaStoreProtocol, Sendable {
    public static let maxMediaFileBytes = 50 * 1024 * 1024 // 50 MB

    public let appPaths: AppPaths

    public init(appPaths: AppPaths) {
        self.appPaths = appPaths
    }

    /// 识别 JPEG / PNG / GIF / WebP 魔数，拒绝 SVG、HTML、脚本及未知二进制。
    public static func detectSafeRasterMagic(_ data: Data) -> DetectedRasterImage? {
        guard data.count >= 6 else { return nil }
        return data.withUnsafeBytes { raw -> DetectedRasterImage? in
            guard let bytes = raw.bindMemory(to: UInt8.self).baseAddress else { return nil }
            let count = raw.count

            // JPEG: FF D8 FF
            if bytes[0] == 0xFF, bytes[1] == 0xD8, bytes[2] == 0xFF {
                return DetectedRasterImage(mimeType: "image/jpeg", fileExtension: "jpg")
            }

            // PNG: 89 50 4E 47 0D 0A 1A 0A
            if count >= 8,
               bytes[0] == 0x89, bytes[1] == 0x50, bytes[2] == 0x4E, bytes[3] == 0x47,
               bytes[4] == 0x0D, bytes[5] == 0x0A, bytes[6] == 0x1A, bytes[7] == 0x0A {
                return DetectedRasterImage(mimeType: "image/png", fileExtension: "png")
            }

            // GIF: GIF87a / GIF89a
            if bytes[0] == 0x47, bytes[1] == 0x49, bytes[2] == 0x46, bytes[3] == 0x38,
               (bytes[4] == 0x37 || bytes[4] == 0x39), bytes[5] == 0x61 {
                return DetectedRasterImage(mimeType: "image/gif", fileExtension: "gif")
            }

            // WebP: RIFF....WEBP
            if count >= 12,
               bytes[0] == 0x52, bytes[1] == 0x49, bytes[2] == 0x46, bytes[3] == 0x46,
               bytes[8] == 0x57, bytes[9] == 0x45, bytes[10] == 0x42, bytes[11] == 0x50 {
                return DetectedRasterImage(mimeType: "image/webp", fileExtension: "webp")
            }

            return nil
        }
    }

    public static func isExtensionCompatible(
        _ ext: String,
        with detected: DetectedRasterImage
    ) -> Bool {
        let normalized = ext.trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: ".", with: "")
        if detected.fileExtension == "jpg" {
            return normalized == "jpg" || normalized == "jpeg"
        }
        return normalized == detected.fileExtension
    }

    public static func sha256Hex(of data: Data) -> String {
        let digest = SHA256.hash(data: data)
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    // MARK: - MediaStoreProtocol

    public func saveImage(data: Data, preferredExtension: String?) async throws -> SavedMediaFile {
        guard !data.isEmpty else {
            throw AppError.mediaError("图片内容为空")
        }
        guard data.count <= Self.maxMediaFileBytes else {
            throw AppError.mediaError("单张图片大小超过 50 MB 上限")
        }
        guard let detected = Self.detectSafeRasterMagic(data) else {
            throw AppError.mediaError("仅支持 JPEG、PNG、GIF 或 WebP 图片格式")
        }

        let ext: String
        if let preferredExtension,
           Self.isExtensionCompatible(preferredExtension, with: detected) {
            let cleaned = preferredExtension
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .lowercased()
                .replacingOccurrences(of: ".", with: "")
            ext = cleaned == "jpeg" ? "jpg" : cleaned
        } else {
            ext = detected.fileExtension
        }

        let digestHex = Self.sha256Hex(of: data)
        let filename = "\(digestHex.prefix(16)).\(ext)"
        guard let relativePath = appPaths.relativeUploadPath(for: filename),
              let destinationURL = appPaths.resolveUploadURL(for: relativePath) else {
            throw AppError.mediaError("无法生成安全的图片存储路径")
        }

        let fm = FileManager.default
        if !fm.fileExists(atPath: appPaths.uploadsDirectory.path) {
            do {
                try fm.createDirectory(at: appPaths.uploadsDirectory, withIntermediateDirectories: true)
            } catch {
                throw AppError.fileSystemError("无法创建图片目录：\(error.localizedDescription)")
            }
        }

        // 内容寻址去重：已有相同文件且非空时直接复用
        let existingSize = (try? fm.attributesOfItem(atPath: destinationURL.path)[.size] as? NSNumber)?.intValue ?? 0
        if existingSize == 0 {
            do {
                try data.write(to: destinationURL, options: [.atomic])
            } catch {
                throw AppError.fileSystemError("保存图片失败：\(error.localizedDescription)")
            }
            var mutableURL = destinationURL
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? mutableURL.setResourceValues(values)
        }

        return SavedMediaFile(
            relativePath: relativePath,
            sha256: digestHex,
            byteCount: Int64(data.count),
            mimeType: detected.mimeType,
            fileExtension: ext
        )
    }

    public func readImageData(relativePath: String) async throws -> Data {
        guard let url = appPaths.resolveUploadURL(for: relativePath) else {
            throw AppError.mediaError("图片路径无效")
        }
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw AppError.recordNotFound("图片文件")
        }
        do {
            return try Data(contentsOf: url)
        } catch {
            throw AppError.fileSystemError("读取图片失败：\(error.localizedDescription)")
        }
    }

    public func readThumbnailData(relativePath: String, maxPixelSize: Int) async throws -> Data {
        let imageData = try await readImageData(relativePath: relativePath)
        let clampedSize = max(32, min(4096, maxPixelSize))

        guard let source = CGImageSourceCreateWithData(imageData as CFData, nil) else {
            throw AppError.mediaError("无法解析图片数据以生成缩略图")
        }

        let thumbOptions: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: clampedSize,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let cgThumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOptions as CFDictionary) else {
            throw AppError.mediaError("生成图片缩略图失败")
        }

        let outputData = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            outputData,
            UTType.jpeg.identifier as CFString,
            1,
            nil
        ) else {
            throw AppError.mediaError("无法创建 JPEG 缩略图编码器")
        }

        let destOptions: [CFString: Any] = [
            kCGImageDestinationLossyCompressionQuality: 0.82,
        ]
        CGImageDestinationAddImage(destination, cgThumbnail, destOptions as CFDictionary)
        guard CGImageDestinationFinalize(destination) else {
            throw AppError.mediaError("JPEG 缩略图编码失败")
        }

        return outputData as Data
    }

    public func fileURL(for relativePath: String) -> URL? {
        appPaths.resolveUploadURL(for: relativePath)
    }

    public func deleteFile(relativePath: String) async throws {
        guard let url = appPaths.resolveUploadURL(for: relativePath) else {
            throw AppError.mediaError("图片路径无效")
        }
        let fm = FileManager.default
        if fm.fileExists(atPath: url.path) {
            do {
                try fm.removeItem(at: url)
            } catch {
                throw AppError.fileSystemError("删除图片失败：\(error.localizedDescription)")
            }
        }
    }

    public func pruneOrphanFiles(referencedPaths: Set<String>) async throws -> Int {
        let fm = FileManager.default
        guard fm.fileExists(atPath: appPaths.uploadsDirectory.path) else {
            return 0
        }

        var referencedFilenames = Set<String>()
        for rawPath in referencedPaths {
            if let resolved = appPaths.resolveUploadURL(for: rawPath) {
                referencedFilenames.insert(resolved.lastPathComponent.lowercased())
            }
        }

        let entries: [URL]
        do {
            entries = try fm.contentsOfDirectory(
                at: appPaths.uploadsDirectory,
                includingPropertiesForKeys: [.isRegularFileKey],
                options: [.skipsHiddenFiles]
            )
        } catch {
            throw AppError.fileSystemError("扫描媒体目录失败：\(error.localizedDescription)")
        }

        var deletedCount = 0
        for fileURL in entries {
            let values = try? fileURL.resourceValues(forKeys: [.isRegularFileKey])
            guard values?.isRegularFile == true else { continue }
            let name = fileURL.lastPathComponent.lowercased()
            if !referencedFilenames.contains(name) {
                if (try? fm.removeItem(at: fileURL)) != nil {
                    deletedCount += 1
                }
            }
        }
        return deletedCount
    }
}
