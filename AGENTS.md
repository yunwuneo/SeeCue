# AGENTS.md

本项目开发协作、多代理调度与文档规范。本文档依据项目团队通用规则整理，并结合 **NewMeet** 的实际技术栈与仓库结构完成本地化适配。

> 规范来源：
> - 多代理开发规则：`https://raw.githubusercontent.com/yunwuneo/skills/refs/heads/main/dev/sub-agents/SKILLS.md`
> - README 撰写与展示规范：`https://raw.githubusercontent.com/yunwuneo/skills/refs/heads/main/dev/readme/SKILLS.md`
>
> 如通用规则与本项目实际技术栈、目录或现状存在差异，**一律以本项目实际情况为准**。

---

## 1. 项目概览与实际情况

- **项目名称**：`new-meet`（v0.1.0）— 个性化社交沙盘与沟通参谋（Chat Simulator & Social CRM），面向个人长期自用的**本地私有化跨端应用**（Apple 原生 iOS / macOS、Windows 桌面端、Android 移动端、Web 本机自托管）。
- **核心模块**（详见 [`docs/architecture.md`](docs/architecture.md)）：
  1. 自我体系（Self-Profile）：表达风格、绝对雷区、场景化 Few-shot 语料与可选真实生活画像（`lifeProfile`）。
  2. 对方画像冷启动（Target Profile）：社媒截图、文字或主页链接采集（Web/Windows 桌面端 Headless 优先 A3 浏览器升级状态机 + Android Tauri 原生 WebView 插件 + Apple 原生隔离 `WKWebView`），生成原子化画像条目（冷启动强制标记为 `low / hypothesis`），通过 Diff 提案合入验证或推翻。
  3. 多模式综合推演（Strategy & Simulation）：`coach`（实战参谋）/ `sandbox`（发前排雷）/ `postmortem`（上帝视角复盘）。
  4. 长期记忆与反馈闭环（Memory & Feedback Loop）：事实记忆（SQLite FTS5）、实战 Playbook 与画像修正提案。
  5. 通用 Agent 对话（问问 SeeCue）：自然语言、截图与社媒链接多模态交互（33 工具契约、双模式 Tool Calling、`seecue://` 深度链接路由与高危操作确认闭环）。
  6. 便携备份与跨端迁移（Backup & Migration）：`.seecue` 数据包导出/预检/恢复（兼容旧版 `.newmeet`，含媒体可选与 SHA-256 校验，绝不含 AI 钥匙；恢复前自动 `VACUUM INTO` 备份）。
