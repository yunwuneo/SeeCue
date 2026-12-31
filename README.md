<div align="center">
  <h1>SeeCue</h1>
  <p><strong>读懂 TA，顺口回</strong>——面向个人长期自用的<strong>本地私密</strong>聊天参谋与关系备忘工具</p>
  <p>Next.js 15 · React 19 · TypeScript · Tailwind CSS v4 · SwiftUI (iOS/macOS) · Tauri v2 (Windows/Android) · SQLite (FTS5) · DeepSeek</p>
  <p>
    <img src="https://img.shields.io/badge/version-0.1.0-C4704F?style=flat-square" alt="version 0.1.0" />
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Android%20%7C%20iOS%20%7C%20Web-3F3F46?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/Node-%3E%3D%2022.5-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node >= 22.5" />
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/AI-DeepSeek-4D6BFE?style=flat-square" alt="AI DeepSeek" />
  </p>
  <p>
    <a href="#核心特性">核心特性</a> ·
    <a href="#界面预览">界面预览</a> ·
    <a href="#快速启动">快速启动</a> ·
    <a href="#能力与限制">能力与限制</a> ·
    <a href="#开发与构建">开发与构建</a>
  </p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/hero-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/screenshots/hero-light.png" />
    <img src="./docs/screenshots/hero-light.png" alt="SeeCue 聊天参谋工作台演示截图" width="100%" />
  </picture>
</div>

<sub>注：本仓库所有界面截图均使用虚构脱敏数据采集；Hero 图随系统深浅色自动切换（暖纸白 / 暖炭黑双主题）。仓库包名为 <code>new-meet</code>，桌面与应用品牌为 <strong>SeeCue</strong>。</sub>

## 核心特性

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>召唤军师 &amp; 三模式推演</strong><br />
      第一屏粘贴文字或微信截图即可 3 秒读懂潜台词并拿到 3 档分寸回复；联系人模式支持<strong>帮我回</strong>（参谋脑 + 替身嘴两阶段）、<strong>发前看看</strong>（发前风险与情绪分支预演）与<strong>聊后复盘</strong>（拐点定位与经验沉淀）。
    </td>
    <td width="50%" valign="top">
      <strong>自我体系（Self-Profile）防 OOC</strong><br />
      结构化维护句长、分条、标点、口癖与绝对雷区，支持从真实聊天蒸馏风格、沉淀场景化原话示例，并可选融合本人社媒生活画像（<code>lifeProfile</code>），让每条建议都像你自己说的话。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>TA 的档案抽屉 &amp; 读主页整理</strong><br />
      右侧抽屉一站收拢印象、记忆与军师记录；支持文字、截图或抖音 / 小红书 / 微博主页链接采集（可选多模态配图与视频关键帧深挖），初步条目强制标为待验证，经真实聊天 Diff 提案由你亲手核验。
    </td>
    <td width="50%" valign="top">
      <strong>长期记忆 &amp; 红绿灯 Playbook</strong><br />
      聊天记录支持文字粘贴与连续截图解析（含 3 秒快审与角色互换），归档后自动抽取客观事实记忆（SQLite FTS5 trigram）、有效策略 / 避坑红灯规则与画像修正提案。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>纯本地私有化 &amp; <code>.seecue</code> 离线搬家</strong><br />
      无云端账号与遥测，全部联系人、聊天与截图仅存于本机；支持纯 JS <code>.seecue</code> 便携数据包（含 SHA-256 校验，兼容旧版 <code>.newmeet</code>）在电脑与手机间离线迁移，绝不打包 API Key 与社媒登录态。
    </td>
    <td width="50%" valign="top">
      <strong>跨端架构 &amp; 应用内配置中心</strong><br />
      Apple 平台（macOS / iOS）采用纯原生 SwiftUI + Liquid Glass 客户端（<code>apple/</code>，含「问问 SeeCue」对话）；Windows 桌面端与 Android 移动端由 Tauri v2 交付；Web 端由 Next.js 本机自托管。内置可视化设置中心支持热更新密钥、模型、连通性测试与深浅双主题切换。
    </td>
  </tr>
</table>

