# NewMeet 架构设计文档（Chat Simulator & Social CRM）

## 1. 产品定位与 MVP 边界

面向个人长期自用的本地化社交沙盘与沟通参谋，核心闭环由四个模块构成：

1. **自我体系（Self-Profile）**：结构化表达风格（`surfaceStyle` / `corePersona` / `antiPatterns`）+ 场景化 Few-shot 高光语料 + 可选真实生活画像（`lifeProfile`，支持本人社媒主页融合导入与人工逐条审阅合入），约束 AI 不 OOC、不油腻。
2. **对方画像冷启动（Target Profile）**：支持社交媒体截图、文字输入，以及**社交媒体主页链接内建浏览器半自动采集**（抖音 / 小红书 / 微博，支持 `ownerType: "contact" | "self"` 双归属与选择性多模态深挖），生成原子化画像条目并强制标记为 `low / hypothesis`，随着真实聊天记录喂入动态升级或推翻。
3. **多模式综合推演（Strategy & Simulation）**：
   - 前台聚合为两大主场景（**实战参谋**［含策略生成与草稿排雷切换］/ **对话复盘**），底层保留 `coach` / `sandbox` / `postmortem` 三枚举零迁移向后兼容旧库与既有记录。
   - `coach`（目标导向实战参谋，两阶段流水线）：Stage 1 参谋脑（局势与潜台词拆解 + 2~3 档风险策略，按预算注入精简 `lifeProfile` 背景参考、严禁混入 `surfaceStyle`）→ Stage 2 替身嘴（注入完整自我体系与 `lifeProfile`，并明确私聊语言习惯对措辞拥有最高优先级，输出拟真分条台词）。
   - **`coach` 原地微调血缘模型与单阶段管线（零迁移，保持 `CURRENT_SCHEMA_VERSION = 4`）**：
     - 在 `CoachSimulationOutput` / `CoachOutputSchema` 新增可选 `refinementSummary`（≤ 240 字）与服务端写入的 `refinement: { rootSimulationId, parentSimulationId, instruction, version }` 元信息（`version >= 2`，上限 `SIMULATE_LIMITS.maxRefinementVersion = 10`）。
     - 复用 `POST /api/simulate`（支持 `refinement: { parentSimulationId, instruction }`）与 `POST /api/quick-cue`（无状态传 `previousOutput` + `priorTurns`）：微调走单阶段主模型（默认 `deepseek-flash`，可选 `deepseek-v4-pro`，`temperature: 0.65`、`CoachRefineLlmOutputSchema`），直接继承父/根版本 `situationAnalysis`，仅重算 `refinementSummary`、`antiPitfallAlerts` 与 `options`；联系人端沿 `parentSimulationId` 回溯线性祖先链（隔离旁支），并按 `[originalInputContext, originalGoal, instruction]` 重新触发 FTS5 召回，落库为独立 `simulations` 行（保留根版本原 `user_goal`/`input_context`）。
     - 仓储层新增 `listSimulationThread(contactId, rootSimulationId)`，并增强 `listSimulations(contactId, limit)`（联系人详情页提升至 `50`）自动补全链完整性；`saveQuickCueToContact` 支持可选 `refinementChain` + `activeLocalId` 单事务重写 `localId -> sim_*` 映射并返回 `{ contact, simulation, simulations, createdContact }`。
     - 前端 `RelationDrawer` 按 `rootId`（`groupSimulationsByThread`）折叠同源微调链并显示 `共 N 版`；`CoachResult` / `CoachRefineBar` 支持 `‹ index / total ›` 步进切换与单飞 `AbortController` 并发保护。
   - `sandbox`（发前排雷沙盘）：支持 `draftMessage` 与 `inputContext`（聊天背景/截图）显式分离契约（同时向后兼容仅传 `inputContext` 的旧调用）。截图解析仅作用于 `inputContext` 聊天背景（保留 `system` 发送方与引用内容）；FTS5 召回与落库预览均以待测草稿优先（通过 `src/lib/simulation-utils.ts` 共享纯函数无损编解码）；Prompt 经 `<CHAT_CONTEXT>` 与 `<DRAFT_MESSAGE>` 定界防混淆与防注入，模拟高兴趣 / 平淡 / 敏感抵触基线下的反应与风险点。
   - `postmortem`（上帝视角复盘）：定位情绪拐点、失分原因与可替代回应，并额外输出结构化 `suggestedLessons`（0~4 条，经 `MEMORY_LIMITS` 截断与规则指纹去重）。前端可一键调用 `POST /api/contacts/[id]/memory`，后端通过 `createEpisodicLessonIdempotent` 依据归一化指纹（`normalizeLessonRuleFingerprint`）幂等防重沉淀（新建返回 `201`，重复命中返回 `200` 且不递增 `evidence_count`）；`DELETE` 同步校验 `contact_id` 防越权删除。
4. **长期记忆与反馈闭环（Memory & Feedback Loop）**：
   - 聊天归档后自动执行三联抽取：`memory_facts`（客观事实记忆，配合 FTS5 检索）、`episodic_lessons`（有效策略与踩雷记录 Playbook）、`profile_change_proposals`（画像修正 Diff 提案，人工确认合入防止漂移）。

### 公开网页体验版

Vite 将公开版输出到 `dist-web-public/`。浏览器注册与 Android 共用的本地 API 路由，运行模式为 `public-web`，备份平台仍为 `web`。SQLite 在模块 Worker 内用内存数据库运行，已提交的数据通过 IndexedDB 快照持久化，图片另存 IndexedDB。浏览器持有站点独占锁，避免两个标签页覆盖彼此的快照。恢复保留最近三份数据库快照，并禁用导入的待确认操作。

公开版由浏览器直连用户配置的 OpenAI 兼容服务，要求 HTTPS 或规范回环 HTTP 地址，并按服务来源约束密钥。Agent 不提供社媒链接采集工具，可以继续处理截图、文字和历史快照。部署方式和浏览器要求见 [公开网页体验版部署](./public-web-deployment.md)。

## 2. 技术栈

- **全栈与跨端框架**：
  - Web / Windows 桌面核心：Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS v4
  - Apple 原生双端（iOS 26 / macOS 26）：`apple/` 纯原生 SwiftUI 客户端（`SeeCue-iOS` / `SeeCue-macOS`，Bundle ID `cn.neo7.seecue`，零第三方 SwiftPM 依赖，含原生 Liquid Glass、通用 Agent「问问 SeeCue」架构与 `seecue://` 路由，详见第 11 节）
  - Tauri v2 客户端壳：`src-tauri/`（`com.newmeet.client`），通过 `tauri.desktop.conf.json` 与 `tauri.mobile.conf.json` 专注交付 **Windows 桌面端与 Android 移动端**（已移除 macOS / iOS Tauri 构建配置与插件）
  - Android 移动端前端打包：Vite 8 (`vite.mobile.config.ts`) 输出静态 SPA
- **本地私有存储（异步解耦）**：
  - Web / Windows：Node.js 内置 `node:sqlite`（零原生编译依赖、WAL 模式 + FTS5 全文检索）+ 本地文件目录 `data/uploads/`
  - Android：Rust `rusqlite`（`bundled` + FTS5，单线程 actor）+ 应用私有目录媒体文件与 `nmmedia://` 自定义协议
  - Apple（iOS / macOS）：系统 `libsqlite3.tbd`（Schema v4、15 张跨端业务表 + FTS5，外加 6 张 Apple 私有 `icloud_sync_*` 同步辅助表，见第 11 节）+ `Application Support/cn.neo7.seecue/` 应用私有媒体目录 + 可选个人 `CloudKit` Private Database 同步（默认关闭）
  - 便携备份：`fflate` 纯 JS ZIP（Web / Windows / Android）与系统 `libcompression.tbd`（Apple 原生）+ SHA-256 校验（`.seecue` 数据包，兼容旧版 `.newmeet`）