- **运行环境与技术栈**（以 `package.json`、`next.config.ts`、`src-tauri/Cargo.toml`、`apple/project.yml` 为准）：
  - **运行环境**：Node.js `>= 22.5`（内置 `node:sqlite`，零原生 C++ 编译依赖），包管理器 `pnpm`（仓库使用 `pnpm-lock.yaml`）；Windows / Android 客户端构建需 Rust + Tauri v2 CLI（Android 另需 Android SDK/NDK）；Apple 原生双端（iOS 26 / macOS 26）构建需 Xcode 26 + XcodeGen。
  - **全栈与跨端框架**：Next.js `^15.3.3`（App Router）、React `^19.1.0`、TypeScript `^5.8.3`（`strict: true`，路径别名 `@/* -> ./src/*`）、Tailwind CSS `^4.1.8`、Vite `^8.4.5`（Android 静态 SPA 打包 `vite.mobile.config.ts`）、Tauri v2（专注 Windows 桌面端与 Android 移动端，`@tauri-apps/api` `^2.13.0`、`@tauri-apps/plugin-opener` `^2.7.3`）、Apple 原生 SwiftUI + Liquid Glass（`apple/`，Bundle ID `cn.neo7.seecue`，零第三方 SwiftPM 依赖）。
  - **本地存储**：异步解耦层 `src/db/adapter.ts` + 共享 SQL `src/db/schema-sql.ts`（`CURRENT_SCHEMA_VERSION = 4`，15 张用户表 + FTS5，三端镜像对齐）；Web / Windows 端为 `node:sqlite`（WAL + FTS5）+ `./data/uploads`，Android 端为 Rust `rusqlite`（`bundled` + FTS5）+ `nmmedia://` 自定义协议，Apple 原生端为系统 `libsqlite3.tbd` + `Application Support/cn.neo7.seecue/`；便携备份基于 `fflate` `^0.8.4`（Apple 端基于系统 `libcompression.tbd`）。
  - **社媒采集**：Web / Windows 桌面端 `playwright-core` `^1.66.1`（探测本机浏览器，Headless 优先按需升级可见窗口）；Android 端 `src-tauri/plugins/social-collector/` Kotlin 原生 WebView 插件 + 共享解析器 `src/lib/social/parsers/*`；Apple 原生端 `apple/Sources/Shared/Social/` 隔离 `WKWebView`。
  - **AI 与校验**：`openai` SDK `^4.104.0`（默认单 `DEEPSEEK_API_KEY` 直连 DeepSeek 官方 API：`deepseek-chat` / `deepseek-reasoner` / `deepseek-flash`，可选 `VISION_*` 覆盖其他 OpenAI 兼容视觉接口；Android 经 Rust `reqwest` AI 代理转发，Apple 原生端经 `URLSession` 直连并由系统钥匙串保存密钥）+ `zod` `^3.25.56`。
  - **UI 辅助**：`lucide-react`、`clsx`、`tailwind-merge`。
- **目录与架构边界**：
  - `src/app/`：App Router 页面（`page.tsx`、`layout.tsx`、`globals.css`）及 REST API Route Handlers（`src/app/api/**`，含 `/api/agent/**`、`/api/backup/{export,inspect,import}` 与 `/api/social-collect/browser/open-debug`）。
  - `src/components/`：前端视图与交互组件（`AppShell`、`agent/`、四分区 `settings/EnvSettingsView`、`settings/BackupMigrationSection`、`HomeOverviewView`、`SelfProfileView`、`ContactProfileView`、`ContactMemoryView`、`SimulationWorkbench`、`SocialCollectorPanel`、`guide/`、`about/`、`onboarding/`、`ui/`）。
  - `src/db/`：异步适配器契约（`adapter.ts`）、共享 DDL 与种子（`schema-sql.ts`）、`node:sqlite` 单例与 bootstrap（`index.ts`、`node-bootstrap.ts`、`schema.ts`）、数据仓储层（`repositories.ts`）。
  - `src/lib/agent/`：零 `node:*` 通用 Agent 核心（`types.ts`、`tools.ts`、`engine.ts`、`confirm.ts`、`knowledge.ts`、`links.ts`）与 Node 宿主适配（`node-host.ts`）。
  - `src/lib/ai/`：AI 客户端与配置状态（`client.ts`）、Zod 结构化输出 Schema（`schemas.ts`）、上下文拼装（`context-assembler.ts`）、核心推演/解析/抽取工作流（`workflows.ts`）。
  - `src/lib/backup/`：纯 JS `.seecue` / `.newmeet` 备份引擎（`schema.ts`、`zip.ts`、`exporter.ts`、`importer.ts`）及 Node 服务端封装（`node-service.ts`）。
  - `src/lib/social/`：桌面采集状态机（`browser-manager.ts`）、URL/媒体安全与深挖管线及跨端共享解析器（`parsers/*`）。
  - `src/lib/`：公共工具（`runtime-config.ts`、`api-client.ts`、`settings-nav.ts`、`app-nav.ts`、`http.ts`、`image-paste.ts` 等）。
  - `src/runtime/mobile/`：Android 静态 SPA 启动桥接、进程内 API 路由与原生适配（`bootstrap.ts`、`local-router.ts`、`tauri-sqlite.ts`、`tauri-media.ts`、`tauri-ai-fetch.ts`、`mobile-collector.ts`、`mobile-agent-host.ts`）。
  - `src-tauri/`：Tauri v2 客户端工程（`com.newmeet.client`，专注 Windows 桌面端与 Android 移动端：`desktop/` Windows sidecar 与 Job Object、`mobile/` Rust `rusqlite` actor / `media_store` / `config_store` / `ai_proxy`、`plugins/social-collector/` Android 原生采集插件）。
  - `apple/`：Apple 原生双端纯 SwiftUI + Liquid Glass 客户端工程（`cn.neo7.seecue`，iOS 26 / macOS 26；`project.yml` XcodeGen、`Sources/Shared/`［Core/Database/AI/Agent/Backup/Design/Features/Social/State］、`Sources/iOS/`、`Sources/macOS/`）。
  - `scripts/desktop/`：Windows 便携 Node.js 运行时拉取与 Next.js standalone sidecar 组装脚本（`fetch-node-runtime.mjs`、`prepare-standalone.mjs`、`sidecar-entry.cjs`）。
  - `scripts/ios/install-device.mjs`：iOS 真机安装与启动辅助脚本。
  - `vite.mobile.config.ts`：Android 静态 SPA Vite 构建配置。
  - `src/types/domain.ts`：领域类型与状态枚举定义。
  - `docs/architecture.md`：架构设计文档。