## 界面预览

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="./docs/screenshots/quick-cue.png" alt="召唤军师第一屏" width="100%" /><br />
      <strong>召唤军师（第一屏）</strong><br />
      <sub>直接粘贴聊天文字或截图，也可一键切入常聊联系人</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="./docs/screenshots/sandbox-mode.png" alt="发前看看反应沙盘" width="100%" /><br />
      <strong>发前看看（Sandbox 预演）</strong><br />
      <sub>诊断草稿风险与口吻违和，预演三类情绪基线反应并给出更稳改写</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="./docs/screenshots/relation-drawer.png" alt="TA 的档案抽屉" width="100%" /><br />
      <strong>TA 的档案抽屉（印象 / 记忆 / 读主页）</strong><br />
      <sub>隔离已确认与待验证印象，集中审阅 Diff 变化并触发社媒主页采集</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="./docs/screenshots/self-profile.png" alt="我的说话风格（Self-Profile）" width="100%" /><br />
      <strong>我的说话风格（Self-Profile）</strong><br />
      <sub>配置说话习惯、性格底色、绝对不说的话、公开形象与原话示例</sub>
    </td>
  </tr>
</table>

## 快速启动

Web 本机自托管环境要求：**Node.js `>= 22.5`**（内置 `node:sqlite`，零原生 C++ 编译依赖）与 `pnpm`。

1. 安装依赖并准备环境变量（也可先直接启动，再在应用内「设置」页面可视化填写并保存）：

```bash
pnpm install
cp .env.example .env.local
```

在 `.env.local` 中填入你的 DeepSeek API Key：

```env
DEEPSEEK_API_KEY=sk-your-deepseek-api-key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_CHAT_MODEL=deepseek-flash
DEEPSEEK_VISION_MODEL=deepseek-flash
```

2. 启动本地开发服务：

```bash
pnpm dev
```

启动后在浏览器访问 `http://localhost:3000`。

> [!NOTE]
> 默认仅需单个 `DEEPSEEK_API_KEY` 即可驱动全链路文本推演与原生多模态看图（`deepseek-flash`）；如需将截图解析切换至其他 OpenAI 兼容视觉接口，可在 `.env.local` 或界面「设置」中配置可选的 `VISION_API_KEY` / `VISION_BASE_URL` / `VISION_MODEL`。全部数据库与上传截图均保存在本机 `./data/` 目录（已加入 `.gitignore`）。

## 能力与限制

| 能力 / 维度 | 当前实现 | 依赖 / 默认配置 | 已知限制 |
| --- | --- | --- | --- |
| 文本推演与记忆抽取 | 问问 SeeCue（33 工具、双模式 Tool Calling）、召唤军师、帮我回（两阶段）、发前看看、聊后复盘、风格蒸馏与三联抽取 | `DEEPSEEK_API_KEY`，默认 `deepseek-flash`（可在模型设置中切换） | 未配置 API Key 时推演接口返回配置提示，不支持本地离线大模型 |
| 多模态截图解析 | 支持 `Ctrl/Cmd+V` 粘贴或上传聊天 / 朋友圈截图 | 默认复用 DeepSeek `deepseek-flash`，可用 `VISION_*` 覆盖 | 视觉接口与主接口不同源时禁止沿用主密钥，须单独填写 `VISION_API_KEY` |
| 社媒主页采集 | 支持抖音 / 小红书 / 微博主页半自动采集与选择性配图 / 视频关键帧深挖 | Web / Windows 探测本机 Chrome / Edge / Chromium（`playwright-core`）；Android 使用 Tauri 原生 WebView 插件；Apple 使用原生隔离 `WKWebView` | 遇登录墙或验证码须人工在窗口内操作，绝不绕过平台验证；未公开的喜欢 / 收藏归为隐私态 |
| 聊天记录导入 | 支持文字粘贴与连续截图解析（3 秒快审 + 一键互换左右角色） | `/api/ingest/parse` 与 `/api/ingest/commit` | 类型枚举预留了 `csv`，前端暂未提供 CSV 导入界面 |
| 存储与跨端搬家 | Web / Windows `node:sqlite` + `./data/uploads`；Android Rust `rusqlite` + `nmmedia://`；Apple 系统 `libsqlite3` + 应用私有目录；`.seecue` ZIP 离线备份（兼容 `.newmeet`） | Schema v4（15 表 + FTS5）；导入覆盖前自动保留最近 3 份安全备份 | 面向单机个人使用，无云端同步、多用户登录或权限隔离 |
| 跨端客户端 | Web（Next.js 本机自托管）、Windows（NSIS）与 Android（APK）由 Tauri v2（`src-tauri/`，`com.newmeet.client`）交付；macOS 26 / iOS 26 由纯原生 SwiftUI + Liquid Glass（`apple/`，`cn.neo7.seecue`）交付 | Windows / Android 构建需 Rust、Tauri v2 CLI（Android 另需 Android SDK/NDK）；Apple 构建需 Xcode 26 与 XcodeGen | 当前以源码构建为主，仓库未配置公开自动发布流水线 |
| 质量保障 | `pnpm typecheck`、`pnpm lint`、`pnpm build` | TypeScript `strict: true` | 仓库暂未配置自动化单元测试 / E2E 测试脚本 |

