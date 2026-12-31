import "@/db/node-bootstrap";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BrowserContext, CDPSession, Frame, Page, Route } from "playwright-core";
import {
  getDataRootDir,
  getSocialBrowserDataDir,
  resolveSocialBrowserDataDirPath,
  resolveUploadDirPath,
} from "@/db";
import {
  createSocialSnapshot,
  getSocialMediaAnalysisSettings,
  getUiPreferences,
} from "@/db/repositories";
import { validateBrowserExecutablePath } from "@/lib/env-config";
import { AppHttpError } from "@/lib/http";
import {
  assertSafeSubdirInsideDataRoot,
  removeDirectoryTreeSafe,
} from "@/lib/safe-fs";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  SocialBrowserRuntimeStatus,
  SocialBusyJobSummary,
  SocialCollectJobState,
  SocialCollectLogEntry,
  SocialCollectOwnerType,
  SocialCollectPhase,
  SocialCollectWaitReason,
  SocialPlatform,
  SocialProfileCollection,
  SocialSectionKey,
  SocialSectionStatus,
} from "@/types/domain";
import {
  defaultSocialLoginHints,
  detectPlatformLoginFromCookies,
  loadSocialLoginHints,
  saveSocialLoginHints,
  SOCIAL_LOGIN_ENTRY_URLS,
  SOCIAL_LOGIN_PLATFORMS,
  SOCIAL_PLATFORM_COOKIE_DOMAIN_REGEX,
  SOCIAL_PLATFORM_COOKIE_URLS,
  type SocialPlatformSessionInfo,
  type SocialSessionLoginResponse,
  type SocialSessionsStatusResponse,
} from "./session-hints";
import { getSocialAdapter } from "./adapters";
import { CollectAbortedError, DEFAULT_MAX_ITEMS_PER_SECTION } from "./adapters/common";
import {
  createInitialAdapterStore,
  type EphemeralItemMedia,
  type SocialAdapterContext,
  type SocialPlatformAdapter,
  type SocialWaitForUserResult,
} from "./adapters/types";
import { captureSelectedSocialMedia } from "./media-capture";
import { selectSocialItemsForDeepDive } from "./media-selector";
import { extractDouyinSecUid } from "./parsers/douyin";
import {
  detectSinglePostHint,
  isAllowedPlatformUrl,
  normalizePlatformProfileUrl,
  SOCIAL_PLATFORM_META,
} from "./url-client";
import { resolveAndNormalizeSocialUrl } from "./url-server";

const IDLE_CLOSE_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
const MAX_LOGS_PER_JOB = 120;
const MAX_STORED_JOBS = 20;
const RUNNING_STATUSES = new Set([
  "launching",
  "navigating",
  "waiting_for_user",
  "collecting",
]);

const ESCALATE_LOCK_RETRY_DELAYS_MS = [250, 500, 1000, 1500];
const DEESCALATE_LOCK_RETRY_DELAYS_MS = [300, 600, 1000, 1500, 2000];
const COMPACT_VISIBLE_WINDOW_ARGS = ["--app=about:blank", "--window-size=1080,760"];
const NORMAL_VISIBLE_WINDOW_ARGS = ["--window-size=1180,820"];

type BrowserTransitionMode = "none" | "to_visible" | "to_headless";

type SocialWaitForUserActionInternal =
  | {
      action: "resume";
      trigger: "user_resume" | "window_closed";
      deescalated: boolean;
    }
  | {
      action: "finish_early";
      trigger: "finish_early";
      deescalated: boolean;
    }
  | {
      action: "capture_current";
      trigger: "capture_current";
      deescalated: false;
    }
  | {
      action: "cancel";
      trigger: "cancel";
      deescalated: false;
    };

const CANCEL_WAIT_RESULT: SocialWaitForUserActionInternal = {
  action: "cancel",
  trigger: "cancel",
  deescalated: false,
};

interface InternalSocialCollectJob {
  state: SocialCollectJobState;
  abortController: AbortController;
  finishEarlyController: AbortController;
  deepDiveAbortController?: AbortController;
  waitResolver: ((result: SocialWaitForUserActionInternal) => void) | null;
  adapter: SocialPlatformAdapter | null;
  adapterCtx: SocialAdapterContext | null;
  detachAdapter: (() => void) | null;
  detachGuard: (() => Promise<void>) | null;
  detachPopupListener: (() => void) | null;
  detachListeners: (() => void) | null;
  forceVisible: boolean;
  isDebugMode: boolean;
  cancelRequested: boolean;
  captureRequested: boolean;
  finishEarlyRequested: boolean;
  skipDeepDiveRequested: boolean;
  lastVisitedProfileUrl: string | null;
  initialResolvedUrl: string | null;
  detectedSelfSecUid: string | null;
  allowExplicitSelfTarget: boolean;
  disallowedHostError: string | null;
}

interface CollectorGlobalState {
  context: BrowserContext | null;
  page: Page | null;
  headless: boolean;
  transitioning: BrowserTransitionMode;
  transitionPromise: Promise<void> | null;
  sessionOpPromise: Promise<unknown> | null;
  executablePath: string | null;
  dataDir: string | null;
  activeJobId: string | null;
  jobs: Record<string, InternalSocialCollectJob>;
  jobOrder: string[];
  idleTimer: NodeJS.Timeout | null;
  hooksRegistered: boolean;
  closing: boolean;
  closingPromise: Promise<boolean> | null;
  contextCloseListeners: WeakMap<BrowserContext, () => void>;
  pageCloseListeners: WeakMap<Page, () => void>;
  loginSessionPlatform: SocialPlatform | null;
  loginGuardDetach: (() => Promise<void>) | null;
  loginNavThrottleTimer: NodeJS.Timeout | null;
  lastLoginHintProbeAt: number;
  cachedLoginHints: Record<SocialPlatform, SocialPlatformSessionInfo> | null;
}

declare global {
  var __newMeetSocialCollector: CollectorGlobalState | undefined;
}

function getCollectorState(): CollectorGlobalState {
  if (!globalThis.__newMeetSocialCollector) {
    globalThis.__newMeetSocialCollector = {
      context: null,
      page: null,
      headless: true,
      transitioning: "none",
      transitionPromise: null,
      sessionOpPromise: null,
      executablePath: null,
      dataDir: null,
      activeJobId: null,
      jobs: {},
      jobOrder: [],
      idleTimer: null,
      hooksRegistered: false,
      closing: false,
      closingPromise: null,
      contextCloseListeners: new WeakMap(),
      pageCloseListeners: new WeakMap(),
      loginSessionPlatform: null,
      loginGuardDetach: null,
      loginNavThrottleTimer: null,
      lastLoginHintProbeAt: 0,
      cachedLoginHints: null,
    };
  } else {
    const s = globalThis.__newMeetSocialCollector;
    if (s.closingPromise === undefined) s.closingPromise = null;
    if (s.dataDir === undefined) s.dataDir = null;
    if (s.headless === undefined) s.headless = true;
    if (s.transitioning === undefined) s.transitioning = "none";
    if (s.transitionPromise === undefined) s.transitionPromise = null;
    if (s.sessionOpPromise === undefined) s.sessionOpPromise = null;
    if (!s.contextCloseListeners) s.contextCloseListeners = new WeakMap();
    if (!s.pageCloseListeners) s.pageCloseListeners = new WeakMap();
    if (s.loginSessionPlatform === undefined) s.loginSessionPlatform = null;
    if (s.loginGuardDetach === undefined) s.loginGuardDetach = null;
    if (s.loginNavThrottleTimer === undefined) s.loginNavThrottleTimer = null;
    if (s.lastLoginHintProbeAt === undefined) s.lastLoginHintProbeAt = 0;
    if (s.cachedLoginHints === undefined) s.cachedLoginHints = null;
  }
  return globalThis.__newMeetSocialCollector;
}

function cloneJobState(state: SocialCollectJobState): SocialCollectJobState {
  return {
    ...state,
    requestedSections: { ...state.requestedSections },
    sectionProgress: {
      posts: { ...state.sectionProgress.posts },
      recommends: { ...state.sectionProgress.recommends },
      likes: { ...state.sectionProgress.likes },
      favorites: { ...state.sectionProgress.favorites },
    },
    logs: state.logs.slice(-60).map((l) => ({ ...l })),
    ...(state.mediaCaptureProgress
      ? { mediaCaptureProgress: { ...state.mediaCaptureProgress } }
      : {}),
    ...(state.snapshotMeta
      ? {
          snapshotMeta: {
            ...state.snapshotMeta,
            sectionCounts: { ...state.snapshotMeta.sectionCounts },
          },
        }
      : {}),
  };
}

function appendJobLog(
  job: InternalSocialCollectJob,
  level: SocialCollectLogEntry["level"],
  text: string
): void {
  job.state.logs.push({ ts: Date.now(), level, text });
  if (job.state.logs.length > MAX_LOGS_PER_JOB) {
    job.state.logs.splice(0, job.state.logs.length - MAX_LOGS_PER_JOB);
  }
  job.state.updatedAt = Date.now();
}

function parseVersionNumber(dirName: string): number {
  const m = dirName.match(/(\d+)$/);
  return m ? Number(m[1]) : 0;
}

function getWindowsLocalAppData(): string {
  const envKey = "LOCALAPPDATA";
  return (
    process.env[envKey] ||
    path.join(os.homedir(), ["AppData", "Local"].join(path.sep))
  );
}

function readPlaywrightCacheEntries(cacheRoot: string): fs.Dirent[] {
  // Keep runtime browser-cache probing opaque to Next.js/@vercel/nft static file tracing
  // so standalone builds never glob the host OS AppData/Library directories.
  const fsMod = fs;
  if (!fsMod.existsSync(cacheRoot)) return [];
  return fsMod.readdirSync(cacheRoot, { withFileTypes: true });
}

function findPlaywrightChromiumCandidates(): string[] {
  const candidates: string[] = [];
  const platform = process.platform;
  let cacheRoot = "";
  let subPaths: string[] = [];

  if (platform === "win32") {
    const localAppData = getWindowsLocalAppData();
    cacheRoot = path.join(localAppData, "ms-playwright");
    subPaths = [
      path.join("chrome-win64", "chrome.exe"),
      path.join("chrome-win", "chrome.exe"),
    ];
  } else if (platform === "darwin") {
    cacheRoot = path.join(os.homedir(), "Library", "Caches", "ms-playwright");
    subPaths = [
      path.join(
        "chrome-mac-arm64",
        "Google Chrome for Testing.app",
        "Contents",
        "MacOS",
        "Google Chrome for Testing"
      ),
      path.join(
        "chrome-mac-x64",
        "Google Chrome for Testing.app",
        "Contents",
        "MacOS",
        "Google Chrome for Testing"
      ),
      path.join("chrome-mac-arm64", "Chromium.app", "Contents", "MacOS", "Chromium"),
      path.join("chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
    ];
  } else {
    cacheRoot = path.join(
      process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"),
      "ms-playwright"
    );
    subPaths = [
      path.join("chrome-linux64", "chrome"),
      path.join("chrome-linux", "chrome"),
    ];
  }

  try {
    const entries = readPlaywrightCacheEntries(cacheRoot)
      .filter((d) => d.isDirectory() && d.name.startsWith("chromium-"))
      .map((d) => d.name)
      .sort((a, b) => parseVersionNumber(b) - parseVersionNumber(a));

    for (const dir of entries) {
      for (const sub of subPaths) {
        candidates.push(path.join(cacheRoot, dir, sub));
      }
    }
  } catch {
    // Ignore permission or missing directory errors
  }
  return candidates;
}

function getSystemBrowserCandidates(): Array<{
  source: "chrome" | "edge" | "chromium";
  name: string;
  paths: string[];
}> {
  if (process.platform === "win32") {
    const pf = process.env.ProgramFiles || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const localAppData = getWindowsLocalAppData();
    return [
      {
        source: "chrome",
        name: "Google Chrome",
        paths: [
          path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
          path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
          path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
        ],
      },
      {
        source: "edge",
        name: "Microsoft Edge",
        paths: [
          path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
          path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
        ],
      },
    ];
  }

  if (process.platform === "darwin") {
    const appDirs = ["/Applications", path.join(os.homedir(), "Applications")];
    const macBrowsers: Array<{
      source: "chrome" | "edge" | "chromium";
      name: string;
      relPath: string;
    }> = [
      {
        source: "chrome",
        name: "Google Chrome",
        relPath: "Google Chrome.app/Contents/MacOS/Google Chrome",
      },
      {
        source: "edge",
        name: "Microsoft Edge",
        relPath: "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      },
      {
        source: "chromium",
        name: "Brave Browser",
        relPath: "Brave Browser.app/Contents/MacOS/Brave Browser",
      },
      {
        source: "chromium",
        name: "Chromium",
        relPath: "Chromium.app/Contents/MacOS/Chromium",
      },
      {
        source: "chromium",
        name: "Arc",
        relPath: "Arc.app/Contents/MacOS/Arc",
      },
      {
        source: "chromium",
        name: "Vivaldi",
        relPath: "Vivaldi.app/Contents/MacOS/Vivaldi",
      },
      {
        source: "chromium",
        name: "Opera",
        relPath: "Opera.app/Contents/MacOS/Opera",
      },
      {
        source: "chrome",
        name: "Google Chrome Canary",
        relPath: "Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
      },
    ];
    return macBrowsers.map((b) => ({
      source: b.source,
      name: b.name,
      paths: appDirs.map((dir) => path.join(dir, b.relPath)),
    }));
  }

  return [
    {
      source: "chrome",
      name: "Google Chrome",
      paths: [
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
      ],
    },
    {
      source: "edge",
      name: "Microsoft Edge",
      paths: ["/usr/bin/microsoft-edge", "/usr/bin/microsoft-edge-stable"],
    },
  ];
}

function normalizeBrowserPathForCompare(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function isBrowserRestartRequired(): {
  required: boolean;
  reasons: string[];
} {
  const state = getCollectorState();
  if (!state.context) {
    return { required: false, reasons: [] };
  }

  const reasons: string[] = [];
  const configuredDataDir = resolveSocialBrowserDataDirPath();
  if (
    state.dataDir &&
    normalizeBrowserPathForCompare(state.dataDir) !==
      normalizeBrowserPathForCompare(configuredDataDir)
  ) {
    reasons.push(
      "SOCIAL_BROWSER_DATA_DIR 已变更，关闭并重新打开采集浏览器后才会使用新登录目录。"
    );
  }

  const detected = detectSocialBrowser();
  if (!detected.available) {
    reasons.push(
      "当前浏览器可执行文件配置不可用或已失效，关闭浏览器后请重新检查配置。"
    );
  } else if (
    state.executablePath &&
    detected.executablePath &&
    normalizeBrowserPathForCompare(state.executablePath) !==
      normalizeBrowserPathForCompare(detected.executablePath)
  ) {
    reasons.push(
      "SOCIAL_BROWSER_EXECUTABLE_PATH 已变更，关闭并重新打开采集浏览器后才会切换。"
    );
  }

  return {
    required: reasons.length > 0,
    reasons,
  };
}

export function detectSocialBrowser(): SocialBrowserRuntimeStatus {
  const state = getCollectorState();
  const dataDir = resolveSocialBrowserDataDirPath();
  const browserRunning = Boolean(state.context);
  const windowVisible = Boolean(state.context && !state.headless);
  const windowOpen = windowVisible;
  const mode: "headless" | "visible" | undefined = state.context
    ? state.headless
      ? "headless"
      : "visible"
    : undefined;
  const runtimeFields = {
    browserRunning,
    windowVisible,
    windowOpen,
    ...(mode ? { mode } : {}),
  };

  const envPath = process.env.SOCIAL_BROWSER_EXECUTABLE_PATH?.trim();
  if (envPath) {
    const validated = validateBrowserExecutablePath(envPath);
    if (validated.ok) {
      return {
        available: true,
        browserName: path.basename(validated.realPath),
        executablePath: validated.realPath,
        source: "env",
        dataDir,
        ...runtimeFields,
      };
    }
    return {
      available: false,
      dataDir,
      ...runtimeFields,
      hint: validated.error,
    };
  }

  for (const group of getSystemBrowserCandidates()) {
    for (const p of group.paths) {
      try {
        if (fs.existsSync(p)) {
          const validated = validateBrowserExecutablePath(p);
          if (validated.ok) {
            return {
              available: true,
              browserName: group.name,
              executablePath: validated.realPath,
              source: group.source,
              dataDir,
              ...runtimeFields,
            };
          }
        }
      } catch {
        // Ignore fs errors
      }
    }
  }

  for (const p of findPlaywrightChromiumCandidates()) {
    try {
      if (fs.existsSync(p)) {
        const validated = validateBrowserExecutablePath(p);
        if (validated.ok) {
          return {
            available: true,
            browserName: "Playwright Chromium",
            executablePath: validated.realPath,
            source: "playwright",
            dataDir,
            ...runtimeFields,
          };
        }
      }
    } catch {
      // Ignore fs errors
    }
  }

  return {
    available: false,
    dataDir,
    ...runtimeFields,
    hint: "未在本机探测到 Chrome / Edge / Playwright Chromium。请安装 Chrome 或 Edge，或在 .env.local 设置 SOCIAL_BROWSER_EXECUTABLE_PATH。",
  };
}

function clearIdleTimer(): void {
  const state = getCollectorState();
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
}

function scheduleIdleClose(): void {
  clearIdleTimer();
  const state = getCollectorState();
  if (!state.context) return;
  const timer = setTimeout(() => {
    const s = getCollectorState();
    if (!s.activeJobId && s.context) {
      void closeSocialBrowser().catch(() => {});
    }
  }, IDLE_CLOSE_TIMEOUT_MS);
  if (typeof timer.unref === "function") {
    timer.unref();
  }
  state.idleTimer = timer;
}

function registerProcessHooksOnce(): void {
  const state = getCollectorState();
  if (state.hooksRegistered) return;
  state.hooksRegistered = true;

  const cleanup = () => {
    const s = getCollectorState();
    if (s.idleTimer) {
      clearTimeout(s.idleTimer);
      s.idleTimer = null;
    }
    const ctx = s.context;
    s.context = null;
    s.page = null;
    s.executablePath = null;
    s.dataDir = null;
    if (ctx) {
      void ctx.close().catch(() => {});
    }
  };

  process.once("SIGINT", cleanup);
  process.once("SIGTERM", cleanup);
}

function isProfileLockError(
  err: unknown,
  options?: { allowTargetClosed?: boolean }
): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (
    msg.includes("singleton") ||
    msg.includes("processsingleton") ||
    msg.includes("user data directory is already in use") ||
    msg.includes("profile appears to be in use") ||
    msg.includes("opening in existing browser session") ||
    msg.includes("ebusy") ||
    msg.includes("eperm") ||
    msg.includes("lock file")
  ) {
    return true;
  }
  if (
    options?.allowTargetClosed &&
    msg.includes("target page, context or browser has been closed")
  ) {
    return true;
  }
  return false;
}

class CaptureCurrentSignal extends Error {
  constructor() {
    super("capture_current");
    this.name = "CaptureCurrentSignal";
  }
}

function wakeWaiter(
  job: InternalSocialCollectJob,
  result: SocialWaitForUserActionInternal | "cancel"
): void {
  if (job.waitResolver) {
    const resolver = job.waitResolver;
    job.waitResolver = null;
    resolver(result === "cancel" ? CANCEL_WAIT_RESULT : result);
  }
}

function isLoginOrVerifyUrl(url: string): boolean {
  return /login|passport\.weibo|login\.sina|verifycenter|captcha|baxia|sec\.douyin/i.test(
    url
  );
}

function isWeiboHomepageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/" || parsed.pathname === "";
  } catch {
    return false;
  }
}