- **常用命令**（源自 `package.json`）：
  - 安装依赖：`pnpm install`
  - 本地开发（Web）：`pnpm dev`
  - 类型检查：`pnpm typecheck`（`tsc --noEmit`）
  - Lint 检查：`pnpm lint`（`next lint`）
  - 生产构建（Web）：`pnpm build`（`next build`）
  - 生产启动（Web）：`pnpm start`（`next start`）
  - Windows 桌面端准备：`pnpm desktop:fetch-node` / `pnpm desktop:prepare`
  - Windows 桌面端开发/构建：`pnpm desktop:dev` / `pnpm desktop:build`
  - Android 静态 SPA 构建：`pnpm mobile:dev` / `pnpm mobile:build`
  - Android 初始化与打包：`pnpm mobile:android:init` / `pnpm mobile:android:build`（debug APK）/ `pnpm mobile:android:build:release`（release APK）
  - Apple 原生双端（macOS / iOS）：`pnpm apple:gen` / `pnpm apple:macos:build` / `pnpm apple:ios:sim` / `pnpm apple:ios:device` / `pnpm apple:ios:install`
  - **现状说明**：当前仓库暂未配置自动化测试脚本（`package.json` 无 `test` 命令）；如后续引入测试框架，须同步更新本节。
- **关键工程约束与红线**：
  - `next.config.ts` 中须保持 `"node:sqlite"` 位于 server webpack `externals`；开发态连接单例挂在 `globalThis.__newMeetDb`。
  - API Route Handler 统一使用 `src/lib/http.ts` 的 `handleApiError` 处理 `AiConfigError`、`ZodError` 与未知异常。
  - AI 结构化输出统一走 `src/lib/ai/client.ts` 的 `generateStructuredJson` / `generateVisionStructuredJson`（含 Zod 校验与一次自动修复）。
  - 严禁提交 `.env`、`.env.local`、`data/`（SQLite 数据库及上传截图）或任何真实 API Key、真实聊天记录等个人隐私数据。
  - 变更 `src/db/schema.ts`、`src/lib/ai/` 或 API 契约时，同步核对 `src/types/domain.ts` 与 `docs/architecture.md`。
  - **使用文档同步更新**：凡新增或修改面向用户的视图、核心操作流程、设置项或数据/隐私边界，必须在同一轮迭代中同步更新 `src/content/user-guide.ts`、`src/components/guide/GuideDiagrams.tsx`（如涉及流程变化）及 `src/content/about-privacy.ts`（如涉及版本或隐私条款），且文档文案严禁使用工程师黑话，保持面向普通用户浅显易懂。

---

## 2. 角色分工与模型路由表

