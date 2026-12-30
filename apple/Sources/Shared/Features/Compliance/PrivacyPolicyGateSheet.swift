import SwiftUI

/// 首次启动或撤回后重新确认的《隐私政策》轻闸门弹窗。
public struct PrivacyPolicyGateSheet: View {
    @Bindable var store: AppStore
    @State private var isSubmitting = false

    public init(store: AppStore) {
        self.store = store
    }

    public var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        // 品牌轻头
                        VStack(spacing: 10) {
                            SeeCueCatHeadView(mood: .idle, size: 52)
                            Text("欢迎使用 SeeCue")
                                .font(.title2.weight(.bold))
                                .foregroundStyle(SeeCueColor.fg)
                            Text("开始前，花 10 秒确认你的数据如何保存与使用")
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.top, 10)
                        .padding(.bottom, 4)

                        // 3 条摘要（HairlineDivider 分割）
                        VStack(spacing: 0) {
                            summaryRow(
                                symbol: "internaldrive",
                                title: "数据默认只存这台设备",
                                detail: "对话、联系人、印象与截图默认仅留本机，无开发者云端账号；个人 iCloud 同步默认关闭，可按需开启。"
                            )
                            HairlineDivider()
                            summaryRow(
                                symbol: "hand.raised",
                                title: "调用 AI 前会再次请你确认",
                                detail: "只有你主动使用 AI 并单独同意后，当次内容才会直发你自己配置的 AI 服务商，不经由 SeeCue 服务器。"
                            )
                            HairlineDivider()
                            summaryRow(
                                symbol: "slider.horizontal.3",
                                title: "随时导出、撤回或彻底清空",
                                detail: "你可随时在设置里撤回 AI 授权、导出 .seecue 离线备份，或一键清除本机全部数据。"
                            )
                        }
                        .padding(.horizontal, 14)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(SeeCueColor.line, lineWidth: 1)
                        )

                        // 完整条款查阅行（Push 进入，支持右滑返回）
                        VStack(spacing: 0) {
                            NavigationLink {
                                CompliancePolicyDetailView(mode: .privacy)
                            } label: {
                                docLinkRow(title: "阅读完整《隐私政策》", subtitle: "更新于 \(ComplianceContent.updatedDate)")
                            }
                            .buttonStyle(.plain)

                            HairlineDivider()

                            NavigationLink {
                                CompliancePolicyDetailView(mode: .terms)
                            } label: {
                                docLinkRow(title: "阅读《用户使用须知》与清单", subtitle: "个人信息收集与外部服务说明")
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 14)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(SeeCueColor.line, lineWidth: 1)
                        )

                        Text("本应用面向 18 周岁及以上成年人个人自用；未满 18 周岁须在监护人同意与指导下使用。")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .lineSpacing(2)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                            .padding(.horizontal, 4)
                    }
                    .padding(20)
                }

                HairlineDivider()

                // 底部双按钮：次要「暂不同意」+ 唯一 Primary CTA「同意并进入」
                HStack(spacing: 12) {
                    Button {
                        guard !isSubmitting else { return }
                        isSubmitting = true
                        Task {
                            await store.declinePrivacyPolicy()
                            isSubmitting = false
                        }
                    } label: {
                        Text("暂不同意")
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
                        Task {
                            await store.acceptPrivacyPolicy()
                            isSubmitting = false
                        }
                    } label: {
                        if isSubmitting {
                            ProgressView()
                                .controlSize(.small)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        } else {
                            Text("同意并进入")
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
            .inlineNavigationTitle()
            #if os(iOS)
            .toolbar(.hidden, for: .navigationBar)
            #endif
        }
        #if os(macOS)
        .interactiveDismissDisabled(true)
        .frame(width: 440, height: 590)
        #endif
    }

    private func summaryRow(symbol: String, title: String, detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: symbol)
                .font(.system(size: 16, weight: .medium))
                .foregroundStyle(SeeCueColor.accent)
                .frame(width: 24, height: 24)
                .padding(.top, 1)

            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fg)
                Text(detail)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 13)
    }

    private func docLinkRow(title: String, subtitle: String) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                Text(subtitle)
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            Spacer(minLength: 8)
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .padding(.vertical, 12)
        .contentShape(Rectangle())
    }
}

/// 供 `PrivacyPolicyGateSheet` Push 查阅的完整隐私政策 / 用户须知子页面。
struct CompliancePolicyDetailView: View {
    enum Mode {
        case privacy
        case terms
    }

