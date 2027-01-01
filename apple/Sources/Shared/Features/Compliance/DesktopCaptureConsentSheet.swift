import SwiftUI

public struct DesktopCaptureConsentSheet: View {
    let store: AppStore
    let readOnly: Bool

    @Environment(\.dismiss) private var dismiss
    @State private var hasAcknowledged = false
    @State private var isSubmitting = false

    public init(store: AppStore, readOnly: Bool = false) {
        self.store = store
        self.readOnly = readOnly
    }

    public var body: some View {
        VStack(spacing: 0) {
            Text("桌面浮窗截屏须知")
                .font(.title3.weight(.semibold))
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.top, 14)
                .accessibilityAddTraits(.isHeader)

            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    warningCard

                    VStack(spacing: 0) {
                        noticeRow(
                            symbol: "camera.viewfinder",
                            title: "仅在你主动触发时拍一次",
                            detail: "点击黑猫、菜单栏「截屏召唤」、按 ⌥⇧C 或点「重截」时只拍一次。桌宠不会在后台录屏或定时截屏。"
                        )
                        HairlineDivider()
                        noticeRow(
                            symbol: "memorychip",
                            title: "只暂留内存，不落盘保存",
                            detail: "截图只在本次查看期间暂留内存，不写入硬盘、相册或备份。结束查看、撤回授权或退出应用后即释放。"
                        )
                        HairlineDivider()
                        noticeRow(
                            symbol: "paperplane",
                            title: "点选模式后才发往你配置的 AI",
                            detail: "截屏本身不会上传。点选「帮我回」「发前看看」或「事后复盘」并完成 AI 发送授权后，截图才会发往你配置的看图服务。"
                        )
                        HairlineDivider()
                        noticeRow(
                            symbol: "hand.raised",
                            title: "随时可一键撤回授权",
                            detail: "在「设置 → 存储与更多 → 隐私与授权」撤回截屏授权，或在系统「隐私与安全性 → 录屏与系统录音」关闭系统权限。"
                        )
                    }
                    .padding(.horizontal, 14)
                    .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12))
                    .overlay {
                        RoundedRectangle(cornerRadius: 12).strokeBorder(SeeCueColor.line, lineWidth: 1)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 14)
            }

            HairlineDivider()
            footer
        }
        .foregroundStyle(SeeCueColor.fg)
        .background(SeeCueColor.canvas)
        #if os(macOS)
        .frame(width: 480, height: readOnly ? 490 : 550)
        #endif
    }

    private var warningCard: some View {
        noticeRow(
            symbol: "exclamationmark.triangle",
            title: "截屏会拍下当前整块屏幕，而不只是聊天窗口",
            detail: "密码、验证码、银行财务页面、工作机密或他人隐私内容也可能一并进入画面。请确认当前屏幕内容安全后再召唤桌宠。",
            tint: SeeCueColor.warning
        )
        .padding(.horizontal, 14)
        .background(SeeCueColor.warningSoft, in: RoundedRectangle(cornerRadius: 12))
        .overlay {
            RoundedRectangle(cornerRadius: 12).strokeBorder(SeeCueColor.warningBorder, lineWidth: 1)
        }
    }

    private var footer: some View {
        VStack(alignment: .leading, spacing: 12) {
            if readOnly {
                Button("知道了") { dismiss() }
                    .buttonStyle(.glassProminent)
                    .frame(maxWidth: .infinity, alignment: .trailing)
            } else {
                Toggle(isOn: $hasAcknowledged) {
                    Text("我已了解会截取当前整块屏幕，并确认仅在核对桌面内容后主动触发")
                        .font(.subheadline)
                        .fixedSize(horizontal: false, vertical: true)
                }
                #if os(macOS)
                .toggleStyle(.checkbox)
                #endif
                .disabled(isSubmitting)

                HStack(spacing: 12) {
                    Button("暂不开启") { store.resolveDesktopCaptureConsent(accepted: false) }
                        .buttonStyle(.glass)
                        .disabled(isSubmitting)
                    Spacer(minLength: 0)
                    Button("知悉并开启截屏") {
                        guard hasAcknowledged, !isSubmitting else { return }
                        isSubmitting = true
                        Task {
                            await store.acceptDesktopCaptureConsent()
                            isSubmitting = false
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!hasAcknowledged || isSubmitting)
                }
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
        .background(SeeCueColor.canvas)
    }

    private func noticeRow(symbol: String, title: String, detail: String, tint: Color = SeeCueColor.accent) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: symbol)
                .foregroundStyle(tint)
                .frame(width: 22, height: 22)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                Text(detail)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 10)
    }
}
