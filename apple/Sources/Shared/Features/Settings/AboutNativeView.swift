import SwiftUI

// MARK: - About & Privacy Native View

public struct AboutNativeView: View {
    public enum Tab: String, CaseIterable, Identifiable, Hashable, Sendable {
        case about = "关于 SeeCue"
        case privacy = "隐私声明"

        public var id: String { rawValue }
    }

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var activeTab: Tab

    public init(initialTab: Tab = .about) {
        self._activeTab = State(initialValue: initialTab)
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
                featureRow("iCloud 多设备同步与离线搬家", detail: "可选开启私人 iCloud 在你的 iPhone、iPad 与 Mac 间同步资料（图片可单独开关）；也能随时用 .seecue 数据包离线搬家，兼容导入旧版 .newmeet 数据包。")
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
                featureRow("你的私人 iCloud 空间（可选）", detail: "仅在你手动开启「iCloud 云同步」后，才会把资料同步到你自己的 Apple iCloud 私人空间；没有开发者云端服务器。")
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
                tldrRow("默认所有「问问」对话、图片、联系人、印象与聊天记录都只存在这台设备上；没有开发者云端账号与后台收集。")
                tldrRow("如果开启了 iCloud 云同步，资料也只存放在你自己的私人 Apple iCloud 空间里，图片可以单独关闭省空间。")
                tldrRow("API Key 和社交平台登录状态永远只留在当前设备，既不会打包进 .seecue 导出文件，也绝不会上传到 iCloud。")
            }
            .padding(14)
            .background(SeeCueColor.accentSoft, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(SeeCueColor.accentBorder, lineWidth: 1))

            privacySection(
                "1. 你的数据存在哪里",
                "SeeCue 没有注册登录体系，也没有开发者托管的云端数据库。默认情况下，联系人、「问问」对话、印象、聊天记录、图片、平台登录状态与 API Key 全部只保存在当前设备。若你在 Apple 设备上主动开启「iCloud 云同步」，联系人、印象、对话等资料（以及可选的图片）只会在你自己的私人 Apple iCloud 空间里流转，开发者看不到也碰不到。"
            )
            privacySection(
                "2. 什么时候会联网",
                "平时翻看档案和记录完全离线。只有当你在「问问」里发消息或图片，或者主动发起召唤军师、看图识别、读 TA 主页、测试连接时，才会把这一次需要的文字或截图，直接发往你自己填写的 AI 服务（默认使用 deepseek-flash）或对应平台；若你主动开启了「iCloud 云同步」，资料会在你自己的 Apple 设备和私人 iCloud 之间按需同步。"
            )
            privacySection(
                "3. 数据包与 API Key 安全",
                "导出的 .seecue 包不含 API Key 和社交平台登录状态；iCloud 云同步同样绝不会上传这两类敏感信息。修改主服务地址来源时不会沿用旧 API Key，看图服务地址不同时禁止混用主服务 API Key。"
            )
            privacySection(
                "4. 你的控制权",
                "你可以随时删除单段「问问」对话、单条印象、小事、经验或整位联系人；也可以在「设置 → 存储与更多」最底部使用「清除本地所有数据…」一次性清空本机资料（默认保留 API Key 与平台登录状态，可按需勾选清除；若已开启 iCloud 同步，仅清除本机数据并暂停本机同步，不影响云端）。在「问问」里删除联系人或覆盖说话风格之前，都会先请你亲手确认。"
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
