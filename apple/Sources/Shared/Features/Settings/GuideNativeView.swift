import SwiftUI

// MARK: - Native User Guide View

public struct GuideNativeView: View {
    @Bindable var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    struct GuideSectionItem: Identifiable {
        let id: String
        let group: String
        let title: String
        let summary: String
        let diagram: DiagramKind?
        let diagramCaption: String?
        let steps: [(String, String)]
        let tips: [String]
    }

    enum DiagramKind {
        case askLoop
        case quickLoop
        case workbenchModes
        case profileEvolution
        case memoryLoop
        case privacyBoundary
    }

    private let sections: [GuideSectionItem] = [
        GuideSectionItem(
            id: "ask-seecue",
            group: "开始使用",
            title: "打开就能聊，有事直接「问问 SeeCue」",
            summary: "不知道先点哪，或者想一次把事办完，就像给朋友发消息一样直接说。它会参考你存过的联系人档案、记忆和说话风格，把建议和结果卡片送到对话里。",
            diagram: .askLoop,
            diagramCaption: "说一句或贴张图 → 它翻你的档案想办法 → 结果卡片和直达入口出现在对话里。",
            steps: [
                ("像发消息一样说", "打开 SeeCue 默认就在「问问」（iPhone 底栏第一个，Mac 左侧栏最上面）。直接说「小林说周末约饭，我怎么回」，也可以贴聊天截图（一次最多 4 张）或发 TA 的主页链接。"),
                ("结果直接变成卡片", "回复建议、发前看看、聊后复盘、读主页的进度都会以卡片出现在对话里。点气泡就能复制，点卡片底部就能跳到 TA 的档案。"),
                ("重要改动先问你", "删除联系人、覆盖你的说话风格这类改动，会先出现一张确认卡片，15 分钟内由你亲手点「确认」才会执行，过期就自动作废。"),
            ],
            tips: [
                "默认情况下，聊过的内容和发过的图片只存在这台设备上。点左上角的时钟按钮可以翻历史对话，左滑可以置顶或删除。",
                "Mac 上按 ⌘N 开新对话，⌘⇧H 翻历史对话，正在回复时按 Esc 可以停下来。",
            ]
        ),
        GuideSectionItem(
            id: "quick-start",
            group: "开始使用",
            title: "只想快点回？用「召唤军师」",
            summary: "在「军师」（Mac 左侧栏「召唤军师」）贴一段聊天，读懂 TA 的潜台词，拿到贴合你口吻的回复；常聊的人顺手存进档案，越聊越懂你们。",
            diagram: .quickLoop,
            diagramCaption: "贴图或贴字 → 读懂潜台词 → 3 档顺口回 → 想长期记再存进档案。",
            steps: [
                ("召唤军师：贴进来就能回", "在「军师」页直接粘贴文字或截图，几秒钟看懂 TA 的潜台词和语气温度，并拿到 3 档可以直接发的回复。"),
                ("不满意？当场「再改改这组回复」", "觉得太书面或太长，点结果下方的「再自然点 / 再短点 / 委婉点 / 主动点」，或者直接打字提要求；长按某句气泡还能选「按这档再改改」。点标题旁的「‹ 1 / 2 ›」可以随时切回旧版本，最多保留 10 版。"),
                ("想长期跟进或继续深聊", "点「存给 TA」会把整组微调版本一并收进联系人档案；如果 TA 又发了新消息，点右下角「TA 又回了」续贴下一句；想比较哪档更好或推演对方后续反应，点「带去问问 SeeCue」接着聊。"),
                ("补一下「我的」说话风格", "写几句你平时的聊天习惯，或者贴几段原话，建议就会越来越像你自己。"),
            ],
            tips: ["默认情况下，所有聊天记录、截图和笔记都只留在你自己的设备里，没有开发者云端账号。"]
        ),
        GuideSectionItem(
            id: "self-style",
            group: "开始使用",
            title: "教会它你的说话方式",
            summary: "打开「我的」页面，可直接填社交主页或贴截图一键整理，也能 30 秒点选标签快速定下说话习惯。",
            diagram: nil,
            diagramCaption: nil,
            steps: [
                ("填社交主页或贴截图自动学", "贴入小红书 / 微博 / 抖音主页或几张聊天截图，自动挑出你的生活兴趣、口头禅和句长节奏，勾选后再合入。"),
                ("30 秒点选标签快速定口吻", "点选发消息长短、表情浓度、说话底色、常用口头禅与不想说的雷区，30 秒就能生效。"),
                ("按需展开文字细调与原话示例", "想调得更细时再点开「展开文字细调」，或者记几句觉得聊得自然的高光原话，建议就会越来越像你自己。"),
            ],
            tips: ["私聊很随性、动态偏文艺也没关系，回复会优先贴合你的私聊习惯。"]
        ),
        GuideSectionItem(
            id: "workbench",
            group: "日常用法",
            title: "先看概览，再进三种聊天场景",
            summary: "点进联系人会先看到 TA 的概览页：阶段、重点印象、避坑提醒和最近军师记录都在眼前；点「帮我回」「发前看看」或「聊后复盘」就进入对应场景，每次都是清爽的空白输入区。",
            diagram: .workbenchModes,
            diagramCaption: "先看 TA 的概览 → 收到消息选帮我回，怕发错选发前看看，聊完想复盘选聊后复盘。",
            steps: [
                ("帮我回", "贴 TA 刚发的话，看清潜台词与情绪温度，给你 3 档不同分寸的回复建议。拿到结果后还能在下方「再改改这组回复」原地微调、用「‹ 1 / 2 ›」对比版本，点「带去问问 SeeCue」继续深聊，或等对方回复后点右下角「TA 又回了」接下一轮。"),
                ("发前看看", "发前先看看 TA 可能的反应，提前标出容易冷场或踩雷的点。想换个说法直接点右下角「换个草稿」。"),
                ("聊后复盘", "回看这段聊天，理清变冷的原因，记住以后用得上的经验。想继续分析新一段点右下角「再贴一段」。"),
                ("回看旧记录与开新一次", "想翻旧建议，点概览页的「军师记录」就能直达，同一组微调过的回复会折叠成一行并标出「共几版」；在结果页点右上角「新一次」，立刻切回空白输入区。"),
            ],
            tips: [
                "截图尽量保留完整上下几句，对语气的判断会稳很多。",
                "Mac 上按 ⌘[ 可以从场景工作台退回联系人概览，再点一次左侧当前联系人也能回到概览。",
            ] + GuideNativeView.desktopPetTips
        ),
        GuideSectionItem(
            id: "contact-profile",
            group: "日常用法",
            title: "「TA 的档案」一站管全",
            summary: "在联系人概览页或任意聊天场景右上角，点开「TA 的档案」就能统一管理「印象」「记忆」和「军师记录」，Mac 上也可以按 ⌘] 随时开关。",
            diagram: .profileEvolution,
            diagramCaption: "读 TA 主页得来的只是「待验证」，核对后由你标为「已确认」或「已停用」。",
            steps: [
                ("左滑右滑快核对", "印象列表中右滑「确认」、左滑「停用」或删除，单手就能整理。"),
                ("资料改动一点即达", "在概览页点阶段胶囊可直接切换关系阶段，点目标或备注即可打开编辑框。"),
                ("提前登录社交平台", "在「设置 → 读 TA 主页」可以分别登录抖音、小红书和微博，登录后读主页更顺畅；状态仅留在本机，随时可清除。"),
            ],
            tips: ["发现明显的误判，果断标成「已停用」或删掉，后面的建议反而更准。"]
        ),
        GuideSectionItem(
            id: "memory",
            group: "日常用法",
            title: "记忆与越聊越懂",
            summary: "导入刚聊完的天，自动整理避坑经验、记住的小事和新印象变化提醒。",
            diagram: .memoryLoop,
            diagramCaption: "导入聊天 → 自动整理经验与小事 → 让下次建议更准。",
            steps: [
                ("导入记录并预览气泡", "认反了你和 TA，点「互换双方」即可立刻纠正。"),
                ("变化先提醒再确认", "有新旧冲突时绝不擅自改乱档案，等你确认后才会更新。"),
            ],
            tips: ["记住的小事支持本机全文搜索，想开话题随手一查。"]
        ),
        GuideSectionItem(
            id: "privacy",
            group: "设置与隐私",
            title: "隐私确认、AI 授权与清空数据",
            summary: "默认所有记录只留在当前设备，默认使用 deepseek-flash（文字与看图合一）。在 Apple 设备间可按需开启私人 iCloud 同步（默认关闭），换平台也能导出 .seecue 数据包离线搬家（兼容旧版 .newmeet 包）。",
            diagram: .privacyBoundary,
            diagramCaption: "只有你单独同意后，当次内容才会直发你配置的 AI 服务；平时翻看完全离线。",
            steps: [
                ("首次隐私确认与离线浏览", "首次打开 SeeCue 时会先请你确认《隐私政策》与数据保存方式。如果暂不同意，也能先以「仅离线浏览模式」查看说明，之后随时点顶部「去确认」重新开启。"),
                ("AI 发送前单独确认与换接口再确认", "第一次发起提问、军师分析、看图或主页整理前，会弹窗列明本次接收数据的服务商域名与发送内容范围，等你亲手同意后再直发。如果在设置里更换了新的 AI 接口地址（文字或看图），会再次请你确认，绝不静默沿用旧授权。"),
                ("随时撤回授权", "你可以随时在「设置 → 存储与更多 → 隐私与授权」一键撤回 AI 数据发送授权或撤回隐私声明同意。撤回不会删除你的 API Key 与本地记录。"),
                ("AI 生成仅供参考", "所有回复建议、潜台词判断、复盘与主页印象均由 AI 生成，仅供灵感参考，不构成心理、医疗或法律建议。请避免发送身份证号、银行卡号、密码等高度敏感信息。"),
                ("Apple 设备间同步与离线搬家", "在「设置 → 数据与备份」开启个人「iCloud 云同步」后，联系人、印象和对话会自动合并（合并前自动留底备份，图片可单独开关）。换到其他平台时可手动导出 .seecue 数据包，导入前也会自动留底。API Key 与社交平台登录状态永远只留本机，绝不上传或导出。"),
                ("从其他 AI 导入记忆", "在「设置 → 数据与备份 → 从其他 AI 导入记忆」，把提示词复制发给 ChatGPT、Claude、Gemini 或豆包，再把对方的回复整段粘贴回来。勾选确认后，只会帮你补全空白项、追加新联系人或新记忆，不会覆盖你已有的设置。按提示词格式回复时在本机直接整理，不消耗额度。"),
                ("随时清空本机数据", "在「设置 → 存储与更多」最底部可选择「清除本地所有数据…」，默认保留 API Key 与平台登录状态，可按需勾选清除；若开启了 iCloud 同步，仅暂停本机同步，不影响云端。如需清理云端数据，可在系统「设置 → Apple 账户 → iCloud → 管理储存空间」中操作。"),
            ],
            tips: [
                "导出的 .seecue 文件含私密聊天记录，请妥善离线保管。",
                "停止 iCloud 云同步不会删除这台设备上的任何联系人、对话或图片。",
            ]
        ),
    ]

