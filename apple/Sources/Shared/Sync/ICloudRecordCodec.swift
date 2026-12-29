import CloudKit
import Compression
import CryptoKit
import Foundation

/// iCloud 实体记录解析结果。
public enum DecodedICloudEntityResult: Sendable {
    case entity(ICloudInboundEntityRecord)
    case newerSchemaVersion(found: Int, recordName: String)
    case invalid(reason: String)
}

/// 负责 SQLite 行数据与 CloudKit `CKRecord`（`SeeCueEntity` / `SeeCueMedia`）之间的无损编解码。
/// - 端到端隐私字段使用 `record.encryptedValues["payloadData"]` 存储（<= 256 KB）。
/// - 超大载荷 (> 256 KB) 使用 `record["payloadAsset"]`（`CKAsset`），严禁将 `CKAsset` 放入 `encryptedValues`。
public enum ICloudRecordCodec {
    public enum FieldKey {
        public static let entityTable = "entityTable"
        public static let entityId = "entityId"
        public static let schemaVersion = "schemaVersion"
        public static let clientModifiedAt = "clientModifiedAt"
        public static let originDeviceId = "originDeviceId"
        public static let payloadEncoding = "payloadEncoding"
        public static let payloadData = "payloadData"
        public static let payloadAsset = "payloadAsset"
        public static let isDeleted = "isDeleted"

        public static let sha256 = "sha256"
        public static let fileExt = "fileExt"
        public static let byteCount = "byteCount"
        public static let asset = "asset"
    }

    public static let encodingJSON = "json"
    public static let encodingZlib = "zlib"

    // MARK: - Deterministic Record Names

    public static func entityRecordName(table: String, rowPK: String) -> String {
        let pkHash = LocalMediaStore.sha256Hex(of: Data(rowPK.utf8)).prefix(32)
        return "ent.\(table).\(pkHash)"
    }

    public static func mediaRecordName(sha256: String) -> String {
        "med.\(sha256.lowercased())"
    }

    // MARK: - Deterministic JSON & Hashing

    public static func canonicalJSONData(
        for row: [String: BackupJSONValue],
        excluding excludedKeys: Set<String> = []
    ) throws -> Data {
        let filtered = excludedKeys.isEmpty ? row : row.filter { !excludedKeys.contains($0.key) }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(filtered)
    }

    public static func canonicalJSONString(
        for row: [String: BackupJSONValue],
        excluding excludedKeys: Set<String> = []
    ) throws -> String {
        let data = try canonicalJSONData(for: row, excluding: excludedKeys)
        guard let str = String(data: data, encoding: .utf8) else {
            throw AppError.databaseError("无法将记录编码为 UTF-8 JSON")
        }
        return str
    }

    public static func decodeRow(from jsonString: String) throws -> [String: BackupJSONValue] {
        guard let data = jsonString.data(using: .utf8) else {
            throw AppError.databaseError("云端记录 JSON 编码无效")
        }
        return try JSONDecoder().decode([String: BackupJSONValue].self, from: data)
    }

    public static func contentHash(
        for row: [String: BackupJSONValue],
        excluding excludedKeys: Set<String> = []
    ) -> String {
        guard let data = try? canonicalJSONData(for: row, excluding: excludedKeys) else {
            return ""
        }
        return LocalMediaStore.sha256Hex(of: data)
    }

    /// 专门针对 `contacts` 的内容哈希，剔除 `updated_at` 以识别纯时间戳碰撞。
    public static func contactsSemanticHash(for row: [String: BackupJSONValue]) -> String {
        contentHash(for: row, excluding: ["updated_at"])
    }

    // MARK: - CKRecord System Fields Archiving

    public static func archiveSystemFields(of record: CKRecord) -> Data {
        let archiver = NSKeyedArchiver(requiringSecureCoding: true)
        record.encodeSystemFields(with: archiver)
        archiver.finishEncoding()
        return archiver.encodedData
    }

    public static func unarchiveRecord(from data: Data?) -> CKRecord? {
        guard let data, !data.isEmpty else { return nil }
        guard let unarchiver = try? NSKeyedUnarchiver(forReadingFrom: data) else { return nil }
        unarchiver.requiresSecureCoding = true
        let record = CKRecord(coder: unarchiver)
        unarchiver.finishDecoding()
        return record
    }

