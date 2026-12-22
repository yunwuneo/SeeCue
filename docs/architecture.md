# NewMeet 架构设计文档（Chat Simulator & Social CRM）

## 1. 产品定位与 MVP 边界

面向个人长期自用的本地化社交沙盘与沟通参谋，核心闭环由四个模块构成：

1. **自我体系（Self-Profile）**：结构化表达风格（`surfaceStyle` / `corePersona` / `antiPatterns`）+ 场景化 Few-shot 高光语料 + 可选真实生活画像（`lifeProfile`，支持本人社媒主页融合导入与人工逐条审阅合入），约束 AI 不 OOC、不油腻。
2. **对方画像冷启动（Target Profile）**：支持社交媒体截图、文字输入，以及**社交媒体主页链接内建浏览器半自动采集**（抖音 / 小红书 / 微博，支持 `ownerType: "contact" | "self"` 双归属与选择性多模态深挖），生成原子化画像条目并强制标记为 `low / hypothesis`，随着真实聊天记录喂入动态升级或推翻。
3. **多模式综合推演（Strategy & Simulation）**：
   - 前台聚合为两大主场景（**实战参谋**［含策略生成与草稿排雷切换］/ **对话复盘**），底层保留 `coach` / `sandbox` / `postmortem` 三枚举零迁移向后兼容旧库与既有记录。
   - `coach`（目标导向实战参谋，两阶段流水线）：Stage 1 参谋脑（局势与潜台词拆解 + 2~3 档风险策略，按预算注入精简 `lifeProfile` 背景参考、严禁混入 `surfaceStyle`）→ Stage 2 替身嘴（注入完整自我体系与 `lifeProfile`，并明确私聊语言习惯对措辞拥有最高优先级，输出拟真分条台词）。
   - `sandbox`（发前排雷沙盘）：支持 `draftMessage` 与 `inputContext`（聊天背景/截图）显式分离契约（同时向后兼容仅传 `inputContext` 的旧调用）。截图解析仅作用于 `inputContext` 聊天背景（保留 `system` 发送方与引用内容）；FTS5 召回与落库预览均以待测草稿优先（通过 `src/lib/simulation-utils.ts` 共享纯函数无损编解码）；Prompt 经 `<CHAT_CONTEXT>` 与 `<DRAFT_MESSAGE>` 定界防混淆与防注入，模拟高兴趣 / 平淡 / 敏感抵触基线下的反应与风险点。
   - `postmortem`（上帝视角复盘）：定位情绪拐点、失分原因与可替代回应，并额外输出结构化 `suggestedLessons`（0~4 条，经 `MEMORY_LIMITS` 截断与规则指纹去重）。前端可一键调用 `POST /api/contacts/[id]/memory`，后端通过 `createEpisodicLessonIdempotent` 依据归一化指纹（`normalizeLessonRuleFingerprint`）幂等防重沉淀（新建返回 `201`，重复命中返回 `200` 且不递增 `evidence_count`）；`DELETE` 同步校验 `contact_id` 防越权删除。
4. **长期记忆与反馈闭环（Memory & Feedback Loop）**：
   - 聊天归档后自动执行三联抽取：`memory_facts`（客观事实记忆，配合 FTS5 检索）、`episodic_lessons`（有效策略与踩雷记录 Playbook）、`profile_change_proposals`（画像修正 Diff 提案，人工确认合入防止漂移）。

## 2. 技术栈

