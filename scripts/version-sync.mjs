import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const VERSION_JSON_PATH = path.join(repoRoot, "version.json");
const PACKAGE_JSON_PATH = path.join(repoRoot, "package.json");
const APPLE_PROJECT_YML_PATH = path.join(repoRoot, "apple", "project.yml");
const APPLE_DIR = path.join(repoRoot, "apple");
const TAURI_CONF_PATH = path.join(repoRoot, "src-tauri", "tauri.conf.json");
const TAURI_CARGO_TOML_PATH = path.join(repoRoot, "src-tauri", "Cargo.toml");
const PLUGIN_CARGO_TOML_PATH = path.join(
  repoRoot,
  "src-tauri",
  "plugins",
  "social-collector",
  "Cargo.toml"
);

const SEMVER_RE = /^\d+\.\d+\.\d+$/;

function fail(message) {
  console.error(`[version-sync] ${message}`);
  process.exit(1);
}

function validateVersionMeta(meta, source = "version.json") {
  if (!meta || typeof meta !== "object") {
    fail(`${source} must be a JSON object.`);
  }
  if (typeof meta.version !== "string" || !SEMVER_RE.test(meta.version)) {
    fail(
      `${source}: invalid "version" (${JSON.stringify(meta.version)}). Expected format X.Y.Z.`
    );
  }
  if (
    typeof meta.build !== "number" ||
    !Number.isInteger(meta.build) ||
    meta.build < 1
  ) {
    fail(
      `${source}: invalid "build" (${JSON.stringify(meta.build)}). Expected a positive integer >= 1.`
    );
  }
  return { version: meta.version, build: meta.build };
}

