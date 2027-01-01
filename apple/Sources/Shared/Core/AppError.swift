import Foundation

/// 统一领域错误类型。所有面向用户的提示均为浅显中文，避免暴露底层实现细节。
public enum AppError: LocalizedError, Sendable, Equatable {
    // MARK: - 数据库与本地存储
    case databaseError(String)
    case recordNotFound(String)
    case fileSystemError(String)
    case mediaError(String)

    // MARK: - AI 配置与网络调用
    case aiNotConfigured(String)
    case visionNotConfigured(String)
    case aiAuthFailed(String)
    case aiRateLimited(String)
    case aiModelNotFound(String)
    case aiNetworkError(String)
    case aiTimeout(String)
    case aiUpstreamError(statusCode: Int?, message: String)
    case aiInvalidResponse(String)
    case jsonParsingFailed(String)

    // MARK: - 凭证与配置
    case secretStoreError(String)
    case invalidInput(String)
    case sandboxDraftMissing(parsedTranscript: String)

    // MARK: - 社交主页采集
    case socialInvalidURL(String)
    case socialLoginRequired(platform: SocialPlatform?, message: String)
    case socialCaptchaRequired(platform: SocialPlatform?, message: String)
    case socialCollectionFailed(String)
    case socialCancelled

    // MARK: - 备份与跨端迁移
    case backupCorrupted(String)
    case backupChecksumMismatch(String)
    case backupUnsupportedVersion(found: Int, supported: Int)
    case backupTooLarge(String)
    case backupExportFailed(String)
    case backupImportFailed(String)

    // MARK: - 随身参谋（Agent）
    case agentBusy(String)
    case agentConfirmationAlreadyResolved(status: String)
    case agentConfirmationExpired(String)
    case agentInvalidPayload(String)

    // MARK: - 合规与隐私授权
    case privacyPolicyRequired(requiredVersion: Int)
    case aiConsentRequired(
        reason: AIConsentMissingReason,
        missingOrigins: [String],
        endpoints: [AIConsentEndpointInfo]
    )

    // MARK: - 通用
    case cancelled
    case unknown(String)