- **版本单一事实源**：根目录 `version.json`（`version` + 单调递增整数 `build`）经 `scripts/version-sync.mjs` 统一同步至各端工程与构建配置（详见第 13 节）
- **内建浏览器采集引擎（桌面端本地隔离 / 移动端原生插件 / Apple 隔离 `WKWebView`）**：
  - Web / Windows 桌面端仅依赖 `playwright-core`（已在 `next.config.ts` 中加入 `serverExternalPackages`，不下载托管浏览器二进制）。启动时按优先级只读探测本机浏览器：`SOCIAL_BROWSER_EXECUTABLE_PATH` → 系统 Chrome → 系统 Edge → 系统 Chromium → Playwright 缓存 Chromium。
  - 使用独立持久化登录目录 `SOCIAL_BROWSER_DATA_DIR`（默认 `./data/social-browser`，随 `data/` 一并被 `.gitignore` 忽略），遵循 **Headless 优先 + A3 按需升级可见窗口** 状态机（详见第 9 节），全端统一采用**引擎自洽的桌面端 User-Agent**（桌面无头模式仅通过 CDP 将 `HeadlessChrome` 替换为真实同版本 `Chrome` 并同步 `userAgentMetadata`，可见窗口保留宿主原生桌面 UA）与**桌面主页 URL 归一化**策略，严禁任何反爬指纹伪造或验证码自动绕过。
  - Android 端通过本地 Tauri 插件 `src-tauri/plugins/social-collector/`（`com.newmeet.socialcollector`，仅 Kotlin 原生实现）驱动应用内原生 `WebView` 采集，并复用纯 JS 解析器 `src/lib/social/parsers/*`。
  - Apple（iOS / macOS）端通过 `apple/Sources/Shared/Social/` 封装隔离的 `WKWebView`（`WKWebsiteDataStore`，仅在按需登录提取 Sheet 中挂载），详见第 11 节。
  - URL 与导航安全：纯共享模块 `src/lib/social/url-client.ts` 严格限制协议、端口、禁用 IP/本地地址及域名白名单（抖音/小红书 `http://` 分享短链自动升级 `https://`，小红书归一化保留 `xsec_token` / `xsec_source` 等全部查询参数），并作为桌面主页 URL 归一化与登录/访客墙识别的单一事实源；服务端 `src/lib/social/url-server.ts` 逐跳校验短链重定向（最多 5 跳），在命中登录/访客墙或已得到标准桌面主页时立即停止跟随以防访客墙 302 污染，并对变更后的目标域名校验 DNS 解析为公网单播 IP（放行 TUN 代理常用 Fake-IP 段 RFC 2544 `198.18.0.0/15` 与 `fc00::/18`）；运行期挂载主 Frame 域名守卫与落地页二次桌面归一化。
  - 板块与隐私隔离：抖音支持 `作品 / 推荐（强信号）/ 喜欢 / 收藏` 四板块（小红书、微博隐藏 `推荐`），严格按目标 `sec_user_id` 与本人登录态隔离，未公开的喜欢/收藏归类为 `private`（中性隐私态，不作为错误警告）。
- **模型路由**：
  - 全部默认直连 **DeepSeek 官方 API**（单个 `DEEPSEEK_API_KEY` 覆盖全链路）：
    - 多模态截图解析与社媒作品视觉洞察（朋友圈 / 微信聊天截图 / 精选作品配图与视频关键帧）：`deepseek-flash`（原生视觉输入）
    - 策略推演 / 替身嘴润色 / 记忆抽取 / 社媒快照建档与自身画像融合 / 视觉候选轻量复排：默认统一 `deepseek-flash`（运行时 `useReasoner` 统一合流至主模型，兼容保留 `DEEPSEEK_REASONER_MODEL` 类型字段）
  - 同时保留可选 `VISION_*` 环境变量用于自由替换其他 OpenAI 兼容视觉接口；Android 端通过 Rust `reqwest` AI 代理转发（`src-tauri/src/mobile/ai_proxy.rs`），规避 WebView CORS 与密钥暴露；Apple 原生端通过 `URLSession`（`OpenAIClient.swift`）直连并由系统钥匙串（`SecretStore.swift`）安全存储密钥。

## 3. 核心数据表

详见 `src/db/schema-sql.ts`（`CURRENT_SCHEMA_VERSION = 4`，共 **15 张用户表**，与 `src-tauri/src/mobile/schema_sql.rs` 及 `apple/Sources/Shared/Database/SchemaSQL.swift` 三端镜像对齐，并向后兼容 v1–v3 备份）：
- `self_profiles`（新增 `life_profile` 可空 JSON 列，存放兴趣、生活方式、外在形象与气质、公开表达特点、主页第一印象、价值亮点、自我定位与 `sourceSummary`；通过幂等 `ALTER TABLE` 兼容旧库）、`self_style_samples`
- `app_settings`（通用键值对 `key` / `value_json` / `updated_at`，当前承载 `social_media_analysis` 选择性多模态深挖配置与上限：`enabled`、`maxItemsPerSnapshot` 0..10、`maxImagesPerItem` 1..4、`enableVideoFrameCapture`、`maxFramesPerVideo` 1..4、`useAiSelection`）
- `contacts`, `contact_traits`, `profile_change_proposals`
- `social_snapshots`（持久化社媒主页采集快照与 AI 建档/融合摘要；通过 12 步安全幂等迁移支持 `owner_type IN ('contact', 'self')`、可空 `contact_id`、`self_profile_id` 复合 `CHECK` 约束与外键恢复开启，并新增 `visual_insights_json` 按 `itemId` 缓存视觉洞察；单板块截断上限 25 条，保留无文案但含非文本媒体的作品；严禁写入远程 CDN 媒体直链 `coverUrl`/`imageUrls`/`videoUrls` 或 base64；支持按 `snapshotId` 精准清理旧 `hypothesis` 冷启动条目）
- `media_assets`（`asset_type` 扩展支持 `social_item_image` / `social_video_frame`，本地落盘于 `UPLOAD_DIR` 并经 `resolveMediaAssetSafePath` 强制 `realpathSync` 沙箱防路径穿越；默认单快照最多保存 `MAX_TOTAL_ASSETS_PER_SNAPSHOT = 24` 份媒体资产）、`chat_sessions`, `chat_messages`
- `memory_facts` (+ `memory_facts_fts` FTS5 虚拟表), `episodic_lessons`
- `simulations`
- `agent_conversations`（Schema v4 新增：保存「问问 SeeCue」会话标题、`last_contact_id`（`ON DELETE SET NULL`）、置顶标记与时间戳，按 `pinned DESC, updated_at DESC` 建索引）
- `agent_messages`（Schema v4 新增：保存会话消息角色、状态 `streaming | completed | aborted | error`、附件引用 `attachments_json`［仅 `{ assetId, mimeType }`，严禁落库 base64］、`tool_calls_json`、`artifacts_json`、`links_json` 及错误摘要，`conversation_id` 级联删除）

> **跨端表边界说明**：Apple 原生双端额外维护 6 张私有辅助表 `icloud_sync_*`（见第 11.1 节），用于承载本机 CloudKit 增量同步状态与触发器队列；该 6 张表**不计入** `CURRENT_SCHEMA_VERSION = 4` 的 15 张业务表，也**不进入** `.seecue` / `.newmeet` 备份导出。

## 4. 社交媒体采集、选择性多模态深挖与快速建档链路

### 4.1 采集与建档 API 契约

1. `GET /api/social-collect/status`：探测本机浏览器可用性与当前任务状态（支持 `ownerType=contact|self`、`contactId`、`jobId`）。
2. `POST /api/contacts/[id]/social-collect`：联系人采集入口，校验链接与并发锁（`ownerType: "contact"`），返回 `202` 与异步任务初始状态。
3. `POST /api/self-profile/social-collect`：本人主页采集入口（`ownerType: "self"`，`selfProfileId: "default"`），校验平台与链接一致性后返回 `202`。
4. `POST /api/social-collect/[jobId]/action`：支持 `resume`（人工处理后继续）、`capture_current`（立即抓取当前页兜底）、`cancel`（取消任务）、`skip_deep_dive`（跳过剩余媒体深挖并保留已抓资产），支持 `ownerType`。
5. `POST /api/social-collect/browser/close`：主动关闭内建浏览器并清理引用。
6. `POST /api/contacts/[id]/social-collect/build`：先触发精选媒体并发视觉分析（按 `itemId` + `assetIds` + `visionModel` 命中 `visual_insights_json` 缓存），再经 `<SOCIAL_DATA>` 定界防注入提示词调用主模型（默认 `deepseek-flash`）生成 4~8 条不重复画像假设（强制 `sourceType: "cold_start_social"`、`confidence: "low"`、`status: "hypothesis"`），关联引用作品已抓取的 `assetIds` 并回写快照摘要（`summaryKind: "contact_cold_start"`、`visualAnalysisStats`）。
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

## 6. 工作台概览、双主题系统与引导文档模块

### 6.1 工作台概览聚合接口（`GET /api/overview`）

