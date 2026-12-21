# NewMeet · 个性化社交沙盘与沟通参谋（Chat Simulator & Social CRM）

面向真实社交场景的**本地私有化**沟通参谋与社交 CRM：
- **模块一 · 自我体系（Self-Profile）**：结构化风格档案 + 绝不触碰的油腻雷区 + 场景化 Few-shot 切片，配合「参谋脑 + 替身嘴」两阶段生成，告别 AI 味与 OOC。
- **模块二 · 对方画像冷启动**：社媒展示面信息强制标记为 `low / hypothesis`，随真实聊天通过 Diff 提案动态验证或推翻。
- **模块三 · 三模式综合推演**：实战参谋（目标导向）/ 沙盘排雷（发前反应预测）/ 上帝视角复盘。
- **模块四 · 长期记忆与反馈闭环**：聊天归档 3 秒快审（支持一键互换左右角色）→ 自动沉淀事实记忆（SQLite FTS5 trigram 混合检索）+ 红绿灯实战 Playbook + 画像修正提案。

## 快速启动

### 1. 环境准备
需要 **Node.js >= 22.5**（内置 `node:sqlite`，零原生 C++ 编译依赖）与 `pnpm`。

### 2. 配置环境变量
```bash
cp .env.example .env.local
```
编辑 `.env.local`，填入你的 `DEEPSEEK_API_KEY`（**单个 Key 即可同时驱动文本推演与原生多模态截图解析**）：
```env
DEEPSEEK_API_KEY=sk-xxxx
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_CHAT_MODEL=deepseek-chat
# 深度推演可切换为 deepseek-reasoner，或保持 deepseek-chat 获得更快响应
DEEPSEEK_REASONER_MODEL=deepseek-chat
# 多模态看图模型（直接支持 Cmd+V 粘贴微信聊天与朋友圈截图）
DEEPSEEK_VISION_MODEL=deepseek-flash
```

> 默认直接使用 DeepSeek 官方 `deepseek-flash` 进行原生多模态截图识别（支持 JPEG/PNG/WebP Base64 直传与超长上下文）；如有需要也可通过可选环境变量 `VISION_API_KEY` / `VISION_BASE_URL` / `VISION_MODEL` 单独覆盖。

### 3. 启动服务
```bash
pnpm install
pnpm dev
```
浏览器打开 `http://localhost:3000`。所有个人数据与图片均保存在本地 `./data/` 目录（已加入 `.gitignore`）。
