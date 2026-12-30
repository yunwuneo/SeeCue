import { APP_BUILD, APP_VERSION } from "@/lib/app-version";
import type { AboutTabKey, AppView } from "@/lib/app-nav";
import type { SettingsSectionId } from "@/lib/settings-nav";

export type GuideDiagramId =
  | "ask-loop"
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
  version: APP_VERSION,
  build: APP_BUILD,
  updatedAt: "2026-12-30",
} as const;

export const GUIDE_GROUPS: GuideGroup[] = [
  { key: "start", label: "开始使用" },
  { key: "workflow", label: "日常用法" },
  { key: "advanced", label: "设置与隐私" },
  { key: "faq", label: "常见问题" },
];

export const USER_GUIDE_SECTIONS: GuideSection[] = [
  {
    id: "ask-seecue",
    group: "start",
    navLabel: "问问 SeeCue",
    title: "打开就能聊，有事直接「问问 SeeCue」",
    summary:
      "不知道先点哪，或者想一次把事办完，直接在「问问 SeeCue」里像和朋友发消息一样说就行。它会结合你存过的联系人档案、记忆和说话风格，把建议和卡片直接送到对话里。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "ask-loop",
    diagramCaption:
      "自然说、贴图或发链接 → 结合档案与风格给出卡片 → 一键直达对应板块。",
    steps: [
      {
        title: "直接说需求，或者贴聊天截图",
        detail:
          "你可以直接打字说「我要和某某聊周末约饭，怎么回」，也可以直接粘贴或选择微信聊天截图。它会自动翻出对方以前的印象、记住的小事和你平时的口吻，马上给出语气解读和顺口回复。",
        tip: "首次使用前，只需在「设置 → AI 连接」填好 DeepSeek API Key 并测试通过（默认使用 deepseek-flash），文字对话和看懂截图都能用。",
      },
      {
        title: "发一条主页链接，让它帮你读懂对方",
        detail:
          "把对方的抖音、小红书或微博主页链接直接发进对话里，它会帮你检查链接并开始读取公开内容，整理出初始印象和参考卡片。遇到需要登录或验证时，也会轻轻提醒你亲手完成。",
      },
      {
        title: "一句话记住细节、更新印象或调整风格",
        detail:
          "聊完想顺手归档时，可以直接告诉它「帮我记住 TA 不吃香菜」「把刚才那条印象更新一下」或者「照着这几段聊天调整我的说话风格」，一句话就能直达对应板块或办完事。",
      },
      {
        title: "结果直接变成可点的卡片和直达链接",
        detail:
          "军师建议、档案变更和各种操作都会以清晰卡片出现在对话里。点句子里的链接或卡片底部的入口，就能一键跳到对应的联系人、TA 的印象档案、记忆本或设置页。",
      },
    ],
    tips: [
      "涉及删除联系人或覆盖你的说话风格这类重要改动前，都会先弹出确认卡片请你点确认再执行。",
      "打开软件默认就在「问问」（电脑端左侧栏首位「问问 SeeCue」，手机端底栏首位「问问」），旁边就是专注快速贴图求助的「召唤军师」（手机端底栏点「军师」）。",
      "你在「问问」里聊过的内容和发给它的图片同样默认只保存在你自己的设备本地，没有开发者云端账号。",
    ],
    action: {
      label: "去问问 SeeCue",
      target: "agent",
    },
  },
  {
    id: "quick-start",
    group: "start",
    navLabel: "快速上手",
    title: "打开就能用，也可以直接「召唤军师」",
    summary:
      "SeeCue 的核心很简单：贴一段聊天，读懂 TA 的潜台词，拿到贴合你口吻的回复；常聊的人还可以顺手存进档案，越聊越懂你们。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "quick-loop",
    diagramCaption: "贴图或贴字 → See 读懂潜台词 → Cue 三档顺口回 → 想长期记再存进 TA 的档案。",
    steps: [
      {
        title: "召唤军师：贴进来就能回",
        detail:
          "打开软件默认在「问问」（电脑端左侧栏首位「问问 SeeCue」，手机端底栏首位「问问」），旁边就是「召唤军师」（手机端在底部点「军师」）。直接粘贴聊天文字或微信截图，几秒钟就能帮你读出 TA 这句话的潜台词和语气温度，并给出 3 档不同分寸、可以直接发出去的回复建议。",
        tip: "首次使用前，只需在「设置 → AI 连接」填好 DeepSeek API Key 并测试通过；默认使用 deepseek-flash，文字分析和看截图都能同时搞定。",
      },
      {
        title: "想长期跟进，顺手收进联系人",
        detail:
          "如果这位 TA 以后还会常聊，就在建议结果里点「归给已有联系人」或「新建 TA 并保存」，把这段对话和建议留进 TA 的档案，以后续聊会自动带上背景。",
      },
      {
        title: "想要更像你的口吻，补一下「我的」",
        detail:
          "去「我的说话风格」（电脑端左侧边栏 / 手机端底部「我的」）写几句你平时的聊天习惯，或者贴几段自己的原话。之后每一次给建议，SeeCue 都会尽量贴着你的说话节奏来写。",
      },
    ],
    tips: [
      "Android 手机端底部固定有 5 项入口：「问问 / 军师 / 联系人 / 我的 / 设置」，点进去后会展开详情页，点左上角返回按钮或使用系统返回手势即可回到上一层；iPhone 端通过底部标签栏切换核心板块。",
      "所有聊天记录、截图、问问对话和笔记默认都只留在你自己的设备里，没有开发者云端账号，也不用担心别人看见。",
      "随时想重新过一遍新手引导：电脑端可点本页右上角「重新播放新手引导」或侧边栏底部的指南针图标；手机端可在「设置」里点「重看新手引导」，或在本页右上角点「重播引导」。",
    ],
    action: {
      label: "去召唤军师",
      target: "cue",
    },
  },
  {
    id: "self-style",
    group: "start",
    navLabel: "让回复像你说话",
    title: "教会它你的说话方式",
    summary:
      "觉得 AI 写的话「不像自己」，多半是因为它还不认识你。在「我的说话风格」（电脑端左侧边栏 / 手机端底部「我的」）里稍微交代一下口吻习惯，给出来的句子就会顺口很多。",
    updatedAt: USER_GUIDE_META.updatedAt,
    steps: [
      {
        title: "写清平时发消息的小习惯",
        detail:
          "比如你习惯发短句还是长段、爱不爱打句号、一次喜欢连发几条、常用哪些口头禅、表情多不多，以及你平时开玩笑是什么分寸。",
      },
      {
        title: "贴几段旧聊天，让它帮你省力归纳",
        detail:
          "不想自己一条条总结，就点「导入素材 → 聊天记录」，贴几段以前的聊天（建议标出「我：」）。它会自动整理你的说话特点，并挑出适合留作参考的原话。看过草稿觉得对，再点保存。",
      },
      {
        title: "写明「绝对不说的话」",
        detail:
          "把你平时打死都不会发的表达写清楚，比如「别叫亲爱的」「别写超过三行的道理」「别用波浪号」。写得越直白，建议越不容易跑偏。",
      },
      {
        title: "攒几句「我的原话示例」当范例",
        detail:
          "记下你觉得聊得自然、很有自己味道的高光回复，顺带写上当时 TA 说了什么。下次帮你起草时，它会照着你的节奏找感觉。",
      },
      {
        title: "想让它更懂你，再补充生活日常",
        detail:
          "你也可以贴入自己的抖音、小红书或微博主页链接，补充平时喜欢的兴趣和生活气质。确认要留下的条目后才会合并进来，不会盖掉你私聊时的说话习惯。",
      },
    ],
    tips: [
      "平时私聊很随性、但发动态偏文艺也没关系。SeeCue 会优先按你的私聊习惯写回复，不会把文案腔带进聊天里。",
    ],
    action: {
      label: "去完善我的风格",
      target: "self",
    },
  },
  {
    id: "workbench",
    group: "workflow",
    navLabel: "联系人与三种场景",
    title: "先看 TA 的近况，再选帮我回 / 发前看看 / 聊后复盘",
    summary:
      "点开一位联系人，会先来到 TA 的概览页：一眼看清当前关系、印象与避坑提醒、最近建议和快捷入口。想直接沟通时点进对应场景，默认是清爽的空白输入框，旧记录需要时再点开看。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "workbench-modes",
    diagramCaption: "先看联系人概览 → 收到消息选「帮我回」，怕发错选「发前看看」，聊完想复盘选「聊后复盘」。",
    steps: [
      {
        title: "联系人概览页：一屏看清 TA 的状态",
        detail:
          "顶部可以直接切关系阶段、改目标或备注；中间的计数条点一下就能打开对应的「印象」「记忆」「军师记录」。下面还会把最关键的避坑提醒、初步印象、最近建议和「读 TA 主页 / 导入聊天 / 问问 SeeCue」快捷入口放在顺手的位置。",
      },
      {
        title: "帮我回（刚收到 TA 的消息）",
        detail:
          "点「帮我回」进入干净的新建输入页。贴上 TA 的话或截图，先帮你看清潜台词和当下情绪温度，再给 3 档不同分寸的回复思路，并按你的口吻写出可以直接发的句子。",
      },
      {
        title: "发前看看（写好了怕说错）",
        detail:
          "心里已经有想发的话，但担心太用力、显得油腻或不小心冷场时用它。把背景和草稿分开填，它会提前模拟 TA 在不同心情下可能的反应，并标出容易踩坑的地方。",
      },
      {
        title: "聊后复盘（刚聊完一段）",
        detail:
          "一段聊天聊冷了，或者觉得某句接得特别好，就选「聊后复盘」。它会帮你找到情绪转折点，说清哪里加分哪里失分，并挑出以后用得上的小经验，点一下就能存进记忆。",
      },
      {
        title: "旧记录不挡路，随时能回看",
        detail:
          "每次点进场景工作台都会从空白开始，方便你马上贴新消息。想翻上次的结果，可以在概览页的「最近建议」里直接点开，或在空白页底部点「查看上次记录」，也能随时点左上角 TA 的名字回到概览页。",
      },
      {
        title: "懒得打字？直接粘贴或选截图",
        detail:
          "电脑端在输入框按 Ctrl/⌘ + V 就能直接粘贴聊天截图；手机端直接从相册选图。它会自动分清哪边是 TA、哪边是你，也能看懂引用回复。",
      },
    ],
    tips: [
      "微信截图尽量截完整上下几句，对语气和温度的判断会稳很多。",
      "拿到建议后可以顺手改一两个平时爱用的词，发出去会更像你自己。",
    ],
  },
  {
    id: "contact-profile",
    group: "workflow",
    navLabel: "TA 的档案抽屉",
    title: "右上角「TA 的档案」一站管全",
    summary:
      "在联系人概览页或场景工作台里，点右上角「TA 的档案」抽屉（也可以直接点概览页的计数条或提醒条），就能在同一处查看「印象」「记忆」和「军师记录」。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "profile-evolution",
    diagramCaption: "读 TA 主页得来的只是「待验证」印象，经过真实聊天核对后，由你决定标为「已确认」或「已停用」。",
    steps: [
      {
        title: "「印象」：分清已确认与待验证",
        detail:
          "点「读 TA 主页」贴入抖音、小红书或微博链接，或者直接贴朋友圈文字与截图，就能整理出初步印象。你可以直接选择每个板块要读多少条（快速 20、标准 60、深度 200、全部或自定义），刚整理出来的条目会先归为「待验证」，提醒你主页公开内容不一定等于全部真实的 TA。",
        tip: "读主页默认在后台安静完成，不会动不动弹窗口打扰你；内容比较多时会重点细读最近 20 条、其余自动归档提炼，途中随时可以点「就到这里，先保存」。",
      },
      {
        title: "遇到登录或安全验证时，再由你手动处理",
        detail:
          "只有平台要求登录、扫码或做验证时，界面才会轻轻提醒你；你也可以提前在「设置 → 读 TA 主页」里手动登录抖音、小红书或微博。Windows 桌面版和网页版会弹出独立窗口，完成后关掉窗口即可自动保留登录状态；Mac、iPhone 和 Android 端会打开应用内网页供你亲手完成。",
      },
      {
        title: "真实聊天核对后，更新为「已确认」或「已停用」",
        detail:
          "随着聊天变多，发现某条待验证印象确实靠谱，就点确认升级为「已确认」；发现本人跟以前想的完全不一样，就标为「已停用」或直接删掉。下次问军师时，SeeCue 会优先参考「已确认」的内容。",
      },
      {
        title: "随时切换「记忆」与「军师记录」",
        detail:
          "同一个抽屉里，切到「记忆」可以查看避坑与有效经验、记住的小事和聊过的记录；切到「军师记录」可以翻回以前每一次问过的分析结果和回复建议。",
      },
    ],
    tips: [
      "没公开的喜欢或收藏会安静标为私密，不是出错，不用担心。",
      "读取中途觉得已经够用了，随时点「就到这里，先保存」，已读到的内容会完整留下来。",
      "发现明显的误判，果断标成「已停用」或删掉，后面的建议反而会更准。",
    ],
    action: {
      label: "去看看联系人",
      target: "contact",
    },
  },
  {
    id: "memory",
    group: "workflow",
    navLabel: "记忆与越聊越懂",
    title: "把聊完的天变成以后用得上的小本本",
    summary:
      "在「TA 的档案 → 记忆」里把刚聊完的天导进来，系统会帮你理出重点，下次找话题或拿分寸时自动带上。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "memory-loop",
    diagramCaption: "导入聊天记录 → 自动整理避坑经验、记住的小事与新印象变化 → 反哺下次建议。",
    steps: [
      {
        title: "导入刚聊完的记录",
        detail:
          "在「记忆 → 聊过的记录」里点导入，可以粘贴文字，也可以直接粘贴或选择聊天截图。如果识别反了你和 TA，点一下「互换双方」就能立刻改过来。",
      },
      {
        title: "避坑与有效经验",
        detail:
          "会自动分成「有效」（比如哪种玩笑 TA 很吃这一套）和「避坑」（比如哪些话题一提就容易冷场）。你也可以在「聊后复盘」的结果里顺手收藏进来。",
      },
      {
        title: "记住的小事",
        detail:
          "TA 顺口提过的爱吃什么、周末常去哪、最近在忙什么、养没养宠物，都会收进「记住的小事」，以后想开话题随手就能接上。",
      },
      {
        title: "新印象变化提醒",
        detail:
          "当新聊天里出现了和旧印象对得上、或者明显矛盾的线索时，会先弹出新印象变化提醒，等你亲手点一下确认才会更新档案，绝不擅自把你的记录改乱。",
      },
    ],
    tips: [
      "单条经验、小事、印象或整位联系人都能随时删除，记歪了删掉就行。",
    ],
  },
  {
    id: "backup",
    group: "advanced",
    navLabel: "换设备与备份",
    title: "iCloud 自动同步或 .seecue 离线数据包",
    summary:
      "在 Apple 设备（iPhone / iPad / Mac）之间可以直接开启个人 iCloud 自动同步；跨 Apple、Windows、Android 和网页版搬家，或者定期留个底，就用 .seecue 离线数据包（同时兼容旧版 .newmeet 数据包）。",
    updatedAt: USER_GUIDE_META.updatedAt,
    steps: [
      {
        title: "Apple 设备之间：按需开启 iCloud 自动同步",
        detail:
          "在 iPhone、iPad 或 Mac 上打开「设置 → 数据与备份」，就可以开启个人 iCloud 自动同步（默认关闭）。开启后，资料只会同步到你自己的私人 iCloud 空间，不经过任何开发者服务器。",
        tip: "API Key 和社交平台登录状态不会上传到 iCloud，新设备上按需重新填写和登录即可。",
      },
      {
        title: "导出 .seecue 离线数据包",
        detail:
          "想在 Apple、Windows、Android 和网页版之间迁移，或想留一份离线备份时，打开「设置 → 数据与备份」点「导出」。你可以按需勾选是否连图片一起打包（不带图片会更小更快）。打包后会生成一个 .seecue 文件，交给你自己离线保管。",
        tip: "为了安全，API Key 永不会被打包进导出文件。换到新设备后重新填一次即可。",
      },
      {
        title: "在另一台设备上导入（兼容 .newmeet）",
        detail:
          "在新设备的「设置 → 数据与备份」里点「导入」，选中刚才的 .seecue 文件（如果你之前留有旧版 .newmeet 数据包，也可以直接选中导入）。导入前会先给你看包里的内容数量，确认无误再开始。",
      },
      {
        title: "恢复前会自动先留一份底",
        detail:
          "确认导入后，数据包里的内容会替换当前设备里的现有数据；在覆盖之前，程序会自动把原有数据另存一份安全备份（保留最近 3 份），避免误操作丢失。",
      },
    ],
    tips: [
      "导出的 .seecue 文件里含有你的私密聊天记录和联系人印象，请像保管私密日记一样收好，不要随手发给别人。",
      "抖音、小红书、微博的登录状态只留在当前设备本机，不会随数据包或 iCloud 一起带走。",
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
    title: "四个设置分区与隐私边界",
    summary:
      "设置页精简为「AI 连接」「读 TA 主页」「数据与备份」「存储与更多」四个清晰板块，什么时候会联网、数据存在哪，一眼就能看明白。",
    updatedAt: USER_GUIDE_META.updatedAt,
    diagramId: "privacy-boundary",
    diagramCaption:
      "聊天、截图与笔记默认只留在你自己的设备里；只有你主动触发分析、读主页、手动导出，或开启 Apple 端私人 iCloud 同步时才会离开本机。",
    steps: [
      {
        title: "AI 连接",
        detail:
          "填入 DeepSeek API Key 并点「测试连接」即可同时支持文字分析和看懂截图（默认使用 deepseek-flash 模型）。如果你想用别家服务，也可以切到「其他服务」填写对应的地址与模型；或者展开「独立看图服务（可选）」单独填写看图 API Key。",
      },
      {
        title: "读 TA 主页",
        detail:
          "顶部支持提前手动登录抖音、小红书或微博，登录状态仅保存在本机并可随时清除；下方用于调整每次整理时重点看多少条配图、每条看几张图，以及是否截取视频画面。每个板块要读多少条内容，可以直接在粘贴链接的下方随时切换（快速 20 / 标准 60 / 深度 200 / 全部 / 自定义）。",
      },
      {
        title: "数据与备份",
        detail:
          "集中处理导出和导入 .seecue 数据包（完美兼容旧版 .newmeet 数据包），跨平台通过 .seecue 离线迁移或定期留底。在 Apple 设备上还可在此开启个人 iCloud 云同步（默认关闭）。导出包和同步内容均绝不含 API Key。",
      },
      {
        title: "存储与更多",
        detail:
          "里面有本地数据目录入口、桌面端主题切换、默认关闭的「调试模式」，以及最底部的「危险操作 → 清除本地所有数据」（输入「清除」确认后可一键清空这台设备上的资料，并可按需选择是否同时清除 API Key 或社交平台登录状态）。这里和「关于」页都能查看当前版本号与内部编号，点一下就能复制。",
      },
    ],
    tips: [
      "在界面里 API Key 会自动打码显示，不会把完整内容亮在屏幕上。",
      "想看完整、直白的隐私承诺和本机存储位置，可以点下面前往「关于与隐私」。",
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
        question: "不想先建联系人，能直接问怎么回吗？",
        answer:
          "可以。打开软件默认在「问问」（桌面侧栏首位「问问 SeeCue」，移动底栏首位「问问」），直接打字、贴截图或发链接就能问；旁边就是「召唤军师」（手机端底栏点「军师」），粘贴聊天文字或截图就能拿到潜台词解读和 3 档回复建议。觉得以后还会常聊，再一键归给已有联系人或新建 TA 并保存。",
      },
      {
        question: "手机端怎么切换页面和返回？",
        answer:
          "Android 手机端底部固定有 5 项入口：「问问 / 军师 / 联系人 / 我的 / 设置」。点进某位联系人、某项设置或帮助页面后会进入详情页，点左上角返回按钮或使用系统返回键 / 边缘返回手势就能退回上一层；iPhone 端通过底部标签栏切换核心板块。",
      },
      {
        question: "为什么给出来的回复不够像我平时说话？",
        answer:
          "大概率是「我的说话风格」（电脑端左侧边栏 / 手机端底部「我的」）里还太空。去写清平时的句长、标点和口头禅，补上「绝对不说的话」，再贴几句「我的原话示例」当范例，语气马上就会自然很多。",
      },
      {
        question: "读小红书、抖音主页时提示要登录或验证怎么办？",
        answer:
          "你也可以提前在「设置 → 读 TA 主页」手动登录抖音、小红书或微博，登录状态仅保存在本机。平时读主页默认在后台安静进行，软件不会绕过验证，也不会收集你的账号密码。看到轻提醒时点一下按钮，Windows 桌面版和网页版会打开独立授权窗口，Mac、iPhone 和 Android 端会打开应用内网页。你亲手完成登录或验证后，在桌面浏览器窗口里可以直接点确认或关掉窗口，程序会自动切回后台检查并继续读取；如果还没检测到完成，界面会温和提示你重新打开窗口。",
      },
      {
        question: "对方主页有几百条动态，读取会不会等很久？",
        answer:
          "可以在链接框下面按需选择「快速 20」「标准 60」「深度 200」「全部」或「自定义」。读取内容较多时，程序会重点细读最近 20 条，更早的历史内容会分段归档提炼，避免漫长等待；读取过程中只要已经读到至少 1 条，随时可以点「就到这里，先保存」，不会白等。",
      },
      {
        question: "想看读主页卡在哪了，去哪找运行过程？",
        answer:
          "平时为了界面清爽，运行记录默认隐藏。你可以在「设置 → 存储与更多」里临时开启「调试模式」，看完或打开可见窗口处理好后再关掉就行。",
      },
      {
        question: "粘贴截图提示看图没配好怎么办？",
        answer:
          "先去「设置 → AI 连接」确认 DeepSeek API Key 已填好并点过保存；如果你单独填过别家看图服务，确认它的独立看图 API Key 也已保存。点一下「测试连接」就能立刻看出原因。",
      },
      {
        question: "以前导出的 .newmeet 数据包还能用吗？",
        answer:
          "可以。新版导出统一使用 .seecue 数据包，但在「设置 → 数据与备份」里导入时，完全兼容读取旧版 .newmeet 数据包。注意导出包里永不含 API Key，导入后在新设备上重新填一次即可。",
      },
      {
        question: "怎么切换温润浅色、暖炭深色或跟随系统主题？",
        answer:
          "Windows 桌面端和网页端可在侧边栏或「设置 → 存储与更多」切换，macOS 端可在「设置 → 存储与更多」切换；Android / iOS 手机端可在「设置」首页的「外观主题」里直接切换。偏好只记在你当前的设备上，窗口与导航外观也会随之同步。",
      },
      {
        question: "新手引导关掉了，怎么重新看一遍？",
        answer:
          "电脑端随时回到本页点右上角「重新播放新手引导」或下方按钮；手机端可以在「设置」里点「重看新手引导」，或在本页右上角点「重播引导」。",
      },
    ],
    action: {
      label: "重新看新手引导",
      target: "agent",
      triggerTour: true,
    },
  },
];