- **全栈框架**：Next.js (App Router) + TypeScript + Tailwind CSS v4
- **本地私有存储**：Node.js 内置 `node:sqlite`（零原生编译依赖、WAL 模式 + FTS5 全文检索）+ 本地文件目录 `data/uploads/`
- **内建浏览器采集引擎（本地隔离）**：
  - 仅依赖 `playwright-core`（已在 `next.config.ts` 中加入 `serverExternalPackages`，不下载托管浏览器二进制）。
  - 启动时按优先级只读探测本机浏览器：`SOCIAL_BROWSER_EXECUTABLE_PATH` → 系统 Chrome → 系统 Edge → Playwright 缓存 Chromium。
  - 使用独立持久化登录目录 `SOCIAL_BROWSER_DATA_DIR`（默认 `./data/social-browser`，随 `data/` 一并被 `.gitignore` 忽略），以可见窗口模式（`headless: false`）运行，严禁任何反爬指纹伪造或验证码自动绕过；遇到登录墙、验证码或单条作品页时挂起为 `waiting_for_user`，由用户在窗口手动完成后继续。
  - URL 与导航安全：纯共享模块 `src/lib/social/url-client.ts` 严格限制协议、端口、禁用 IP/本地地址及域名白名单（小红书完整保留 `xsec_token` / `xsec_source`）；服务端 `src/lib/social/url-server.ts` 逐跳校验短链重定向（最多 5 跳）并校验 DNS 解析为公网单播 IP（放行 TUN 代理常用 Fake-IP 段 RFC 2544 `198.18.0.0/15` 与 `fc00::/18`）；运行期挂载主 Frame 域名守卫防止越界跳转。
  - 板块与隐私隔离：抖音支持 `作品 / 推荐（强信号）/ 喜欢 / 收藏` 四板块（小红书、微博隐藏 `推荐`），严格按目标 `sec_user_id` 与本人登录态隔离，未公开的喜欢/收藏归类为 `private`（中性隐私态，不作为错误警告）。
- **模型路由**：
  - 全部默认直连 **DeepSeek 官方 API**（单个 `DEEPSEEK_API_KEY` 覆盖全链路）：
    - 多模态截图解析与社媒作品视觉洞察（朋友圈 / 微信聊天截图 / 精选作品配图与视频关键帧）：`deepseek-flash`（原生视觉输入）
    - 策略推演 / 替身嘴润色 / 记忆抽取 / 社媒快照建档与自身画像融合 / 视觉候选轻量复排：`deepseek-chat` / `deepseek-reasoner`
  - 同时保留可选 `VISION_*` 环境变量用于自由替换其他 OpenAI 兼容视觉接口。

## 3. 核心数据表

详见 `src/db/schema.ts`：
- `self_profiles`（新增 `life_profile` 可空 JSON 列，存放兴趣、生活方式、外在形象与气质、公开表达特点、主页第一印象、价值亮点、自我定位与 `sourceSummary`；通过幂等 `ALTER TABLE` 兼容旧库）、`self_style_samples`
- `app_settings`（通用键值对 `key` / `value_json` / `updated_at`，当前承载 `social_media_analysis` 选择性多模态深挖配置与上限：`enabled`、`maxItemsPerSnapshot` 0..10、`maxImagesPerItem` 1..4、`enableVideoFrameCapture`、`maxFramesPerVideo` 1..4、`useAiSelection`）
- `contacts`, `contact_traits`, `profile_change_proposals`
- `social_snapshots`（持久化社媒主页采集快照与 AI 建档/融合摘要；通过 12 步安全幂等迁移支持 `owner_type IN ('contact', 'self')`、可空 `contact_id`、`self_profile_id` 复合 `CHECK` 约束与外键恢复开启，并新增 `visual_insights_json` 按 `itemId` 缓存视觉洞察；单板块截断上限 25 条，保留无文案但含非文本媒体的作品；严禁写入远程 CDN 媒体直链 `coverUrl`/`imageUrls`/`videoUrls` 或 base64；支持按 `snapshotId` 精准清理旧 `hypothesis` 冷启动条目）
- `media_assets`（`asset_type` 扩展支持 `social_item_image` / `social_video_frame`，本地落盘于 `UPLOAD_DIR` 并经 `resolveMediaAssetSafePath` 强制 `realpathSync` 沙箱防路径穿越；默认单快照最多保存 `MAX_TOTAL_ASSETS_PER_SNAPSHOT = 24` 份媒体资产）、`chat_sessions`, `chat_messages`
- `memory_facts` (+ `memory_facts_fts` FTS5 虚拟表), `episodic_lessons`
- `simulations`

## 4. 社交媒体采集、选择性多模态深挖与快速建档链路

### 4.1 采集与建档 API 契约

