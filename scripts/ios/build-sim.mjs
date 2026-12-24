import { spawnSync } from "node:child_process";
import fs from "node:fs";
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
const distMobileDir = path.join(repoRoot, "dist-mobile");
const derivedDataDir = path.join(appleDir, "DerivedData");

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
  if (!fs.existsSync(path.join(distMobileDir, "index.html"))) {
    throw new Error(
      "Missing dist-mobile/index.html. Run `pnpm mobile:build` first."
    );
  }
  if (!fs.existsSync(pbxprojPath)) {
    throw new Error(
      "Missing src-tauri/gen/apple/new-meet.xcodeproj. Run `pnpm mobile:ios:init --ci` first."
    );
  }

  const mobileConf = JSON.parse(fs.readFileSync(mobileConfPath, "utf8"));
  if (mobileConf.build && typeof mobileConf.build === "object") {
    delete mobileConf.build.devUrl;
  }

  console.log("[ios:sim] Building Rust staticlib (aarch64-apple-ios-sim)...");
  run(
    "cargo",
    [
      "build",
      "--manifest-path",
      path.join(srcTauriDir, "Cargo.toml"),
      "--lib",
      "--target",
      "aarch64-apple-ios-sim",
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
    "aarch64-apple-ios-sim",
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
    '$1echo \\"[ios:sim] Using prebuilt Externals/arm64/debug/libapp.a\\"\\n$3'
  );
  if (patchedPbxproj === originalPbxproj) {
    throw new Error(
      "Could not locate 'Build Rust Code' shellScript phase in project.pbxproj"
    );
  }

  const destination = process.env.IOS_SIM_DESTINATION || "generic/platform=iOS Simulator";

  console.log(`[ios:sim] Running xcodebuild (${destination})...`);
  try {
    fs.writeFileSync(pbxprojPath, patchedPbxproj, "utf8");
    run("xcodebuild", [
      "-project",
      xcodeProjDir,
      "-scheme",
      "new-meet_iOS",
      "-sdk",
      "iphonesimulator",
      "-destination",
      destination,
      "-configuration",
      "Debug",
      "-derivedDataPath",
      derivedDataDir,
      "ARCHS=arm64",
      "ONLY_ACTIVE_ARCH=NO",
      "build",
    ]);
  } finally {
    fs.writeFileSync(pbxprojPath, originalPbxproj, "utf8");
  }

  const appPath = path.join(
    derivedDataDir,
    "Build",
    "Products",
    "Debug-iphonesimulator",
    "SeeCue.app"
  );
  if (!fs.existsSync(appPath)) {
    throw new Error(`Expected built app not found at ${appPath}`);
  }
  console.log(`[ios:sim] Built simulator app: ${appPath}`);
}

main();