> 通用规则中的“Rust 后端 / Tauri 前端”已按本项目实际技术栈适配为 **Next.js (App Router) 服务端/API、`node:sqlite`、AI 工作流与 React/Tailwind 前端**。

| 角色 | 适用任务范围 | 指定 Provider / Model / 参数 | 降级策略 |
|---|---|---|---|
| **指挥官（Coordinator）** | 需求对齐、任务拆解、进度统筹、汇总验收、最终决策 | 主会话模型 | — |
| **代码审查 / 架构评审子代理** | 架构方案评审、关键技术选型把关、阶段代码 Review、安全性与边界检查 | **Google Antigravity** / `gemini-4-neon` (`thought_level: "extra"`) | 当 Gemini 4 Neon 不可用时，降级至 **Google Antigravity** / `gemini-helium` (`thought_level: "xhigh"`) |
| **UI/UX 设计子代理** | 全部 UI/UX 视觉设计、布局规范、交互动效、组件设计与界面走查 | **Google Antigravity** / `claude-opus-5-5` (`thought_level: "high"`) | 当 Claude Opus 5.5 不可用时，降级至 **Google Antigravity** / `gemini-4-neon` (`thought_level: "xhigh"`) |
| **测试与排错子代理** | 单元/集成测试编写与执行、构建排错、运行时 Bug 定位与修复验证 | **Google Antigravity** / `gemini-helium` (`thought_level: "high"`) | 当 Gemini Helium 不可用时，降级至 **Google Antigravity** / `gemini-4-hydrogen` (`thought_level: "high"`)；若两者均不可用，须先向用户确认替代模型后再派发，不得静默切换 |
| **简单检索与总结子代理** | 文档/依赖/API 资料检索、目录巡检、信息整理与摘要 | **Google Antigravity** / `gemini-helium` (`thought_level: "medium"`) | 当 Gemini Helium 不可用时，降级至 **Google Antigravity** / `gemini-4-hydrogen` (`thought_level: "high"`) |
| **实现子代理（Implementation）** | 脚手架与模块搭建、Next.js API 路由、`node:sqlite` 数据层、AI 工作流与 React/Tailwind 前端页面编码 | **Google Antigravity** / `gemini-helium` (`thought_level: "high"`) | 当 Gemini Helium 不可用时，降级至 **Google Antigravity** / `gemini-4-hydrogen` (`thought_level: "high"`) |

### 2.1 运行时参数映射与能力探测

指挥官在**每个新会话首次派发子代理前**，必须先调用 `orchestrator_capabilities` 核实当前可用 Provider 实例与参数枚举：

- **Google Antigravity**（`driverKind: "antigravity"`，通常 `providerInstanceId: "antigravity"`）：
  - `gemini-4-neon`：`thought_level` 实际支持枚举为 `low | medium | high | xhigh`；规则表中的 `thought_level: "extra"` 映射到最高档 **`thought_level: "xhigh"`**。
  - `claude-opus-5-5`：`thought_level: "high"`。
  - `gemini-helium`：`thought_level` 实际支持枚举为 `low | medium | high | xhigh`（默认 `high`）；实现与测试排错使用 **`thought_level: "high"`**，简单检索与总结使用 **`thought_level: "medium"`**，作为架构/代码审查降级模型时使用 **`thought_level: "xhigh"`**。
  - `gemini-4-hydrogen`：`thought_level` 实际支持枚举为 `low | medium | high | xhigh`（默认 `high`），作为 `gemini-helium` 不可用时的降级模型，使用 **`thought_level: "high"`**。

### 2.2 降级与模型不可用处理原则

1. 仅在明确定义降级策略的角色上，允许按表执行对应降级，并在向用户汇报进度时注明已触发降级及原因。
2. **严禁静默切换**：
   - 若指定模型及其已配置的降级模型均不可用（例如目标环境同时缺少 `gemini-helium` 与 `gemini-4-hydrogen`），必须暂停派发并向用户说明，待确认替代模型后再继续。
   - 其余未配置降级策略的角色若指定 Provider/模型不可用，同样不得擅自替换，须立即向用户说明并等待确认。

