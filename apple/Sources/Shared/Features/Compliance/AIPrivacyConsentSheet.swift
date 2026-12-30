import SwiftUI

/// 向 AI 服务商发送用户内容前的单独同意弹窗（按服务地址分别确认）。
public struct AIPrivacyConsentSheet: View {
    @Bindable var store: AppStore
    public let context: AIConsentPromptContext
    @State private var isSubmitting = false

    public init(store: AppStore, context: AIConsentPromptContext) {
        self.store = store
        self.context = context
    }

    private struct DisplayEndpointRow: Identifiable {
        let id: String
        let roleLabel: String?
        let providerLabel: String
        let host: String
        let isOfficial: Bool
        let isNewEndpoint: Bool
        let hasThirdPartyRisk: Bool
    }

    private var titleText: String {
        context.reason == .newOrigin ? "确认发送至新 AI 服务" : "确认发送内容至 AI 服务"
    }

    private var leadNoticeText: String {
        switch context.reason {
        case .newOrigin:
            return "检测到你配置了新的 AI 服务地址。即将把本次内容直接发送至该提供方，不经过 SeeCue 服务器。"
        case .revoked:
            return "你此前撤回了授权。重新确认后，本次内容才会直接发送至你设置的 AI 提供商，不经过 SeeCue 服务器。"
        case .versionOutdated:
            return "AI 数据发送说明已更新。即将把本次内容直接发送至你设置的 AI 提供商，不经过 SeeCue 服务器。"
        case .neverGranted:
            return "即将把本次内容直接发送至你设置的 AI 提供商，不经过 SeeCue 服务器。"
        }
    }

    private var displayRows: [DisplayEndpointRow] {
        let missingSet = Set(context.missingOrigins.map { normalizedKey($0) })
        let hasMultipleEndpoints = context.endpoints.count > 1

        var rows: [DisplayEndpointRow] = []
        for endpoint in context.endpoints {
            let host = Self.extractHost(from: endpoint.origin)
            let isMissing = context.reason == .newOrigin && missingSet.contains(normalizedKey(endpoint.origin))
            let roleLabel: String? = {
                if hasMultipleEndpoints {
                    if endpoint.roles.contains(.chat) && endpoint.roles.contains(.vision) {
                        return "文字与图片接口"
                    }
                    if endpoint.roles.contains(.vision) {
                        return "图片识别接口"
                    }
                    return "文字分析接口"
                }
                return nil
            }()
            rows.append(
                DisplayEndpointRow(
                    id: endpoint.origin,
                    roleLabel: roleLabel,
                    providerLabel: endpoint.providerLabel,
                    host: host,
                    isOfficial: endpoint.isDefaultOfficial,
                    isNewEndpoint: isMissing,
                    hasThirdPartyRisk: !endpoint.isDefaultOfficial || endpoint.crossBorderRisk
                )
            )
        }
        return rows
    }

    private var showsThirdPartyWarning: Bool {
        context.endpoints.contains { !$0.isDefaultOfficial || $0.crossBorderRisk }
    }

    private var originsToGrant: [String] {
        var origins: [String] = []
        for item in context.endpoints.map(\.origin) + context.missingOrigins {
            let trimmed = item.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty && !origins.contains(trimmed) {
                origins.append(trimmed)
            }
        }
        return origins
    }

