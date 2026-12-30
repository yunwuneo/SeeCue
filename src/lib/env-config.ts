import crypto from "node:crypto";
import fs from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { z } from "zod";
import {
  getActiveDatabasePath,
  getDataRootDir,
  getDatabasePath,
  getRuntimePlatform,
  isDatabaseRestartRequired,
  resolveSocialBrowserDataDirPath,
  resolveUploadDirPath,
} from "@/db";
import { getDefaultDbAdapter } from "@/db/adapter";
import { getAiStatus, isSameOriginUrl } from "@/lib/ai/client";
import { AppHttpError } from "@/lib/http";
import {
  DEFAULT_CHAT_MODEL,
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_REASONER_MODEL,
  DEFAULT_VISION_MODEL,
} from "@/lib/runtime-config";
import { isWebEnvEditEnabled } from "@/lib/settings-guard";
import {
  detectSocialBrowser,
  isBrowserRestartRequired,
} from "@/lib/social/browser-manager";
import type {
  EnvPlainFieldState,
  EnvPlainKey,
  EnvSecretFieldState,
  EnvSecretKey,
  EnvSettingKey,
  EnvSettingsResponse,
  EnvValueSource,
} from "@/types/domain";

export const ENV_SECRET_KEYS = [
  "DEEPSEEK_API_KEY",
  "VISION_API_KEY",
] as const satisfies readonly EnvSecretKey[];

export const ENV_PLAIN_KEYS = [
  "DEEPSEEK_BASE_URL",
  "DEEPSEEK_CHAT_MODEL",
  "DEEPSEEK_REASONER_MODEL",
  "DEEPSEEK_VISION_MODEL",
  "VISION_BASE_URL",
  "VISION_MODEL",
  "DATABASE_PATH",
  "UPLOAD_DIR",
  "SOCIAL_BROWSER_EXECUTABLE_PATH",
  "SOCIAL_BROWSER_DATA_DIR",
] as const satisfies readonly EnvPlainKey[];

const ENV_SETTING_KEY_SET = new Set<string>([
  ...ENV_SECRET_KEYS,
  ...ENV_PLAIN_KEYS,
]);

export const AI_ENV_KEYS = [
  "DEEPSEEK_API_KEY",
  "VISION_API_KEY",
  "DEEPSEEK_BASE_URL",
  "DEEPSEEK_CHAT_MODEL",
  "DEEPSEEK_REASONER_MODEL",
  "DEEPSEEK_VISION_MODEL",
  "VISION_BASE_URL",
  "VISION_MODEL",
] as const satisfies readonly EnvSettingKey[];

export const LEGACY_DEEPSEEK_MODELS = new Set([
  "deepseek-chat",
  "deepseek-reasoner",
]);

export function isOfficialDeepSeekBaseUrl(baseUrl: string | undefined | null): boolean {
  const trimmed = (baseUrl ?? "").trim();
  if (!trimmed) return true;
  return isSameOriginUrl(trimmed, DEFAULT_DEEPSEEK_BASE_URL);
}

const DEFAULT_PLAIN_VALUES: Record<EnvPlainKey, string> = {
  DEEPSEEK_BASE_URL: DEFAULT_DEEPSEEK_BASE_URL,
  DEEPSEEK_CHAT_MODEL: DEFAULT_CHAT_MODEL,
  DEEPSEEK_REASONER_MODEL: DEFAULT_REASONER_MODEL,
  DEEPSEEK_VISION_MODEL: DEFAULT_VISION_MODEL,
  VISION_BASE_URL: "",
  VISION_MODEL: "",
  DATABASE_PATH: "./data/social-crm.db",
  UPLOAD_DIR: "./data/uploads",
  SOCIAL_BROWSER_EXECUTABLE_PATH: "",
  SOCIAL_BROWSER_DATA_DIR: "./data/social-browser",
};

const PLACEHOLDER_DEEPSEEK_KEY = "sk-your-deepseek-api-key";

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const SECRET_FORBIDDEN_RE = /[\s\x00-\x1f\x7f]/;
const MODEL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,127}$/;
const BARE_ENV_SAFE_RE = /^[A-Za-z0-9._:/@\\+-]+$/;
const DB_EXT_RE = /\.(db|sqlite|sqlite3)$/i;
const WINDOWS_ABS_PATH_RE = /^[A-Za-z]:[\\/]/;
const WINDOWS_DEVICE_OR_UNC_RE = /^(\\\\|\/\/)/;

const WIN_ALLOWED_BROWSER_NAMES = new Set([
  "chrome.exe",
  "msedge.exe",
  "chromium.exe",
  "brave.exe",
  "vivaldi.exe",
  "opera.exe",
  "headless_shell.exe",
]);

const MAC_ALLOWED_BROWSER_NAMES = new Set([
  "Google Chrome",
  "Google Chrome Canary",
  "Google Chrome for Testing",
  "Microsoft Edge",
  "Chromium",
  "Brave Browser",
  "Vivaldi",
  "Arc",
  "Opera",
]);

const LINUX_ALLOWED_BROWSER_NAMES = new Set([
  "google-chrome",
  "google-chrome-stable",
  "google-chrome-beta",
  "chromium",
  "chromium-browser",
  "microsoft-edge",
  "microsoft-edge-stable",
  "brave-browser",
  "chrome",
]);

const WINDOWS_RENAME_RETRY_DELAYS_MS = [25, 50, 100, 200, 400];

const SecretUpdateSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("keep") }).strict(),
  z.object({ mode: z.literal("clear") }).strict(),
  z.object({ mode: z.literal("set"), value: z.string().max(512) }).strict(),
]);

const SecretsPatchSchema = z
  .object({
    DEEPSEEK_API_KEY: SecretUpdateSchema.optional(),
    VISION_API_KEY: SecretUpdateSchema.optional(),
  })
  .strict();

const ValuesPatchSchema = z
  .object({
    DEEPSEEK_BASE_URL: z.string().max(512).nullable().optional(),
    DEEPSEEK_CHAT_MODEL: z.string().max(512).nullable().optional(),
    DEEPSEEK_REASONER_MODEL: z.string().max(512).nullable().optional(),
    DEEPSEEK_VISION_MODEL: z.string().max(512).nullable().optional(),
    VISION_BASE_URL: z.string().max(512).nullable().optional(),
    VISION_MODEL: z.string().max(512).nullable().optional(),
    DATABASE_PATH: z.string().max(1024).nullable().optional(),
    UPLOAD_DIR: z.string().max(1024).nullable().optional(),
    SOCIAL_BROWSER_EXECUTABLE_PATH: z.string().max(1024).nullable().optional(),
    SOCIAL_BROWSER_DATA_DIR: z.string().max(1024).nullable().optional(),
  })
  .strict();

export const EnvSettingsUpdateSchema = z
  .object({
    secrets: SecretsPatchSchema.optional(),
    values: ValuesPatchSchema.optional(),
  })
  .strict();

declare global {
  var __newMeetEnvWriteQueue: Promise<void> | undefined;
}

function withEnvWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const previous = globalThis.__newMeetEnvWriteQueue ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalThis.__newMeetEnvWriteQueue = previous.then(() => next);

  return previous.then(fn).finally(() => {
    release();
  });
}

function isDesktopMode(): boolean {
  return getRuntimePlatform() === "desktop";
}

function getDefaultPlainValues(): Record<EnvPlainKey, string> {
  const customDataDir = process.env.NEWMEET_DATA_DIR?.trim();
  if (customDataDir) {
    const root = getDataRootDir();
    return {
      ...DEFAULT_PLAIN_VALUES,
      DATABASE_PATH: path.join(root, "social-crm.db"),
      UPLOAD_DIR: path.join(root, "uploads"),
      SOCIAL_BROWSER_DATA_DIR: path.join(root, "social-browser"),
    };
  }
  return DEFAULT_PLAIN_VALUES;
}