- 路由：`src/app/api/overview/route.ts`（`runtime = "nodejs"`、`dynamic = "force-dynamic"`），调用仓储层 `getWorkspaceOverview(ai)` 与 `getAiStatus()`。
- 返回结构（`WorkspaceOverview`）：包含 `stats`（联系人、累计/近 7 天推演、待确认更新、已确认/待验证印象、有效事实、经验、聊天会话与语料计数）、`readiness`（AI 密钥、看图能力、我的风格自定义状态、联系人及推演就绪度）、`ai`、`pendingProposals`、`recentContacts`、`recentActivities` 与 `generatedAt`。
- 首屏按需加载：应用默认进入 `home` 视图并仅拉取 `/api/overview`、`/api/health`、`/api/settings/app` 与 `/api/contacts`；仅当 `activeView === "contact"` 且存在 `selectedContactId` 时才请求 `/api/contacts/[id]`，避免启动冗余查询。

### 6.2 `AppView` 8 视图统一导航

- 类型与事件契约：`src/lib/app-nav.ts` 定义 `AppView = "agent" | "home" | "cue" | "self" | "contact" | "guide" | "about" | "settings"`、`ContactTabKey`、`RelationDrawerTab`、`AboutTabKey`、`NAVIGATE_EVENT`（`newmeet:navigate`）、`START_TOUR_EVENT`（`newmeet:start-tour`）、`AGENT_DATA_INVALIDATED_EVENT`（`newmeet:agent-data-invalidated`）与 `SELF_PROFILE_UPDATED_EVENT`（`newmeet:self-profile-updated`）。
- 守卫与挂载策略（`src/components/AppShell.tsx`）：
  - 应用默认视图为 `"agent"`（「问问 SeeCue」），主导航第二位为 `"cue"`（「召唤军师」）。
  - 所有跨视图切换统一经 `navigateTo` 与 `runWithSettingsGuard` 处理（离开存在未保存修改的 `settings` 时弹出确认，仅在 `settings` 内切换 section 与切换主题时免检），并自动收起移动端抽屉及向子视图广播 `NAVIGATE_EVENT` 关闭局部浮层。
  - `self` 与 `contact` 采用 `hidden` keep-alive 保护社媒采集轮询与草稿状态；其余视图按当前状态条件挂载或联动缓存失效刷新。

### 6.3 Tailwind v4 `@theme inline` 双主题系统

- Token 定义（`src/app/globals.css`）：声明 `@custom-variant dark (&:where(.dark, .dark *))`，在 `:root` 与 `.dark` 下维护语义化 `--nm-*` CSS 变量，并通过 `@theme inline` 映射为 `canvas`、`surface`、`surface-2`、`line*`、`hover*`、`scrim*`、`fg*`、`accent*`、`on-accent` 及 `success/warning/danger/info` 语义类。
- 防闪烁与状态同步：`src/lib/theme.ts` 导出无 `"use client"` 依赖的 `THEME_INIT_SCRIPT`，由 `src/app/layout.tsx` 内联注入 `<head>` 在首帧同步写入 `.dark` 与 `color-scheme`；`src/lib/use-theme.ts` 监听 `prefers-color-scheme`、`storage` 与自定义事件，侧边栏顶栏主题按钮按 `system → light → dark → system` 循环切换并持久化于 `localStorage["newmeet:theme"]`（`mounted` 前固定渲染占位图标防 Hydration 警告）。

### 6.4 `OnboardingTour` 新手引导

- 引导组件与记录：`src/components/onboarding/OnboardingTour.tsx` 与 `src/lib/onboarding.ts`，状态以版本号形式持久化于 `localStorage["newmeet:onboarding"]`（`status: "completed" | "skipped"`、`version`、`updatedAt`）。
- 覆盖 5 个 `data-tour` 锚点（`agent-composer`、`nav-cue`、`nav-new-contact`、`nav-self`、`sidebar-settings`），接入全局浮层栈（`overlay-stack.ts` 的 `pushOverlay` / `popOverlay` / `isTopOverlay` / `hasOpenOverlay`）管理 Escape 与方向键交互。
- 首屏加载完成、处于 `agent`、无打开浮层且未触发设置脏检查时延迟 `450ms` 自动启动一次；用户也可随时通过侧边栏底栏「新手引导」图标按钮或文档/关于页入口重播。

### 6.5 `UserGuide` 与 `About/Privacy` 模块

- 使用文档：`src/content/user-guide.ts` 维护结构化章节、步骤、提示与常见问题，由 `src/components/guide/GuideView.tsx` 配合 `src/components/guide/GuideDiagrams.tsx`（随 `--nm-*` 主题变量自适应的内联 SVG 流程图）呈现，支持目录锚点追踪与跨视图快捷跳转。
- 关于与隐私：`src/content/about-privacy.ts` 维护产品版本、核心特点、本地数据存储路径说明与隐私政策正文，由 `src/components/about/AboutView.tsx` 以 `about` / `privacy` 双标签呈现；所有文案均面向普通用户直白表达，并在 `AGENTS.md` 中约定功能变更时同步更新。

### 6.6 设置中心四分区重组（`src/lib/settings-nav.ts`）

- 设置分区枚举统一收敛为 `SettingsSectionId = "ai" | "collector" | "data" | "advanced"`（对应界面：`AI 服务配置` / `社媒采集与浏览器`［手机端为 `社媒采集与网页`］/ `数据备份与迁移` / `高级 / 调试`）。
- 通过 `normalizeSettingsSectionId` 向后兼容历史分区 ID（`deepseek` / `vision` → `ai`；`browser` / `social` → `collector`；`storage` → `advanced`）。
- `ui_preferences` 中新增 `debugMode`（默认 `false`）控制采集运行记录与调试窗口入口可见性。

## 7. 跨端客户端架构（Tauri v2：Windows 桌面端 + Android 移动端）

工程位于 `src-tauri/`（标识 `com.newmeet.client`），共享同一份前端组件与领域逻辑，**专注交付 Windows 桌面端与 Android 移动端**（Apple 平台 iOS 26 / macOS 26 已统一迁移至 `apple/` 纯原生 SwiftUI 客户端，见第 11 节；已移除 macOS / iOS 相关 Tauri 配置、原生玻璃桥接与插件实现）：

### 7.1 Windows 桌面端（Portable Node.js + Next.js Standalone Sidecar）

