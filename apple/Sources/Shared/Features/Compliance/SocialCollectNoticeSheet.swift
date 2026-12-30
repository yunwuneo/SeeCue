import SwiftUI

/// 首次使用「读 TA 主页」前的极简合规提示弹窗。
public struct SocialCollectNoticeSheet: View {
    @Bindable var store: AppStore
    @State private var isSubmitting = false

    public init(store: AppStore) {
        self.store = store
    }

    public var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        Text("开始前，请确认以下 3 点使用边界：")
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fgSecondary)

                        VStack(spacing: 0) {
                            noticeRow(
                                symbol: "person.badge.shield.checkmark",
                                title: "仅限个人合理使用",
                                detail: "只查看公开或你合法可见的主页内容，请尊重他人隐私。"
                            )
                            HairlineDivider()
                            noticeRow(
                                symbol: "checklist.checked",
                                title: "遵守对应平台规范",
                                detail: "应用不会帮你绕过登录墙或安全验证，需要验证时请你亲手完成。"
                            )
                            HairlineDivider()
                            noticeRow(
                                symbol: "lock.shield",
                                title: "登录态仅留本机隔离空间",
                                detail: "登录信息与读取结果仅存于本机隔离网页空间，不上传云端，也不会随备份导出。"
                            )
                        }
                        .padding(.horizontal, 14)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(SeeCueColor.line, lineWidth: 1)
                        )
                    }
                    .padding(20)
                }

                HairlineDivider()

                HStack(spacing: 12) {
                    Button {
                        guard !isSubmitting else { return }
                        store.resolveSocialCollectNotice(accepted: false)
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
                        Task {
                            await store.acceptSocialCollectNotice()
                            isSubmitting = false
                        }
                    } label: {
                        if isSubmitting {
                            ProgressView()
                                .controlSize(.small)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        } else {
                            Text("知悉并开始读取")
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
            .navigationTitle("读取社交主页须知")
            .inlineNavigationTitle()
        }
        #if os(macOS)
        .frame(width: 420, height: 390)
        #endif
    }

    private func noticeRow(symbol: String, title: String, detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: symbol)
                .font(.system(size: 15, weight: .medium))
                .foregroundStyle(SeeCueColor.accent)
                .frame(width: 22, height: 22)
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
        .padding(.vertical, 12)
    }
}

/// 离线浏览态顶部极简提示条（当用户暂不同意隐私声明时常驻）。
public struct OfflineBrowseBanner: View {
    public let onConfirmTap: () -> Void

    public init(onConfirmTap: @escaping () -> Void) {
        self.onConfirmTap = onConfirmTap
    }

    public var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: "info.circle")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.accent)

                Text("当前为仅离线浏览模式，同意隐私声明后可使用记录与 AI 功能")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .lineLimit(2)

                Spacer(minLength: 6)

                Button("去确认") {
                    onConfirmTap()
                }
                .font(.caption.weight(.semibold))
                .foregroundStyle(SeeCueColor.accentFg)
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(SeeCueColor.surface)

            HairlineDivider()
        }
    }
}