function getEnvTargetInfo(): { filePath: string; targetFile: string } {
  const customEnvFile = process.env.NEWMEET_ENV_FILE?.trim();
  if (customEnvFile) {
    if (CONTROL_CHAR_RE.test(customEnvFile)) {
      throw new AppHttpError(
        400,
        "NEWMEET_ENV_FILE 包含非法控制字符。",
        "invalid_env_file"
      );
    }
    if (WINDOWS_DEVICE_OR_UNC_RE.test(customEnvFile)) {
      throw new AppHttpError(
        400,
        "禁止将 UNC 或设备路径作为 NEWMEET_ENV_FILE。",
        "invalid_env_file"
      );
    }
    const candidate = path.isAbsolute(customEnvFile)
      ? path.resolve(customEnvFile)
      : path.resolve(getDataRootDir(), customEnvFile);
    assertSafeEnvLocalFile(candidate);
    const dataRootReal = resolveRealWithExistingAncestor(getDataRootDir());
    const candidateReal = resolveRealWithExistingAncestor(candidate);
    if (!isStrictlyInsidePath(dataRootReal, candidateReal)) {
      throw new AppHttpError(
        400,
        "NEWMEET_ENV_FILE 必须位于数据根目录内部。",
        "invalid_env_file"
      );
    }
    return {
      filePath: candidateReal,
      targetFile: path.basename(candidateReal) || (isDesktopMode() ? "config.env" : ".env.local"),
    };
  }
  return {
    filePath: path.resolve(process.cwd(), ".env.local"),
    targetFile: isDesktopMode() ? "config.env" : ".env.local",
  };
}

function getEnvLocalPath(): string {
  return getEnvTargetInfo().filePath;
}

export function getEnvLocalFilePathSafe(): string | null {
  try {
    return getEnvLocalPath();
  } catch {
    return null;
  }
}

export function comparePathsEqual(a: string, b: string): boolean {
  const normA = path.resolve(a);
  const normB = path.resolve(b);
  return process.platform === "win32"
    ? normA.toLowerCase() === normB.toLowerCase()
    : normA === normB;
}

export function isSameOrInsidePath(parentReal: string, childReal: string): boolean {
  const rel = path.relative(parentReal, childReal);
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
  );
}

export function isStrictlyInsidePath(parentReal: string, childReal: string): boolean {
  const rel = path.relative(parentReal, childReal);
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

export function resolveRealWithExistingAncestor(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const missingParts: string[] = [];
  let current = resolved;

  let exists = false;
  while (true) {
    try {
      fs.lstatSync(current);
      exists = true;
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") {
        const parent = path.dirname(current);
        if (parent === current) {
          break;
        }
        missingParts.unshift(path.basename(current));
        current = parent;
        continue;
      }
      throw new AppHttpError(
        400,
        "路径包含无法解析的符号链接或无权访问，已拒绝。",
        "invalid_storage_path"
      );
    }
  }

  let realAncestor = current;
  if (exists) {
    try {
      realAncestor = fs.realpathSync(current);
    } catch {
      throw new AppHttpError(
        400,
        "路径包含无法解析的符号链接或无权访问，已拒绝。",
        "invalid_storage_path"
      );
    }
  }

  return missingParts.length > 0
    ? path.join(realAncestor, ...missingParts)
    : realAncestor;
}

// ==========================================
// Secret Masking
// ==========================================

export function maskSecret(rawValue: string | undefined | null): {
  configured: boolean;
  maskedValue: string | null;
  isPlaceholder: boolean;
} {
  const v = (rawValue ?? "").trim();
  if (!v) {
    return { configured: false, maskedValue: null, isPlaceholder: false };
  }
  if (v === PLACEHOLDER_DEEPSEEK_KEY) {
    return { configured: false, maskedValue: null, isPlaceholder: true };
  }
  let maskedValue: string;
  if (v.length <= 8) {
    maskedValue = "••••••••";
  } else if (v.length <= 14) {
    maskedValue = `${v.slice(0, 2)}••••${v.slice(-2)}`;
  } else {
    maskedValue = `${v.slice(0, 3)}••••${v.slice(-4)}`;
  }
  return { configured: true, maskedValue, isPlaceholder: false };
}

// ==========================================
// URL & Host Safety Checks
// ==========================================

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isIpv4LoopbackOrPrivate(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  return false;
}

function isIpv4BlockedMetadataOrSpecial(
  octets: [number, number, number, number]
): boolean {
  const [a, b, c, d] = octets;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 100 && b === 100 && c === 100 && d === 200) return true; // Alibaba metadata
  if (a >= 224) return true; // multicast & reserved & broadcast
  return false;
}

function expandIpv6Groups(raw: string): number[] | null {
  const normalized = raw.trim().toLowerCase().replace(/%.*$/, "");
  if (!normalized) return null;

  const parseSegmentList = (segStr: string): number[] | null => {
    if (!segStr) return [];
    const tokens = segStr.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) return null;
      if (tok.includes(".")) {
        // Dotted-quad IPv4 tail is only valid as the final token
        if (i !== tokens.length - 1 || isIP(tok) !== 4) return null;
        const octets = parseIpv4Octets(tok);
        if (!octets) return null;
        out.push(((octets[0] << 8) | octets[1]) & 0xffff);
        out.push(((octets[2] << 8) | octets[3]) & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(Number.parseInt(tok, 16));
      }
    }
    return out;
  };

  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  let groups: number[];
  if (halves.length === 2) {
    const left = parseSegmentList(halves[0]);
    const right = parseSegmentList(halves[1]);
    if (!left || !right) return null;
    const missing = 8 - left.length - right.length;
    if (missing < 0) return null;
    groups = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const parsed = parseSegmentList(normalized);
    if (!parsed) return null;
    groups = parsed;
  }

  return groups.length === 8 ? groups : null;
}

function parseIpv6Info(ip: string): {
  valid: boolean;
  isUnspecified: boolean;
  isLoopback: boolean;
  isLinkLocal: boolean;
  isMulticast: boolean;
  isAwsMetadata: boolean;
  mappedIpv4: [number, number, number, number] | null;
  nat64Ipv4: [number, number, number, number] | null;
} {
  const groups = expandIpv6Groups(ip);
  if (!groups) {
    return {
      valid: false,
      isUnspecified: false,
      isLoopback: false,
      isLinkLocal: false,
      isMulticast: false,
      isAwsMetadata: false,
      mappedIpv4: null,
      nat64Ipv4: null,
    };
  }

  const g0 = groups[0];
  const g1 = groups[1];
  const g2 = groups[2];
  const g3 = groups[3];
  const g4 = groups[4];
  const g5 = groups[5];
  const tailIpv4: [number, number, number, number] = [
    (groups[6] >> 8) & 0xff,
    groups[6] & 0xff,
    (groups[7] >> 8) & 0xff,
    groups[7] & 0xff,
  ];

  const isUnspecified = groups.every((g) => g === 0);
  const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
  const isLinkLocal = (g0 & 0xffc0) === 0xfe80; // fe80::/10
  const isMulticast = (g0 & 0xff00) === 0xff00; // ff00::/8
  const isAwsMetadata =
    g0 === 0xfd00 &&
    g1 === 0x0ec2 &&
    groups.slice(2, 7).every((g) => g === 0) &&
    groups[7] === 0x0254;

  const isIpv4Mapped =
    g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff;
  const isNat64 =
    g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0;

  return {
    valid: true,
    isUnspecified,
    isLoopback,
    isLinkLocal,
    isMulticast,
    isAwsMetadata,
    mappedIpv4: isIpv4Mapped ? tailIpv4 : null,
    nat64Ipv4: isNat64 ? tailIpv4 : null,
  };
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const version = isIP(ip);
  if (version === 4) {
    const octets = parseIpv4Octets(ip);
    return !octets || isIpv4BlockedMetadataOrSpecial(octets);
  }
  if (version === 6) {
    const info = parseIpv6Info(ip);
    if (!info.valid) {
      return true;
    }
    const embeddedIpv4 = info.mappedIpv4 ?? info.nat64Ipv4;
    if (embeddedIpv4) {
      return isIpv4BlockedMetadataOrSpecial(embeddedIpv4);
    }
    return (
      info.isUnspecified ||
      info.isLinkLocal ||
      info.isMulticast ||
      info.isAwsMetadata
    );
  }
  return false;
}