---

## 3. 指挥官（Coordinator）职责与调度规则

1. **只做统筹与把关，不越俎代庖**：
   - 需求澄清、架构决策、任务拆解、子代理调度、结果验收由指挥官主导。
   - 具体的代码实现、UI/UX 设计、大范围调研、测试排错必须派发给对应子代理执行。
   - **例外**：代码审查后的极小规模返工（如几行显而易见的笔误、格式或小边界修复）以及快速单文件确认，指挥官可直接完成，避免无谓的派发往返。
2. **自包含任务书（Task Brief）**：
   - 通过 `delegate_task` 派发的子代理不继承父会话上下文，指挥官必须在 `task` 中完整交代：任务目标、涉及文件路径、架构/风格约束、明确验收标准及要求返回的信息结构。
3. **并行与工作区隔离**：
   - 互不冲突的只读调研、设计、审查任务可并行派发（`isolation: "shared"`）。
   - 多路并行编码若可能触及重叠文件，使用 `isolation: "worktree"` 隔离；单路顺序实现使用 `isolation: "shared"`。
   - 等待异步子代理完成时禁止轮询，遵循系统唤醒通知。
4. **独立复查**：
   - 每一轮新的代码审查或复查必须发起新的 `delegate_task`（附带改动摘要与关注点），不复用旧的审查会话继续追问。

---

## 4. 标准开发工作流（SOP）

1. **需求对齐与前置调研**
   - 指挥官与用户明确需求、范围与验收标准。
   - 需查阅依赖文档、代码结构或 API 资料时，派发 **简单检索与总结子代理**。
2. **方案与设计先行**
   - 涉及核心架构、`src/db/`（Schema / FTS5 / 仓储边界）、`src/lib/ai/`（模型路由 / Prompt 与 Zod Schema / 上下文拼装）、`src/app/api/` 接口契约或隐私数据边界变更时，先派发 **代码审查 / 架构评审子代理** 评审技术方案。
   - 涉及前端界面、交互动效、样式规范或组件设计时，先派发 **UI/UX 设计子代理** 输出设计方案。
3. **编码实现**
   - 指挥官拆分任务后派发 **实现子代理** 进行 Next.js API 路由、SQLite 存储层、AI 推演/解析模块与 React/Tailwind 前端编码。
4. **测试与排错**
   - 派发 **测试与排错子代理** 编写/运行检查与验证（现阶段以 `pnpm typecheck`、`pnpm lint`、`pnpm build` 及对应接口/界面验证为主；新增测试脚本后纳入回归）、定位构建或运行时问题并验证修复。
5. **审查与走查**
   - 关键里程碑或较大改动完成后，派发 **代码审查 / 架构评审子代理** 进行代码 Review、安全性与边界检查。
   - UI 改动完成后，由 **UI/UX 设计子代理** 进行界面走查。
6. **汇总验收**
   - 指挥官汇总各方结论，确认构建与验证通过后向用户交付结果。

---

## 5. 子代理执行规范

所有被派发的子代理必须遵守以下约束：

- **禁止二次派发**：子代理独立完成自身职责，除非任务书明确授权，否则不得自行再启动子代理。
- **遵循项目架构边界**：严格遵守本文第 1 节与 [`docs/architecture.md`](docs/architecture.md) 中的模块划分、数据存储与隐私边界。
- **结构化回报**：完成任务后须清晰报告：
  1. 结论 / 改动文件清单；
  2. 关键实现或分析依据；
  3. 已运行的验证命令与结果（或明确说明未运行的验证及原因）；
  4. 风险、边界问题或需指挥官决策的事项。

---

## 6. `README.md` 撰写与维护规范

撰写、重写或润色 [`README.md`](README.md)（及配图、展示区块）时，必须遵循以下原则与流程。

### 6.1 核心原则