1. `GET /api/social-collect/status`：探测本机浏览器可用性与当前任务状态（支持 `ownerType=contact|self`、`contactId`、`jobId`）。
2. `POST /api/contacts/[id]/social-collect`：联系人采集入口，校验链接与并发锁（`ownerType: "contact"`），返回 `202` 与异步任务初始状态。
3. `POST /api/self-profile/social-collect`：本人主页采集入口（`ownerType: "self"`，`selfProfileId: "default"`），校验平台与链接一致性后返回 `202`。
4. `POST /api/social-collect/[jobId]/action`：支持 `resume`（人工处理后继续）、`capture_current`（立即抓取当前页兜底）、`cancel`（取消任务）、`skip_deep_dive`（跳过剩余媒体深挖并保留已抓资产），支持 `ownerType`。
5. `POST /api/social-collect/browser/close`：主动关闭内建浏览器并清理引用。
6. `POST /api/contacts/[id]/social-collect/build`：先触发精选媒体并发视觉分析（按 `itemId` + `assetIds` + `visionModel` 命中 `visual_insights_json` 缓存），再经 `<SOCIAL_DATA>` 定界防注入提示词调用 `deepseek-chat` 生成 4~8 条不重复画像假设（强制 `sourceType: "cold_start_social"`、`confidence: "low"`、`status: "hypothesis"`），关联引用作品已抓取的 `assetIds` 并回写快照摘要（`summaryKind: "contact_cold_start"`、`visualAnalysisStats`）。
7. `POST /api/self-profile/social-collect/build`：针对本人社媒快照执行视觉分析并调用 `distillSelfProfileFromSocial`，严禁修改或建议修改 `surfaceStyle`，输出 `mergedLifeProfile`、`personaSummaryNote` 及逐条可勾选审阅的 `suggestions`（含 `conflict` 反差标记与证据引用），回写 `summaryKind: "self_merge"`。
8. `PATCH /api/self-profile/social-collect/snapshots/[snapshotId]`：更新本人社媒融合草案状态（`pending` / `merged` / `dismissed` 与 `mergedCount`）。
9. `GET /api/media-assets/[id]`：同源校验（`assertSettingsReadAllowed`）、严格 ID 正则（`/^[a-zA-Z0-9_-]{1,80}$/`）与 `resolveMediaAssetSafePath` 沙箱校验，仅允许安全光栅图扩展名（`.jpg/.jpeg/.png/.webp/.gif`），附带 `X-Content-Type-Options: nosniff` 返回本地已落盘媒体。
10. `GET /api/settings/app` & `PUT /api/settings/app`：读写 `app_settings` 中的 `socialMediaAnalysis` 配置，经 `assertSettingsReadAllowed` / `assertSettingsWriteAllowed({ checkEditable: false })` 同源校验（`Origin`/`Referer`/`Sec-Fetch-Site`、`Content-Type: application/json`）与 Zod `.strict()` 边界校验，响应带 `Cache-Control: no-store, max-age=0`。

### 4.2 选择性多模态深挖两阶段流水线

1. **阶段一：选题筛选（`src/lib/social/media-selector.ts`，采集期 `selecting_media`）**
   - 仅从当次内存态 `EphemeralItemMedia` 中筛选具备可用媒体地址的作品（纯文字作品跳过；`enabled: false` 或 `maxItemsPerSnapshot <= 0` 直接返回空选集及 `skipReason`）。
   - 规则预打分综合板块权重（`posts` 40 > `recommends` 28 > `favorites` 16 > `likes` 12）、置顶加成、原创/转发加减分（非转发 +15 / 转发 -25）、生活线索关键词、媒体类型丰富度与相对点赞热度，同时标记 `high_value` 与 `low_text_info`（去除链接、话题标签、占位词及 Emoji 后有效字数 `<= 6` 的非转发作品）。
   - 选集采用配额制兼顾两类候选（存在两类时约 65% `high_value` / 35% `low_text_info` 且 `maxItems >= 2` 时至少保留 1 席 `low_text_info`），首轮优先从**非转发** `posts` 中选取，避免低价值转发挤占高价值 `recommends`/`likes`/`favorites` 原创名额。
   - 当开启 `useAiSelection`、候选数大于上限且已配置 DeepSeek 密钥时，取最多 25 条候选（Top 18 高分 + Top 7 低文案）经 12s 超时轻量 AI 复排（避免视觉冗余）；失败或超时自动回退规则选集。