    // MARK: - Entity Record Encoding / Decoding

    public static func encodeEntityRecord(
        table: String,
        rowPK: String,
        recordName: String,
        systemFieldsBlob: Data?,
        payloadRow: [String: BackupJSONValue]?,
        isDeleted: Bool,
        clientModifiedAt: Int64,
        originDeviceId: String,
        zoneID: CKRecordZone.ID = ICloudSyncConstants.zoneID
    ) throws -> (record: CKRecord, tempAssetURL: URL?) {
        let record: CKRecord
        if let existing = unarchiveRecord(from: systemFieldsBlob) {
            record = existing
        } else {
            let recordID = CKRecord.ID(recordName: recordName, zoneID: zoneID)
            record = CKRecord(recordType: ICloudSyncConstants.entityRecordType, recordID: recordID)
        }

        record[FieldKey.entityTable] = table as CKRecordValue
        record[FieldKey.entityId] = rowPK as CKRecordValue
        record[FieldKey.schemaVersion] = Int64(SchemaSQL.currentSchemaVersion) as CKRecordValue
        record[FieldKey.clientModifiedAt] = clientModifiedAt as CKRecordValue
        record[FieldKey.originDeviceId] = originDeviceId as CKRecordValue
        record[FieldKey.isDeleted] = (isDeleted ? Int64(1) : Int64(0)) as CKRecordValue

        if isDeleted || payloadRow == nil {
            record[FieldKey.payloadEncoding] = encodingJSON as CKRecordValue
            record.encryptedValues[FieldKey.payloadData] = nil
            record[FieldKey.payloadAsset] = nil
            return (record, nil)
        }

        let rawJSON = try canonicalJSONData(for: payloadRow!)
        let chosenData: Data
        let chosenEncoding: String
        if rawJSON.count > ICloudSyncConstants.compressionThresholdBytes,
           let compressed = zlibCompress(rawJSON),
           compressed.count < rawJSON.count {
            chosenData = compressed
            chosenEncoding = encodingZlib
        } else {
            chosenData = rawJSON
            chosenEncoding = encodingJSON
        }

        record[FieldKey.payloadEncoding] = chosenEncoding as CKRecordValue

        if chosenData.count <= ICloudSyncConstants.inlinePayloadLimitBytes {
            record.encryptedValues[FieldKey.payloadData] = chosenData as NSData
            record[FieldKey.payloadAsset] = nil
            return (record, nil)
        } else {
            // CKAsset 严禁放入 encryptedValues
            let tempURL = FileManager.default.temporaryDirectory
                .appendingPathComponent("seecue-ck-\(UUID().uuidString.lowercased()).bin", isDirectory: false)
            try chosenData.write(to: tempURL, options: [.atomic])
            record.encryptedValues[FieldKey.payloadData] = nil
            record[FieldKey.payloadAsset] = CKAsset(fileURL: tempURL)
            return (record, tempURL)
        }
    }

