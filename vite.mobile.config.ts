import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, "src");
const MOBILE_INDEX_HTML = path.resolve(__dirname, "mobile", "index.html");
const DIST_MOBILE_DIR = path.resolve(__dirname, "dist-mobile");
const versionJson = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "version.json"), "utf8")
) as { version: string; build: number };

const BANNED_NODE_BUILTINS = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "dns",
  "domain",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "inspector",
  "module",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "sqlite",
  "stream",
  "string_decoder",
  "sys",
  "timers",
  "tls",
  "tty",
  "url",
  "util",
  "v8",
  "vm",
  "wasi",
  "worker_threads",
  "zlib",
]);

const BANNED_PATH_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\/src\/db\/index(\.[cm]?[jt]sx?)?$/, reason: "Node-only SQLite singleton (src/db/index.ts)" },
  { pattern: /\/src\/db\/adapters\/node-[^/]+$/, reason: "Node-only DB/media adapter (src/db/adapters/node-*)" },
  { pattern: /\/src\/db\/node-bootstrap(\.[cm]?[jt]sx?)?$/, reason: "Node-only runtime bootstrap (src/db/node-bootstrap.ts)" },
  { pattern: /\/src\/lib\/env-config(\.[cm]?[jt]sx?)?$/, reason: "Node-only .env config manager (src/lib/env-config.ts)" },
  { pattern: /\/src\/lib\/backup\/node-service(\.[cm]?[jt]sx?)?$/, reason: "Node-only backup service (src/lib/backup/node-service.ts)" },
  { pattern: /\/src\/lib\/social\/browser-manager(\.[cm]?[jt]sx?)?$/, reason: "Node-only Playwright browser manager (src/lib/social/browser-manager.ts)" },
  { pattern: /\/src\/lib\/social\/url-server(\.[cm]?[jt]sx?)?$/, reason: "Node-only DNS URL resolver (src/lib/social/url-server.ts)" },
  { pattern: /\/src\/lib\/agent\/node-host(\.[cm]?[jt]sx?)?$/, reason: "Node-only Agent host adapter (src/lib/agent/node-host.ts)" },
  { pattern: /\/src\/lib\/http(\.[cm]?[jt]sx?)?$/, reason: "Next.js server HTTP helper (src/lib/http.ts)" },
];

function normalizeToPosix(id: string): string {
  const clean = id.split("?")[0] ?? id;
  return clean.replace(/\\/g, "/");
}

function checkBannedSpecifier(rawId: string): string | null {
  const id = rawId.split("?")[0] ?? rawId;
  if (id.startsWith("node:")) {
    return `Node.js builtin "${id}"`;
  }
  const bareRoot = id.split("/")[0] ?? id;
  if (BANNED_NODE_BUILTINS.has(id) || BANNED_NODE_BUILTINS.has(bareRoot)) {
    return `Node.js builtin "${id}"`;
  }
  if (id === "playwright-core" || id.startsWith("playwright-core/")) {
    return `Playwright package "${id}"`;
  }
  if (id === "next/server" || id.startsWith("next/server/")) {
    return `Next.js server module "${id}"`;
  }
  if (id === "@/db" || id === "@/db/index" || id === "@/db/index.ts") {
    return `Node-only SQLite singleton "${id}"`;
  }
  if (id.startsWith("@/db/adapters/node-")) {
    return `Node-only adapter "${id}"`;
  }
  if (id === "@/db/node-bootstrap" || id === "@/db/node-bootstrap.ts") {
    return `Node-only bootstrap "${id}"`;
  }
  if (id === "@/lib/env-config" || id === "@/lib/env-config.ts") {
    return `Node-only env config "${id}"`;
  }
  if (id === "@/lib/backup/node-service" || id === "@/lib/backup/node-service.ts") {
    return `Node-only backup service "${id}"`;
  }
  if (id === "@/lib/social/browser-manager" || id === "@/lib/social/browser-manager.ts") {
    return `Node-only browser manager "${id}"`;
  }
  if (id === "@/lib/social/url-server" || id === "@/lib/social/url-server.ts") {
    return `Node-only URL resolver "${id}"`;
  }
  if (id === "@/lib/agent/node-host" || id === "@/lib/agent/node-host.ts") {
    return `Node-only Agent host adapter "${id}"`;
  }
  if (id === "@/lib/http" || id === "@/lib/http.ts") {
    return `Next.js server HTTP helper "${id}"`;
  }
  return null;
}

