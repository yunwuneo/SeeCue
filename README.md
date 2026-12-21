<div align="center">
  <h1>NewMeet</h1>
  <p>面向真实社交场景的<strong>本地私有化</strong>沟通参谋与社交沙盘（Chat Simulator &amp; Social CRM）</p>
  <p>Next.js 15 App Router · TypeScript · Tailwind CSS v4 · <code>node:sqlite</code> (FTS5) · DeepSeek</p>
  <p>
    <img src="https://img.shields.io/badge/version-0.1.0-6366F1?style=flat-square" alt="version 0.1.0" />
    <img src="https://img.shields.io/badge/Node-%3E%3D%2022.5-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node >= 22.5" />
    <img src="https://img.shields.io/badge/Next.js-15.3-000000?style=flat-square&logo=next.js&logoColor=white" alt="Next.js 15.3" />
    <img src="https://img.shields.io/badge/SQLite-node--sqlite%20%2B%20FTS5-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite node:sqlite + FTS5" />
    <img src="https://img.shields.io/badge/AI-DeepSeek-4D6BFE?style=flat-square" alt="AI DeepSeek" />
  </p>
  <p>
    <a href="#核心特性">核心特性</a> ·
    <a href="#界面预览">界面预览</a> ·
    <a href="#快速启动">快速启动</a> ·
    <a href="#能力与限制">能力与限制</a> ·
    <a href="#开发与架构">开发与架构</a>
  </p>
  <img src="./docs/screenshots/hero-workbench.png" alt="NewMeet 实战参谋台演示截图" width="100%" />
</div>

<sub>注：本仓库界面截图均使用虚构演示数据采集，当前仅提供深色主题。</sub>

## 核心特性

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>自我体系（Self-Profile）</strong><br />
      结构化维护句长、标点、口癖与绝对雷区，支持从真实聊天中一键蒸馏风格并沉淀场景化 Few-shot 语料，配合「参谋脑 + 替身嘴」两阶段生成避免 AI 味与 OOC。
    </td>
    <td width="50%" valign="top">
      <strong>对方画像冷启动与置信度分层</strong><br />
      支持粘贴社媒文案或截图（默认通过 <code>deepseek-flash</code> 解析），冷启动条目强制标记为 <code>low / hypothesis</code>，随真实对话通过 Diff 提案人工确认升级或推翻。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>三模式综合推演</strong><br />
      覆盖实战参谋（<code>coach</code>，三档风险策略 + 分条拟真台词）、发前排雷沙盘（<code>sandbox</code>，三类情绪基线分支预测）与上帝视角复盘（<code>postmortem</code>，情绪拐点定位与替代回应）。
    </td>
    <td width="50%" valign="top">
      <strong>长期记忆与反馈闭环</strong><br />
      聊天记录支持文字粘贴与连续截图解析，经 3 秒快审（可一键互换左右角色）归档后自动抽取事实记忆（SQLite FTS5 trigram）、红绿灯实战 Playbook 与画像修正提案。
    </td>
  </tr>
</table>

## 界面预览

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="./docs/screenshots/self-profile.png" alt="自我体系（Self-Profile）" width="100%" /><br />
      <strong>自我体系（Self-Profile）</strong><br />
      <sub>配置表层语言习惯、底色边界与油腻雷区，支持聊天记录蒸馏风格</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="./docs/screenshots/contact-profile.png" alt="对方画像冷启动与 Diff 提案" width="100%" /><br />
      <strong>对方画像 &amp; 冷启动校准</strong><br />
      <sub>集中审阅来自真实聊天的 Diff 修正提案，隔离实证与低置信度假设</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="./docs/screenshots/sandbox-mode.png" alt="发前排雷沙盘（Sandbox）" width="100%" /><br />
      <strong>发前排雷沙盘（Sandbox）</strong><br />
      <sub>评估草稿风险与 OOC 倾向，推演三类情绪基线反应并给出更稳改写</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="./docs/screenshots/contact-memory.png" alt="长期记忆与红绿灯 Playbook" width="100%" /><br />
      <strong>长期记忆 &amp; 红绿灯 Playbook</strong><br />
      <sub>沉淀踩雷避坑规则、有效策略、客观事实记忆与已归档对话</sub>
    </td>
  </tr>
</table>

## 快速启动

环境要求：**Node.js `>= 22.5`**（内置 `node:sqlite`，零原生 C++ 编译依赖）与 `pnpm`。

1. 复制环境变量模板并填入你的 API Key：

```bash
cp .env.example .env.local
```

```env
DEEPSEEK_API_KEY=sk-xxxx
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_CHAT_MODEL=deepseek-chat
DEEPSEEK_REASONER_MODEL=deepseek-chat
DEEPSEEK_VISION_MODEL=deepseek-flash
```

2. 安装依赖并启动本地服务：

```bash
pnpm install
pnpm dev
```

启动后访问 `http://localhost:3000`。

> [!NOTE]
> 默认仅需单个 `DEEPSEEK_API_KEY` 即可驱动文本推演与原生多模态截图解析（`deepseek-flash`）；如需切换其他 OpenAI 兼容视觉接口，可在 `.env.local` 中额外填写可选的 `VISION_API_KEY` / `VISION_BASE_URL` / `VISION_MODEL`。所有个人数据库与上传截图均保存在本地 `./data/` 目录（已加入 `.gitignore`）。

## 能力与限制

