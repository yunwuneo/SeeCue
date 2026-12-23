import type { AboutTabKey, AppView } from "@/lib/app-nav";
import type { SettingsSectionId } from "@/lib/settings-nav";

export type GuideDiagramId =
  | "quick-loop"
  | "workbench-modes"
  | "profile-evolution"
  | "memory-loop"
  | "privacy-boundary";

export type GuideGroupKey = "start" | "workflow" | "advanced" | "faq";

export interface GuideStepItem {
  title: string;
  detail: string;
  tip?: string;
}

export interface GuideFaqItem {
  question: string;
  answer: string;
}

export interface GuideActionLink {
  label: string;
  target: AppView;
  settingsSection?: SettingsSectionId;
  aboutTab?: AboutTabKey;
  triggerTour?: boolean;
}

export interface GuideGroup {
  key: GuideGroupKey;
  label: string;
}

export interface GuideSection {
  id: string;
  group: GuideGroupKey;
  navLabel: string;
  title: string;
  summary: string;
  updatedAt: string;
  diagramId?: GuideDiagramId;
  diagramCaption?: string;
  steps?: GuideStepItem[];
  tips?: string[];
  faqs?: GuideFaqItem[];
  action?: GuideActionLink;
}

export const USER_GUIDE_META = {
  version: "0.1.0",
  updatedAt: "2026-12-23",
} as const;

export const GUIDE_GROUPS: GuideGroup[] = [
  { key: "start", label: "开始使用" },
  { key: "workflow", label: "日常用法" },
  { key: "advanced", label: "设置与隐私" },
  { key: "faq", label: "常见问题" },
];