export function isAllowedHttpPlaintextHost(rawHostname: string): boolean {
  const hostname = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".local")) {
    return true;
  }
  const version = isIP(hostname);
  if (version === 4) {
    const octets = parseIpv4Octets(hostname);
    return Boolean(octets && isIpv4LoopbackOrPrivate(octets));
  }
  if (version === 6) {
    const info = parseIpv6Info(hostname);
    if (!info.valid) {
      return false;
    }
    if (info.mappedIpv4) {
      return isIpv4LoopbackOrPrivate(info.mappedIpv4);
    }
    return info.isLoopback;
  }
  return false;
}

export function isBlockedMetadataHostname(rawHostname: string): boolean {
  const hostname = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    hostname === "metadata.google.internal" ||
    hostname.endsWith(".metadata.google.internal") ||
    hostname === "metadata.goog" ||
    hostname.endsWith(".metadata.goog")
  ) {
    return true;
  }
  return isBlockedIpAddress(hostname);
}

export function validateBaseUrl(
  key: "DEEPSEEK_BASE_URL" | "VISION_BASE_URL",
  rawValue: string
): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return "";

  if (trimmed.length > 512) {
    throw new AppHttpError(400, `${key} 长度不能超过 512 个字符。`, "invalid_base_url");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppHttpError(400, `${key} 不是合法的 URL。`, "invalid_base_url");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new AppHttpError(
      400,
      `${key} 仅支持 https:// 或受限本地/内网 http:// 地址。`,
      "invalid_base_url"
    );
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new AppHttpError(
      400,
      `${key} 不允许包含用户名、密码、查询参数或 hash 片段。`,
      "invalid_base_url"
    );
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedMetadataHostname(hostname)) {
    throw new AppHttpError(
      400,
      `${key} 指向了被禁止的元数据、链路本地或未指定地址。`,
      "blocked_host"
    );
  }

  if (parsed.protocol === "http:" && !isAllowedHttpPlaintextHost(hostname)) {
    throw new AppHttpError(
      400,
      `${key} 对公网地址禁止使用明文 http://，请改用 https://（仅本机、RFC1918 局域网及 *.local 允许 http://）。`,
      "insecure_http_base_url"
    );
  }

  return trimmed;
}

// ==========================================
// Browser Executable Validation (Shared with browser-manager.ts)
// ==========================================

export function validateBrowserExecutablePath(
  rawPath: string
): { ok: true; realPath: string } | { ok: false; error: string } {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { ok: false, error: "浏览器可执行文件路径不能为空。" };
  }
  if (CONTROL_CHAR_RE.test(trimmed)) {
    return { ok: false, error: "浏览器可执行文件路径包含非法控制字符。" };
  }
  if (WINDOWS_DEVICE_OR_UNC_RE.test(trimmed)) {
    return {
      ok: false,
      error: "禁止使用 UNC 网络路径或 Windows 设备路径作为浏览器可执行文件。",
    };
  }

  const isAbs =
    process.platform === "win32"
      ? WINDOWS_ABS_PATH_RE.test(trimmed)
      : path.isAbsolute(trimmed);
  if (!isAbs) {
    return {
      ok: false,
      error: "SOCIAL_BROWSER_EXECUTABLE_PATH 必须为本机绝对路径。",
    };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(trimmed);
  } catch {
    return {
      ok: false,
      error: `环境变量 SOCIAL_BROWSER_EXECUTABLE_PATH 指向的路径不存在：${trimmed}`,
    };
  }
  if (!stat.isFile()) {
    return {
      ok: false,
      error: "SOCIAL_BROWSER_EXECUTABLE_PATH 必须指向可执行文件，而非目录。",
    };
  }

  let realPath: string;
  try {
    realPath = fs.realpathSync(trimmed);
    const realStat = fs.statSync(realPath);
    if (!realStat.isFile()) {
      return {
        ok: false,
        error: "SOCIAL_BROWSER_EXECUTABLE_PATH 解析后的目标不是普通文件。",
      };
    }
  } catch {
    return {
      ok: false,
      error: "无法解析 SOCIAL_BROWSER_EXECUTABLE_PATH 的真实路径。",
    };
  }

  if (WINDOWS_DEVICE_OR_UNC_RE.test(realPath)) {
    return {
      ok: false,
      error: "禁止使用 UNC 网络路径或 Windows 设备路径作为浏览器可执行文件。",
    };
  }
  if (process.platform === "win32" && !WINDOWS_ABS_PATH_RE.test(realPath)) {
    return {
      ok: false,
      error: "SOCIAL_BROWSER_EXECUTABLE_PATH 解析后的真实路径必须是本机绝对路径。",
    };
  }

  let dataRootReal: string;
  try {
    dataRootReal = resolveRealWithExistingAncestor(getDataRootDir());
  } catch {
    return {
      ok: false,
      error: "无法校验数据根目录边界，已拒绝该浏览器可执行文件路径。",
    };
  }
  if (isSameOrInsidePath(dataRootReal, realPath)) {
    return {
      ok: false,
      error: "出于安全限制，禁止将数据目录内的文件作为浏览器可执行文件。",
    };
  }

  const baseName = path.basename(realPath);
  if (process.platform === "win32") {
    if (!WIN_ALLOWED_BROWSER_NAMES.has(baseName.toLowerCase())) {
      return {
        ok: false,
        error:
          "出于安全限制，WebUI 仅允许常见 Chromium 系浏览器可执行文件（chrome.exe、msedge.exe、chromium.exe、brave.exe、vivaldi.exe、opera.exe、headless_shell.exe）。",
      };
    }
  } else {
    try {
      fs.accessSync(realPath, fs.constants.X_OK);
    } catch {
      return {
        ok: false,
        error: "SOCIAL_BROWSER_EXECUTABLE_PATH 指向的文件没有可执行权限。",
      };
    }

    if (process.platform === "darwin") {
      const normalized = realPath.replaceAll("\\", "/");
      if (
        !normalized.includes(".app/Contents/MacOS/") ||
        !MAC_ALLOWED_BROWSER_NAMES.has(baseName)
      ) {
        return {
          ok: false,
          error:
            "出于安全限制，WebUI 在 macOS 仅允许位于 .app/Contents/MacOS/ 下的常见 Chromium 系浏览器可执行文件（Google Chrome、Google Chrome for Testing、Microsoft Edge、Chromium、Brave Browser、Vivaldi、Arc、Opera）。",
        };
      }
    } else if (!LINUX_ALLOWED_BROWSER_NAMES.has(baseName)) {
      return {
        ok: false,
        error:
          "出于安全限制，WebUI 在 Linux 仅允许常见 Chromium 系浏览器可执行文件（google-chrome、chromium、chromium-browser、microsoft-edge、brave-browser、chrome）。",
      };
    }
  }

  return { ok: true, realPath };
}

// ==========================================
// Lossless .env.local Parser & Serializer
// ==========================================

interface EnvAstEntry {
  kind: "raw" | "active" | "commented";
  key?: string;
  rawLines: string[];
  value?: string;
}

