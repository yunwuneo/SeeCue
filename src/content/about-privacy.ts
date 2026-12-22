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

export interface AboutInfo {
  name: string;
  subtitle: string;
  version: string;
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
  name: "NewMeet",
  subtitle: "本地私密的社交沙盘与沟通参谋",
  version: APP_VERSION,
  description:
    "面向个人长期自用的本地桌面化 Web 工具。帮你记住每一次交流、理清自己的表达习惯，在聊前、聊中和聊后给出贴合你真实口气的建议。",
  features: [
    {
      title: "本地私有化",
      description:
        "数据、截图与浏览器登录状态全部保存在你自己的电脑里，无需注册账号，也没有云端同步服务器。",
    },
    {
      title: "越聊越懂你",
      description:
        "导入聊天记录后自动整理经验、客观事实与印象更新提醒；未核实的推测会先标记为待验证，由你亲自确认。",
    },
    {
      title: "三种实战场景",
      description:
        "支持「帮我想怎么回」「测测草稿怕踩雷」「对话复盘」三种用法，可以直接粘贴文字或聊天截图。",
    },
    {
      title: "浅色 / 深色双主题",
      description:
        "支持浅色、深色与跟随系统自动切换，界面克制干净，适合长期在电脑前使用。",
    },
  ],
  storageLocations: [
    {
      path: "./data/social-crm.db",
      label: "本地数据库",
      description:
        "存放你的个人风格、联系人档案、待验证与已确认印象、聊天记录、记忆、经验和复盘记录（本地档案库文件）。",
    },
    {
      path: "./data/uploads",
      label: "图片与媒体目录",
      description:
        "存放你主动粘贴或上传的聊天截图、朋友圈截图，以及社媒主页深挖时保存的精选图片和视频关键帧。",
    },
    {
      path: "./data/social-browser",
      label: "内建浏览器缓存目录",
      description:
        "存放可见采集浏览器访问抖音、小红书、微博时的登录状态与缓存，与你的日常浏览器完全隔离。",
    },
    {
      path: ".env.local",
      label: "本地配置与密钥文件",
      description:
        "存放你填写的 AI 密钥、服务地址、模型名称和自定义目录路径；界面内仅显示打码摘要。",
    },
  ],
};

export const PRIVACY_POLICY: PrivacyPolicy = {
  updatedAt: "2026-12-22",
  tldr: [
    "聊天记录、截图与笔记只存在你自己电脑本地，没有云端账号与后台收集。",
    "仅在你主动点分析或采集时，才会连接你亲自配置的 AI 服务或打开你输入的社媒链接。",
    "随时可单条删除；关闭程序后删除本地 data 目录与 .env.local 即可彻底清空。",
  ],
  sections: [
    {
      id: "storage",
      title: "1. 你的数据存在哪里",
      paragraphs: [
        "NewMeet 是纯本地自用工具，没有注册登录体系，没有开发者托管的云端数据库或同步服务器，也没有任何使用统计、错误上报或用户行为收集。",
        "你的全部资料仅保存在运行本程序的电脑上，具体分布如下：",
      ],
      bullets: [
        "本地档案库文件（默认 ./data/social-crm.db）：保存个人风格、联系人档案、聊天记录、记忆、经验与推演历史。",
        "本地图片目录（默认 ./data/uploads）：保存你上传的截图以及社媒整理时截取的公开图片或视频关键帧。",
        "内建浏览器登录缓存目录（默认 ./data/social-browser）：保存你在可见浏览器窗口中登录抖音、小红书或微博的登录状态，不读取你的日常浏览器数据。",
        "本地配置文件（.env.local）：保存你亲自填写的 AI 密钥、接口地址与模型名。",
        "当前浏览器的本地存储偏好：保存浅色/深色主题、新手引导记录以及界面常用偏好（如导入方式选择）；社媒采集期间临时保存任务编号并在结束后清除，不上传至任何服务器。",
      ],
    },
    {
      id: "network",
      title: "2. 什么时候会联网、数据发给谁",
      paragraphs: [
        "平时浏览已有档案、查看聊天记录和记忆时，数据只在你本机读写，不会向外发送。只有当你主动触发以下操作时，程序才会发起必要的网络连接：",
      ],
      bullets: [
        "发起推演、风格提炼、印象整理或看图解析时：仅将本次操作所需的文字或截图，直接发往你自己填写的 AI 服务（默认 DeepSeek 官方接口 api.deepseek.com，或你自定义的兼容地址）。不会经过任何第三方中转服务器。",
        "主动点击社媒主页整理时：通过你电脑上的可见浏览器直接访问你填写的抖音、小红书或微博链接。遇到登录墙或验证码时，程序会暂停并交由你亲自操作，不会绕过验证，也不会收集或上传你的账号密码。",
        "开启社媒深挖抓取图片或视频时：仅从对应平台允许的媒体域名下载你选中的公开作品配图/视频，并在本地完成压缩与关键帧提取。",
        "手动点击「测试 DeepSeek 连接」或「测试视觉接口连接」时：仅向你已保存的接口地址发送最小检测请求，用于确认密钥和服务可用；首次保存或更换 DeepSeek 密钥时，也会自动检测一次连接是否可用。",
      ],
    },
    {
      id: "secrets",
      title: "3. 敏感信息与截图保护",
      paragraphs: [
        "密钥与本机路径配置做了多重防误用保护，尽量降低泄露风险：",
      ],
      bullets: [
        "你填写的密钥只保存在本机 .env.local 文件中；设置页面只返回打码摘要和配置来源，绝不在界面中回显完整明文。",
        "不同来源的看图接口不会混用你的主密钥：当你将「看图模型」地址改为与主服务不同的来源时，系统会严格禁止回退使用 DeepSeek 主密钥，必须单独填写对应密钥。",
        "修改主服务地址来源时，不会自动沿用旧密钥，避免误把密钥发往其他服务。",
        "本地图片仅通过本机受限路径读取，禁止跨目录访问；社媒快照不会长期保存外部图片或视频链接。",
      ],
    },
    {
      id: "control",
      title: "4. 你的控制权与数据清除",
      paragraphs: [
        "你对自己电脑上的所有数据拥有完全控制权，可以随时查看、修改、导出备份或彻底删除。",
      ],
      bullets: [
        "应用内删除：你可以在界面里随时删除单条客观事实、单条实战经验、单条印象，或直接删除整位联系人（删除联系人会同步清除其全部聊天归档、印象与记录）。",
        "彻底清空与卸载：关闭 NewMeet 程序后，直接删除项目目录下的 data/ 文件夹（含数据库、上传图片和浏览器登录缓存）与 .env.local 文件即可完整清除全部本地数据。",
        "清理浏览器偏好：如需重置主题或新手引导状态，在浏览器中清除本站点的本地存储即可。",
        "如你希望备份或迁移到新电脑，请离线复制 data/ 文件夹；若一并复制 .env.local，请妥善保管其中的密钥，切勿公开分享或提交到代码仓库。",
      ],
    },
  ],
};
