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
    "你在「问问」里聊过的内容与发给它的图片，以及联系人、印象和聊天记录，默认只存在你自己的设备上；没有开发者服务器，也不会偷偷收集任何信息。",
    "在 Apple 设备（iPhone / iPad / Mac）上，你可以按需开启个人 iCloud 同步（默认关闭，只存进你自己的私人 iCloud 空间）；网页、Windows 与 Android 版仍为纯本机保存，通过 .seecue 数据包离线搬家（兼容旧版 .newmeet）。",
    "无论是否开启同步或导出数据包，你的 API Key 与平台登录状态都绝不会离开当前设备；运行记录默认隐藏，仅在你手动开启「调试模式」时才在本地显示。",
  ],
  sections: [
    {
      id: "storage",
      title: "1. 你的数据存在哪里",
      paragraphs: [
        "SeeCue 是以本地保存为主的个人自用工具，没有注册登录体系，没有开发者托管的云端数据库或同步服务器，也没有任何使用统计、错误上报或用户行为收集。",
        "网页、Windows 与 Android 版的所有资料都严格保存在当前设备本地；Apple 端（iPhone / iPad / Mac）默认同样只存本机，仅在你手动开启后才会通过你自己的私人 iCloud 空间在多台 Apple 设备间同步：",
      ],
      bullets: [
        "「问问」对话、联系人、印象、聊天记录与记忆：保存在本机应用数据目录（Windows / macOS 桌面版与网页版）或应用私有存储（Android / iOS 手机版）中。",
        "截图与精选图片：你在「问问」里发送或在其他页面上传的截图，以及读 TA 主页时截取的公开图片或视频画面，仅保存在本机的本地图片目录或应用私有存储中。",
        "可选的个人 iCloud 同步（仅限 Apple 端）：iPhone、iPad 与 Mac 版提供默认关闭的 iCloud 同步开关。开启后，你的档案、记忆、对话和相关图片只会同步到你本人 Apple 账号下的私人 iCloud 空间，不经过任何开发者服务器；API Key 与社交平台登录状态绝不上传。",
        "平台登录状态：你在抖音、小红书或微博的登录状态仅留在本机（可在「设置 → 读 TA 主页」中手动登录或随时清除）——Mac、iPhone 与 Android 客户端保存在各自的应用私有存储中，Windows 桌面版与网页版保存在独立的本机浏览器配置目录中，不读取你的日常浏览器数据。",
        "本机 API Key 与界面偏好：你填写的 API Key、服务地址、浅色/深色主题、新手引导记录和调试模式开关，均只保存在当前设备本地。",
      ],
    },
    {
      id: "network",
      title: "2. 什么时候会联网、数据发给谁",
      paragraphs: [
        "平时翻看已有档案、聊天记录和记忆时，数据只在你本机读写，不会向外发送。只有当你主动操作（或手动开启了 Apple 端 iCloud 同步）时，程序才会发起必要的网络连接：",
      ],
      bullets: [
        "在「问问」里发消息或发图片，或发起召唤军师、帮我回、发前看看、聊后复盘、整理说话习惯、看图识别时：仅将本次操作所需的文字或截图，直接发往你自己填写的 AI 服务（默认 DeepSeek 官方服务，默认模型 deepseek-flash，或你自定义的兼容地址），不会经过任何第三方中转。",
        "主动点击「读 TA 主页」时：程序默认在后台安静访问你填写的抖音、小红书或微博链接；只有遇到登录墙、扫码或安全验证时，才会轻轻提醒你点开独立浏览器窗口或应用内网页亲手操作。程序不会绕过验证，也不会收集或上传你的账号密码。",
        "读取主页配图或视频画面时：仅从对应平台允许的地址下载你选中的公开内容，并在本地完成压缩与画面截取。",
        "手动开启 Apple 端 iCloud 同步时：仅在你的 iPhone、iPad 与 Mac 与你自己的私人 iCloud 空间之间同步资料，不会发往开发者或任何第三方，也不会包含 API Key 与平台登录状态。",
        "手动点击「测试连接」时：仅向你已保存的服务地址发送最小检测请求，用于确认 API Key 和服务可用。",
      ],
    },
    {
      id: "backup",
      title: "3. 数据包（.seecue）与换设备说明",
      paragraphs: [
        "为了方便你在电脑和手机之间搬家或定期留底，SeeCue 提供手动导出与导入 .seecue 数据包功能，并完全兼容导入旧版 .newmeet 数据包：",
      ],
      bullets: [
        "导出文件包含你在「问问」里聊过的内容与发给它的图片，以及说话习惯、联系人档案、印象、聊天记录、记忆和经验，属于高度私密的个人资料，请妥善保存，切勿随意分享或上传至公开网盘。",
        "为了降低泄露风险，API Key 绝不会写入导出数据包；平台登录状态同样不会随数据包导出。",
        "导入数据包会替换当前设备里的现有数据；在覆盖前，程序会自动为当前数据留存一份安全备份（保留最近 3 份），避免误操作丢失。",
      ],
    },
    {
      id: "secrets",
      title: "4. 敏感信息与运行记录保护",
      paragraphs: [
        "API Key、本机图片和运行记录都做了严格的默认保护，尽量降低泄露与打扰风险：",
      ],
      bullets: [
        "你填写的 API Key 只保存在本机，设置页面仅显示打码摘要，绝不在界面中亮出完整内容。",
        "不同来源的看图服务不会混用你的主服务 API Key：当你将看图服务地址改为与主服务不同的来源时，系统会禁止沿用 DeepSeek 主服务 API Key，必须单独填写对应 API Key。",
        "修改主服务地址来源时，不会自动沿用旧 API Key，避免误发往其他服务。",
        "运行记录默认隐藏，不会在平时界面里堆叠技术细节；只有当你在「设置 → 存储与更多」中手动开启「调试模式」后，才会仅在当前设备本地显示。",
        "本地图片仅通过本机受限路径读取，禁止跨目录访问；读主页记录不会长期保存外部图片或视频链接。",
      ],
    },
    {
      id: "control",
      title: "5. 你的控制权与数据清除",
      paragraphs: [
        "你对自己设备上的所有数据拥有完全控制权，可以随时查看、修改、导出备份或彻底删除。",
      ],
      bullets: [
        "应用内删除与确认：你可以在界面里随时删除单段「问问」对话、单条记住的小事、单条经验、单条印象，或直接删除整位联系人（删除联系人会同步清除其全部聊天记录、印象与军师记录）。在「问问」里涉及删除联系人或覆盖你的说话风格等重要操作时，都会先弹出确认卡片请你亲手确认。",
        "一键清除本地所有数据：你随时可以在「设置 → 存储与更多」最底部的「危险操作」中点击「清除数据…」，输入「清除」确认后永久删除这台设备上的全部联系人、对话、图片与自动留底备份，并可按需勾选是否同时清除 API Key 或社交平台登录状态。若 Apple 端此前开启了 iCloud 同步，仅清除本机数据并暂停本机同步，云端与其他设备上的资料不受影响。",
        "备份安全提示：如需留底或换机，请使用「设置 → 数据与备份」手动导出 .seecue 数据包并妥善离线保管。",
      ],
    },
  ],
};
