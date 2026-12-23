export const APP_VERSION = "0.1.0";

export interface AboutFeatureItem {
  title: string;
  description: string;
}

export interface StorageLocationItem {
  path: string;
  label: string;
  description: string;
}

export interface UsageBoundaryNotice {
  title: string;
  points: string[];
}

export interface OpenSourceCreditItem {
  name: string;
  license: string;
  copyright: string;
  summary: string;
  licenseText: string;
}

export interface AboutInfo {
  name: string;
  subtitle: string;
  version: string;
  description: string;
  features: AboutFeatureItem[];
  storageLocations: StorageLocationItem[];
  usageBoundary: UsageBoundaryNotice;
  openSourceCredits: OpenSourceCreditItem[];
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
  name: "NewMeet",
  subtitle: "本地私密的社交沙盘与沟通参谋",
  version: APP_VERSION,
  description:
    "面向个人长期自用的本地私密工具，支持 Windows 桌面版、Android 手机版与本机网页版。帮你记住每一次交流、理清自己的表达习惯，在聊前、聊中和聊后给出贴合你真实口气的建议。",
  features: [
    {
      title: "本地私有化，多端可用",
      description:
        "联系人、印象、聊天记录与图片全部保存在你自己的设备里，无需注册账号，也没有云端同步服务器。支持在电脑与手机间通过 .newmeet 数据包离线搬家。",
    },
    {
      title: "越聊越懂你",
      description:
        "导入聊天记录后自动整理经验、客观事实与印象更新提醒；未核实的推测会先标记为待验证，由你亲自确认。",
    },
    {
      title: "安静整理，三种实战场景",
      description:
        "支持「帮我想怎么回」「测测草稿」「对话复盘」三种用法，内置关系与沟通知识参考，按当前聊天情境自动匹配；社媒主页默认在后台安静整理，仅在需要登录或验证时轻轻提醒你。",
    },
    {
      title: "浅色 / 深色双主题",
      description:
        "支持浅色、深色与跟随系统自动切换，界面克制干净，适合长期在电脑或手机上使用。",
    },
  ],
  storageLocations: [
    {
      path: "本地档案库（应用数据目录 / 应用私有存储）",
      label: "联系人与聊天档案",
      description:
        "存放你的个人风格、联系人档案、待验证与已确认印象、聊天记录、记忆、经验和复盘记录；导入数据包前会自动留存最近 3 份安全备份。",
    },
    {
      path: "本地图片目录（应用数据目录 / 应用私有存储）",
      label: "截图与精选图片",
      description:
        "存放你主动粘贴或上传的聊天截图、朋友圈截图，以及社媒主页整理时保存的精选图片和视频关键帧。",
    },
    {
      path: "仅留在本机的社媒登录状态",
      label: "平台登录会话",
      description:
        "Windows 桌面版与网页版保存在独立的本机浏览器配置目录中，与你的日常浏览器完全隔离；Android 手机版保存在应用私有存储里，绝不随数据包导出。",
    },
    {
      path: "本机 AI 钥匙与配置",
      label: "钥匙与偏好设置",
      description:
        "只保存在当前设备本地，界面内仅显示打码摘要；导出 .newmeet 数据包时绝不会包含 AI 钥匙。",
    },
  ],
  usageBoundary: {
    title: "使用边界提醒",
    points: [
      "NewMeet 生成的所有解读、回复与复盘仅作个人日常沟通参考，不构成专业心理咨询、医疗诊断或法律意见，也不对现实关系结果做保证。",
      "如遇到人身安全威胁、家暴、跟踪骚扰、经济纠纷，或出现严重情绪崩溃与自伤念头，请停止依赖工具，第一时间拨打 110 / 120，并通过当地政府、妇联或司法行政机关官方渠道核实求助方式与专业机构。",
    ],
  },
  openSourceCredits: [
    {
      name: "goutoujunshi",
      license: "MIT License",
      copyright: "Copyright (c) 2026 powerycy",
      summary:
        "NewMeet 内置的关系沟通与情绪理解知识参考部分整理改编自开源项目 goutoujunshi，遵循 MIT 开源许可使用。",
      licenseText: `MIT License

Copyright (c) 2026 powerycy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
    },
  ],
};

export const PRIVACY_POLICY: PrivacyPolicy = {
  updatedAt: "2026-12-23",
  tldr: [
    "联系人、印象、聊天记录与本地图片只存在你自己的设备上，没有云端账号与后台收集。",
    "导出 .newmeet 数据包内含私密聊天与印象，请妥善保管；AI 钥匙绝不会被打包导出。",
    "平台登录状态仅留在本机；采集运行记录默认隐藏，仅在你手动开启「调试模式」时在本地显示。",
  ],
  sections: [
    {
      id: "storage",
      title: "1. 你的数据存在哪里",
      paragraphs: [
        "NewMeet 是纯本地自用工具，没有注册登录体系，没有开发者托管的云端数据库或同步服务器，也没有任何使用统计、错误上报或用户行为收集。",
        "无论你使用 Windows 桌面版、Android 手机版还是本机网页版，全部资料都严格保存在当前设备上：",
      ],
      bullets: [
        "联系人、印象、聊天记录与记忆：保存在本机应用数据目录（Windows 桌面版与网页版）或应用私有存储（Android 手机版）的本地档案库中。",
        "截图与精选媒体：你上传的截图，以及社媒整理时截取的公开图片或视频关键帧，仅保存在本机的本地图片目录或应用私有存储中。",
        "平台登录状态：你在抖音、小红书或微博的登录状态仅留在本机——Android 手机版保存在应用私有存储中，Windows 桌面版与网页版保存在独立的本机浏览器配置目录中，不读取你的日常浏览器数据。",
        "本机 AI 钥匙与界面偏好：你填写的 AI 钥匙、服务地址、模型名以及浅色/深色主题、新手引导记录和调试模式开关，均只保存在当前设备本地。",
      ],
    },
    {
      id: "network",
      title: "2. 什么时候会联网、数据发给谁",
      paragraphs: [
        "平时浏览已有档案、查看聊天记录和记忆时，数据只在你本机读写，不会向外发送。只有当你主动触发以下操作时，程序才会发起必要的网络连接：",
      ],
      bullets: [
        "发起推演、风格提炼、印象整理或看图解析时：仅将本次操作所需的文字或截图，直接发往你自己填写的 AI 服务（默认 DeepSeek 官方服务，或你自定义的兼容地址）。不会经过任何第三方中转服务器。",
        "主动点击社媒主页整理时：程序默认在后台安静访问你填写的抖音、小红书或微博链接；只有遇到登录墙、扫码或安全验证时，才会轻轻提醒你点开电脑浏览器窗口或手机应用内网页亲自操作。程序不会绕过验证，也不会收集或上传你的账号密码。",
        "开启社媒深挖抓取图片或视频时：仅从对应平台允许的地址下载你选中的公开作品配图或视频，并在本地完成压缩与画面截取。",
        "手动点击「测试连接」或「测试看图连接」时：仅向你已保存的服务地址发送最小检测请求，用于确认钥匙和服务可用。",
        "内置关系与沟通参考、安全边界提醒均随应用保存在本机并在本地按情境匹配，不会额外联网下载，也不会单独上传你的聊天记录。",
      ],
    },
    {
      id: "backup",
      title: "3. 数据包（.newmeet）与换设备说明",
      paragraphs: [
        "为了方便你在电脑和手机之间迁移或定期留底，NewMeet 提供手动导出与导入 .newmeet 数据包功能：",
      ],
      bullets: [
        "导出文件包含你的个人风格、联系人档案、印象、聊天记录、记忆、经验和可选的本地图片，属于高度私密的个人资料，请妥善保存导出文件，切勿随意分享或上传至公开网盘。",
        "为了降低钥匙泄露风险，AI 钥匙绝不会写入 .newmeet 导出数据包；平台登录状态同样不会随数据包导出。",
        "导入数据包会替换当前设备里的现有数据；在覆盖前，程序会自动为当前数据留存一份安全备份（保留最近 3 份），避免误操作丢失。",
      ],
    },
    {
      id: "secrets",
      title: "4. 敏感信息与运行记录保护",
      paragraphs: [
        "AI 钥匙、本机图片和采集运行记录都做了严格的默认保护，尽量降低泄露与打扰风险：",
      ],
      bullets: [
        "你填写的 AI 钥匙只保存在本机，设置页面仅显示打码摘要，绝不在界面中亮出完整内容。",
        "不同来源的看图服务不会混用你的主钥匙：当你将看图服务地址改为与主服务不同的来源时，系统会严格禁止沿用 DeepSeek 主钥匙，必须单独填写对应钥匙。",
        "修改主服务地址来源时，不会自动沿用旧钥匙，避免误把钥匙发往其他服务。",
        "采集运行记录默认隐藏，不会在平时界面里堆叠技术细节；只有当你在「设置 → 高级 / 调试」中手动开启「调试模式」后，才会仅在当前设备本地显示，用于排查问题。",
        "本地图片仅通过本机受限路径读取，禁止跨目录访问；社媒采集记录不会长期保存外部图片或视频链接。",
      ],
    },
    {
      id: "control",
      title: "5. 你的控制权与数据清除",
      paragraphs: [
        "你对自己设备上的所有数据拥有完全控制权，可以随时查看、修改、导出备份或彻底删除。",
      ],
      bullets: [
        "应用内删除：你可以在界面里随时删除单条客观事实、单条实战经验、单条印象，或直接删除整位联系人（删除联系人会同步清除其全部聊天归档、印象与记录）。",
        "彻底清空与卸载：Windows 桌面版可在「设置 → 高级 / 调试」中点击「打开文件夹」查看本地数据目录，网页版会显示数据目录路径，关闭程序后将其删除即可彻底清空；Android 手机版直接在系统应用设置里清除应用数据或卸载即可完整清除。",
        "备份安全提示：如需留底或换机，请使用「设置 → 数据备份与迁移」手动导出 .newmeet 数据包并妥善离线保管。",
      ],
    },
  ],
};