interface ParsedEnvDocument {
  hasBom: boolean;
  eol: "\r\n" | "\n";
  hadTrailingNewline: boolean;
  entries: EnvAstEntry[];
  valuesMap: Record<string, string>;
}

function parseUnquotedEnvValue(rawToken: string): string {
  const leadingTrimmed = rawToken.replace(/^\s+/, "");
  if (!leadingTrimmed) {
    return "";
  }
  // Unquoted value: strip inline # comment matching dotenv
  const hashIdx = leadingTrimmed.indexOf("#");
  const unquoted = (
    hashIdx === -1 ? leadingTrimmed : leadingTrimmed.slice(0, hashIdx)
  ).trim();
  return unquoted.replace(/\\\$/g, "$");
}

function unquoteAndExpandEnvValue(
  rawToken: string
): { value: string; closed: boolean; quote: '"' | "'" | "`" | null } {
  const leadingTrimmed = rawToken.replace(/^\s+/, "");
  if (!leadingTrimmed) {
    return { value: "", closed: true, quote: null };
  }

  const first = leadingTrimmed[0];
  if (first === '"' || first === "'" || first === "`") {
    let i = 1;
    let foundClose = false;
    while (i < leadingTrimmed.length) {
      const ch = leadingTrimmed[i];
      if (ch === "\\" && leadingTrimmed[i + 1] === first) {
        i += 2;
        continue;
      }
      if (ch === first) {
        foundClose = true;
        break;
      }
      i++;
    }
    if (!foundClose) {
      return { value: leadingTrimmed.slice(1), closed: false, quote: first };
    }
    let inner = leadingTrimmed.slice(1, i);
    if (first === '"') {
      inner = inner.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    }
    inner = inner.replace(/\\\$/g, "$");
    return { value: inner, closed: true, quote: first };
  }

  return { value: parseUnquotedEnvValue(leadingTrimmed), closed: true, quote: null };
}

function findClosingQuoteIndex(line: string, quote: '"' | "'" | "`"): number {
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === "\\" && line[i + 1] === quote) {
      i += 2;
      continue;
    }
    if (ch === quote) {
      return i;
    }
    i++;
  }
  return -1;
}

function parseEnvDocument(content: string): ParsedEnvDocument {
  let text = content;
  const hasBom = text.startsWith("\uFEFF");
  if (hasBom) {
    text = text.slice(1);
  }
  const eol: "\r\n" | "\n" = text.includes("\r\n") ? "\r\n" : "\n";
  const normalized = text.replace(/\r\n?/g, "\n");
  const hadTrailingNewline = normalized.endsWith("\n");
  const lines =
    normalized === ""
      ? []
      : (hadTrailingNewline ? normalized.slice(0, -1) : normalized).split("\n");

  const entries: EnvAstEntry[] = [];
  const valuesMap: Record<string, string> = {};

  let openQuote: '"' | "'" | "`" | null = null;
  let pendingEntry: EnvAstEntry | null = null;
  let pendingValueParts: string[] = [];
  let lineQueue = lines;
  let lineIndex = 0;

  while (lineIndex < lineQueue.length || pendingEntry !== null) {
    if (lineIndex >= lineQueue.length && pendingEntry !== null) {
      // Unclosed quote hit EOF: align with dotenv@16.3.1 by re-parsing the
      // first line as an unquoted single-line entry and feeding the remaining
      // lines back into the main loop.
      const firstLine = pendingEntry.rawLines[0];
      const remainingLines = pendingEntry.rawLines.slice(1);
      const firstMatch = firstLine.match(
        /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/
      );
      if (firstMatch) {
        const key = firstMatch[1];
        const rest = firstMatch[2] ?? "";
        const unquotedVal = parseUnquotedEnvValue(rest);
        valuesMap[key] = unquotedVal;
        entries.push({
          kind: ENV_SETTING_KEY_SET.has(key) ? "active" : "raw",
          key,
          rawLines: [firstLine],
          value: unquotedVal,
        });
      } else {
        entries.push({
          kind: "raw",
          rawLines: [firstLine],
        });
      }
      pendingEntry = null;
      pendingValueParts = [];
      openQuote = null;
      lineQueue = remainingLines;
      lineIndex = 0;
      continue;
    }

    const line = lineQueue[lineIndex++];
    if (openQuote !== null && pendingEntry) {
      pendingEntry.rawLines.push(line);
      const closeIdx = findClosingQuoteIndex(line, openQuote);
      if (closeIdx === -1) {
        pendingValueParts.push(line);
      } else {
        pendingValueParts.push(line.slice(0, closeIdx));
        let fullVal = pendingValueParts.join("\n");
        if (openQuote === '"') {
          fullVal = fullVal.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
        }
        fullVal = fullVal.replace(/\\\$/g, "$");
        pendingEntry.value = fullVal;
        if (pendingEntry.kind === "active" && pendingEntry.key) {
          valuesMap[pendingEntry.key] = fullVal;
        }
        entries.push(pendingEntry);
        pendingEntry = null;
        pendingValueParts = [];
        openQuote = null;
      }
      continue;
    }

    const activeMatch = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
    if (activeMatch) {
      const key = activeMatch[1];
      const rest = activeMatch[2] ?? "";
      const parsed = unquoteAndExpandEnvValue(rest);
      if (!parsed.closed && parsed.quote) {
        openQuote = parsed.quote;
        pendingEntry = {
          kind: ENV_SETTING_KEY_SET.has(key) ? "active" : "raw",
          key,
          rawLines: [line],
        };
        pendingValueParts = [parsed.value];
        continue;
      }
      valuesMap[key] = parsed.value;
      entries.push({
        kind: ENV_SETTING_KEY_SET.has(key) ? "active" : "raw",
        key,
        rawLines: [line],
        value: parsed.value,
      });
      continue;
    }

    const commentedMatch = line.match(/^\s*#\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=(.*)$/);
    if (commentedMatch && ENV_SETTING_KEY_SET.has(commentedMatch[1])) {
      entries.push({
        kind: "commented",
        key: commentedMatch[1],
        rawLines: [line],
      });
      continue;
    }

    entries.push({
      kind: "raw",
      rawLines: [line],
    });
  }

  return { hasBom, eol, hadTrailingNewline, entries, valuesMap };
}

export function serializeEnvValue(rawValue: string): string {
  if (rawValue === "") return "";
  if (CONTROL_CHAR_RE.test(rawValue)) {
    throw new AppHttpError(400, "配置值不能包含控制字符或换行符。", "invalid_env_value");
  }
  if (rawValue.includes("'") && rawValue.includes("`")) {
    throw new AppHttpError(
      400,
      "配置值不能同时包含单引号 (') 和反引号 (`)。",
      "invalid_env_value"
    );
  }

  const escaped = rawValue.replaceAll("$", "\\$");
  if (BARE_ENV_SAFE_RE.test(escaped)) {
    return escaped;
  }
  if (!escaped.includes("'")) {
    if (escaped.endsWith("\\")) {
      throw new AppHttpError(
        400,
        "包含空格或特殊字符的配置值不能以反斜杠结尾。",
        "invalid_env_value"
      );
    }
    return `'${escaped}'`;
  }
  if (escaped.endsWith("\\")) {
    throw new AppHttpError(
      400,
      "包含单引号的配置值不能以反斜杠结尾。",
      "invalid_env_value"
    );
  }
  return `\`${escaped}\``;
}

export function serializeEnvLine(key: EnvSettingKey, rawValue: string): string {
  return `${key}=${serializeEnvValue(rawValue)}`;
}

function assertSafeEnvLocalFile(filePath: string): boolean {
  try {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new AppHttpError(
        400,
        ".env.local 必须是普通文件，拒绝读写符号链接或特殊文件。",
        "invalid_env_file"
      );
    }
    return true;
  } catch (err) {
    if (err instanceof AppHttpError) throw err;
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return false;
    }
    throw err;
  }
}