| 能力 / 维度 | 当前实现 | 依赖 / 默认配置 | 已知限制 |
| --- | --- | --- | --- |
| 文本推演与记忆抽取 | 实战参谋（两阶段）、发前排雷、上帝视角复盘、风格蒸馏与三联抽取 | `DEEPSEEK_API_KEY`，默认 `deepseek-chat`（可改为 `deepseek-reasoner`） | 未配置 Key 时接口返回 400 提示，不支持离线模型 |
| 多模态截图解析 | 支持 `Cmd+V` 粘贴或上传社媒/聊天截图 | 默认复用 DeepSeek `deepseek-flash`；可用 `VISION_*` 覆盖 | 推演台默认上限 4 张截图；冷启动与归档视图最多 6 张 |
| 聊天记录导入 | 支持文字粘贴与连续截图解析（含 3 秒快审与角色互换） | 本地 API `/api/ingest/parse` 与 `/api/ingest/commit` | 类型枚举预留了 `csv`，但前端暂未提供 CSV 导入界面 |
| 数据存储与检索 | `node:sqlite`（WAL + `memory_facts_fts` FTS5 trigram）+ 本地文件目录 | Node.js `>= 22.5`，默认 `./data/social-crm.db` | 仅面向单机个人使用，无登录鉴权或多用户隔离 |
| 界面与平台 | 桌面优先的响应式 Web 应用 | Next.js 15 + React 19 + Tailwind CSS v4 | 当前仅支持深色主题，无桌面端安装包或移动端 App |
| 质量保障 | `pnpm typecheck`、`pnpm lint`、`pnpm build` | TypeScript `strict: true` | 仓库暂未配置自动化单元测试 / E2E 脚本 |

## 开发与架构

更多模块设计与数据表说明见 [docs/architecture.md](./docs/architecture.md)。

<details>
<summary>常用命令与本地自检</summary>

```bash
pnpm install     # 安装依赖
pnpm dev         # 启动本地开发服务（默认 http://localhost:3000）
pnpm typecheck   # TypeScript 类型检查（tsc --noEmit）
pnpm lint        # ESLint 检查（next lint）
pnpm build       # 生产构建（next build）
pnpm start       # 启动生产服务（next start）
```

> 服务端依赖 `node:sqlite`，`next.config.ts` 已将其加入 webpack `externals`，开发态数据库连接单例挂载在 `globalThis.__newMeetDb`。

</details>

<details>
<summary>环境变量参考</summary>

完整模板见 [`.env.example`](./.env.example)：

| 变量名 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `DEEPSEEK_API_KEY` | 是 | — | DeepSeek API Key，驱动全链路文本推演与默认视觉解析 |
| `DEEPSEEK_BASE_URL` | 否 | `https://api.deepseek.com` | DeepSeek API Base URL |
| `DEEPSEEK_CHAT_MODEL` | 否 | `deepseek-chat` | 快响应、结构化抽取与替身嘴润色模型 |
| `DEEPSEEK_REASONER_MODEL` | 否 | `deepseek-chat` | 深度局势分析与推演模型（可设为 `deepseek-reasoner`） |
| `DEEPSEEK_VISION_MODEL` | 否 | `deepseek-flash` | 默认多模态视觉模型（优先级高于 `VISION_MODEL`） |
| `VISION_API_KEY` | 否 | 回退至 `DEEPSEEK_API_KEY` | 覆盖为其他 OpenAI 兼容视觉接口的 Key |
| `VISION_BASE_URL` | 否 | 回退至 `DEEPSEEK_BASE_URL` | 覆盖视觉接口 Base URL |
| `VISION_MODEL` | 否 | `deepseek-flash` | 覆盖视觉模型名（未设置 `DEEPSEEK_VISION_MODEL` 时生效） |
| `DATABASE_PATH` | 否 | `./data/social-crm.db` | SQLite 数据库文件路径 |
| `UPLOAD_DIR` | 否 | `./data/uploads` | 上传截图本地保存目录 |

</details>

<details>
<summary>目录结构与 REST API 速览</summary>

```text
src/
├── app/
│   ├── page.tsx, layout.tsx, globals.css   # App Router 页面与深色主题样式
│   └── api/                                # REST Route Handlers（统一走 handleApiError）
├── components/                             # AppShell、SelfProfileView、ContactProfileView、
│                                           # ContactMemoryView、SimulationWorkbench、ImageDropStrip
├── db/                                     # node:sqlite 单例（index.ts）、Schema（schema.ts）、仓储层
├── lib/
│   ├── ai/                                 # 客户端与状态（client.ts）、Zod Schema、上下文拼装、工作流
│   └── http.ts, image-paste.ts             # 统一错误响应与剪贴板图片处理
└── types/domain.ts                         # 领域模型与状态枚举
```

核心 API 路由：

- `GET /api/health` — 数据库连通性、联系人数与 AI 配置状态
- `GET/PUT /api/self-profile`、`POST/DELETE /api/self-profile/samples`、`POST /api/self-profile/distill`
- `GET/POST /api/contacts`、`GET/PATCH/DELETE /api/contacts/[id]`
- `POST /api/contacts/[id]/cold-start`、`POST/PATCH/DELETE /api/contacts/[id]/traits`
- `POST /api/contacts/[id]/proposals`、`POST/DELETE /api/contacts/[id]/memory`
- `POST /api/ingest/parse`、`POST /api/ingest/commit`
- `POST/PATCH /api/simulate`

</details>