function isForbiddenDouyinSelfUrl(
  url: string,
  ownerType: SocialCollectOwnerType
): boolean {
  return ownerType !== "self" && /\/user\/self(?:\/|\?|#|$)/i.test(url);
}

function isForbiddenDouyinSelfUrlForJob(
  url: string,
  job?: InternalSocialCollectJob
): boolean {
  if (!job) return false;
  if (job.state.platform !== "douyin") return false;
  if (job.state.ownerType === "contact") {
    if (/\/user\/self(?:\/|\?|#|$)/i.test(url)) return true;
    if (job.detectedSelfSecUid && !job.allowExplicitSelfTarget) {
      const secUid = extractDouyinSecUid(url);
      if (secUid && secUid === job.detectedSelfSecUid) {
        return true;
      }
    }
    return false;
  }
  const pinnedSecUid =
    (job.initialResolvedUrl ? extractDouyinSecUid(job.initialResolvedUrl) : null) ||
    (job.adapterCtx?.resolvedUrl ? extractDouyinSecUid(job.adapterCtx.resolvedUrl) : null);
  const allowSelfForJob = pinnedSecUid
    ? Boolean(job.detectedSelfSecUid && pinnedSecUid === job.detectedSelfSecUid)
    : job.allowExplicitSelfTarget;
  if (pinnedSecUid && !allowSelfForJob) {
    if (/\/user\/self(?:\/|\?|#|$)/i.test(url)) return true;
  }
  if (job.detectedSelfSecUid && !allowSelfForJob) {
    if (/\/user\/self(?:\/|\?|#|$)/i.test(url)) return true;
    const secUid = extractDouyinSecUid(url);
    if (secUid && secUid === job.detectedSelfSecUid) {
      return true;
    }
  }
  return false;
}

function isValidDiscoveredProfileUrl(
  url: string,
  platform: SocialCollectJobState["platform"],
  ownerType: SocialCollectOwnerType,
  job?: InternalSocialCollectJob
): boolean {
  if (!url || !isAllowedPlatformUrl(url, platform)) return false;
  if (isLoginOrVerifyUrl(url)) return false;
  if (detectSinglePostHint(url, platform)) return false;
  if (platform === "douyin") {
    if (isForbiddenDouyinSelfUrl(url, ownerType)) return false;
    if (isForbiddenDouyinSelfUrlForJob(url, job)) return false;
    try {
      const p = new URL(url).pathname;
      return /^\/user\/[^/]+/i.test(p);
    } catch {
      return false;
    }
  }
  if (platform === "xiaohongshu") {
    try {
      const p = new URL(url).pathname;
      return /^\/user\/profile\/[a-f0-9]+/i.test(p);
    } catch {
      return false;
    }
  }
  // weibo
  if (isWeiboHomepageUrl(url)) return false;
  try {
    const p = new URL(url).pathname.toLowerCase();
    if (
      /^\/(?:mygroups|hot|tv|newlogin|login|visitor|search|fav|like|at|comment|chat|message)(?:\/|$)/i.test(
        p
      )
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isSafeDeescalateUrl(
  url: string | undefined | null,
  platform: SocialCollectJobState["platform"],
  ownerType: SocialCollectOwnerType,
  job?: InternalSocialCollectJob
): url is string {
  if (!url || !isAllowedPlatformUrl(url, platform)) return false;
  if (isLoginOrVerifyUrl(url)) return false;
  if (platform === "weibo" && isWeiboHomepageUrl(url)) return false;
  if (platform === "douyin") {
    if (isForbiddenDouyinSelfUrl(url, ownerType)) return false;
    if (isForbiddenDouyinSelfUrlForJob(url, job)) return false;
  }
  return true;
}

interface UserAgentBrandVersion {
  brand: string;
  version: string;
}

interface HeadlessDesktopUaOverride {
  userAgent: string;
  platform?: string;
  userAgentMetadata?: {
    brands?: UserAgentBrandVersion[];
    fullVersionList?: UserAgentBrandVersion[];
    platform: string;
    platformVersion: string;
    architecture: string;
    model: string;
    mobile: boolean;
    bitness?: string;
    wow64?: boolean;
  };
}

const pageCdpSessions = new WeakMap<Page, CDPSession>();
const pageUaOverridePromises = new WeakMap<Page, Promise<void>>();
const contextUaListeners = new WeakMap<BrowserContext, (page: Page) => void>();
const contextUaOverrides = new WeakMap<BrowserContext, HeadlessDesktopUaOverride>();

function applyHeadlessDesktopUaToPage(
  context: BrowserContext,
  page: Page,
  overridePayload: HeadlessDesktopUaOverride
): Promise<void> {
  if (page.isClosed() || pageCdpSessions.has(page)) {
    return Promise.resolve();
  }
  const inFlight = pageUaOverridePromises.get(page);
  if (inFlight) {
    return inFlight;
  }
  let task: Promise<void> | undefined;
  task = (async () => {
    try {
      const cdp = await context.newCDPSession(page);
      if (page.isClosed()) {
        void cdp.detach().catch(() => {});
        return;
      }
      await cdp.send("Emulation.setUserAgentOverride", overridePayload);
      if (page.isClosed()) {
        void cdp.detach().catch(() => {});
        return;
      }
      pageCdpSessions.set(page, cdp);
      page.once("close", () => {
        pageCdpSessions.delete(page);
        void cdp.detach().catch(() => {});
      });
    } catch {
      const stale = pageCdpSessions.get(page);
      if (stale) {
        pageCdpSessions.delete(page);
        void stale.detach().catch(() => {});
      }
    } finally {
      if (task && pageUaOverridePromises.get(page) === task) {
        pageUaOverridePromises.delete(page);
      }
    }
  })();
  pageUaOverridePromises.set(page, task);
  return task;
}

async function sanitizeHeadlessDesktopUa(context: BrowserContext): Promise<void> {
  const PROBE_URL = "https://localhost/__seecue_ua_probe__";
  const initialPages = context.pages();
  let probePage: Page | null = null;
  let createdTempPage = false;

  try {
    // Navigate a dedicated probe page to a fulfilled HTTPS localhost URL so
    // window.isSecureContext is true and Chromium populates real
    // navigator.userAgentData / high-entropy Client Hints with zero network traffic.
    probePage = await context.newPage();
    createdTempPage = initialPages.length > 0;

    const handleProbeRoute = (route: Route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><title>probe</title>",
      });
    await probePage.route(PROBE_URL, handleProbeRoute);
    try {
      await probePage.goto(PROBE_URL, { waitUntil: "domcontentloaded", timeout: 5000 });
    } catch {
      // Fallback to evaluating on current page if route navigation is blocked
    } finally {
      await probePage.unroute(PROBE_URL, handleProbeRoute).catch(() => {});
    }

    if (probePage.isClosed()) return;

    const probed = await probePage.evaluate(async () => {
      const nav = navigator as Navigator & {
        userAgentData?: {
          brands?: Array<{ brand: string; version: string }>;
          mobile?: boolean;
          platform?: string;
          getHighEntropyValues?: (
            hints: string[]
          ) => Promise<{
            fullVersionList?: Array<{ brand: string; version: string }>;
            platformVersion?: string;
            architecture?: string;
            bitness?: string;
            model?: string;
            wow64?: boolean;
          }>;
        };
      };
      const userAgent = nav.userAgent || "";
      const platform = nav.platform || "";
      let uaData: {
        brands: Array<{ brand: string; version: string }>;
        mobile: boolean;
        platform: string;
        fullVersionList?: Array<{ brand: string; version: string }>;
        platformVersion?: string;
        architecture?: string;
        bitness?: string;
        model?: string;
        wow64?: boolean;
      } | null = null;

      if (nav.userAgentData) {
        uaData = {
          brands: Array.isArray(nav.userAgentData.brands)
            ? nav.userAgentData.brands.map((b) => ({
                brand: String(b.brand || ""),
                version: String(b.version || ""),
              }))
            : [],
          mobile: Boolean(nav.userAgentData.mobile),
          platform: String(nav.userAgentData.platform || ""),
        };
        if (typeof nav.userAgentData.getHighEntropyValues === "function") {
          try {
            const high = await nav.userAgentData.getHighEntropyValues([
              "fullVersionList",
              "platformVersion",
              "architecture",
              "bitness",
              "model",
              "wow64",
            ]);
            if (Array.isArray(high.fullVersionList)) {
              uaData.fullVersionList = high.fullVersionList.map((b) => ({
                brand: String(b.brand || ""),
                version: String(b.version || ""),
              }));
            }
            if (typeof high.platformVersion === "string") {
              uaData.platformVersion = high.platformVersion;
            }
            if (typeof high.architecture === "string") {
              uaData.architecture = high.architecture;
            }
            if (typeof high.bitness === "string") {
              uaData.bitness = high.bitness;
            }
            if (typeof high.model === "string") {
              uaData.model = high.model;
            }
            if (typeof high.wow64 === "boolean") {
              uaData.wow64 = high.wow64;
            }
          } catch {
            // Ignore high-entropy read failure on non-standard Chromium builds
          }
        }
      }
      return { userAgent, platform, uaData };
    });

    if (createdTempPage && probePage && !probePage.isClosed()) {
      await probePage.close().catch(() => {});
      probePage = null;
    } else if (probePage && !probePage.isClosed()) {
      await probePage.goto("about:blank").catch(() => {});
    }

    const hasHeadlessUa = /HeadlessChrome/i.test(probed.userAgent);
    const hasHeadlessBrand =
      Boolean(probed.uaData?.brands.some((b) => /HeadlessChrome/i.test(b.brand))) ||
      Boolean(
        probed.uaData?.fullVersionList?.some((b) => /HeadlessChrome/i.test(b.brand))
      );

    if (
      (!hasHeadlessUa && !hasHeadlessBrand) ||
      /\bMobile\b/i.test(probed.userAgent) ||
      probed.uaData?.mobile
    ) {
      return;
    }

    const cleanUserAgent = probed.userAgent.replace(/HeadlessChrome\//g, "Chrome/");
    const overridePayload: HeadlessDesktopUaOverride = {
      userAgent: cleanUserAgent,
      ...(probed.platform ? { platform: probed.platform } : {}),
    };

    if (probed.uaData && probed.uaData.brands.length > 0) {
      const replaceBrand = (list: UserAgentBrandVersion[]): UserAgentBrandVersion[] =>
        list.map((b) => ({
          brand: /HeadlessChrome/i.test(b.brand) ? "Google Chrome" : b.brand,
          version: b.version,
        }));
      const fullVersionList = probed.uaData.fullVersionList
        ? replaceBrand(probed.uaData.fullVersionList)
        : undefined;
      overridePayload.userAgentMetadata = {
        brands: replaceBrand(probed.uaData.brands),
        ...(fullVersionList ? { fullVersionList } : {}),
        platform: probed.uaData.platform,
        platformVersion: probed.uaData.platformVersion ?? "",
        architecture: probed.uaData.architecture ?? "",
        model: "",
        mobile: false,
        ...(probed.uaData.bitness !== undefined
          ? { bitness: probed.uaData.bitness }
          : {}),
        ...(probed.uaData.wow64 !== undefined
          ? { wow64: probed.uaData.wow64 }
          : {}),
      };
    }

    contextUaOverrides.set(context, overridePayload);

    for (const existingPage of context.pages()) {
      await applyHeadlessDesktopUaToPage(context, existingPage, overridePayload);
    }

    if (!contextUaListeners.has(context)) {
      const onNewPage = (newPage: Page) => {
        void applyHeadlessDesktopUaToPage(context, newPage, overridePayload).catch(
          () => {}
        );
      };
      context.on("page", onNewPage);
      contextUaListeners.set(context, onNewPage);
    }
  } catch {
    // Non-fatal: keep default browser UA if CDP override fails
  } finally {
    if (createdTempPage && probePage && !probePage.isClosed()) {
      await probePage.close().catch(() => {});
    }
  }
}

function resolveDeescalateTargetUrl(job: InternalSocialCollectJob): string {
  const { platform, ownerType, waitReason } = job.state;
  if (waitReason === "single_post") {
    const profileCandidate = [
      job.lastVisitedProfileUrl,
      job.state.currentUrl,
    ].find((url): url is string =>
      Boolean(url && isValidDiscoveredProfileUrl(url, platform, ownerType, job))
    );
    if (profileCandidate) {
      const normalized = normalizePlatformProfileUrl(profileCandidate, platform);
      job.state.resolvedUrl = normalized;
      if (job.adapterCtx) {
        job.adapterCtx.resolvedUrl = normalized;
      }
      return normalized;
    }
  }

  const orderedCandidates = [
    job.state.resolvedUrl,
    job.initialResolvedUrl,
    job.lastVisitedProfileUrl,
    job.state.currentUrl,
    job.state.inputUrl,
  ];
  const safe = orderedCandidates.find((url) =>
    isSafeDeescalateUrl(url, platform, ownerType, job)
  );
  if (safe) return normalizePlatformProfileUrl(safe, platform);

  if (
    job.initialResolvedUrl &&
    isAllowedPlatformUrl(job.initialResolvedUrl, platform) &&
    !isForbiddenDouyinSelfUrlForJob(job.initialResolvedUrl, job)
  ) {
    return normalizePlatformProfileUrl(job.initialResolvedUrl, platform);
  }
  if (
    job.state.resolvedUrl &&
    isAllowedPlatformUrl(job.state.resolvedUrl, platform) &&
    !isForbiddenDouyinSelfUrlForJob(job.state.resolvedUrl, job)
  ) {
    return normalizePlatformProfileUrl(job.state.resolvedUrl, platform);
  }
  return normalizePlatformProfileUrl(job.state.inputUrl, platform);
}

function isCompactAppWindowSupported(
  browserStatus: SocialBrowserRuntimeStatus
): boolean {
  if (
    browserStatus.source === "chrome" ||
    browserStatus.source === "edge" ||
    browserStatus.source === "playwright"
  ) {
    return true;
  }
  const target = browserStatus.executablePath
    ? path.basename(browserStatus.executablePath)
    : browserStatus.browserName || "";
  return /chrome|msedge|chromium|brave/i.test(target);
}

function finalizeActiveJobIfMatches(jobId: string): void {
  const state = getCollectorState();
  if (state.activeJobId === jobId) {
    state.activeJobId = null;
    scheduleIdleClose();
  }
}

function pruneOldJobs(): void {
  const state = getCollectorState();
  while (state.jobOrder.length > MAX_STORED_JOBS) {
    const oldestId = state.jobOrder.shift();
    if (oldestId && oldestId !== state.activeJobId) {
      delete state.jobs[oldestId];
    }
  }
}

function finalizeJobOnClose(
  job: InternalSocialCollectJob,
  closingByUs: boolean
): void {
  if (!RUNNING_STATUSES.has(job.state.status)) return;
  job.abortController.abort("window_closed");
  job.deepDiveAbortController?.abort("window_closed");
  wakeWaiter(job, "cancel");
  try {
    job.detachListeners?.();
  } catch {
    // Ignore detach errors
  }
  if (job.cancelRequested || closingByUs) {
    job.state.status = "cancelled";
    job.state.waitReason = undefined;
    job.state.waitMessage = undefined;
    job.state.errorCode = closingByUs ? "browser_closed" : "cancelled";
    job.state.errorMessage = closingByUs
      ? "浏览器窗口已关闭，任务已停止"
      : "任务已取消";
    appendJobLog(job, "warn", job.state.errorMessage);
  } else {
    job.state.status = "failed";
    job.state.waitReason = undefined;
    job.state.waitMessage = undefined;
    job.state.errorCode = "window_closed";
    job.state.errorMessage = "采集窗口已被手动关闭";
    appendJobLog(job, "warn", "检测到浏览器窗口已关闭，采集已中断");
  }
  job.state.finishedAt = Date.now();
  job.state.updatedAt = Date.now();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function abortActiveJobOnPageClose(): void {
  const state = getCollectorState();
  if (state.transitioning !== "none") return;
  const activeId = state.activeJobId;
  if (!activeId) return;
  const job = state.jobs[activeId];
  if (!job) {
    state.activeJobId = null;
    return;
  }
  finalizeJobOnClose(job, state.closing);
}

function handleUnexpectedWindowClose(): void {
  const state = getCollectorState();
  if (state.transitioning !== "none") return;
  const closingByUs = state.closing;
  const activeId = state.activeJobId;
  clearLoginSessionGuardSync();
  state.context = null;
  state.page = null;
  state.headless = true;
  state.executablePath = null;
  state.dataDir = null;
  clearIdleTimer();

  if (!activeId) return;
  const job = state.jobs[activeId];
  if (!job) {
    state.activeJobId = null;
    return;
  }

  finalizeJobOnClose(job, closingByUs);
}

function handleVisibleWindowClose(
  source: "context" | "page",
  closedContext?: BrowserContext,
  closedPage?: Page
): void {
  const state = getCollectorState();
  if (state.transitioning !== "none") return;

  if (source === "context" && closedContext && state.context !== closedContext) {
    return;
  }

  let wasMainPage = false;
  if (source === "page") {
    wasMainPage = Boolean(closedPage && state.page === closedPage);
    if (!wasMainPage) {
      const remaining =
        state.context?.pages().filter((p) => !p.isClosed()) || [];
      if (remaining.length > 0) {
        return;
      }
    }
  }

  const activeId = state.activeJobId;
  const job = activeId ? state.jobs[activeId] : null;
  if (
    job &&
    job.state.status === "waiting_for_user" &&
    !state.headless &&
    !state.closing &&
    !job.cancelRequested &&
    !job.forceVisible &&
    !job.isDebugMode &&
    Boolean(job.waitResolver)
  ) {
    // Synchronously claim transition lock so the paired context/page close event is deduplicated
    const contextToClose = closedContext ?? state.context;
    state.transitioning = "to_headless";
    state.context = null;
    state.page = null;
    state.headless = true;
    job.state.windowVisible = false;
    job.state.browserMode = "headless";
    job.state.browserTransition = "to_headless";
    job.state.waitRetryNotice = undefined;
    job.state.updatedAt = Date.now();
    appendJobLog(job, "info", "检测到授权窗口已关闭，正在切回后台并检查登录状态…");
    void deescalateJobToHeadless(job, "window_closed", contextToClose);
    return;
  }

  if (source === "page" && wasMainPage) {
    state.page = null;
    if (state.loginSessionPlatform && !state.activeJobId) {
      clearLoginSessionGuardSync();
    }
    if (state.activeJobId) {
      abortActiveJobOnPageClose();
    }
    return;
  }

  handleUnexpectedWindowClose();
}

async function launchPersistentContextWithOptions(params: {
  launchDataDir: string;
  executablePath: string;
  headless: boolean;
  args?: string[];
  viewport?: { width: number; height: number } | null;
  retryLockDelaysMs?: readonly number[];
  allowTargetClosedRetry?: boolean;
}): Promise<BrowserContext> {
  const { chromium } = await import("playwright-core");
  const delays = params.retryLockDelaysMs ?? [];
  const lockOpts = { allowTargetClosed: Boolean(params.allowTargetClosedRetry) };
  const resolvedViewport =
    params.viewport !== undefined
      ? params.viewport
      : params.headless
        ? { width: 1280, height: 860 }
        : null;

  let lastErr: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const context = await chromium.launchPersistentContext(params.launchDataDir, {
        executablePath: params.executablePath,
        headless: params.headless,
        ...(params.args && params.args.length > 0 ? { args: params.args } : {}),
        viewport: resolvedViewport,
        locale: "zh-CN",
        timezoneId: "Asia/Shanghai",
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
      });
      if (params.headless) {
        await sanitizeHeadlessDesktopUa(context);
      }
      return context;
    } catch (err) {
      lastErr = err;
      if (isProfileLockError(err, lockOpts) && attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }
      break;
    }
  }

  if (isProfileLockError(lastErr, lockOpts)) {
    throw new AppHttpError(
      409,
      "内建浏览器登录目录正在被另一个进程占用，请先关闭已打开的采集浏览器窗口，或点击“关闭浏览器”后重试。",
      "profile_locked"
    );
  }
  throw new AppHttpError(
    500,
    `启动内建浏览器失败：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
    "browser_launch_failed"
  );
}

async function ensureBrowserContextAndPage(
  browserStatus: SocialBrowserRuntimeStatus,
  signal?: AbortSignal,
  options?: { headless?: boolean }
): Promise<{ context: BrowserContext; page: Page }> {
  const state = getCollectorState();
  const desiredHeadless = options?.headless ?? true;
  clearIdleTimer();
  registerProcessHooksOnce();

  if (state.closingPromise) {
    await state.closingPromise;
  }

  if (signal?.aborted) {
    throw new CollectAbortedError();
  }

  if (state.context && state.headless !== desiredHeadless) {
    const staleCtx = state.context;
    state.context = null;
    state.page = null;
    state.headless = true;
    state.executablePath = null;
    state.dataDir = null;
    try {
      await staleCtx.close();
    } catch {
      // Ignore close failure when switching idle browser mode
    }
    if (signal?.aborted) {
      throw new CollectAbortedError();
    }
  }

  if (state.context) {
    try {
      const existingPages = state.context.pages();
      const reusable =
        state.page && !state.page.isClosed()
          ? state.page
          : existingPages.find((p) => !p.isClosed());
      if (reusable) {
        state.page = reusable;
        attachWindowCloseListeners(state.context, reusable);
        return { context: state.context, page: reusable };
      }
      const newPage = await state.context.newPage();
      const cachedOverride = contextUaOverrides.get(state.context);
      if (cachedOverride) {
        await applyHeadlessDesktopUaToPage(state.context, newPage, cachedOverride);
      }
      state.page = newPage;
      attachWindowCloseListeners(state.context, newPage);
      return { context: state.context, page: newPage };
    } catch {
      // Context went stale; reset and relaunch
      state.context = null;
      state.page = null;
      state.headless = true;
    }
  }

  if (!browserStatus.available || !browserStatus.executablePath) {
    throw new AppHttpError(
      400,
      browserStatus.hint || "未找到可用的本地浏览器",
      "browser_unavailable"
    );
  }

  const exeCheck = validateBrowserExecutablePath(browserStatus.executablePath);
  if (!exeCheck.ok) {
    throw new AppHttpError(400, exeCheck.error, "invalid_browser_executable");
  }

  const launchDataDir = getSocialBrowserDataDir();
  const context = await launchPersistentContextWithOptions({
    launchDataDir,
    executablePath: exeCheck.realPath,
    headless: desiredHeadless,
  });

  const existingPages = context.pages();
  const page = existingPages[0] || (await context.newPage());

  state.context = context;
  state.page = page;
  state.headless = desiredHeadless;
  state.executablePath = exeCheck.realPath;
  state.dataDir = launchDataDir;

  attachWindowCloseListeners(context, page);
  return { context, page };
}

function attachWindowCloseListeners(context: BrowserContext, page: Page): void {
  const state = getCollectorState();

  const prevCtxListener = state.contextCloseListeners.get(context);
  if (prevCtxListener) {
    context.off("close", prevCtxListener);
  }
  const onContextClose = () => {
    handleVisibleWindowClose("context", context, undefined);
  };
  context.on("close", onContextClose);
  state.contextCloseListeners.set(context, onContextClose);

  const prevPageListener = state.pageCloseListeners.get(page);
  if (prevPageListener) {
    page.off("close", prevPageListener);
  }
  const onPageClose = () => {
    handleVisibleWindowClose("page", context, page);
  };
  page.on("close", onPageClose);
  state.pageCloseListeners.set(page, onPageClose);
}

async function attachMainFrameGuard(
  page: Page,
  job: InternalSocialCollectJob,
  options?: { isPopup?: boolean }
): Promise<() => Promise<void>> {
  const isPopup = Boolean(options?.isPopup);
  const triggerDisallowed = (url: string, reason: string) => {
    if (job.disallowedHostError) return;
    job.disallowedHostError = reason;
    job.abortController.abort(reason);
    wakeWaiter(job, "cancel");
    if (url && !url.startsWith("about:blank")) {
      void page.goto("about:blank").catch(() => {});
    }
  };

  const routeHandler = async (route: Route) => {
    const req = route.request();
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) {
      const reqUrl = req.url();
      if (
        reqUrl &&
        reqUrl !== "about:blank" &&
        !isAllowedPlatformUrl(reqUrl, job.state.platform)
      ) {
        const label = SOCIAL_PLATFORM_META[job.state.platform].label;
        const msg = `已拦截主窗口跳转至非${label}允许地址`;
        await route.abort("blockedbyclient").catch(() => {});
        triggerDisallowed(reqUrl, msg);
        return;
      }
    }
    await route.continue().catch(() => {});
  };

  const onFrameNavigated = (frame: Frame) => {
    if (job.abortController.signal.aborted) return;
    if (frame !== page.mainFrame()) return;
    const url = frame.url();
    if (!url || url === "about:blank") return;

    if (
      isValidDiscoveredProfileUrl(url, job.state.platform, job.state.ownerType, job)
    ) {
      job.lastVisitedProfileUrl = url;
      job.state.currentUrl = url;
      job.state.updatedAt = Date.now();
    } else if (!isPopup && !isForbiddenDouyinSelfUrlForJob(url, job)) {
      job.state.currentUrl = url;
      job.state.updatedAt = Date.now();
    }

    if (!isAllowedPlatformUrl(url, job.state.platform)) {
      const label = SOCIAL_PLATFORM_META[job.state.platform].label;
      let detail = "";
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          detail = ` (${parsed.protocol})`;
        } else {
          detail = ` (${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""})`;
        }
      } catch {
        // Ignore malformed URL
      }
      const msg = `检测到主窗口跳转到了非${label}允许地址${detail}，已安全中止`;
      triggerDisallowed(url, msg);
    }
  };

  await page.route("**/*", routeHandler);
  page.on("framenavigated", onFrameNavigated);

  let detached = false;
  return async () => {
    if (detached) return;
    detached = true;
    page.off("framenavigated", onFrameNavigated);
    await page.unroute("**/*", routeHandler).catch(() => {});
  };
}

function attachPopupTracker(
  context: BrowserContext,
  primaryPage: Page,
  job: InternalSocialCollectJob
): () => void {
  const popupCleanups = new Set<() => void>();
  let disposed = false;

  const onPopupPage = (popupPage: Page) => {
    if (disposed || popupPage === primaryPage) return;

    let guardDetach: (() => Promise<void>) | null = null;
    void attachMainFrameGuard(popupPage, job, { isPopup: true })
      .then((fn) => {
        if (disposed) {
          void fn().catch(() => {});
          return;
        }
        guardDetach = fn;
      })
      .catch(() => {});

    const onPopupNavigated = (frame: Frame) => {
      if (disposed || job.abortController.signal.aborted) return;
      if (frame !== popupPage.mainFrame()) return;
      const url = frame.url();
      if (!url || url === "about:blank") return;
      if (
        isValidDiscoveredProfileUrl(url, job.state.platform, job.state.ownerType, job)
      ) {
        job.lastVisitedProfileUrl = url;
        job.state.currentUrl = url;
        job.state.updatedAt = Date.now();
      }
    };

    const cleanupOne = () => {
      popupPage.off("framenavigated", onPopupNavigated);
      popupPage.off("close", cleanupOne);
      if (guardDetach) {
        const fn = guardDetach;
        guardDetach = null;
        void fn().catch(() => {});
      }
      popupCleanups.delete(cleanupOne);
    };

    popupPage.on("framenavigated", onPopupNavigated);
    popupPage.once("close", cleanupOne);
    popupCleanups.add(cleanupOne);
  };

  context.on("page", onPopupPage);

  return () => {
    if (disposed) return;
    disposed = true;
    context.off("page", onPopupPage);
    for (const fn of Array.from(popupCleanups)) {
      fn();
    }
    popupCleanups.clear();
  };
}

function buildSnapshotStatus(
  collection: SocialProfileCollection
): "collected" | "partial" {
  const hasPartialIssue = ALL_SOCIAL_SECTION_KEYS.some((k) => {
    const st = collection.sections[k].status;
    return st === "partial" || st === "failed" || st === "login_required";
  });
  return hasPartialIssue ? "partial" : "collected";
}

function hasAnyUsefulData(collection: SocialProfileCollection): boolean {
  const p = collection.profile;
  if (p.nickname || p.bio || p.handle || p.tags.length > 0 || p.stats.length > 0) {
    return true;
  }
  return ALL_SOCIAL_SECTION_KEYS.some(
    (k) => collection.sections[k].items.length > 0
  );
}

function buildBusySummary(job: InternalSocialCollectJob): SocialBusyJobSummary {
  return {
    ownerType: job.state.ownerType,
    ownerId: job.state.ownerId,
    contactId: job.state.contactId,
    contactNickname: job.state.contactNickname,
    platform: job.state.platform,
    status: job.state.status,
    startedAt: job.state.startedAt,
  };
}

function matchesJobOwner(
  jobState: SocialCollectJobState,
  ownerType: SocialCollectOwnerType | undefined,
  ownerId: string | undefined
): boolean {
  if (ownerType === "self") {
    const targetId = ownerId || "default";
    return jobState.ownerType === "self" && jobState.ownerId === targetId;
  }
  if (!ownerId) return false;
  return jobState.ownerType === "contact" && jobState.ownerId === ownerId;
}

export function getCollectorStatus(
  contactId?: string,
  jobId?: string,
  ownerType?: SocialCollectOwnerType
): {
  browser: SocialBrowserRuntimeStatus;
  activeJob: SocialCollectJobState | null;
  job: SocialCollectJobState | null;
  busyWithOtherContact: SocialBusyJobSummary | null;
} {
  const state = getCollectorState();
  const browser = detectSocialBrowser();
  const activeInternal = state.activeJobId ? state.jobs[state.activeJobId] : null;
  const isActiveRunning = Boolean(
    activeInternal && RUNNING_STATUSES.has(activeInternal.state.status)
  );
  const resolvedOwnerType: SocialCollectOwnerType = ownerType ?? "contact";
  const hasOwnerQuery =
    resolvedOwnerType === "self" ? true : Boolean(contactId);

  let activeJob: SocialCollectJobState | null = null;
  let busyWithOtherContact: SocialBusyJobSummary | null = null;

  if (activeInternal) {
    if (
      hasOwnerQuery &&
      matchesJobOwner(activeInternal.state, resolvedOwnerType, contactId)
    ) {
      activeJob = cloneJobState(activeInternal.state);
    } else if (isActiveRunning) {
      // Never expose another owner's jobId, URL, logs, or snapshot.
      busyWithOtherContact = buildBusySummary(activeInternal);
    }
  }

  let selectedJob: SocialCollectJobState | null = null;
  if (jobId) {
    if (hasOwnerQuery) {
      const found = state.jobs[jobId];
      if (found && matchesJobOwner(found.state, resolvedOwnerType, contactId)) {
        selectedJob = cloneJobState(found.state);
      }
    }
  } else if (hasOwnerQuery) {
    for (let i = state.jobOrder.length - 1; i >= 0; i--) {
      const candidate = state.jobs[state.jobOrder[i]];
      if (
        candidate &&
        matchesJobOwner(candidate.state, resolvedOwnerType, contactId)
      ) {
        selectedJob = cloneJobState(candidate.state);
        break;
      }
    }
  }

  return {
    browser,
    activeJob,
    job: selectedJob,
    busyWithOtherContact,
  };
}

export type StartSocialCollectInput =
  | {
      ownerType?: "contact";
      contactId: string;
      contactNickname: string;
      inputText: string;
      selectedIndex?: number;
      sections?: Partial<Record<SocialSectionKey, boolean>>;
      forceVisible?: boolean;
      maxItemsPerSection?: number | null;
    }
  | {
      ownerType: "self";
      selfProfileId?: string;
      ownerLabel?: string;
      inputText: string;
      selectedIndex?: number;
      sections?: Partial<Record<SocialSectionKey, boolean>>;
      forceVisible?: boolean;
      maxItemsPerSection?: number | null;
    };

export async function startSocialCollectJob(
  input: StartSocialCollectInput
): Promise<SocialCollectJobState> {
  const state = getCollectorState();
  const ownerType: SocialCollectOwnerType =
    input.ownerType === "self" ? "self" : "contact";
  const ownerId =
    input.ownerType === "self"
      ? (input.selfProfileId?.trim() || "default")
      : input.contactId;
  const ownerLabel =
    input.ownerType === "self"
      ? (input.ownerLabel?.trim() || "我的画像")
      : input.contactNickname;
  const maxItemsPerSection: number | null =
    input.maxItemsPerSection === undefined
      ? DEFAULT_MAX_ITEMS_PER_SECTION
      : input.maxItemsPerSection;

  // SYNCHRONOUS concurrency lock BEFORE any await to prevent race conditions
  if (state.closingPromise) {
    throw new AppHttpError(
      409,
      "内建浏览器正在关闭中，请稍候再启动新的采集任务。",
      "browser_closing"
    );
  }
  if (state.transitioning !== "none" || state.transitionPromise || state.sessionOpPromise) {
    throw new AppHttpError(
      409,
      "内建浏览器正在切换窗口模式，请稍候再试。",
      "browser_escalating"
    );
  }

  if (state.activeJobId) {
    const existing = state.jobs[state.activeJobId];
    if (existing) {
      const isSameOwner =
        existing.state.ownerType === ownerType &&
        existing.state.ownerId === ownerId;
      const isRunning = RUNNING_STATUSES.has(existing.state.status);
      throw new AppHttpError(
        409,
        isRunning
          ? "当前已有正在进行的采集任务，请先完成或取消当前任务。"
          : "上一个采集任务正在停止，请稍候再试。",
        "busy",
        isSameOwner
          ? { activeJobId: state.activeJobId }
          : { busyWithOtherContact: buildBusySummary(existing) }
      );
    }
    state.activeJobId = null;
  }

  // If a manual login window is currently open (idle), flush cookie hints and close it
  // gracefully before starting headless collection to prevent `profile_locked`.
  if (state.loginSessionPlatform) {
    if (state.context) {
      await probeAndPersistLoginHintsFromContext(state.context).catch(() => {});
    }
    await detachLoginSessionGuard();
    await closeSocialBrowser().catch(() => {});
  }

  const jobId = `scj_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const now = Date.now();
  const requestedSections: Record<SocialSectionKey, boolean> =
    ownerType === "self"
      ? {
          posts: input.sections?.posts ?? true,
          recommends: input.sections?.recommends ?? false,
          likes: input.sections?.likes ?? false,
          favorites: input.sections?.favorites ?? false,
        }
      : {
          posts: input.sections?.posts ?? true,
          recommends: input.sections?.recommends ?? true,
          likes: input.sections?.likes ?? true,
          favorites: input.sections?.favorites ?? true,
        };

  const job: InternalSocialCollectJob = {
    state: {
      jobId,
      ownerType,
      ownerId,
      ownerLabel,
      contactId: ownerId,
      contactNickname: ownerLabel,
      platform: "douyin",
      inputUrl: input.inputText.trim().slice(0, 400),
      requestedSections,
      status: "launching",
      phase: "launching",
      browserMode: "headless",
      windowVisible: false,
      maxItemsPerSection,
      finishEarlyRequested: false,
      sectionProgress: {
        posts: { status: requestedSections.posts ? "pending" : "skipped", count: 0 },
        recommends: {
          status: requestedSections.recommends ? "pending" : "skipped",
          count: 0,
        },
        likes: { status: requestedSections.likes ? "pending" : "skipped", count: 0 },
        favorites: {
          status: requestedSections.favorites ? "pending" : "skipped",
          count: 0,
        },
      },
      logs: [{ ts: now, level: "info", text: "正在校验并解析社交媒体主页链接…" }],
      startedAt: now,
      updatedAt: now,
    },
    abortController: new AbortController(),
    finishEarlyController: new AbortController(),
    waitResolver: null,
    adapter: null,
    adapterCtx: null,
    detachAdapter: null,
    detachGuard: null,
    detachPopupListener: null,
    detachListeners: null,
    forceVisible: false,
    isDebugMode: false,
    cancelRequested: false,
    captureRequested: false,
    finishEarlyRequested: false,
    skipDeepDiveRequested: false,
    lastVisitedProfileUrl: null,
    initialResolvedUrl: null,
    detectedSelfSecUid: null,
    allowExplicitSelfTarget: false,
    disallowedHostError: null,
  };

  // Reserve slot immediately before any async work
  state.activeJobId = jobId;
  state.jobs[jobId] = job;
  state.jobOrder.push(jobId);
  pruneOldJobs();

  // Resolve and validate URL synchronously before returning 202 so bad URLs return 400 cleanly
  let resolved;
  try {
    resolved = await resolveAndNormalizeSocialUrl(
      input.inputText,
      input.selectedIndex ?? 0
    );
  } catch (err) {
    delete state.jobs[jobId];
    state.jobOrder = state.jobOrder.filter((id) => id !== jobId);
    finalizeActiveJobIfMatches(jobId);
    throw err;
  }

  // Check cancellation that occurred while resolving the URL
  if (job.abortController.signal.aborted || job.cancelRequested) {
    if (RUNNING_STATUSES.has(job.state.status)) {
      const cancelledAt = Date.now();
      job.state.status = "cancelled";
      job.state.waitReason = undefined;
      job.state.waitMessage = undefined;
      job.state.errorCode = job.state.errorCode || "cancelled";
      job.state.errorMessage = job.state.errorMessage || "采集任务已取消";
      job.state.finishedAt = cancelledAt;
      job.state.updatedAt = cancelledAt;
      appendJobLog(job, "warn", "采集任务在启动阶段已被取消。");
    }
    finalizeActiveJobIfMatches(jobId);
    return cloneJobState(job.state);
  }

  // Detect browser availability upfront so missing browser returns 400 immediately
  const browserStatus = detectSocialBrowser();
  if (!browserStatus.available) {
    delete state.jobs[jobId];
    state.jobOrder = state.jobOrder.filter((id) => id !== jobId);
    finalizeActiveJobIfMatches(jobId);
    throw new AppHttpError(
      400,
      browserStatus.hint || "未探测到可用的本地浏览器",
      "browser_unavailable"
    );
  }

  // Apply platform defaults & support flags (e.g. recommends is Douyin-only, Weibo favorites unsupported)
  const meta = SOCIAL_PLATFORM_META[resolved.platform];
  job.state.platform = resolved.platform;
  job.state.inputUrl = resolved.inputUrl;
  job.state.resolvedUrl = resolved.resolvedUrl;
  job.initialResolvedUrl = resolved.resolvedUrl;
  for (const key of ALL_SOCIAL_SECTION_KEYS) {
    const secMeta = meta.sections[key];
    if (!secMeta.supported) {
      job.state.requestedSections[key] = false;
      job.state.sectionProgress[key] = {
        status: "unsupported",
        count: 0,
        ...(secMeta.note ? { message: secMeta.note } : {}),
      };
    } else {
      const defaultSelected =
        ownerType === "self" ? key === "posts" : secMeta.defaultSelected;
      const enabled = input.sections?.[key] ?? defaultSelected;
      job.state.requestedSections[key] = enabled;
      job.state.sectionProgress[key] = {
        status: enabled ? "pending" : "skipped",
        count: 0,
      };
    }
  }
  const { debugMode } = await getUiPreferences();
  job.isDebugMode = debugMode;
  const initialHeadless = !(debugMode && input.forceVisible === true);
  job.forceVisible = !initialHeadless;
  job.state.browserMode = initialHeadless ? "headless" : "visible";
  job.state.windowVisible = !initialHeadless;

  for (const w of resolved.warnings) {
    appendJobLog(job, "warn", w);
  }
  appendJobLog(
    job,
    "info",
    initialHeadless
      ? `已识别平台：${meta.label}，将在后台静默启动 ${browserStatus.browserName || "本地浏览器"}`
      : `已识别平台：${meta.label}，将以调试可见模式启动 ${browserStatus.browserName || "本地浏览器"}`
  );

  // Start background collection task without blocking HTTP 202 response
  void runCollectJobInBackground(job, browserStatus);

  return cloneJobState(job.state);
}

function bindJobDetachListeners(job: InternalSocialCollectJob): void {
  job.detachListeners = () => {
    try {
      job.detachPopupListener?.();
    } catch {
      // Ignore popup detach errors
    }
    try {
      job.detachAdapter?.();
    } catch {
      // Ignore adapter detach errors
    }
    const guardDetach = job.detachGuard;
    if (guardDetach) {
      void guardDetach().catch(() => {});
    }
  };
}

function syncJobBrowserMode(job: InternalSocialCollectJob): void {
  const state = getCollectorState();
  const isVisible = Boolean(state.context && !state.headless);
  job.state.browserMode = isVisible ? "visible" : "headless";
  job.state.windowVisible = isVisible;
}

async function runCollectJobInBackground(
  job: InternalSocialCollectJob,
  browserStatus: SocialBrowserRuntimeStatus
): Promise<void> {
  const state = getCollectorState();
  const ephemeralMedia = new Map<string, EphemeralItemMedia>();

  try {
    if (job.abortController.signal.aborted || job.cancelRequested) {
      throw new CollectAbortedError();
    }

    const { context: initialContext, page: initialPage } = await ensureBrowserContextAndPage(
      browserStatus,
      job.abortController.signal,
      { headless: !job.forceVisible }
    );
    syncJobBrowserMode(job);
    if (job.abortController.signal.aborted || job.cancelRequested) {
      throw new CollectAbortedError();
    }

    // Reset reused tab to about:blank before attaching listeners to prevent stale API/DOM bleed
    const existingPageUrl = (() => {
      try {
        return initialPage.url();
      } catch {
        return "";
      }
    })();
    if (existingPageUrl && existingPageUrl !== "about:blank") {
      await initialPage
        .goto("about:blank", { waitUntil: "domcontentloaded", timeout: 5000 })
        .catch(() => {});
      if (job.abortController.signal.aborted || job.cancelRequested) {
        throw new CollectAbortedError();
      }
    }

    const adapter = getSocialAdapter(job.state.platform);
    const store = createInitialAdapterStore();

    const adapterCtx: SocialAdapterContext = {
      page: initialPage,
      platform: job.state.platform,
      ownerType: job.state.ownerType,
      ephemeralMedia,
      inputUrl: job.state.inputUrl,
      resolvedUrl: job.state.resolvedUrl || job.state.inputUrl,
      requestedSections: { ...job.state.requestedSections },
      maxItemsPerSection:
        job.state.maxItemsPerSection === undefined
          ? DEFAULT_MAX_ITEMS_PER_SECTION
          : job.state.maxItemsPerSection,
      signal: job.abortController.signal,
      finishEarlySignal: job.finishEarlyController.signal,
      isFinishEarlyRequested: () => job.finishEarlyRequested,
      isRestoringNavigation: false,
      store,
      log: (level: SocialCollectLogEntry["level"], text: string) => {
        appendJobLog(job, level, text);
      },
      setPhase: (phase: SocialCollectPhase) => {
        job.state.phase = phase;
        if (phase === "navigating") job.state.status = "navigating";
        else if (phase === "launching") job.state.status = "launching";
        else job.state.status = "collecting";
        job.state.waitReason = undefined;
        job.state.waitMessage = undefined;
        job.state.waitUrl = undefined;
        job.state.waitRetryNotice = undefined;
        job.state.updatedAt = Date.now();
      },
      setSectionProgress: (
        key: SocialSectionKey,
        progress: {
          status: SocialSectionStatus | "pending" | "collecting";
          count: number;
          message?: string;
        }
      ) => {
        job.state.sectionProgress[key] = { ...progress };
        job.state.updatedAt = Date.now();
      },
      updatePageInfo: (info: { currentUrl?: string; pageHint?: string }) => {
        if (info.currentUrl !== undefined) job.state.currentUrl = info.currentUrl;
        if (info.pageHint !== undefined) job.state.pageHint = info.pageHint;
        job.state.updatedAt = Date.now();
      },
      onSelfProfileDetected: ({ selfSecUid, allowExplicitSelf }) => {
        job.detectedSelfSecUid = selfSecUid;
        job.allowExplicitSelfTarget = allowExplicitSelf;
        if (!allowExplicitSelf) {
          if (
            job.lastVisitedProfileUrl &&
            isForbiddenDouyinSelfUrlForJob(job.lastVisitedProfileUrl, job)
          ) {
            job.lastVisitedProfileUrl = null;
          }
          if (
            job.state.waitUrl &&
            isForbiddenDouyinSelfUrlForJob(job.state.waitUrl, job)
          ) {
            job.state.waitUrl = undefined;
          }
          if (
            job.state.currentUrl &&
            isForbiddenDouyinSelfUrlForJob(job.state.currentUrl, job)
          ) {
            job.state.currentUrl = undefined;
          }
          if (
            job.state.resolvedUrl &&
            isForbiddenDouyinSelfUrlForJob(job.state.resolvedUrl, job) &&
            job.initialResolvedUrl &&
            !isForbiddenDouyinSelfUrlForJob(job.initialResolvedUrl, job)
          ) {
            job.state.resolvedUrl = job.initialResolvedUrl;
          }
          job.state.updatedAt = Date.now();
        }
      },
      waitForUser: async (
        reason: SocialCollectWaitReason,
        message: string,
        options?: { retryNotice?: string }
      ): Promise<SocialWaitForUserResult> => {
        if (job.abortController.signal.aborted || job.cancelRequested) {
          throw new CollectAbortedError();
        }
        if (job.finishEarlyRequested) {
          return {
            action: "finish_early",
            trigger: "finish_early",
            deescalated: false,
          };
        }

        const currentState = getCollectorState();
        const activePage = job.adapterCtx?.page ?? currentState.page;
        let currentUrl =
          job.state.currentUrl || job.state.resolvedUrl || job.state.inputUrl;
        try {
          const liveUrl = activePage?.url();
          if (liveUrl && liveUrl !== "about:blank") {
            currentUrl = liveUrl;
          }
        } catch {
          // Ignore stale page url read errors
        }

        // Synchronously mount waitResolver and abort listener BEFORE publishing waiting_for_user
        let onAbort: (() => void) | null = null;
        const waitPromise = new Promise<SocialWaitForUserActionInternal>(
          (resolve) => {
            job.waitResolver = resolve;
            onAbort = () => {
              wakeWaiter(job, "cancel");
            };
            job.abortController.signal.addEventListener("abort", onAbort, {
              once: true,
            });
          }
        );

        job.state.status = "waiting_for_user";
        job.state.waitReason = reason;
        job.state.waitMessage = message;
        job.state.waitRetryNotice = options?.retryNotice;
        job.state.waitUrl = currentUrl;
        job.state.currentUrl = currentUrl;
        syncJobBrowserMode(job);
        appendJobLog(
          job,
          "warn",
          options?.retryNotice ? `${message}（${options.retryNotice}）` : message
        );

        // Only bring browser window to front when already visible (never pop open headless mode automatically)
        if (!currentState.headless && activePage && !activePage.isClosed()) {
          void activePage.bringToFront().catch(() => {});
        }

        let waitResult: SocialWaitForUserActionInternal;
        try {
          waitResult = await waitPromise;
        } finally {
          if (onAbort) {
            job.abortController.signal.removeEventListener("abort", onAbort);
          }
          job.waitResolver = null;
        }

        job.state.waitReason = undefined;
        job.state.waitMessage = undefined;
        job.state.waitUrl = undefined;
        job.state.waitRetryNotice = undefined;
        syncJobBrowserMode(job);
        if (
          waitResult.action === "cancel" ||
          job.abortController.signal.aborted ||
          job.cancelRequested
        ) {
          throw new CollectAbortedError();
        }
        if (waitResult.action === "capture_current") {
          job.captureRequested = true;
          job.state.status = "collecting";
          appendJobLog(job, "info", "用户选择立即抓取当前页面内容");
          throw new CaptureCurrentSignal();
        }
        if (waitResult.action === "finish_early") {
          job.state.status = "collecting";
          return {
            action: "finish_early",
            trigger: "finish_early",
            deescalated: waitResult.deescalated,
          };
        }
        job.state.status = "collecting";
        appendJobLog(
          job,
          "info",
          waitResult.trigger === "window_closed"
            ? "授权窗口已关闭，正在后台自动检查页面状态…"
            : "用户已确认处理完成，继续采集…"
        );
        return {
          action: "resume",
          trigger: waitResult.trigger,
          deescalated: waitResult.deescalated,
        };
      },
    };

    job.adapter = adapter;
    job.adapterCtx = adapterCtx;

    // IMPORTANT: Attach popup tracker, frame route/navigation guard & passive JSON listeners BEFORE page.goto()
    job.detachPopupListener = attachPopupTracker(initialContext, initialPage, job);
    job.detachGuard = await attachMainFrameGuard(initialPage, job);
    job.detachAdapter = adapter.attachListeners(adapterCtx);
    bindJobDetachListeners(job);

    let collection: SocialProfileCollection;
    try {
      collection = await adapter.collect(adapterCtx);
    } catch (collectErr) {
      if (collectErr instanceof CaptureCurrentSignal || job.captureRequested) {
        collection = await adapter.captureCurrent(adapterCtx);
      } else {
        throw collectErr;
      }
    }

    if (job.captureRequested && !hasAnyUsefulData(collection)) {
      collection = await adapter.captureCurrent(adapterCtx);
    }

    if (job.abortController.signal.aborted) {
      throw new CollectAbortedError();
    }

    // Update final section progress mirror
    for (const key of ALL_SOCIAL_SECTION_KEYS) {
      const sec = collection.sections[key];
      job.state.sectionProgress[key] = {
        status: sec.status,
        count: sec.items.length,
        ...(sec.statusMessage ? { message: sec.statusMessage } : {}),
      };
    }

    // Selective media deep-dive pipeline (runs before snapshot persistence)
    try {
      const { settings: mediaSettings } = await getSocialMediaAnalysisSettings();
      job.state.phase = "selecting_media";
      job.state.mediaCaptureProgress = {
        status: "selecting",
        total: 0,
        captured: 0,
        framesCaptured: 0,
        degradedCount: 0,
        failedCount: 0,
      };
      job.state.updatedAt = Date.now();

      if (job.skipDeepDiveRequested) {
        job.state.mediaCaptureProgress = {
          status: "skipped",
          total: 0,
          captured: 0,
          framesCaptured: 0,
          degradedCount: 0,
          failedCount: 0,
          skipReason: "user_skipped",
        };
      } else {
        const selection = await selectSocialItemsForDeepDive({
          sections: collection.sections,
          ephemeralMedia,
          settings: mediaSettings,
        });

        if (job.abortController.signal.aborted || job.cancelRequested) {
          throw new CollectAbortedError();
        }

        if (job.skipDeepDiveRequested) {
          job.state.mediaCaptureProgress = {
            status: "skipped",
            total: 0,
            captured: 0,
            framesCaptured: 0,
            degradedCount: 0,
            failedCount: 0,
            skipReason: "user_skipped",
          };
        } else if (selection.skipReason) {
          job.state.mediaCaptureProgress = {
            status: "skipped",
            total: 0,
            captured: 0,
            framesCaptured: 0,
            degradedCount: 0,
            failedCount: 0,
            skipReason: selection.skipReason,
          };
          appendJobLog(
            job,
            "info",
            selection.skipReason === "disabled"
              ? "已关闭作品媒体深挖，仅保存文本快照"
              : selection.skipReason === "limit_zero"
                ? "单快照媒体深挖上限为 0，仅保存文本快照"
                : "未发现可深挖的图文或视频媒体，仅保存文本快照"
          );
        } else {
          // Stamp selection metadata onto chosen items before capture begins
          for (const sel of selection.selected) {
            const targetItem = collection.sections[sel.section]?.items.find(
              (it) => it.id === sel.itemId
            );
            if (!targetItem) continue;
            targetItem.media = {
              ...(targetItem.media || {
                mediaType: sel.media.mediaType,
                ...(sel.media.imageCount !== undefined
                  ? { imageCount: sel.media.imageCount }
                  : {}),
                ...(sel.media.durationSec !== undefined
                  ? { durationSec: sel.media.durationSec }
                  : {}),
                ...(sel.media.isPinned ? { isPinned: true } : {}),
                captureStatus: "not_selected",
                capturedAssetIds: [],
              }),
              selectedForDeepDive: true,
              selectionReason: sel.reason,
              selectionReasons: sel.reasons,
              ...(sel.note ? { selectionNote: sel.note } : {}),
            };
          }

          job.state.phase = "capturing_media";
          job.state.mediaCaptureProgress = {
            status: "capturing",
            total: selection.selected.length,
            captured: 0,
            framesCaptured: 0,
            degradedCount: 0,
            failedCount: 0,
          };
          job.state.updatedAt = Date.now();
          appendJobLog(
            job,
            "info",
            `已选出 ${selection.selected.length} 条作品进入视觉深挖${selection.usedAiRerank ? "（AI 复排）" : "（规则筛选）"}`
          );

          const deepDiveAbort = new AbortController();
          job.deepDiveAbortController = deepDiveAbort;
          if (
            job.skipDeepDiveRequested ||
            job.cancelRequested ||
            job.abortController.signal.aborted
          ) {
            deepDiveAbort.abort("user_skipped_or_cancelled");
          }

          let captureResult;
          try {
            const activeContext = state.context;
            if (!activeContext) {
              throw new CollectAbortedError("浏览器会话已关闭");
            }
            captureResult = await captureSelectedSocialMedia({
              context: activeContext,
              platform: collection.platform,
              ownerType: job.state.ownerType,
              contactId:
                job.state.ownerType === "contact" ? job.state.ownerId : null,
              sections: collection.sections,
              ephemeralMedia,
              selectedItems: selection.selected,
              settings: mediaSettings,
              signal: deepDiveAbort.signal,
              isSkippedOrCancelled: () =>
                job.skipDeepDiveRequested ||
                job.cancelRequested ||
                job.abortController.signal.aborted,
              onProgress: (prog) => {
                job.state.mediaCaptureProgress = {
                  status: "capturing",
                  total: prog.total,
                  captured: prog.captured,
                  framesCaptured: prog.framesCaptured,
                  degradedCount: prog.degradedCount,
                  failedCount: prog.failedCount,
                  ...(prog.currentItemTitle
                    ? { currentItemTitle: prog.currentItemTitle }
                    : {}),
                };
                job.state.updatedAt = Date.now();
              },
              log: (level, text) => appendJobLog(job, level, text),
            });
          } finally {
            if (job.deepDiveAbortController === deepDiveAbort) {
              job.deepDiveAbortController = undefined;
            }
          }

          if (job.abortController.signal.aborted || job.cancelRequested) {
            throw new CollectAbortedError();
          }

          const finalMediaStatus = job.skipDeepDiveRequested
            ? "skipped"
            : captureResult.degradedCount > 0 ||
                captureResult.failedCount > 0 ||
                captureResult.stoppedReason === "phase_timeout" ||
                captureResult.stoppedReason === "asset_limit"
              ? "degraded"
              : "done";

          job.state.mediaCaptureProgress = {
            status: finalMediaStatus,
            total: selection.selected.length,
            captured: captureResult.captured,
            framesCaptured: captureResult.framesCaptured,
            degradedCount: captureResult.degradedCount,
            failedCount: captureResult.failedCount,
            ...(job.skipDeepDiveRequested ? { skipReason: "user_skipped" as const } : {}),
          };
          job.state.updatedAt = Date.now();
          appendJobLog(
            job,
            captureResult.failedCount > 0 ? "warn" : "info",
            `媒体深挖结束：成功 ${captureResult.captured}/${selection.selected.length} 条（抽帧 ${captureResult.framesCaptured} 张，降级封面 ${captureResult.degradedCount} 条，失败 ${captureResult.failedCount} 条）`
          );
        }
      }
    } catch (mediaErr) {
      if (
        mediaErr instanceof CollectAbortedError ||
        job.abortController.signal.aborted ||
        job.cancelRequested
      ) {
        throw mediaErr;
      }
      const errMsg = mediaErr instanceof Error ? mediaErr.message : "unknown";
      appendJobLog(job, "warn", `媒体深挖异常，已降级仅保存文本快照：${errMsg}`);
      job.state.mediaCaptureProgress = {
        status: "degraded",
        total: job.state.mediaCaptureProgress?.total ?? 0,
        captured: job.state.mediaCaptureProgress?.captured ?? 0,
        framesCaptured: job.state.mediaCaptureProgress?.framesCaptured ?? 0,
        degradedCount: job.state.mediaCaptureProgress?.degradedCount ?? 0,
        failedCount: job.state.mediaCaptureProgress?.failedCount ?? 0,
      };
    }

    if (job.abortController.signal.aborted || job.cancelRequested) {
      throw new CollectAbortedError();
    }

    const snapshot = await createSocialSnapshot({
      ownerType: job.state.ownerType,
      contactId: job.state.ownerType === "contact" ? job.state.ownerId : null,
      selfProfileId: job.state.ownerType === "self" ? job.state.ownerId : null,
      platform: collection.platform,
      sourceUrl: collection.inputUrl,
      resolvedUrl: collection.resolvedUrl,
      profile: collection.profile,
      sections: collection.sections,
      status: hasAnyUsefulData(collection)
        ? buildSnapshotStatus(collection)
        : "partial",
    });

    const sectionCounts: Record<SocialSectionKey, number> = {
      posts: snapshot.sections.posts.items.length,
      recommends: snapshot.sections.recommends.items.length,
      likes: snapshot.sections.likes.items.length,
      favorites: snapshot.sections.favorites.items.length,
    };
    const totalItems =
      sectionCounts.posts +
      sectionCounts.recommends +
      sectionCounts.likes +
      sectionCounts.favorites;
    job.state.snapshotId = snapshot.id;
    job.state.snapshotMeta = {
      id: snapshot.id,
      platform: snapshot.platform,
      ...(snapshot.profile.nickname ? { nickname: snapshot.profile.nickname } : {}),
      sectionCounts,
      totalItems,
      status: snapshot.status,
      ...(job.finishEarlyRequested ? { finishedEarly: true } : {}),
    };
    if (job.finishEarlyRequested) {
      job.state.finishedEarly = true;
    }
    job.state.snapshot = undefined;
    job.state.status = "completed";
    job.state.finishedAt = Date.now();
    job.state.updatedAt = Date.now();
    const recommendsLogPart =
      snapshot.platform === "douyin"
        ? `，推荐 ${sectionCounts.recommends} 条`
        : "";
    appendJobLog(
      job,
      "info",
      `${job.finishEarlyRequested ? "已提前结束并保存快照" : "采集完成并已保存快照"}（作品/笔记 ${sectionCounts.posts} 条${recommendsLogPart}，喜欢/赞 ${sectionCounts.likes} 条，收藏 ${sectionCounts.favorites} 条）`
    );
  } catch (err) {
    // If window close handler already finalized job state, don't overwrite it
    if (!RUNNING_STATUSES.has(job.state.status)) {
      return;
    }

    if (job.disallowedHostError) {
      job.state.status = "failed";
      job.state.errorCode = "disallowed_navigation";
      job.state.errorMessage = job.disallowedHostError;
      appendJobLog(job, "error", job.disallowedHostError);
    } else if (job.cancelRequested) {
      job.state.status = "cancelled";
      job.state.errorCode = "cancelled";
      job.state.errorMessage = "采集任务已取消";
      appendJobLog(job, "warn", "采集任务已取消");
    } else if (err instanceof CollectAbortedError) {
      job.state.status = "failed";
      job.state.errorCode = "aborted";
      job.state.errorMessage = err.message || "采集已中止";
      appendJobLog(job, "warn", job.state.errorMessage);
    } else if (err instanceof AppHttpError) {
      job.state.status = "failed";
      job.state.errorCode = err.code || "collect_error";
      job.state.errorMessage = err.message;
      appendJobLog(job, "error", err.message);
    } else if (
      err instanceof Error &&
      (err.name === "TimeoutError" || /timeout/i.test(err.message))
    ) {
      const msg = "主页加载超时，请检查网络或在浏览器窗口确认页面状态后重试";
      job.state.status = "failed";
      job.state.errorCode = "navigation_timeout";
      job.state.errorMessage = msg;
      appendJobLog(job, "error", msg);
    } else {
      const message =
        err instanceof Error ? err.message : "采集过程中发生未知错误";
      job.state.status = "failed";
      job.state.errorCode = "collect_failed";
      job.state.errorMessage = message;
      appendJobLog(job, "error", `采集失败：${message}`);
    }
    job.state.finishedAt = Date.now();
    job.state.updatedAt = Date.now();
  } finally {
    ephemeralMedia.clear();
    try {
      job.detachPopupListener?.();
    } catch {
      // Ignore
    }
    try {
      job.detachAdapter?.();
    } catch {
      // Ignore
    }
    try {
      await job.detachGuard?.();
    } catch {
      // Ignore
    }
    job.detachPopupListener = null;
    job.detachAdapter = null;
    job.detachGuard = null;
    job.detachListeners = null;
    job.adapterCtx = null;
    job.adapter = null;
    finalizeActiveJobIfMatches(job.state.jobId);

    // Automatically close visible browser after job finishes when debug mode is disabled,
    // so cookies persist on disk and the next collection runs silently in headless mode.
    if (
      !state.headless &&
      state.context &&
      state.transitioning === "none" &&
      !job.isDebugMode &&
      !state.activeJobId
    ) {
      await closeSocialBrowser().catch(() => {});
    }
    syncJobBrowserMode(job);
  }
}

async function escalateJobToVisible(
  job: InternalSocialCollectJob
): Promise<SocialCollectJobState> {
  const state = getCollectorState();

  if (state.closingPromise) {
    throw new AppHttpError(
      409,
      "内建浏览器正在关闭中，请稍候重试。",
      "browser_closing"
    );
  }
  if (state.transitioning !== "none" || state.transitionPromise) {
    throw new AppHttpError(
      409,
      "内建浏览器正在切换窗口模式，请稍候重试。",
      "browser_escalating"
    );
  }

  // Idempotent when already visible
  if (state.context && !state.headless) {
    const activePage = job.adapterCtx?.page ?? state.page;
    if (activePage && !activePage.isClosed()) {
      void activePage.bringToFront().catch(() => {});
    }
    syncJobBrowserMode(job);
    return cloneJobState(job.state);
  }

  const browserStatus = detectSocialBrowser();
  if (!browserStatus.available || !browserStatus.executablePath) {
    throw new AppHttpError(
      400,
      browserStatus.hint || "未探测到可用的本地浏览器",
      "browser_unavailable"
    );
  }
  const exeCheck = validateBrowserExecutablePath(browserStatus.executablePath);
  if (!exeCheck.ok) {
    throw new AppHttpError(400, exeCheck.error, "invalid_browser_executable");
  }

  const targetCandidates = [
    job.state.waitUrl,
    job.state.currentUrl,
    job.state.resolvedUrl,
    job.initialResolvedUrl,
    job.state.inputUrl,
  ];
  const rawTargetUrl =
    targetCandidates.find(
      (candidate): candidate is string =>
        Boolean(candidate) &&
        isAllowedPlatformUrl(candidate!, job.state.platform) &&
        !isForbiddenDouyinSelfUrlForJob(candidate!, job)
    ) ||
    (job.initialResolvedUrl &&
    isAllowedPlatformUrl(job.initialResolvedUrl, job.state.platform) &&
    !isForbiddenDouyinSelfUrlForJob(job.initialResolvedUrl, job)
      ? job.initialResolvedUrl
      : undefined) ||
    job.state.resolvedUrl ||
    job.state.inputUrl;
  const targetUrl = normalizePlatformProfileUrl(
    rawTargetUrl,
    job.state.platform
  );

  const isJobAborted = () =>
    job.cancelRequested || job.abortController.signal.aborted;

  let resolveTransition!: () => void;
  const transitionPromise = new Promise<void>((resolve) => {
    resolveTransition = resolve;
  });

  state.transitioning = "to_visible";
  state.transitionPromise = transitionPromise;
  job.state.escalatingToVisible = true;
  job.state.browserTransition = "to_visible";
  job.state.updatedAt = Date.now();
  appendJobLog(job, "info", "正在切换为可见浏览器窗口以便完成登录或验证…");

  let newContext: BrowserContext | null = null;
  let newPage: Page | null = null;
  let detachedNewListeners = false;
  let transitionReleased = false;

  const releaseLock = () => {
    if (transitionReleased) return;
    transitionReleased = true;
    job.state.escalatingToVisible = false;
    job.state.browserTransition = undefined;
    state.transitioning = "none";
    if (state.transitionPromise === transitionPromise) {
      state.transitionPromise = null;
    }
    resolveTransition();
  };

  const cleanupNewContext = async () => {
    if (!detachedNewListeners) {
      detachedNewListeners = true;
      try {
        job.detachPopupListener?.();
      } catch {
        // Ignore
      }
      job.detachPopupListener = null;
      try {
        job.detachAdapter?.();
      } catch {
        // Ignore
      }
      job.detachAdapter = null;
      try {
        await job.detachGuard?.();
      } catch {
        // Ignore
      }
      job.detachGuard = null;
      job.detachListeners = null;
    }
    if (newContext) {
      const toClose = newContext;
      newContext = null;
      newPage = null;
      if (state.context === toClose) {
        state.context = null;
        state.page = null;
        state.headless = true;
        state.executablePath = null;
        state.dataDir = null;
      }
      await toClose.close().catch(() => {});
    }
  };

  try {
    // 1. Detach old listeners from headless page
    try {
      job.detachPopupListener?.();
    } catch {
      // Ignore
    }
    job.detachPopupListener = null;
    try {
      job.detachAdapter?.();
    } catch {
      // Ignore
    }
    job.detachAdapter = null;
    try {
      await job.detachGuard?.();
    } catch {
      // Ignore
    }
    job.detachGuard = null;
    job.detachListeners = null;

    // 2. Close headless context cleanly without firing unexpected-close abort
    const oldContext = state.context;
    state.context = null;
    state.page = null;
    if (oldContext) {
      await oldContext.close().catch(() => {});
    }

    if (isJobAborted()) {
      return cloneJobState(job.state);
    }

    // 3. Relaunch persistent context in visible mode (compact app window for Chromium whitelist)
    const launchDataDir = getSocialBrowserDataDir();
    const useCompactWindow =
      !job.isDebugMode &&
      !job.forceVisible &&
      isCompactAppWindowSupported(browserStatus);
    const launchArgs = useCompactWindow
      ? COMPACT_VISIBLE_WINDOW_ARGS
      : NORMAL_VISIBLE_WINDOW_ARGS;

    try {
      newContext = await launchPersistentContextWithOptions({
        launchDataDir,
        executablePath: exeCheck.realPath,
        headless: false,
        args: launchArgs,
        viewport: null,
        retryLockDelaysMs: ESCALATE_LOCK_RETRY_DELAYS_MS,
        allowTargetClosedRetry: true,
      });
    } catch (launchErr) {
      const isLockErr =
        (launchErr instanceof AppHttpError && launchErr.code === "profile_locked") ||
        isProfileLockError(launchErr, { allowTargetClosed: true });
      if (useCompactWindow && !isLockErr && !isJobAborted()) {
        appendJobLog(job, "warn", "精简授权窗口启动失败，正在回退为普通可见窗口…");
        newContext = await launchPersistentContextWithOptions({
          launchDataDir,
          executablePath: exeCheck.realPath,
          headless: false,
          args: NORMAL_VISIBLE_WINDOW_ARGS,
          viewport: null,
          retryLockDelaysMs: ESCALATE_LOCK_RETRY_DELAYS_MS,
          allowTargetClosedRetry: true,
        });
      } else {
        throw launchErr;
      }
    }

    if (isJobAborted()) {
      await cleanupNewContext();
      return cloneJobState(job.state);
    }

    const openPages = newContext.pages().filter((p) => !p.isClosed());
    if (openPages.length > 1) {
      const preferred =
        openPages.find((p) => p.url() && p.url() !== "about:blank") || openPages[0];
      newPage = preferred;
      for (const p of openPages) {
        if (p !== preferred && (!p.url() || p.url() === "about:blank")) {
          await p.close().catch(() => {});
        }
      }
    } else {
      newPage = openPages[0] || (await newContext.newPage());
    }
    if (isJobAborted()) {
      await cleanupNewContext();
      return cloneJobState(job.state);
    }

    state.context = newContext;
    state.page = newPage;
    state.headless = false;
    state.executablePath = exeCheck.realPath;
    state.dataDir = launchDataDir;

    if (job.adapterCtx) {
      job.adapterCtx.page = newPage;
    }

    // 4. Re-attach window close listeners, popup tracker, frame guard, and adapter listeners BEFORE navigating
    attachWindowCloseListeners(newContext, newPage);
    job.detachPopupListener = attachPopupTracker(newContext, newPage, job);
    job.detachGuard = await attachMainFrameGuard(newPage, job);
    if (isJobAborted()) {
      await cleanupNewContext();
      return cloneJobState(job.state);
    }
    if (job.adapter && job.adapterCtx) {
      job.detachAdapter = job.adapter.attachListeners(job.adapterCtx);
    }
    bindJobDetachListeners(job);

    // 5. Navigate to the target wait URL and bring visible window to front
    await newPage.goto(targetUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    if (isJobAborted()) {
      await cleanupNewContext();
      return cloneJobState(job.state);
    }
    if (newPage.isClosed()) {
      throw new AppHttpError(500, "可见浏览器窗口已关闭", "window_closed");
    }
    void newPage.bringToFront().catch(() => {});

    let finalUrl = targetUrl;
    try {
      const liveUrl = newPage.url();
      if (liveUrl && liveUrl !== "about:blank") {
        finalUrl = liveUrl;
      }
    } catch {
      // Ignore
    }

    job.state.browserMode = "visible";
    job.state.windowVisible = true;
    job.state.escalatingToVisible = false;
    job.state.browserTransition = undefined;
    job.state.currentUrl = finalUrl;
    job.state.waitUrl = finalUrl;
    job.state.updatedAt = Date.now();
    appendJobLog(
      job,
      "info",
      "已打开可见浏览器窗口，请在弹出窗口完成登录或验证后点击“我已处理好，继续采集”"
    );

    releaseLock();

    if (!isJobAborted() && job.finishEarlyRequested && job.waitResolver) {
      job.state.waitReason = undefined;
      job.state.waitMessage = undefined;
      job.state.waitUrl = undefined;
      job.state.waitRetryNotice = undefined;
      job.state.status = "collecting";
      job.state.updatedAt = Date.now();
      wakeWaiter(job, {
        action: "finish_early",
        trigger: "finish_early",
        deescalated: false,
      });
    }

    return cloneJobState(job.state);
  } catch (err) {
    if (isJobAborted()) {
      await cleanupNewContext();
      return cloneJobState(job.state);
    }
    // If newPage closed or navigation failed while escalating, tear down context cleanly
    await cleanupNewContext();
    const errMsg =
      err instanceof Error ? err.message : "切换可见浏览器窗口失败";
    job.state.escalatingToVisible = false;
    job.state.browserTransition = undefined;
    job.state.browserMode = state.context && !state.headless ? "visible" : "headless";
    job.state.windowVisible = Boolean(state.context && !state.headless);
    job.state.errorCode =
      err instanceof AppHttpError && err.code ? err.code : "escalate_failed";
    job.state.errorMessage = errMsg;
    job.state.updatedAt = Date.now();
    appendJobLog(job, "error", `切换可见浏览器窗口失败：${errMsg}`);

    // Terminate job cleanly so it never hangs in waiting_for_user
    if (RUNNING_STATUSES.has(job.state.status)) {
      job.state.status = "failed";
      job.state.waitReason = undefined;
      job.state.waitMessage = undefined;
      job.state.waitUrl = undefined;
      job.state.waitRetryNotice = undefined;
      job.state.finishedAt = Date.now();
      job.abortController.abort("escalate_failed");
      wakeWaiter(job, "cancel");
    }

    if (err instanceof AppHttpError) {
      throw err;
    }
    throw new AppHttpError(500, errMsg, "escalate_failed");
  } finally {
    releaseLock();
  }
}

async function deescalateJobToHeadless(
  job: InternalSocialCollectJob,
  trigger: "user_resume" | "window_closed",
  contextToClose?: BrowserContext | null
): Promise<void> {
  const state = getCollectorState();

  const browserStatus = detectSocialBrowser();
  if (!browserStatus.available || !browserStatus.executablePath) {
    const err = new AppHttpError(
      400,
      browserStatus.hint || "未探测到可用的本地浏览器",
      "browser_unavailable"
    );
    if (trigger === "user_resume") throw err;
    state.transitioning = "none";
    job.state.browserTransition = undefined;
    job.state.status = "failed";
    job.state.errorCode = "deescalate_failed";
    job.state.errorMessage = err.message;
    job.state.waitReason = undefined;
    job.state.waitMessage = undefined;
    job.state.waitUrl = undefined;
    job.state.waitRetryNotice = undefined;
    job.state.finishedAt = Date.now();
    job.abortController.abort("deescalate_failed");
    wakeWaiter(job, "cancel");
    return;
  }

  const exeCheck = validateBrowserExecutablePath(browserStatus.executablePath);
  if (!exeCheck.ok) {
    const err = new AppHttpError(400, exeCheck.error, "invalid_browser_executable");
    if (trigger === "user_resume") throw err;
    state.transitioning = "none";
    job.state.browserTransition = undefined;
    job.state.status = "failed";
    job.state.errorCode = "deescalate_failed";
    job.state.errorMessage = err.message;
    job.state.waitReason = undefined;
    job.state.waitMessage = undefined;
    job.state.waitUrl = undefined;
    job.state.waitRetryNotice = undefined;
    job.state.finishedAt = Date.now();
    job.abortController.abort("deescalate_failed");
    wakeWaiter(job, "cancel");
    return;
  }

  const targetUrl = resolveDeescalateTargetUrl(job);
  const isJobAborted = () =>
    job.cancelRequested || job.abortController.signal.aborted;

  let resolveTransition!: () => void;
  const transitionPromise = new Promise<void>((resolve) => {
    resolveTransition = resolve;
  });

  state.transitioning = "to_headless";
  state.transitionPromise = transitionPromise;
  job.state.browserTransition = "to_headless";
  job.state.waitRetryNotice = undefined;
  job.state.updatedAt = Date.now();
  if (trigger === "user_resume") {
    appendJobLog(job, "info", "正在关闭可见窗口并切回后台继续采集…");
  }

  let newContext: BrowserContext | null = null;
  let newPage: Page | null = null;
  let detachedNewListeners = false;
  let transitionReleased = false;

  const releaseLock = () => {
    if (transitionReleased) return;
    transitionReleased = true;
    job.state.browserTransition = undefined;
    state.transitioning = "none";
    if (state.transitionPromise === transitionPromise) {
      state.transitionPromise = null;
    }
    resolveTransition();
  };

  const cleanupNewContext = async () => {
    if (!detachedNewListeners) {
      detachedNewListeners = true;
      try {
        job.detachPopupListener?.();
      } catch {
        // Ignore
      }
      job.detachPopupListener = null;
      try {
        job.detachAdapter?.();
      } catch {
        // Ignore
      }
      job.detachAdapter = null;
      try {
        await job.detachGuard?.();
      } catch {
        // Ignore
      }
      job.detachGuard = null;
      job.detachListeners = null;
    }
    if (newContext) {
      const toClose = newContext;
      newContext = null;
      newPage = null;
      if (state.context === toClose) {
        state.context = null;
        state.page = null;
        state.headless = true;
        state.executablePath = null;
        state.dataDir = null;
      }
      await toClose.close().catch(() => {});
    }
  };

  try {
    // 1. Detach old listeners (adapter / guard / popup listener)
    try {
      job.detachPopupListener?.();
    } catch {
      // Ignore
    }
    job.detachPopupListener = null;
    try {
      job.detachAdapter?.();
    } catch {
      // Ignore
    }
    job.detachAdapter = null;
    try {
      await job.detachGuard?.();
    } catch {
      // Ignore
    }
    job.detachGuard = null;
    job.detachListeners = null;

    // 2. Close old visible context (if not already closed)
    const oldContext = contextToClose ?? state.context;
    state.context = null;
    state.page = null;
    state.headless = true;
    job.state.windowVisible = false;
    job.state.browserMode = "headless";
    if (oldContext) {
      await oldContext.close().catch(() => {});
    }

    if (isJobAborted()) {
      releaseLock();
      return;
    }

    // 3. Relaunch persistent context in headless mode (1280x860 viewport) with lock retry backoff
    const launchDataDir = getSocialBrowserDataDir();
    newContext = await launchPersistentContextWithOptions({
      launchDataDir,
      executablePath: exeCheck.realPath,
      headless: true,
      viewport: { width: 1280, height: 860 },
      retryLockDelaysMs: DEESCALATE_LOCK_RETRY_DELAYS_MS,
      allowTargetClosedRetry: true,
    });

    if (isJobAborted()) {
      await cleanupNewContext();
      releaseLock();
      return;
    }

    newPage = newContext.pages()[0] || (await newContext.newPage());
    if (isJobAborted()) {
      await cleanupNewContext();
      releaseLock();
      return;
    }

    state.context = newContext;
    state.page = newPage;
    state.headless = true;
    state.executablePath = exeCheck.realPath;
    state.dataDir = launchDataDir;

    // 4. Reuse original adapterCtx, swap in new headless page
    if (job.adapterCtx) {
      job.adapterCtx.page = newPage;
    }

    // 5. Re-attach close listeners, frame guard, and adapter listeners BEFORE navigating
    attachWindowCloseListeners(newContext, newPage);
    job.detachGuard = await attachMainFrameGuard(newPage, job);
    if (isJobAborted()) {
      await cleanupNewContext();
      releaseLock();
      return;
    }
    if (job.adapter && job.adapterCtx) {
      job.detachAdapter = job.adapter.attachListeners(job.adapterCtx);
    }
    bindJobDetachListeners(job);

    // 6. Reload target URL while shielding Douyin phase_aware listeners
    if (job.adapterCtx) {
      job.adapterCtx.isRestoringNavigation = true;
    }
    try {
      await newPage.goto(targetUrl, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
    } finally {
      if (job.adapterCtx) {
        job.adapterCtx.isRestoringNavigation = false;
      }
    }

    if (isJobAborted()) {
      await cleanupNewContext();
      releaseLock();
      return;
    }

    let finalUrl = targetUrl;
    try {
      const liveUrl = newPage.url();
      if (liveUrl && liveUrl !== "about:blank") {
        finalUrl = liveUrl;
      }
    } catch {
      // Ignore
    }

    job.state.currentUrl = finalUrl;
    job.state.windowVisible = false;
    job.state.browserMode = "headless";
    job.state.browserTransition = undefined;
    job.state.updatedAt = Date.now();

    // 7. Release transition lock BEFORE waking waiter so subsequent waitForUser / open_visible works cleanly
    releaseLock();

    // 8. Wake waiter last (synchronously update state so POST /action never returns stale waiting_for_user)
    job.state.waitReason = undefined;
    job.state.waitMessage = undefined;
    job.state.waitUrl = undefined;
    job.state.waitRetryNotice = undefined;
    job.state.status = "collecting";
    job.state.updatedAt = Date.now();
    if (job.finishEarlyRequested) {
      wakeWaiter(job, {
        action: "finish_early",
        trigger: "finish_early",
        deescalated: true,
      });
    } else {
      wakeWaiter(job, {
        action: "resume",
        trigger,
        deescalated: true,
      });
    }
  } catch (err) {
    if (isJobAborted()) {
      await cleanupNewContext();
      releaseLock();
      return;
    }

    await cleanupNewContext();
    const isLocked =
      (err instanceof AppHttpError && err.code === "profile_locked") ||
      isProfileLockError(err, { allowTargetClosed: true });
    const errCode = isLocked ? "profile_locked" : "deescalate_failed";
    const errMsg =
      err instanceof Error ? err.message : "切回后台浏览器模式失败";

    job.state.windowVisible = false;
    job.state.browserMode = "headless";
    job.state.browserTransition = undefined;
    job.state.errorCode = errCode;
    job.state.errorMessage = errMsg;
    job.state.updatedAt = Date.now();
    appendJobLog(job, "error", `切回后台浏览器失败：${errMsg}`);

    if (RUNNING_STATUSES.has(job.state.status)) {
      job.state.status = "failed";
      job.state.waitReason = undefined;
      job.state.waitMessage = undefined;
      job.state.waitUrl = undefined;
      job.state.waitRetryNotice = undefined;
      job.state.finishedAt = Date.now();
      job.abortController.abort(errCode);
      wakeWaiter(job, "cancel");
    }

    releaseLock();

    if (trigger === "user_resume") {
      if (err instanceof AppHttpError) throw err;
      throw new AppHttpError(500, errMsg, errCode);
    }
  } finally {
    releaseLock();
  }
}

export async function performJobAction(
  jobId: string,
  action:
    | "open_visible"
    | "resume"
    | "capture_current"
    | "finish_early"
    | "cancel"
    | "skip_deep_dive",
  ownerId: string,
  ownerType?: SocialCollectOwnerType
): Promise<SocialCollectJobState> {
  const state = getCollectorState();
  const job = state.jobs[jobId];
  const resolvedOwnerType: SocialCollectOwnerType = ownerType ?? "contact";
  const ownerMatched = Boolean(
    job && matchesJobOwner(job.state, resolvedOwnerType, ownerId)
  );
  if (!job || !ownerMatched) {
    throw new AppHttpError(
      404,
      "采集任务不存在或不属于当前对象",
      "job_not_found"
    );
  }

  if (action === "open_visible") {
    if (job.state.status !== "waiting_for_user") {
      throw new AppHttpError(
        409,
        "仅在任务等待人工操作时才可切换为可见浏览器窗口",
        "invalid_state"
      );
    }
    return escalateJobToVisible(job);
  }

  if (action === "skip_deep_dive") {
    if (!RUNNING_STATUSES.has(job.state.status)) {
      return cloneJobState(job.state);
    }
    if (!job.skipDeepDiveRequested) {
      job.skipDeepDiveRequested = true;
      job.deepDiveAbortController?.abort("user_skipped");
      job.state.updatedAt = Date.now();
      appendJobLog(job, "info", "用户选择跳过媒体深挖，将保留已完成内容并保存快照");
    }
    return cloneJobState(job.state);
  }

  if (action === "finish_early") {
    if (!RUNNING_STATUSES.has(job.state.status)) {
      return cloneJobState(job.state);
    }
    if (
      job.state.phase === "selecting_media" ||
      job.state.phase === "capturing_media"
    ) {
      return cloneJobState(job.state);
    }
    if (!job.finishEarlyRequested) {
      job.finishEarlyRequested = true;
      job.state.finishEarlyRequested = true;
      job.state.updatedAt = Date.now();
      job.finishEarlyController.abort("finish_early");
      appendJobLog(job, "info", "用户选择提前结束采集，正在收尾当前已获取内容…");
    }
    if (
      job.state.status === "waiting_for_user" &&
      job.waitResolver &&
      state.transitioning === "none"
    ) {
      job.state.waitReason = undefined;
      job.state.waitMessage = undefined;
      job.state.waitUrl = undefined;
      job.state.waitRetryNotice = undefined;
      job.state.status = "collecting";
      job.state.updatedAt = Date.now();
      wakeWaiter(job, {
        action: "finish_early",
        trigger: "finish_early",
        deescalated: false,
      });
    }
    return cloneJobState(job.state);
  }

  if (action === "cancel") {
    if (!RUNNING_STATUSES.has(job.state.status)) {
      return cloneJobState(job.state);
    }
    job.cancelRequested = true;
    job.abortController.abort("cancelled");
    job.deepDiveAbortController?.abort("cancelled");
    wakeWaiter(job, "cancel");
    try {
      job.detachListeners?.();
    } catch {
      // Ignore detach errors
    }
    job.state.status = "cancelled";
    job.state.waitReason = undefined;
    job.state.waitMessage = undefined;
    job.state.waitUrl = undefined;
    job.state.waitRetryNotice = undefined;
    job.state.browserTransition = undefined;
    job.state.errorCode = "cancelled";
    job.state.errorMessage = "采集任务已取消";
    job.state.finishedAt = Date.now();
    job.state.updatedAt = Date.now();
    appendJobLog(job, "warn", "用户已取消采集任务");
    // Do NOT clear state.activeJobId here; runCollectJobInBackground's finally releases it.
    return cloneJobState(job.state);
  }

  if (state.transitioning !== "none" || state.transitionPromise || state.sessionOpPromise) {
    throw new AppHttpError(
      409,
      "内建浏览器正在切换窗口模式，请稍候再试。",
      "browser_escalating"
    );
  }
  if (job.state.status !== "waiting_for_user" || !job.waitResolver) {
    throw new AppHttpError(
      409,
      "当前任务不在等待人工操作状态，无法执行此操作",
      "invalid_state"
    );
  }

  if (action === "resume") {
    if (!state.headless && !job.forceVisible && !job.isDebugMode) {
      await deescalateJobToHeadless(job, "user_resume");
      return cloneJobState(job.state);
    }
    // Debug mode or already headless: wake directly without toggling browser mode
    job.state.waitReason = undefined;
    job.state.waitMessage = undefined;
    job.state.waitUrl = undefined;
    job.state.waitRetryNotice = undefined;
    job.state.status = "collecting";
    job.state.updatedAt = Date.now();
    wakeWaiter(job, {
      action: "resume",
      trigger: "user_resume",
      deescalated: false,
    });
    return cloneJobState(job.state);
  }

  // capture_current: NEVER deescalate, capture directly on current visible page
  job.state.waitReason = undefined;
  job.state.waitMessage = undefined;
  job.state.waitUrl = undefined;
  job.state.waitRetryNotice = undefined;
  job.state.status = "collecting";
  job.state.updatedAt = Date.now();
  wakeWaiter(job, {
    action: "capture_current",
    trigger: "capture_current",
    deescalated: false,
  });
  return cloneJobState(job.state);
}

function validateDebugBrowserUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === "about:blank") return "about:blank";
  if (!isAllowedPlatformUrl(trimmed)) {
    throw new AppHttpError(
      400,
      "调试浏览器仅支持 about:blank 或已支持的社交媒体平台官方域名",
      "invalid_url"
    );
  }
  return new URL(trimmed).toString();
}

export async function openDebugBrowserWindow(url?: string): Promise<{
  browser: SocialBrowserRuntimeStatus;
  url: string;
}> {
  const { debugMode } = await getUiPreferences();
  if (!debugMode) {
    throw new AppHttpError(
      403,
      "请先在设置中开启调试模式后再打开调试浏览器窗口。",
      "debug_mode_required"
    );
  }

  const state = getCollectorState();
  if (state.closingPromise) {
    throw new AppHttpError(
      409,
      "内建浏览器正在关闭中，请稍候重试。",
      "browser_closing"
    );
  }
  if (state.transitioning !== "none" || state.transitionPromise) {
    throw new AppHttpError(
      409,
      "内建浏览器正在切换窗口模式，请稍候重试。",
      "browser_escalating"
    );
  }
  if (state.activeJobId) {
    const active = state.jobs[state.activeJobId];
    if (active && RUNNING_STATUSES.has(active.state.status)) {
      throw new AppHttpError(
        409,
        "当前已有正在进行的采集任务，请勿在任务运行时打开独立调试窗口。",
        "busy"
      );
    }
  }

  const targetUrl = url ? validateDebugBrowserUrl(url) : undefined;
  const browserStatus = detectSocialBrowser();
  if (!browserStatus.available || !browserStatus.executablePath) {
    throw new AppHttpError(
      400,
      browserStatus.hint || "未探测到可用的本地浏览器",
      "browser_unavailable"
    );
  }

  // If a headless context is lingering idle, close it before opening visible debug window
  if (state.context && state.headless) {
    await closeSocialBrowser().catch(() => {});
  }

  const { page } = await ensureBrowserContextAndPage(browserStatus, undefined, {
    headless: false,
  });

  if (targetUrl) {
    await page.goto(targetUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
  }
  void page.bringToFront().catch(() => {});
  scheduleIdleClose();

  return {
    browser: detectSocialBrowser(),
    url: page.url(),
  };
}

export async function closeSocialBrowser(): Promise<{
  closed: boolean;
  browser: SocialBrowserRuntimeStatus;
}> {
  const state = getCollectorState();
  clearIdleTimer();

  if (state.transitionPromise) {
    try {
      await state.transitionPromise;
    } catch {
      // Proceed to close whatever context remains
    }
  }

  if (state.closingPromise) {
    const closed = await state.closingPromise;
    return { closed, browser: detectSocialBrowser() };
  }

  if (state.loginSessionPlatform && state.context) {
    await probeAndPersistLoginHintsFromContext(state.context).catch(() => {});
  }
  await detachLoginSessionGuard();

  const ctx = state.context;
  if (!ctx) {
    return { closed: false, browser: detectSocialBrowser() };
  }

  state.closing = true;
  const closingTask = (async (): Promise<boolean> => {
    if (state.activeJobId) {
      const job = state.jobs[state.activeJobId];
      if (job && RUNNING_STATUSES.has(job.state.status)) {
        job.cancelRequested = true;
        job.abortController.abort("browser_closed");
        job.deepDiveAbortController?.abort("browser_closed");
        wakeWaiter(job, "cancel");
        try {
          job.detachListeners?.();
        } catch {
          // Ignore detach errors
        }
      }
    }

    try {
      await ctx.close();
    } catch {
      // Ignore close errors
    } finally {
      if (state.context === ctx) {
        state.context = null;
        state.page = null;
        state.headless = true;
        state.executablePath = null;
        state.dataDir = null;
      }
      clearLoginSessionGuardSync();
      state.closing = false;
      state.closingPromise = null;
    }

    return true;
  })();

  state.closingPromise = closingTask;
  const closed = await closingTask;
  return { closed, browser: detectSocialBrowser() };
}

// ==========================================
// Manual Platform Login Session Management
// ==========================================

const ALL_COOKIE_URLS: string[] = Array.from(
  new Set([
    ...SOCIAL_PLATFORM_COOKIE_URLS.douyin,
    ...SOCIAL_PLATFORM_COOKIE_URLS.xiaohongshu,
    ...SOCIAL_PLATFORM_COOKIE_URLS.weibo,
  ])
);

function clearLoginSessionGuardSync(): void {
  const state = getCollectorState();
  if (state.loginNavThrottleTimer) {
    clearTimeout(state.loginNavThrottleTimer);
    state.loginNavThrottleTimer = null;
  }
  const detach = state.loginGuardDetach;
  state.loginGuardDetach = null;
  state.loginSessionPlatform = null;
  if (detach) {
    void detach().catch(() => {});
  }
}

async function detachLoginSessionGuard(): Promise<void> {
  const state = getCollectorState();
  if (state.loginNavThrottleTimer) {
    clearTimeout(state.loginNavThrottleTimer);
    state.loginNavThrottleTimer = null;
  }
  const detach = state.loginGuardDetach;
  state.loginGuardDetach = null;
  state.loginSessionPlatform = null;
  if (detach) {
    await detach().catch(() => {});
  }
}

async function probeAndPersistLoginHintsFromContext(
  ctx: BrowserContext
): Promise<Record<SocialPlatform, SocialPlatformSessionInfo>> {
  const state = getCollectorState();
  const cookies = await ctx.cookies(ALL_COOKIE_URLS);
  const now = Date.now();
  const hints: Record<SocialPlatform, SocialPlatformSessionInfo> = {
    douyin: {
      status: detectPlatformLoginFromCookies("douyin", cookies)
        ? "logged_in"
        : "logged_out",
      checkedAt: now,
    },
    xiaohongshu: {
      status: detectPlatformLoginFromCookies("xiaohongshu", cookies)
        ? "logged_in"
        : "logged_out",
      checkedAt: now,
    },
    weibo: {
      status: detectPlatformLoginFromCookies("weibo", cookies)
        ? "logged_in"
        : "logged_out",
      checkedAt: now,
    },
  };
  state.cachedLoginHints = hints;
  state.lastLoginHintProbeAt = now;
  await saveSocialLoginHints(hints).catch(() => {});
  return hints;
}

function scheduleThrottledLoginProbe(ctx: BrowserContext): void {
  const state = getCollectorState();
  if (state.loginNavThrottleTimer) return;
  const elapsed = Date.now() - state.lastLoginHintProbeAt;
  const waitMs = elapsed >= 2000 ? 300 : 2000 - elapsed;
  const timer = setTimeout(() => {
    const s = getCollectorState();
    s.loginNavThrottleTimer = null;
    if (s.context === ctx && s.loginSessionPlatform) {
      void probeAndPersistLoginHintsFromContext(ctx).catch(() => {});
    }
  }, waitMs);
  if (typeof timer.unref === "function") {
    timer.unref();
  }
  state.loginNavThrottleTimer = timer;
}

async function attachLoginWindowGuard(
  ctx: BrowserContext,
  page: Page,
  platform: SocialPlatform
): Promise<() => Promise<void>> {
  const routeHandler = async (route: Route) => {
    const req = route.request();
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) {
      const reqUrl = req.url();
      if (
        reqUrl &&
        reqUrl !== "about:blank" &&
        !isAllowedPlatformUrl(reqUrl, platform)
      ) {
        await route.abort("blockedbyclient").catch(() => {});
        return;
      }
    }
    await route.continue().catch(() => {});
  };

  const onFrameNavigated = (frame: Frame) => {
    if (frame !== page.mainFrame()) return;
    const url = frame.url();
    if (!url || url === "about:blank") return;
    if (!isAllowedPlatformUrl(url, platform)) {
      void page.goto(SOCIAL_LOGIN_ENTRY_URLS[platform]).catch(() => {});
      return;
    }
    scheduleThrottledLoginProbe(ctx);
  };

  await page.route("**/*", routeHandler);
  page.on("framenavigated", onFrameNavigated);

  let detached = false;
  const pollTimer = setInterval(() => {
    if (detached) return;
    const s = getCollectorState();
    if (
      s.context === ctx &&
      s.loginSessionPlatform === platform &&
      !s.closingPromise
    ) {
      void probeAndPersistLoginHintsFromContext(ctx).catch(() => {});
    }
  }, 2000);
  if (typeof pollTimer.unref === "function") {
    pollTimer.unref();
  }

  return async () => {
    if (detached) return;
    detached = true;
    clearInterval(pollTimer);
    page.off("framenavigated", onFrameNavigated);
    await page.unroute("**/*", routeHandler).catch(() => {});
  };
}

function getBusyInfo(): {
  busy: boolean;
  busyReason?: "collect_job" | "transitioning" | "closing";
} {
  const state = getCollectorState();
  if (state.closingPromise) {
    return { busy: true, busyReason: "closing" };
  }
  if (
    state.transitioning !== "none" ||
    state.transitionPromise ||
    state.sessionOpPromise
  ) {
    return { busy: true, busyReason: "transitioning" };
  }
  if (state.activeJobId) {
    const active = state.jobs[state.activeJobId];
    if (active && RUNNING_STATUSES.has(active.state.status)) {
      return { busy: true, busyReason: "collect_job" };
    }
  }
  return { busy: false };
}

export async function getSocialSessionsStatus(): Promise<SocialSessionsStatusResponse> {
  const state = getCollectorState();
  const busyInfo = getBusyInfo();
  let platforms: Record<SocialPlatform, SocialPlatformSessionInfo>;
  let canDetectStatus = false;

  if (state.context && !state.closingPromise) {
    try {
      platforms = await probeAndPersistLoginHintsFromContext(state.context);
      canDetectStatus = true;
    } catch {
      platforms =
        state.cachedLoginHints ?? (await loadSocialLoginHints());
      canDetectStatus = SOCIAL_LOGIN_PLATFORMS.some(
        (p) => platforms[p].checkedAt !== null
      );
    }
  } else {
    platforms =
      state.cachedLoginHints ?? (await loadSocialLoginHints());
    state.cachedLoginHints = platforms;
    canDetectStatus = SOCIAL_LOGIN_PLATFORMS.some(
      (p) => platforms[p].checkedAt !== null
    );
  }

  return {
    browser: detectSocialBrowser(),
    busy: busyInfo.busy,
    ...(busyInfo.busyReason ? { busyReason: busyInfo.busyReason } : {}),
    activeLoginPlatform: state.loginSessionPlatform,
    canDetectStatus,
    platforms,
  };
}

export async function openSocialLoginSession(
  platform: SocialPlatform
): Promise<SocialSessionLoginResponse> {
  const state = getCollectorState();
  const busyInfo = getBusyInfo();
  if (busyInfo.busy) {
    throw new AppHttpError(
      409,
      busyInfo.busyReason === "collect_job"
        ? "当前正在读取 TA 的主页，请等完成后再登录。"
        : "浏览器正在切换或关闭中，请稍候再试。",
      "busy"
    );
  }

  const browserStatus = detectSocialBrowser();
  if (!browserStatus.available || !browserStatus.executablePath) {
    throw new AppHttpError(
      400,
      browserStatus.hint || "未探测到可用的本地浏览器，请先安装 Chrome 或 Edge。",
      "browser_unavailable"
    );
  }

  const exeCheck = validateBrowserExecutablePath(browserStatus.executablePath);
  if (!exeCheck.ok) {
    throw new AppHttpError(400, exeCheck.error, "invalid_browser_executable");
  }

  const opPromise = (async (): Promise<SocialSessionLoginResponse> => {
    clearIdleTimer();
    registerProcessHooksOnce();

    // Close idle headless context before launching visible window with address bar
    if (state.context && state.headless) {
      await closeSocialBrowser().catch(() => {});
    }

    let context: BrowserContext;
    let page: Page;

    if (state.context && !state.headless) {
      context = state.context;
      const existingPages = context.pages();
      page =
        state.page && !state.page.isClosed()
          ? state.page
          : existingPages.find((p) => !p.isClosed()) || (await context.newPage());
      state.page = page;
      attachWindowCloseListeners(context, page);
    } else {
      const launchDataDir = getSocialBrowserDataDir();
      context = await launchPersistentContextWithOptions({
        launchDataDir,
        executablePath: exeCheck.realPath,
        headless: false,
        args: NORMAL_VISIBLE_WINDOW_ARGS,
        viewport: null,
        retryLockDelaysMs: ESCALATE_LOCK_RETRY_DELAYS_MS,
        allowTargetClosedRetry: true,
      });
      page = context.pages()[0] || (await context.newPage());
      state.context = context;
      state.page = page;
      state.headless = false;
      state.executablePath = exeCheck.realPath;
      state.dataDir = launchDataDir;
      attachWindowCloseListeners(context, page);
    }

    try {
      // Detach any old platform guard before attaching new platform guard
      await detachLoginSessionGuard();
      state.loginSessionPlatform = platform;
      state.loginGuardDetach = await attachLoginWindowGuard(context, page, platform);

      await page.goto(SOCIAL_LOGIN_ENTRY_URLS[platform], {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      void page.bringToFront().catch(() => {});
    } finally {
      if (state.context === context) {
        scheduleIdleClose();
      }
    }

    let status: SocialPlatformSessionInfo["status"] = "unknown";
    try {
      const hints = await probeAndPersistLoginHintsFromContext(context);
      status = hints[platform].status;
    } catch {
      status = "unknown";
    }

    return {
      ok: true,
      platform,
      opened: true,
      status,
      activeLoginPlatform: state.loginSessionPlatform,
    };
  })();

  state.sessionOpPromise = opPromise;
  try {
    return await opPromise;
  } finally {
    if (state.sessionOpPromise === opPromise) {
      state.sessionOpPromise = null;
    }
  }
}

export async function closeSocialLoginSession(): Promise<SocialSessionsStatusResponse> {
  const state = getCollectorState();
  const prev = state.sessionOpPromise;
  const opPromise = (async (): Promise<void> => {
    if (prev) {
      await prev.catch(() => {});
    }
    if (state.context && !state.closingPromise) {
      await probeAndPersistLoginHintsFromContext(state.context).catch(() => {});
    }
    await detachLoginSessionGuard();
    await closeSocialBrowser().catch(() => {});
  })();

  state.sessionOpPromise = opPromise;
  try {
    await opPromise;
  } finally {
    if (state.sessionOpPromise === opPromise) {
      state.sessionOpPromise = null;
    }
  }
  return getSocialSessionsStatus();
}

export async function clearSocialBrowserDirectorySafe(): Promise<number> {
  const state = getCollectorState();
  await closeSocialBrowser().catch(() => {});
  const browserDataDir = resolveSocialBrowserDataDirPath();
  const protectedPaths = [
    resolveUploadDirPath(),
    path.join(getDataRootDir(), "backups"),
  ];
  const safeReal = assertSafeSubdirInsideDataRoot(
    browserDataDir,
    "社交浏览器数据",
    protectedPaths
  );
  let deleted = 0;
  if (safeReal) {
    deleted = await removeDirectoryTreeSafe(safeReal, { removeRoot: true });
  }
  const now = Date.now();
  const clearedHints = defaultSocialLoginHints("logged_out", now);
  state.cachedLoginHints = clearedHints;
  await saveSocialLoginHints(clearedHints).catch(() => {});
  return deleted;
}

export async function clearSocialLoginSession(
  platform: SocialPlatform | "all"
): Promise<SocialSessionsStatusResponse> {
  const state = getCollectorState();
  const busyInfo = getBusyInfo();
  if (busyInfo.busy) {
    throw new AppHttpError(
      409,
      busyInfo.busyReason === "collect_job"
        ? "当前正在读取 TA 的主页，请等完成后再清除登录状态。"
        : "浏览器正在切换或关闭中，请稍候再试。",
      "busy"
    );
  }

  const opPromise = (async (): Promise<void> => {
    if (platform === "all") {
      await clearSocialBrowserDirectorySafe();
      return;
    }

    const domainRe = SOCIAL_PLATFORM_COOKIE_DOMAIN_REGEX[platform];
    const platformOrigins = SOCIAL_PLATFORM_COOKIE_URLS[platform];
    const wasRunning = Boolean(state.context);
    let tempContext: BrowserContext | null = null;
    let targetContext: BrowserContext | null = state.context;

    try {
      if (!targetContext) {
        const browserStatus = detectSocialBrowser();
        if (browserStatus.available && browserStatus.executablePath) {
          const exeCheck = validateBrowserExecutablePath(browserStatus.executablePath);
          if (exeCheck.ok) {
            const launchDataDir = getSocialBrowserDataDir();
            tempContext = await launchPersistentContextWithOptions({
              launchDataDir,
              executablePath: exeCheck.realPath,
              headless: true,
              retryLockDelaysMs: ESCALATE_LOCK_RETRY_DELAYS_MS,
            });
            targetContext = tempContext;
          }
        }
      }

      if (!targetContext) {
        throw new AppHttpError(
          400,
          "未探测到可用的本地浏览器，无法单独清除该平台登录状态，请改用「清除全部登录状态」。",
          "browser_unavailable"
        );
      }

      // Navigate away if the active login page is currently on the platform being cleared
      if (wasRunning && state.page && !state.page.isClosed()) {
        const curUrl = state.page.url();
        if (curUrl && isAllowedPlatformUrl(curUrl, platform)) {
          await state.page.goto("about:blank").catch(() => {});
        }
      }

      // 1. Clear cookies matching platform auth domains
      await targetContext.clearCookies({ domain: domainRe }).catch(() => {});

      // 2. Clear origin WebStorage / IndexedDB / Cache via CDP
      const storagePage =
        targetContext.pages().find((p) => !p.isClosed()) ||
        (await targetContext.newPage());
      let cdp: CDPSession | null = null;
      try {
        cdp = await targetContext.newCDPSession(storagePage);
        for (const origin of platformOrigins) {
          await cdp
            .send("Storage.clearDataForOrigin", {
              origin,
              storageTypes:
                "cookies,local_storage,indexeddb,cache_storage,service_workers",
            })
            .catch(() => {});
        }
      } finally {
        if (cdp) {
          await cdp.detach().catch(() => {});
        }
      }

      if (wasRunning) {
        await probeAndPersistLoginHintsFromContext(targetContext).catch(() => {});
      }
    } finally {
      if (tempContext) {
        await tempContext.close().catch(() => {});
      }
    }

    const prev = state.cachedLoginHints ?? (await loadSocialLoginHints());
    const nextHints: Record<SocialPlatform, SocialPlatformSessionInfo> = {
      ...prev,
      [platform]: {
        status: "logged_out",
        checkedAt: Date.now(),
      },
    };
    state.cachedLoginHints = nextHints;
    await saveSocialLoginHints(nextHints).catch(() => {});
  })();

  state.sessionOpPromise = opPromise;
  try {
    await opPromise;
  } finally {
    if (state.sessionOpPromise === opPromise) {
      state.sessionOpPromise = null;
    }
  }

  return getSocialSessionsStatus();
}