function readEnvLocalDocument(): { exists: boolean; doc: ParsedEnvDocument } {
  const filePath = getEnvLocalPath();
  const exists = assertSafeEnvLocalFile(filePath);
  if (!exists) {
    return {
      exists: false,
      doc: parseEnvDocument(""),
    };
  }
  const content = fs.readFileSync(filePath, "utf8");
  return {
    exists: true,
    doc: parseEnvDocument(content),
  };
}

function readFallbackEnvMap(): Record<string, string> {
  if (isDesktopMode()) {
    return {};
  }
  const projectRoot = path.resolve(process.cwd());
  const mode = process.env.NODE_ENV === "production" ? "production" : "development";
  // Load .env first, then .env.{mode} so higher-precedence file wins
  const files = [
    path.join(projectRoot, ".env"),
    path.join(projectRoot, `.env.${mode}`),
  ];
  const merged: Record<string, string> = {};
  for (const file of files) {
    try {
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink() || !stat.isFile()) continue;
      const content = fs.readFileSync(file, "utf8");
      const doc = parseEnvDocument(content);
      Object.assign(merged, doc.valuesMap);
    } catch {
      // Ignore missing or unreadable fallback files
    }
  }
  return merged;
}

function resolveFieldState(
  key: EnvSettingKey,
  envLocalMap: Record<string, string>,
  fallbackMap: Record<string, string>
): { rawValue: string; source: EnvValueSource; isProcessOverride: boolean } {
  const hasLocal = Object.prototype.hasOwnProperty.call(envLocalMap, key);
  const localVal = hasLocal ? (envLocalMap[key] ?? "").trim() : "";

  const hasFallback = Object.prototype.hasOwnProperty.call(fallbackMap, key);
  const fallbackVal = hasFallback ? (fallbackMap[key] ?? "").trim() : "";

  const hasProcess = Object.prototype.hasOwnProperty.call(process.env, key);
  const processVal = hasProcess ? (process.env[key] ?? "").trim() : "";

  if (hasProcess) {
    if (processVal !== "") {
      if (hasLocal) {
        if (processVal !== localVal) {
          return { rawValue: processVal, source: "process", isProcessOverride: true };
        }
      } else if (hasFallback) {
        if (processVal !== fallbackVal) {
          return { rawValue: processVal, source: "process", isProcessOverride: true };
        }
      } else {
        return { rawValue: processVal, source: "process", isProcessOverride: true };
      }
    } else if ((hasLocal && localVal !== "") || (!hasLocal && hasFallback && fallbackVal !== "")) {
      // Terminal explicitly exported an empty value overriding file config
      return { rawValue: "", source: "process", isProcessOverride: true };
    }
  }

  if (hasLocal) {
    if (localVal !== "") {
      return { rawValue: localVal, source: "env.local", isProcessOverride: false };
    }
    // Explicitly blank line in .env.local masks fallback .env
    return { rawValue: "", source: "default", isProcessOverride: false };
  }

  if (hasFallback && fallbackVal !== "") {
    return { rawValue: fallbackVal, source: "env", isProcessOverride: false };
  }

  return { rawValue: "", source: "default", isProcessOverride: false };
}

function applyUpdatesToDocument(
  doc: ParsedEnvDocument,
  updates: Map<EnvSettingKey, { action: "set"; value: string } | { action: "clear" }>,
  fallbackMap: Record<string, string>
): string {
  const newLines: string[] = [];
  const handledKeys = new Set<EnvSettingKey>();

  // Pre-scan which keys have at least one active entry
  const hasActiveEntry = new Set<EnvSettingKey>();
  for (const entry of doc.entries) {
    if (entry.kind === "active" && entry.key && ENV_SETTING_KEY_SET.has(entry.key)) {
      hasActiveEntry.add(entry.key as EnvSettingKey);
    }
  }

  const effectiveAction = new Map<
    EnvSettingKey,
    { action: "write"; line: string } | { action: "delete" }
  >();
  for (const [key, op] of updates.entries()) {
    if (op.action === "set") {
      if (op.value === "") {
        const hasNonEmptyFallback =
          Object.prototype.hasOwnProperty.call(fallbackMap, key) &&
          (fallbackMap[key] ?? "").trim() !== "";
        effectiveAction.set(
          key,
          hasNonEmptyFallback
            ? { action: "write", line: `${key}=` }
            : { action: "delete" }
        );
      } else {
        effectiveAction.set(key, {
          action: "write",
          line: serializeEnvLine(key, op.value),
        });
      }
    } else {
      const hasNonEmptyFallback =
        Object.prototype.hasOwnProperty.call(fallbackMap, key) &&
        (fallbackMap[key] ?? "").trim() !== "";
      effectiveAction.set(
        key,
        hasNonEmptyFallback
          ? { action: "write", line: `${key}=` }
          : { action: "delete" }
      );
    }
  }

  const seenActiveKeys = new Set<EnvSettingKey>();

  for (const entry of doc.entries) {
    if (entry.kind === "active" && entry.key && ENV_SETTING_KEY_SET.has(entry.key)) {
      const key = entry.key as EnvSettingKey;
      const op = effectiveAction.get(key);

      if (op) {
        if (seenActiveKeys.has(key)) {
          // Deduplicate duplicate active lines for updated whitelisted key
          continue;
        }
        seenActiveKeys.add(key);
        handledKeys.add(key);
        if (op.action === "write") {
          newLines.push(op.line);
        }
        // op.action === "delete": omit the line
        continue;
      }

      // Even for non-updated keys, preserve first active line and drop nothing unexpected
      newLines.push(...entry.rawLines);
      continue;
    }

    if (entry.kind === "commented" && entry.key && ENV_SETTING_KEY_SET.has(entry.key)) {
      const key = entry.key as EnvSettingKey;
      const op = effectiveAction.get(key);
      if (
        op &&
        op.action === "write" &&
        !hasActiveEntry.has(key) &&
        !handledKeys.has(key)
      ) {
        // Uncomment template line in-place when setting a non-empty or masking value
        handledKeys.add(key);
        newLines.push(op.line);
        continue;
      }
      newLines.push(...entry.rawLines);
      continue;
    }

    newLines.push(...entry.rawLines);
  }

  const toAppend: string[] = [];
  for (const [key, op] of effectiveAction.entries()) {
    if (!handledKeys.has(key) && op.action === "write") {
      toAppend.push(op.line);
    }
  }

  if (toAppend.length > 0) {
    if (newLines.length > 0 && newLines[newLines.length - 1].trim() !== "") {
      newLines.push("");
    }
    newLines.push(...toAppend);
  }

  const body = newLines.join(doc.eol);
  const trailing = body.length > 0 ? doc.eol : "";
  return `${doc.hasBom ? "\uFEFF" : ""}${body}${trailing}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeFileAtomically(targetPath: string, content: string): Promise<void> {
  assertSafeEnvLocalFile(targetPath);

  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.env.tmp.${process.pid}.${crypto.randomBytes(6).toString("hex")}.local`
  );
  const buffer = Buffer.from(content, "utf8");

  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, "wx", 0o600);
    let offset = 0;
    while (offset < buffer.length) {
      offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;

    let lastErr: unknown;
    let renamed = false;
    for (let attempt = 0; attempt <= WINDOWS_RENAME_RETRY_DELAYS_MS.length; attempt++) {
      try {
        fs.renameSync(tmpPath, targetPath);
        renamed = true;
        break;
      } catch (err) {
        lastErr = err;
        const code = (err as NodeJS.ErrnoException)?.code;
        const isRetryableWinError =
          process.platform === "win32" &&
          (code === "EPERM" || code === "EBUSY" || code === "EACCES");
        if (!isRetryableWinError || attempt === WINDOWS_RENAME_RETRY_DELAYS_MS.length) {
          throw err;
        }
        await sleep(WINDOWS_RENAME_RETRY_DELAYS_MS[attempt]);
      }
    }

    if (!renamed) {
      throw lastErr;
    }

    if (process.platform !== "win32") {
      try {
        fs.chmodSync(targetPath, 0o600);
      } catch {
        // Ignore chmod errors on unsupported filesystems
      }
    }
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore
      }
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore ENOENT / cleanup failure
    }
    throw err;
  }
}