## 开发与构建

更多模块划分、数据表设计与安全边界详见 [docs/architecture.md](./docs/architecture.md) 与 [docs/ui-ux-guidelines.md](./docs/ui-ux-guidelines.md)。

<details>
<summary>常用命令与跨端构建</summary>

```bash
# Web 本机开发与自检
pnpm install     # 安装依赖
pnpm dev         # 启动本地开发服务（http://localhost:3000）
pnpm typecheck   # TypeScript 类型检查（tsc --noEmit）
pnpm lint        # ESLint 检查（next lint）
pnpm build       # 生产构建（next build）
pnpm start       # 启动生产服务（next start）

# 桌面端（Windows，Tauri v2 + 便携 Node.js standalone sidecar）
pnpm desktop:fetch-node             # 拉取便携 Node.js 运行时
pnpm desktop:prepare                # 组装 Next.js standalone sidecar
pnpm desktop:dev                    # 启动 Windows 桌面端开发调试
pnpm desktop:build                  # 构建 Windows NSIS 安装包

# 移动端（Android，Tauri v2 + Vite 8 静态 SPA + Rust rusqlite）
pnpm mobile:dev                     # 启动 Android SPA 开发服务（端口 1420）
pnpm mobile:build                   # 构建 Android 静态 SPA（dist-mobile）
pnpm mobile:android:init            # 初始化 Android 工程
pnpm mobile:android:build           # 构建 Android Debug APK
pnpm mobile:android:build:release   # 构建 Android Release APK

# Apple 原生双端（macOS 26 / iOS 26，纯 SwiftUI + Liquid Glass，apple/）
pnpm apple:gen                      # 通过 XcodeGen 生成 apple/SeeCue.xcodeproj
pnpm apple:macos:build              # 构建 macOS Debug 应用
pnpm apple:ios:sim                  # 构建 iOS 模拟器 Debug 包
pnpm apple:ios:device               # 构建 iOS 真机 Debug 包
pnpm apple:ios:install              # 安装并启动到已连接的 iOS 真机
```

> `next.config.ts` 已将 `node:sqlite` 加入 server webpack `externals`，并将 `playwright-core` 加入 `serverExternalPackages`；开发态数据库连接单例挂载在 `globalThis.__newMeetDb`。

</details>

<details>
<summary>环境变量参考</summary>

完整模板见 [`.env.example`](./.env.example)。除手动编辑 `.env.local` 外，也可直接在应用内「设置」页面可视化修改并热生效（可通过 `NEWMEET_WEB_ENV_EDIT=false` 锁定 Web 端写入）：

| 变量名 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `DEEPSEEK_API_KEY` | 是 | — | DeepSeek API Key，驱动全链路文本推演与默认视觉解析 |
| `DEEPSEEK_BASE_URL` | 否 | `https://api.deepseek.com` | DeepSeek API Base URL |
| `DEEPSEEK_CHAT_MODEL` | 否 | `deepseek-flash` | 主服务模型（同时覆盖对话、分析与默认看图） |
| `DEEPSEEK_REASONER_MODEL` | 否 | 同 `DEEPSEEK_CHAT_MODEL` | 兼容保留字段（运行时统一跟随主服务模型） |
| `DEEPSEEK_VISION_MODEL` | 否 | `deepseek-flash` | 默认多模态视觉模型（优先级高于 `VISION_MODEL`） |
| `VISION_API_KEY` | 否 | 同源时回退至 `DEEPSEEK_API_KEY` | 覆盖为其他 OpenAI 兼容视觉接口的 Key |
| `VISION_BASE_URL` | 否 | 回退至 `DEEPSEEK_BASE_URL` | 覆盖视觉接口 Base URL |
| `VISION_MODEL` | 否 | `deepseek-flash` | 覆盖视觉模型名（未设置 `DEEPSEEK_VISION_MODEL` 时生效） |
| `DATABASE_PATH` | 否 | `./data/social-crm.db` | SQLite 数据库文件路径（变更后需重启生效） |
| `UPLOAD_DIR` | 否 | `./data/uploads` | 上传截图与采集媒体本地保存目录 |
| `SOCIAL_BROWSER_EXECUTABLE_PATH` | 否 | 自动探测本机浏览器 | 指定本机 Chrome / Edge / Chromium 可执行文件路径 |
| `SOCIAL_BROWSER_DATA_DIR` | 否 | `./data/social-browser` | 桌面端独立社媒登录会话目录（与日常浏览器隔离） |

