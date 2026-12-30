import {
  APP_BUILD,
  APP_VERSION,
  APP_VERSION_COMPACT,
  APP_VERSION_FULL,
} from "@/lib/app-version";

export { APP_BUILD, APP_VERSION, APP_VERSION_COMPACT, APP_VERSION_FULL };

export interface AboutFeatureItem {
  title: string;
  description: string;
}

export interface StorageLocationItem {
  path: string;
  label: string;
  description: string;
}

export interface AboutInfo {
  name: string;
  subtitle: string;
  version: string;
  build: string;
  description: string;
  features: AboutFeatureItem[];
  storageLocations: StorageLocationItem[];
}

export interface PrivacyPolicySection {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface PrivacyPolicy {
  updatedAt: string;
  tldr: string[];
  sections: PrivacyPolicySection[];
}

export interface UserTermItem {
  id: string;
  title: string;
  paragraphs: string[];
}

export interface PersonalInfoChecklistItem {
  category: string;
  content: string;
  purpose: string;
  storage: string;
  cloudCollected: string;
}

export interface ExternalServiceChecklistItem {
  service: string;
  trigger: string;
  dataSent: string;
  destination: string;
  note: string;
}

export const ABOUT_INFO: AboutInfo = {
  name: "SeeCue",
  subtitle: "读懂 TA，顺口回——本地私密的聊天参谋与关系备忘",
  version: APP_VERSION,
  build: APP_BUILD,
  description:
    "面向个人长期自用的本地私密工具，支持 Windows / macOS 桌面版、Android / iOS 手机版与本机网页版。帮你 3 秒看懂 TA 的潜台词，按你自己的口吻给出顺口回复，并把聊过的点滴稳稳留在你自己的设备里。",
  features: [
    {
      title: "问问 SeeCue，像发消息一样办完事",
      description:
        "打开软件默认就在「问问」。直接说需求、贴聊天截图或发主页链接，它会结合你的档案和风格把建议、卡片和直达入口送到对话里；涉及删除或覆盖风格等重要改动时，先请你点确认。",
    },
    {
      title: "召唤军师，贴过来就能回",
      description:
        "切到「召唤军师」直接粘贴聊天文字或微信截图，马上读懂潜台词和温度，拿到 3 档不同分寸的回复建议；想长期跟进时，顺手归进对应联系人。",
    },
    {
      title: "TA 的档案抽屉，分清待验证与已确认",
      description:
        "右上角抽屉一站收拢「印象」「记忆」与「军师记录」。读 TA 主页得来的内容先算「待验证」，经过真实聊天核对后由你亲手标为「已确认」或「已停用」。",
    },
    {
      title: "三种实战场景：帮我回 / 发前看看 / 聊后复盘",
      description:
        "收到消息问怎么接、写好了怕说错先预演、聊完一段复盘情绪拐点并存下可用经验，顶栏直切，贴合聊天前中后的真实节奏。",
    },
    {
      title: "本地私有化、可选 iCloud 与离线搬家",
      description:
        "联系人、印象、聊天记录与图片默认仅保存在你自己的设备里，没有开发者云端账号。Apple 设备（iPhone / iPad / Mac）可按需开启个人 iCloud 同步（默认关闭，API Key 与平台登录绝不上传）；跨平台通过 .seecue 数据包离线搬家，也兼容导入旧版 .newmeet 数据包。",
    },
    {
      title: "温润浅色 / 深色双主题",
      description:
        "暖纸白与暖炭黑双主题搭配低饱和陶土琥珀点缀，支持跟随系统自动切换，长时间看也不刺眼。",
    },
  ],
  storageLocations: [
    {
      path: "本地记录库（应用数据目录 / 应用私有存储）",
      label: "问问对话、联系人与聊天记录",
      description:
        "存放你在「问问」里的对话记录、你的说话习惯、联系人档案、待验证与已确认印象、聊过的记录、避坑经验、记住的小事与军师记录；导入数据包前会自动留存最近 3 份安全备份。",
    },
    {
      path: "本地图片目录（应用数据目录 / 应用私有存储）",
      label: "截图与精选图片",
      description:
        "存放你在「问问」里发过的图片、主动粘贴或上传的聊天截图和朋友圈截图，以及读 TA 主页时保存的精选图片和视频画面。",
    },
    {
      path: "仅 Apple 端可选 · 默认关闭",
      label: "你的私人 iCloud 空间",
      description:
        "iPhone、iPad 与 Mac 版可在「设置 → 数据与备份」中手动开启个人 iCloud 同步。开启后，资料只会同步到你本人的 Apple iCloud 空间，不经过任何开发者服务器；API Key 和平台登录状态绝不上传。",
    },
    {
      path: "仅留在本机的社媒登录状态",
      label: "平台登录会话",
      description:
        "Windows 桌面版与网页版保存在独立的本机浏览器配置目录中，与你的日常浏览器完全隔离；Mac、iPhone 与 Android 客户端保存在各自的应用私有存储里，绝不随数据包导出。",
    },
    {
      path: "本机 API Key 与配置",
      label: "API Key 与偏好设置",
      description:
        "只保存在当前设备本地，界面内仅显示打码摘要；导出 .seecue 数据包时绝不会包含 API Key。",
    },
  ],
};

export const PRIVACY_POLICY: PrivacyPolicy = {
  updatedAt: "2026-12-30",
  tldr: [
    "所有档案、聊天记录、图片与偏好默认只存在你自己的设备上；没有开发者账号或服务器，不内置统计、广告或崩溃上报。",
    "调用 AI 前会请你单独确认数据接收方和发送范围；内容直连你配置的 AI 服务，更换新接口地址会重新请你确认。",
    "你随时可以导出 .seecue 数据包、撤回 AI 发送授权或隐私同意，也可以一键彻底清空本机数据。",
  ],
  sections: [
    {
      id: "storage",
      title: "1. 纯本地保存与零开发者收集",
      paragraphs: [
        "SeeCue 是面向个人自用的本地私密工具，没有注册登录体系，没有开发者托管的云端数据库或同步服务器，也没有任何使用统计、广告跟踪或崩溃上报。",
        "网页、Windows 与 Android 版的所有资料都严格保存在当前设备本地；Apple 端（iPhone / iPad / Mac）默认同样只存本机，仅在你手动开启后才会通过你自己的私人 iCloud 空间在多台 Apple 设备间同步：",
      ],
      bullets: [
        "「问问」对话、联系人、印象、聊天记录与记忆：保存在本机应用数据目录（桌面版与网页版）或应用私有存储（手机版）中。",
        "截图与精选图片：你在「问问」里发送或在其他页面上传的截图，以及读 TA 主页时截取的公开内容画面，仅保存在本机。",
        "平台登录状态：你在抖音、小红书或微博的登录状态仅留在本机，与日常浏览器隔离，可随时清除。",
        "本机 API Key 与授权记录：API Key、服务地址、浅色/深色主题、新手引导记录以及你的隐私同意与 AI 授权记录，均只保存在当前设备本地。",
      ],
    },
    {
      id: "network",
      title: "2. 调用 AI 前的单独同意与第三方直连",
      paragraphs: [
        "平时浏览已有档案、聊天记录和记忆时，数据只在你本机读写，不会向外发送。只有当你主动发起 AI 功能时，SeeCue 才会按以下规则直连你所选的 AI 服务，不经过 SeeCue 服务器：",
      ],
      bullets: [
        "首次调用前单独确认：在把任何提问、聊天内容、联系人/自我风格摘要或截图发给 AI 服务前，都会弹出确认框列明具体接收方域名与发送范围，只有你点击同意后才会发送。",
        "更换新接口重新确认：当你将主服务或独立看图服务改为新的接口地址时，会再次请你单独确认新接收方。",
        "自定义与境外接口提醒：如你配置了非 DeepSeek 官方且非本机/局域网的第三方接口，请自行确认该服务商的隐私政策与合规要求（如涉及境外接口，数据将直接出境至该服务商）。",
        "读 TA 主页与测试连接：读主页仅访问你填写的公开链接，登录与安全验证由你亲手完成；点击「测试连接」时仅做最小连通性探测，不包含任何联系人、聊天记录或截图。",
        "可选个人 iCloud 同步（仅 Apple 端）：默认关闭；开启后仅同步至你本人 Apple 账号下的私人 iCloud 空间，API Key 与平台登录状态绝不上传。",
      ],
    },
    {
      id: "ai-boundary",
      title: "3. AI 生成内容与敏感信息提醒",
      paragraphs: [
        "SeeCue 提供的潜台词解读、回复建议、沙盘预演、复盘分析和主页印象整理均由 AI 模型生成，旨在提供沟通灵感与参考。",
      ],
      bullets: [
        "所有 AI 生成内容仅供参考，不构成心理咨询、医疗诊断或法律意见，也不保证沟通结果。",
        "读主页整理的印象条目会默认标为「待验证」，请结合真实相处自行核对与判断。",
        "请避免向 AI 服务发送身份证号、银行卡号、密码、验证码、医疗隐私或他人的高度敏感个人信息；发送前可先做打码或删减。",
      ],
    },
    {
      id: "backup",
      title: "4. 数据包（.seecue）与密钥隔离",
      paragraphs: [
        "SeeCue 提供离线导出与导入 .seecue 数据包功能（兼容导入旧版 .newmeet 数据包），方便你在不同设备间迁移或定期留底：",
      ],
      bullets: [
        "导出文件包含对话、联系人档案、印象、聊天记录、记忆与可选图片，属于高度私密的个人资料，请妥善离线保管。",
        "API Key 与社交平台登录状态绝不会写入导出数据包；导入覆盖前，程序会自动保留最近 3 份安全备份。",
        "不同来源的看图服务禁止混用主服务 API Key；修改服务地址来源时不会自动沿用旧 API Key，降低误发风险。",
        "运行记录默认隐藏，仅在你手动开启「调试模式」后在当前设备本地显示。",
      ],
    },
    {
      id: "rights",
      title: "5. 你的权利与未成年人保护",
      paragraphs: [
        "你对自己设备上的数据拥有完全控制权，并可随时撤回授权或清理数据：",
      ],
      bullets: [
        "查看、修改与导出：可在各模块内直接增删改联系人、印象、记忆和对话，并在「设置 → 数据与备份」随时导出 .seecue 数据包。",
        "撤回授权：随时可在「设置 → 存储与更多 → 隐私与授权」一键撤回 AI 发送授权（下次使用 AI 前会重新请你确认），或撤回隐私政策同意并退回仅离线浏览模式（保留本机已有数据）。",
        "彻底清空：随时可在「设置 → 存储与更多 → 危险操作」永久清除本机全部数据，并可按需选择是否同时清除 API Key 或社交平台登录状态。",
        "成年人与未成年人提醒：SeeCue 主要面向 18 岁及以上成年人设计。若你未满 18 周岁，请在监护人阅读并同意本隐私政策与使用须知后，在监护人指导下使用，并特别注意保护个人隐私及他人信息安全。",
      ],
    },
    {
      id: "updates",
      title: "6. 政策更新说明",
      paragraphs: [
        "若后续功能调整涉及本地数据处理方式、外部服务接入范围或授权机制的变化，SeeCue 会在本页更新日期并同步更新条款内容；如涉及重要变化，会在你下次打开应用或使用相关功能前再次请你确认。",
        "本政策更新日期：2026-12-30。",
      ],
    },
  ],
};

export const USER_TERMS: UserTermItem[] = [
  {
    id: "personal-use",
    title: "1. 个人合理使用",
    paragraphs: [
      "SeeCue 仅供个人日常沟通梳理与关系备忘使用。请你遵守所在地区的法律法规，不得利用本工具从事骚扰、欺诈、跟踪、诽谤或其他侵害他人合法权益的行为。",
    ],
  },
  {
    id: "social-platforms",
    title: "2. 尊重他人隐私与平台规范",
    paragraphs: [
      "使用「读 TA 主页」时，仅可读取你本人主页或平台允许访问的公开内容，并须遵守对应社交平台的服务条款与频率规范。登录、扫码及安全验证均需由你本人手动完成，不得将其用于批量采集、转售数据或绕过平台限制。",
    ],
  },
  {
    id: "ai-responsibility",
    title: "3. AI 建议边界与发送责任",
    paragraphs: [
      "所有回复建议、预演与分析结果均由 AI 自动生成，仅供参考，不构成心理、医疗、法律或其他专业意见。请你结合真实关系与分寸自行判断后再决定是否发送，并对自己向 AI 服务提交的内容及最终对外发送的消息负责。",
    ],
  },
  {
    id: "local-data",
    title: "4. 本地保管与服务可用性",
    paragraphs: [
      "由于 SeeCue 不保存你的数据副本，请定期通过「设置 → 数据与备份」导出 .seecue 数据包离线留底。第三方 AI 服务及社交平台的连通性、计费与隐私规则由对应服务商自行决定并承担责任。",
    ],
  },
];

export const PERSONAL_INFO_CHECKLIST: PersonalInfoChecklistItem[] = [
  {
    category: "关系与档案资料",
    content: "联系人昵称、关系阶段、印象条目、记住的小事、经验总结、自我说话风格",
    purpose: "整理关系备忘，让回复建议更贴合语境与你的口吻",
    storage: "仅存本机（Apple 端可按需同步私人 iCloud）",
    cloudCollected: "0 项（开发者不收集）",
  },
  {
    category: "对话与聊天内容",
    content: "「问问」消息、粘贴的聊天文字、待发草稿、推演结果与复盘记录",
    purpose: "生成潜台词解读、回复建议与历史回看",
    storage: "仅存本机（Apple 端可按需同步私人 iCloud）",
    cloudCollected: "0 项（开发者不收集）",
  },
  {
    category: "截图与公开主页画面",
    content: "主动上传或粘贴的聊天截图、读主页时保存的精选配图与视频画面",
    purpose: "识别聊天内容与辅助理解公开主页氛围",
    storage: "仅存本机（Apple 端可按需同步私人 iCloud）",
    cloudCollected: "0 项（开发者不收集）",
  },
  {
    category: "API Key 与接口配置",
    content: "你自行填写的 AI 服务地址、模型名与 API Key（界面打码显示）",
    purpose: "代表你本机直连所选 AI 服务",
    storage: "仅存本机，不随数据包导出、不上传 iCloud",
    cloudCollected: "0 项（开发者不收集）",
  },
  {
    category: "社媒登录态与本地偏好",
    content: "独立保存的平台登录会话、主题模式、引导进度、隐私与 AI 授权记录",
    purpose: "免重复登录、保持界面偏好与记录授权状态",
    storage: "仅存本机，不随数据包导出、不上传 iCloud",
    cloudCollected: "0 项（开发者不收集）",
  },
];

export const EXTERNAL_SERVICE_CHECKLIST: ExternalServiceChecklistItem[] = [
  {
    service: "DeepSeek 官方 API（默认）",
    trigger: "你主动发送提问、推演、解析、看图或点击测试连接时",
    dataSent: "当次提问/聊天内容、关联档案与风格摘要、主动附带的截图（测试连接不含任何业务数据）",
    destination: "api.deepseek.com（直连）",
    note: "使用前需单独同意；按服务商隐私政策处理",
  },
  {
    service: "你自定义的兼容 AI / 看图服务",
    trigger: "你在设置中切换为自定义接口并主动使用 AI 功能时",
    dataSent: "当次请求所需的文字、关联摘要或主动附带的截图",
    destination: "你填写的对应接口域名（直连）",
    note: "更换新域名会重新确认；如在境外，数据将直接出境",
  },
  {
    service: "抖音 / 小红书 / 微博网页",
    trigger: "你主动点击「读 TA 主页」或手动打开登录窗口时",
    dataSent: "访问公开主页及登录会话所需的基础网页请求",
    destination: "对应社交平台官方站点",
    note: "无自动上传；密码与验证仅在平台官方页面由你亲手操作",
  },
  {
    service: "Apple 私人 iCloud（仅 Apple 端可选）",
    trigger: "你在 iPhone / iPad / Mac 手动开启同步开关后",
    dataSent: "你的档案、对话与相关图片（绝不含 API Key 与平台登录态）",
    destination: "你本人 Apple 账号的私人 iCloud 空间",
    note: "默认关闭；不经过开发者服务器",
  },
];
