import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

// MARK: - Cross-Platform ImageIO Vision Encoder

/// 基于 ImageIO 的双端通用图片预处理与 Data URL 编码器（无 UIKit / AppKit 依赖）。
public enum OpenAIImageEncoder {
    public static let defaultMaxPixelSize: Int = 1600
    public static let defaultJPEGQuality: CGFloat = 0.82
    public static let maxEncodedBytes: Int = 6 * 1024 * 1024

    /// 将原始图片二进制按最长边不超过 `maxPixelSize` 缩放并编码为 JPEG `data:image/jpeg;base64,...`。
    public static func makeJPEGDataURL(
        from imageData: Data,
        maxPixelSize: Int = defaultMaxPixelSize,
        quality: CGFloat = defaultJPEGQuality
    ) throws -> String {
        let jpegData = try encodeResizedJPEG(
            from: imageData,
            maxPixelSize: maxPixelSize,
            quality: quality
        )
        guard jpegData.count <= maxEncodedBytes else {
            // 超过 6MB 时二次压缩降低尺寸与质量
            let smaller = try encodeResizedJPEG(from: imageData, maxPixelSize: 1200, quality: 0.72)
            guard smaller.count <= maxEncodedBytes else {
                throw AppError.mediaError("单张图片体积过大，压缩后仍超过 6MB，请换一张截图。")
            }
            return "data:image/jpeg;base64,\(smaller.base64EncodedString())"
        }
        return "data:image/jpeg;base64,\(jpegData.base64EncodedString())"
    }

    /// 批量转换图片为 JPEG Data URL。
    public static func makeJPEGDataURLs(
        from images: [Data],
        maxPixelSize: Int = defaultMaxPixelSize,
        quality: CGFloat = defaultJPEGQuality
    ) throws -> [String] {
        try images.map { data in
            try makeJPEGDataURL(from: data, maxPixelSize: maxPixelSize, quality: quality)
        }
    }

    /// 使用 ImageIO 缩放图片并编码为 JPEG Data。
    public static func encodeResizedJPEG(
        from imageData: Data,
        maxPixelSize: Int = defaultMaxPixelSize,
        quality: CGFloat = defaultJPEGQuality
    ) throws -> Data {
        guard !imageData.isEmpty else {
            throw AppError.mediaError("图片数据为空。")
        }

        let sourceOptions: [CFString: Any] = [
            kCGImageSourceShouldCache: false,
        ]
        guard let source = CGImageSourceCreateWithData(imageData as CFData, sourceOptions as CFDictionary) else {
            throw AppError.mediaError("无法识别的图片格式，请使用 JPEG / PNG / WebP / HEIC 图片。")
        }

        let thumbnailOptions: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: max(256, maxPixelSize),
        ]

        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions as CFDictionary) else {
            throw AppError.mediaError("无法解码图片像素数据。")
        }

        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            output,
            UTType.jpeg.identifier as CFString,
            1,
            nil
        ) else {
            throw AppError.mediaError("无法创建 JPEG 编码器。")
        }

        let clampedQuality = max(0.3, min(1.0, quality))
        let properties: [CFString: Any] = [
            kCGImageDestinationLossyCompressionQuality: clampedQuality,
        ]
        CGImageDestinationAddImage(destination, cgImage, properties as CFDictionary)

        guard CGImageDestinationFinalize(destination) else {
            throw AppError.mediaError("图片压缩为 JPEG 失败。")
        }

        return output as Data
    }
}

// MARK: - OpenAI-Compatible Native URLSession Client

/// 基于 `URLSession(configuration: .ephemeral)` 的纯原生 OpenAI 兼容 API 客户端。
public final class OpenAICompatibleClient: Sendable {
    private let session: URLSession
    private let defaultTimeoutSeconds: TimeInterval

    public init(timeoutSeconds: TimeInterval = 90) {
        self.defaultTimeoutSeconds = timeoutSeconds
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = timeoutSeconds
        configuration.timeoutIntervalForResource = timeoutSeconds + 30
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        self.session = URLSession(configuration: configuration)
    }

    // MARK: - Endpoint Normalization & JSON Extraction

    /// 归一化 OpenAI 兼容接口地址。
    /// 例：
    /// - `https://api.deepseek.com` -> `https://api.deepseek.com/chat/completions`
    /// - `https://api.deepseek.com/v1` -> `https://api.deepseek.com/v1/chat/completions`
    /// - `https://api.deepseek.com/v1/` -> `https://api.deepseek.com/v1/chat/completions`
    /// - `https://api.deepseek.com/v1/chat/completions` -> 原样保留
    public static func normalizeChatCompletionsURL(from baseURL: String) throws -> URL {
        var trimmed = baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw AppError.invalidInput("AI 接口地址不能为空。")
        }