    private static var desktopPetTips: [String] {
        #if os(macOS)
        [
            "打开聊天后点桌面小猫、菜单栏的「截屏召唤」，或按 ⌥⇧C。首次截屏前须阅读并勾选确认《桌面浮窗截屏须知》，再允许系统录屏权限。桌宠会截取当前整块屏幕，你也可以直接粘贴截图。",
            "桌宠截屏仅暂留内存。核对画面后，选择联系人或不绑定具体联系人，再点「帮我回」「发前看看」或「事后复盘」。截图会在完成 AI 发送授权后才发往你配置的看图服务。可在「设置 → 存储与更多 → 隐私与授权」随时一键撤回桌面截屏授权。",
            "点回复气泡就能复制。还可以用同一张截图「换个模式」，或点「存给 TA」「在主窗口打开」。分析时收起浮层，再点桌宠就能接着看。",
        ]
        #else
        []
        #endif
    }

    public init(store: AppStore) {
        self.store = store
    }

    public var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 20) {
                    ForEach(sections) { section in
                        VStack(alignment: .leading, spacing: 10) {
                            Text(section.group)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(SeeCueColor.accent)
                            Text(section.title)
                                .font(.title3.weight(.semibold))
                                .foregroundStyle(SeeCueColor.fg)
                            Text(section.summary)
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fgSecondary)

                            if let diagram = section.diagram {
                                GuideVectorDiagram(kind: diagram)
                                if let caption = section.diagramCaption {
                                    Text(caption)
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.fgSubtle)
                                }
                            }

                            VStack(alignment: .leading, spacing: 8) {
                                ForEach(Array(section.steps.enumerated()), id: \.offset) { idx, step in
                                    HStack(alignment: .top, spacing: 10) {
                                        Text("\(idx + 1)")
                                            .font(.caption2.weight(.bold))
                                            .foregroundStyle(SeeCueColor.onAccent)
                                            .monospacedDigit()
                                            .frame(width: 18, height: 18)
                                            .background(SeeCueColor.accent, in: Circle())
                                            .padding(.top, 2)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(step.0)
                                                .font(.subheadline.weight(.medium))
                                                .foregroundStyle(SeeCueColor.fg)
                                            Text(step.1)
                                                .font(.footnote)
                                                .foregroundStyle(SeeCueColor.fgMuted)
                                        }
                                    }
                                }
                            }

                            ForEach(section.tips, id: \.self) { tip in
                                HStack(alignment: .top, spacing: 6) {
                                    Image(systemName: "lightbulb")
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.warning)
                                        .padding(.top, 2)
                                    Text(tip)
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.fgMuted)
                                }
                            }
                        }
                        .padding(16)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .strokeBorder(SeeCueColor.line, lineWidth: 1)
                        )
                        .id(section.id)
                    }

                    Button {
                        store.showOnboardingSheet = true
                    } label: {
                        Label("重看新手引导", systemImage: "sparkles")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.glass)
                }
                .padding(16)
            }
            .background(SeeCueColor.canvas)
            .navigationTitle("使用文档")
            .inlineNavigationTitle()
            .onAppear {
                scrollToTarget(proxy: proxy)
            }
            .onChange(of: store.activeGuideSection) { _, _ in
                scrollToTarget(proxy: proxy)
            }
        }
    }

    private func scrollToTarget(proxy: ScrollViewProxy) {
        guard let target = store.activeGuideSection, !target.isEmpty else { return }
        store.activeGuideSection = nil
        guard sections.contains(where: { $0.id == target }) else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
            if reduceMotion {
                proxy.scrollTo(target, anchor: .top)
            } else {
                withAnimation(.easeInOut(duration: 0.25)) {
                    proxy.scrollTo(target, anchor: .top)
                }
            }
        }
    }
}