export const USER_GUIDE_SECTIONS: GuideSection[] = [
  {
    id: "quick-start",
    group: "start",
    navLabel: "快速上手",
    title: "3 步开始用 NewMeet",
    summary:
      "Windows 桌面版和 Android 手机版打开即用，不用折腾复杂配置，按顺序做好这三件事，就能马上让它帮你看聊天、想回复。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "quick-loop",
    diagramCaption: "先配好钥匙，再教会它你的口气，最后建好联系人就能开聊。",
    steps: [
      {
        title: "配好 AI 钥匙",
        detail:
          "打开「设置 → AI 服务配置」，填入你的 DeepSeek 钥匙并保存，再点一下「测试连接」。看到连接成功，就说明已经可以正常用了。",
        tip: "一把 DeepSeek 钥匙就能同时跑文字参谋和看懂截图，第一次用不用额外配别的。",
      },
      {
        title: "写下你的说话风格",
        detail:
          "进入「我的风格」（手机端在底部点「我」），填一填你平时发消息的习惯，或者点右上角「导入素材」，直接贴几段自己以前的聊天记录，让它帮你自动总结。",
        tip: "这一步决定 AI 写出来的句子像不像你，花两分钟填一下，后面会省很多心。",
      },
      {
        title: "建第一位联系人",
        detail:
          "在「联系人」里新建一位联系人，填个昵称和你们目前的关系阶段。之后就能给 TA 补印象、查记忆，或者直接进参谋台问怎么回。",
      },
    ],
    tips: [
      "手机端底部有四个固定页签：「概览 / 联系人 / 我 / 设置」，点进去后会展开详情页，点左上角返回或用系统返回键即可回到上一层。",
      "所有聊天记录、截图和笔记都只存在你自己的设备里，没有云端账号，也不用担心别人看见。",
      "随时想重新过一遍新手引导：电脑端可点本页右上角「重新播放新手引导」或左侧边栏底部的指南针图标；手机端可在「设置」里点「重看新手引导」，或在本页右上角点「重播引导」。",
    ],
    action: {
      label: "去配好 AI 钥匙",
      target: "settings",
      settingsSection: "ai",
    },
  },
  {
    id: "self-style",
    group: "start",
    navLabel: "让 AI 像你说话",
    title: "教会它你的说话方式",
    summary:
      "很多人觉得 AI 回复「味儿不对」，是因为它还不认识你。把「我的风格」填好，它就能尽量按你的口气写。",
    updatedAt: USER_GUIDE_META.updatedAt,
    steps: [
      {
        title: "在「说话方式」里写清小习惯",
        detail:
          "比如你喜欢发短句还是长段、爱不爱打句号、一次会连发几条、常用哪些口头禅、表情包多不多，还有你平时的幽默感是什么风格。",
      },
      {
        title: "用「导入素材」省力提炼",
        detail:
          "不想自己一条条归纳，就点「导入素材 → 聊天记录」，贴几段历史聊天（建议标出「我：」）。它会自动提炼你的说话习惯，并挑出适合放进「我的原话」的句子。先看一眼草稿，觉得对再点保存。",
      },
      {
        title: "把「绝对雷区」写清楚",
        detail:
          "切到「雷区」标签页，写下你平时打死都不会说的话，比如「不要用亲爱的」「不要写超过三行的鸡汤」「不要用波浪号」。写得越直白，AI 越不容易跑偏。",
      },
      {
        title: "攒几句「我的原话」当聊天风格样例",
        detail:
          "在「我的原话」里记下你觉得聊得不错、很有自己味道的高光回复，配上当时对方说了什么。以后帮你写回复时，它会照着你的节奏找感觉。",
      },
      {
        title: "想更立体，再补充「公开形象」",
        detail:
          "你也可以在「导入素材 → 社媒主页」里贴入自己的抖音、小红书或微博链接，整理出生活兴趣和主页气质。确认要留下的条目后才会合并进来，不会覆盖你原本的私聊说话习惯。",
      },
    ],
    tips: [
      "平时发消息口语化、但朋友圈发得比较文艺也没关系。AI 会优先按你的私聊习惯写回复，不会把文案腔带进聊天里。",
    ],
    action: {
      label: "去完善我的风格",
      target: "self",
    },
  },
  {
    id: "contact-profile",
    group: "workflow",
    navLabel: "建立印象档案",
    title: "帮 TA 建立印象档案",
    summary:
      "给对方建档案不是贴标签，而是把「猜测」和「亲眼确认」分开记，越聊越准、不容易误判。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "profile-evolution",
    diagramCaption: "刚整理出来的印象先算「待验证」，聊过天核实后再升级或推翻。",
    steps: [
      {
        title: "两种方式快速整理初始印象",
        detail:
          "打开联系人的「对方画像」页，点右上角「补充资料」就能添加。你可以选「主页链接」，贴入抖音、小红书或微博主页；也可以随时选「文案或截图」，直接粘贴朋友圈文字或聊天截图作为稳妥备选。",
        tip: "主页整理默认会在后台安静完成，不会动不动弹窗口打扰你。",
      },
      {
        title: "遇到登录或验证时，点一下再手动处理",
        detail:
          "只有当平台要求登录、扫码或做安全验证时，界面才会出现轻提醒。点一下提醒里的按钮，电脑端会打开本机浏览器窗口，手机端会打开应用内网页，你亲手完成登录或验证后就会继续整理。",
      },
      {
        title: "为什么刚整理出来的印象叫「待验证」",
        detail:
          "朋友圈和主页展示出来的样子，往往只是对方想让你看到的一面，不一定等于真实的 TA。所以系统会自动把刚整理出来的条目放进「待验证」，提醒你别太早下死结论。",
      },
      {
        title: "聊完天后，随时确认或推翻",
        detail:
          "在后续真实聊天里，如果你发现某条印象确实靠谱，点一下确认就会升级为「已确认」；如果发现完全不是那么回事，就标为「已推翻」。之后参谋台也会更信任「已确认」的事实。",
      },
      {
        title: "也可以手动补充一条",
        detail:
          "你知道的明确偏好、作息习惯或小忌讳，随时可以直接手动添加，记在档案里就不会忘。",
      },
    ],
    tips: [
      "未公开的喜欢或收藏内容会安静标为私密，不是出错，也不用担心。",
      "如果你在「待验证」里发现明显的误判，果断标为「已推翻」或删除，参谋建议反而会更准。",
    ],
    action: {
      label: "回到概览页",
      target: "home",
    },
  },
  {
    id: "workbench",
    group: "workflow",
    navLabel: "参谋台用法",
    title: "参谋台三大用法",
    summary:
      "不知道怎么接话、怕发出去冷场、或者聊完想复盘？选对模式，效果差很多。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "workbench-modes",
    diagramCaption: "聊前先测草稿，聊中想回复，聊后做复盘。",
    steps: [
      {
        title: "帮我想怎么回（实战参谋）",
        detail:
          "对方刚发来一句话，拿不准怎么接时用它。它会先帮你读懂对方的潜台词和局势，再给出 2 到 3 档不同分寸的回复思路，并按你的说话风格写出可直接发的短句。",
      },
      {
        title: "测测草稿（发前排雷）",
        detail:
          "你心里已经有想发的话，但怕踩雷、太用力或显得油腻时用它。把聊天背景和你的草稿分开填，它会提前帮你模拟对方在不同心情下可能的反应，并标出容易扣分的地方。",
      },
      {
        title: "对话复盘（事后看清拐点）",
        detail:
          "一段聊天聊僵了、冷场了，或者不知道哪句说得特别好，就切到「对话复盘」。它会帮你找情绪转折点、说清哪里加分哪里失分，并提炼出几条以后用得上的小经验，点一下就能存进小本本。",
      },
      {
        title: "懒得打字？直接粘贴或添加截图",
        detail:
          "电脑端在输入框里按 Ctrl/⌘ + V 就能直接粘贴聊天截图；手机端也可以直接选相册里的截图上传。它会自动看懂是谁说的话，也能看懂引用回复。",
      },
    ],
    tips: [
      "如果是微信截图，尽量截完整上下几句，参谋对语气的判断会稳很多。",
      "写好的回复建议还是过一眼，稍微改一两个词，发出去会更自然。",
      "每次推演时，系统会按你们当前的关系阶段和聊天氛围，自动参考对应的沟通与情绪调节原则。想看这次用到了哪些档案和原则，点结果区右上角的「i」图标就能展开查看。",
      "如果聊天火药味很重或涉及敏感边界，结果区顶部会先给出边界或安全提醒。所有建议只作日常沟通参考，不替代专业心理咨询、医疗诊断或法律意见。",
    ],
  },
  {
    id: "memory",
    group: "workflow",
    navLabel: "长期记忆",
    title: "越用越懂你的小本本",
    summary:
      "每次把聊完的天导进来，系统会帮你整理成能长期翻阅的记忆，下次再聊不用从头回忆。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "memory-loop",
    diagramCaption: "导入聊天 → 自动整理三类收获 → 反哺下一次参谋建议。",
    steps: [
      {
        title: "一键导入刚聊完的天",
        detail:
          "在联系人的「记忆」页点「导入聊天」，可以粘贴文字，也可以直接粘贴或选择聊天截图。如果自动识别错了哪边是你、哪边是对方，点一下「互换双方」就能立刻纠偏。",
      },
      {
        title: "自动整理出「红绿灯经验」",
        detail:
          "在「经验」页里，系统会分成「有效」（绿灯，比如哪种玩笑 TA 很吃这一套）和「避坑」（红灯，比如哪些话题一提就冷场）。你也可以随时在复盘结果里手动收一条进来。",
      },
      {
        title: "自动记下「记住的事」",
        detail:
          "对方顺口提过的客观小事实——比如爱吃什么、周末常去哪、最近在忙什么、养没养宠物——会收进「记住的事」，以后想找话题时随手就能接上。",
      },
      {
        title: "自动弹出「印象更新提醒」",
        detail:
          "当新聊天内容和以前记下的印象对得上、或者明显矛盾时，会先生成「印象更新提醒」，等你亲自点一下确认才会改动档案，不会擅自把你的记录改乱。",
      },
    ],
    tips: [
      "单条事实、实战经验、印象或整位联系人都能随时删除，记歪了删掉就行。",
    ],
  },
  {
    id: "backup",
    group: "advanced",
    navLabel: "换设备与备份",
    title: "换设备与备份迁移",
    summary:
      "电脑和手机之间想搬家，或者定期留个底？导出一个 .newmeet 数据包就能搞定，全程不用折腾文件夹。",
    updatedAt: USER_GUIDE_META.updatedAt,
    steps: [
      {
        title: "导出 .newmeet 数据包",
        detail:
          "打开「设置 → 数据备份与迁移」，点「导出」。你可以按需勾选是否连图片一起打包（不带图片会更小更快）。打包完成后会生成一个 .newmeet 文件供你自行保存。",
        tip: "为了安全，AI 钥匙绝不会被打包进导出文件。换到新设备后重新填一次钥匙即可。",
      },
      {
        title: "在另一台设备上导入",
        detail:
          "在新设备的「设置 → 数据备份与迁移」里点「导入」，选中刚才的 .newmeet 文件。导入前会先给你看一遍包里的内容数量，确认无误后再开始恢复。",
      },
      {
        title: "导入会替换当前数据，并自动先留一份备份",
        detail:
          "确认导入后，数据包里的内容会替换当前设备里的现有数据；在此之前，程序会自动把当前原有数据另存一份安全备份（默认保留最近 3 份），防止误操作。",
      },
    ],
    tips: [
      "导出的 .newmeet 文件里含有你的私密聊天记录和联系人印象，请像保管私密日记一样保存好，不要随手发给别人。",
      "各平台的社媒登录状态只留在当前设备本机，不会随数据包一起带走。",
    ],
    action: {
      label: "去导出或导入数据包",
      target: "settings",
      settingsSection: "data",
    },
  },
  {
    id: "settings-privacy",
    group: "advanced",
    navLabel: "设置与隐私",
    title: "四项设置、调试模式与隐私边界",
    summary:
      "设置页精简为四个清晰板块，搞清楚每项管什么、什么时候会联网，用起来更踏实。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "privacy-boundary",
    diagramCaption:
      "所有数据默认留在你的设备上；只有主动点分析、采集或手动导出数据包时才会离开本机。",
    steps: [
      {
        title: "AI 服务配置",
        detail:
          "填入 DeepSeek 钥匙并点「测试连接」就能完成文字参谋和看懂截图。如果你想换别家看图服务，也可以展开「更多选项」单独填对方的服务地址和专属钥匙；来源不同时，系统不会偷偷拿你的主钥匙去顶替。",
      },
      {
        title: "社媒采集与浏览器（手机端为「社媒采集与网页」）",
        detail:
          "用于控制整理社媒主页时看多少作品、每条看几张图，以及是否抽取视频画面。调小数量会更省时间和用量。",
      },
      {
        title: "数据备份与迁移",
        detail:
          "集中处理导出和导入 .newmeet 数据包，方便你在电脑和手机之间搬家或定期留底。导出包里绝不含 AI 钥匙。",
      },
      {
        title: "高级 / 调试",
        detail:
          "平时不用动这里。里面有「调试模式」开关，默认关闭；只有遇到采集异常、需要查看运行记录或打开可见窗口排查问题时再打开即可。电脑端还能在这里一键打开本地数据文件夹。",
      },
    ],
    tips: [
      "在界面里钥匙会自动打码显示，不会把完整内容亮在屏幕上。",
      "想看完整、直白的隐私承诺和本机存储说明，可以点下面前往「关于与隐私」。",
    ],
    action: {
      label: "查看隐私说明与本机存储",
      target: "about",
      aboutTab: "privacy",
    },
  },
  {
    id: "faq",
    group: "faq",
    navLabel: "常见问题",
    title: "大家最常问的几个问题",
    summary: "用着遇到小疑惑，先来这里翻一翻，基本都有现成答案。",
    updatedAt: USER_GUIDE_META.updatedAt,
    faqs: [
      {
        question: "手机端怎么切换页面和返回？",
        answer:
          "Android 手机端底部固定有四个页签：「概览 / 联系人 / 我 / 设置」。点进某位联系人、某项设置或帮助页面后会进入详情页，点左上角返回按钮或使用手机系统返回键就能退回上一层。",
      },
      {
        question: "为什么 AI 写的回复像背书，不够像我平时说话？",
        answer:
          "大概率是「我的风格」还太空。去「说话方式」写清你平时的句长、标点和口头禅，在「雷区」写明绝对不用的词，再贴几句「我的原话」当聊天风格样例，生成出来的口气会马上自然很多。",
      },
      {
        question: "整理小红书、抖音主页时提示需要登录或验证怎么办？",
        answer:
          "主页整理默认在后台安静进行，软件不会绕过验证，也不会收集你的账号密码。出现轻提醒时，点一下按钮，在电脑弹出的浏览器窗口或手机打开的应用内网页里手动完成登录或验证，完成后就会继续。",
      },
      {
        question: "想看采集过程卡在哪了，去哪找运行记录？",
        answer:
          "为了界面干净，运行记录默认是隐藏的。你可以在「设置 → 高级 / 调试」里临时开启「调试模式」，之后就能看到运行记录并打开可见窗口排查问题；用完随时关掉就行。",
      },
      {
        question: "想直接粘截图，却提示看图没配好怎么办？",
        answer:
          "先去「设置 → AI 服务配置」确认 DeepSeek 钥匙已填好并点过保存；如果你在「更多选项」里单独配过其他看图服务，确认它的专属钥匙也填了并保存了。不确定通没通，点一下「测试连接」或「更多选项」里的「测试看图连接」就能立刻看出原因。",
      },
      {
        question: "换设备了，怎么把我的数据一起带走？",
        answer:
          "去「设置 → 数据备份与迁移」点「导出」生成 .newmeet 数据包（可按需勾选是否包含图片），传到新设备后再点「导入」即可。注意导出包里不含 AI 钥匙，导入后在新设备上重新填一次钥匙就行。",
      },
      {
        question: "怎么切换浅色、深色或跟随系统主题？",
        answer:
          "电脑端在左侧边栏顶部右侧点主题图标（太阳 / 月亮 / 显示器）即可切换；手机端可在「设置」里切换浅色、深色或跟随系统。这个偏好只记在你当前的设备上。",
      },
      {
        question: "参谋台给建议时，是怎么结合关系与沟通知识的？",
        answer:
          "除了你填过的个人风格、对方印象和历史记忆外，NewMeet 还内置了一套日常沟通与情绪理解的参考原则。每次推演时，它会根据你们当前的关系阶段和聊天情境，自动挑出最贴合的几条原则来辅助判断，不会生搬硬套大道理。想了解这次具体参考了什么，点开结果区右上角的「i」按钮就能看到。",
      },
      {
        question: "聊到严重冲突、情绪崩溃，或者涉及人身/财产安全问题时能靠它吗？",
        answer:
          "不能。NewMeet 只是辅助日常沟通的小工具，给出的分析和回法仅供参考，不能替代专业心理咨询、医疗诊断或法律意见。当聊天里出现明显的安全风险或边界问题时，结果区顶部会主动提示先稳住情绪或暂停沟通；如果现实中遇到人身威胁、家暴、跟踪骚扰、经济纠纷，或产生严重痛苦与自伤念头，请第一时间拨打 110 / 120，并通过当地政府、妇联或司法行政机关官方渠道核实求助方式与专业机构。",
      },
      {
        question: "新手引导关掉了，怎么重新看一遍？",
        answer:
          "电脑端随时回到这个页面，点右上角「重新播放新手引导」或下方按钮；手机端可以在「设置」里点「重看新手引导」，或在本页右上角点「重播引导」。",
      },
    ],
    action: {
      label: "重新看新手引导",
      target: "home",
      triggerTour: true,
    },
  },
];
