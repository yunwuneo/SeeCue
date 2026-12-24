import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const BINARIES_DIR = path.join(REPO_ROOT, "src-tauri", "binaries");

const MIN_NODE_MAJOR = 22;
const MIN_NODE_MINOR = 5;
const NODE_LTS_INDEX_URL = "https://nodejs.org/dist/index.json";

let cachedNodeVersionPromise = null;

function parseNodeVersion(raw) {
  const cleaned = String(raw ?? "").trim().replace(/^v/, "");
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return {
    raw: cleaned,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function isNodeVersionSupported(versionInfo) {
  if (!versionInfo) return false;
  if (versionInfo.major > MIN_NODE_MAJOR) return true;
  if (versionInfo.major < MIN_NODE_MAJOR) return false;
  return versionInfo.minor >= MIN_NODE_MINOR;
}

function parseArchArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--arch") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("--arch requires a value: arm64 | x64 | universal");
      }
      return next.trim().toLowerCase();
    }
    if (arg.startsWith("--arch=")) {
      return arg.slice("--arch=".length).trim().toLowerCase();
    }
  }
  return process.arch;
}

function resolveTargetTriple(arch) {
  if (arch !== "arm64" && arch !== "x64") {
    throw new Error(`Unsupported target arch: ${arch} (expected arm64 or x64)`);
  }
  if (process.platform === "win32" && arch === "x64") {
    return { arch, triple: "x86_64-pc-windows-msvc", ext: ".exe", distPlatform: "win-x64", archive: "zip" };
  }
  if (process.platform === "win32" && arch === "arm64") {
    return { arch, triple: "aarch64-pc-windows-msvc", ext: ".exe", distPlatform: "win-arm64", archive: "zip" };
  }
  if (process.platform === "darwin" && arch === "arm64") {
    return { arch, triple: "aarch64-apple-darwin", ext: "", distPlatform: "darwin-arm64", archive: "tar.gz" };
  }
  if (process.platform === "darwin" && arch === "x64") {
    return { arch, triple: "x86_64-apple-darwin", ext: "", distPlatform: "darwin-x64", archive: "tar.gz" };
  }
  if (process.platform === "linux" && arch === "x64") {
    return { arch, triple: "x86_64-unknown-linux-gnu", ext: "", distPlatform: "linux-x64", archive: "tar.xz" };
  }
  if (process.platform === "linux" && arch === "arm64") {
    return { arch, triple: "aarch64-unknown-linux-gnu", ext: "", distPlatform: "linux-arm64", archive: "tar.xz" };
  }
  throw new Error(`Unsupported platform/arch for desktop Node runtime: ${process.platform}/${arch}`);
}

function ensureExecutableMode(binPath) {
  if (process.platform !== "win32" && fs.existsSync(binPath)) {
    fs.chmodSync(binPath, 0o755);
  }
}

function ensureMacCodesign(binPath) {
  if (process.platform !== "darwin") return;
  const verify = spawnSync("codesign", ["-v", binPath], {
    encoding: "utf8",
    timeout: 30000,
  });
  if (verify.status === 0) {
    console.log(`[fetch-node] Existing macOS code signature is valid: ${path.basename(binPath)}`);
    return;
  }
  console.log(`[fetch-node] Applying ad-hoc macOS signature to ${path.basename(binPath)} ...`);
  const sign = spawnSync("codesign", ["--force", "--sign", "-", binPath], {
    encoding: "utf8",
    timeout: 30000,
  });
  if (sign.status !== 0) {
    throw new Error(
      `codesign failed for ${binPath}: ${sign.stderr || sign.stdout || sign.error?.message || sign.status}`
    );
  }
}

