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
  updatedAt: "2026-12-22",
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
      "不用折腾复杂配置，按顺序做好这三件事，就能马上让它帮你看聊天、想回复。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "quick-loop",
    diagramCaption: "先配好钥匙，再教会它你的口气，最后建好联系人就能开聊。",
    steps: [
      {
        title: "配好 AI 钥匙",
        detail:
          "点左侧边栏的设置图标，在「AI 模型」里填入你的 DeepSeek 密钥并保存。顺手点一下「测试 DeepSeek 连接」，看到连接正常就说明已经通了。",
        tip: "一把 DeepSeek 密钥就能同时跑文字参谋和看截图，第一次用不用额外配别的。",
      },
      {
        title: "写下你的说话风格",
        detail:
          "点左侧「我的风格」，填一填你平时发消息的习惯，或者点右上角「导入素材」，直接贴几段自己以前的聊天记录，让它帮你自动总结。",
        tip: "这一步决定 AI 写出来的句子像不像你，花两分钟填一下，后面会省很多心。",
      },
      {
        title: "建第一位联系人",
        detail:
          "在左侧新建联系人，填个昵称和你们目前的关系阶段。之后就能给 TA 补印象、查记忆，或者直接进参谋台问怎么回。",
      },
    ],
    tips: [
      "所有聊天记录、截图和笔记都只存在你自己的电脑里，没有云端账号，也不用担心别人看见。",
      "如果你随时想重新过一遍引导流程，点本页右上角「重新播放新手引导」就行，也可以点左侧边栏底部的指南针图标。",
    ],
    action: {
      label: "去配好 AI 钥匙",
      target: "settings",
      settingsSection: "deepseek",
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
          "打开联系人的「对方画像」页，点右上角「补充资料」就能添加。你可以选「主页链接」，让本机浏览器打开抖音、小红书或微博主页半自动整理；也可以选「文案或截图」，直接粘贴朋友圈文字或聊天截图。",
        tip: "遇到需要登录或弹验证码时，在弹出的浏览器窗口里亲手操作一下，完成后回来点继续就行。",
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
        title: "懒得打字？直接粘贴截图",
        detail:
          "在输入框里直接按 Ctrl/⌘ + V 粘贴聊天截图就行，不用自己一句句手打。它会自动看懂是谁说的话，也能看懂引用回复。",
      },
    ],
    tips: [
      "如果是微信截图，尽量截完整上下几句，参谋对语气的判断会稳很多。",
      "写好的回复建议还是过一眼，稍微改一两个词，发出去会更自然。",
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
          "在联系人的「记忆」页点「导入聊天」，可以粘贴文字，也可以直接按 Ctrl/⌘ + V 粘聊天截图。如果自动识别错了哪边是你、哪边是对方，点一下「互换双方」就能立刻纠偏。",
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
    id: "settings-privacy",
    group: "advanced",
    navLabel: "钥匙与隐私",
    title: "AI 钥匙、看图设置与隐私说明",
    summary:
      "搞清楚要配什么钥匙、什么时候会联网、你的资料到底存在哪，用起来才踏实。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "privacy-boundary",
    diagramCaption: "所有数据留在本机；只有你点分析或采集时，才会按需连接对应服务。",
    steps: [
      {
        title: "默认一把 DeepSeek 钥匙就够用",
        detail:
          "在设置的「AI 模型」里填入 DeepSeek 密钥即可开始所有文字参谋功能；默认也会用同一把钥匙处理看图任务，能直接看懂微信、小红书截图。",
      },
      {
        title: "想换别家看图模型？可以单独配",
        detail:
          "如果你更喜欢用其他服务来看图，可以在「看图模型」里填上对方提供的地址、模型名和密钥。来源不同时，系统绝不会偷偷拿你的主密钥去顶替，避免串用泄露。",
      },
      {
        title: "「社媒深挖」可以控制看图数量",
        detail:
          "整理社媒主页时，如果不想分析太多图片，可以在设置的「社媒深挖」里调小每次深挖的作品数量和每条取图数，既省时间也省用量。",
      },
      {
        title: "数据存哪、何时联网",
        detail:
          "你的联系人、聊天记录、记忆、截图和本机配置都只保存在你电脑的本地文件夹里，没有云端账号，也没有后台统计收集。只有在你主动点分析、测试连接或整理社媒主页时，才会把当前需要的内容发给你亲自填写的服务，或用本机浏览器打开你输入的链接。",
      },
    ],
    tips: [
      "在界面里密钥会自动打码显示，不会把完整内容亮在屏幕上。",
      "想看完整、直白的隐私承诺和本地文件夹位置，可以点下面前往「关于与隐私」。",
    ],
    action: {
      label: "查看隐私说明与本地位置",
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
        question: "为什么 AI 写的回复像背书，不够像我平时说话？",
        answer:
          "大概率是「我的风格」还太空。去「说话方式」写清你平时的句长、标点和口头禅，在「雷区」写明绝对不用的词，再贴几句「我的原话」当聊天风格样例，生成出来的口气会马上自然很多。",
      },
      {
        question: "整理小红书、抖音主页时弹登录或验证码怎么办？",
        answer:
          "软件不会绕过验证，也不会收集你的账号密码。弹出来时，直接在可见的本机浏览器窗口里手动完成登录或验证，然后回到页面点继续就行。",
      },
      {
        question: "想直接粘截图，却提示看图没配好怎么办？",
        answer:
          "先去设置的「AI 模型」确认 DeepSeek 密钥已填好并点过保存；如果你改过「看图模型」的地址，确认它的专属密钥也填了并且保存了。不确定通没通，点一下「测试连接」就能立刻看出原因。",
      },
      {
        question: "换电脑了，怎么把我的数据一起带走？",
        answer:
          "先关闭程序，把项目文件夹里的 data 文件夹（里面有数据库、上传图片和浏览器登录状态）整个复制到新电脑的同位置就行；如果想连 AI 钥匙和自定义设置一起带走，顺手把本机配置文件也一并复制过去（注意妥善保管，别发给别人）。",
      },
      {
        question: "怎么切换浅色、深色或跟随系统主题？",
        answer:
          "点左侧边栏顶部右侧的主题切换图标（太阳 / 月亮 / 显示器），就能在浅色、深色和跟随系统之间自由切换。窄屏下可先点左上角菜单展开。这个偏好只记在你当前的本机浏览器里。",
      },
      {
        question: "新手引导关掉了，怎么重新看一遍？",
        answer:
          "随时回到这个页面，点右上角「重新播放新手引导」或下方按钮，就能马上重新打开新手引导。",
      },
    ],
    action: {
      label: "重新看新手引导",
      target: "home",
      triggerTour: true,
    },
  },
];
