import Foundation

/// 统一本机私有数据目录管理器。
/// 所有用户数据均存储在 `Application Support/cn.neo7.seecue/` 下，并标记跳过系统云备份。
public struct AppPaths: Sendable {
    public static let bundleIdentifier = "cn.neo7.seecue"
    public static let databaseFileName = "seecue.sqlite"
    public static let uploadsFolderName = "uploads"
    public static let backupsFolderName = "backups"
    public static let secretsFileName = ".secrets.json"
    public static let configFileName = "config.json"
    public static let socialBrowserFolderName = "social-browser"

    public let rootDirectory: URL

    public var databaseURL: URL {
        rootDirectory.appendingPathComponent(Self.databaseFileName, isDirectory: false)
    }

    public var uploadsDirectory: URL {
        rootDirectory.appendingPathComponent(Self.uploadsFolderName, isDirectory: true)
    }

    public var backupsDirectory: URL {
        rootDirectory.appendingPathComponent(Self.backupsFolderName, isDirectory: true)
    }

    public var secretsFileURL: URL {
        rootDirectory.appendingPathComponent(Self.secretsFileName, isDirectory: false)
    }

    public var configFileURL: URL {
        rootDirectory.appendingPathComponent(Self.configFileName, isDirectory: false)
    }

    public var socialBrowserDataDirectory: URL {
        rootDirectory.appendingPathComponent(Self.socialBrowserFolderName, isDirectory: true)
    }

    public init(rootDirectory: URL) {
        self.rootDirectory = rootDirectory.standardizedFileURL
    }

    /// 默认应用数据目录：`Application Support/cn.neo7.seecue/`
    public static let `default`: AppPaths = {
        let fileManager = FileManager.default
        let baseURL: URL
        if let appSupport = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            baseURL = appSupport
        } else {
            baseURL = fileManager.temporaryDirectory
        }
        return AppPaths(rootDirectory: baseURL.appendingPathComponent(bundleIdentifier, isDirectory: true))
    }()

    /// 确保根目录与子目录存在，并统一设置 `isExcludedFromBackup = true`。
    public func ensureDirectories() throws {
        let fileManager = FileManager.default
        let dirs = [rootDirectory, uploadsDirectory, backupsDirectory, socialBrowserDataDirectory]
        for dir in dirs {
            var isDir: ObjCBool = false
            let existed = fileManager.fileExists(atPath: dir.path, isDirectory: &isDir)
            if !existed {
                try fileManager.createDirectory(at: dir, withIntermediateDirectories: true)
            }
            var mutableDir = dir
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? mutableDir.setResourceValues(values)
        }
    }

    /// 将安全的文件名规范化为数据库存储用的相对路径 `uploads/<filename>`。
    public func relativeUploadPath(for filename: String) -> String? {
        guard let safeName = Self.sanitizeUploadFilename(filename) else { return nil }
        return "\(Self.uploadsFolderName)/\(safeName)"
    }

    /// 将相对路径（如 `uploads/<filename>` 或纯文件名）解析为本机绝对 URL，并防御路径穿越。
    public func resolveUploadURL(for relativePath: String) -> URL? {
        let normalized = relativePath
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "\\", with: "/")
        guard !normalized.isEmpty,
              !normalized.contains("\0"),
              !normalized.contains("..") else {
            return nil
        }

        let filename: String
        let prefix = "\(Self.uploadsFolderName)/"
        if normalized.hasPrefix(prefix) {
            filename = String(normalized.dropFirst(prefix.count))
        } else if !normalized.contains("/") {
            filename = normalized
        } else if let last = normalized.split(separator: "/").last {
            filename = String(last)
        } else {
            return nil
        }

        guard let safeName = Self.sanitizeUploadFilename(filename) else { return nil }
        let candidate = uploadsDirectory.appendingPathComponent(safeName, isDirectory: false).standardizedFileURL
        let parentPath = uploadsDirectory.standardizedFileURL.path
        guard candidate.path.hasPrefix(parentPath + "/") else {
            return nil
        }
        return candidate
    }

    /// 将位于 `uploads/` 目录下的绝对 URL 转换回相对路径 `uploads/<filename>`。
    public func relativeUploadPath(forAbsoluteURL url: URL) -> String? {
        let standardized = url.standardizedFileURL
        let parentPath = uploadsDirectory.standardizedFileURL.path
        guard standardized.path.hasPrefix(parentPath + "/") else {
            return nil
        }
        let remainder = String(standardized.path.dropFirst(parentPath.count + 1))
        guard !remainder.contains("/") else { return nil }
        return relativeUploadPath(for: remainder)
    }

    /// 校验并提取安全的上传文件名（禁止路径分隔符、控制字符与 `..`）。
    public static func sanitizeUploadFilename(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              !trimmed.contains("/"),
              !trimmed.contains("\\"),
              !trimmed.contains("\0"),
              !trimmed.contains(".."),
              trimmed != ".",
              trimmed.count <= 180 else {
            return nil
        }
        return trimmed
    }
}