function checkBannedResolvedPath(resolvedId: string): string | null {
  const normalized = normalizeToPosix(resolvedId);
  if (normalized.startsWith("node:")) {
    return `Node.js builtin "${normalized}"`;
  }
  if (normalized.includes("/node_modules/playwright-core/")) {
    return `Playwright package "${normalized}"`;
  }
  if (normalized.includes("/node_modules/next/")) {
    return `Next.js module "${normalized}"`;
  }
  for (const rule of BANNED_PATH_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      return `${rule.reason} (${normalized})`;
    }
  }
  return null;
}

function banNodeImportsInMobilePlugin(): Plugin {
  return {
    name: "newmeet-ban-node-imports",
    enforce: "pre",
    async resolveId(source, importer, options) {
      const directReason = checkBannedSpecifier(source);
      if (directReason) {
        this.error(
          `[mobile-bundle-guard] Forbidden import in mobile bundle: ${directReason}` +
            (importer ? ` (imported by ${importer})` : "")
        );
      }

      if (source.startsWith(".") || source.startsWith("/") || source.startsWith("@/")) {
        const resolved = await this.resolve(source, importer, {
          ...options,
          skipSelf: true,
        });
        if (resolved) {
          const resolvedReason = checkBannedResolvedPath(resolved.id);
          if (resolvedReason) {
            this.error(
              `[mobile-bundle-guard] Forbidden resolved module in mobile bundle: ${resolvedReason}` +
                (importer ? ` (imported by ${importer})` : "")
            );
          }
          return resolved;
        }
      }
      return null;
    },
    load(id) {
      const reason = checkBannedResolvedPath(id);
      if (reason) {
        this.error(`[mobile-bundle-guard] Forbidden module loaded into mobile bundle: ${reason}`);
      }
      return null;
    },
  };
}

function flattenMobileHtmlPlugin(): Plugin {
  return {
    name: "newmeet-flatten-mobile-html",
    enforce: "post",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === "/" || req.url === "/index.html") {
          req.url = "/mobile/index.html";
        }
        next();
      });
    },
    generateBundle(_options, bundle) {
      const htmlEntry = bundle["mobile/index.html"];
      if (htmlEntry && htmlEntry.type === "asset") {
        const rewritten =
          typeof htmlEntry.source === "string"
            ? htmlEntry.source.replace(/\.\.\/assets\//g, "./assets/")
            : htmlEntry.source;
        delete bundle["mobile/index.html"];
        this.emitFile({
          type: "asset",
          fileName: "index.html",
          source: rewritten,
        });
      }
    },
  };
}

export default defineConfig({
  root: __dirname,
  publicDir: false,
  base: "./",
  envPrefix: [],
  plugins: [
    banNodeImportsInMobilePlugin(),
    flattenMobileHtmlPlugin(),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": SRC_DIR,
    },
  },
  define: {
    __NEWMEET_RUNTIME__: JSON.stringify("mobile"),
    __SEECUE_APP_VERSION__: JSON.stringify(
      process.env.SEECUE_APP_VERSION?.trim() || versionJson.version
    ),
    __SEECUE_APP_BUILD__: JSON.stringify(
      process.env.SEECUE_APP_BUILD?.trim() || String(versionJson.build)
    ),
  },
  server: {
    port: 1420,
    strictPort: true,
    host: "127.0.0.1",
  },
  build: {
    outDir: DIST_MOBILE_DIR,
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        index: MOBILE_INDEX_HTML,
      },
    },
  },
});
