import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const STANDALONE_DIR = path.join(REPO_ROOT, ".next", "standalone");
const STATIC_DIR = path.join(REPO_ROOT, ".next", "static");
const PUBLIC_DIR = path.join(REPO_ROOT, "public");
const STAGED_SERVER_DIR = path.join(REPO_ROOT, "src-tauri", "resources", "server");
const SIDECAR_ENTRY_SRC = path.join(__dirname, "sidecar-entry.cjs");

function runStep(label, command, args, options = {}) {
  console.log(`[prepare] ${label} ...`);
  const res = spawnSync(command, args, {
    cwd: REPO_ROOT,
    stdio: "inherit",
    ...options,
  });
  if (res.error) {
    throw new Error(`${label} failed to launch: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`${label} exited with code ${res.status}`);
  }
}

function stripSensitiveFiles(rootDir) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.name.startsWith(".env") || entry.name === "data") {
      console.log(`[prepare] Stripping sensitive/local path from bundle: ${entry.name}`);
      fs.rmSync(fullPath, { recursive: true, force: true });
    }
  }
}

function resolveSymlinkChain(linkPath, maxDepth = 16) {
  let current = linkPath;
  for (let i = 0; i < maxDepth; i++) {
    const stat = fs.lstatSync(current);
    if (!stat.isSymbolicLink()) {
      return current;
    }
    const rawTarget = fs.readlinkSync(current);
    current = path.isAbsolute(rawTarget)
      ? rawTarget
      : path.resolve(path.dirname(current), rawTarget);
  }
  throw new Error(`Symlink chain too deep while resolving: ${linkPath}`);
}

function copyTreeDereferenced(
  src,
  dest,
  { skipRootSensitive = false, rootDir = src, activeStack = new Set() } = {}
) {
  const realSrc = resolveSymlinkChain(src);
  const stackKey = process.platform === "win32" ? realSrc.toLowerCase() : realSrc;
  if (activeStack.has(stackKey)) {
    return;
  }

  const stat = fs.lstatSync(realSrc);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    activeStack.add(stackKey);
    try {
      for (const entry of fs.readdirSync(realSrc)) {
        if (entry === ".local-browsers") continue;
        const childSrc = path.join(realSrc, entry);
        if (skipRootSensitive) {
          const rel = path.relative(rootDir, childSrc);
          if (rel && !rel.startsWith("..")) {
            const topSegment = rel.split(path.sep)[0];
            if (topSegment.startsWith(".env") || topSegment === "data") {
              continue;
            }
          }
        }
        const childDest = path.join(dest, entry);
        copyTreeDereferenced(childSrc, childDest, {
          skipRootSensitive,
          rootDir,
          activeStack,
        });
      }
    } finally {
      activeStack.delete(stackKey);
    }
    return;
  }

  if (stat.isFile()) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(realSrc, dest);
    if (process.platform !== "win32") {
      fs.chmodSync(dest, stat.mode & 0o777);
    }
  }
}

function copyStandaloneNodeModules(srcNodeModules, destNodeModules) {
  fs.mkdirSync(destNodeModules, { recursive: true });
  const copiedNames = new Set();

  // First flatten real packages inside .pnpm/*/node_modules/* so there are zero
  // symlinks and zero duplicate copies (and if a version conflict ever occurs,
  // place the conflicting dependency inside its owning package's node_modules).
  const pnpmDir = path.join(srcNodeModules, ".pnpm");
  if (fs.existsSync(pnpmDir)) {
    const storeDirs = fs.readdirSync(pnpmDir, { withFileTypes: true });
    for (const storeEnt of storeDirs) {
      if (!storeEnt.isDirectory()) continue;
      const storeNm = path.join(pnpmDir, storeEnt.name, "node_modules");
      if (!fs.existsSync(storeNm)) continue;
      for (const entry of fs.readdirSync(storeNm)) {
        const entryPath = path.join(storeNm, entry);
        if (entry.startsWith("@")) {
          const scopeStat = fs.lstatSync(entryPath);
          if (!scopeStat.isDirectory() || scopeStat.isSymbolicLink()) continue;
          for (const sub of fs.readdirSync(entryPath)) {
            const subPath = path.join(entryPath, sub);
            if (fs.lstatSync(subPath).isSymbolicLink()) continue;
            const pkgName = `${entry}/${sub}`;
            if (copiedNames.has(pkgName)) {
              throw new Error(
                `Duplicate package version detected in standalone .pnpm for ${pkgName}; cannot flatten safely.`
              );
            }
            copyTreeDereferenced(subPath, path.join(destNodeModules, entry, sub));
            copiedNames.add(pkgName);
          }
          continue;
        }
        if (fs.lstatSync(entryPath).isSymbolicLink()) continue;
        if (copiedNames.has(entry)) {
          throw new Error(
            `Duplicate package version detected in standalone .pnpm for ${entry}; cannot flatten safely.`
          );
        }
        copyTreeDereferenced(entryPath, path.join(destNodeModules, entry));
        copiedNames.add(entry);
      }
    }
  }

  // Also copy any direct non-.pnpm packages (top-level real dirs or symlinks) not already flattened
  for (const entry of fs.readdirSync(srcNodeModules)) {
    if (entry === ".pnpm" || entry === ".bin") continue;
    const entryPath = path.join(srcNodeModules, entry);
    if (entry.startsWith("@")) {
      const realScope = resolveSymlinkChain(entryPath);
      if (!fs.lstatSync(realScope).isDirectory()) continue;
      for (const sub of fs.readdirSync(realScope)) {
        const pkgName = `${entry}/${sub}`;
        if (copiedNames.has(pkgName)) continue;
        copyTreeDereferenced(path.join(realScope, sub), path.join(destNodeModules, entry, sub));
        copiedNames.add(pkgName);
      }
      continue;
    }
    if (copiedNames.has(entry)) continue;
    copyTreeDereferenced(entryPath, path.join(destNodeModules, entry));
    copiedNames.add(entry);
  }
}

function copyStandaloneRoot(standaloneDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(standaloneDir)) {
    if (entry.startsWith(".env") || entry === "data") {
      console.log(`[prepare] Skipping sensitive/local path from bundle: ${entry}`);
      continue;
    }
    const src = path.join(standaloneDir, entry);
    const dest = path.join(destDir, entry);
    if (entry === "node_modules") {
      copyStandaloneNodeModules(src, dest);
    } else {
      copyTreeDereferenced(src, dest);
    }
  }
}

function ensurePlaywrightCore() {
  const stagedPkgPath = path.join(
    STAGED_SERVER_DIR,
    "node_modules",
    "playwright-core",
    "package.json"
  );
  if (fs.existsSync(stagedPkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(stagedPkgPath, "utf8"));
    console.log(`[prepare] Verified playwright-core@${pkg.version} in staged server.`);
    return;
  }

  const repoPlaywright = path.join(REPO_ROOT, "node_modules", "playwright-core");
  if (!fs.existsSync(path.join(repoPlaywright, "package.json"))) {
    throw new Error("playwright-core is missing from repo node_modules; run pnpm install first.");
  }
  const destPlaywright = path.join(STAGED_SERVER_DIR, "node_modules", "playwright-core");
  console.log("[prepare] Copying playwright-core from repo node_modules ...");
  fs.rmSync(destPlaywright, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(destPlaywright), { recursive: true });
  copyTreeDereferenced(repoPlaywright, destPlaywright);

  if (!fs.existsSync(stagedPkgPath)) {
    throw new Error("Failed to stage playwright-core into src-tauri/resources/server/node_modules.");
  }
}

function parseArchArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--arch") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("--arch requires a value: arm64 | x64 | universal");
      }
      return next.trim();
    }
    if (arg.startsWith("--arch=")) {
      return arg.slice("--arch=".length).trim();
    }
  }
  return null;
}

function main() {
  // 1. Ensure bundled Node.js runtime exists
  const argv = process.argv.slice(2);
  const fetchArgs = [path.join(__dirname, "fetch-node-runtime.mjs")];
  if (argv.includes("--use-local")) {
    fetchArgs.push("--use-local");
  }
  const arch = parseArchArg(argv);
  if (arch) {
    fetchArgs.push("--arch", arch);
  }
  runStep("Fetching Node.js runtime", process.execPath, fetchArgs);

  // 2. Build Next.js in standalone mode
  const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  runStep("Building Next.js standalone bundle", pnpmCmd, ["build"], {
    shell: process.platform === "win32",
    env: {
      ...process.env,
      NEWMEET_STANDALONE: "1",
    },
  });

  if (!fs.existsSync(path.join(STANDALONE_DIR, ".next", "required-server-files.json"))) {
    throw new Error(`Expected Next.js standalone output missing under ${STANDALONE_DIR}`);
  }

  // 3. Stage clean resources/server directory
  console.log(`[prepare] Cleaning ${STAGED_SERVER_DIR} ...`);
  fs.rmSync(STAGED_SERVER_DIR, { recursive: true, force: true });
  fs.mkdirSync(STAGED_SERVER_DIR, { recursive: true });

  console.log("[prepare] Copying .next/standalone (flattening pnpm node_modules & dereferencing symlinks) ...");
  copyStandaloneRoot(STANDALONE_DIR, STAGED_SERVER_DIR);
  stripSensitiveFiles(STAGED_SERVER_DIR);

  // 4. Copy .next/static
  if (!fs.existsSync(STATIC_DIR)) {
    throw new Error(`Missing .next/static at ${STATIC_DIR}`);
  }
  console.log("[prepare] Copying .next/static ...");
  const stagedStaticDir = path.join(STAGED_SERVER_DIR, ".next", "static");
  fs.mkdirSync(stagedStaticDir, { recursive: true });
  copyTreeDereferenced(STATIC_DIR, stagedStaticDir);

  // 5. Copy public/ if present
  if (fs.existsSync(PUBLIC_DIR)) {
    console.log("[prepare] Copying public/ ...");
    copyTreeDereferenced(PUBLIC_DIR, path.join(STAGED_SERVER_DIR, "public"));
  }

  // 6. Verify playwright-core is staged properly
  ensurePlaywrightCore();

  // 7. Copy sidecar wrapper entry
  console.log("[prepare] Copying sidecar-entry.cjs ...");
  fs.copyFileSync(SIDECAR_ENTRY_SRC, path.join(STAGED_SERVER_DIR, "sidecar-entry.cjs"));

  // 8. Final safety assertion: zero .env* or data/ in staged bundle
  const leaked = fs
    .readdirSync(STAGED_SERVER_DIR)
    .filter((name) => name.startsWith(".env") || name === "data");
  if (leaked.length > 0) {
    throw new Error(`Refusing to continue: sensitive files present in staged server: ${leaked.join(", ")}`);
  }

  console.log(`[prepare] Standalone desktop server staged cleanly at ${STAGED_SERVER_DIR}`);
}

try {
  main();
} catch (err) {
  console.error(`[prepare] ERROR: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
