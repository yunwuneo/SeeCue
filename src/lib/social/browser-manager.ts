import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BrowserContext, Frame, Page, Route } from "playwright-core";
import { getSocialBrowserDataDir, resolveSocialBrowserDataDirPath } from "@/db";
import {
  createSocialSnapshot,
  getSocialMediaAnalysisSettings,
} from "@/db/repositories";
import { validateBrowserExecutablePath } from "@/lib/env-config";
import { AppHttpError } from "@/lib/http";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  SocialBrowserRuntimeStatus,
  SocialBusyJobSummary,
  SocialCollectJobState,
  SocialCollectLogEntry,
  SocialCollectOwnerType,
  SocialCollectPhase,
  SocialCollectWaitReason,
  SocialProfileCollection,
  SocialSectionKey,
  SocialSectionStatus,
} from "@/types/domain";
import { getSocialAdapter } from "./adapters";
import { CollectAbortedError } from "./adapters/common";
import {
  createInitialAdapterStore,
  type EphemeralItemMedia,
} from "./adapters/types";
import { captureSelectedSocialMedia } from "./media-capture";
import { selectSocialItemsForDeepDive } from "./media-selector";
import { isAllowedPlatformUrl, SOCIAL_PLATFORM_META } from "./url-client";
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

interface InternalSocialCollectJob {
  state: SocialCollectJobState;
  abortController: AbortController;
  deepDiveAbortController?: AbortController;
  waitResolver: ((action: "resume" | "capture_current" | "cancel") => void) | null;
  detachListeners: (() => void) | null;
  cancelRequested: boolean;
  captureRequested: boolean;
  skipDeepDiveRequested: boolean;
  disallowedHostError: string | null;
}

interface CollectorGlobalState {
  context: BrowserContext | null;
  page: Page | null;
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
}

declare global {
  var __newMeetSocialCollector: CollectorGlobalState | undefined;
}