</details>

<details>
<summary>目录结构与核心 API 速览</summary>

```text
.
├── src/
│   ├── app/
│   │   ├── page.tsx, layout.tsx, globals.css   # App Router 页面与双主题样式
│   │   └── api/                                # REST Route Handlers（统一走 handleApiError）
│   ├── components/                             # AppShell、agent/、CueStage、RelationDrawer、SelfProfileView、
│   │                                           # SocialCollectorPanel、settings/、guide/、about/、ui/
│   ├── content/                                # 使用文档与关于/隐私文案
│   ├── db/                                     # 异步适配器契约、共享 DDL、node:sqlite 单例与仓储层
│   ├── lib/
│   │   ├── agent/                              # 通用 Agent 引擎核心（33 工具、双模调用与 seecue:// 路由）
│   │   ├── ai/                                 # 模型客户端、Zod Schema、上下文拼装与推演工作流
│   │   ├── backup/                             # 纯 JS .seecue / .newmeet ZIP 备份与校验引擎
│   │   └── social/                             # 桌面采集状态机、媒体安全与跨端共享解析器
│   ├── runtime/mobile/                         # Android SPA 启动桥接、进程内路由与 Tauri SQLite/媒体/AI 适配
│   └── types/domain.ts                         # 领域模型与状态枚举
├── apple/                                      # Apple 原生双端纯 SwiftUI + Liquid Glass 客户端（cn.neo7.seecue）
├── src-tauri/                                  # Tauri v2 客户端壳（Windows / Android）与 Android social-collector 插件
├── scripts/                                    # Windows sidecar 组装脚本与 iOS 真机安装脚本
├── vite.mobile.config.ts                       # Android 静态 SPA 构建配置
└── docs/                                       # 架构文档、UI/UX 规范、品牌素材与界面截图
```

核心 REST API 路由（Web / Windows 桌面端由 Next.js Route Handlers 提供，Android 移动端由 `src/runtime/mobile/local-router.ts` 同契约进程内分发）：

- **健康与概览**：`GET /api/health`、`GET /api/overview`
- **通用 Agent（问问 SeeCue）**：`GET/POST /api/agent/conversations`、`GET/PATCH/DELETE /api/agent/conversations/[id]`、`POST /api/agent/conversations/[id]/messages`、`POST /api/agent/conversations/[id]/confirm`
- **召唤军师与三模式推演**：`POST /api/quick-cue`、`POST /api/quick-cue/save`、`POST/PATCH /api/simulate`
- **自我体系**：`GET/PUT /api/self-profile`、`POST/DELETE /api/self-profile/samples`、`POST /api/self-profile/distill`
- **联系人与档案**：`GET/POST /api/contacts`、`GET/PATCH/DELETE /api/contacts/[id]`、`POST /api/contacts/[id]/cold-start`、`POST/PATCH/DELETE /api/contacts/[id]/traits`、`POST /api/contacts/[id]/proposals`、`POST/DELETE /api/contacts/[id]/memory`
- **聊天记录归档与媒体**：`POST /api/ingest/parse`、`POST /api/ingest/commit`、`GET /api/media-assets/[id]`
- **社媒主页采集**：`GET /api/social-collect/status`、`POST /api/contacts/[id]/social-collect(/build)`、`POST /api/self-profile/social-collect(/build)`、`PATCH /api/self-profile/social-collect/snapshots/[snapshotId]`、`POST /api/social-collect/[jobId]/action`、`POST /api/social-collect/browser/{close,open-debug}`
- **设置与离线备份**：`GET/PUT /api/settings/app`、`GET/PUT /api/settings/env`、`POST /api/settings/env/test`、`POST /api/settings/reset-local-data`、`POST /api/backup/{export,inspect,import}`

</details>

## 友情链接

- [Linux DO - 新的理想型社区](https://linux.do/)

