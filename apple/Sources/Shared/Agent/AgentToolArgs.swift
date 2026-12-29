import Foundation

/// 工具参数解析错误容器，符合 `Error` 协议并携带结构化中文错误字典。
public struct AgentToolArgsParseError: Error, Sendable {
    public let payload: [String: AnyJSONValue]

    public init(_ payload: [String: AnyJSONValue]) {
        self.payload = payload
    }
}

/// 宽松的 Agent 工具参数解码器。
/// 兼容模型将数字/布尔写成字符串、单值替代数组、枚举大小写差异等常见偏差，
/// 并在校验失败时收集结构化中文错误，便于模型在下一轮自动修正而不崩溃。
public struct AgentToolArgs: Sendable {
    public let raw: [String: AnyJSONValue]
    public private(set) var issues: [String] = []

    public init(raw: [String: AnyJSONValue]) {
        self.raw = raw
    }

    /// 解析原始 JSON 参数字符串。空字符串视为 `{}`。
    public static func parse(_ argumentsJson: String) -> Result<AgentToolArgs, AgentToolArgsParseError> {
        let trimmed = argumentsJson.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return .success(AgentToolArgs(raw: [:]))
        }
        guard let data = trimmed.data(using: .utf8),
              let decoded = try? JSONDecoder().decode(AnyJSONValue.self, from: data) else {
            return .failure(AgentToolArgsParseError([
                "error": .string("工具参数不是合法的 JSON 对象，请检查引号、逗号与字段名后重试。"),
            ]))
        }
        guard case .object(let dict) = decoded else {
            return .failure(AgentToolArgsParseError([
                "error": .string("工具参数必须是 JSON 对象（以 { 开头）。"),
            ]))
        }
        return .success(AgentToolArgs(raw: dict))
    }

    /// 将已收集的参数错误编码为结构化中文错误字典。
    public func validationErrorDict() -> [String: AnyJSONValue]? {
        guard !issues.isEmpty else { return nil }
        return [
            "error": .string("工具参数校验未通过，请按提示修正后重试。"),
            "issues": .array(issues.map { .string($0) }),
        ]
    }

    public mutating func addIssue(_ message: String) {
        issues.append(message)
    }

    public func hasKey(_ key: String) -> Bool {
        raw[key] != nil
    }

    public func isExplicitNull(_ key: String) -> Bool {
        if let value = raw[key], case .null = value {
            return true
        }
        return false
    }

    // MARK: - String Extractors

    public mutating func string(
        _ key: String,
        required: Bool = false,
        maxLen: Int? = nil,
        trim: Bool = true
    ) -> String? {
        guard let value = raw[key], !value.isNull else {
            if required {
                issues.append("缺少必填参数「\(key)」")
            }
            return nil
        }

        let str: String
        switch value {
        case .string(let s):
            str = trim ? s.trimmingCharacters(in: .whitespacesAndNewlines) : s
        case .int(let i):
            str = String(i)
        case .double(let d) where d.isFinite:
            str = d.truncatingRemainder(dividingBy: 1) == 0 ? String(Int64(d)) : String(d)
        case .bool(let b):
            str = b ? "true" : "false"
        default:
            issues.append("参数「\(key)」应为文本")
            return nil
        }

        if str.isEmpty {
            if required {
                issues.append("参数「\(key)」不能为空")
            }
            return nil
        }

        if let maxLen, str.count > maxLen {
            return String(str.prefix(maxLen))
        }
        return str
    }

    /// 区分“未传入”“显式清空为 null/空串”与“设置为具体文本”。
    public mutating func nullableString(
        _ key: String,
        maxLen: Int? = nil
    ) -> NullablePatch<String> {
        guard let value = raw[key] else {
            return .unchanged
        }
        if value.isNull {
            return .clear
        }
        guard let str = string(key, required: false, maxLen: maxLen, trim: true) else {
            return .clear
        }
        return .set(str)
    }

    // MARK: - Integer Extractors

    public mutating func int(
        _ key: String,
        default defaultValue: Int,
        min minValue: Int? = nil,
        max maxValue: Int? = nil
    ) -> Int {
        guard let parsed = optionalInt(key, min: minValue, max: maxValue) else {
            return defaultValue
        }
        return parsed
    }

    public mutating func optionalInt(
        _ key: String,
        min minValue: Int? = nil,
        max maxValue: Int? = nil
    ) -> Int? {
        guard let value = raw[key], !value.isNull else {
            return nil
        }

        let number: Int
        switch value {
        case .int(let i):
            number = Int(clamping: i)
        case .double(let d) where d.isFinite:
            number = Int(d)
        case .string(let s):
            let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { return nil }
            if let direct = Int(trimmed) {
                number = direct
            } else if let dbl = Double(trimmed), dbl.isFinite {
                number = Int(dbl)
            } else {
                issues.append("参数「\(key)」应为整数")
                return nil
            }
        default:
            issues.append("参数「\(key)」应为整数")
            return nil
        }

        var clamped = number
        if let minValue, clamped < minValue { clamped = minValue }
        if let maxValue, clamped > maxValue { clamped = maxValue }
        return clamped
    }

    public mutating func nullableInt(
        _ key: String,
        min minValue: Int? = nil,
        max maxValue: Int? = nil
    ) -> NullablePatch<Int> {
        guard let value = raw[key] else { return .unchanged }
        if value.isNull { return .clear }
        guard let parsed = optionalInt(key, min: minValue, max: maxValue) else {
            return .unchanged
        }
        return .set(parsed)
    }

    // MARK: - Boolean Extractors

    public mutating func bool(
        _ key: String,
        default defaultValue: Bool
    ) -> Bool {
        optionalBool(key) ?? defaultValue
    }

    public mutating func optionalBool(_ key: String) -> Bool? {
        guard let value = raw[key], !value.isNull else {
            return nil
        }

        switch value {
        case .bool(let b):
            return b
        case .int(let i):
            if i == 1 { return true }
            if i == 0 { return false }
            issues.append("参数「\(key)」应为布尔值")
            return nil
        case .double(let d) where d.isFinite:
            if d == 1 { return true }
            if d == 0 { return false }
            issues.append("参数「\(key)」应为布尔值")
            return nil
        case .string(let s):
            switch s.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "true", "1", "yes", "y", "on", "是":
                return true
            case "false", "0", "no", "n", "off", "否":
                return false
            case "":
                return nil
            default:
                issues.append("参数「\(key)」应为 true 或 false")
                return nil
            }
        default:
            issues.append("参数「\(key)」应为布尔值")
            return nil
        }
    }

    // MARK: - Array Extractors

    public mutating func stringArray(
        _ key: String,
        maxItems: Int = 20,
        maxLen: Int = 120
    ) -> [String]? {
        guard let value = raw[key], !value.isNull else {
            return nil
        }

        let candidates: [String]
        switch value {
        case .array(let arr):
            candidates = arr.compactMap { item in
                switch item {
                case .string(let s): return s
                case .int(let i): return String(i)
                case .double(let d) where d.isFinite: return String(d)
                default: return nil
                }
            }
        case .string(let single):
            candidates = [single]
        default:
            issues.append("参数「\(key)」应为文本列表")
            return nil
        }

        var seen = Set<String>()
        var result: [String] = []
        for rawItem in candidates {
            let trimmed = rawItem.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { continue }
            let clipped = trimmed.count > maxLen ? String(trimmed.prefix(maxLen)) : trimmed
            let dedupeKey = clipped.lowercased()
            if seen.insert(dedupeKey).inserted {
                result.append(clipped)
                if result.count >= maxItems { break }
            }
        }
        return result
    }

    // MARK: - Enum Extractors

    public mutating func enumValue<T: RawRepresentable>(
        _ key: String,
        as type: T.Type,
        required: Bool = false,
        allowedDescription: String? = nil
    ) -> T? where T.RawValue == String {
        guard let value = raw[key], !value.isNull else {
            if required {
                issues.append("缺少必填参数「\(key)」")
            }
            return nil
        }
        guard let rawStr = value.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
              !rawStr.isEmpty else {
            issues.append("参数「\(key)」应为枚举文本")
            return nil
        }
        let lower = rawStr.lowercased()
        if let matched = T(rawValue: rawStr) ?? T(rawValue: lower) {
            return matched
        }
        if let allowedDescription {
            issues.append("参数「\(key)」取值无效（\(rawStr)），可选：\(allowedDescription)")
        } else {
            issues.append("参数「\(key)」取值无效：\(rawStr)")
        }
        return nil
    }

    // MARK: - Object Extractor

    public mutating func object(_ key: String) -> [String: AnyJSONValue]? {
        guard let value = raw[key], !value.isNull else {
            return nil
        }
        guard case .object(let dict) = value else {
            issues.append("参数「\(key)」应为对象")
            return nil
        }
        return dict
    }

    // MARK: - Helpers

    public static func encodeJSONString(_ dict: [String: AnyJSONValue]) -> String {
        (try? AnyJSONValue.encodeObjectDict(dict)) ?? "{\"error\":\"结果序列化失败\"}"
    }
}