function readVersionJson() {
  if (!fs.existsSync(VERSION_JSON_PATH)) {
    fail(`Missing ${VERSION_JSON_PATH}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(VERSION_JSON_PATH, "utf8"));
  } catch (err) {
    fail(`Failed to parse version.json: ${err.message}`);
  }
  return validateVersionMeta(parsed);
}

function writeVersionJson(meta) {
  const validated = validateVersionMeta(meta);
  fs.writeFileSync(
    VERSION_JSON_PATH,
    `${JSON.stringify(validated, null, 2)}\n`,
    "utf8"
  );
}

function formatTuple(meta) {
  return `${meta.version} (${meta.build})`;
}

function isCommandAvailable(cmd) {
  const res = spawnSync("which", [cmd], { stdio: "ignore" });
  return res.status === 0;
}

function parseArgs(argv) {
  const opts = {
    bumpBuild: false,
    setVersion: null,
    explicitBuild: null,
    check: false,
    skipApple: false,
    noAppleGen: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--bump-build") {
      opts.bumpBuild = true;
    } else if (arg === "--check") {
      opts.check = true;
    } else if (arg === "--skip-apple") {
      opts.skipApple = true;
    } else if (arg === "--no-apple-gen") {
      opts.noAppleGen = true;
    } else if (arg === "--set") {
      const value = argv[i + 1];
      if (!value || value.startsWith("-")) {
        fail("Missing value for --set <x.y.z>.");
      }
      opts.setVersion = value;
      i += 1;
    } else if (arg.startsWith("--set=")) {
      opts.setVersion = arg.slice("--set=".length);
    } else if (arg === "--build") {
      const raw = argv[i + 1];
      if (!raw || raw.startsWith("-")) {
        fail("Missing value for --build <n>.");
      }
      const parsed = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isInteger(parsed) || parsed < 1) {
        fail(`Invalid --build value "${raw}". Expected a positive integer >= 1.`);
      }
      opts.explicitBuild = parsed;
      i += 1;
    } else if (arg.startsWith("--build=")) {
      const raw = arg.slice("--build=".length);
      const parsed = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isInteger(parsed) || parsed < 1) {
        fail(`Invalid --build value "${raw}". Expected a positive integer >= 1.`);
      }
      opts.explicitBuild = parsed;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: node scripts/version-sync.mjs [options]",
          "",
          "Options:",
          "  (no args)              Sync version.json to all target files",
          "  --bump-build           Increment build by 1, sync, and run xcodegen if available",
          "  --set <x.y.z>          Set version (increments build unless --build is given), sync, and run xcodegen if available",
          "  --build <n>            Explicit build number (used with --set)",
          "  --check                Read-only consistency check (exits 1 on mismatch)",
          "  --skip-apple           Skip reading/writing/checking apple/project.yml",
          "  --no-apple-gen         Skip running xcodegen generate after --bump-build or --set",
        ].join("\n")
      );
      process.exit(0);
    } else {
      fail(`Unknown argument: ${arg}`);
    }
  }

  if (opts.check && (opts.bumpBuild || opts.setVersion !== null || opts.explicitBuild !== null)) {
    fail("--check cannot be combined with --bump-build, --set, or --build.");
  }
  if (opts.bumpBuild && opts.setVersion !== null) {
    fail("--bump-build cannot be combined with --set.");
  }
  if (opts.explicitBuild !== null && opts.setVersion === null) {
    fail("--build must be used together with --set <x.y.z>.");
  }

  return opts;
}

function updateJsonVersion(filePath, targetVersion) {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);
  const current = parsed.version;
  const rel = path.relative(repoRoot, filePath);
  if (current === targetVersion) {
    return { rel, changed: false, current, expected: targetVersion };
  }
  // Replace the top-level "version" field while preserving original formatting/indentation.
  const versionFieldRe = /("version"\s*:\s*)"[^"]*"/;
  let updated;
  if (versionFieldRe.test(raw)) {
    updated = raw.replace(versionFieldRe, `$1"${targetVersion}"`);
    const verify = JSON.parse(updated);
    if (verify.version !== targetVersion) {
      updated = `${JSON.stringify({ ...parsed, version: targetVersion }, null, 2)}\n`;
    }
  } else {
    updated = `${JSON.stringify({ ...parsed, version: targetVersion }, null, 2)}\n`;
  }
  return { rel, changed: true, current, expected: targetVersion, updated };
}

function checkJsonVersion(filePath, targetVersion) {
  const rel = path.relative(repoRoot, filePath);
  if (!fs.existsSync(filePath)) {
    return { rel, ok: false, current: "<missing>", expected: targetVersion };
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const current = parsed.version;
  return {
    rel,
    ok: current === targetVersion,
    current: current ?? "<unset>",
    expected: targetVersion,
  };
}

function transformAppleProjectYml(raw, meta) {
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  let marketingHits = 0;
  let buildHits = 0;
  let currentMarketing = [];
  let currentBuild = [];

  const nextLines = lines.map((line) => {
    const mvMatch = /^(\s*MARKETING_VERSION\s*:\s*)(?:"([^"]*)"|'([^']*)'|([^\s#]+))(.*)$/.exec(
      line
    );
    if (mvMatch) {
      marketingHits += 1;
      currentMarketing.push(mvMatch[2] ?? mvMatch[3] ?? mvMatch[4] ?? "");
      return `${mvMatch[1]}"${meta.version}"${mvMatch[5]}`;
    }

    const cvMatch = /^(\s*CURRENT_PROJECT_VERSION\s*:\s*)(?:"([^"]*)"|'([^']*)'|([^\s#]+))(.*)$/.exec(
      line
    );
    if (cvMatch) {
      buildHits += 1;
      currentBuild.push(cvMatch[2] ?? cvMatch[3] ?? cvMatch[4] ?? "");
      return `${cvMatch[1]}"${meta.build}"${cvMatch[5]}`;
    }

    return line;
  });

  return {
    updated: nextLines.join(eol),
    changed: nextLines.join(eol) !== raw,
    marketingHits,
    buildHits,
    currentMarketing,
    currentBuild,
  };
}

function transformCargoTomlPackageVersion(raw, targetVersion) {
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  let inPackage = false;
  let versionHits = 0;
  let currentVersion = null;

  const nextLines = lines.map((line) => {
    const sectionMatch = /^\s*\[+([^\]]+)\]+\s*(?:#.*)?$/.exec(line);
    if (sectionMatch) {
      inPackage = sectionMatch[1].trim() === "package";
      return line;
    }

    if (inPackage) {
      const verMatch = /^(\s*version\s*=\s*)"([^"]*)"(.*)$/.exec(line);
      if (verMatch) {
        versionHits += 1;
        currentVersion = verMatch[2];
        return `${verMatch[1]}"${targetVersion}"${verMatch[3]}`;
      }
    }

    return line;
  });

  const updated = nextLines.join(eol);
  return {
    updated,
    changed: updated !== raw,
    versionHits,
    currentVersion,
  };
}

function buildCheckReport(meta, skipApple) {
  const issues = [];

  for (const jsonPath of [PACKAGE_JSON_PATH, TAURI_CONF_PATH]) {
    const res = checkJsonVersion(jsonPath, meta.version);
    if (!res.ok) {
      issues.push(`${res.rel}: version is "${res.current}", expected "${res.expected}"`);
    }
  }

  for (const cargoPath of [TAURI_CARGO_TOML_PATH, PLUGIN_CARGO_TOML_PATH]) {
    const rel = path.relative(repoRoot, cargoPath);
    if (!fs.existsSync(cargoPath)) {
      issues.push(`${rel}: file missing`);
      continue;
    }
    const raw = fs.readFileSync(cargoPath, "utf8");
    const res = transformCargoTomlPackageVersion(raw, meta.version);
    if (res.versionHits !== 1) {
      issues.push(`${rel}: expected 1 [package].version entry, found ${res.versionHits}`);
    } else if (res.currentVersion !== meta.version) {
      issues.push(
        `${rel}: [package].version is "${res.currentVersion}", expected "${meta.version}"`
      );
    }
  }

  if (!skipApple) {
    const rel = path.relative(repoRoot, APPLE_PROJECT_YML_PATH);
    if (!fs.existsSync(APPLE_PROJECT_YML_PATH)) {
      issues.push(`${rel}: file missing`);
    } else {
      const raw = fs.readFileSync(APPLE_PROJECT_YML_PATH, "utf8");
      const res = transformAppleProjectYml(raw, meta);
      if (res.marketingHits === 0) {
        issues.push(`${rel}: MARKETING_VERSION not found`);
      } else if (res.currentMarketing.some((v) => v !== meta.version)) {
        issues.push(
          `${rel}: MARKETING_VERSION is [${res.currentMarketing.join(", ")}], expected "${meta.version}"`
        );
      }
      if (res.buildHits === 0) {
        issues.push(`${rel}: CURRENT_PROJECT_VERSION not found`);
      } else if (res.currentBuild.some((v) => v !== String(meta.build))) {
        issues.push(
          `${rel}: CURRENT_PROJECT_VERSION is [${res.currentBuild.join(", ")}], expected "${meta.build}"`
        );
      }
    }
  }

  return issues;
}

function syncTargets(meta, skipApple) {
  const updatedFiles = [];

  for (const jsonPath of [PACKAGE_JSON_PATH, TAURI_CONF_PATH]) {
    const res = updateJsonVersion(jsonPath, meta.version);
    if (res.changed) {
      fs.writeFileSync(jsonPath, res.updated, "utf8");
      updatedFiles.push(res.rel);
    }
  }

  for (const cargoPath of [TAURI_CARGO_TOML_PATH, PLUGIN_CARGO_TOML_PATH]) {
    const rel = path.relative(repoRoot, cargoPath);
    const raw = fs.readFileSync(cargoPath, "utf8");
    const res = transformCargoTomlPackageVersion(raw, meta.version);
    if (res.versionHits !== 1) {
      fail(`${rel}: expected exactly 1 [package].version line, found ${res.versionHits}.`);
    }
    if (res.changed) {
      fs.writeFileSync(cargoPath, res.updated, "utf8");
      updatedFiles.push(rel);
    }
  }

  if (!skipApple) {
    const rel = path.relative(repoRoot, APPLE_PROJECT_YML_PATH);
    const raw = fs.readFileSync(APPLE_PROJECT_YML_PATH, "utf8");
    const res = transformAppleProjectYml(raw, meta);
    if (res.marketingHits === 0 || res.buildHits === 0) {
      fail(
        `${rel}: missing MARKETING_VERSION (${res.marketingHits}) or CURRENT_PROJECT_VERSION (${res.buildHits}).`
      );
    }
    if (res.changed) {
      fs.writeFileSync(APPLE_PROJECT_YML_PATH, res.updated, "utf8");
      updatedFiles.push(rel);
    }
  }

  return updatedFiles;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const currentMeta = readVersionJson();

  if (opts.check) {
    const issues = buildCheckReport(currentMeta, opts.skipApple);
    if (issues.length > 0) {
      console.error(
        `[version-sync] Version mismatch against version.json (${formatTuple(currentMeta)}):`
      );
      for (const issue of issues) {
        console.error(`  - ${issue}`);
      }
      process.exit(1);
    }
    console.log(
      `[version-sync] OK: all checked files match version.json (${formatTuple(currentMeta)})${opts.skipApple ? " [--skip-apple]" : ""}.`
    );
    return;
  }

  let nextMeta = currentMeta;
  let versionChanged = false;

  if (opts.bumpBuild) {
    nextMeta = validateVersionMeta({
      version: currentMeta.version,
      build: currentMeta.build + 1,
    });
    writeVersionJson(nextMeta);
    versionChanged = true;
  } else if (opts.setVersion !== null) {
    if (!SEMVER_RE.test(opts.setVersion)) {
      fail(`Invalid --set version "${opts.setVersion}". Expected format X.Y.Z.`);
    }
    nextMeta = validateVersionMeta({
      version: opts.setVersion,
      build: opts.explicitBuild !== null ? opts.explicitBuild : currentMeta.build + 1,
    });
    writeVersionJson(nextMeta);
    versionChanged = true;
  }

  const updatedFiles = syncTargets(nextMeta, opts.skipApple);

  if (opts.bumpBuild || opts.setVersion !== null) {
    console.log(
      `[version-sync] ${formatTuple(currentMeta)} -> ${formatTuple(nextMeta)}`
    );
  } else {
    console.log(`[version-sync] Synced ${formatTuple(nextMeta)}`);
  }

  if (updatedFiles.length > 0) {
    console.log(`[version-sync] Updated: ${updatedFiles.join(", ")}`);
  } else if (!versionChanged) {
    console.log("[version-sync] All target files already up to date.");
  }

  if (
    (opts.bumpBuild || opts.setVersion !== null) &&
    !opts.skipApple &&
    !opts.noAppleGen &&
    isCommandAvailable("xcodegen")
  ) {
    console.log("[version-sync] Running xcodegen generate in apple/...");
    const genRes = spawnSync("xcodegen", ["generate"], {
      cwd: APPLE_DIR,
      stdio: "inherit",
    });
    if (genRes.error) {
      fail(`Failed to run xcodegen: ${genRes.error.message}`);
    }
    if (genRes.status !== 0) {
      fail(`xcodegen generate exited with status ${genRes.status}`);
    }
  }
}

main();
