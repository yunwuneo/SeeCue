import Compression
import Foundation

/// 纯 Swift 标准 ZIP 读写器（基于系统 `Compression` 框架 raw DEFLATE RFC 1951，零第三方依赖）。
/// 与 Web / Windows / Android 端 `fflate` 100% 双向兼容。
public enum ZipArchive {
    public enum CompressionMethod: UInt16, Sendable {
        case store = 0
        case deflate = 8
    }

    public struct WriteEntry: Sendable {
        public let path: String
        public let data: Data
        public let method: CompressionMethod

        public init(path: String, data: Data, method: CompressionMethod) {
            self.path = path
            self.data = data
            self.method = method
        }
    }

    public struct Limits: Sendable {
        public static let maxArchiveBytes: Int64 = 500 * 1024 * 1024 // 500 MB
        public static let maxUncompressedBytes: Int64 = 1024 * 1024 * 1024 // 1 GB
        public static let maxEntries: Int = 5000
        public static let maxCompressionRatio: Double = 100.0
        public static let ratioCheckMinBytes: Int64 = 1024
        public static let maxManifestBytes: Int64 = 2 * 1024 * 1024 // 2 MB
        public static let maxDatabaseBytes: Int64 = 100 * 1024 * 1024 // 100 MB
        public static let maxMediaFileBytes: Int64 = 50 * 1024 * 1024 // 50 MB
    }

    public struct ExtractedBackupEntries: Sendable {
        public let manifestData: Data
        public let databaseData: Data
        public let mediaFiles: [String: Data]
    }

    // MARK: - Signatures

    private static let lfhSignature: UInt32 = 0x04034B50
    private static let cdhSignature: UInt32 = 0x02014B50
    private static let eocdSignature: UInt32 = 0x06054B50
    private static let utf8Flag: UInt16 = 0x0800
    private static let encryptedFlag: UInt16 = 0x0001
    private static let zipVersion20: UInt16 = 20
    private static let streamChunkSize: Int = 64 * 1024

    // MARK: - IEEE 802.3 CRC32 (0xEDB88320)

    private static let crc32Table: [UInt32] = {
        (0..<256).map { index -> UInt32 in
            var c = UInt32(index)
            for _ in 0..<8 {
                if (c & 1) != 0 {
                    c = 0xEDB88320 ^ (c >> 1)
                } else {
                    c >>= 1
                }
            }
            return c
        }
    }()