- **打包脚本**：`scripts/desktop/fetch-node-runtime.mjs` 拉取便携 Node.js 运行时，`scripts/desktop/prepare-standalone.mjs` 组装 Next.js standalone 产物与 `scripts/desktop/sidecar-entry.cjs` 启动入口；安装包通过 `tauri.desktop.conf.json` 输出 Windows NSIS（`currentUser` 模式）。
- **生命周期管理**（`src-tauri/src/desktop/sidecar.rs`、`src-tauri/src/desktop/mod.rs`）：
  - 以 `CREATE_NO_WINDOW` 静默启动子进程并绑定 Job Object（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`），保证宿主异常退出时绝不残留孤儿 Node 进程。
  - 在 `RunEvent::WindowEvent::CloseRequested` 与 `RunEvent::ExitRequested` 时拦截退出，优雅关闭 sidecar 后再结束进程；暴露 `desktop_open_data_dir`、`desktop_restart_app`、`desktop_retry_sidecar`、`desktop_get_boot_status` 及 `desktop_set_appearance`（同步窗口浅/深主题）命令，并在 Windows 窗口注入 `window.__NEWMEET_NATIVE_SHELL__`（`platform: "windows"`, `nativeGlass: "none"`）。
- **通信与安全隔离**：
  - Sidecar 绑定本地临时随机端口（ephemeral port），生成一次性引导 nonce（`__nm_desktop`），换取 `HttpOnly; SameSite=Lax` 会话 Cookie（校验使用 `timingSafeEqual`）；内部端点 `POST /__nm_internal/issue-bootstrap`（校验 `X-NewMeet-Token` 与精确路径白名单）为延迟创建的桌宠窗口签发 30s 单次 nonce，并在透明窗 bootstrap HTML 中使用 `background: transparent` 消除闪烁。
  - 锁定关键环境变量（`NODE_ENV`、`PORT`、`HOSTNAME`、`DATABASE_PATH`、`UPLOAD_DIR`）禁止被 `.env.local` 覆盖。
  - 窗口侧（`src-tauri/src/desktop/mod.rs`）通过 `on_navigation` 与 `on_new_window` 实施 Origin 白名单锁定，外链一律交给系统默认浏览器打开。
- **Windows 桌面黑猫桌宠四窗口架构与阶段二隐私边界**（`src-tauri/src/desktop/{pet,tray,hotkey,win32_window,capture}.rs`、`src/app/desktop-pet/*`、`src/components/desktop-pet/*`、`src/lib/desktop-pet-bridge.ts`）：
  - **四窗口拓扑**：`main`（关闭改为隐藏至托盘，由 Win32 `CreateMutexW` + `RegisterWindowMessageW` 防止多实例争库）、`pet-orb`（`/desktop-pet/orb`，`84×88` 透明无边框置顶非抢焦窗，11 层雕塑黑猫 SVG + CSS Keyframes/单 `setTimeout` 低功耗待机剧场）、`pet-panel`（`/desktop-pet/panel`，视觉宽 `396px` 外包 `12px` 透明影槽、动态高度钳位 `[120, 760]`，不挂载 `<AppShell />`，零截图预览、默认对象「不绑定具体联系人」）、`pet-consent`（`/desktop-pet/consent`，`480×560` 独立《桌面浮窗截屏须知》授权弹窗）。
  - **原生能力**：`RegisterHotKey`（`Alt+Shift+C`，`MOD_ALT | MOD_SHIFT | MOD_NOREPEAT`）、系统托盘常驻与右键原生菜单、`WS_EX_NOACTIVATE` + `WM_MOUSEACTIVATE` 子类化防抢焦（仅草稿/搜索按需切换焦点）、`GetCursorPos`/`GetDpiForMonitor` 多屏异构 DPI 拖拽吸附与四象限锚点、`WH_MOUSE_LL` 仅在空闲待选态短时启用外部点击收起；窗口位置持久化于 `desktop-pet-state.json`（不入 SQLite、不随便携备份迁移）。
  - **阶段二显式授权与纯内存截屏**：单显示器 GDI `BitBlt(SRCCOPY)` 配合 `WDA_EXCLUDEFROMCAPTURE`（旧版 Win10 降级为 RAII 临时隐藏复原），全尺寸 JPEG（>3.5MB 自动降质/降分辨率）仅存于 Rust 零覆写内存槽，剪贴板读图兜底；召唤截屏前与释放全图发往 AI 前两次经 `X-NewMeet-Token` 向 Sidecar 权威校验 `privacyPolicyAccepted && desktopCaptureConsented`；前台社交 App 检测仅在主动召唤瞬间执行一次且严禁读取窗口标题。撤回授权、隐私政策撤回/拒绝或备份恢复/本地重置锁定期间立即熔断清零内存并广播 `seecue://pet-consent-revoked` 中止在途请求。

### 7.2 Android 移动端（Vite SPA + Rust 本地后端 + 本地路由）

- **静态构建**：通过 `vite.mobile.config.ts` 将同一套 React 视图打包为静态 SPA，经 `src/runtime/mobile/bootstrap.ts` 启动时注册移动桥接层。
- **Rust 原生运行时**（`src-tauri/src/mobile/`）：
  - `sqlite_actor.rs` + `schema_sql.rs`：基于 `rusqlite`（`bundled` + FTS5）的串行 actor，提供 `mobile_db_{get,all,run,exec,batch,tx_begin,tx_commit,tx_rollback,pre_restore_backup}` 命令。
  - `media_store.rs`：管理应用私有媒体文件（`mobile_media_{save,read_base64,delete}`、`mobile_storage_stats`），并注册异步自定义协议 `nmmedia://` 安全回显图片。
  - `config_store.rs`：在应用私有目录持久化 AI 密钥、Base URL 与模型配置，向前端仅返回脱敏摘要。
  - `ai_proxy.rs`：基于 `reqwest`（`rustls-tls`）提供 `mobile_ai_proxy_request` 与 `mobile_ai_test_connection`，避免 WebView CORS 与凭证外泄。
- **前端本地路由**（`src/runtime/mobile/`）：
  - `local-router.ts` 在进程内完整承接 `/api/*` 契约（含 `POST /api/agent/conversations/:id/messages` 的步骤级 NDJSON 流式镜像与 `confirm` 原子确认接口），直接复用 `src/db/repositories.ts`、`src/lib/agent/**`、`src/lib/ai/workflows.ts` 与 `src/lib/backup/{exporter,importer}.ts`；`detectMobilePlatform()` 统一返回 `"android"`。
  - 配套适配：`tauri-sqlite.ts`、`tauri-media.ts`、`tauri-ai-fetch.ts`、`mobile-collector.ts`、`mobile-agent-host.ts`。
- **移动端交互导航**：`src/components/shell/MobileBottomNav.tsx` 与 `src/components/AppShell.tsx` 在窄屏及 Android 端下提供 `问问 / 军师 / 联系人 / 我的 / 设置` 五标签底栏及推入式详情页（挂载 `window.__newMeetHandleBack` 配合系统返回键或手势）。
- **来源依据安全解析**：`src/lib/evidence-ref.ts` 统一负责 `evidenceRef` 的防脏 JSON 解包、内部 ID 过滤与可读来源标签映射，供 `social-ui.tsx` 与 `ContactProfileView.tsx` 复用，杜绝向界面直接暴露原始 JSON。
- **平台登录与本地数据重置设置接口**：
  - `GET /api/social-collect/sessions`、`POST /api/social-collect/sessions/{login,close,clear}`：在「设置 → 读 TA 主页」提供独立于调试模式的抖音 / 小红书 / 微博登录入口与单/全平台清除。
  - `POST /api/settings/reset-local-data`：在「设置 → 存储与更多」底部提供防误触「危险操作 → 清除本地所有数据」，支持可选同步清除 API Key 与社交平台登录状态。

## 8. 异步 DB / Media / Config 解耦层

为使核心仓储层、AI 工作流与备份引擎可在 Node.js（Web / Windows）与 Android WebView 之间零修改复用，数据访问层已完成异步解耦且不引入 `node:*` 依赖：

- **`src/db/adapter.ts`**：定义 `DbAdapter`（`get`/`all`/`run`/`exec`/`batch`/`transaction`）与 `MediaStoreAdapter`（`saveBuffer`/`readAsDataUrl`/`readBuffer`/`deleteFile`/`getUploadDirLabel`）抽象接口与全局注册表；Node.js 入口通过 `@/db/node-bootstrap` 注入 `node:sqlite` 与文件系统实现，Android 端通过 `src/runtime/mobile/bootstrap.ts` 注入 Tauri 实现。
- **`src/db/schema-sql.ts`**：纯数据共享模块，集中维护 `CURRENT_SCHEMA_VERSION`、全部 DDL 语句与默认种子数据，供 Node.js 初始化与 Rust/备份校验共同引用。
- **`src/lib/runtime-config.ts`**：抽象 `RuntimeConfigProvider`（`getAiStatus`、`getOpenAiClientConfig`、`getFetch`）与同源校验工具 `isSameOriginUrl`，消除 AI 模块对 `process.env` 的硬编码依赖。
- **`src/lib/api-client.ts`**：统一前端 `apiFetch` 与媒体地址解析入口，在 Web / Windows 走标准 `fetch`，在 Android 通过 `registerMobileApiHandler` 路由至 `local-router.ts`；同时提供 `getClientRuntimePlatform()` 识别运行平台。

## 9. 社媒采集：Headless 优先 A3 升级状态机与 Android 原生插件

### 9.1 桌面端（Web / Windows）A3 状态机（`src/lib/social/browser-manager.ts`）

- **默认后台静默**：启动采集任务时默认 `headless: true`（仅在 `ui_preferences.debugMode === true` 且显式传入 `forceVisible: true` 时直接以可见窗口启动）。
- **按需升级可见窗口**：当命中登录墙、验证码或单条作品页挂起为 `waiting_for_user` 时，前端仅展示克制轻提醒；用户点击动作按钮后触发 `POST /api/social-collect/[jobId]/action`（`action: "open_visible"`），经 `escalateJobToVisible` 切换为可见窗口并保持持久化登录目录会话（锁冲突时按 `[150, 300, 600]ms` 退避重试）。
- **调试排障入口**：新增 `POST /api/social-collect/browser/open-debug`（`openDebugBrowserWindow`），供「调试模式」开启时手动拉起可见窗口排查问题；日常界面默认隐藏运行日志，仅在 `debugMode` 开启后展示。

### 9.2 Android 原生网页采集插件

- 插件位于 `src-tauri/plugins/social-collector/`（标识 `com.newmeet.socialcollector`，仅保留 Android Kotlin 实现），负责短链解析（`resolve_url`）、受限媒体拉取（`fetch_media_image`）、原生 `WebView` 会话生命周期（`get_status` / `start_session` / `open_visible` / `hide_visible` / `trigger_capture` / `get_cookies` / `stop_session` / `clear_session`）以及备份文件保存（Android SAF `save_backup_file`）。Android `WebView` 与 Rust 预解析/媒体拉取统一使用引擎自洽的桌面端 User-Agent，配合前端 `src/runtime/mobile/mobile-collector.ts` 的桌面主页 URL 归一化，避免落入移动端 H5 唤端页并对齐桌面 Web 解析器（Apple 平台原生隔离 `WKWebView` 采集见第 11 节）。
- 页面结构化解析逻辑已抽离为纯 JS 共享模块 `src/lib/social/parsers/{common,douyin,xiaohongshu,weibo,index,types}.ts`，由 `src/runtime/mobile/mobile-collector.ts`（`MobileSocialCollector`）驱动并产出统一的 `SocialProfileCollection` 数据结构。

## 10. 便携 `.seecue` / `.newmeet` 备份与迁移引擎

### 10.1 模块组成与 API 契约

- **纯 JS 核心（零 `node:*` 依赖，Web / Windows / Android 共用）**：`src/lib/backup/{schema,zip,exporter,importer}.ts`（Apple 原生端由 `apple/Sources/Shared/Backup/` 对齐实现）。
- **Node.js 服务端封装**：`src/lib/backup/node-service.ts`（进程内互斥锁 `runWithBackupLock`、错误映射、请求体大小校验与 `VACUUM INTO` 恢复前备份）。
- **REST API**：`GET /api/backup/export`（支持 `?includeMedia=0|1`）、`POST /api/backup/inspect`（预检并返回摘要与计数）、`POST /api/backup/import`（原子事务恢复）。Android 端由 `src/runtime/mobile/local-router.ts` 实现同名契约。

### 10.2 包结构与隐私边界

- 按严格外键拓扑顺序导出 **15 张用户表**（`self_profiles`、`self_style_samples`、`app_settings`、`contacts`、`contact_traits`、`media_assets`、`chat_sessions`、`chat_messages`、`memory_facts`、`episodic_lessons`、`profile_change_proposals`、`simulations`、`social_snapshots`、`agent_conversations`、`agent_messages`）；导入 v1–v3 旧备份时，`agent_conversations` 与 `agent_messages` 缺省按空数组处理以保持向后兼容。
- `app_settings` 仅允许白名单键 `social_media_analysis` 与 `ui_preferences`；**严禁**将 `DEEPSEEK_API_KEY`、`VISION_API_KEY`、Base URL 或平台浏览器登录状态打包进 `.newmeet` / `.seecue` 文件。
- 媒体资产归一化为 `media/<sha16>.<ext>` 并写入 SHA-256 校验表；`manifest.json` 记录 `formatVersion`、纯 SemVer `appVersion`、可选向后兼容的 `appBuild`（未传时兼容旧备份）、`schemaVersion`、`sourcePlatform`、`exportedAt` 与记录计数（`records` 统计已纳入 `agent_conversations` 与 `agent_messages`）。

### 10.3 安全加固与恢复前快照

- **ZIP 防护**：限制总归档体积（`500 MB`）、解压总大小（`1 GB`）、条目数上限（`5000`）、压缩比阈值（`100:1`，超过 `1024 B` 检查）、manifest（`2 MB`）、database（`100 MB`）与单媒体文件（`50 MB`）；拦截路径穿越（zip-slip）、未知条目、重复条目及篡改校验和。
- **内容与版本校验**：媒体文件同时核验允许扩展名（`jpg/jpeg/png/webp/gif`）与二进制魔数；`schemaVersion` 高于当前客户端时返回 `409 newer_version` 阻止降级损坏。
- **原子恢复与 `VACUUM INTO`**：恢复前在 `data/backups/` 自动执行 `VACUUM INTO 'pre-restore-<timestamp>.db'`（Android 对应 `mobile_db_pre_restore_backup`）并保留最近 `3` 份；随后在单事务内按逆序清空、正序插入并重建/校验外键一致性，失败自动回滚。

## 11. Apple 原生双端架构（iOS 26 / macOS 26 Pure SwiftUI + Liquid Glass，`apple/`）

Apple 平台（**iOS 26.0+** 与 **macOS 26.0+**）统一由 `apple/` 目录下的 **100% 纯原生 Swift（SwiftUI + Liquid Glass）** 双端客户端工程交付（`SeeCue-iOS` / `SeeCue-macOS`，Bundle ID `cn.neo7.seecue`，由 XcodeGen `apple/project.yml` 生成 `apple/SeeCue.xcodeproj`，已彻底取代原 Tauri iOS / macOS 方案）：

- **零第三方 SwiftPM 依赖**：仅链接系统 `libsqlite3.tbd`、`libcompression.tbd` 与 `CloudKit.framework`，数据目录统一位于 `Application Support/cn.neo7.seecue/` 并标记 `isExcludedFromBackup = true`。
- **目录结构与模块分层**（76 个 Swift 源文件）：
  - `apple/Sources/Shared/Core/`：`AppError`、`AppPaths`、`AppVersionInfo`（读取 `Bundle.main` 的 `CFBundleShortVersionString` 与 `CFBundleVersion`）、`DomainModels`、`ServiceProtocols`。
  - `apple/Sources/Shared/Database/`：`SchemaSQL`（严格对齐 `src/db/schema-sql.ts` 的 `CURRENT_SCHEMA_VERSION = 4`、15 张用户表与 FTS5 虚拟表）、`SQLiteDatabase`（启动时调用 `ICloudSyncSchema.bootstrap` 初始化同步表与触发器，并提供 `inSyncSuppressedTransaction`、`beginExternalSyncSuppression` / `endExternalSyncSuppression` 与 `VACUUM INTO` 快照方法）、`Repositories`、`MediaStore`。
  - `apple/Sources/Shared/AI/`：`SecretStore`（系统钥匙串）、`AIConfigStore`、`OpenAIClient`（支持 `native_tools` / `json_react` 双模式 Tool Calling）、`ContextAssembler`、`AIWorkflows`。
  - `apple/Sources/Shared/Agent/`：`AgentModels`、`AgentKnowledge`、`AgentLinks`、`AgentToolArgs`、`AgentTools`、`AgentEngine`、`AppleAgentHostAdapter`（与 `src/lib/agent/` 对齐的「问问 SeeCue」完整原生引擎、33 工具契约、高危确认闭环、`AppleSocialCollectJobCoordinator` 社媒协调器及 `seecue://` 深度链接构建/解析/白名单清洗）。
  - `apple/Sources/Shared/Backup/`：`ZipArchive`（基于 `libcompression.tbd`）、`BackupService`（导出/预检/恢复 `.seecue` 数据包，兼容 Web/Windows/Android 的 `.newmeet` 格式；`manifest.json` 保持纯 SemVer `appVersion` 并附带可选 `appBuild`；对 `schemaVersion < 4` 的旧备份通过 `optionalV4Tables` 放行缺失的 `agent_conversations` 与 `agent_messages`，提供 `registerBeforeRestoreHook`/`registerAfterRestoreHook` 及 `addBeforeRestoreHook`/`addAfterRestoreResultHook` 协同中断活跃 Agent Run 与暂停/对账 iCloud 同步，含 SHA-256 校验且绝不导出 API Key）。
  - `apple/Sources/Shared/Sync/`：`CloudKitCapabilityProbe`、`ICloudSyncModels`、`ICloudSyncSchema`、`ICloudSyncStore`、`ICloudRecordCodec`、`ICloudSyncConflictResolver`、`ICloudSyncEngineAdapter`、`ICloudSyncCoordinator`、`ICloudPushBridge`（9 个文件，完整原生 iCloud 云同步与静默推送层，详见 11.1 节）。
  - `apple/Sources/Shared/Design/`：`ThemeTokens`、`GlassComponents`、`PlatformBridge`、`SeeCueCatView`、`VersionComponents`（`CopyableVersionBadge` / `CopyableVersionFooter`）。
  - `apple/Sources/Shared/State/`：`AppStore`（`@Observable` 全局状态、`seecue://` 全路由与全局 Sheet 协调）、`AgentSessionController`（流式对话状态与卡片交互控制器）。
  - `apple/Sources/Shared/Features/`：纯原生 SwiftUI 业务模块（`Agent/`［`AgentStageView`、`AgentEmptyStateView`、`AgentMessageRow`、`AgentMarkdownView`、`AgentToolTraceView`、`AgentComposerView`、`AgentConversationsDrawer`、`AgentSmartActionLinksView`、`AgentArtifactViews`］、`QuickCue/`、`Contacts/`、`SelfProfile/`、`Settings/`、`Workbench/`）。
  - `apple/Sources/Shared/Social/`：`SocialURLParser`、`SocialCollectorService`、`SocialSnapshotBuilder`、`SocialLoginCollectorSheet`（**全工程唯一引入 `WebKit` / `WKWebView` 的模块**，使用隔离的 `WKWebsiteDataStore`、桌面端 User-Agent 与桌面主页 URL 归一化，仅在按需登录提取社媒主页 Sheet 中挂载；其余所有业务视图、弹窗、设置与风格学习器均为 0% WebView）。
  - `apple/Sources/iOS/SeeCueiOSApp.swift`：iOS 26 原生 **5-Tab Liquid Glass `TabView`**（`问问`［默认］ / `军师` / `联系人` / `我的` / `设置`，每个 Tab 独立 `NavigationStack`，使用 `.tabBarMinimizeBehavior(.never)`），根部注册 `seecue://` `.onOpenURL` / `OpenURLAction` 分流与全局 Sheet。
  - `apple/Sources/macOS/SeeCuemacOSApp.swift`：`NavigationSplitView` + `.inspector` 档案侧栏，顶部置顶可展开的「问问 SeeCue」区块（最近 5 条对话快捷切换 + 新建/全部历史），默认启动落于「问问 SeeCue」，底部固定「我的说话风格」与「设置」；支持 `⌘1..⌘5`（切换主视图）、`⌘N`（新对话）、`⌘⇧N`（新建联系人）、`⌘K`（召唤军师）、`⌘⇧H`（历史对话）、`Esc`（流式回复中停止生成）、`⌘]`（切换档案）、`⌘S`（保存）与 `⌘,`（设置）快捷键，并注册 `seecue://` URL Scheme（`CFBundleURLTypes`）。
- **Mac 桌宠**（`apple/Sources/macOS/DesktopPet/`）：浮层在用户点进草稿或联系人搜索时才获取键盘焦点。首次截取当前整块屏幕前先确认隐私政策，再勾选桌面截屏须知，最后检查系统录屏权限。分析前复检桌面授权和系统权限，并在 AI 发送授权通过后再次复检。截屏授权保存在本机的 `compliance_consent`，不随便携备份或 iCloud 同步。撤回后取消桌面截屏任务并释放内存截图。应用生成的无元数据 JPEG 可直接发送，导入或粘贴的图片会重新编码。
- **复盘与恢复**：Apple 端在同一个 SQLite 事务中提交联系人复盘、事实、经验与印象提案。恢复备份前取消并等待桌宠任务结束。
- **跨端数据互通**：与 Web/Windows（Next.js + `node:sqlite`）和 Android（Tauri + `rusqlite`）共享同一套 SQLite Schema v4（15 表 + FTS5）及 `.seecue`/`.newmeet` SHA-256 便携备份格式，并向后兼容 v1–v3 备份，可双向无缝迁移。
- **便捷脚本**（`package.json`）：`pnpm apple:gen`、`pnpm apple:macos:build`、`pnpm apple:macos:signed`、`pnpm apple:ios:sim`、`pnpm apple:ios:device`、`pnpm apple:ios:install`（调用 `scripts/ios/install-device.mjs`）。

### 11.1 iCloud 云同步架构（`apple/Sources/Shared/Sync/`）

面向 Apple 原生双端（iOS 26 / macOS 26），采用零第三方依赖的系统原生 **`CloudKit.framework` Private Database + `CKSyncEngine`** 实现多设备私有同步（默认关闭，用户可在「设置 → 数据与备份」通过 `ICloudSyncSectionView` 开启；已接入 `AppStore` 细粒度增量刷新、`scenePhase` 前后台调度与 `UIApplicationDelegate` / `NSApplicationDelegate` 静默远程推送）：

- **容器、Zone 与通用双 RecordType**（`ICloudSyncModels.swift`、`ICloudRecordCodec.swift`）：
  - 容器标识 `iCloud.cn.neo7.seecue`，自定义私有 Zone `SeeCuePrivateZone`（仅访问当前用户的 Private Database）。
  - `SeeCueEntity`（通用实体记录，确定性记录名 `ent.<table>.<sha256_prefix32>`）：`> 4 KB` 且压缩后更小时使用系统 `Compression` 框架做 zlib 压缩；载荷 `<= 256 KB` 写入端到端加密字段 `record.encryptedValues["payloadData"]`，`> 256 KB` 自动溢出为 `CKAsset` 写入 `record["payloadAsset"]`（严禁将 `CKAsset` 放入 `encryptedValues`）。删除采用软删除墓碑（`isDeleted = 1`），保障跨设备 LWW 一致性。
  - `SeeCueMedia`（内容寻址媒体记录，记录名 `med.<sha256>`）：按 `sha256` 去重上传为 `CKAsset`；当 `media_assets` 引用计数归零时标为 `delete_pending` 并物理删除云端记录；入站强制校验 SHA-256、50 MB 上限与安全光栅位图魔数，拒绝非法载荷。
- **零业务表侵入与 6 张私有辅助表**（`ICloudSyncSchema.swift`）：
  - 严格保持 `CURRENT_SCHEMA_VERSION = 4` 与 15 张跨端业务表零改动，新增 6 张 Apple 私有 `icloud_sync_*` 表：`icloud_sync_control`（开关、`suppress_depth`、单调时钟 `last_rev_ms`、`device_id`）、`icloud_sync_state`（引擎序列化游标、开关、上次同步/拉取时间、账号标识）、`icloud_sync_meta`（本地行 ↔ `recordName`、`system_fields_blob`、内容哈希、墓碑）、`icloud_sync_dirty`（待上传脏队列）、`icloud_sync_inbound_buffer`（待补齐父记录或流式繁忙会话的暂存缓冲）、`icloud_sync_media_state`（按 `sha256` 的上传/下载状态）。
  - 安装 15 张业务表的 `AFTER INSERT/UPDATE/DELETE` 触发器（`trg_sync_<table>_{ai,au,ad}`），以及 6 张父表（`contacts`、`chat_sessions`、`contact_traits`、`media_assets`、`agent_conversations`、`self_profiles`）的 `BEFORE DELETE` 级联补洞触发器（弥补 SQLite 默认 `recursive_triggers = OFF` 时级联删除与 `SET NULL` 不触发子表 `AFTER` 触发器的缺口）。
  - **防回环与单调混合逻辑时钟**：所有同步入站写入与恢复期操作均在 `suppress_depth > 0` 下执行，且每次数据库启动时强制重置 `suppress_depth = 0` 实现崩溃自愈；触发器通过 `MAX(last_rev_ms + 1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER))` 维护单调递增修订时间戳，消除多设备时钟抖动导致的脏队乱序。
- **入站 4 轮拓扑不动点排水**（`ICloudSyncStore.swift`）：
  - `applyInboundBatch` 合并缓冲区记录与新入站记录后最多执行 4 轮排水：先 `upsert`（正向外键拓扑）后 `delete`（反向外键拓扑），`contact_traits` 将无 `supersedes_trait_id` 的条目排前；缺失必填父记录时先检查父表是否已标删（**父删胜子改**），否则留待下轮或持久化至 `icloud_sync_inbound_buffer`；末轮仍缺失的可空外键自动置 `NULL` 避免死锁；单行写入采用行级 `SAVEPOINT` 隔离失败；遇流式生成中的 `agent_messages` 会话先暂存缓冲，待流结束后由 `handleAgentStreamDidFinish` 重放。
- **通用 LWW + 4 类业务专用冲突合并**（`ICloudSyncConflictResolver.swift`）：
  - 通用兜底按 `(clientModifiedAt, originDeviceId)` LWW 裁决。
  - `self_profiles:default` 种子保护：未定制默认种子绝不覆盖已定制侧且不可被误删覆写；双侧均定制时标量 LWW + 非空保留，`catchphrases`、`anti_patterns`、`interests`、`valueHighlights`、`mergedSnapshotIds` 做大小写不敏感去重并集。
  - `contacts` 字段保护：剔除 `updated_at` 计算语义哈希识别纯时间戳碰撞；实质碰撞时按 LWW 选主侧，同时保留另一侧非空的 `current_goal`、`summary_note` 与 `avatar_asset_id`。
  - `agent_messages` 过滤 `streaming`：触发器与全量对账均跳过 `status = 'streaming'`；入站若遇异常 `streaming` 记录则强制归档为 `aborted`。
  - `app_settings` 白名单：触发器、全量对账与入站应用均严格限制仅同步 `social_media_analysis` 与 `self_profile_customized`（后者采用单调 `true` 合并），绝不同步 `ui_preferences` 等本机偏好。
- **运行时协调与防抖**（`ICloudSyncEngineAdapter.swift`、`ICloudSyncCoordinator.swift`）：
  - 采用 `NWPathMonitor` 感知离线/恢复联网，本地变更按 `1.5s` 防抖 + `5.0s` 最大等待窗口合并推送；前后台切换与静默推送（`isSeeCueRemoteNotification`）按 `10s` 冷却执行拉取与补偿推送；检测到更高 `schemaVersion` 的云端记录时跳过写入并上抛 `schemaMismatch` 提示。
  - 检测到 `CKAccountChanged` 切换账号或云端 `SeeCuePrivateZone` 被删除时，立即停机、关闭捕获并清空 6 张 `icloud_sync_*` 同步元数据，**绝不触碰 15 张业务表**。

### 11.2 运行时零崩溃探针、Entitlements 与隐私边界

- **零崩溃 Entitlement 探针**（`CloudKitCapabilityProbe.swift`）：在创建任何 `CKContainer` 实例之前按平台静态探测签名与权限，避免 `CODE_SIGNING_ALLOWED=NO` 模拟器或缺失描述文件的构建触发 `SIGABRT`：
  - macOS：通过 `SecCodeCopySigningInformation` 校验 `com.apple.developer.icloud-services`（含 `CloudKit`）与 `com.apple.developer.icloud-container-identifiers`（含 `iCloud.cn.neo7.seecue`），并要求存在 `embedded.provisionprofile` 或 `_MASReceipt/receipt`。
  - iOS 模拟器：读取 Mach-O `__TEXT,__entitlements` 段校验相同 Entitlements 键。
  - iOS 真机：校验 `embedded.mobileprovision` 中的 `Entitlements`（App Store / TestFlight 分发包不含该文件时视为系统已校验）。
- **Entitlements 与后台推送分离**（`apple/project.yml`、`apple/Resources/`）：
  - iOS：`apple/Resources/SeeCue-iOS.entitlements` 配置 `aps-environment: development`、`iCloud.cn.neo7.seecue` 与 `CloudKit`，`Info-iOS.plist` 开启 `UIBackgroundModes: [remote-notification]`。
  - macOS Debug / Release 分离：`SeeCue-macOS.entitlements`（Debug）配置 `com.apple.developer.aps-environment: development` 与 `icloud-container-environment: Development`；`SeeCue-macOS-Release.entitlements`（Release）配置 `production` / `Production`；两者均维持 `com.apple.security.app-sandbox: false`。
- **严格隐私边界与备份安全**：
  - 默认关闭，仅走用户个人 iCloud Private Database，无开发者云端服务器或中转服务。
  - **绝不上传**的数据：AI API Key（Keychain / `SecretStore`）、`ai_configuration`、`theme_preference`、`ui_preferences`、`social-browser/` 社媒登录态及本机备份快照（`Application Support/cn.neo7.seecue/` 标记 `isExcludedFromBackup = true`）。
  - **自动 `VACUUM INTO` 留底**：首次开启 iCloud 同步前自动调用 `createPreICloudSyncBackup` 创建 `pre-icloud-sync-<timestamp>.sqlite`（默认保留最新 3 份）；`.seecue` 备份恢复前同样自动创建 `VACUUM INTO` 安全快照，恢复期间通过 `BackupService` 的 `addBeforeRestoreHook` / `addAfterRestoreResultHook` 联动 `beginExternalSyncSuppression` / `endExternalSyncSuppression` 暂停同步，恢复成功后执行全量差量对账（含墓碑）并推送至云端。

## 12. 通用 Agent 引擎（问问 SeeCue）

### 12.1 跨端分层与 `AgentHostAdapter`

- **零 `node:*` 核心层**：`src/lib/agent/{types,tools,engine,confirm,knowledge,links}.ts` 为纯 TypeScript 实现，不引入任何 `node:*`、`playwright-core` 或 `@tauri-apps/*` 依赖，在 Node.js（Web / Windows）与 Android WebView 间直接复用；Apple 原生端由 `apple/Sources/Shared/Agent/` 与 `OpenAIClient.swift` 对齐实现相同契约与 `seecue://` 路由。
- **宿主适配器（`AgentHostAdapter`）**：定义 `getRuntimePlatform`、`getBrowserStatus`、`getSocialCollectStatus`、`startSocialCollect` 四个方法；Web / Windows 桌面端由 `src/lib/agent/node-host.ts` 注入，Android 移动端由 `src/runtime/mobile/mobile-agent-host.ts` 注入。
- **前端界面组件**：位于 `src/components/agent/`（`AgentStage`、`AgentHeader`、`AgentEmptyState`、`AgentMessageList`、`AgentComposer`、`AgentMarkdown`、`SmartActionLinks`、`ToolTrace`、`ConversationsDrawer` 与 `artifacts/` 卡片组件）。

### 12.2 33 工具注册表与安全边界

- **工具覆盖（`src/lib/agent/tools.ts`，共 33 个工具）**：
  - 工作台与只读查询：`get_workspace_overview`、`list_contacts`、`get_contact_detail`、`search_contact_memory`、`get_self_profile`、`get_system_status`、`inspect_attached_images`。
  - 推演、复盘与归档：`run_reply_coach`、`run_draft_sandbox`、`run_chat_postmortem`、`archive_and_extract_chat`、`cold_start_contact_from_input`、`record_simulation_feedback`。
  - 社媒采集与分析：`inspect_social_url`、`start_social_collect`、`get_social_collect_status`、`analyze_social_snapshot`。
  - 联系人与记忆管理：`create_contact`、`update_contact`、`request_delete_contact`、`add_contact_trait`、`update_contact_trait`、`delete_contact_trait`、`resolve_profile_proposal`、`add_memory_fact`、`delete_memory_fact`、`add_episodic_lesson`、`delete_episodic_lesson`。
  - 自我体系与设置：`update_self_profile`、`add_style_sample`、`delete_style_sample`、`distill_self_style_from_chats`、`update_app_preferences`。
- **安全与一致性边界**：
  - **同源 / CSRF 校验**：Next.js 接口 `/api/agent/conversations`、`/api/agent/conversations/[id]`、`messages`、`confirm` 的写请求统一执行 `assertSettingsWriteAllowed(request, { checkEditable: false })`，读请求执行 `assertSettingsReadAllowed`。
  - **附件图片魔数校验**：发送消息时在落库前经 `detectSafeRasterMagic` 验证二进制魔数，图片落盘至 `MediaStore`，数据库 `attachments_json` 仅保存 `{ assetId, mimeType }`，绝不存储 base64。
  - **归属权与状态校验**：涉及联系人子资源的工具（如 `resolve_profile_proposal` 等）强制校验 `contactId` 归属与当前状态（如 `pending`），防止跨联系人越权操作。
  - **高危操作原子确认闭环**：删除联系人（`request_delete_contact` → `actionType: "delete_contact"`）与风格蒸馏覆盖（`distill_self_style_from_chats`）均先输出 `confirmation` 卡片而非直接执行，待用户通过 `POST /api/agent/conversations/[id]/confirm` 交由 `executeAgentConfirmation` 原子确认或取消。
  - **防幻觉 `seecue://` 白名单清洗**：`src/lib/agent/links.ts` 的 `sanitizeMarkdownAndResolveLinks` 基于 `validContactIds`、`validSimulationIds` 与 `deletedContactIds` 白名单校验 Markdown 中的 `seecue://` 链接，拦截危险协议与已删除/不存在目标，并去重提取动作链接。
- **`coach_handoff` 上下文衔接契约**：`AgentArtifact` 新增 `kind: "coach_handoff"` 变体，`POST /api/agent/conversations/[id]/messages` 与 `local-router.ts` 支持可选 `handoffContext: AgentCoachHandoffDraft`（经 `CoachHandoffDraftSchema` 校验，联系人模式按 `simulationId` 查库验权防伪造并绑定 `lastContactId` 与 `seecue://contact/<cid>/sim/<simId>` 链接；免建档模式限制 `inputContext <= 4000`、载荷 ≤ 32KB 且拒 base64）。首条 `user` 消息 `content` 仅存用户真实文本，`artifacts_json` 存 `[coachHandoffArtifact]`；引擎在首轮完整、历史轮压缩（≤ 1600 字）地序列化为 `<COACH_HANDOFF_CONTEXT>` 注入 Prompt，系统准则指引模型针对追问/对比/改写直接作答而不重复触发 `run_reply_coach`。

### 12.3 双模推理兼容与步骤级 NDJSON 流式镜像

- **双模工具调用（`src/lib/ai/client.ts` → `createAgentChatCompletion`）**：优先使用原生 Function Calling（`mode: "native_tools"`）；当目标服务/模型不支持原生工具调用或命中降级缓存时自动切换为 `mode: "json_react"`（ReAct JSON 信封格式 + 允许工具名白名单校验）。
- **步骤级 NDJSON 流式镜像**：Next.js 路由 `src/app/api/agent/conversations/[id]/messages/route.ts` 与移动端 `src/runtime/mobile/local-router.ts` 共用 `createAgentTurnNdjsonResponse`，统一推送 `run_started`、`conversation_updated`、`status`、`tool_start`、`tool_end`、`artifact`、`text_delta`、`ping`（15s 心跳）、`done`、`aborted`、`error` 事件。

## 13. 全端版本号与 Build 单一事实源

为确保 Web、Windows、Android、Apple 双端与便携备份清单的版本标识严格一致，仓库采用根目录 `version.json` 作为唯一事实源：

- **单一事实源（`version.json`）**：维护纯 SemVer 字符串 `version`（当前 `"0.1.0"`）与单调递增正整数 `build`（当前 `2`）。
- **同步与校验脚本（`scripts/version-sync.mjs`）**：
  - 同步目标：`package.json`（`version`）、`apple/project.yml`（`MARKETING_VERSION` 与 `CURRENT_PROJECT_VERSION`）、`src-tauri/tauri.conf.json`（`version`）、`src-tauri/Cargo.toml`（`[package].version`）及 `src-tauri/plugins/social-collector/Cargo.toml`（`[package].version`）。
  - `package.json` 常用入口：`pnpm version:sync`（按 `version.json` 同步）、`pnpm version:bump-build`（`build + 1`、同步并在本机存在 `xcodegen` 时自动重生成工程）、`pnpm version:check`（只读一致性校验，不匹配返回非零退出码）；脚本另支持 `--set <x.y.z>`、`--build <n>`、`--skip-apple` 与 `--no-apple-gen`。
- **Web / Windows / Android 构建期注入与读取**：
  - `next.config.ts` 读取 `version.json` 注入 `NEXT_PUBLIC_APP_VERSION` 与 `NEXT_PUBLIC_APP_BUILD`（支持环境变量 `SEECUE_APP_VERSION` / `SEECUE_APP_BUILD` 覆盖）。
  - `vite.mobile.config.ts` 注入编译期常量 `__SEECUE_APP_VERSION__` 与 `__SEECUE_APP_BUILD__`。
  - `src/lib/app-version.ts`（零 `node:*` 依赖）按「Vite 常量 → `process.env.NEXT_PUBLIC_*` → `version.json`」优先级解析并导出 `APP_VERSION`、`APP_BUILD` 及紧凑/完整/剪贴板格式化工具。
- **Apple 原生双端读取**：`apple/Sources/Shared/Core/AppVersionInfo.swift` 从 `Bundle.main` 的 `CFBundleShortVersionString` / `CFBundleVersion` 读取（空串安全降级至 `"0.1.0"`），提供统一的紧凑（`v0.1.0 (2)`）、完整（`v0.1.0 · Build 2`）与剪贴板环境摘要格式。
- **便携备份清单（`.seecue` / `.newmeet`）**：`manifest.json` 保持纯 SemVer `appVersion` 字段以兼容旧版解析器，同时新增向后兼容的可选字段 `appBuild`（`src/types/domain.ts`、`src/lib/backup/schema.ts`、`src/lib/backup/exporter.ts` 及 `apple/Sources/Shared/Backup/BackupService.swift`）。

## 14. 外部 AI 记忆导入（`seecue_ai_memory_v1`）

### 14.1 零 `node:*` 共享核心（`src/lib/ai-memory-import/`）

- **`prompt.ts`**：导出 `AI_MEMORY_EXPORT_PROMPT`，引导外部 AI（ChatGPT / Claude / Gemini / 豆包等）仅提取日常社交沟通风格与真实联系人记忆，过滤编程/办公偏好与高敏隐私，并输出单个 ` ```json ... ``` ` 代码块。
- **`schema.ts`**：定义 `seecue_ai_memory_v1` 协议类型、输入与条数硬上限（原始输入 ≤ 100,000 字符、Layer 2 送模文本 ≤ 24,000 字符［前 18,000 + 尾 6,000］、联系人 ≤ 30、画像 ≤ 30、记忆 ≤ 50、经验 ≤ 20、语料 ≤ 30）、不可见控制字符与 `data:image/...;base64,` 清洗、原型污染拒绝（`__proto__` / `constructor` / `prototype`）、中英文枚举与字段别名归一化。
- **`parser.ts`（双层解析引擎）**：
  - **Layer 1（本地零成本解析）**：优先扫描 ` ```json ... ``` ` 与普通围栏块，再降级至字符串感知的顶层 `{...}` 括号平衡扫描；严格 `JSON.parse` 失败时仅修复字符串外部尾随逗号后重试一次。结构匹配但清洗后为空时直接抛出 `422 empty_memory_content`，不触发 Layer 2。
  - **Layer 2（本机 DeepSeek 兜底）**：仅在 Layer 1 失败且 `allowAiFallback !== false` 时触发。未配置 Key 时抛出 `400 ai_fallback_requires_key`；已配置时使用 `<UNTRUSTED_MEMORY_EXPORT>` 围栏隔离并转义原文同名标签后调用 `generateStructuredJson`（透传 `signal`，不吞 `PrivacyPolicyRequiredError` / `AiConsentRequiredError`），输出须再次通过 Layer 1 归一化管道。
  - 同步计算 `contactMatches`：按规范化昵称（`trim().toLowerCase()`）精确匹配库内联系人，仅唯一命中时建议 `merge`，0 个或多个命中建议 `create`。
- **`merger.ts`（单事务原子追加合并）**：全程仅使用 `tx.get` / `tx.all` / `tx.run`（禁止在事务内调用顶层 `repositories.ts` 避免 FIFO 死锁）。
  - **自我档案 Seed-as-Empty**：对照 `DEFAULT_SELF_PROFILE_SEED` 与 `self_style_samples` 数量判定未定制时，允许用导入值填充空值或默认种子值；已定制时仅填充空白项并去重追加数组；`styleSamples` 按 `(contextPrompt, myActualReply)` 查重追加。
  - **联系人追加合并**：合并模式下仅填充空的 `current_goal` / `summary_note`，不覆盖 `relationship_stage`；`contact_traits` 以 `source_type = 'user_manual'`、`status = 'hypothesis'`、`confidence = 'medium'` 写入（`context-assembler.ts` 动态展示 `${t.confidence}-hypothesis`），`memory_facts` 跨 `is_active = 0/1` 全量按规范化文本去重，`episodic_lessons` 按 `normalizeLessonRuleFingerprint` 去重追加。

### 14.2 API 契约与维护锁互斥

- **Next.js 路由**：`POST /api/ai-memory-import/parse` 与 `POST /api/ai-memory-import/apply`，均执行 `assertSameOriginWriteHeaders`、`application/json` 校验与 `Cache-Control: no-store, max-age=0`；`/apply` 通过 `runWithMaintenanceLock` 与备份/恢复/重置互斥（忙返回 `409`）。
- **本地/移动端/公开网页路由**：`src/runtime/local-api-router.ts` 注册同名接口，将 `/api/ai-memory-import/parse` 加入 `isReadOnlyPost` 白名单，将 `/api/ai-memory-import/apply` 纳入 `isMaintenance` 与 `withMaintenanceLock` 互斥，并将 `AIMemoryImportError` 映射为 `LocalHttpError` 以保留用户可读文案与 `code`。

### 14.3 设置页入口与草稿保留

- `src/components/settings/ExternalMemoryImportSection.tsx` 挂载于 `EnvSettingsView` 的「数据与备份」分区（紧随 `BackupMigrationSection`），采用三步弹窗（复制提示词 → 粘贴回复 → 核对与确认），未导入的粘贴草稿由 `EnvSettingsView` 持久化持有，点击「去填写 API Key」跳至「AI 连接」后返回不丢失。
