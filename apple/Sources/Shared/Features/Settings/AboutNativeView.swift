import SwiftUI

// MARK: - About & Privacy Native View

public struct AboutNativeView: View {
    public enum Tab: String, CaseIterable, Identifiable, Hashable, Sendable {
        case about = "关于 SeeCue"
        case privacy = "隐私声明"

        public var id: String { rawValue }
    }

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dismiss) private var dismiss
    @State private var activeTab: Tab

    public init(initialTab: Tab = .about) {
        self._activeTab = State(initialValue: initialTab)
    }

    public var body: some View {
        VStack(spacing: 0) {
            Picker("页面切换", selection: $activeTab.animation(.snappy(duration: 0.22))) {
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
                Group {
                    if activeTab == .about {
                        aboutContent
                    } else {
                        privacyContent
                    }
                }
                .padding(16)
                .transition(SeeCueMotion.swapTransition(reduceMotion))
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
                        Text("v0.1.0")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SeeCueColor.accentFg)
                            .monospacedDigit()
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(SeeCueColor.accentSoft, in: Capsule())
                    }
                    Text("读懂 TA，顺口回——本地私密的聊天读心与耳返提词工具")
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.fgMuted)
                }
            }

            VStack(alignment: .leading, spacing: 10) {
                Text("核心能力")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                featureRow("问问 SeeCue，像发消息一样办完事", detail: "直接说需求、贴聊天截图或发主页链接，建议和卡片会送到对话里；删除或覆盖风格这类重要改动，会先请你点确认。")
                featureRow("闪回提词，贴过来就能回", detail: "在「提词」粘贴文字或截图，几秒看懂潜台词并拿到 3 档回复。")
                featureRow("TA 的档案抽屉", detail: "分清「待验证猜想」与「已实锤印象」，统一收纳记忆与提词记录。")
                featureRow("三种实战场景", detail: "帮我回 / 发前看看 / 聊后复盘，贴合聊天前中后的真实节奏。")
                featureRow("离线跨端备份", detail: "通过 .seecue 数据包搬家，兼容导入旧版 .newmeet 数据包。")
            }
            .padding(14)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))

            VStack(alignment: .leading, spacing: 10) {
                Text("本机存储位置")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                featureRow("本地记录库", detail: "存放「问问」对话、说话习惯、联系人档案、印象、聊天记录与提词记录。")
                featureRow("本地图片目录", detail: "存放你在「问问」里发过的图片、主动粘贴的截图与精选图片，只放在应用私有目录里。")
                featureRow("系统钥匙串", detail: "AI 钥匙加密保存于本机钥匙串，绝不随备份导出。")
            }
            .padding(14)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
        }
    }

    private var privacyContent: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "hand.raised.fill")
                        .foregroundStyle(SeeCueColor.accent)
                    Text("3 句话省流版")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fg)
                }
                tldrRow("「问问」对话和发过的图片、联系人、印象与聊天记录，只存在你自己的设备上，没有云端账号与后台收集。")
                tldrRow("导出的 .seecue 数据包会带上「问问」对话和私密资料，请妥善保管；AI 钥匙绝不会被打包导出。")
                tldrRow("平台登录状态仅留在本机；运行记录默认隐藏，绝不上传至任何第三方服务器。")
            }
            .padding(14)
            .background(SeeCueColor.accentSoft, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(SeeCueColor.accentBorder, lineWidth: 1))

            privacySection(
                "1. 你的数据存在哪里",
                "SeeCue 是纯本地自用工具，没有注册登录体系，也没有开发者托管的云端数据库。联系人、「问问」对话、印象、聊天记录、图片、平台登录状态与 AI 钥匙全部保存在当前设备本地。"
            )
            privacySection(
                "2. 什么时候会联网",
                "平时翻看档案和记录完全离线。只有当你在「问问」里发消息或图片，或者主动发起提词、看图识别、读 TA 主页、测试连接时，才会把这一次需要的文字或截图，直接发往你自己填写的 AI 服务或对应平台。"
            )
            privacySection(
                "3. 数据包与钥匙安全",
                "导出的 .seecue 包不含 AI 钥匙和登录会话。修改主服务地址来源时不会沿用旧钥匙，看图服务地址不同时禁止混用主钥匙。"
            )
            privacySection(
                "4. 你的控制权",
                "你可以随时删除单段「问问」对话、单条印象、小事、经验或整位联系人；在「问问」里删除联系人或覆盖说话风格之前，都会先请你亲手确认。卸载应用或删除本地数据目录就能彻底清空。"
            )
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

    private func tldrRow(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: "checkmark.circle.fill")
                .font(.caption)
                .foregroundStyle(SeeCueColor.accent)
                .padding(.top, 2)
            Text(text)
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fg)
        }
    }

    private func privacySection(_ title: String, _ body: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(SeeCueColor.fg)
            Text(body)
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgSecondary)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
    }
}
