import Foundation

/// 合规文档单源内容（《隐私政策》《用户使用须知》《个人信息收集清单》《外部服务数据共享清单》）。
/// 文案面向普通用户，严禁工程师黑话，严禁捏造任何备案号或公司名称。
public enum ComplianceContent {
    public static let updatedDate: String = "2026-12-30"
    public static let policyVersion: Int = ComplianceConstants.currentPrivacyPolicyVersion

    // MARK: - Data Models

    public struct PolicySection: Identifiable, Sendable {
        public let id: String
        public let title: String
        public let paragraphs: [String]
        public let bullets: [String]

        public init(id: String, title: String, paragraphs: [String], bullets: [String] = []) {
            self.id = id
            self.title = title
            self.paragraphs = paragraphs
            self.bullets = bullets
        }
    }

    public struct NoticeItem: Identifiable, Sendable {
        public let id: String
        public let title: String
        public let detail: String
    }

    public struct ChecklistRow: Identifiable, Sendable {
        public let id: String
        public let title: String
        public let location: String
        public let purpose: String
    }

    public struct SharingRow: Identifiable, Sendable {
        public let id: String
        public let service: String
        public let scope: String
        public let trigger: String
    }

    // MARK: - 《隐私政策》

    public static let privacyTLDR: [String] = [
        "你在「问问」里聊过的内容与图片，以及联系人、印象和聊天记录，默认只保存在这台设备上；没有开发者账号体系，也没有任何使用统计或行为上报。",
        "只有你主动使用 AI 功能并单独同意后，当次内容才会直接发往你自己配置的 AI 服务商（默认 DeepSeek 官方），不经过 SeeCue 服务器。",
        "Apple 设备上的个人 iCloud 同步默认关闭，API Key 和社交平台登录状态永远只留本机，可随时撤回授权、导出备份或一键清空。",
    ]

