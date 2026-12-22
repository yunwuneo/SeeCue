# NewMeet 架构设计文档（Chat Simulator & Social CRM）

## 1. 产品定位与 MVP 边界

面向个人长期自用的本地化社交沙盘与沟通参谋，核心闭环由四个模块构成：

1. **自我体系（Self-Profile）**：结构化表达风格 + 绝对雷区（Anti-patterns）+ 场景化 Few-shot 高光语料，约束 AI 不 OOC、不油腻。
2. **对方画像冷启动（Target Profile）**：支持社交媒体截图、文字输入，以及**社交媒体主页链接内建浏览器半自动采集**（抖音 / 小红书 / 微博），生成原子化画像条目并强制标记为 `low / hypothesis`，随着真实聊天记录喂入动态升级或推翻。
3. **多模式综合推演（Strategy & Simulation）**：
   - `coach`（目标导向实战参谋）：局势与潜台词拆解 → 2~3 档风险策略 → 贴合我本人风格的拟真分条台词。
   - `sandbox`（发前排雷沙盘）：输入草稿，模拟对方在高兴趣 / 平淡 / 敏感抵触基线下的反应与风险点。
   - `postmortem`（上帝视角复盘）：定位情绪拐点、失分原因与可替代回应。
4. **长期记忆与反馈闭环（Memory & Feedback Loop）**：
   - 聊天归档后自动执行三联抽取：`memory_facts`（客观事实记忆，配合 FTS5 检索）、`episodic_lessons`（有效策略与踩雷记录 Playbook）、`profile_change_proposals`（画像修正 Diff 提案，人工确认合入防止漂移）。

## 2. 技术栈

- **全栈框架**：Next.js (App Router) + TypeScript + Tailwind CSS v4
- **本地私有存储**：Node.js 内置 `node:sqlite`（零原生编译依赖、WAL 模式 + FTS5 全文检索）+ 本地文件目录 `data/uploads/`
- **内建浏览器采集引擎（本地隔离）**：
  - 仅依赖 `playwright-core`（已在 `next.config.ts` 中加入 `serverExternalPackages`，不下载托管浏览器二进制）。
  - 启动时按优先级只读探测本机浏览器：`SOCIAL_BROWSER_EXECUTABLE_PATH` → 系统 Chrome → 系统 Edge → Playwright 缓存 Chromium。
  - 使用独立持久化登录目录 `SOCIAL_BROWSER_DATA_DIR`（默认 `./data/social-browser`，随 `data/` 一并被 `.gitignore` 忽略），以可见窗口模式（`headless: false`）运行，严禁任何反爬指纹伪造或验证码自动绕过；遇到登录墙、验证码或单条作品页时挂起为 `waiting_for_user`，由用户在窗口手动完成后继续。
  - URL 与导航安全：纯共享模块 `src/lib/social/url-client.ts` 严格限制协议、端口、禁用 IP/本地地址及域名白名单（小红书完整保留 `xsec_token` / `xsec_source`）；服务端 `src/lib/social/url-server.ts` 逐跳校验短链重定向（最多 5 跳）；运行期挂载主 Frame 域名守卫防止越界跳转。
  - 板块与隐私隔离：抖音支持 `作品 / 推荐（强信号）/ 喜欢 / 收藏` 四板块（小红书、微博隐藏 `推荐`），严格按目标 `sec_user_id` 与本人登录态隔离，未公开的喜欢/收藏归类为 `private`（中性隐私态，不作为错误警告）。
- **模型路由**：
  - 全部默认直连 **DeepSeek 官方 API**（单个 `DEEPSEEK_API_KEY` 覆盖全链路）：
    - 多模态截图解析（朋友圈 / 微信聊天截图）：`deepseek-flash`（原生视觉输入）
    - 策略推演 / 替身嘴润色 / 记忆抽取 / 社媒快照冷启动建档：`deepseek-chat` / `deepseek-reasoner`
  - 同时保留可选 `VISION_*` 环境变量用于自由替换其他 OpenAI 兼容视觉接口。

## 3. 核心数据表

详见 `src/db/schema.ts`：
- `self_profiles`, `self_style_samples`
- `contacts`, `contact_traits`, `profile_change_proposals`
- `social_snapshots`（持久化社媒主页采集快照与 AI 建档摘要，关联 `contacts` 与可选 `media_assets`；单板块截断上限 25 条，严禁写入 base64 截图；支持按 `snapshotId` 精准清理旧 `hypothesis` 冷启动条目）
- `media_assets`, `chat_sessions`, `chat_messages`
- `memory_facts` (+ `memory_facts_fts` FTS5 虚拟表), `episodic_lessons`
- `simulations`

