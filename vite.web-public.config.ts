import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv, type Plugin } from "vite";
import versionMeta from "./version.json";

const project = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(project, "web-public");
const builtins = new Set(builtinModules.filter((name) => !name.startsWith("node:")));
const forbiddenPackages = /^(?:next|playwright-core|@tauri-apps\/[^/]+)(?:\/|$)/;
const nodeOnlySource = /^(?:runtime\/mobile\/|mobile-entry\.|app\/(?:api\/|layout\.|page\.)|db\/(?:adapters\/node-|index\.|node-bootstrap\.|schema\.)|lib\/(?:env-config\.|http\.|local-reset-node\.|safe-fs\.|agent\/node-host\.|backup\/node-service\.|social\/(?:browser-manager\.|media-capture\.|media-fetcher\.|url-server\.|adapters\/)))/;

function publicWebImportGuard(): Plugin {
  function forbidden(id: string): boolean {
    const clean = id.split("?")[0].replaceAll("\\", "/");
    const srcRoot = path.join(project, "src").replaceAll("\\", "/") + "/";
    return clean.startsWith("node:") ||
      forbiddenPackages.test(clean) ||
      builtins.has(clean) ||
      builtins.has(clean.split("/")[0]) ||
      /\/node_modules\/(?:next|playwright-core|@tauri-apps)\//.test(clean) ||
      (clean.startsWith(srcRoot) && nodeOnlySource.test(clean.slice(srcRoot.length)));
  }
  return {
    name: "seecue-public-web-import-guard",
    enforce: "pre",
    resolveId(id, importer) {
      if (forbidden(id)) this.error(`[public-web] Forbidden import: ${id} (${importer ?? "entry"})`);
      return null;
    },
    load(id) {
      if (forbidden(id) || id.includes("__vite-browser-external")) {
        this.error(`[public-web] Forbidden resolved module: ${id}`);
      }
      return null;
    },
  };
}

function securityHeaders(): Plugin {
  const html = readFileSync(path.join(root, "index.html"), "utf8");
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  if (!policy) throw new Error("Public Web entry is missing its Content Security Policy");
  return {
    name: "seecue-public-web-headers",
    transformIndexHtml: {
      order: "pre",
      handler(source, { server }) {
        // The public HTML has its own root, while its entry lives in the shared source tree.
        return server
          ? source.replace(/(src|href)="\.\.\/src\//g, `$1="/@fs/${project.replaceAll("\\", "/")}/src/`)
          : source;
      },
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "_headers",
        source: [
          "/*",
          `  Content-Security-Policy: ${policy}; frame-ancestors 'none'`,
          "  X-Frame-Options: DENY",
          "  X-Content-Type-Options: nosniff",
          "  Referrer-Policy: no-referrer",
          "",
        ].join("\n"),
      });
      this.emitFile({
        type: "asset",
        fileName: "theme-init.js",
        source: readFileSync(path.join(root, "theme-init.js")),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, project, "VITE_PUBLIC_");
  return {
    root,
    envDir: project,
    envPrefix: ["VITE_PUBLIC_"],
    base: "./",
    publicDir: false,
    plugins: [publicWebImportGuard(), tailwindcss(), securityHeaders()],
    resolve: { alias: { "@": path.join(project, "src") } },
    oxc: { jsx: { runtime: "automatic" } },
    define: {
      __NEWMEET_RUNTIME__: JSON.stringify("web-public"),
      __SEECUE_APP_VERSION__: JSON.stringify(process.env.SEECUE_APP_VERSION?.trim() || versionMeta.version),
      __SEECUE_APP_BUILD__: JSON.stringify(process.env.SEECUE_APP_BUILD?.trim() || String(versionMeta.build)),
      __SEECUE_PUBLIC_DOWNLOAD_URL__: JSON.stringify(env.VITE_PUBLIC_DOWNLOAD_URL ?? ""),
      __SEECUE_PUBLIC_SELF_HOST_URL__: JSON.stringify(env.VITE_PUBLIC_SELF_HOST_URL ?? ""),
    },
    optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
    server: { host: "127.0.0.1", port: 1421, strictPort: true, hmr: false, fs: { allow: [project] } },
    worker: { format: "es", plugins: () => [publicWebImportGuard()] },
    build: {
      outDir: path.join(project, "dist-web-public"),
      emptyOutDir: true,
      target: "es2022",
      rolldownOptions: {
        onLog(level, log, handler) {
          // This bundle runs entirely on the client.
          if (log.code !== "MODULE_LEVEL_DIRECTIVE") handler(level, log);
        },
      },
    },
  };
});