    public static let privacySections: [PolicySection] = [
        PolicySection(
            id: "local-storage",
            title: "1. 纯本地保存，零开发者统计",
            paragraphs: [
                "SeeCue 是面向个人长期自用的本地工具，没有注册登录体系，没有开发者托管的云端数据库，也不集成任何广告、统计、错误上报或用户行为追踪组件。",
            ],
            bullets: [
                "「问问」对话、联系人、印象、聊天记录、记住的小事与经验：默认仅保存在当前设备的应用私有目录中。",
                "截图与主页精选图片：仅在你主动粘贴、选取或读取公开主页后保存在本机私有图片目录中。",
                "API Key 与模型配置：保存在本机系统钥匙串与私有配置中，界面仅显示打码摘要，绝不随备份导出，也不会上传到 iCloud。",
                "社交平台登录状态：保存在本机独立的隔离网页空间中，不读取你的日常浏览器数据，也不会随备份导出或上传。",
            ] + desktopPetPrivacyDetails
        ),
        PolicySection(
            id: "ai-consent",
            title: "2. AI 数据发送单独同意与第三方/跨境说明",
            paragraphs: [
                "平时翻看档案、搜索记忆和管理记录完全离线。只有当你主动发起提问、军师分析、看图识别、聊天解析或主页风格整理时，才会触发网络请求：",
            ],
            bullets: [
                "首次调用 AI 功能前，应用会单独弹窗向你展示即将接收数据的服务商域名与发送内容范围，经你亲手点击「知悉并同意发送」后才会发出。",
                "如果你在设置中更换了新的 AI 服务商或自定义接口地址（包括文字或看图服务），系统会再次请你确认，绝不会静默沿用旧授权。",
                "如果你配置的是自定义第三方接口（尤其是境外服务商），当次内容将由你自行发起并直接发送至该服务商（如涉及境外接口，数据将直接出境），请自行确认其隐私条款与合规要求。",
                "「测试连接」仅向已保存的服务地址发送最小连通性探测请求，不包含你的联系人、聊天记录或任何截图。",
            ]
        ),
        PolicySection(
            id: "icloud-backup",
            title: "3. Apple iCloud 同步（默认关闭）与离线备份",
            paragraphs: [
                "iPhone、iPad 与 Mac 版提供个人 iCloud 云同步选项，该功能默认关闭，仅在你手动开启后生效：",
            ],
            bullets: [
                "开启后，联系人、印象、记忆、对话及可选的图片只会同步到你本人的 Apple iCloud 私人空间，并遵循 Apple 隐私政策，不经过任何开发者服务器。",
                "API Key 和社交平台登录状态绝不会上传到 iCloud。",
                "关闭本机 iCloud 同步或执行「清除本地所有数据」时，不会删除 iCloud 云端或其他设备上的既有资料。如需清理云端数据，请前往系统「设置 → Apple 账户 → iCloud → 管理储存空间」中操作。",
                "通过 .seecue（兼容旧版 .newmeet）导出的数据包包含高度私密的个人聊天与档案记录，但不含 API Key 和平台登录状态，请妥善离线保管。",
            ]
        ),
        PolicySection(
            id: "ai-boundaries",
            title: "4. AI 生成内容仅供参考与敏感信息提醒",
            paragraphs: [
                "SeeCue 中的回复建议、情绪温度判断、发前预演、复盘结论与公开主页印象均由你配置的 AI 模型生成，仅供参考，不构成心理咨询、医疗诊断、法律意见或任何专业建议。",
                "请避免在对话、导入聊天或截图中输入身份证号、银行卡号、支付密码、验证码、医疗病历等高度敏感的个人信息；如涉及他人隐私，请在合理范围内脱敏处理。",
            ]
        ),
        PolicySection(
            id: "minors",
            title: "5. 适用人群与未成年人提示",
            paragraphs: [
                "本应用主要面向 18 岁及以上成年人进行日常社交沟通与关系备忘。如果你是未满 18 岁的未成年人，请在父母或监护人的陪同与指导下阅读本声明并决定是否使用。",
                "建议监护人引导未成年人妥善保护个人隐私，避免向外部 AI 服务发送真实姓名、学校、家庭住址或私密聊天截图。",
            ]
        ),
        PolicySection(
            id: "rights-control",
            title: "6. 你的权利：查阅、撤回授权与彻底清空",
            paragraphs: [
                "你对自己设备上的所有数据拥有完全控制权，随时可以调整或清理：",
            ],
            bullets: [
                "撤回 AI 授权：可随时在「设置 → 存储与更多 → 隐私与授权」中一键撤回 AI 数据发送授权；撤回后立即停止发送请求，不会删除你的 API Key 或本地资料。",
                "撤回隐私声明同意：可在同一位置撤回同意并退回仅离线浏览模式，本地已有记录会完整保留。",
                "删除与清空：支持随时删除单段对话、单条印象、小事、经验或整位联系人；也支持在「危险操作」中输入「清除」一次性清空本机全部资料（默认保留 API Key 与平台登录状态，可按需勾选清除）。",
            ]
        ),
    ]

    private static var desktopPetPrivacyDetails: [String] {
        #if os(macOS)
        [
            "首次通过 Mac 桌宠截屏前，须阅读并勾选确认《桌面浮窗截屏须知》。只有你主动召唤或重截时，桌宠才会截取当前整块屏幕。",
            "桌宠截屏只在本次查看期间暂留内存，结束查看、撤回授权或退出应用后释放。点选分析模式并完成 AI 发送授权后，截图才会发给你配置的看图服务。存入联系人档案的是对话文字和建议。",
            "在「设置 → 存储与更多 → 隐私与授权」可随时一键撤回桌面截屏授权。该授权只留在本机，不随 .seecue 备份迁移或通过 iCloud 同步。",
        ]
        #else
        []
        #endif
    }

    // MARK: - 《用户使用须知》