    public static func crc32(_ data: Data) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        data.withUnsafeBytes { raw in
            guard let ptr = raw.bindMemory(to: UInt8.self).baseAddress else { return }
            let count = raw.count
            for i in 0..<count {
                let tableIndex = Int((crc ^ UInt32(ptr[i])) & 0xFF)
                crc = crc32Table[tableIndex] ^ (crc >> 8)
            }
        }
        return crc ^ 0xFFFFFFFF
    }

    // MARK: - Entry Path Validation (Zip-Slip & Allowlist)

    public static func validateBackupEntryPath(_ rawPath: String) throws -> String {
        guard !rawPath.isEmpty else {
            throw AppError.backupCorrupted("备份包包含空文件路径条目")
        }

        for scalar in rawPath.unicodeScalars {
            if scalar.value < 0x20 || scalar.value == 0x7F {
                throw AppError.backupCorrupted("备份包包含非法控制字符路径")
            }
        }

        if rawPath.hasPrefix("/")
            || rawPath.contains("\\")
            || rawPath.contains(":")
            || rawPath.hasSuffix("/") {
            throw AppError.backupCorrupted("备份包包含不安全的路径条目：\(rawPath)")
        }

        let segments = rawPath.split(separator: "/", omittingEmptySubsequences: false)
        if segments.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }) {
            throw AppError.backupCorrupted("备份包包含非法相对路径条目：\(rawPath)")
        }

        if rawPath == "manifest.json" || rawPath == "database.json" {
            return rawPath
        }

        if let normalizedMedia = normalizeMediaEntryPath(rawPath) {
            return normalizedMedia
        }

        throw AppError.backupCorrupted("备份包包含未允许的文件条目：\(rawPath)")
    }

    public static func normalizeMediaEntryPath(_ rawPath: String) -> String? {
        guard rawPath.hasPrefix("media/") else { return nil }
        let fileName = String(rawPath.dropFirst("media/".count))
        guard let dotIdx = fileName.lastIndex(of: ".") else { return nil }
        let hashPart = String(fileName[..<dotIdx]).lowercased()
        let extPart = String(fileName[fileName.index(after: dotIdx)...]).lowercased()

        guard (16...64).contains(hashPart.count),
              hashPart.allSatisfy({ ("0"..."9").contains($0) || ("a"..."f").contains($0) }),
              ["jpg", "jpeg", "png", "webp", "gif"].contains(extPart) else {
            return nil
        }
        return "media/\(hashPart).\(extPart)"
    }

    private static func entryByteLimit(for normalizedPath: String) -> Int64 {
        if normalizedPath == "manifest.json" { return Limits.maxManifestBytes }
        if normalizedPath == "database.json" { return Limits.maxDatabaseBytes }
        return Limits.maxMediaFileBytes
    }

    // MARK: - ZIP Writer (No Data Descriptor, UTF-8 bit 0x0800)

    public static func createArchive(entries: [WriteEntry], date: Date = Date()) throws -> Data {
        var output = Data()
        var centralDirectory = Data()
        var seenPaths = Set<String>()
        let (dosTime, dosDate) = encodeDOSTimeAndDate(date)

        for entry in entries {
            let normalizedPath = try validateBackupEntryPath(entry.path)
            guard seenPaths.insert(normalizedPath).inserted else {
                throw AppError.backupExportFailed("备份包存在重复条目：\(normalizedPath)")
            }

            let nameBytes = Data(normalizedPath.utf8)
            guard nameBytes.count <= Int(UInt16.max) else {
                throw AppError.backupExportFailed("备份条目文件名过长：\(normalizedPath)")
            }

            let rawData = entry.data
            guard rawData.count <= Int(UInt32.max) else {
                throw AppError.backupTooLarge("单个备份条目超过 ZIP 32-bit 限制：\(normalizedPath)")
            }

            let entryCRC = crc32(rawData)
            let method: CompressionMethod = entry.method
            let payloadData: Data
            if method == .deflate {
                payloadData = try deflateRaw(rawData)
            } else {
                payloadData = rawData
            }

            guard payloadData.count <= Int(UInt32.max),
                  output.count <= Int(UInt32.max) else {
                throw AppError.backupTooLarge("备份包超出标准 ZIP 体积上限")
            }

            let localHeaderOffset = UInt32(output.count)
            let compressedSize = UInt32(payloadData.count)
            let uncompressedSize = UInt32(rawData.count)
            let nameLength = UInt16(nameBytes.count)

            // Local File Header (30 bytes + name) — 不设置 0x0008 Data Descriptor
            output.appendLE(lfhSignature)
            output.appendLE(zipVersion20)          // version needed to extract
            output.appendLE(utf8Flag)              // general purpose bit flag (UTF-8 only)
            output.appendLE(method.rawValue)       // compression method
            output.appendLE(dosTime)               // last mod file time
            output.appendLE(dosDate)               // last mod file date
            output.appendLE(entryCRC)              // crc-32
            output.appendLE(compressedSize)        // compressed size
            output.appendLE(uncompressedSize)      // uncompressed size
            output.appendLE(nameLength)            // file name length
            output.appendLE(UInt16(0))             // extra field length
            output.append(nameBytes)
            output.append(payloadData)

            // Central Directory Header (46 bytes + name)
            centralDirectory.appendLE(cdhSignature)
            centralDirectory.appendLE(zipVersion20)       // version made by
            centralDirectory.appendLE(zipVersion20)       // version needed to extract
            centralDirectory.appendLE(utf8Flag)           // general purpose bit flag
            centralDirectory.appendLE(method.rawValue)    // compression method
            centralDirectory.appendLE(dosTime)            // last mod file time
            centralDirectory.appendLE(dosDate)            // last mod file date
            centralDirectory.appendLE(entryCRC)           // crc-32
            centralDirectory.appendLE(compressedSize)     // compressed size
            centralDirectory.appendLE(uncompressedSize)   // uncompressed size
            centralDirectory.appendLE(nameLength)         // file name length
            centralDirectory.appendLE(UInt16(0))          // extra field length
            centralDirectory.appendLE(UInt16(0))          // file comment length
            centralDirectory.appendLE(UInt16(0))          // disk number start
            centralDirectory.appendLE(UInt16(0))          // internal file attributes
            centralDirectory.appendLE(UInt32(0))          // external file attributes
            centralDirectory.appendLE(localHeaderOffset)  // relative offset of local header
            centralDirectory.append(nameBytes)
        }

        guard entries.count <= Int(UInt16.max),
              centralDirectory.count <= Int(UInt32.max),
              output.count <= Int(UInt32.max) else {
            throw AppError.backupTooLarge("备份包条目数量或目录大小超出标准 ZIP 限制")
        }

        let cdOffset = UInt32(output.count)
        let cdSize = UInt32(centralDirectory.count)
        let entryCount = UInt16(entries.count)

        output.append(centralDirectory)

        // End of Central Directory Record (22 bytes)
        output.appendLE(eocdSignature)
        output.appendLE(UInt16(0))     // disk number
        output.appendLE(UInt16(0))     // disk with start of CD
        output.appendLE(entryCount)    // total entries on this disk
        output.appendLE(entryCount)    // total entries in CD
        output.appendLE(cdSize)        // size of CD
        output.appendLE(cdOffset)      // offset of start of CD
        output.appendLE(UInt16(0))     // ZIP file comment length

        return output
    }

    // MARK: - ZIP Reader (Strict EOCD -> CD -> LFH)

    private struct CentralDirectoryEntry {
        let name: String
        let normalizedPath: String
        let flags: UInt16
        let method: UInt16
        let crc32: UInt32
        let compressedSize: UInt32
        let uncompressedSize: UInt32
        let localHeaderOffset: UInt32
    }

    public static func extractBackupEntries(from fileURL: URL) throws -> ExtractedBackupEntries {
        let attrs: [FileAttributeKey: Any]
        do {
            attrs = try FileManager.default.attributesOfItem(atPath: fileURL.path)
        } catch {
            throw AppError.backupCorrupted("无法读取备份文件信息：\(error.localizedDescription)")
        }
        guard let fileSizeNum = attrs[.size] as? NSNumber else {
            throw AppError.backupCorrupted("无法确定备份文件大小")
        }
        let fileSize = fileSizeNum.int64Value
        guard fileSize >= 22 else {
            throw AppError.backupCorrupted("文件为空或不是有效的 ZIP 备份包")
        }
        guard fileSize <= Limits.maxArchiveBytes else {
            throw AppError.backupTooLarge("备份文件过大（最大支持 500 MB）")
        }

        let handle: FileHandle
        do {
            handle = try FileHandle(forReadingFrom: fileURL)
        } catch {
            throw AppError.backupCorrupted("无法打开备份文件：\(error.localizedDescription)")
        }
        defer { try? handle.close() }

        // 1. 从文件尾定位 EOCD (0x06054b50)
        let tailWindowSize = min(fileSize, Int64(65535 + 22))
        let tailStartOffset = UInt64(fileSize - tailWindowSize)
        try handle.seek(toOffset: tailStartOffset)
        guard let tailData = try handle.read(upToCount: Int(tailWindowSize)),
              tailData.count == Int(tailWindowSize) else {
            throw AppError.backupCorrupted("读取备份包尾部失败")
        }

        guard let eocdRelativeOffset = locateEOCD(in: tailData) else {
            throw AppError.backupCorrupted("文件不是有效的 SeeCue 备份包（未找到 ZIP 目录索引）")
        }

        let totalEntries = Int(tailData.readUInt16LE(at: eocdRelativeOffset + 10))
        let cdSize = Int64(tailData.readUInt32LE(at: eocdRelativeOffset + 12))
        let cdOffset = Int64(tailData.readUInt32LE(at: eocdRelativeOffset + 16))

        if totalEntries == 0xFFFF || cdSize == Int64(UInt32.max) || cdOffset == Int64(UInt32.max) {
            throw AppError.backupTooLarge("暂不支持 ZIP64 格式的超大型备份包")
        }
        guard totalEntries > 0, totalEntries <= Limits.maxEntries else {
            throw AppError.backupCorrupted("备份包条目数量异常（\(totalEntries)）")
        }
        guard cdOffset >= 0, cdSize >= 0, cdOffset + cdSize <= fileSize else {
            throw AppError.backupCorrupted("备份包中央目录偏移无效")
        }

        // 2. 读取并解析中央目录 (0x02014b50)
        try handle.seek(toOffset: UInt64(cdOffset))
        guard let cdData = try handle.read(upToCount: Int(cdSize)),
              cdData.count == Int(cdSize) else {
            throw AppError.backupCorrupted("读取备份包中央目录失败")
        }

        var cursor = 0
        var entries: [CentralDirectoryEntry] = []
        entries.reserveCapacity(totalEntries)
        var seenPaths = Set<String>()
        var declaredTotalUncompressed: Int64 = 0

        for _ in 0..<totalEntries {
            guard cursor + 46 <= cdData.count,
                  cdData.readUInt32LE(at: cursor) == cdhSignature else {
                throw AppError.backupCorrupted("备份包中央目录记录损坏")
            }

            let flags = cdData.readUInt16LE(at: cursor + 8)
            let method = cdData.readUInt16LE(at: cursor + 10)
            let expectedCRC = cdData.readUInt32LE(at: cursor + 16)
            let compressedSize = cdData.readUInt32LE(at: cursor + 20)
            let uncompressedSize = cdData.readUInt32LE(at: cursor + 24)
            let nameLen = Int(cdData.readUInt16LE(at: cursor + 28))
            let extraLen = Int(cdData.readUInt16LE(at: cursor + 30))
            let commentLen = Int(cdData.readUInt16LE(at: cursor + 32))
            let localHeaderOffset = cdData.readUInt32LE(at: cursor + 42)

            let nameStart = cursor + 46
            let nextCursor = nameStart + nameLen + extraLen + commentLen
            guard nextCursor <= cdData.count else {
                throw AppError.backupCorrupted("备份包中央目录条目越界")
            }

            if (flags & encryptedFlag) != 0 {
                throw AppError.backupCorrupted("暂不支持加密的 ZIP 备份包")
            }

            let nameSlice = cdData.subdata(in: nameStart..<(nameStart + nameLen))
            guard let rawName = String(data: nameSlice, encoding: .utf8) else {
                throw AppError.backupCorrupted("备份包包含非 UTF-8 文件名")
            }

            let normalizedPath = try validateBackupEntryPath(rawName)
            guard seenPaths.insert(normalizedPath).inserted else {
                throw AppError.backupCorrupted("备份包存在重复条目：\(normalizedPath)")
            }

            guard method == CompressionMethod.store.rawValue || method == CompressionMethod.deflate.rawValue else {
                throw AppError.backupCorrupted("不支持的 ZIP 压缩方式（method \(method)）：\(normalizedPath)")
            }

            let entryLimit = entryByteLimit(for: normalizedPath)
            guard Int64(uncompressedSize) <= entryLimit else {
                throw AppError.backupTooLarge("备份包条目超出大小限制：\(normalizedPath)")
            }
            declaredTotalUncompressed += Int64(uncompressedSize)
            guard declaredTotalUncompressed <= Limits.maxUncompressedBytes else {
                throw AppError.backupTooLarge("备份包解压后总大小超过 1 GB 上限")
            }
            try checkCompressionRatio(
                path: normalizedPath,
                uncompressedBytes: Int64(uncompressedSize),
                compressedBytes: Int64(compressedSize)
            )

            entries.append(
                CentralDirectoryEntry(
                    name: rawName,
                    normalizedPath: normalizedPath,
                    flags: flags,
                    method: method,
                    crc32: expectedCRC,
                    compressedSize: compressedSize,
                    uncompressedSize: uncompressedSize,
                    localHeaderOffset: localHeaderOffset
                )
            )
            cursor = nextCursor
        }

        // 3. 逐个跳转 LFH (0x04034b50)，按 LFH 自身 nameLen + extraLen 计算真实数据偏移并流式解压校验
        var manifestData: Data?
        var databaseData: Data?
        var mediaFiles: [String: Data] = [:]
        var actualTotalUncompressed: Int64 = 0

        for entry in entries {
            let lfhOffset = Int64(entry.localHeaderOffset)
            guard lfhOffset >= 0, lfhOffset + 30 <= fileSize else {
                throw AppError.backupCorrupted("本地文件头偏移无效：\(entry.normalizedPath)")
            }

            try handle.seek(toOffset: UInt64(lfhOffset))
            guard let lfhHeader = try handle.read(upToCount: 30), lfhHeader.count == 30,
                  lfhHeader.readUInt32LE(at: 0) == lfhSignature else {
                throw AppError.backupCorrupted("本地文件头损坏：\(entry.normalizedPath)")
            }

            let lfhNameLen = Int64(lfhHeader.readUInt16LE(at: 26))
            let lfhExtraLen = Int64(lfhHeader.readUInt16LE(at: 28))
            let dataOffset = lfhOffset + 30 + lfhNameLen + lfhExtraLen
            let compSize = Int64(entry.compressedSize)

            guard dataOffset >= 0, dataOffset + compSize <= fileSize else {
                throw AppError.backupCorrupted("压缩数据越界：\(entry.normalizedPath)")
            }

            try handle.seek(toOffset: UInt64(dataOffset))
            let compressedData: Data
            if compSize == 0 {
                compressedData = Data()
            } else {
                guard let readBytes = try handle.read(upToCount: Int(compSize)),
                      Int64(readBytes.count) == compSize else {
                    throw AppError.backupCorrupted("读取压缩数据失败：\(entry.normalizedPath)")
                }
                compressedData = readBytes
            }

            let entryLimit = entryByteLimit(for: entry.normalizedPath)
            let remainingTotalLimit = Limits.maxUncompressedBytes - actualTotalUncompressed
            let effectiveLimit = min(entryLimit, remainingTotalLimit)
            guard effectiveLimit >= 0 else {
                throw AppError.backupTooLarge("备份包解压后总大小超过 1 GB 上限")
            }

            let outputData: Data
            if entry.method == CompressionMethod.store.rawValue {
                guard Int64(compressedData.count) == Int64(entry.uncompressedSize),
                      Int64(compressedData.count) <= effectiveLimit else {
                    throw AppError.backupCorrupted("未压缩条目大小不一致：\(entry.normalizedPath)")
                }
                outputData = compressedData
            } else {
                outputData = try inflateRaw(
                    compressedData,
                    entryPath: entry.normalizedPath,
                    compressedBytes: compSize,
                    maxOutputBytes: effectiveLimit
                )
            }

            actualTotalUncompressed += Int64(outputData.count)
            try checkCompressionRatio(
                path: entry.normalizedPath,
                uncompressedBytes: Int64(outputData.count),
                compressedBytes: compSize
            )

            // 严格 CRC32 校验
            let actualCRC = crc32(outputData)
            guard actualCRC == entry.crc32 else {
                throw AppError.backupChecksumMismatch("文件 \(entry.normalizedPath) CRC32 校验失败")
            }

            if entry.normalizedPath == "manifest.json" {
                manifestData = outputData
            } else if entry.normalizedPath == "database.json" {
                databaseData = outputData
            } else {
                mediaFiles[entry.normalizedPath] = outputData
            }
        }

        guard let manifestData else {
            throw AppError.backupCorrupted("备份包缺少 manifest.json 清单文件")
        }
        guard let databaseData else {
            throw AppError.backupCorrupted("备份包缺少 database.json 数据文件")
        }

        return ExtractedBackupEntries(
            manifestData: manifestData,
            databaseData: databaseData,
            mediaFiles: mediaFiles
        )
    }

    // MARK: - Compression Stream Helpers (Raw DEFLATE RFC 1951)

    private static func deflateRaw(_ input: Data) throws -> Data {
        var stream = compression_stream(
            dst_ptr: UnsafeMutablePointer<UInt8>(bitPattern: 1)!,
            dst_size: 0,
            src_ptr: UnsafePointer<UInt8>(bitPattern: 1)!,
            src_size: 0,
            state: nil
        )
        let initStatus = compression_stream_init(&stream, COMPRESSION_STREAM_ENCODE, COMPRESSION_ZLIB)
        guard initStatus == COMPRESSION_STATUS_OK else {
            throw AppError.backupExportFailed("无法初始化压缩流")
        }
        defer { compression_stream_destroy(&stream) }

        let dstBuffer = UnsafeMutablePointer<UInt8>.allocate(capacity: streamChunkSize)
        defer { dstBuffer.deallocate() }

        var output = Data()
        try input.withUnsafeBytes { rawSrc in
            let srcBase = rawSrc.bindMemory(to: UInt8.self).baseAddress
            stream.src_ptr = srcBase ?? UnsafePointer<UInt8>(bitPattern: 1)!
            stream.src_size = rawSrc.count

            while true {
                stream.dst_ptr = dstBuffer
                stream.dst_size = streamChunkSize
                let flags = Int32(COMPRESSION_STREAM_FINALIZE.rawValue)
                let status = compression_stream_process(&stream, flags)
                let produced = streamChunkSize - stream.dst_size
                if produced > 0 {
                    output.append(dstBuffer, count: produced)
                }

                switch status {
                case COMPRESSION_STATUS_OK:
                    continue
                case COMPRESSION_STATUS_END:
                    return
                case COMPRESSION_STATUS_ERROR:
                    throw AppError.backupExportFailed("数据压缩失败")
                default:
                    throw AppError.backupExportFailed("压缩流返回未知状态")
                }
            }
        }
        return output
    }

    private static func inflateRaw(
        _ input: Data,
        entryPath: String,
        compressedBytes: Int64,
        maxOutputBytes: Int64
    ) throws -> Data {
        var stream = compression_stream(
            dst_ptr: UnsafeMutablePointer<UInt8>(bitPattern: 1)!,
            dst_size: 0,
            src_ptr: UnsafePointer<UInt8>(bitPattern: 1)!,
            src_size: 0,
            state: nil
        )
        let initStatus = compression_stream_init(&stream, COMPRESSION_STREAM_DECODE, COMPRESSION_ZLIB)
        guard initStatus == COMPRESSION_STATUS_OK else {
            throw AppError.backupCorrupted("无法初始化解压流")
        }
        defer { compression_stream_destroy(&stream) }

        let dstBuffer = UnsafeMutablePointer<UInt8>.allocate(capacity: streamChunkSize)
        defer { dstBuffer.deallocate() }

        var output = Data()
        try input.withUnsafeBytes { rawSrc in
            let srcBase = rawSrc.bindMemory(to: UInt8.self).baseAddress
            stream.src_ptr = srcBase ?? UnsafePointer<UInt8>(bitPattern: 1)!
            stream.src_size = rawSrc.count

            while true {
                stream.dst_ptr = dstBuffer
                stream.dst_size = streamChunkSize
                let prevSrcSize = stream.src_size
                let flags = Int32(COMPRESSION_STREAM_FINALIZE.rawValue)
                let status = compression_stream_process(&stream, flags)
                let consumed = prevSrcSize - stream.src_size
                let produced = streamChunkSize - stream.dst_size
                if produced > 0 {
                    let nextSize = Int64(output.count) + Int64(produced)
                    guard nextSize <= maxOutputBytes else {
                        throw AppError.backupTooLarge("解压条目超过安全上限（疑似炸弹文件）：\(entryPath)")
                    }
                    try checkCompressionRatio(
                        path: entryPath,
                        uncompressedBytes: nextSize,
                        compressedBytes: compressedBytes
                    )
                    output.append(dstBuffer, count: produced)
                }

                switch status {
                case COMPRESSION_STATUS_OK:
                    if flags == Int32(COMPRESSION_STREAM_FINALIZE.rawValue) && produced == 0 && consumed == 0 {
                        throw AppError.backupCorrupted("解压数据提前结束：\(entryPath)")
                    }
                    continue
                case COMPRESSION_STATUS_END:
                    return
                case COMPRESSION_STATUS_ERROR:
                    throw AppError.backupCorrupted("解压条目失败：\(entryPath)")
                default:
                    throw AppError.backupCorrupted("解压流返回未知状态：\(entryPath)")
                }
            }
        }
        return output
    }

    // MARK: - Helpers

    private static func locateEOCD(in tailData: Data) -> Int? {
        guard tailData.count >= 22 else { return nil }
        let maxStart = tailData.count - 22
        for offset in stride(from: maxStart, through: 0, by: -1) {
            if tailData.readUInt32LE(at: offset) == eocdSignature {
                let commentLength = Int(tailData.readUInt16LE(at: offset + 20))
                if offset + 22 + commentLength == tailData.count {
                    return offset
                }
            }
        }
        return nil
    }

    private static func checkCompressionRatio(
        path: String,
        uncompressedBytes: Int64,
        compressedBytes: Int64
    ) throws {
        guard uncompressedBytes >= Limits.ratioCheckMinBytes else { return }
        guard compressedBytes > 0 else {
            throw AppError.backupTooLarge("备份包文件压缩比异常（疑似炸弹文件）：\(path)")
        }
        let ratio = Double(uncompressedBytes) / Double(compressedBytes)
        if ratio > Limits.maxCompressionRatio {
            throw AppError.backupTooLarge("备份包文件压缩比异常（疑似炸弹文件）：\(path)")
        }
    }

    private static func encodeDOSTimeAndDate(_ date: Date) -> (UInt16, UInt16) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        let comps = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        let year = max(1980, min(2107, comps.year ?? 2026))
        let month = max(1, min(12, comps.month ?? 1))
        let day = max(1, min(31, comps.day ?? 1))
        let hour = max(0, min(23, comps.hour ?? 0))
        let minute = max(0, min(59, comps.minute ?? 0))
        let second = max(0, min(59, comps.second ?? 0))

        let dosTime = UInt16((hour << 11) | (minute << 5) | (second / 2))
        let dosDate = UInt16(((year - 1980) << 9) | (month << 5) | day)
        return (dosTime, dosDate)
    }
}

// MARK: - Little-Endian Data Helpers

private extension Data {
    mutating func appendLE(_ value: UInt16) {
        var le = value.littleEndian
        Swift.withUnsafeBytes(of: &le) { append(contentsOf: $0) }
    }

    mutating func appendLE(_ value: UInt32) {
        var le = value.littleEndian
        Swift.withUnsafeBytes(of: &le) { append(contentsOf: $0) }
    }

    func readUInt16LE(at offset: Int) -> UInt16 {
        let b0 = UInt16(self[startIndex + offset])
        let b1 = UInt16(self[startIndex + offset + 1]) << 8
        return b0 | b1
    }

    func readUInt32LE(at offset: Int) -> UInt32 {
        let b0 = UInt32(self[startIndex + offset])
        let b1 = UInt32(self[startIndex + offset + 1]) << 8
        let b2 = UInt32(self[startIndex + offset + 2]) << 16
        let b3 = UInt32(self[startIndex + offset + 3]) << 24
        return b0 | b1 | b2 | b3
    }
}