function verifyMachOArch(binPath, expectedArch) {
  if (!fs.existsSync(binPath)) return { ok: false, reason: "missing" };
  const result = spawnSync("file", ["-b", binPath], {
    encoding: "utf8",
    timeout: 10000,
  });
  if (result.status !== 0) {
    return {
      ok: false,
      reason: `file command failed: ${result.stderr || result.error?.message || result.status}`,
    };
  }
  const desc = String(result.stdout ?? "").trim();
  if (expectedArch === "universal") {
    const ok =
      /Mach-O\s+universal\s+binary/i.test(desc) &&
      /\barm64\b/i.test(desc) &&
      /\bx86_64\b/i.test(desc);
    return ok
      ? { ok: true, desc }
      : { ok: false, reason: `unexpected universal Mach-O descriptor: ${desc}` };
  }
  const archToken = expectedArch === "arm64" ? /\barm64\b/i : /\bx86_64\b/i;
  if (!/\bMach-O\b/i.test(desc) || !archToken.test(desc)) {
    return { ok: false, reason: `expected Mach-O ${expectedArch}, got: ${desc}` };
  }
  return { ok: true, desc };
}

function verifyBinary(binPath, targetArch) {
  if (!fs.existsSync(binPath)) return { ok: false, reason: "missing" };

  if (targetArch === "universal") {
    const archCheck = verifyMachOArch(binPath, "universal");
    return archCheck.ok
      ? { ok: true, version: "universal", desc: archCheck.desc }
      : archCheck;
  }

  if (targetArch !== process.arch) {
    if (process.platform === "darwin") {
      const archCheck = verifyMachOArch(binPath, targetArch);
      return archCheck.ok
        ? { ok: true, version: `cross-${targetArch}`, desc: archCheck.desc }
        : archCheck;
    }
    const stat = fs.statSync(binPath);
    if (stat.size < 1024 * 1024) {
      return { ok: false, reason: `cross-arch binary looks too small (${stat.size} bytes)` };
    }
    return { ok: true, version: `cross-${targetArch}` };
  }

  const result = spawnSync(binPath, ["-v"], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15000,
  });
  if (result.status !== 0) {
    return {
      ok: false,
      reason: `exit ${result.status ?? "unknown"}: ${result.stderr || result.error?.message || ""}`,
    };
  }
  const parsed = parseNodeVersion(result.stdout);
  if (!isNodeVersionSupported(parsed)) {
    return { ok: false, reason: `unsupported version: ${result.stdout.trim()}` };
  }
  return { ok: true, version: parsed.raw };
}

function computeFileSha256(filePath) {
  const hash = crypto.createHash("sha256");
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest("hex");
}