        while trimmed.hasSuffix("/") {
            trimmed.removeLast()
        }

        let lower = trimmed.lowercased()
        let finalString: String
        if lower.hasSuffix("/chat/completions") {
            finalString = trimmed
        } else {
            finalString = "\(trimmed)/chat/completions"
        }

        guard let components = URLComponents(string: finalString),
              let scheme = components.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = components.host,
              !host.isEmpty,
              let url = components.url else {
            throw AppError.invalidInput("AI 接口地址格式无效：\(baseURL)")
        }

        return url
    }

    /// 剥离 Markdown 代码围栏或前后闲聊文字，提取顶层 JSON 对象文本。
    public static func extractJSONObject(from raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)

        // 优先提取 ```json ... ``` 或 ``` ... ``` 代码块内容
        if let regex = try? NSRegularExpression(
            pattern: #"```(?:json)?\s*([\s\S]*?)```"#,
            options: [.caseInsensitive]
        ) {
            let range = NSRange(trimmed.startIndex..<trimmed.endIndex, in: trimmed)
            if let match = regex.firstMatch(in: trimmed, options: [], range: range),
               match.numberOfRanges >= 2,
               let captureRange = Range(match.range(at: 1), in: trimmed) {
                let inner = String(trimmed[captureRange]).trimmingCharacters(in: .whitespacesAndNewlines)
                if inner.hasPrefix("{") || inner.hasPrefix("[") {
                    return inner
                }
            }
        }

        // 否则截取首个 `{` 到最后一个 `}`
        if let firstBrace = trimmed.firstIndex(of: "{"),
           let lastBrace = trimmed.lastIndex(of: "}"),
           lastBrace > firstBrace {
            return String(trimmed[firstBrace...lastBrace])
        }

        return trimmed
    }

    /// 判断是否为推理类模型（reasoner 模型不传 `temperature` 与 `response_format`）。
    public static func isReasonerModel(_ model: String) -> Bool {
        model.lowercased().contains("reasoner")
    }

    // MARK: - Structured JSON Completion

    public func generateStructuredJSON<T: Decodable>(
        config: ResolvedAIClientConfig,
        systemPrompt: String,
        userPrompt: String,
        schemaHint: String,
        temperature: Double = 0.5,
        timeoutSeconds: TimeInterval? = nil,
        as type: T.Type = T.self
    ) async throws -> T {
        let fullSystem = """
        \(systemPrompt)

        你必须只输出严格合法的 JSON 对象，不要输出任何 JSON 之外的解释或 Markdown 标题。
        输出 JSON 必须完全符合以下结构约束：
        \(schemaHint)
        """

        let baseMessages: [[String: Any]] = [
            ["role": "system", "content": fullSystem],
            ["role": "user", "content": userPrompt],
        ]

        let isReasoner = Self.isReasonerModel(config.model)
        let firstRaw = try await sendChatCompletion(
            config: config,
            messages: baseMessages,
            temperature: isReasoner ? nil : temperature,
            forceJSONObject: !isReasoner,
            timeoutSeconds: timeoutSeconds
        )

        do {
            return try decodeJSON(T.self, from: firstRaw)
        } catch let firstError {
            let errorSummary = Self.describeDecodeError(firstError)
            var repairMessages = baseMessages
            repairMessages.append(["role": "assistant", "content": firstRaw])
            repairMessages.append([
                "role": "user",
                "content": """
                上面的输出未能通过 JSON Schema 校验，错误如下：
                \(errorSummary)

                请严格修复字段名和类型，仅输出合法的 JSON 对象，不要包含其他文字。
                """,
            ])

            let repairedRaw = try await sendChatCompletion(
                config: config,
                messages: repairMessages,
                temperature: isReasoner ? nil : 0.1,
                forceJSONObject: !isReasoner,
                timeoutSeconds: timeoutSeconds
            )

            do {
                return try decodeJSON(T.self, from: repairedRaw)
            } catch let secondError {
                throw AppError.jsonParsingFailed(Self.describeDecodeError(secondError))
            }
        }
    }

    // MARK: - Vision Structured JSON Completion

    public func generateVisionStructuredJSON<T: Decodable>(
        config: ResolvedAIClientConfig,
        systemPrompt: String,
        userPrompt: String,
        imageDataURLs: [String],
        schemaHint: String,
        timeoutSeconds: TimeInterval? = nil,
        as type: T.Type = T.self
    ) async throws -> T {
        let fullSystem = """
        \(systemPrompt)

        你必须只输出严格合法的 JSON 对象，不要输出任何额外解释。
        输出 JSON 必须完全符合以下结构约束：
        \(schemaHint)
        """

        var contentParts: [[String: Any]] = [
            ["type": "text", "text": userPrompt],
        ]
        for dataURL in imageDataURLs {
            contentParts.append([
                "type": "image_url",
                "image_url": ["url": dataURL],
            ])
        }

        let baseMessages: [[String: Any]] = [
            ["role": "system", "content": fullSystem],
            ["role": "user", "content": contentParts],
        ]

        let isReasoner = Self.isReasonerModel(config.model)
        let firstRaw = try await sendChatCompletion(
            config: config,
            messages: baseMessages,
            temperature: isReasoner ? nil : 0.2,
            forceJSONObject: false, // 部分视觉兼容接口对 response_format 较敏感，依赖 prompt + 围栏剥离 + 修复重试
            timeoutSeconds: timeoutSeconds
        )

        do {
            return try decodeJSON(T.self, from: firstRaw)
        } catch let firstError {
            let errorSummary = Self.describeDecodeError(firstError)
            var repairMessages = baseMessages
            repairMessages.append(["role": "assistant", "content": firstRaw])
            repairMessages.append([
                "role": "user",
                "content": """
                上面的输出未能通过 JSON Schema 校验，错误如下：
                \(errorSummary)

                请严格修复字段名和类型，仅输出合法的 JSON 对象，不要包含其他文字。
                """,
            ])

            let repairedRaw = try await sendChatCompletion(
                config: config,
                messages: repairMessages,
                temperature: isReasoner ? nil : 0.1,
                forceJSONObject: false,
                timeoutSeconds: timeoutSeconds
            )

            do {
                return try decodeJSON(T.self, from: repairedRaw)
            } catch let secondError {
                throw AppError.jsonParsingFailed(Self.describeDecodeError(secondError))
            }
        }
    }

    // MARK: - Connection Test

    public func testConnection(
        config: ResolvedAIClientConfig,
        target: ConnectionTestTarget
    ) async -> ConnectionTestResult {
        let start = Date()
        do {
            let isReasoner = Self.isReasonerModel(config.model)
            let userContent: Any = target == .vision
                ? [["type": "text", "text": "请仅回复：OK"]]
                : "请仅回复：OK"
            let messages: [[String: Any]] = [
                ["role": "user", "content": userContent],
            ]
            _ = try await sendChatCompletion(
                config: config,
                messages: messages,
                temperature: isReasoner ? nil : 0.0,
                forceJSONObject: false,
                maxTokens: 16,
                timeoutSeconds: 20
            )
            let latencyMs = max(1, Int(Date().timeIntervalSince(start) * 1000))
            let targetLabel = target == .vision ? "看图模型" : "对话模型"
            return ConnectionTestResult(
                ok: true,
                latencyMs: latencyMs,
                model: config.model,
                message: "\(targetLabel)连接正常，耗时 \(latencyMs) ms。"
            )
        } catch let appError as AppError {
            let latencyMs = max(0, Int(Date().timeIntervalSince(start) * 1000))
            return ConnectionTestResult(
                ok: false,
                latencyMs: latencyMs,
                model: config.model,
                message: appError.localizedDescription,
                errorCode: Self.errorCode(for: appError)
            )
        } catch {
            let latencyMs = max(0, Int(Date().timeIntervalSince(start) * 1000))
            return ConnectionTestResult(
                ok: false,
                latencyMs: latencyMs,
                model: config.model,
                message: error.localizedDescription,
                errorCode: "unknown"
            )
        }
    }

    // MARK: - Low-level HTTP Transport

    private func sendChatCompletion(
        config: ResolvedAIClientConfig,
        messages: [[String: Any]],
        temperature: Double?,
        forceJSONObject: Bool,
        maxTokens: Int? = nil,
        timeoutSeconds: TimeInterval? = nil
    ) async throws -> String {
        let endpointURL = try Self.normalizeChatCompletionsURL(from: config.baseURL)
        var request = URLRequest(url: endpointURL)
        request.httpMethod = "POST"
        request.timeoutInterval = timeoutSeconds ?? defaultTimeoutSeconds
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(config.apiKey)", forHTTPHeaderField: "Authorization")

        var body: [String: Any] = [
            "model": config.model,
            "messages": messages,
            "stream": false,
        ]
        if let temperature {
            body["temperature"] = temperature
        }
        if forceJSONObject {
            body["response_format"] = ["type": "json_object"]
        }
        if let maxTokens {
            body["max_tokens"] = maxTokens
        }

        request.httpBody = try JSONSerialization.data(withJSONObject: body, options: [])

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let urlError as URLError {
            if urlError.code == .cancelled {
                throw AppError.cancelled
            }
            if urlError.code == .timedOut {
                throw AppError.aiTimeout("AI 响应超时，请稍后重试或缩短输入内容。")
            }
            throw AppError.aiNetworkError(urlError.localizedDescription)
        } catch is CancellationError {
            throw AppError.cancelled
        } catch {
            throw AppError.aiNetworkError(error.localizedDescription)
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw AppError.aiInvalidResponse("未收到有效的 HTTP 响应。")
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            throw Self.mapHTTPError(statusCode: httpResponse.statusCode, data: data)
        }

        guard let jsonObject = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let choices = jsonObject["choices"] as? [[String: Any]],
              let firstChoice = choices.first,
              let message = firstChoice["message"] as? [String: Any] else {
            throw AppError.aiInvalidResponse("AI 返回的数据结构不完整，请重试。")
        }

        if let text = message["content"] as? String {
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty {
                throw AppError.aiInvalidResponse("AI 返回了空内容，请再试一次。")
            }
            return trimmed
        }

        if let contentArray = message["content"] as? [[String: Any]] {
            let joined = contentArray.compactMap { part -> String? in
                guard (part["type"] as? String) == "text" else { return nil }
                return part["text"] as? String
            }.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if !joined.isEmpty {
                return joined
            }
        }

        throw AppError.aiInvalidResponse("AI 未返回可解析的文本内容。")
    }

    private func decodeJSON<T: Decodable>(_ type: T.Type, from raw: String) throws -> T {
        let extracted = Self.extractJSONObject(from: raw)
        guard let data = extracted.data(using: .utf8), !data.isEmpty else {
            throw AppError.jsonParsingFailed("AI 返回的 JSON 内容为空。")
        }
        let decoder = JSONDecoder()
        return try decoder.decode(type, from: data)
    }

    private static func mapHTTPError(statusCode: Int, data: Data) -> AppError {
        let serverMessage = extractErrorMessage(from: data)
        switch statusCode {
        case 401, 403:
            return .aiAuthFailed(
                serverMessage.isEmpty
                    ? "AI 钥匙验证失败，请检查 API Key 是否正确或已过期。"
                    : "AI 钥匙验证失败：\(serverMessage)"
            )
        case 404:
            return .aiModelNotFound(
                serverMessage.isEmpty
                    ? "接口路径或模型不存在，请检查 Base URL 与模型名称。"
                    : "接口或模型不可用：\(serverMessage)"
            )
        case 408, 504:
            return .aiTimeout(
                serverMessage.isEmpty ? "AI 服务响应超时，请稍后重试。" : serverMessage
            )
        case 429:
            return .aiRateLimited(
                serverMessage.isEmpty
                    ? "请求太频繁或额度已达上限，请稍后再试。"
                    : "请求受限：\(serverMessage)"
            )
        default:
            return .aiUpstreamError(statusCode: statusCode, message: serverMessage)
        }
    }

    private static func extractErrorMessage(from data: Data) -> String {
        guard !data.isEmpty else { return "" }
        if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            if let errorObj = json["error"] as? [String: Any],
               let msg = errorObj["message"] as? String {
                return msg.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            if let msg = json["message"] as? String {
                return msg.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            if let detail = json["detail"] as? String {
                return detail.trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        let text = String(data: data, encoding: .utf8)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return text.count > 200 ? String(text.prefix(200)) + "…" : text
    }

    private static func describeDecodeError(_ error: Error) -> String {
        if let decodingError = error as? DecodingError {
            switch decodingError {
            case .keyNotFound(let key, let ctx):
                let path = ctx.codingPath.map(\.stringValue).joined(separator: ".")
                return "缺少字段 \(path.isEmpty ? key.stringValue : "\(path).\(key.stringValue)")"
            case .typeMismatch(let expected, let ctx):
                let path = ctx.codingPath.map(\.stringValue).joined(separator: ".")
                return "字段 \(path) 类型不匹配，期望 \(expected)"
            case .valueNotFound(let expected, let ctx):
                let path = ctx.codingPath.map(\.stringValue).joined(separator: ".")
                return "字段 \(path) 值为空，期望 \(expected)"
            case .dataCorrupted(let ctx):
                return "JSON 格式损坏：\(ctx.debugDescription)"
            @unknown default:
                return decodingError.localizedDescription
            }
        }
        return error.localizedDescription
    }

    private static func errorCode(for error: AppError) -> String {
        switch error {
        case .aiNotConfigured: return "ai_not_configured"
        case .visionNotConfigured: return "vision_not_configured"
        case .aiAuthFailed: return "auth_failed"
        case .aiRateLimited: return "rate_limited"
        case .aiModelNotFound: return "model_not_found"
        case .aiNetworkError: return "network_error"
        case .aiTimeout: return "timeout"
        case .aiUpstreamError(let code, _): return code.map { "http_\($0)" } ?? "upstream_error"
        case .cancelled: return "cancelled"
        default: return "error"
        }
    }
}