// ==========================================
// Public Read & Update API
// ==========================================

function buildSettingsSnapshot(options: {
  isLoopbackHost: boolean;
  updatedKeys?: EnvSettingKey[];
}): EnvSettingsResponse {
  const { targetFile } = getEnvTargetInfo();
  const defaultPlainValues = getDefaultPlainValues();
  const { exists, doc } = readEnvLocalDocument();
  const fallbackMap = readFallbackEnvMap();
  const warnings: string[] = [];

  const secrets = {} as Record<EnvSecretKey, EnvSecretFieldState>;
  for (const key of ENV_SECRET_KEYS) {
    const resolved = resolveFieldState(key, doc.valuesMap, fallbackMap);
    const masked = maskSecret(resolved.rawValue);
    secrets[key] = {
      ...masked,
      source: resolved.source,
    };
    if (resolved.isProcessOverride) {
      warnings.push(
        `环境变量 ${key} 当前被启动进程环境（process.env）覆盖，WebUI 修改 ${targetFile} 在服务重启后仍可能被外部环境覆盖。`
      );
    }
  }

  const resolvedPlainRaw = {} as Record<
    EnvPlainKey,
    { rawValue: string; source: EnvValueSource; isProcessOverride: boolean }
  >;
  for (const key of ENV_PLAIN_KEYS) {
    const resolved = resolveFieldState(key, doc.valuesMap, fallbackMap);
    resolvedPlainRaw[key] = resolved;
    if (resolved.isProcessOverride) {
      warnings.push(
        `环境变量 ${key} 当前被启动进程环境（process.env）覆盖，WebUI 修改 ${targetFile} 在服务重启后仍可能被外部环境覆盖。`
      );
    }
  }

  const effectiveDeepseekBaseUrl =
    resolvedPlainRaw.DEEPSEEK_BASE_URL.rawValue ||
    defaultPlainValues.DEEPSEEK_BASE_URL;
  const effectiveChatModel =
    resolvedPlainRaw.DEEPSEEK_CHAT_MODEL.rawValue ||
    defaultPlainValues.DEEPSEEK_CHAT_MODEL;
  const effectiveVisionBaseUrl =
    resolvedPlainRaw.VISION_BASE_URL.rawValue || effectiveDeepseekBaseUrl;
  const effectiveVisionFallback = isOfficialDeepSeekBaseUrl(effectiveVisionBaseUrl)
    ? defaultPlainValues.DEEPSEEK_VISION_MODEL
    : effectiveChatModel;
  const effectiveDeepseekVisionModel =
    resolvedPlainRaw.DEEPSEEK_VISION_MODEL.rawValue || effectiveVisionFallback;

  const values = {} as Record<EnvPlainKey, EnvPlainFieldState>;
  for (const key of ENV_PLAIN_KEYS) {
    const item = resolvedPlainRaw[key];
    const defaultValue = defaultPlainValues[key];
    let effectiveValue = item.rawValue || defaultValue;
    if (key === "DEEPSEEK_REASONER_MODEL") {
      effectiveValue = effectiveChatModel;
    } else if (key === "VISION_BASE_URL") {
      effectiveValue = effectiveVisionBaseUrl;
    } else if (key === "VISION_MODEL") {
      effectiveValue = item.rawValue || effectiveDeepseekVisionModel;
    }
    values[key] = {
      value: item.rawValue,
      effectiveValue,
      defaultValue,
      source: item.source,
    };
  }

  const aiStatus = getAiStatus();
  const browserStatus = detectSocialBrowser();
  const activeDatabasePath = getActiveDatabasePath();
  const dbRestartRequired = isDatabaseRestartRequired();
  const restartReasons: string[] = [];
  if (dbRestartRequired) {
    restartReasons.push(
      "DATABASE_PATH 已变更，重启服务后才会切换到新的 SQLite 数据库文件。"
    );
  }

  const browserRestart = isBrowserRestartRequired();

  if (secrets.DEEPSEEK_API_KEY.isPlaceholder) {
    warnings.push(
      "DEEPSEEK_API_KEY 当前仍是示例占位值 sk-your-deepseek-api-key，请替换为真实 API Key。"
    );
  }
  if (secrets.VISION_API_KEY.isPlaceholder) {
    warnings.push(
      "VISION_API_KEY 当前仍是示例占位值 sk-your-deepseek-api-key，请替换为真实 API Key。"
    );
  }

  if (
    !secrets.VISION_API_KEY.configured &&
    !isSameOriginUrl(aiStatus.visionBaseUrl, aiStatus.deepseekBaseUrl)
  ) {
    warnings.push(
      "VISION_BASE_URL 与 DEEPSEEK_BASE_URL 不同源且未配置 VISION_API_KEY，出于安全考虑已禁止回退使用 DEEPSEEK_API_KEY。"
    );
  }

  return {
    targetFile,
    targetFileExists: exists,
    editable: isWebEnvEditEnabled(),
    accessContext: {
      isLoopbackHost: options.isLoopbackHost,
    },
    runtime: {
      platform: getRuntimePlatform(),
    },
    dataRootDir: getDataRootDir(),
    secrets,
    values,
    aiStatus,
    browserStatus,
    resolvedPaths: {
      databasePath: getDatabasePath(),
      activeDatabasePath,
      uploadDir: resolveUploadDirPath(),
      socialBrowserDataDir: resolveSocialBrowserDataDirPath(),
    },
    requiresRestart: dbRestartRequired,
    restartReasons,
    requiresBrowserRestart: browserRestart.required,
    browserRestartReasons: browserRestart.reasons,
    warnings,
    ...(options.updatedKeys ? { updatedKeys: options.updatedKeys } : {}),
  };
}

export function getEnvSettings(options: {
  isLoopbackHost: boolean;
}): EnvSettingsResponse {
  return buildSettingsSnapshot(options);
}

function validateCommonEnvText(key: string, value: string): void {
  if (CONTROL_CHAR_RE.test(value)) {
    throw new AppHttpError(
      400,
      `${key} 不能包含控制字符或换行符。`,
      "invalid_env_value"
    );
  }
  if (value.includes("'") && value.includes("`")) {
    throw new AppHttpError(
      400,
      `${key} 不能同时包含单引号 (') 和反引号 (\`)。`,
      "invalid_env_value"
    );
  }
}

function resolveCandidateStoragePath(rawValue: string, defaultValue: string): string {
  const effective = rawValue.trim() || defaultValue;
  const projectRoot = path.resolve(process.cwd());
  const abs = path.isAbsolute(effective)
    ? path.resolve(effective)
    : path.resolve(projectRoot, effective);
  return resolveRealWithExistingAncestor(abs);
}