function parseSha256FromSums(sumsText, filename) {
  for (const line of sumsText.split(/\r?\n/)) {
    const match = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (match && match[2].trim() === filename) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

async function fetchWithTimeout(url, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveNodeLtsVersion() {
  if (!cachedNodeVersionPromise) {
    cachedNodeVersionPromise = (async () => {
      console.log(`[fetch-node] Querying Node.js 22 LTS metadata from ${NODE_LTS_INDEX_URL} ...`);
      const indexRes = await fetchWithTimeout(NODE_LTS_INDEX_URL, 20000);
      const releases = await indexRes.json();
      if (!Array.isArray(releases)) {
        throw new Error("Unexpected index.json format from nodejs.org");
      }
      const candidate = releases.find((item) => {
        const parsed = parseNodeVersion(item?.version);
        return parsed && parsed.major === 22 && parsed.minor >= MIN_NODE_MINOR && Boolean(item.lts);
      });
      if (!candidate?.version) {
        throw new Error("Could not find a Node.js 22 LTS (>= 22.5) release in nodejs.org index");
      }
      return candidate.version;
    })();
  }
  return cachedNodeVersionPromise;
}

async function downloadOfficialNode(target, destPath) {
  const version = await resolveNodeLtsVersion();
  const archiveName = `node-${version}-${target.distPlatform}.${target.archive}`;
  const baseUrl = `https://nodejs.org/dist/${version}`;
  const archiveUrl = `${baseUrl}/${archiveName}`;
  const sumsUrl = `${baseUrl}/SHASUMS256.txt`;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newmeet-node-dl-"));
  try {
    console.log(`[fetch-node] Downloading ${sumsUrl} ...`);
    const sumsRes = await fetchWithTimeout(sumsUrl, 20000);
    const sumsText = await sumsRes.text();
    const expectedHash = parseSha256FromSums(sumsText, archiveName);
    if (!expectedHash) {
      throw new Error(`SHA-256 entry for ${archiveName} not found in SHASUMS256.txt`);
    }

    const archivePath = path.join(tmpDir, archiveName);
    console.log(`[fetch-node] Downloading ${archiveUrl} ...`);
    const archiveRes = await fetchWithTimeout(archiveUrl, 120000);
    const archiveBuf = Buffer.from(await archiveRes.arrayBuffer());
    fs.writeFileSync(archivePath, archiveBuf);

    const actualHash = computeFileSha256(archivePath);
    if (actualHash !== expectedHash) {
      throw new Error(`SHA-256 mismatch for ${archiveName}: expected ${expectedHash}, got ${actualHash}`);
    }
    console.log(`[fetch-node] SHA-256 verified (${actualHash.slice(0, 12)}...).`);

    const extractDir = path.join(tmpDir, "extract");
    fs.mkdirSync(extractDir, { recursive: true });
    if (target.archive === "zip") {
      const escapedZip = archivePath.replace(/'/g, "''");
      const escapedDest = extractDir.replace(/'/g, "''");
      const ps = spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Expand-Archive -LiteralPath '${escapedZip}' -DestinationPath '${escapedDest}' -Force`,
        ],
        { encoding: "utf8", windowsHide: true, timeout: 120000 }
      );
      if (ps.status !== 0) {
        throw new Error(`Expand-Archive failed: ${ps.stderr || ps.stdout}`);
      }
      const extractedBin = path.join(extractDir, `node-${version}-${target.distPlatform}`, "node.exe");
      if (!fs.existsSync(extractedBin)) {
        throw new Error(`Extracted node.exe not found at ${extractedBin}`);
      }
      fs.copyFileSync(extractedBin, destPath);
    } else {
      const tarRes = spawnSync("tar", ["-xf", archivePath, "-C", extractDir], {
        encoding: "utf8",
        timeout: 120000,
      });
      if (tarRes.status !== 0) {
        throw new Error(`tar extraction failed: ${tarRes.stderr || tarRes.stdout}`);
      }
      const extractedBin = path.join(extractDir, `node-${version}-${target.distPlatform}`, "bin", "node");
      if (!fs.existsSync(extractedBin)) {
        throw new Error(`Extracted node binary not found at ${extractedBin}`);
      }
      fs.copyFileSync(extractedBin, destPath);
      ensureExecutableMode(destPath);
      ensureMacCodesign(destPath);
    }

    const check = verifyBinary(destPath, target.arch);
    if (!check.ok) {
      throw new Error(`Downloaded binary failed verification: ${check.reason}`);
    }
    return { source: `official nodejs.org ${version}`, version: check.version };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function copyLocalNode(destPath, targetArch) {
  if (targetArch !== process.arch) {
    throw new Error(
      `--use-local cannot be used when target arch (${targetArch}) differs from host arch (${process.arch}).`
    );
  }
  const localVersion = parseNodeVersion(process.versions.node);
  if (!isNodeVersionSupported(localVersion)) {
    throw new Error(
      `Local Node.js (${process.versions.node}) is older than required >= ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR}`
    );
  }
  if (process.arch !== "x64" && process.arch !== "arm64") {
    throw new Error(`Unsupported local Node.js arch: ${process.arch}`);
  }
  fs.copyFileSync(process.execPath, destPath);
  ensureExecutableMode(destPath);
  ensureMacCodesign(destPath);
  const check = verifyBinary(destPath, targetArch);
  if (!check.ok) {
    throw new Error(`Copied local node binary failed verification: ${check.reason}`);
  }
  return { source: `local process.execPath (${process.execPath})`, version: check.version };
}

async function ensureSingleArch(arch, { useLocal }) {
  const target = resolveTargetTriple(arch);
  const destPath = path.join(BINARIES_DIR, `newmeet-node-${target.triple}${target.ext}`);
  const isCrossArch = arch !== process.arch;

  const existing = verifyBinary(destPath, arch);
  if (existing.ok) {
    ensureExecutableMode(destPath);
    ensureMacCodesign(destPath);
    console.log(`[fetch-node] Already present: ${destPath} (${existing.version}), skipping.`);
    return destPath;
  }

  let outcome;
  if (useLocal) {
    if (isCrossArch) {
      throw new Error(
        `Refusing --use-local for cross-arch target ${arch} (host is ${process.arch}).`
      );
    }
    outcome = copyLocalNode(destPath, arch);
  } else {
    try {
      outcome = await downloadOfficialNode(target, destPath);
    } catch (err) {
      if (isCrossArch) {
        throw new Error(
          `Official download failed for cross-arch target ${arch} (${err instanceof Error ? err.message : err}). Local fallback is disabled for cross-arch builds.`
        );
      }
      console.warn(
        `[fetch-node] Official download failed (${err instanceof Error ? err.message : err}). Falling back to local Node.js.`
      );
      outcome = copyLocalNode(destPath, arch);
    }
  }

  const stat = fs.statSync(destPath);
  const mb = (stat.size / (1024 * 1024)).toFixed(1);
  console.log(
    `[fetch-node] Ready: ${destPath} (${mb} MB, ${outcome.version}, source: ${outcome.source}).`
  );
  return destPath;
}

async function buildUniversalBinary({ useLocal }) {
  if (process.platform !== "darwin") {
    throw new Error("--arch universal is only supported on macOS (darwin).");
  }
  const destPath = path.join(BINARIES_DIR, "newmeet-node-universal-apple-darwin");
  const existing = verifyBinary(destPath, "universal");
  if (existing.ok) {
    ensureExecutableMode(destPath);
    ensureMacCodesign(destPath);
    console.log(`[fetch-node] Already present: ${destPath} (${existing.desc}), skipping.`);
    return;
  }

  const arm64Path = await ensureSingleArch("arm64", { useLocal: false });
  const x64Path = await ensureSingleArch("x64", { useLocal: false });
  if (useLocal) {
    console.warn("[fetch-node] Ignoring --use-local for --arch universal so both slices match official builds.");
  }

  console.log(`[fetch-node] Merging arm64 + x64 via lipo into ${destPath} ...`);
  const lipoRes = spawnSync("lipo", ["-create", arm64Path, x64Path, "-output", destPath], {
    encoding: "utf8",
    timeout: 60000,
  });
  if (lipoRes.status !== 0) {
    throw new Error(
      `lipo failed: ${lipoRes.stderr || lipoRes.stdout || lipoRes.error?.message || lipoRes.status}`
    );
  }
  ensureExecutableMode(destPath);
  ensureMacCodesign(destPath);

  const check = verifyBinary(destPath, "universal");
  if (!check.ok) {
    throw new Error(`Universal binary failed verification: ${check.reason}`);
  }
  const stat = fs.statSync(destPath);
  const mb = (stat.size / (1024 * 1024)).toFixed(1);
  console.log(`[fetch-node] Ready: ${destPath} (${mb} MB, ${check.desc}).`);
}

async function main() {
  const argv = process.argv.slice(2);
  const useLocal = argv.includes("--use-local");
  const arch = parseArchArg(argv);
  fs.mkdirSync(BINARIES_DIR, { recursive: true });

  if (arch === "universal") {
    await buildUniversalBinary({ useLocal });
    return;
  }
  await ensureSingleArch(arch, { useLocal });
}

main().catch((err) => {
  console.error(`[fetch-node] ERROR: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