private struct GuideVectorDiagram: View {
    let kind: GuideNativeView.DiagramKind

    var body: some View {
        HStack(spacing: 6) {
            switch kind {
            case .askLoop:
                node("说或贴图", icon: "text.bubble")
                arrow
                node("翻档案", icon: "person.text.rectangle")
                arrow
                node("卡片 / 直达", icon: "rectangle.stack")
            case .quickLoop:
                node("贴图 / 字", icon: "doc.on.clipboard")
                arrow
                node("读潜台词", icon: "ear")
                arrow
                node("3 档回复", icon: "bubble.left.and.text.bubble.right")
            case .workbenchModes:
                VStack(spacing: 6) {
                    #if os(macOS)
                    HStack(spacing: 6) {
                        node("联系人概览", icon: "person.text.rectangle")
                        node("桌宠首次截屏先确认", icon: "camera.viewfinder")
                    }
                    .frame(maxWidth: 320)
                    #else
                    node("联系人概览", icon: "person.text.rectangle")
                        .frame(maxWidth: 160)
                    #endif
                    Image(systemName: "chevron.down")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                    HStack(spacing: 6) {
                        node("帮我回", icon: "arrowshape.turn.up.left")
                        node("发前看看", icon: "eye")
                        node("聊后复盘", icon: "clock.arrow.trianglehead.counterclockwise.rotate.90")
                    }
                }
            case .profileEvolution:
                node("待验证", icon: "questionmark.circle", isDashed: true)
                arrow
                node("聊天核对", icon: "bubble.left.and.bubble.right")
                arrow
                node("确认 / 停用", icon: "checkmark.circle.fill")
            case .memoryLoop:
                node("导入聊天", icon: "tray.and.arrow.down")
                arrow
                node("经验 / 小事", icon: "heart.text.square")
                arrow
                node("建议更准", icon: "sparkles")
            case .privacyBoundary:
                node("默认本机存储", icon: "lock.shield")
                arrow
                node("主动请求", icon: "arrow.up.right")
                arrow
                node("AI / 私人 iCloud", icon: "icloud")
            }
        }
        .padding(.vertical, 10)
        .padding(.horizontal, 8)
        .frame(maxWidth: .infinity)
        .background(SeeCueColor.surface2, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func node(_ title: String, icon: String, isDashed: Bool = false) -> some View {
        VStack(spacing: 4) {
            Image(systemName: icon)
                .font(.footnote.weight(.medium))
                .foregroundStyle(SeeCueColor.accent)
            Text(title)
                .font(.caption2.weight(.medium))
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .padding(.horizontal, 4)
        .background(SeeCueColor.canvas, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(
                    isDashed ? SeeCueColor.warning.opacity(0.6) : SeeCueColor.line,
                    style: isDashed ? StrokeStyle(lineWidth: 1, dash: [4, 3]) : StrokeStyle(lineWidth: 1)
                )
        )
    }

    private var arrow: some View {
        Image(systemName: "chevron.right")
            .font(.caption2.weight(.bold))
            .foregroundStyle(SeeCueColor.fgSubtle)
    }
}