    public static func decodeEntityRecord(_ record: CKRecord) -> DecodedICloudEntityResult {
        guard record.recordType == ICloudSyncConstants.entityRecordType else {
            return .invalid(reason: "未知记录类型：\(record.recordType)")
        }

        guard let tableName = record[FieldKey.entityTable] as? String,
              ICloudSyncSchema.primaryKeyColumnByTable[tableName] != nil else {
            return .invalid(reason: "无效或不支持的数据表名")
        }

        guard let rowPK = record[FieldKey.entityId] as? String, !rowPK.isEmpty else {
            return .invalid(reason: "缺少记录主键")
        }

        let schemaVersion = Int((record[FieldKey.schemaVersion] as? Int64) ?? 0)
        if schemaVersion > SchemaSQL.currentSchemaVersion {
            return .newerSchemaVersion(found: schemaVersion, recordName: record.recordID.recordName)
        }

        let clientModifiedAt = (record[FieldKey.clientModifiedAt] as? Int64) ?? 0
        let originDeviceId = (record[FieldKey.originDeviceId] as? String) ?? ""
        let isDeleted = ((record[FieldKey.isDeleted] as? Int64) ?? 0) != 0
        let systemFields = archiveSystemFields(of: record)

        if isDeleted {
            return .entity(
                ICloudInboundEntityRecord(
                    recordName: record.recordID.recordName,
                    tableName: tableName,
                    rowPK: rowPK,
                    schemaVersion: schemaVersion,
                    clientModifiedAt: clientModifiedAt,
                    originDeviceId: originDeviceId,
                    payloadJSON: nil,
                    isDeleted: true,
                    systemFieldsBlob: systemFields
                )
            )
        }

        let encoding = (record[FieldKey.payloadEncoding] as? String) ?? encodingJSON
        let rawBytes: Data
        if let encrypted = record.encryptedValues[FieldKey.payloadData] as? Data {
            rawBytes = encrypted
        } else if let encryptedNSData = record.encryptedValues[FieldKey.payloadData] as? NSData {
            rawBytes = encryptedNSData as Data
        } else if let asset = record[FieldKey.payloadAsset] as? CKAsset,
                  let fileURL = asset.fileURL,
                  let assetData = try? Data(contentsOf: fileURL) {
            rawBytes = assetData
        } else {
            return .invalid(reason: "记录缺少载荷数据")
        }

        let jsonBytes: Data
        if encoding == encodingZlib {
            guard let decompressed = zlibDecompress(rawBytes) else {
                return .invalid(reason: "zlib 载荷解压失败")
            }
            jsonBytes = decompressed
        } else {
            jsonBytes = rawBytes
        }

        guard let payloadJSON = String(data: jsonBytes, encoding: .utf8),
              let _ = try? decodeRow(from: payloadJSON) else {
            return .invalid(reason: "载荷 JSON 格式无效")
        }

        return .entity(
            ICloudInboundEntityRecord(
                recordName: record.recordID.recordName,
                tableName: tableName,
                rowPK: rowPK,
                schemaVersion: schemaVersion,
                clientModifiedAt: clientModifiedAt,
                originDeviceId: originDeviceId,
                payloadJSON: payloadJSON,
                isDeleted: false,
                systemFieldsBlob: systemFields
            )
        )
    }

    // MARK: - Media Record Encoding / Decoding

    public static func encodeMediaRecord(
        sha256: String,
        recordName: String,
        fileExt: String,
        fileURL: URL,
        byteCount: Int64,
        systemFieldsBlob: Data?,
        zoneID: CKRecordZone.ID = ICloudSyncConstants.zoneID
    ) -> CKRecord {
        let record: CKRecord
        if let existing = unarchiveRecord(from: systemFieldsBlob) {
            record = existing
        } else {
            let recordID = CKRecord.ID(recordName: recordName, zoneID: zoneID)
            record = CKRecord(recordType: ICloudSyncConstants.mediaRecordType, recordID: recordID)
        }

        record[FieldKey.sha256] = sha256.lowercased() as CKRecordValue
        record[FieldKey.fileExt] = fileExt.lowercased() as CKRecordValue
        record[FieldKey.byteCount] = byteCount as CKRecordValue
        record[FieldKey.asset] = CKAsset(fileURL: fileURL)
        return record
    }