    let mode: Mode

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                switch mode {
                case .privacy:
                    CompliancePrivacyBody()
                case .terms:
                    ComplianceTermsBody()
                }
            }
            .padding(16)
        }
        .background(SeeCueColor.canvas)
        .navigationTitle(mode == .privacy ? "隐私政策" : "须知与清单")
        .inlineNavigationTitle()
    }
}

/// 可复用的《隐私政策》正文（`AboutNativeView` 与 `PrivacyPolicyGateSheet` 共享）。
struct CompliancePrivacyBody: View {
    var showsUpdatedDateFooter: Bool = true

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            // 3 句话看懂
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "hand.raised.fill")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.accent)
                    Text("3 句话看懂")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fg)
                }

                ForEach(ComplianceContent.privacyTLDR, id: \.self) { line in
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.accent)
                            .padding(.top, 2)
                        Text(line)
                            .font(.footnote)
                            .foregroundStyle(SeeCueColor.fg)
                            .lineSpacing(2)
                    }
                }
            }
            .padding(14)
            .background(SeeCueColor.accentSoft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(SeeCueColor.accentBorder, lineWidth: 1)
            )

            // 6 小节
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(ComplianceContent.privacySections.enumerated()), id: \.element.id) { idx, section in
                    if idx > 0 {
                        HairlineDivider()
                            .padding(.vertical, 12)
                    }
                    VStack(alignment: .leading, spacing: 6) {
                        Text(section.title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(SeeCueColor.fg)

                        ForEach(section.paragraphs, id: \.self) { para in
                            Text(para)
                                .font(.footnote)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .lineSpacing(2)
                        }

                        if !section.bullets.isEmpty {
                            VStack(alignment: .leading, spacing: 5) {
                                ForEach(section.bullets, id: \.self) { bullet in
                                    HStack(alignment: .top, spacing: 6) {
                                        Text("·")
                                            .font(.footnote.weight(.bold))
                                            .foregroundStyle(SeeCueColor.fgSubtle)
                                        Text(bullet)
                                            .font(.caption)
                                            .foregroundStyle(SeeCueColor.fgMuted)
                                            .lineSpacing(2)
                                    }
                                }
                            }
                            .padding(.top, 2)
                        }
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
            )

            if showsUpdatedDateFooter {
                Text("更新日期：\(ComplianceContent.updatedDate)")
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.top, 2)
            }
        }
    }
}

/// 可复用的《用户使用须知》《个人信息收集清单》《外部服务数据共享清单》正文。
struct ComplianceTermsBody: View {
    var showsUpdatedDateFooter: Bool = true

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            // 用户使用须知（4 条）
            VStack(alignment: .leading, spacing: 0) {
                Text("用户使用须知")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .padding(.bottom, 10)

                ForEach(Array(ComplianceContent.userNoticeItems.enumerated()), id: \.element.id) { idx, item in
                    if idx > 0 {
                        HairlineDivider()
                            .padding(.vertical, 10)
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        Text(item.title)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SeeCueColor.fg)
                        Text(item.detail)
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .lineSpacing(2)
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
            )

            // 个人信息收集清单
            VStack(alignment: .leading, spacing: 0) {
                Text("个人信息收集清单")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .padding(.bottom, 6)

                Text(ComplianceContent.developerCollectedSummary)
                    .font(.caption.weight(.medium).monospacedDigit())
                    .foregroundStyle(SeeCueColor.accentFg)
                    .padding(.bottom, 10)

                ForEach(Array(ComplianceContent.localProcessingItems.enumerated()), id: \.element.id) { idx, row in
                    if idx > 0 {
                        HairlineDivider()
                            .padding(.vertical, 9)
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        Text(row.title)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SeeCueColor.fg)
                        Text("保存位置：\(row.location)")
                            .font(.caption2)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                        Text("用途：\(row.purpose)")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
            )

            // 外部服务数据共享清单
            VStack(alignment: .leading, spacing: 0) {
                Text("外部服务数据共享清单")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .padding(.bottom, 6)

                Text(ComplianceContent.externalSharingSummary)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .padding(.bottom, 10)

                ForEach(Array(ComplianceContent.externalSharingItems.enumerated()), id: \.element.id) { idx, row in
                    if idx > 0 {
                        HairlineDivider()
                            .padding(.vertical, 9)
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        Text(row.service)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SeeCueColor.fg)
                        Text("可能涉及内容：\(row.scope)")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                        Text("触发方式：\(row.trigger)")
                            .font(.caption2)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
            )

            if showsUpdatedDateFooter {
                Text("更新日期：\(ComplianceContent.updatedDate)")
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.top, 2)
            }
        }
    }
}