    public var errorDescription: String? {
        switch self {
        case .databaseError(let detail):
            return detail.isEmpty ? "本地数据库操作失败，请稍后重试。" : "本地数据保存或读取失败：\(detail)"
        case .recordNotFound(let what):
            return what.isEmpty ? "找不到对应的记录，可能已被删除。" : "找不到对应的\(what)，可能已被删除。"
        case .fileSystemError(let detail):
            return detail.isEmpty ? "本地文件读写失败，请检查可用空间。" : "本地文件读写失败：\(detail)"
        case .mediaError(let detail):
            return detail.isEmpty ? "图片处理失败，请确认图片格式有效。" : "图片处理失败：\(detail)"

        case .aiNotConfigured(let detail):
            return detail.isEmpty ? "还没有配置 API Key，请先前往「设置 → AI 连接」填写。" : detail
        case .visionNotConfigured(let detail):
            return detail.isEmpty ? "当前未开启看图能力，请在「设置 → AI 连接」中配置支持图片的模型。" : detail
        case .aiAuthFailed(let detail):
            return detail.isEmpty ? "API Key 验证失败，请检查是否填写正确或已过期。" : detail
        case .aiRateLimited(let detail):
            return detail.isEmpty ? "请求太频繁或额度已达上限，请稍后再试。" : detail
        case .aiModelNotFound(let detail):
            return detail.isEmpty ? "所选模型不可用，请检查模型名称是否正确。" : detail
        case .aiNetworkError(let detail):
            return detail.isEmpty ? "网络连接失败，请检查当前网络和接口地址。" : "网络连接失败：\(detail)"
        case .aiTimeout(let detail):
            return detail.isEmpty ? "AI 响应超时，请稍后重试或缩短输入内容。" : detail
        case .aiUpstreamError(let statusCode, let message):
            if let statusCode {
                return message.isEmpty
                    ? "AI 服务暂时异常（状态码 \(statusCode)），请稍后重试。"
                    : "AI 服务返回异常（\(statusCode)）：\(message)"
            }
            return message.isEmpty ? "AI 服务暂时异常，请稍后重试。" : "AI 服务返回异常：\(message)"
        case .aiInvalidResponse(let detail):
            return detail.isEmpty ? "AI 返回的内容不完整，请再试一次。" : detail
        case .jsonParsingFailed(let detail):
            return detail.isEmpty ? "AI 返回的结果格式有误，已自动重试仍未成功，请再试一次。" : "AI 结果解析失败：\(detail)"

        case .secretStoreError(let detail):
            return detail.isEmpty ? "安全保存 API Key 失败，请重试。" : "安全保存 API Key 失败：\(detail)"
        case .invalidInput(let detail):
            return detail.isEmpty ? "输入内容不符合要求，请检查后重试。" : detail
        case .sandboxDraftMissing:
            return "截图里没看到输入框中正在写的草稿，请直接输入你想发的话，我马上帮你排雷。"

        case .socialInvalidURL(let detail):
            return detail.isEmpty ? "没有识别出有效的社交主页链接，请粘贴完整链接或分享口令。" : detail
        case .socialLoginRequired(let platform, let message):
            if !message.isEmpty { return message }
            let name = platform?.displayName ?? "对应平台"
            return "需要先登录\(name)账号，才能继续读取主页内容。"
        case .socialCaptchaRequired(let platform, let message):
            if !message.isEmpty { return message }
            let name = platform?.displayName ?? "对应平台"
            return "\(name)触发了安全验证，请在打开的页面中手动完成验证后继续。"
        case .socialCollectionFailed(let detail):
            return detail.isEmpty ? "社交主页采集失败，请稍后重试。" : "社交主页采集失败：\(detail)"
        case .socialCancelled:
            return "已取消本次采集。"

        case .backupCorrupted(let detail):
            return detail.isEmpty ? "备份文件已损坏或不是有效的 SeeCue 备份包。" : "备份文件无法读取：\(detail)"
        case .backupChecksumMismatch(let detail):
            return detail.isEmpty ? "备份文件校验未通过，文件可能在传输过程中损坏。" : "备份文件校验未通过：\(detail)"
        case .backupUnsupportedVersion(let found, let supported):
            return "此备份包版本较新（v\(found)），当前应用仅支持 v\(supported) 及以下版本，请先更新应用后再导入。"
        case .backupTooLarge(let detail):
            return detail.isEmpty ? "备份文件超出允许大小限制。" : detail
        case .backupExportFailed(let detail):
            return detail.isEmpty ? "导出备份失败，请检查存储空间后重试。" : "导出备份失败：\(detail)"
        case .backupImportFailed(let detail):
            return detail.isEmpty ? "恢复备份失败，原数据已保留未改动。" : "恢复备份失败：\(detail)"

        case .agentBusy(let detail):
            return detail.isEmpty ? "当前对话正在生成回复，请等待完成或先点击停止。" : detail
        case .agentConfirmationAlreadyResolved(let status):
            return "该确认卡片已处理（状态：\(status)），不能重复执行。"
        case .agentConfirmationExpired(let detail):
            return detail.isEmpty ? "确认卡片已过期，请重新发起请求。" : detail
        case .agentInvalidPayload(let detail):
            return detail.isEmpty ? "操作数据校验失败，请重新发起请求。" : detail

        case .privacyPolicyRequired:
            return "请先阅读并同意《隐私政策》与《用户须知》，再继续使用该功能。"
        case .aiConsentRequired(let reason, _, _):
            switch reason {
            case .neverGranted:
                return "使用 AI 分析前，需要你先同意将当前内容发送至你配置的 AI 服务。"
            case .versionOutdated:
                return "AI 数据发送说明已更新，请重新确认后再继续使用。"
            case .newOrigin:
                return "检测到新的 AI 服务地址，请先确认是否同意将当前内容发送至该地址。"
            case .revoked:
                return "你已撤回 AI 数据发送授权，如需继续使用请重新同意。"
            }

        case .cancelled:
            return "操作已取消。"
        case .unknown(let detail):
            return detail.isEmpty ? "发生未知错误，请重试。" : detail
        }
    }

    public var isRetryable: Bool {
        switch self {
        case .aiRateLimited, .aiNetworkError, .aiTimeout, .aiInvalidResponse, .jsonParsingFailed:
            return true
        case .aiUpstreamError(let code, _):
            guard let code else { return true }
            return code == 408 || code == 429 || (500...599).contains(code)
        default:
            return false
        }
    }

    public var isConfigurationIssue: Bool {
        switch self {
        case .aiNotConfigured, .visionNotConfigured, .aiAuthFailed, .aiModelNotFound:
            return true
        default:
            return false
        }
    }

    public var isComplianceCancelledOrRequired: Bool {
        switch self {
        case .cancelled, .privacyPolicyRequired, .aiConsentRequired:
            return true
        default:
            return false
        }
    }
}