1. **100% 基于代码库事实**：每个版本号、模型名、环境变量、路由、平台能力与功能边界都必须与源码核对一致（如 `package.json`、`.env.example`、`src/`、`docs/architecture.md`）。如实标注已知限制（例如未实现或仅支持部分能力的路径），禁止夸大。
2. **尊重合规与免责声明**：不得删除、弱化或掩埋已有的法律声明、商标说明或 `> [!WARNING]` 警示块。若顶部存在必需声明（或用户指定声明），所有 Hero 文案、徽章、导航和截图必须严格放在其**后方**。
3. **视觉层次优于文字墙**：开篇用一句话清晰定位，配克制的扁平徽章（最多 3–5 个）、自适应 Hero 截图、可扫描的功能/能力表格与结构化画廊；冗长的源码构建、开发调试、测试手册折叠进 `<details>` 块。
4. **零信息泄露**：README 正文与截图中严禁出现内部域名、私密接口、真实 API Key/Token、真实聊天记录或个人本机路径；统一使用占位示例（如 `*.example.com`、脱敏 Token `sk-••••`、虚构联系人演示数据）。

### 6.2 五步执行流程

1. **盘点代码库与素材（只读）**
   - 核对版本与配置：`package.json`、`.env.example`、`next.config.ts`、`docs/architecture.md`（若后续新增 CI/发布配置如 `.github/workflows/` 亦一并核对）。
   - 梳理用户可见功能与边界：实际页面/视图、三模式推演、多模态截图解析、存储方式与已知限制。
   - 检查现有截图是否过时、含错误横幅、版本不符或暴露真实隐私数据。
2. **设计信息架构与截图清单**（控制在约 5–6 屏可快速浏览）：
   1. **标题 + 顶部必需声明**（如有，原样保留在第一行）。
   2. **Hero 区块（`<div align="center">`）**：一句话价值主张 + 精简技术栈副标题；3–5 个统一 `style=flat-square` 徽章（版本、运行环境/Node、框架、数据库/模型、License 如有）；单行锚点导航（`核心特性 · 界面预览 · 快速启动 · ...`）；使用 `<picture>`（`prefers-color-scheme: dark` / `light`）提供数据与布局一致的自适应 Hero 截图（如当前仅单主题，先以实际支持的主题为准）。
   3. **核心亮点**：`2×2` 或 `3×2` 紧凑 HTML 表格，每格一个加粗标题 + 一句精炼说明。
   4. **界面预览（`docs/screenshots/`）**：
      - 桌面端：`2×2` HTML `<table>`（`width="50%" valign="top" align="center"`），主题统一，包含图片 + 加粗标题 + 单行 `<sub>` 说明。
      - 移动端（仅在项目实际提供移动端时使用）：`1×3` HTML `<table>`（`width="33.3%" align="center" valign="top"`），固定 `width="250"`。
   5. **快速启动与配置**：按本项目 Web 本地私有化形态，提供精简的环境要求、`.env.local` 配置与启动步骤（若未来增加发行包下载，再补充公开 Release 表格），并可用 `> [!NOTE]` 说明首次启动或单 Key / 可选视觉覆盖要点。
   6. **能力 / 限制矩阵**：简洁的 GFM 表格（如支持的能力、依赖条件、模型路由及已知限制）。
   7. **开发与构建（`<details>`）**：将详细本地开发命令、架构目录说明与排错/自检清单折叠至独立的 `<details>` 面板。
   8. **底部声明与开源协议**：如有则原样保留。
3. **采集干净、真实的截图（`docs/screenshots/`）**
   - **零缺陷检查**：关闭引导弹窗/遮罩；确保无错误/警告横幅、无异常红点、状态指示正常；展示当前真实版本号；全部使用逼真且脱敏的演示数据。
   - **采集原则**：不污染生产源码；桌面端采用合理原生比例（如 `1260×820`、`1.5×` 缩放），若采集暗/亮双主题 Hero，须保证数据与展开状态完全一致；临时服务与采集脚本在完成后全部停止并清理，仓库中仅保留 `docs/screenshots/*.png`。
   - **图片体积**：按展示尺寸适度压缩，保持仓库精简（如移动竖图如有，宽约 `540px`，单张约 `100–250 KB`）。
