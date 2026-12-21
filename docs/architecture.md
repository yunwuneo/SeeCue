# NewMeet 架构设计文档（Chat Simulator & Social CRM）

## 1. 产品定位与 MVP 边界

面向个人长期自用的本地化社交沙盘与沟通参谋，核心闭环由四个模块构成：

1. **自我体系（Self-Profile）**：结构化表达风格 + 绝对雷区（Anti-patterns）+ 场景化 Few-shot 高光语料，约束 AI 不 OOC、不油腻。
2. **对方画像冷启动（Target Profile）**：支持社交媒体截图或文字输入，生成原子化画像条目并强制标记为 `low / hypothesis`，随着真实聊天记录喂入动态升级或推翻。
3. **多模式综合推演（Strategy & Simulation）**：
   - `coach`（目标导向实战参谋）：局势与潜台词拆解 → 2~3 档风险策略 → 贴合我本人风格的拟真分条台词。
   - `sandbox`（发前排雷沙盘）：输入草稿，模拟对方在高兴趣 / 平淡 / 敏感抵触基线下的反应与风险点。
   - `postmortem`（上帝视角复盘）：定位情绪拐点、失分原因与可替代回应。
4. **长期记忆与反馈闭环（Memory & Feedback Loop）**：
   - 聊天归档后自动执行三联抽取：`memory_facts`（客观事实记忆，配合 FTS5 检索）、`episodic_lessons`（有效策略与踩雷记录 Playbook）、`profile_change_proposals`（画像修正 Diff 提案，人工确认合入防止漂移）。

## 2. 技术栈

- **全栈框架**：Next.js (App Router) + TypeScript + Tailwind CSS v4
- **本地私有存储**：Node.js 内置 `node:sqlite`（零原生编译依赖、WAL 模式 + FTS5 全文检索）+ 本地文件目录 `data/uploads/`
- **模型路由**：
  - 全部默认直连 **DeepSeek 官方 API**（单个 `DEEPSEEK_API_KEY` 覆盖全链路）：
    - 多模态截图解析（朋友圈 / 微信聊天截图）：`deepseek-flash`（原生视觉输入）
    - 策略推演 / 替身嘴润色 / 记忆抽取：`deepseek-chat` / `deepseek-reasoner`
  - 同时保留可选 `VISION_*` 环境变量用于自由替换其他 OpenAI 兼容视觉接口。

## 3. 核心数据表

详见 `src/db/schema.ts`：
- `self_profiles`, `self_style_samples`
- `contacts`, `contact_traits`, `profile_change_proposals`
- `media_assets`, `chat_sessions`, `chat_messages`
- `memory_facts` (+ `memory_facts_fts` FTS5 虚拟表), `episodic_lessons`
- `simulations`
