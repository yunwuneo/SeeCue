import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const appleDir = path.join(repoRoot, "apple");
const xcodeProjDir = path.join(appleDir, "SeeCue.xcodeproj");
const derivedDataDir = path.join(appleDir, "DerivedData-device");

const versionJsonPath = path.join(repoRoot, "version.json");
const versionSyncScriptPath = path.join(repoRoot, "scripts", "version-sync.mjs");
const SCHEME = "SeeCue-iOS";
const APP_NAME = "SeeCue.app";
const DEFAULT_DEVICE_NAME = "iPhone 18 Pro Max";
const DEFAULT_BUNDLE_ID = "cn.neo7.seecue";
const DEFAULT_TEAM_ID = "FQ6BA9L999";
const DEFAULT_CONFIGURATION = "Debug";

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    cwd: repoRoot,
    stdio: "inherit",
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${cmd} ${args.join(" ")}`);
  }
}

function isCommandAvailable(cmd) {
  const res = spawnSync("which", [cmd], { stdio: "ignore" });
  return res.status === 0;
}

function readVersionMeta() {
  const raw = fs.readFileSync(versionJsonPath, "utf8");
  const parsed = JSON.parse(raw);
  return {
    version: String(parsed.version || "").trim(),
    build: String(parsed.build ?? "").trim(),
  };
}

function readAppPlistVersion(appPath) {
  const plistPath = path.join(appPath, "Info.plist");
  const plistBuddy = "/usr/libexec/PlistBuddy";
  if (!fs.existsSync(plistPath) || !fs.existsSync(plistBuddy)) {
    return null;
  }
  const readKey = (key) => {
    const res = spawnSync(plistBuddy, ["-c", `Print :${key}`, plistPath], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (res.status !== 0) return "";
    return String(res.stdout || "").trim();
  };
  const version = readKey("CFBundleShortVersionString");
  const build = readKey("CFBundleVersion");
  if (!version) return null;
  return { version, build };
}

function resolveTargetDevice() {
  const envUdid = process.env.IOS_DEVICE_UDID?.trim();
  const targetName = (process.env.IOS_DEVICE_NAME || DEFAULT_DEVICE_NAME).trim();
  const jsonPath = path.join(os.tmpdir(), `seecue-devicectl-${process.pid}.json`);

  try {
    const res = spawnSync(
      "xcrun",
      ["devicectl", "list", "devices", "--json-output", jsonPath],
      { cwd: repoRoot, stdio: "pipe", encoding: "utf8" }
    );
    if (res.status !== 0 || !fs.existsSync(jsonPath)) {
      if (envUdid) {
        return { udid: envUdid, name: targetName };
      }
      throw new Error(
        `Failed to query iOS devices via devicectl: ${res.stderr || res.stdout}`
      );
    }

    const data = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    const devices = data?.result?.devices || [];
    const physical = devices.filter(
      (d) =>
        d?.hardwareProperties?.reality === "physical" &&
        d?.connectionProperties?.pairingState === "paired"
    );

    if (envUdid) {
      const matched = physical.find(
        (d) =>
          d?.hardwareProperties?.udid === envUdid || d?.identifier === envUdid
      );
      return {
        udid: matched?.hardwareProperties?.udid || envUdid,
        name: matched?.deviceProperties?.name || targetName,
      };
    }

    const needle = targetName.toLowerCase();
    const matched = physical.find((d) =>
      String(d?.deviceProperties?.name || "").toLowerCase().includes(needle)
    );
    if (matched?.hardwareProperties?.udid) {
      return {
        udid: matched.hardwareProperties.udid,
        name: matched.deviceProperties.name || targetName,
      };
    }

    const availableList = physical
      .map(
        (d) =>
          `  - ${d?.deviceProperties?.name || "Unknown"} (${d?.hardwareProperties?.udid || d?.identifier})`
      )
      .join("\n");
    throw new Error(
      `Physical iOS device matching "${targetName}" not found.\nPaired physical devices:\n${availableList || "  (none)"}`
    );
  } finally {
    fs.rmSync(jsonPath, { force: true });
  }
}

function main() {
  const teamId = (process.env.APPLE_DEVELOPMENT_TEAM || DEFAULT_TEAM_ID).trim();
  const bundleId = (process.env.IOS_BUNDLE_ID || DEFAULT_BUNDLE_ID).trim();
  const configuration = (
    process.env.IOS_CONFIGURATION || DEFAULT_CONFIGURATION
  ).trim();
  const skipBuild = process.env.SKIP_BUILD === "1";
  const skipXcodegen = process.env.SKIP_XCODEGEN === "1";
  const shouldBumpBuild =
    process.argv.includes("--bump-build") || process.env.BUMP_BUILD === "1";

  const device = resolveTargetDevice();
  console.log(`[apple:ios:install] Target device: ${device.name} (${device.udid})`);

  if (!skipBuild) {
    if (shouldBumpBuild) {
      console.log("[apple:ios:install] Bumping build number...");
      run(process.execPath, [versionSyncScriptPath, "--bump-build", "--no-apple-gen"]);
    }

    const targetMeta = readVersionMeta();
    const targetLabel = targetMeta.build
      ? `v${targetMeta.version} (${targetMeta.build})`
      : `v${targetMeta.version}`;
    console.log(`[apple:ios:install] Target version: ${targetLabel}`);

    if (!skipXcodegen && isCommandAvailable("xcodegen")) {
      console.log("[apple:ios:install] Generating Xcode project via xcodegen...");
      run("xcodegen", ["generate"], { cwd: appleDir });
    } else if (!fs.existsSync(xcodeProjDir)) {
      throw new Error(
        `Missing ${xcodeProjDir} and xcodegen is skipped or unavailable.`
      );
    }

    console.log(
      `[apple:ios:install] Building ${SCHEME} (${configuration}, Team ${teamId}, Bundle ${bundleId})...`
    );
    run("xcodebuild", [
      "-project",
      xcodeProjDir,
      "-scheme",
      SCHEME,
      "-sdk",
      "iphoneos",
      "-destination",
      `id=${device.udid}`,
      "-configuration",
      configuration,
      "-derivedDataPath",
      derivedDataDir,
      "-allowProvisioningUpdates",
      `DEVELOPMENT_TEAM=${teamId}`,
      `PRODUCT_BUNDLE_IDENTIFIER=${bundleId}`,
      "build",
    ]);
  }

  const appPath = path.join(
    derivedDataDir,
    "Build",
    "Products",
    `${configuration}-iphoneos`,
    APP_NAME
  );
  if (!fs.existsSync(appPath)) {
    throw new Error(`Expected built app not found at ${appPath}`);
  }

  const builtMeta = readAppPlistVersion(appPath);
  if (builtMeta) {
    const builtLabel = builtMeta.build
      ? `v${builtMeta.version} (${builtMeta.build})`
      : `v${builtMeta.version}`;
    console.log(
      `[apple:ios:install] Built & installing SeeCue ${builtLabel} to ${device.name}`
    );
  } else {
    console.log(`[apple:ios:install] Installing ${appPath} to ${device.name}...`);
  }
  run("xcrun", [
    "devicectl",
    "device",
    "install",
    "app",
    "--device",
    device.udid,
    appPath,
  ]);

  console.log(`[apple:ios:install] Launching ${bundleId} on ${device.name}...`);
  const launchRes = spawnSync(
    "xcrun",
    [
      "devicectl",
      "device",
      "process",
      "launch",
      "--device",
      device.udid,
      bundleId,
    ],
    { cwd: repoRoot, stdio: "inherit" }
  );
  if (launchRes.status !== 0) {
    console.warn(
      "[apple:ios:install] Installed successfully, but auto-launch did not complete (device may be locked)."
    );
  } else {
    console.log(`[apple:ios:install] Done! SeeCue is running on ${device.name}.`);
  }
}

main();