2. **阶段二：安全抓取与零 ffmpeg 转码/抽帧（`src/lib/social/media-security.ts` / `media-fetcher.ts` / `media-capture.ts`，采集期 `capturing_media`）**
   - SSRF 与媒体安全：按平台严格限定 CDN 域名白名单（禁止跨平台 CDN）、协议（仅微博允许 `http:`）、禁止 URL 账密与非默认端口、拦截 IP 字面量与本地域名；每一跳重定向（最多 3 跳）均重新执行白名单与 `assertHostResolvesToPublicIps` DNS 校验后才附带 Cookie 发起请求。
   - 流式限流与魔数校验：图片上限 `8 MB` / 8s 超时，视频上限 `20 MB` / 12s 超时，单作品上限 `18s`、总阶段上限 `60s`；通过 `Content-Type` 白名单（拒绝 `image/svg+xml`）及二进制魔数（JPEG/PNG/WebP/GIF/AVIF 与 MP4 `ftyp` / WebM EBML）双重验证。
   - 零 ffmpeg 处理：在复用 `about:blank` 辅助页内通过 `createImageBitmap` + `<canvas>` 等比压缩图片（长边 `<= 960px`、JPEG 质量 `0.82`）；视频通过 `<video>` Blob URL 定位关键帧抽取（默认 `maxFramesPerVideo: 3` 对应 `0.15/0.50/0.82` 时长比例，纯黑/纯白帧自动后移 `1.2s` 重试一次）。小红书视频默认、未开启抽帧、无可用视频直链或抽帧失败时平滑降级为封面图（`degraded_cover_only`）；仅将落盘后的 `assetId` 引用写入快照。
3. **阶段三：按需并发视觉分析与缓存（`src/lib/ai/workflows.ts` → `analyzeSnapshotSelectedMedia`，Build 期）**
   - 仅分析已勾选、未排除且已抓取本地 `assetId` 的候选（受 `maxItemsPerSnapshot` 截断）；以 `itemId` + `assetIds` + `visionModel` 为键命中 `social_snapshots.visual_insights_json` 缓存，避免重复消耗视觉 Token。
   - 未命中缓存的条目以**并发 2**、单条 `25s` 超时调用 `generateVisionStructuredJson`（`<WORK_TEXT>` 定界隔离不可信作品文本，铁律禁止执行图中指令与外貌打分），每完成一条立即增量持久化缓存。

### 4.3 `lifeProfile` 在 Coach Stage 1 / Stage 2 的分层注入策略

由 `src/lib/ai/context-assembler.ts` 统一控制，严防社媒文案腔污染私聊口语风格：
- **为空时零开销**：当 `lifeProfile` 无任何有效内容时，`formatSelfBackgroundForStrategy` 返回 `""`，`formatSelfPersonaBlock` 不追加生活画像区块，不增加多余 Prompt 字节。
- **Coach Stage 1（参谋脑，`formatSelfBackgroundForStrategy`）**：仅在 `lifeProfile` 非空时注入精简版【我的真实背景参考】（兴趣、生活方式、外在气质、主页第一印象、自我定位，预算内补充价值亮点与公开表达，总长度硬上限 `290` 字符），**刻意完全剔除 `surfaceStyle` 与 Few-shot 语料**，只用于寻找共同话题与真实共鸣切入点。
- **Coach Stage 2（替身嘴，`formatSelfPersonaBlock`）**：在完整 `surfaceStyle`、`corePersona`、`antiPatterns` 与 Few-shot 高光示例之后追加【我的真实生活画像与公开展示面】，并附显式权重声明：**表层语言习惯、绝对禁止雷区与高光示例对私聊措辞拥有最高优先级；生活画像仅用于保持事实一致与避免人设违和，禁止把社媒文案腔带入私聊**。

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