4. **撰写与 GFM 排版规范**
   - `<details>` 内部：`</summary>` 后、围栏代码块前后、`</details>` 前**必须留空行**，以确保 GitHub 正确渲染内部 Markdown。
   - HTML 块（`<div>`、`<table>`）内部：避免多余空行，确保所有标签成对闭合。
   - Shields.io 徽章：字面连字符转义为 `--`（如 `Next.js`、`node--sqlite`、`Node%20%3E%3D%2022.5`）。
   - 相对路径：截图引用 `./docs/screenshots/<name>.png`，同仓文档引用 `./docs/architecture.md`。
   - 内部锚点：遵循 GitHub 标题 slug 规则（移除 `/`、`&` 等标点，空格转为 `-`）。
5. **独立验收清单**（完成或提交前逐项核对）：
   - [ ] 顶部与底部合规/免责声明（如有）未被改动且位置正确。
   - [ ] 全部截图已目视检查：清晰、版本准确、无错误横幅、无敏感隐私信息。
   - [ ] 每个 `./docs/screenshots/*.png` 与相对文档链接均可解析到真实文件，无未引用的孤儿图片。
   - [ ] HTML 标签闭合完整、GFM 表格列数一致、`<details>` 空行正确、内部锚点有效。
   - [ ] 无内部 URL、真实 Token/Key、个人路径或夸大/未核实的功能描述。
   - [ ] `git status` 仅包含预期变更（如 `README.md` 与 `docs/screenshots/*.png`），无残留临时脚本或意外源码改动。

---

## 7. UI/UX 核心架构与克制原则（严格执行）

完整规范详见 [`docs/ui-ux-guidelines.md`](docs/ui-ux-guidelines.md)。所有 UI/UX 设计、前端页面编码与界面走查必须严格遵守以下四条红线：

1. **布局锁死：一屏工作台模式**
   - 整体页面采用 `h-screen w-screen overflow-hidden` 锁定单屏视口，严禁全局滚动与上下无限延伸的落地页布局。
   - 仅允许核心数据列表或主内容区内部出现局部滚动（`overflow-y-auto` / `min-h-0 flex-1`），顶栏、侧边栏和核心操作区必须固定。
   - 保持 ≥30% 留白与呼吸感，严禁捏造假数据、辅助图表或凑数卡片填满屏幕。
2. **信息密度预算（强制做减法）**
   - 每个视图只允许有 **1 个** 主行动按钮（Primary CTA），其余次要操作一律降级为幽灵按钮（Ghost）或图标按钮。
   - 严禁“万物皆卡片”；能用极细分割线（`1px` 低透明度描边）和间距区分的内容绝不套阴影卡片；列表项/入口只展示最核心的 **2–3 个字段**，不在列表页平铺大段描述。
   - 严禁营销口号、空洞欢迎语、冗余功能介绍和底部说明文字；必要引导用极简直白人话微文案表达。
3. **交互纵深：渐进式披露（Progressive Disclosure）**
   - 主屏仅承接概览与高频操作；详情查看、表单编辑收进右侧滑出 **抽屉（Drawer / Sheet）** 或居中 **模态框（Modal）**；低频操作（删除、导出、高级配置等）收进 `...` 下拉菜单或二级 Tab。
4. **视觉去 AI 味红线**
   - 中性灰阶拉开微弱层次 + 最多 **1 个** 低饱和度品牌强调色；严禁紫蓝渐变、大面积霓虹发光（Glow）和厚重 `box-shadow`。
   - 严禁使用 Emoji 替代功能图标，统一使用线条粗细一致的 Lucide 线性图标；数字、时间、计数等动态数据强制使用 `tabular-nums`。