    public var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        // 告知句
                        Text(leadNoticeText)
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fgSecondary)
                            .lineSpacing(3)
                            .fixedSize(horizontal: false, vertical: true)

                        // 数据接收方明细区
                        VStack(alignment: .leading, spacing: 0) {
                            Text("数据接收方")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .padding(.vertical, 10)

                            HairlineDivider()

                            ForEach(Array(displayRows.enumerated()), id: \.element.id) { idx, row in
                                if idx > 0 {
                                    HairlineDivider()
                                }
                                endpointRow(row)
                            }

                            if showsThirdPartyWarning {
                                HairlineDivider()
                                HStack(alignment: .top, spacing: 7) {
                                    Image(systemName: "info.circle")
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.warning)
                                        .padding(.top, 1)
                                    Text("包含你自定义的第三方接口，请自行确认该服务商的隐私条款与合规要求（如涉及境外接口，数据将直接出境）。")
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.warning)
                                        .lineSpacing(2)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                                .padding(.vertical, 10)
                            }
                        }
                        .padding(.horizontal, 14)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                        )

                        // 本次会发送的数据
                        VStack(alignment: .leading, spacing: 0) {
                            Text("本次会发送的数据")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .padding(.vertical, 10)

                            HairlineDivider()
                            dataScopeRow(symbol: "text.bubble", text: "本次提问与聊天内容")
                            HairlineDivider()
                            dataScopeRow(symbol: "person.text.rectangle", text: "关联联系人印象与自我风格")
                            HairlineDivider()
                            dataScopeRow(symbol: "photo", text: "你主动附带的截图或图片")
                        }
                        .padding(.horizontal, 14)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(SeeCueColor.line, lineWidth: 1)
                        )

                        // 权利与边界弱提示
                        Text("数据由所选 AI 服务商按其隐私政策处理；可随时在「设置 → 存储与更多 → 隐私与授权」撤回。请避免发送身份证号、密码、银行卡号等高度敏感信息。")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .lineSpacing(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(20)
                }

                HairlineDivider()

                // 底部按钮：次要「取消」+ 唯一 Primary CTA「知悉并同意发送」
                HStack(spacing: 12) {
                    Button {
                        guard !isSubmitting else { return }
                        store.resolveAIConsentPrompt(granted: false)
                    } label: {
                        Text("取消")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SeeCueColor.fgSecondary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                    }
                    .buttonStyle(.glass)
                    .disabled(isSubmitting)

                    Button {
                        guard !isSubmitting else { return }
                        isSubmitting = true
                        let targets = originsToGrant
                        Task {
                            await store.grantAIConsent(origins: targets)
                            isSubmitting = false
                        }
                    } label: {
                        if isSubmitting {
                            ProgressView()
                                .controlSize(.small)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        } else {
                            Text("知悉并同意发送")
                                .font(.subheadline.weight(.semibold))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(isSubmitting)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 14)
                .background(SeeCueColor.canvas)
            }
            .background(SeeCueColor.canvas)
            .navigationTitle(titleText)
            .inlineNavigationTitle()
        }
        #if os(macOS)
        .frame(width: 450, height: showsThirdPartyWarning ? 560 : 510)
        #endif
    }

    private func endpointRow(_ row: DisplayEndpointRow) -> some View {
        HStack(alignment: .center, spacing: 10) {
            Image(systemName: "globe")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(SeeCueColor.accent)
                .frame(width: 20)

            VStack(alignment: .leading, spacing: 2) {
                if let roleLabel = row.roleLabel {
                    Text(roleLabel)
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
                Text("\(row.providerLabel) · \(row.host)")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }

            Spacer(minLength: 6)

            if row.isNewEndpoint {
                Text("新接口")
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(SeeCueColor.warning)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(SeeCueColor.warningSoft, in: Capsule())
            } else {
                Text(row.isOfficial ? "官方" : "自定义")
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(row.isOfficial ? SeeCueColor.success : SeeCueColor.fgMuted)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(row.isOfficial ? SeeCueColor.successSoft : SeeCueColor.surface2, in: Capsule())
            }
        }
        .padding(.vertical, 10)
    }

    private func dataScopeRow(symbol: String, text: String) -> some View {
        HStack(spacing: 10) {
            Image(systemName: symbol)
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(SeeCueColor.fgMuted)
                .frame(width: 20)
            Text(text)
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgSecondary)
            Spacer(minLength: 0)
        }
        .padding(.vertical, 9)
    }

    private func normalizedKey(_ raw: String) -> String {
        LocalAIConfigStore.canonicalOrigin(for: raw) ?? raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    static func extractHost(from rawURL: String) -> String {
        let trimmed = rawURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let components = URLComponents(string: trimmed), let host = components.host, !host.isEmpty else {
            return trimmed
        }
        if let port = components.port {
            return "\(host):\(port)"
        }
        return host
    }
}
