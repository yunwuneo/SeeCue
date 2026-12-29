import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const srcTauriDir = path.join(repoRoot, "src-tauri");
const appleDir = path.join(srcTauriDir, "gen", "apple");
const xcodeProjDir = path.join(appleDir, "new-meet.xcodeproj");
const pbxprojPath = path.join(xcodeProjDir, "project.pbxproj");
const infoPlistPath = path.join(appleDir, "new-meet_iOS", "Info.plist");
const sourceIosPlistPath = path.join(srcTauriDir, "Info.ios.plist");
const mobileConfPath = path.join(srcTauriDir, "tauri.mobile.conf.json");
const derivedDataDir = path.join(appleDir, "DerivedData-device");

const DEFAULT_DEVICE_NAME = "iPhone 18 Pro Max";
const DEFAULT_BUNDLE_ID = "com.newmeet.client";
const DEFAULT_TEAM_ID = "FQ6BA9L999";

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

function resolveBin(name) {
  const localBin = path.join(repoRoot, "node_modules", ".bin", name);
  return fs.existsSync(localBin) ? localBin : name;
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

function mergeInfoPlist() {
  if (!fs.existsSync(sourceIosPlistPath) || !fs.existsSync(infoPlistPath)) {
    return;
  }
  run("python3", [
    "-c",
    [
      "import plistlib, sys",
      "dst_path, src_path = sys.argv[1], sys.argv[2]",
      "with open(dst_path, 'rb') as f:",
      "    dst = plistlib.load(f)",
      "with open(src_path, 'rb') as f:",
      "    src = plistlib.load(f)",
      "dst.update(src)",
      "with open(dst_path, 'wb') as f:",
      "    plistlib.dump(dst, f, sort_keys=False)",
    ].join("\n"),
    infoPlistPath,
    sourceIosPlistPath,
  ]);
}

function main() {
  const teamId = (process.env.APPLE_DEVELOPMENT_TEAM || DEFAULT_TEAM_ID).trim();
  const bundleId = (process.env.IOS_BUNDLE_ID || DEFAULT_BUNDLE_ID).trim();
  const skipBuild = process.env.SKIP_BUILD === "1";

  const device = resolveTargetDevice();
  console.log(`[ios:device] Target device: ${device.name} (${device.udid})`);

  if (!skipBuild) {
    console.log("[ios:device] Building mobile SPA (dist-mobile)...");
    run(resolveBin("vite"), ["build", "-c", "vite.mobile.config.ts"]);

    if (!fs.existsSync(pbxprojPath)) {
      console.log("[ios:device] Initializing src-tauri/gen/apple via tauri ios init...");
      run(
        resolveBin("tauri"),
        ["ios", "init", "--config", "src-tauri/tauri.mobile.conf.json", "--ci"],
        {
          env: {
            ...process.env,
            APPLE_DEVELOPMENT_TEAM: teamId,
          },
        }
      );
    }

    const mobileConf = JSON.parse(fs.readFileSync(mobileConfPath, "utf8"));
    if (mobileConf.build && typeof mobileConf.build === "object") {
      delete mobileConf.build.devUrl;
    }

    console.log("[ios:device] Building Rust staticlib (aarch64-apple-ios)...");
    run(
      "cargo",
      [
        "build",
        "--manifest-path",
        path.join(srcTauriDir, "Cargo.toml"),
        "--lib",
        "--target",
        "aarch64-apple-ios",
        "--features",
        "tauri/custom-protocol",
      ],
      {
        env: {
          ...process.env,
          IPHONEOS_DEPLOYMENT_TARGET: "17.0",
          TAURI_CONFIG: JSON.stringify(mobileConf),
        },
      }
    );

    const staticLibSrc = path.join(
      srcTauriDir,
      "target",
      "aarch64-apple-ios",
      "debug",
      "libnew_meet_lib.a"
    );
    const staticLibDstDir = path.join(appleDir, "Externals", "arm64", "debug");
    const staticLibDst = path.join(staticLibDstDir, "libapp.a");
    fs.mkdirSync(staticLibDstDir, { recursive: true });
    fs.copyFileSync(staticLibSrc, staticLibDst);

    mergeInfoPlist();

    const originalPbxproj = fs.readFileSync(pbxprojPath, "utf8");
    const patchedPbxproj = originalPbxproj.replace(
      /(name = "Build Rust Code";[\s\S]*?shellScript = ")((?:\\.|[^"\\])*)(";)/,
      '$1echo \\"[ios:device] Using prebuilt Externals/arm64/debug/libapp.a\\"\\n$3'
    );
    if (patchedPbxproj === originalPbxproj) {
      throw new Error(
        "Could not locate 'Build Rust Code' shellScript phase in project.pbxproj"
      );
    }

    console.log(`[ios:device] Building & signing iOS app (Team ${teamId}, Bundle ${bundleId})...`);
    try {
      fs.writeFileSync(pbxprojPath, patchedPbxproj, "utf8");
      run("xcodebuild", [
        "-project",
        xcodeProjDir,
        "-scheme",
        "new-meet_iOS",
        "-sdk",
        "iphoneos",
        "-destination",
        `id=${device.udid}`,
        "-configuration",
        "Debug",
        "-derivedDataPath",
        derivedDataDir,
        "-allowProvisioningUpdates",
        "ARCHS=arm64",
        "ONLY_ACTIVE_ARCH=YES",
        `DEVELOPMENT_TEAM=${teamId}`,
        `PRODUCT_BUNDLE_IDENTIFIER=${bundleId}`,
        "build",
      ]);
    } finally {
      fs.writeFileSync(pbxprojPath, originalPbxproj, "utf8");
    }
  }

  const appPath = path.join(
    derivedDataDir,
    "Build",
    "Products",
    "Debug-iphoneos",
    "SeeCue.app"
  );
  if (!fs.existsSync(appPath)) {
    throw new Error(`Expected built app not found at ${appPath}`);
  }

  console.log(`[ios:device] Installing ${appPath} to ${device.name}...`);
  run("xcrun", [
    "devicectl",
    "device",
    "install",
    "app",
    "--device",
    device.udid,
    appPath,
  ]);

  console.log(`[ios:device] Launching ${bundleId} on ${device.name}...`);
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
      "[ios:device] Installed successfully, but auto-launch did not complete (device may be locked)."
    );
  } else {
    console.log(`[ios:device] Done! SeeCue is running on ${device.name}.`);
  }
}

main();