    public static let userNoticeItems: [NoticeItem] = [
        NoticeItem(
            id: "personal-use",
            title: "1. 仅限个人合理使用",
            detail: "SeeCue 定位为个人沟通参谋与关系备忘工具。请勿将其用于骚扰、欺诈、操纵他人情绪、冒充他人身份或任何违反法律法规的用途。"
        ),
        NoticeItem(
            id: "third-party-social",
            title: "2. 尊重他人隐私与平台规范",
            detail: "使用「读 TA 主页」时，仅限查看公开或你合法可见的信息，请遵守对应社交平台的用户协议与社区规范；应用不会帮你绕过登录或安全验证。"
        ),
        NoticeItem(
            id: "ai-responsibility",
            title: "3. 理性参考 AI 建议",
            detail: "AI 生成的内容可能存在误解、偏颇或不贴合实际语境的情况，仅供灵感参考。实际发出消息前请自行判断，沟通结果由你本人负责。"
        ),
        NoticeItem(
            id: "local-backup",
            title: "4. 自行保管密钥与离线备份",
            detail: "由于应用不设开发者云端账号，卸载应用或更换设备前请及时导出 .seecue 离线备份（或按需开启个人 iCloud 同步），并妥善保管你的 API Key 与备份文件。"
        ),
    ]

    // MARK: - 《个人信息收集清单》（开发者收集 0 项）

    public static let developerCollectedSummary = "开发者收集：0 项。SeeCue 没有开发者服务器、账号体系或任何埋点统计，不会向开发者回传你的任何信息。"

    public static let localProcessingItems: [ChecklistRow] = [
        ChecklistRow(
            id: "contacts-traits",
            title: "联系人与印象备注",
            location: "仅本机私有存储（开启 iCloud 后同步至个人云空间）",
            purpose: "帮你整理沟通背景、关系阶段与核对过的印象"
        ),
        ChecklistRow(
            id: "chats-simulations",
            title: "「问问」对话、聊天记录与军师建议",
            location: "仅本机私有存储（开启 iCloud 后同步至个人云空间）",
            purpose: "提供上下文连续的回复建议、预演与复盘备忘"
        ),
        ChecklistRow(
            id: "self-style",
            title: "自我说话习惯与示例原话",
            location: "仅本机私有存储（开启 iCloud 后同步至个人云空间）",
            purpose: "让生成的回复建议更贴合你平时的口吻"
        ),
        ChecklistRow(
            id: "media-images",
            title: "你主动选择的截图与公开主页精选图",
            location: "仅本机私有图片目录（iCloud 可单独开关）",
            purpose: "用于看图识别、聊天记录解析与印象来源回看"
        ),
        ChecklistRow(
            id: "api-key",
            title: "AI 服务 API Key",
            location: "仅本机系统钥匙串（绝不导出或同步）",
            purpose: "直连你自行配置的 AI 服务商完成分析"
        ),
        ChecklistRow(
            id: "social-session",
            title: "社交平台登录状态",
            location: "仅本机隔离网页空间（绝不导出或同步）",
            purpose: "仅在你主动点击「读 TA 主页」时维持登录态"
        ),
        ChecklistRow(
            id: "consent-prefs",
            title: "隐私同意状态与外观偏好",
            location: "仅本机设置存储（不纳入同步或导出）",
            purpose: "记录你对隐私政策、AI 数据发送授权与主题的选择"
        ),
    ]

    // MARK: - 《外部服务数据共享清单》

    public static let externalSharingSummary = "零广告、零统计、零崩溃上报第三方组件。仅在你主动操作或手动开启同步时，与以下服务直接通信："

    public static let externalSharingItems: [SharingRow] = [
        SharingRow(
            id: "ai-provider",
            service: "AI 服务商（默认 DeepSeek 官方，或你自定义的地址）",
            scope: "当次提问/聊天文字、关联印象与自我风格、主动附带的截图（测试连接仅发最小探测请求）",
            trigger: "主动发起 AI 功能且你单独同意后直连发送，不经过开发者服务器"
        ),
        SharingRow(
            id: "social-platforms",
            service: "社交平台（抖音 / 小红书 / 微博）",
            scope: "你主动打开的链接页面与隔离空间内的正常访问请求",
            trigger: "仅在你手动点击「去登录」或「读 TA 主页」时在隔离网页中加载"
        ),
        SharingRow(
            id: "apple-icloud",
            service: "Apple iCloud（默认关闭）",
            scope: "联系人、印象、记忆、对话与可选图片（不含 API Key 与平台登录状态）",
            trigger: "仅在你手动开启「iCloud 云同步」后，存至你本人的私人 iCloud 空间"
        ),
    ]
}
