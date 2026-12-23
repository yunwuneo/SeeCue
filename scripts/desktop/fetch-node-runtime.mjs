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

function detectTargetTriple() {
  if (process.platform === "win32" && process.arch === "x64") {
    return { triple: "x86_64-pc-windows-msvc", ext: ".exe", distPlatform: "win-x64", archive: "zip" };
  }
  if (process.platform === "win32" && process.arch === "arm64") {
    return { triple: "aarch64-pc-windows-msvc", ext: ".exe", distPlatform: "win-arm64", archive: "zip" };
  }
  if (process.platform === "darwin" && process.arch === "arm64") {
    return { triple: "aarch64-apple-darwin", ext: "", distPlatform: "darwin-arm64", archive: "tar.gz" };
  }
  if (process.platform === "darwin" && process.arch === "x64") {
    return { triple: "x86_64-apple-darwin", ext: "", distPlatform: "darwin-x64", archive: "tar.gz" };
  }
  if (process.platform === "linux" && process.arch === "x64") {
    return { triple: "x86_64-unknown-linux-gnu", ext: "", distPlatform: "linux-x64", archive: "tar.xz" };
  }
  if (process.platform === "linux" && process.arch === "arm64") {
    return { triple: "aarch64-unknown-linux-gnu", ext: "", distPlatform: "linux-arm64", archive: "tar.xz" };
  }
  throw new Error(`Unsupported platform/arch for desktop Node runtime: ${process.platform}/${process.arch}`);
}

function verifyBinary(binPath) {
  if (!fs.existsSync(binPath)) return { ok: false, reason: "missing" };
  const result = spawnSync(binPath, ["-v"], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15000,
  });
  if (result.status !== 0) {
    return { ok: false, reason: `exit ${result.status ?? "unknown"}: ${result.stderr || result.error?.message || ""}` };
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

async function downloadOfficialNode(target, destPath) {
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

  const version = candidate.version;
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
      fs.chmodSync(destPath, 0o755);
    }

    const check = verifyBinary(destPath);
    if (!check.ok) {
      throw new Error(`Downloaded binary failed verification: ${check.reason}`);
    }
    return { source: `official nodejs.org ${version}`, version: check.version };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function copyLocalNode(destPath) {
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
  if (process.platform !== "win32") {
    fs.chmodSync(destPath, 0o755);
  }
  const check = verifyBinary(destPath);
  if (!check.ok) {
    throw new Error(`Copied local node binary failed verification: ${check.reason}`);
  }
  return { source: `local process.execPath (${process.execPath})`, version: check.version };
}

async function main() {
  const useLocal = process.argv.includes("--use-local");
  const target = detectTargetTriple();
  const destPath = path.join(BINARIES_DIR, `newmeet-node-${target.triple}${target.ext}`);
  fs.mkdirSync(BINARIES_DIR, { recursive: true });

  const existing = verifyBinary(destPath);
  if (existing.ok) {
    console.log(`[fetch-node] Already present: ${destPath} (Node v${existing.version}), skipping.`);
    return;
  }

  let outcome;
  if (useLocal) {
    outcome = copyLocalNode(destPath);
  } else {
    try {
      outcome = await downloadOfficialNode(target, destPath);
    } catch (err) {
      console.warn(`[fetch-node] Official download failed (${err instanceof Error ? err.message : err}). Falling back to local Node.js.`);
      outcome = copyLocalNode(destPath);
    }
  }

  const stat = fs.statSync(destPath);
  const mb = (stat.size / (1024 * 1024)).toFixed(1);
  console.log(`[fetch-node] Ready: ${destPath} (${mb} MB, Node v${outcome.version}, source: ${outcome.source}).`);
}

main().catch((err) => {
  console.error(`[fetch-node] ERROR: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
