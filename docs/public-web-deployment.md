# 部署 SeeCue 公开网页体验版

```sh
pnpm install
pnpm web:public:dev
pnpm web:public:build
```

开发地址是 `http://127.0.0.1:1421`。发布时将 `dist-web-public/` 整个目录部署到 HTTPS 静态站点，保留 `assets/`、`theme-init.js` 和 `_headers`。站点可放在域名根目录或以斜杠结尾的子目录，例如 `https://example.com/seecue/`。使用 `application/wasm` 提供 `.wasm` 文件。应用在浏览器中运行，部署只需静态文件服务，无需部署 API 路由、数据库服务或配置 COOP/COEP。

可在构建前设置以下公开链接。把它们写入构建环境或项目的 `.env.local`，修改后重新构建。

| 环境变量 | 默认地址 |
| --- | --- |
| `VITE_PUBLIC_DOWNLOAD_URL` | `https://github.com/yunwuneo/SeeCue/releases` |
| `VITE_PUBLIC_SELF_HOST_URL` | `https://github.com/yunwuneo/SeeCue#快速启动` |

## HTTPS 响应头

页面内置 CSP。请同时在 HTTP 响应中设置下列头部。防嵌入规则 `frame-ancestors` 由 HTTP 响应头生效。

```text
Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; script-src-attr 'none'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; worker-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
```

- **Cloudflare Pages**：构建命令填 `pnpm web:public:build`，输出目录填 `dist-web-public`。构建随包生成的 `_headers` 会为静态文件设置上述响应头。
- **Nginx**：让站点根目录指向构建输出，加载 `mime.types` 并确认其包含 `application/wasm wasm;`。在对应的 `server` 或 `location` 为每一项添加 `add_header Header-Name "Header value" always;`。保留末尾斜杠并让 `index index.html;` 处理入口。
- **Vercel**：选择 Other 框架，设置构建命令与输出目录。在项目根目录的 `vercel.json` 添加一条 `headers` 规则，`source` 为 `/(.*)`，`headers` 数组逐项使用 `{"key":"响应头名称","value":"上述响应头的值"}`。Vercel 使用此配置来下发响应头。

## AI 连接与本地数据

用户在「设置 → AI 连接」填写自己的 API Key，浏览器直接调用提供 OpenAI 兼容接口的服务。服务需允许部署页面来源通过 CORS 访问，包括预检请求、`Authorization` 和 `Content-Type`，以及 `GET` 和 `POST` 方法。接口应使用最终的 HTTPS 地址。仅 `localhost` 或 `127.0.0.1` 可使用 HTTP。浏览器或服务商的本机网络访问规则可能要求额外授权。自定义服务连不上时，可尝试 DeepSeek 官方 API、SeeCue App 或自托管版。

档案和图片按浏览器站点保存，密钥保存在同一站点的浏览器设置中，可一键清除。同一浏览器配置下，同一站点一次可打开一个 SeeCue 工作区。清理网站数据、使用无痕窗口或更换部署域名都可能影响数据能否保留或访问。请定期从「设置 → 数据与备份」导出 `.seecue` 数据包。公开版导入上限为 100 MB 压缩包和 250 MB 解压内容，较大的包可在 App 或自托管版中导入。公开版支持粘贴截图与文字，社交主页链接采集需使用 App 或自托管版。