    public static func decodeAndInstallMediaRecord(
        _ record: CKRecord,
        appPaths: AppPaths
    ) throws -> (sha256: String, relativePath: String, fileExt: String, byteCount: Int64, systemFieldsBlob: Data) {
        guard record.recordType == ICloudSyncConstants.mediaRecordType else {
            throw AppError.mediaError("未知媒体记录类型")
        }
        guard let rawSha = record[FieldKey.sha256] as? String else {
            throw AppError.mediaError("媒体记录缺少 SHA-256 摘要")
        }
        let expectedSha = rawSha.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard expectedSha.count == 64,
              expectedSha.allSatisfy({ ("0"..."9").contains($0) || ("a"..."f").contains($0) }) else {
            throw AppError.mediaError("媒体记录 SHA-256 摘要无效")
        }
        guard let asset = record[FieldKey.asset] as? CKAsset,
              let assetURL = asset.fileURL else {
            throw AppError.mediaError("媒体记录缺少文件资源")
        }

        let data: Data
        do {
            data = try Data(contentsOf: assetURL)
        } catch {
            throw AppError.fileSystemError("读取云端图片缓存失败：\(error.localizedDescription)")
        }

        guard !data.isEmpty else {
            throw AppError.mediaError("云端图片内容为空")
        }
        guard data.count <= LocalMediaStore.maxMediaFileBytes else {
            throw AppError.mediaError("云端图片超过 50 MB 上限")
        }

        let actualSha = LocalMediaStore.sha256Hex(of: data)
        guard actualSha == expectedSha else {
            throw AppError.mediaError("云端图片 SHA-256 校验失败，已丢弃")
        }

        guard let detected = LocalMediaStore.detectSafeRasterMagic(data) else {
            throw AppError.mediaError("云端图片不是受支持的安全位图格式")
        }

        let preferredExt = (record[FieldKey.fileExt] as? String) ?? detected.fileExtension
        let ext: String
        if LocalMediaStore.isExtensionCompatible(preferredExt, with: detected) {
            let cleaned = preferredExt
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .lowercased()
                .replacingOccurrences(of: ".", with: "")
            ext = cleaned == "jpeg" ? "jpg" : cleaned
        } else {
            ext = detected.fileExtension
        }

        let filename = "\(expectedSha.prefix(16)).\(ext)"
        guard let relativePath = appPaths.relativeUploadPath(for: filename),
              let destinationURL = appPaths.resolveUploadURL(for: relativePath) else {
            throw AppError.mediaError("无法生成安全的媒体存储路径")
        }

        let fm = FileManager.default
        if !fm.fileExists(atPath: appPaths.uploadsDirectory.path) {
            try fm.createDirectory(at: appPaths.uploadsDirectory, withIntermediateDirectories: true)
        }

        let existingSize = (try? fm.attributesOfItem(atPath: destinationURL.path)[.size] as? NSNumber)?.intValue ?? 0
        if existingSize == 0 {
            try data.write(to: destinationURL, options: [.atomic])
            var mutableURL = destinationURL
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? mutableURL.setResourceValues(values)
        }

        return (
            sha256: expectedSha,
            relativePath: relativePath,
            fileExt: ext,
            byteCount: Int64(data.count),
            systemFieldsBlob: archiveSystemFields(of: record)
        )
    }

    // MARK: - Compression Framework (ZLIB)

    private static func zlibCompress(_ data: Data) -> Data? {
        guard !data.isEmpty else { return Data() }
        let dstCapacity = max(data.count + 64, 128)
        let dstBuffer = UnsafeMutablePointer<UInt8>.allocate(capacity: dstCapacity)
        defer { dstBuffer.deallocate() }

        let compressedSize = data.withUnsafeBytes { rawBuffer -> Int in
            guard let srcPtr = rawBuffer.bindMemory(to: UInt8.self).baseAddress else { return 0 }
            return compression_encode_buffer(
                dstBuffer,
                dstCapacity,
                srcPtr,
                rawBuffer.count,
                nil,
                COMPRESSION_ZLIB
            )
        }
        guard compressedSize > 0 else { return nil }
        return Data(bytes: dstBuffer, count: compressedSize)
    }

    private static func zlibDecompress(_ data: Data) -> Data? {
        guard !data.isEmpty else { return Data() }
        let maxDecompressedBytes = 100 * 1024 * 1024
        var dstCapacity = max(data.count * 4, 4096)

        while dstCapacity <= maxDecompressedBytes {
            let dstBuffer = UnsafeMutablePointer<UInt8>.allocate(capacity: dstCapacity)
            let decodedSize = data.withUnsafeBytes { rawBuffer -> Int in
                guard let srcPtr = rawBuffer.bindMemory(to: UInt8.self).baseAddress else { return 0 }
                return compression_decode_buffer(
                    dstBuffer,
                    dstCapacity,
                    srcPtr,
                    rawBuffer.count,
                    nil,
                    COMPRESSION_ZLIB
                )
            }
            if decodedSize == 0 {
                dstBuffer.deallocate()
                return nil
            }
            if decodedSize < dstCapacity {
                let result = Data(bytes: dstBuffer, count: decodedSize)
                dstBuffer.deallocate()
                return result
            }
            dstBuffer.deallocate()
            dstCapacity *= 2
        }
        return nil
    }
}