function validateStoragePath(
  key: "DATABASE_PATH" | "UPLOAD_DIR" | "SOCIAL_BROWSER_DATA_DIR",
  rawValue: string,
  currentEffectiveRaw: string
): void {
  const trimmed = rawValue.trim();
  if (!trimmed) return;

  // Compatibility exemption: unchanged pre-existing value skips sandbox check
  if (trimmed === currentEffectiveRaw.trim()) {
    return;
  }

  if (WINDOWS_DEVICE_OR_UNC_RE.test(trimmed)) {
    throw new AppHttpError(
      400,
      `${key} 禁止使用 UNC 网络路径或 Windows 设备路径。`,
      "invalid_storage_path"
    );
  }

  const projectRoot = path.resolve(process.cwd());
  const dataRootReal = resolveRealWithExistingAncestor(getDataRootDir());
  const candidateAbs = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(projectRoot, trimmed);
  const candidateReal = resolveRealWithExistingAncestor(candidateAbs);

  if (key === "DATABASE_PATH") {
    if (!isStrictlyInsidePath(dataRootReal, candidateReal)) {
      throw new AppHttpError(
        400,
        "DATABASE_PATH 必须位于数据根目录内部。",
        "storage_path_outside_sandbox"
      );
    }
    if (!DB_EXT_RE.test(candidateReal)) {
      throw new AppHttpError(
        400,
        "DATABASE_PATH 必须以 .db、.sqlite 或 .sqlite3 结尾。",
        "invalid_database_path"
      );
    }
    try {
      if (fs.existsSync(candidateReal) && fs.statSync(candidateReal).isDirectory()) {
        throw new AppHttpError(
          400,
          "DATABASE_PATH 不能指向已存在的目录。",
          "invalid_database_path"
        );
      }
    } catch (err) {
      if (err instanceof AppHttpError) throw err;
    }
    return;
  }

  if (
    comparePathsEqual(candidateReal, dataRootReal) ||
    !isStrictlyInsidePath(dataRootReal, candidateReal)
  ) {
    throw new AppHttpError(
      400,
      `${key} 必须严格位于数据根目录的子目录内，且不能等于数据根目录本身。`,
      "storage_path_outside_sandbox"
    );
  }

  try {
    if (fs.existsSync(candidateReal) && fs.statSync(candidateReal).isFile()) {
      throw new AppHttpError(
        400,
        `${key} 不能指向已存在的普通文件。`,
        "invalid_storage_path"
      );
    }
  } catch (err) {
    if (err instanceof AppHttpError) throw err;
  }
}

export async function updateEnvSettings(
  rawBody: unknown,
  options: { isLoopbackHost: boolean }
): Promise<EnvSettingsResponse> {
  const parsed = EnvSettingsUpdateSchema.parse(rawBody);

  return withEnvWriteLock(async () => {
    const { doc } = readEnvLocalDocument();
    const fallbackMap = readFallbackEnvMap();

    const currentSecrets = {} as Record<
      EnvSecretKey,
      { rawValue: string; configured: boolean }
    >;
    for (const key of ENV_SECRET_KEYS) {
      const state = resolveFieldState(key, doc.valuesMap, fallbackMap);
      currentSecrets[key] = {
        rawValue: state.rawValue,
        configured: maskSecret(state.rawValue).configured,
      };
    }

    const currentPlain = {} as Record<EnvPlainKey, string>;
    for (const key of ENV_PLAIN_KEYS) {
      currentPlain[key] = resolveFieldState(key, doc.valuesMap, fallbackMap).rawValue;
    }

    const updates = new Map<
      EnvSettingKey,
      { action: "set"; value: string } | { action: "clear" }
    >();
    const updatedKeys: EnvSettingKey[] = [];

    // 1. Validate secret updates
    if (parsed.secrets) {
      for (const key of ENV_SECRET_KEYS) {
        const patch = parsed.secrets[key];
        if (!patch || patch.mode === "keep") continue;

        if (patch.mode === "clear") {
          updates.set(key, { action: "clear" });
          updatedKeys.push(key);
          continue;
        }

        const val = patch.value;
        if (!val) {
          throw new AppHttpError(
            400,
            `${key} 不能为空；如需清空请使用 clear 操作。`,
            "invalid_secret"
          );
        }
        if (SECRET_FORBIDDEN_RE.test(val)) {
          throw new AppHttpError(
            400,
            `${key} 不能包含空白字符或控制字符。`,
            "invalid_secret"
          );
        }
        validateCommonEnvText(key, val);
        if (val === PLACEHOLDER_DEEPSEEK_KEY) {
          throw new AppHttpError(
            400,
            `不能将示例占位符 sk-your-deepseek-api-key 保存为 ${key}。`,
            "invalid_secret"
          );
        }

        updates.set(key, { action: "set", value: val });
        updatedKeys.push(key);
      }
    }

    // 2. Validate plain value updates
    const nextPlain: Record<EnvPlainKey, string> = { ...currentPlain };
    if (parsed.values) {
      for (const key of ENV_PLAIN_KEYS) {
        const raw = parsed.values[key];
        if (raw === undefined) continue;

        const trimmed = raw === null ? "" : raw.trim();
        validateCommonEnvText(key, trimmed);

        if (
          key === "DEEPSEEK_CHAT_MODEL" ||
          key === "DEEPSEEK_REASONER_MODEL" ||
          key === "DEEPSEEK_VISION_MODEL" ||
          key === "VISION_MODEL"
        ) {
          if (trimmed && !MODEL_NAME_RE.test(trimmed)) {
            throw new AppHttpError(
              400,
              `${key} 模型名称格式不合法（仅允许字母数字开头及 . _ : / @ -，最长 128 位）。`,
              "invalid_model_name"
            );
          }
        } else if (key === "DEEPSEEK_BASE_URL" || key === "VISION_BASE_URL") {
          if (trimmed) {
            validateBaseUrl(key, trimmed);
          }
        } else if (
          key === "DATABASE_PATH" ||
          key === "UPLOAD_DIR" ||
          key === "SOCIAL_BROWSER_DATA_DIR"
        ) {
          if (trimmed) {
            validateStoragePath(key, trimmed, currentPlain[key]);
          }
        } else if (key === "SOCIAL_BROWSER_EXECUTABLE_PATH") {
          if (trimmed) {
            const check = validateBrowserExecutablePath(trimmed);
            if (!check.ok) {
              throw new AppHttpError(
                400,
                check.error,
                "invalid_browser_executable"
              );
            }
          }
        }

        nextPlain[key] = trimmed;
        updates.set(
          key,
          trimmed === "" ? { action: "clear" } : { action: "set", value: trimmed }
        );
        updatedKeys.push(key);
      }

      // Single-model unification: when saving DEEPSEEK_CHAT_MODEL without an explicit
      // non-empty DEEPSEEK_REASONER_MODEL override, clear DEEPSEEK_REASONER_MODEL so
      // legacy configs never keep calling an old reasoner model silently.
      const chatModelPassed = parsed.values.DEEPSEEK_CHAT_MODEL !== undefined;
      const reasonerPassed = parsed.values.DEEPSEEK_REASONER_MODEL;
      const reasonerExplicitlySet =
        typeof reasonerPassed === "string" && reasonerPassed.trim() !== "";
      if (chatModelPassed && !reasonerExplicitlySet) {
        nextPlain.DEEPSEEK_REASONER_MODEL = "";
        updates.set("DEEPSEEK_REASONER_MODEL", { action: "clear" });
        if (!updatedKeys.includes("DEEPSEEK_REASONER_MODEL")) {
          updatedKeys.push("DEEPSEEK_REASONER_MODEL");
        }
      }
    }

    // 3. Cross-field validation: UPLOAD_DIR vs SOCIAL_BROWSER_DATA_DIR collision check
    const defaultPlainValues = getDefaultPlainValues();
    if (
      updates.has("UPLOAD_DIR") ||
      updates.has("SOCIAL_BROWSER_DATA_DIR")
    ) {
      const uploadReal = resolveCandidateStoragePath(
        nextPlain.UPLOAD_DIR,
        defaultPlainValues.UPLOAD_DIR
      );
      const browserDataReal = resolveCandidateStoragePath(
        nextPlain.SOCIAL_BROWSER_DATA_DIR,
        defaultPlainValues.SOCIAL_BROWSER_DATA_DIR
      );
      if (
        isSameOrInsidePath(uploadReal, browserDataReal) ||
        isSameOrInsidePath(browserDataReal, uploadReal)
      ) {
        throw new AppHttpError(
          400,
          "UPLOAD_DIR 与 SOCIAL_BROWSER_DATA_DIR 不能相同或互为父子目录。",
          "storage_path_conflict"
        );
      }
    }

    // 4. Cross-field security check: prevent silent API key exfiltration on Base URL origin change
    const currentDsBaseUrl =
      currentPlain.DEEPSEEK_BASE_URL || DEFAULT_PLAIN_VALUES.DEEPSEEK_BASE_URL;
    const nextDsBaseUrl =
      nextPlain.DEEPSEEK_BASE_URL || DEFAULT_PLAIN_VALUES.DEEPSEEK_BASE_URL;
    const dsOriginChanged = !isSameOriginUrl(currentDsBaseUrl, nextDsBaseUrl);

    if (dsOriginChanged && currentSecrets.DEEPSEEK_API_KEY.configured) {
      const dsSecretPatch = parsed.secrets?.DEEPSEEK_API_KEY;
      if (!dsSecretPatch || dsSecretPatch.mode === "keep") {
        throw new AppHttpError(
          400,
          "修改 DEEPSEEK_BASE_URL 的域名/端口时，为防止密钥被发送到非预期服务器，请同时重新输入或清除 DEEPSEEK_API_KEY。",
          "api_key_required_on_base_url_change"
        );
      }
    }

    const currentVisionBaseUrl =
      currentPlain.VISION_BASE_URL || currentDsBaseUrl;
    const nextVisionBaseUrl = nextPlain.VISION_BASE_URL || nextDsBaseUrl;
    const visionOriginChanged = !isSameOriginUrl(
      currentVisionBaseUrl,
      nextVisionBaseUrl
    );

    if (visionOriginChanged && currentSecrets.VISION_API_KEY.configured) {
      const visionSecretPatch = parsed.secrets?.VISION_API_KEY;
      if (!visionSecretPatch || visionSecretPatch.mode === "keep") {
        throw new AppHttpError(
          400,
          "修改 VISION_BASE_URL 的域名/端口时，为防止密钥被发送到非预期服务器，请同时重新输入或清除 VISION_API_KEY。",
          "api_key_required_on_base_url_change"
        );
      }
    }

    // 5. Persist atomically only if there are actual updates
    if (updates.size > 0) {
      const serialized = applyUpdatesToDocument(doc, updates, fallbackMap);
      await writeFileAtomically(getEnvLocalPath(), serialized);

      // 6. Hot-update process.env ONLY after atomic write succeeds
      for (const [key, op] of updates.entries()) {
        if (op.action === "set" && op.value !== "") {
          process.env[key] = op.value;
        } else {
          delete process.env[key];
        }
      }
    }

    return buildSettingsSnapshot({
      isLoopbackHost: options.isLoopbackHost,
      updatedKeys,
    });
  });
}