function getCollectorState(): CollectorGlobalState {
  if (!globalThis.__newMeetSocialCollector) {
    globalThis.__newMeetSocialCollector = {
      context: null,
      page: null,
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
    };
  } else {
    const s = globalThis.__newMeetSocialCollector;
    if (s.closingPromise === undefined) s.closingPromise = null;
    if (s.dataDir === undefined) s.dataDir = null;
    if (!s.contextCloseListeners) s.contextCloseListeners = new WeakMap();
    if (!s.pageCloseListeners) s.pageCloseListeners = new WeakMap();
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
    ...(state.snapshot ? { snapshot: state.snapshot } : {}),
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

function findPlaywrightChromiumCandidates(): string[] {
  const candidates: string[] = [];
  const platform = process.platform;
  let cacheRoot = "";
  let subPaths: string[] = [];

  if (platform === "win32") {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    cacheRoot = path.join(localAppData, "ms-playwright");
    subPaths = [
      path.join("chrome-win64", "chrome.exe"),
      path.join("chrome-win", "chrome.exe"),
    ];
  } else if (platform === "darwin") {
    cacheRoot = path.join(os.homedir(), "Library", "Caches", "ms-playwright");
    subPaths = [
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
    if (!fs.existsSync(cacheRoot)) return [];
    const entries = fs
      .readdirSync(cacheRoot, { withFileTypes: true })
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
  source: "chrome" | "edge";
  name: string;
  paths: string[];
}> {
  if (process.platform === "win32") {
    const pf = process.env.ProgramFiles || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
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
    return [
      {
        source: "chrome",
        name: "Google Chrome",
        paths: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
      },
      {
        source: "edge",
        name: "Microsoft Edge",
        paths: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
      },
    ];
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
  const windowOpen = Boolean(state.context);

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
        windowOpen,
      };
    }
    return {
      available: false,
      dataDir,
      windowOpen,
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
              windowOpen,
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
            windowOpen,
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
    windowOpen,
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

function isProfileLockError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("singleton") ||
    msg.includes("processsingleton") ||
    msg.includes("user data directory is already in use") ||
    msg.includes("profile appears to be in use") ||
    msg.includes("lock file")
  );
}

class CaptureCurrentSignal extends Error {
  constructor() {
    super("capture_current");
    this.name = "CaptureCurrentSignal";
  }
}

function wakeWaiter(
  job: InternalSocialCollectJob,
  action: "resume" | "capture_current" | "cancel"
): void {
  if (job.waitResolver) {
    const resolver = job.waitResolver;
    job.waitResolver = null;
    resolver(action);
  }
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

function abortActiveJobOnPageClose(): void {
  const state = getCollectorState();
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
  const closingByUs = state.closing;
  const activeId = state.activeJobId;
  state.context = null;
  state.page = null;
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

async function ensureBrowserContextAndPage(
  browserStatus: SocialBrowserRuntimeStatus,
  signal?: AbortSignal
): Promise<{ context: BrowserContext; page: Page }> {
  const state = getCollectorState();
  clearIdleTimer();
  registerProcessHooksOnce();

  if (state.closingPromise) {
    await state.closingPromise;
  }

  if (signal?.aborted) {
    throw new CollectAbortedError();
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
      state.page = newPage;
      attachWindowCloseListeners(state.context, newPage);
      return { context: state.context, page: newPage };
    } catch {
      // Context went stale; reset and relaunch
      state.context = null;
      state.page = null;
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
  const { chromium } = await import("playwright-core");

  let context: BrowserContext;
  try {
    context = await chromium.launchPersistentContext(launchDataDir, {
      executablePath: exeCheck.realPath,
      headless: false,
      viewport: { width: 1280, height: 860 },
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    });
  } catch (err) {
    if (isProfileLockError(err)) {
      throw new AppHttpError(
        409,
        "内建浏览器登录目录正在被另一个进程占用，请先关闭已打开的采集浏览器窗口，或点击“关闭浏览器”后重试。",
        "profile_locked"
      );
    }
    throw new AppHttpError(
      500,
      `启动内建浏览器失败：${err instanceof Error ? err.message : String(err)}`,
      "browser_launch_failed"
    );
  }

  const existingPages = context.pages();
  const page = existingPages[0] || (await context.newPage());

  state.context = context;
  state.page = page;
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
    const currentState = getCollectorState();
    if (currentState.context === context) {
      handleUnexpectedWindowClose();
    }
  };
  context.on("close", onContextClose);
  state.contextCloseListeners.set(context, onContextClose);

  const prevPageListener = state.pageCloseListeners.get(page);
  if (prevPageListener) {
    page.off("close", prevPageListener);
  }
  const onPageClose = () => {
    const currentState = getCollectorState();
    const wasMainPage = currentState.page === page;
    if (wasMainPage) {
      currentState.page = null;
    }
    if (wasMainPage && currentState.activeJobId) {
      abortActiveJobOnPageClose();
    } else if (currentState.activeJobId) {
      const remaining =
        currentState.context?.pages().filter((p) => !p.isClosed()) || [];
      if (remaining.length === 0) {
        handleUnexpectedWindowClose();
      }
    }
  };
  page.on("close", onPageClose);
  state.pageCloseListeners.set(page, onPageClose);
}

async function attachMainFrameGuard(
  page: Page,
  job: InternalSocialCollectJob
): Promise<() => Promise<void>> {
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

    job.state.currentUrl = url;
    job.state.updatedAt = Date.now();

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
    }
  | {
      ownerType: "self";
      selfProfileId?: string;
      ownerLabel?: string;
      inputText: string;
      selectedIndex?: number;
      sections?: Partial<Record<SocialSectionKey, boolean>>;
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

  // SYNCHRONOUS concurrency lock BEFORE any await to prevent race conditions
  if (state.closingPromise) {
    throw new AppHttpError(
      409,
      "内建浏览器正在关闭中，请稍候再启动新的采集任务。",
      "browser_closing"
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
    waitResolver: null,
    detachListeners: null,
    cancelRequested: false,
    captureRequested: false,
    skipDeepDiveRequested: false,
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
  for (const w of resolved.warnings) {
    appendJobLog(job, "warn", w);
  }
  appendJobLog(
    job,
    "info",
    `已识别平台：${meta.label}，准备使用 ${browserStatus.browserName || "本地浏览器"} 打开`
  );

  // Start background collection task without blocking HTTP 202 response
  void runCollectJobInBackground(job, browserStatus);

  return cloneJobState(job.state);
}

async function runCollectJobInBackground(
  job: InternalSocialCollectJob,
  browserStatus: SocialBrowserRuntimeStatus
): Promise<void> {
  let detachGuard: (() => Promise<void>) | null = null;
  let detachAdapter: (() => void) | null = null;
  const ephemeralMedia = new Map<string, EphemeralItemMedia>();

  try {
    if (job.abortController.signal.aborted || job.cancelRequested) {
      throw new CollectAbortedError();
    }

    const { context, page } = await ensureBrowserContextAndPage(
      browserStatus,
      job.abortController.signal
    );
    if (job.abortController.signal.aborted || job.cancelRequested) {
      throw new CollectAbortedError();
    }

    const adapter = getSocialAdapter(job.state.platform);
    const store = createInitialAdapterStore();

    const adapterCtx = {
      page,
      platform: job.state.platform,
      ownerType: job.state.ownerType,
      ephemeralMedia,
      inputUrl: job.state.inputUrl,
      resolvedUrl: job.state.resolvedUrl || job.state.inputUrl,
      requestedSections: { ...job.state.requestedSections },
      signal: job.abortController.signal,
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
      waitForUser: async (
        reason: SocialCollectWaitReason,
        message: string
      ): Promise<"resume"> => {
        if (job.abortController.signal.aborted || job.cancelRequested) {
          throw new CollectAbortedError();
        }

        // Synchronously mount waitResolver and abort listener BEFORE publishing waiting_for_user
        let onAbort: (() => void) | null = null;
        const waitPromise = new Promise<"resume" | "capture_current" | "cancel">(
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
        job.state.currentUrl = page.url();
        appendJobLog(job, "warn", message);

        // Bring browser window to foreground non-blockingly so we never await before waitResolver mount
        void page.bringToFront().catch(() => {});

        let action: "resume" | "capture_current" | "cancel";
        try {
          action = await waitPromise;
        } finally {
          if (onAbort) {
            job.abortController.signal.removeEventListener("abort", onAbort);
          }
          job.waitResolver = null;
        }

        job.state.waitReason = undefined;
        job.state.waitMessage = undefined;
        if (
          action === "cancel" ||
          job.abortController.signal.aborted ||
          job.cancelRequested
        ) {
          throw new CollectAbortedError();
        }
        if (action === "capture_current") {
          job.captureRequested = true;
          job.state.status = "collecting";
          appendJobLog(job, "info", "用户选择立即抓取当前页面内容");
          throw new CaptureCurrentSignal();
        }
        job.state.status = "collecting";
        appendJobLog(job, "info", "用户已确认处理完成，继续采集…");
        return "resume";
      },
    };

    // IMPORTANT: Attach frame route/navigation guard & passive JSON listeners BEFORE page.goto()
    detachGuard = await attachMainFrameGuard(page, job);
    detachAdapter = adapter.attachListeners(adapterCtx);
    job.detachListeners = () => {
      detachAdapter?.();
      void detachGuard?.();
    };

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
      const { settings: mediaSettings } = getSocialMediaAnalysisSettings();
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
            captureResult = await captureSelectedSocialMedia({
              context,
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

    const snapshot = createSocialSnapshot({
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

    job.state.snapshotId = snapshot.id;
    job.state.snapshot = snapshot;
    job.state.status = "completed";
    job.state.finishedAt = Date.now();
    job.state.updatedAt = Date.now();
    const recommendsLogPart =
      snapshot.platform === "douyin"
        ? `，推荐 ${snapshot.sections.recommends.items.length} 条`
        : "";
    appendJobLog(
      job,
      "info",
      `采集完成并已保存快照（作品/笔记 ${snapshot.sections.posts.items.length} 条${recommendsLogPart}，喜欢/赞 ${snapshot.sections.likes.items.length} 条，收藏 ${snapshot.sections.favorites.items.length} 条）`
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
      detachAdapter?.();
    } catch {
      // Ignore
    }
    try {
      await detachGuard?.();
    } catch {
      // Ignore
    }
    job.detachListeners = null;
    finalizeActiveJobIfMatches(job.state.jobId);
  }
}

export async function performJobAction(
  jobId: string,
  action: "resume" | "capture_current" | "cancel" | "skip_deep_dive",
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
    job.state.errorCode = "cancelled";
    job.state.errorMessage = "采集任务已取消";
    job.state.finishedAt = Date.now();
    job.state.updatedAt = Date.now();
    appendJobLog(job, "warn", "用户已取消采集任务");
    // Do NOT clear state.activeJobId here; runCollectJobInBackground's finally releases it.
    return cloneJobState(job.state);
  }

  if (job.state.status !== "waiting_for_user" || !job.waitResolver) {
    throw new AppHttpError(
      409,
      "当前任务不在等待人工操作状态，无法执行此操作",
      "invalid_state"
    );
  }

  // Synchronously transition state before waking the waiter
  job.state.waitReason = undefined;
  job.state.waitMessage = undefined;
  job.state.status = "collecting";
  job.state.updatedAt = Date.now();
  wakeWaiter(job, action);
  return cloneJobState(job.state);
}

export async function closeSocialBrowser(): Promise<{
  closed: boolean;
  browser: SocialBrowserRuntimeStatus;
}> {
  const state = getCollectorState();
  clearIdleTimer();

  if (state.closingPromise) {
    const closed = await state.closingPromise;
    return { closed, browser: detectSocialBrowser() };
  }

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
        state.executablePath = null;
        state.dataDir = null;
      }
      state.closing = false;
      state.closingPromise = null;
    }

    return true;
  })();

  state.closingPromise = closingTask;
  const closed = await closingTask;
  return { closed, browser: detectSocialBrowser() };
}
