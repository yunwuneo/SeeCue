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
    /// 仅对应用已编码且确认无源图片元数据的 JPEG 启用直通。
    public static func makeJPEGDataURL(
        from imageData: Data,
        maxPixelSize: Int = defaultMaxPixelSize,
        quality: CGFloat = defaultJPEGQuality,
        skipReencodingIfAlreadyNormalized: Bool = false
    ) throws -> String {
        try validatePixelLimit(maxPixelSize)
        let source = try makeImageSource(from: imageData)
        if skipReencodingIfAlreadyNormalized,
           imageData.count <= maxEncodedBytes,
           CGImageSourceGetType(source) as String? == UTType.jpeg.identifier,
           CGImageSourceGetStatus(source) == .statusComplete,
           CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete,
           let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
           let width = properties[kCGImagePropertyPixelWidth] as? Int,
           let height = properties[kCGImagePropertyPixelHeight] as? Int,
           width > 0, height > 0, max(width, height) <= maxPixelSize,
           (properties[kCGImagePropertyOrientation] as? Int ?? 1) == 1 {
            return "data:image/jpeg;base64,\(imageData.base64EncodedString())"
        }

        var jpegData = try encodeResizedJPEG(from: source, maxPixelSize: maxPixelSize, quality: quality)
        if jpegData.count > maxEncodedBytes {
            jpegData = try encodeResizedJPEG(from: source, maxPixelSize: min(maxPixelSize, 1200), quality: 0.72)
        }
        guard jpegData.count <= maxEncodedBytes else {
            throw AppError.mediaError("单张图片体积过大，压缩后仍超过 6MB，请换一张截图。")
        }
        return "data:image/jpeg;base64,\(jpegData.base64EncodedString())"
    }

    /// 批量转换图片为 JPEG Data URL。
    public static func makeJPEGDataURLs(
        from images: [Data],
        maxPixelSize: Int = defaultMaxPixelSize,
        quality: CGFloat = defaultJPEGQuality,
        skipReencodingIfAlreadyNormalized: Bool = false
    ) throws -> [String] {
        try images.map { data in
            try makeJPEGDataURL(
                from: data, maxPixelSize: maxPixelSize, quality: quality,
                skipReencodingIfAlreadyNormalized: skipReencodingIfAlreadyNormalized
            )
        }
    }

    /// 使用 ImageIO 缩放图片并编码为 JPEG Data。
    public static func encodeResizedJPEG(
        from imageData: Data,
        maxPixelSize: Int = defaultMaxPixelSize,
        quality: CGFloat = defaultJPEGQuality
    ) throws -> Data {
        try validatePixelLimit(maxPixelSize)
        return try encodeResizedJPEG(from: makeImageSource(from: imageData), maxPixelSize: maxPixelSize, quality: quality)
    }

    /// 直接缩放并编码内存中的截屏，不经中间图片格式。
    public static func encodeCGImageToJPEG(_ cgImage: CGImage, maxPixelSize: Int, quality: CGFloat) throws -> Data {
        try validatePixelLimit(maxPixelSize)
        let longestSide = max(cgImage.width, cgImage.height)
        guard longestSide > maxPixelSize else { return try encodeJPEG(cgImage, quality: quality) }

        let scale = Double(maxPixelSize) / Double(longestSide)
        let width = max(1, Int((Double(cgImage.width) * scale).rounded()))
        let height = max(1, Int((Double(cgImage.height) * scale).rounded()))
        guard let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
        ) else {
            throw AppError.mediaError("无法创建图片缩放缓冲区。")
        }
        context.interpolationQuality = .high
        context.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
        guard let resized = context.makeImage() else {
            throw AppError.mediaError("无法缩放图片。")
        }
        return try encodeJPEG(resized, quality: quality)
    }

    private static func validatePixelLimit(_ maxPixelSize: Int) throws {
        guard maxPixelSize > 0 else {
            throw AppError.mediaError("图片最长边尺寸必须大于 0。")
        }
    }

    private static func makeImageSource(from imageData: Data) throws -> CGImageSource {
        guard !imageData.isEmpty else {
            throw AppError.mediaError("图片数据为空。")
        }

        let sourceOptions: [CFString: Any] = [
            kCGImageSourceShouldCache: false,
        ]
        guard let source = CGImageSourceCreateWithData(imageData as CFData, sourceOptions as CFDictionary) else {
            throw AppError.mediaError("无法识别的图片格式，请使用 JPEG / PNG / WebP / HEIC 图片。")
        }
        return source
    }

    private static func encodeResizedJPEG(from source: CGImageSource, maxPixelSize: Int, quality: CGFloat) throws -> Data {
        let thumbnailOptions: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
        ]

        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions as CFDictionary) else {
            throw AppError.mediaError("无法解码图片像素数据。")
        }
        return try encodeJPEG(cgImage, quality: quality)
    }

    private static func encodeJPEG(_ cgImage: CGImage, quality: CGFloat) throws -> Data {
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

// MARK: - Agent Tool Calling Types

public struct AgentLLMToolCall: Codable, Sendable, Hashable {
    public var id: String
    public var name: String
    public var argumentsJson: String

    public init(id: String, name: String, argumentsJson: String) {
        self.id = id
        self.name = name
        self.argumentsJson = argumentsJson
    }
}

public struct AgentLLMMessage: Sendable, Hashable {
    public enum Role: String, Sendable, Hashable {
        case system
        case user
        case assistant
        case tool
    }

    public var role: Role
    public var content: String?
    public var name: String?
    public var toolCallId: String?
    public var toolCalls: [AgentLLMToolCall]?
    public var reasoningContent: String?

    public init(
        role: Role,
        content: String? = nil,
        name: String? = nil,
        toolCallId: String? = nil,
        toolCalls: [AgentLLMToolCall]? = nil,
        reasoningContent: String? = nil
    ) {
        self.role = role
        self.content = content
        self.name = name
        self.toolCallId = toolCallId
        self.toolCalls = toolCalls
        self.reasoningContent = reasoningContent
    }
}

public struct AgentToolDefinition: Sendable {
    public var name: String
    public var description: String
    public var parameters: [String: AnyJSONValue]

    public init(
        name: String,
        description: String,
        parameters: [String: AnyJSONValue]
    ) {
        self.name = name
        self.description = description
        self.parameters = parameters
    }
}

public struct AgentChatCompletionResult: Sendable {
    public enum Mode: String, Sendable {
        case nativeTools = "native_tools"
        case jsonReact = "json_react"
    }

    public var mode: Mode
    public var content: String
    public var reasoningContent: String?
    public var toolCalls: [AgentLLMToolCall]
    public var rawAssistantMessage: AgentLLMMessage

    public init(
        mode: Mode,
        content: String,
        reasoningContent: String? = nil,
        toolCalls: [AgentLLMToolCall] = [],
        rawAssistantMessage: AgentLLMMessage
    ) {
        self.mode = mode
        self.content = content
        self.reasoningContent = reasoningContent
        self.toolCalls = toolCalls
        self.rawAssistantMessage = rawAssistantMessage
    }
}

// MARK: - OpenAI-Compatible Native URLSession Client

/// 基于 `URLSession(configuration: .ephemeral)` 的纯原生 OpenAI 兼容 API 客户端。
public final class OpenAICompatibleClient: Sendable {
    private static let reactFallbackTTLSeconds: TimeInterval = 10 * 60
    private static let fallbackCacheLock = NSLock()
    private static var jsonReActFallbackCache: [String: Date] = [:]

    private final class SameOriginRedirectGuard: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
        func urlSession(
            _ session: URLSession,
            task: URLSessionTask,
            willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest,
            completionHandler: @escaping (URLRequest?) -> Void
        ) {
            guard let originalURL = task.originalRequest?.url?.absoluteString,
                  let targetURL = request.url?.absoluteString,
                  let originalOrigin = LocalAIConfigStore.canonicalOrigin(for: originalURL),
                  let targetOrigin = LocalAIConfigStore.canonicalOrigin(for: targetURL),
                  originalOrigin == targetOrigin else {
                // 禁止跨域重定向，避免 API Key 或聊天截图被转发至未经用户授权的第三方域名
                completionHandler(nil)
                return
            }
            completionHandler(request)
        }
    }

    private let session: URLSession
    private let redirectGuard = SameOriginRedirectGuard()
    private let defaultTimeoutSeconds: TimeInterval
    private let consentAuthorizer: (@Sendable (AIRequestPurpose, String) async throws -> Void)?

    public init(
        timeoutSeconds: TimeInterval = 90,
        consentAuthorizer: (@Sendable (AIRequestPurpose, String) async throws -> Void)? = nil
    ) {
        self.defaultTimeoutSeconds = timeoutSeconds
        self.consentAuthorizer = consentAuthorizer
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = timeoutSeconds
        configuration.timeoutIntervalForResource = timeoutSeconds + 30
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        self.session = URLSession(configuration: configuration, delegate: redirectGuard, delegateQueue: nil)
    }

    deinit {
        session.finishTasksAndInvalidate()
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

    // MARK: - Agent Dual-Mode Tool Calling Completion

    /// 双模式 Agent 对话补全：优先 Native Tools，若上游不支持工具调用则自动降级为 JSON ReAct 并缓存 10 分钟。
    public func runAgentChatCompletion(
        config: ResolvedAIClientConfig,
        messages: [AgentLLMMessage],
        tools: [AgentToolDefinition] = [],
        temperature: Double = 0.4,
        forceJSONReAct: Bool = false,
        timeoutSeconds: TimeInterval? = 90
    ) async throws -> AgentChatCompletionResult {
        try Task.checkCancellation()

        let isReasoner = Self.isReasonerModel(config.model)
        let hasTools = !tools.isEmpty
        let allowedToolNames = Set(tools.map(\.name))

        let shouldUseJSONReAct = forceJSONReAct
            || (hasTools && Self.isReactFallbackCached(baseURL: config.baseURL, model: config.model))

        if shouldUseJSONReAct {
            return try await runJSONReActCompletion(
                config: config,
                messages: messages,
                tools: tools,
                allowedToolNames: allowedToolNames,
                isReasoner: isReasoner,
                temperature: temperature,
                timeoutSeconds: timeoutSeconds
            )
        }

        let nativeMessages = messages.map {
            Self.toOpenAIChatMessage($0)
        }
        var extraBody: [String: Any] = [:]
        if hasTools {
            extraBody["tools"] = tools.map { tool -> [String: Any] in
                [
                    "type": "function",
                    "function": [
                        "name": tool.name,
                        "description": tool.description,
                        "parameters": tool.parameters.mapValues { $0.toFoundationObject() },
                    ],
                ]
            }
        }

        let rawResponse: (message: [String: Any]?, statusCode: Int, rawData: Data)
        do {
            rawResponse = try await sendRawChatCompletion(
                config: config,
                messages: nativeMessages,
                temperature: isReasoner ? nil : temperature,
                forceJSONObject: false,
                extraBody: extraBody,
                timeoutSeconds: timeoutSeconds
            )
        } catch let appError as AppError {
            if appError == .cancelled || Task.isCancelled {
                throw AppError.cancelled
            }
            throw appError
        } catch is CancellationError {
            throw AppError.cancelled
        }

        if Task.isCancelled {
            throw AppError.cancelled
        }

        guard (200...299).contains(rawResponse.statusCode) else {
            if hasTools && Self.shouldFallbackToJSONReAct(statusCode: rawResponse.statusCode, bodyData: rawResponse.rawData) {
                Self.setReactFallbackCached(baseURL: config.baseURL, model: config.model)
                try Task.checkCancellation()
                return try await runJSONReActCompletion(
                    config: config,
                    messages: messages,
                    tools: tools,
                    allowedToolNames: allowedToolNames,
                    isReasoner: isReasoner,
                    temperature: temperature,
                    timeoutSeconds: timeoutSeconds
                )
            }
            throw Self.mapHTTPError(statusCode: rawResponse.statusCode, data: rawResponse.rawData)
        }

        guard let message = rawResponse.message else {
            throw AppError.aiInvalidResponse("AI 返回的数据结构不完整，请重试。")
        }

        let rawContent = Self.extractMessageTextContent(from: message)
        let reasoningContent = message["reasoning_content"] as? String
        let normalizedToolCalls = Self.parseNativeToolCalls(from: message)

        let rawAssistantMessage = AgentLLMMessage(
            role: .assistant,
            content: rawContent,
            toolCalls: normalizedToolCalls.isEmpty ? nil : normalizedToolCalls,
            reasoningContent: reasoningContent
        )

        return AgentChatCompletionResult(
            mode: .nativeTools,
            content: rawContent,
            reasoningContent: reasoningContent,
            toolCalls: normalizedToolCalls,
            rawAssistantMessage: rawAssistantMessage
        )
    }

    private func runJSONReActCompletion(
        config: ResolvedAIClientConfig,
        messages: [AgentLLMMessage],
        tools: [AgentToolDefinition],
        allowedToolNames: Set<String>,
        isReasoner: Bool,
        temperature: Double,
        timeoutSeconds: TimeInterval?
    ) async throws -> AgentChatCompletionResult {
        try Task.checkCancellation()
        let reactMessages = Self.buildJSONReActMessages(messages: messages, tools: tools)

        let rawResponse = try await sendRawChatCompletionWithParamFallback(
            config: config,
            messages: reactMessages,
            temperature: isReasoner ? nil : temperature,
            forceJSONObject: !isReasoner,
            timeoutSeconds: timeoutSeconds
        )

        if Task.isCancelled {
            throw AppError.cancelled
        }

        guard (200...299).contains(rawResponse.statusCode) else {
            throw Self.mapHTTPError(statusCode: rawResponse.statusCode, data: rawResponse.rawData)
        }

        guard let message = rawResponse.message else {
            throw AppError.aiInvalidResponse("AI 返回的数据结构不完整，请重试。")
        }

        let rawContent = Self.extractMessageTextContent(from: message)
        let reasoningContent = message["reasoning_content"] as? String
        let parsed = Self.parseJSONReActEnvelope(rawText: rawContent, allowedToolNames: allowedToolNames)

        let rawAssistantMessage = AgentLLMMessage(
            role: .assistant,
            content: parsed.content,
            toolCalls: parsed.toolCalls.isEmpty ? nil : parsed.toolCalls,
            reasoningContent: reasoningContent
        )

        return AgentChatCompletionResult(
            mode: .jsonReact,
            content: parsed.content,
            reasoningContent: reasoningContent,
            toolCalls: parsed.toolCalls,
            rawAssistantMessage: rawAssistantMessage
        )
    }

    /// 便捷多模态图片识读接口（返回纯文本或 JSON 字符串，支持任务取消）。
    public func inspectImagesWithVision(
        config: ResolvedAIClientConfig,
        imageDataURLs: [String],
        prompt: String,
        systemPrompt: String? = nil,
        timeoutSeconds: TimeInterval? = nil
    ) async throws -> String {
        try Task.checkCancellation()
        var contentParts: [[String: Any]] = [
            ["type": "text", "text": prompt],
        ]
        for dataURL in imageDataURLs {
            contentParts.append([
                "type": "image_url",
                "image_url": ["url": dataURL],
            ])
        }

        var messages: [[String: Any]] = []
        if let systemPrompt, !systemPrompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            messages.append(["role": "system", "content": systemPrompt])
        }
        messages.append(["role": "user", "content": contentParts])

        let isReasoner = Self.isReasonerModel(config.model)
        return try await sendChatCompletion(
            config: config,
            messages: messages,
            temperature: isReasoner ? nil : 0.2,
            forceJSONObject: false,
            timeoutSeconds: timeoutSeconds
        )
    }

    // MARK: - Connection Test

    public func testConnection(
        config: ResolvedAIClientConfig,
        target: ConnectionTestTarget
    ) async -> ConnectionTestResult {
        let start = Date()
        do {
            let userContent: Any = target == .vision
                ? [["type": "text", "text": "请仅回复：OK"]]
                : "请仅回复：OK"
            let messages: [[String: Any]] = [
                ["role": "user", "content": userContent],
            ]
            let raw = try await sendRawChatCompletion(
                config: config,
                messages: messages,
                temperature: nil,
                forceJSONObject: false,
                maxTokens: 64,
                timeoutSeconds: 20,
                purpose: .connectivityProbe
            )
            guard (200...299).contains(raw.statusCode) else {
                throw Self.mapHTTPError(statusCode: raw.statusCode, data: raw.rawData)
            }
            guard raw.message != nil else {
                throw AppError.aiInvalidResponse("AI 返回的数据结构不完整，请重试。")
            }
            let latencyMs = max(1, Int(Date().timeIntervalSince(start) * 1000))
            let targetLabel = target == .vision ? "看图模型" : "对话模型"
            let formattedSec = String(format: "%.1f", Double(latencyMs) / 1000.0)
            return ConnectionTestResult(
                ok: true,
                latencyMs: latencyMs,
                model: config.model,
                message: "\(targetLabel)连接正常，耗时 \(formattedSec) 秒。"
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

    /// 低层原始聊天补全传输：保留 HTTP 状态码与原始响应体，且允许 `tool_calls` 存在时 `content` 为 `null` 或 `""`。
    public func sendRawChatCompletion(
        config: ResolvedAIClientConfig,
        messages: [[String: Any]],
        temperature: Double?,
        forceJSONObject: Bool,
        maxTokens: Int? = nil,
        extraBody: [String: Any] = [:],
        timeoutSeconds: TimeInterval? = nil,
        purpose: AIRequestPurpose = .userContent
    ) async throws -> (message: [String: Any]?, statusCode: Int, rawData: Data) {
        try Task.checkCancellation()

        let endpointURL = try Self.normalizeChatCompletionsURL(from: config.baseURL)
        if let consentAuthorizer {
            guard let origin = LocalAIConfigStore.canonicalOrigin(for: endpointURL.absoluteString) else {
                throw AppError.invalidInput("AI 接口地址格式无效：\(config.baseURL)")
            }
            try await consentAuthorizer(purpose, origin)
        }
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
        for (key, value) in extraBody {
            body[key] = value
        }

        request.httpBody = try JSONSerialization.data(withJSONObject: body, options: [])

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let urlError as URLError {
            if urlError.code == .cancelled || Task.isCancelled {
                throw AppError.cancelled
            }
            if urlError.code == .timedOut {
                throw AppError.aiTimeout("AI 响应超时，请稍后重试或缩短输入内容。")
            }
            throw AppError.aiNetworkError(urlError.localizedDescription)
        } catch is CancellationError {
            throw AppError.cancelled
        } catch {
            if Task.isCancelled {
                throw AppError.cancelled
            }
            throw AppError.aiNetworkError(error.localizedDescription)
        }

        if Task.isCancelled {
            throw AppError.cancelled
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw AppError.aiInvalidResponse("未收到有效的 HTTP 响应。")
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            return (message: nil, statusCode: httpResponse.statusCode, rawData: data)
        }

        guard let jsonObject = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let choices = jsonObject["choices"] as? [[String: Any]],
              let firstChoice = choices.first,
              let message = firstChoice["message"] as? [String: Any] else {
            return (message: nil, statusCode: httpResponse.statusCode, rawData: data)
        }

        return (message: message, statusCode: httpResponse.statusCode, rawData: data)
    }

    private func sendRawChatCompletionWithParamFallback(
        config: ResolvedAIClientConfig,
        messages: [[String: Any]],
        temperature: Double?,
        forceJSONObject: Bool,
        maxTokens: Int? = nil,
        timeoutSeconds: TimeInterval? = nil
    ) async throws -> (message: [String: Any]?, statusCode: Int, rawData: Data) {
        var effectiveTemperature = temperature
        var effectiveForceJSON = forceJSONObject

        var raw = try await sendRawChatCompletion(
            config: config,
            messages: messages,
            temperature: effectiveTemperature,
            forceJSONObject: effectiveForceJSON,
            maxTokens: maxTokens,
            timeoutSeconds: timeoutSeconds
        )

        if raw.statusCode == 400 || raw.statusCode == 422 {
            let errText = Self.extractErrorMessage(from: raw.rawData).lowercased()
            let mentionsFormat = errText.contains("response_format") || errText.contains("json_object")
            let mentionsTemp = errText.contains("temperature")
            var shouldRetry = false
            if effectiveForceJSON && mentionsFormat {
                effectiveForceJSON = false
                shouldRetry = true
            }
            if effectiveTemperature != nil && mentionsTemp {
                effectiveTemperature = nil
                shouldRetry = true
            }
            if shouldRetry {
                raw = try await sendRawChatCompletion(
                    config: config,
                    messages: messages,
                    temperature: effectiveTemperature,
                    forceJSONObject: effectiveForceJSON,
                    maxTokens: maxTokens,
                    timeoutSeconds: timeoutSeconds
                )
            }
        }

        return raw
    }

    private func sendChatCompletion(
        config: ResolvedAIClientConfig,
        messages: [[String: Any]],
        temperature: Double?,
        forceJSONObject: Bool,
        maxTokens: Int? = nil,
        timeoutSeconds: TimeInterval? = nil
    ) async throws -> String {
        let raw = try await sendRawChatCompletionWithParamFallback(
            config: config,
            messages: messages,
            temperature: temperature,
            forceJSONObject: forceJSONObject,
            maxTokens: maxTokens,
            timeoutSeconds: timeoutSeconds
        )

        guard (200...299).contains(raw.statusCode) else {
            throw Self.mapHTTPError(statusCode: raw.statusCode, data: raw.rawData)
        }

        guard let message = raw.message else {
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

    // MARK: - ReAct Fallback Cache & Serialization Helpers

    private static func makeFallbackKey(baseURL: String, model: String) -> String {
        var trimmedBase = baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmedBase.hasSuffix("/") {
            trimmedBase.removeLast()
        }
        return "\(trimmedBase.lowercased())::\(model.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())"
    }

    private static func isReactFallbackCached(baseURL: String, model: String) -> Bool {
        let key = makeFallbackKey(baseURL: baseURL, model: model)
        let now = Date()
        fallbackCacheLock.lock()
        defer { fallbackCacheLock.unlock() }
        guard let expiresAt = jsonReActFallbackCache[key] else {
            return false
        }
        if now > expiresAt {
            jsonReActFallbackCache.removeValue(forKey: key)
            return false
        }
        return true
    }

    private static func setReactFallbackCached(baseURL: String, model: String) {
        let key = makeFallbackKey(baseURL: baseURL, model: model)
        let expiresAt = Date().addingTimeInterval(reactFallbackTTLSeconds)
        fallbackCacheLock.lock()
        jsonReActFallbackCache[key] = expiresAt
        fallbackCacheLock.unlock()
    }

    private static func shouldFallbackToJSONReAct(statusCode: Int, bodyData: Data) -> Bool {
        guard statusCode == 400 || statusCode == 404 || statusCode == 422 || statusCode == 501 else {
            return false
        }
        var errParts: [String] = []
        if let json = try? JSONSerialization.jsonObject(with: bodyData) as? [String: Any] {
            if let message = json["message"] as? String {
                errParts.append(message)
            }
            if let inner = json["error"] as? [String: Any] {
                if let msg = inner["message"] as? String { errParts.append(msg) }
                if let code = inner["code"] as? String { errParts.append(code) }
                if let type = inner["type"] as? String { errParts.append(type) }
            }
        }
        if errParts.isEmpty, let rawText = String(data: bodyData, encoding: .utf8) {
            errParts.append(rawText)
        }
        let combined = errParts.joined(separator: " ").lowercased()
        return combined.contains("tool")
            || combined.contains("function")
            || combined.contains("unsupported")
            || combined.contains("not support")
    }

    private static func randomCallId(prefix: String) -> String {
        let hex = UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
        return "\(prefix)_\(hex.prefix(16))"
    }

    private static func extractMessageTextContent(from message: [String: Any]) -> String {
        if let text = message["content"] as? String {
            return text
        }
        if let contentArray = message["content"] as? [[String: Any]] {
            return contentArray.compactMap { part -> String? in
                guard (part["type"] as? String) == "text" else { return nil }
                return part["text"] as? String
            }.joined(separator: "\n")
        }
        return ""
    }

    private static func parseNativeToolCalls(from message: [String: Any]) -> [AgentLLMToolCall] {
        guard let rawCalls = message["tool_calls"] as? [[String: Any]] else {
            return []
        }
        var out: [AgentLLMToolCall] = []
        out.reserveCapacity(rawCalls.count)
        for tc in rawCalls {
            guard (tc["type"] as? String) == "function",
                  let fn = tc["function"] as? [String: Any],
                  let name = (fn["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !name.isEmpty else {
                continue
            }
            let rawId = (tc["id"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let id = rawId.isEmpty ? randomCallId(prefix: "tcall") : rawId
            let argumentsJson: String
            if let strArgs = fn["arguments"] as? String {
                argumentsJson = strArgs.isEmpty ? "{}" : strArgs
            } else if let objArgs = fn["arguments"],
                      JSONSerialization.isValidJSONObject(objArgs),
                      let data = try? JSONSerialization.data(withJSONObject: objArgs, options: []),
                      let str = String(data: data, encoding: .utf8) {
                argumentsJson = str
            } else {
                argumentsJson = "{}"
            }
            out.append(AgentLLMToolCall(id: id, name: name, argumentsJson: argumentsJson))
        }
        return out
    }

    private static func toOpenAIChatMessage(
        _ msg: AgentLLMMessage
    ) -> [String: Any] {
        switch msg.role {
        case .system:
            return [
                "role": "system",
                "content": msg.content ?? "",
            ]
        case .user:
            return [
                "role": "user",
                "content": msg.content ?? "",
            ]
        case .tool:
            return [
                "role": "tool",
                "tool_call_id": msg.toolCallId ?? "unknown_call",
                "content": msg.content ?? "",
            ]
        case .assistant:
            var dict: [String: Any] = [
                "role": "assistant",
                "content": msg.content ?? "",
            ]
            if let toolCalls = msg.toolCalls, !toolCalls.isEmpty {
                dict["tool_calls"] = toolCalls.map { tc -> [String: Any] in
                    [
                        "id": tc.id,
                        "type": "function",
                        "function": [
                            "name": tc.name,
                            "arguments": tc.argumentsJson,
                        ],
                    ]
                }
                // 数据驱动：只要 assistant 含非空 reasoningContent 且处于 toolCalls 轮次，一律原样回传
                if let reasoning = msg.reasoningContent,
                   !reasoning.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    dict["reasoning_content"] = reasoning
                }
            }
            return dict
        }
    }

    private static func buildJSONReActToolSummary(_ tools: [AgentToolDefinition]) -> String {
        let specs: [[String: Any]] = tools.map { tool in
            [
                "name": tool.name,
                "description": tool.description,
                "parameters": tool.parameters.mapValues { $0.toFoundationObject() },
            ]
        }
        guard JSONSerialization.isValidJSONObject(specs),
              let data = try? JSONSerialization.data(withJSONObject: specs, options: []),
              let str = String(data: data, encoding: .utf8) else {
            return "[]"
        }
        return str
    }

    private static func buildJSONReActMessages(
        messages: [AgentLLMMessage],
        tools: [AgentToolDefinition]
    ) -> [[String: Any]] {
        let protocolNote: String
        if !tools.isEmpty {
            protocolNote = """


            【工具调用 JSON 协议（当前模型通道兼容模式）】
            如需调用工具，你必须只输出如下严格 JSON 对象，不要包含额外文字：
            {"type":"tool_calls","calls":[{"name":"工具名","arguments":{}}]}
            如无需调用工具、可以直接回答用户，你必须只输出如下严格 JSON 对象：
            {"type":"final","reply":"给用户的自然语言 Markdown 回复"}
            可用工具定义（JSON）：
            \(buildJSONReActToolSummary(tools))
            """
        } else {
            protocolNote = """


            【输出协议（当前模型通道兼容模式）】
            你必须只输出严格 JSON 对象：
            {"type":"final","reply":"给用户的自然语言 Markdown 回复"}
            """
        }

        var out: [[String: Any]] = []
        var injectedProtocol = false

        for msg in messages {
            if msg.role == .system {
                if !injectedProtocol {
                    out.append([
                        "role": "system",
                        "content": "\(msg.content ?? "")\(protocolNote)",
                    ])
                    injectedProtocol = true
                } else {
                    out.append([
                        "role": "system",
                        "content": msg.content ?? "",
                    ])
                }
                continue
            }

            if msg.role == .assistant, let toolCalls = msg.toolCalls, !toolCalls.isEmpty {
                let calls: [[String: Any]] = toolCalls.map { tc in
                    var parsedArgs: Any = [String: Any]()
                    if let data = (tc.argumentsJson.isEmpty ? "{}" : tc.argumentsJson).data(using: .utf8),
                       let obj = try? JSONSerialization.jsonObject(with: data) {
                        parsedArgs = obj
                    }
                    return [
                        "name": tc.name,
                        "arguments": parsedArgs,
                    ]
                }
                let envelope: [String: Any] = [
                    "type": "tool_calls",
                    "calls": calls,
                ]
                let serialized: String
                if let data = try? JSONSerialization.data(withJSONObject: envelope, options: []),
                   let str = String(data: data, encoding: .utf8) {
                    serialized = str
                } else {
                    serialized = #"{"type":"tool_calls","calls":[]}"#
                }
                out.append([
                    "role": "assistant",
                    "content": serialized,
                ])
                continue
            }

            if msg.role == .tool {
                out.append([
                    "role": "user",
                    "content": "[TOOL_RESULT name=\(msg.name ?? "unknown") call_id=\(msg.toolCallId ?? "")]\n\(msg.content ?? "")",
                ])
                continue
            }

            out.append([
                "role": msg.role.rawValue,
                "content": msg.content ?? "",
            ])
        }

        if !injectedProtocol {
            out.insert([
                "role": "system",
                "content": protocolNote.trimmingCharacters(in: .whitespacesAndNewlines),
            ], at: 0)
        }
        return out
    }

    private static func parseJSONReActEnvelope(
        rawText: String,
        allowedToolNames: Set<String>
    ) -> (content: String, toolCalls: [AgentLLMToolCall]) {
        let trimmed = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return (content: "", toolCalls: [])
        }

        let extracted = extractJSONObject(from: trimmed)
        guard let data = extracted.data(using: .utf8),
              let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            // Non-JSON prose fallback: show readable content instead of failing the turn
            return (content: trimmed, toolCalls: [])
        }

        if (parsed["type"] as? String) == "tool_calls",
           let calls = parsed["calls"] as? [Any] {
            var toolCalls: [AgentLLMToolCall] = []
            for item in calls {
                guard let call = item as? [String: Any],
                      let name = (call["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
                      !name.isEmpty,
                      allowedToolNames.contains(name) else {
                    continue
                }
                let argsJson: String
                if let str = call["arguments"] as? String {
                    argsJson = str
                } else if let obj = call["arguments"] as? [String: Any],
                          JSONSerialization.isValidJSONObject(obj),
                          let argData = try? JSONSerialization.data(withJSONObject: obj, options: []),
                          let argStr = String(data: argData, encoding: .utf8) {
                    argsJson = argStr
                } else {
                    argsJson = "{}"
                }
                toolCalls.append(
                    AgentLLMToolCall(
                        id: randomCallId(prefix: "rcall"),
                        name: name,
                        argumentsJson: argsJson
                    )
                )
            }
            if !toolCalls.isEmpty {
                return (content: "", toolCalls: toolCalls)
            }
        }

        if (parsed["type"] as? String) == "final",
           let reply = parsed["reply"] as? String {
            return (content: reply, toolCalls: [])
        }

        if let reply = parsed["reply"] as? String {
            return (content: reply, toolCalls: [])
        }

        return (content: trimmed, toolCalls: [])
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
                    ? "API Key 验证失败，请检查是否填写正确或已过期。"
                    : "API Key 验证失败：\(serverMessage)"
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
        case .privacyPolicyRequired: return "privacy_policy_required"
        case .aiConsentRequired: return "ai_consent_required"
        case .cancelled: return "cancelled"
        default: return "error"
        }
    }
}
