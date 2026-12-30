import SwiftUI

// MARK: - About & Privacy Native View

public struct AboutNativeView: View {
    public enum Tab: String, CaseIterable, Identifiable, Hashable, Sendable {
        case about = "关于 SeeCue"
        case privacy = "隐私政策"
        case terms = "须知与清单"

        public var id: String { rawValue }
    }

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var activeTab: Tab
    private let onOpenPrivacySettings: (() -> Void)?

    public init(initialTab: Tab = .about, onOpenPrivacySettings: (() -> Void)? = nil) {
        self._activeTab = State(initialValue: initialTab)
        self.onOpenPrivacySettings = onOpenPrivacySettings
    }

    public var body: some View {
        VStack(spacing: 0) {
            Picker("页面切换", selection: $activeTab.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22))) {
                ForEach(Tab.allCases) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, 10)

            HairlineDivider()

            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Group {
                        switch activeTab {
                        case .about:
                            aboutContent
                        case .privacy:
                            CompliancePrivacyBody(showsUpdatedDateFooter: onOpenPrivacySettings == nil)
                        case .terms:
                            ComplianceTermsBody(showsUpdatedDateFooter: onOpenPrivacySettings == nil)
                        }
                    }
                    .transition(SeeCueMotion.swapTransition(reduceMotion))

                    if let onOpenPrivacySettings {
                        HairlineDivider()
                            .padding(.top, 4)
                        HStack {
                            Text("更新日期：\(ComplianceContent.updatedDate)")
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(SeeCueColor.fgSubtle)
                            Spacer()
                            Button {
                                onOpenPrivacySettings()
                            } label: {
                                HStack(spacing: 4) {
                                    Text("管理隐私与授权")
                                    Image(systemName: "arrow.right")
                                        .font(.system(size: 10, weight: .semibold))
                                }
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SeeCueColor.accentFg)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(16)
            }
        }
        .background(SeeCueColor.canvas)
        .navigationTitle("关于与隐私")
        .inlineNavigationTitle()
    }

    private var aboutContent: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 14) {
                SeeCueCatHeadView(mood: .idle, size: 54)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text("SeeCue")
                            .font(.title2.weight(.bold))
                            .foregroundStyle(SeeCueColor.fg)
                        CopyableVersionBadge()
                    }
                    Text("读懂 TA，顺口回——本地私密的聊天参谋与关系备忘")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.fgMuted)
                }
            }

            VStack(alignment: .leading, spacing: 10) {
                Text("核心能力")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                featureRow("问问 SeeCue，像发消息一样办完事", detail: "直接说需求、贴聊天截图或发主页链接，建议和卡片会送到对话里；删除或覆盖风格这类重要改动，会先请你点确认。")
                featureRow("召唤军师，贴过来就能回", detail: "在「军师」粘贴文字或截图，几秒看懂潜台词并拿到 3 档回复。")
                featureRow("TA 的档案抽屉", detail: "分清「待验证」与「已确认」印象，统一收纳记忆与军师记录。")
                featureRow("三种实战场景", detail: "帮我回 / 发前看看 / 聊后复盘，贴合聊天前中后的真实节奏。")
                featureRow("iCloud 多设备同步与离线搬家", detail: "个人 iCloud 同步默认关闭，可按需开启在你的 iPhone、iPad 与 Mac 间同步资料（图片可单独开关）；也能随时用 .seecue 数据包离线搬家，兼容导入旧版 .newmeet 数据包。")
            }
            .padding(14)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))

            VStack(alignment: .leading, spacing: 10) {
                Text("本机存储位置")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                featureRow("本地记录库", detail: "存放「问问」对话、说话习惯、联系人档案、印象、聊天记录与军师记录。")
                featureRow("本地图片目录", detail: "存放你在「问问」里发过的图片、主动粘贴的截图与精选图片，只放在应用私有目录里。")
                featureRow("系统钥匙串", detail: "API Key 加密保存于本机系统钥匙串，绝不随备份导出，也不会上传到 iCloud。")
                featureRow("平台登录状态", detail: "抖音、小红书、微博的登录状态仅保存在本机独立网页空间里，不会随备份导出，也不会上传到 iCloud。")
                featureRow("你的私人 iCloud 空间（默认关闭）", detail: "仅在你手动开启「iCloud 云同步」后，才会把资料同步到你自己的 Apple iCloud 私人空间；没有开发者云端服务器。")
            }
            .padding(14)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
        }
    }

    private func featureRow(_ title: String, detail: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(SeeCueColor.fg)
            Text(detail)
                .font(.caption)
                .foregroundStyle(SeeCueColor.fgMuted)
        }
    }
}