const DESKTOP_MODEL_MIGRATION_KEY = "ai_model_defaults_migrated_v2";

/**
 * One-shot safe migration for Windows Desktop (`NEWMEET_DESKTOP_MODE=1`) only.
 * Never mutates Web `.env.local` on GET.
 * Skips third-party custom `DEEPSEEK_BASE_URL` completely.
 */
export async function maybeMigrateDesktopModelDefaults(): Promise<boolean> {
  if (!isDesktopMode()) {
    return false;
  }

  return withEnvWriteLock(async () => {
    const db = getDefaultDbAdapter();
    try {
      const existing = await db.get<{ value_json: string }>(
        "SELECT value_json FROM app_settings WHERE key = ?",
        [DESKTOP_MODEL_MIGRATION_KEY]
      );
      if (existing) {
        return false;
      }
    } catch {
      return false;
    }

    const { exists, doc } = readEnvLocalDocument();
    const fallbackMap = readFallbackEnvMap();
    const dsBaseUrl =
      resolveFieldState("DEEPSEEK_BASE_URL", doc.valuesMap, fallbackMap).rawValue ||
      DEFAULT_DEEPSEEK_BASE_URL;

    let migrated = false;
    let skippedCustom = false;

    if (!isOfficialDeepSeekBaseUrl(dsBaseUrl)) {
      skippedCustom = true;
    } else if (exists) {
      const chatRaw = doc.valuesMap.DEEPSEEK_CHAT_MODEL?.trim() || "";
      const reasonerRaw = doc.valuesMap.DEEPSEEK_REASONER_MODEL?.trim() || "";
      const updates = new Map<
        EnvSettingKey,
        { action: "set"; value: string } | { action: "clear" }
      >();

      if (chatRaw && LEGACY_DEEPSEEK_MODELS.has(chatRaw)) {
        updates.set("DEEPSEEK_CHAT_MODEL", { action: "clear" });
      }
      if (reasonerRaw) {
        updates.set("DEEPSEEK_REASONER_MODEL", { action: "clear" });
      }

      if (updates.size > 0) {
        const serialized = applyUpdatesToDocument(doc, updates, fallbackMap);
        await writeFileAtomically(getEnvLocalPath(), serialized);
        for (const key of updates.keys()) {
          delete process.env[key];
        }
        migrated = true;
      }
    }

    try {
      await db.run(
        `INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        [
          DESKTOP_MODEL_MIGRATION_KEY,
          JSON.stringify({
            migratedAt: Date.now(),
            migrated,
            skippedCustom,
          }),
          Date.now(),
        ]
      );
    } catch {
      // Ignore marker persistence errors
    }

    return migrated;
  });
}

/**
 * Clears ONLY the 8 AI whitelisted env variables from `.env.local` / `config.env`
 * while preserving unrelated env variables and comments. Never creates a new file
 * when the env file does not exist.
 */
export async function clearAiEnvSettings(): Promise<{
  cleared: boolean;
  warnings: string[];
}> {
  return withEnvWriteLock(async () => {
    const warnings: string[] = [];
    const { filePath, targetFile } = getEnvTargetInfo();
    const { exists, doc } = readEnvLocalDocument();
    const fallbackMap = readFallbackEnvMap();

    const hadProcessOverrides: string[] = [];
    for (const key of AI_ENV_KEYS) {
      const resolved = resolveFieldState(key, doc.valuesMap, fallbackMap);
      if (resolved.isProcessOverride) {
        hadProcessOverrides.push(key);
      }
    }

    if (exists) {
      const updates = new Map<
        EnvSettingKey,
        { action: "set"; value: string } | { action: "clear" }
      >();
      for (const key of AI_ENV_KEYS) {
        updates.set(key, { action: "clear" });
      }
      const serialized = applyUpdatesToDocument(doc, updates, fallbackMap);
      await writeFileAtomically(filePath, serialized);
    }

    for (const key of AI_ENV_KEYS) {
      delete process.env[key];
    }

    if (hadProcessOverrides.length > 0) {
      warnings.push(
        `以下环境变量来自外部启动环境，已从当前运行进程移除，若重启后仍存在请检查启动配置：${hadProcessOverrides.join("、")}。`
      );
    }
    if (!exists && hadProcessOverrides.length === 0) {
      // File did not exist; we did not create one.
      return { cleared: true, warnings };
    }
    if (Object.keys(fallbackMap).some((k) => (AI_ENV_KEYS as readonly string[]).includes(k))) {
      warnings.push(
        `已清除 ${targetFile} 中的 AI 配置，如项目根目录 .env 仍含相关变量，请手动核对。`
      );
    }

    return { cleared: true, warnings };
  });
}