## 4. 社交媒体采集与快速建档链路

1. `GET /api/social-collect/status`：探测本机浏览器可用性与当前任务状态（可选 `contactId` / `jobId`）。
2. `POST /api/contacts/[id]/social-collect`：校验链接与并发锁（同步占位防止竞态），返回 `202` 与异步任务初始状态。
3. `POST /api/social-collect/[jobId]/action`：支持 `resume`（人工处理后继续）、`capture_current`（立即抓取当前页兜底）、`cancel`（取消任务）。
4. `POST /api/social-collect/browser/close`：主动关闭内建浏览器并清理引用。
5. `POST /api/contacts/[id]/social-collect/build`：基于 `social_snapshots` 快照过滤板块与条目，经 `<SOCIAL_DATA>` 定界防注入提示词调用 `deepseek-chat` 生成 4~8 条不重复画像假设（强制 `sourceType: "cold_start_social"`、`confidence: "low"`、`status: "hypothesis"`），并回写快照摘要。

## 5. WebUI 本地环境配置中心（`.env.local`）

面向本地私有化自用，提供可视化环境变量管理与连通性测试能力，由 `src/lib/settings-guard.ts` 与 `src/lib/env-config.ts` 统一承载：

- **接口契约**：
  - `GET /api/settings/env`：读取 12 项白名单配置状态（密钥仅返回脱敏摘要与来源，绝不回显明文），附带 `aiStatus`、`browserStatus`、`resolvedPaths`、重启提示及 `Cache-Control: no-store, max-age=0`。
  - `PUT /api/settings/env`：严格按 Zod `.strict()` 白名单校验后，以进程内串行互斥锁 + 临时文件 `wx`/`fsync`/Windows 指数退避 `rename` 原子写入 `.env.local`，仅在落盘成功后热更新 `process.env`。
  - `POST /api/settings/env/test`：仅测试当前已保存配置（不接受请求体自定义 URL/Key），先执行 DNS 解析校验拦截云元数据/链路本地/未指定/多播地址，再以 `redirect: "manual"`、8s 超时、零重试优先探测 `GET /models`（零 Token），在 `404`/`405`/`501` 时降级 `POST /chat/completions`（`max_tokens: 4`）；内置并发锁与 1.5s 防刷冷却（`429`）。
- **无损读写与兼容性**：
  - 兼容 `@next/env@15.5.31` 语法，保留 BOM、换行符、注释、非白名单变量及多行引号值；使用 `$` → `\$` 转义及单引号/反引号序列化，规避 Windows 路径 `\r`/`\n` 误转义与变量展开问题。
  - 清空字段时若 `.env` / `.env.development` / `.env.production` 中存在同名非空定义，则在 `.env.local` 写入显式 `KEY=` 遮蔽之，防止旧值复活。
- **热生效与重启判定**：
  - AI 密钥、Base URL 与模型名保存后立即生效；`UPLOAD_DIR` 对后续上传生效（`media_assets.file_path` 在项目目录外保存绝对路径）。
  - `DATABASE_PATH` 变更时保持当前连接不变并在响应及 `/api/health` 中标记 `requiresRestart` / `dbRestartRequired`；采集浏览器运行中变更 `SOCIAL_BROWSER_DATA_DIR` 或 `SOCIAL_BROWSER_EXECUTABLE_PATH` 时标记 `requiresBrowserRestart`。
- **安全边界**：
  - 可通过启动环境变量 `NEWMEET_WEB_ENV_EDIT=false` 锁定 Web 端写入（`/api/settings/env/test` 仍可测试已保存配置）。
  - 读写接口强制 `Sec-Fetch-Site`、`Origin`/`Referer` 与 `Host` 同源校验，写接口强制 `Content-Type: application/json`。
  - `Base URL` 禁止公网明文 `http://` 与云元数据/链路本地地址；变更 `Base URL` 的 `origin` 时禁止沿用旧密钥（要求显式重填或清除），且 `src/lib/ai/client.ts` 在视觉与文本接口不同源时禁止回退使用 `DEEPSEEK_API_KEY`。
  - 本地存储路径（新增/修改时）严格限制于 `<projectRoot>/data/` 沙箱内（经 `realpathSync` 防符号链接逃逸）；`SOCIAL_BROWSER_EXECUTABLE_PATH` 经 `validateBrowserExecutablePath` 在保存与启动前双重校验 Chromium 系浏览器白名单。
