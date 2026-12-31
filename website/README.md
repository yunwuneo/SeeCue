# SeeCue 官网静态站点

纯静态 HTML5 + 原生 CSS + 原生 ES Module JS 实现，零构建工具、零外部 CDN、零 webfont。

## 本地预览

由于浏览器在 `file://` 协议下会限制 ES Module 加载，请使用任意静态文件服务器预览。例如在仓库根目录执行：

```bash
python3 -m http.server -d website 4173
```

然后打开 `http://localhost:4173`。

也可以直接用 Node.js：

```bash
npx --yes serve website -l 4173
```

## 静态部署

整个 `website/` 目录即为完整的发布产物，可直接上传到任意静态托管服务（GitHub Pages、Cloudflare Pages、Nginx、对象存储静态网站托管等），无需安装依赖或执行构建命令。

## 目录说明

- `index.html`：单页入口，包含防闪烁主题脚本、内联 Lucide 图标 sprite 与默认体验沙盘的静态预渲染内容。
- `assets/css/`：`tokens.css`（与主应用一致的 `--nm-*` 双主题变量）、`keyframes.css`、`base.css`、`sections.css`。
- `assets/js/`：原生 ES Module 交互模块（黑猫 IP 状态机、体验沙盘、iOS 滚动导览与轮播、档案抽屉、`.seecue` 打包演示、多端切换与三态主题切换）。
- `assets/img/`：从仓库 `docs/` 复制并压缩的 WebP / PNG 图片资源与分享封面 `og-cover.png`。

## 素材与图标说明

- 界面截图来源于 `docs/screenshots/ios/` 与 `docs/screenshots/hero-{light,dark}.png` 的只读副本（示例人物均为虚构演示数据）。
- 图标路径取自 [Lucide](https://lucide.dev)（ISC License），内联在 `index.html` 顶部的 SVG sprite 中。
- 品牌徽标与黑猫 IP 图形严格移植自应用源码 `src/components/BrandMark.tsx` 与 `src/components/SeeCueCat.tsx`。
