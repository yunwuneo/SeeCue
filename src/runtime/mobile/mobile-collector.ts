import { addPluginListener, invoke, type PluginListener } from "@tauri-apps/api/core";
import {
  createSocialSnapshot,
  getAppSettingsSnapshot,
  saveMediaAssetBuffer,
} from "@/db/repositories";
import { base64ToBytes, newEntityId } from "@/lib/bytes";
import { PLATFORM_MEDIA_ALLOWED_DOMAINS } from "@/lib/social/media-security";
import { selectSocialItemsForDeepDive } from "@/lib/social/media-selector";
import {
  DEFAULT_MAX_ITEMS_PER_SECTION,
  parseCapturedSocialData,
  type EphemeralItemMedia,
  type MobileCapturedApiResponse,
  type MobileCapturedPayload,
} from "@/lib/social/parsers";
import {
  isAllowedPlatformUrl,
  normalizePlatformProfileUrl,
  parseSocialInput,
  SOCIAL_PLATFORM_META,
} from "@/lib/social/url-client";
import {
  defaultSocialLoginHints,
  saveSocialLoginHints,
  type SocialPlatformSessionInfo,
  type SocialSessionLoginResponse,
  type SocialSessionsStatusResponse,
} from "@/lib/social/session-hints";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  SocialBrowserRuntimeStatus,
  SocialBusyJobSummary,
  SocialCapturedMediaRef,
  SocialCollectJobState,
  SocialCollectOwnerType,
  SocialCollectSectionProgress,
  SocialPlatform,
  SocialSectionKey,
  SocialSectionResult,
} from "@/types/domain";

export interface MobileCollectorStatusResult {
  browser: SocialBrowserRuntimeStatus;
  activeJob: SocialCollectJobState | null;
  job: SocialCollectJobState | null;
  busyWithOtherContact: SocialBusyJobSummary | null;
}

export interface MobileStartCollectParams {
  ownerType: SocialCollectOwnerType;
  contactId?: string;
  contactNickname?: string;
  selfProfileId?: string;
  ownerLabel?: string;
  inputText: string;
  selectedIndex?: number;
  sections?: Partial<Record<SocialSectionKey, boolean>>;
  maxItemsPerSection?: number | null;
  forceVisible?: boolean;
}

interface PluginStatusResponse {
  available: boolean;
  webviewVersion?: string | null;
  browserRunning?: boolean;
  windowVisible?: boolean;
  activeLoginPlatform?: SocialPlatform | null;
}

interface PluginLoginStatusResponse {
  douyin: boolean;
  xiaohongshu: boolean;
  weibo: boolean;
}

interface PluginLoginClosedEvent {
  platform: SocialPlatform;
  loggedIn: boolean;
}

interface PluginResolveUrlResponse {
  resolvedUrl: string;
  finalHost: string;
}

interface PluginFetchMediaResponse {
  mimeType: string;
  ext: string;
  dataBase64: string;
  byteSize: number;
}

interface PluginGetCookiesResponse {
  cookies: string;
}

interface PluginApiEvent {
  jobId: string;
  url: string;
  status: number;
  bodyText: string;
  pageUrl?: string;
  postData?: string;
}

interface PluginPageStateEvent {
  jobId: string;
  payloadJson: string;
}

interface PluginModalActionEvent {
  jobId: string;
  action: "resume" | "closed";
}

const MAX_API_RESPONSES = 200;
const MAX_API_RESPONSES_BYTES = 24 * 1024 * 1024;

interface InternalJobContext {
  state: SocialCollectJobState;
  platform: SocialPlatform;
  allowedHosts: string[];
  resolvedUrl: string;
  captured: MobileCapturedPayload;
  apiResponsesBytes: number;
  selfSecUid: string | null;
  selfUid: string | null;
  cancelled: boolean;
  skipDeepDive: boolean;
  finalizing: boolean;
  listeners: PluginListener[];
  waitResolve?: (() => void) | null;
}

const ACTIVE_STATUSES = new Set<SocialCollectJobState["status"]>([
  "launching",
  "navigating",
  "waiting_for_user",
  "collecting",
]);

function makeInitialSectionProgress(
  platform: SocialPlatform,
  requested: Record<SocialSectionKey, boolean>
): Record<SocialSectionKey, SocialCollectSectionProgress> {
  const meta = SOCIAL_PLATFORM_META[platform];
  const progress = {} as Record<SocialSectionKey, SocialCollectSectionProgress>;
  for (const key of ALL_SOCIAL_SECTION_KEYS) {
    if (!meta.sections[key].supported) {
      progress[key] = {
        status: "unsupported",
        count: 0,
        message: meta.sections[key].note || "该平台不支持此板块",
      };
    } else if (!requested[key]) {
      progress[key] = {
        status: "skipped",
        count: 0,
        message: "未勾选采集",
      };
    } else {
      progress[key] = {
        status: "pending",
        count: 0,
      };
    }
  }
  return progress;
}

function appendLog(
  state: SocialCollectJobState,
  level: "info" | "warn" | "error",
  text: string
): void {
  state.logs.push({ ts: Date.now(), level, text });
  if (state.logs.length > 80) {
    state.logs.splice(0, state.logs.length - 80);
  }
  state.updatedAt = Date.now();
}

function cloneJob(state: SocialCollectJobState): SocialCollectJobState {
  return {
    ...state,
    requestedSections: { ...state.requestedSections },
    sectionProgress: {
      posts: { ...state.sectionProgress.posts },
      recommends: { ...state.sectionProgress.recommends },
      likes: { ...state.sectionProgress.likes },
      favorites: { ...state.sectionProgress.favorites },
    },
    ...(state.mediaCaptureProgress
      ? { mediaCaptureProgress: { ...state.mediaCaptureProgress } }
      : {}),
    logs: state.logs.map((l) => ({ ...l })),
  };
}

function countCollectionItems(sections: Record<SocialSectionKey, SocialSectionResult>): number {
  return (
    sections.posts.items.length +
    sections.recommends.items.length +
    sections.likes.items.length +
    sections.favorites.items.length
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createHttpError(
  statusCode: number,
  message: string,
  code: string
): Error & { statusCode: number; code: string } {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function getMobileWebViewMeta(): {
  baseName: string;
  source: "android_webview";
} {
  return { baseName: "Android WebView", source: "android_webview" };
}

class MobileSocialCollector {
  private jobs = new Map<string, InternalJobContext>();
  private activeJobId: string | null = null;
  private activeLoginPlatform: SocialPlatform | null = null;
  private listenersReady = false;
  private listenerHandles: PluginListener[] = [];
  private cachedBrowserStatus: SocialBrowserRuntimeStatus | null = null;

  private ensureBrowserStatus(): SocialBrowserRuntimeStatus {
    if (!this.cachedBrowserStatus) {
      const meta = getMobileWebViewMeta();
      this.cachedBrowserStatus = {
        available: true,
        browserName: meta.baseName,
        webviewVersion: null,
        source: meta.source,
        dataDir: "app_data/social-webview",
        browserRunning: false,
        windowVisible: false,
        windowOpen: false,
      };
    }
    return this.cachedBrowserStatus;
  }

  getBrowserStatus(): SocialBrowserRuntimeStatus {
    const cached = this.ensureBrowserStatus();
    const activeCtx = this.activeJobId ? this.jobs.get(this.activeJobId) : undefined;
    const isRunning = Boolean(activeCtx && ACTIVE_STATUSES.has(activeCtx.state.status));
    const isVisible = Boolean(isRunning && activeCtx?.state.windowVisible);
    return {
      ...cached,
      browserRunning: isRunning || cached.browserRunning,
      windowVisible: isVisible,
      windowOpen: isVisible,
    };
  }

  async refreshBrowserStatus(): Promise<SocialBrowserRuntimeStatus> {
    const meta = getMobileWebViewMeta();
    try {
      const res = await invoke<PluginStatusResponse>("plugin:social-collector|get_status");
      this.activeLoginPlatform = res.activeLoginPlatform ?? null;
      this.cachedBrowserStatus = {
        available: res.available !== false,
        browserName: res.webviewVersion
          ? `${meta.baseName} ${res.webviewVersion}`
          : meta.baseName,
        webviewVersion: res.webviewVersion ?? null,
        source: meta.source,
        dataDir: "app_data/social-webview",
        browserRunning: Boolean(res.browserRunning),
        windowVisible: Boolean(res.windowVisible),
        windowOpen: Boolean(res.windowVisible),
      };
    } catch (err) {
      this.cachedBrowserStatus = {
        ...this.ensureBrowserStatus(),
        hint: err instanceof Error ? err.message : "无法读取应用内网页状态",
      };
    }
    return this.getBrowserStatus();
  }

  getStatus(
    contactId?: string,
    jobId?: string,
    ownerType: SocialCollectOwnerType = "contact"
  ): MobileCollectorStatusResult {
    const activeCtx = this.activeJobId ? this.jobs.get(this.activeJobId) : undefined;
    const activeState =
      activeCtx && ACTIVE_STATUSES.has(activeCtx.state.status)
        ? activeCtx.state
        : null;

    const matchesOwner = (jobState: SocialCollectJobState) =>
      jobState.ownerType === ownerType &&
      (!contactId || jobState.ownerId === contactId || jobState.contactId === contactId);

    const scopedActiveJob =
      activeState && matchesOwner(activeState) ? cloneJob(activeState) : null;

    let targetJob: SocialCollectJobState | null = null;
    if (jobId) {
      const candidate = this.jobs.get(jobId)?.state;
      if (candidate && matchesOwner(candidate)) {
        targetJob = candidate;
      }
    } else if (activeState && matchesOwner(activeState)) {
      targetJob = activeState;
    }

    let busyWithOtherContact: SocialBusyJobSummary | null = null;
    if (activeState && !matchesOwner(activeState)) {
      busyWithOtherContact = {
        ownerType: activeState.ownerType,
        ownerId: activeState.ownerId,
        contactId: activeState.contactId,
        contactNickname: activeState.contactNickname,
        platform: activeState.platform,
        status: activeState.status,
        startedAt: activeState.startedAt,
      };
    }

    return {
      browser: this.getBrowserStatus(),
      activeJob: scopedActiveJob,
      job: targetJob ? cloneJob(targetJob) : null,
      busyWithOtherContact,
    };
  }

  private async ensurePluginListeners(): Promise<void> {
    if (this.listenersReady) return;
    this.listenersReady = true;
    try {
      const apiL = await addPluginListener<PluginApiEvent>(
        "social-collector",
        "api-response",
        (ev) => this.handleApiResponse(ev)
      );
      const pageL = await addPluginListener<PluginPageStateEvent>(
        "social-collector",
        "page-state",
        (ev) => this.handlePageState(ev)
      );
      const modalL = await addPluginListener<PluginModalActionEvent>(
        "social-collector",
        "modal-action",
        (ev) => this.handleModalAction(ev)
      );
      const loginClosedL = await addPluginListener<PluginLoginClosedEvent>(
        "social-collector",
        "login-closed",
        (ev) => {
          this.activeLoginPlatform = null;
          if (this.cachedBrowserStatus) {
            this.cachedBrowserStatus.browserRunning = false;
            this.cachedBrowserStatus.windowVisible = false;
            this.cachedBrowserStatus.windowOpen = false;
          }
          // Persist status hint without raw cookies and notify settings UI immediately
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("newmeet:social-sessions-updated", { detail: ev })
            );
          }
          void this.refreshAndPersistLoginHints()
            .catch(() => {})
            .finally(() => {
              if (typeof window !== "undefined") {
                window.dispatchEvent(
                  new CustomEvent("newmeet:social-sessions-updated", { detail: ev })
                );
              }
            });
        }
      );
      this.listenerHandles.push(apiL, pageL, modalL, loginClosedL);
    } catch (err) {
      this.listenersReady = false;
      throw err;
    }
  }

  private handleApiResponse(ev: PluginApiEvent): void {
    const ctx = this.jobs.get(ev.jobId);
    if (!ctx || ctx.cancelled) return;

    const item: MobileCapturedApiResponse = {
      url: ev.url,
      status: Number(ev.status || 200),
      bodyText: ev.bodyText,
      pageUrl: ev.pageUrl || null,
      postData: ev.postData || null,
    };

    // Persist profile/self identity immediately so FIFO eviction cannot drop it
    if (
      item.status >= 200 &&
      item.status < 300 &&
      ev.url.toLowerCase().includes("/aweme/v1/web/user/profile/self")
    ) {
      try {
        const parsed = JSON.parse(ev.bodyText) as { user?: Record<string, unknown> };
        const userObj = parsed?.user;
        if (userObj && typeof userObj === "object") {
          const sec =
            typeof userObj.sec_uid === "string" ? userObj.sec_uid.trim() : "";
          if (sec && sec.toLowerCase() !== "self") {
            ctx.selfSecUid = sec;
          }
          const rawUid = userObj.uid_str ?? userObj.uid;
          if (typeof rawUid === "string" && /^\d{5,}$/.test(rawUid.trim())) {
            ctx.selfUid = rawUid.trim();
          } else if (
            typeof rawUid === "number" &&
            Number.isSafeInteger(rawUid) &&
            rawUid >= 10000
          ) {
            ctx.selfUid = String(rawUid);
          }
        }
      } catch {
        // ignore malformed profile/self body
      }
    }
    // Avoid exact duplicate captures
    const exists = ctx.captured.apiResponses.some(
      (r) =>
        r.url === item.url &&
        r.bodyText.length === item.bodyText.length &&
        (r.postData || "") === (item.postData || "") &&
        (r.pageUrl || "") === (item.pageUrl || "")
    );
    if (!exists) {
      const entryBytes = item.bodyText.length * 2;
      ctx.captured.apiResponses.push(item);
      ctx.apiResponsesBytes += entryBytes;
      while (
        ctx.captured.apiResponses.length > 1 &&
        (ctx.captured.apiResponses.length > MAX_API_RESPONSES ||
          ctx.apiResponsesBytes > MAX_API_RESPONSES_BYTES)
      ) {
        const removed = ctx.captured.apiResponses.shift();
        if (removed) {
          ctx.apiResponsesBytes = Math.max(
            0,
            ctx.apiResponsesBytes - removed.bodyText.length * 2
          );
        }
      }
      ctx.state.updatedAt = Date.now();
    }
  }

  private handlePageState(ev: PluginPageStateEvent): void {
    const ctx = this.jobs.get(ev.jobId);
    if (!ctx || ctx.cancelled) return;
    try {
      const parsed = JSON.parse(ev.payloadJson) as Partial<MobileCapturedPayload>;
      if (parsed.pageUrl) {
        ctx.captured.pageUrl = parsed.pageUrl;
        ctx.state.currentUrl = parsed.pageUrl;
      }
      if (parsed.pageTitle) {
        ctx.captured.pageTitle = parsed.pageTitle;
      }
      if (parsed.signals) {
        ctx.captured.signals = {
          hasLoginWall: Boolean(parsed.signals.hasLoginWall),
          hasCaptcha: Boolean(parsed.signals.hasCaptcha),
          isSinglePost: Boolean(parsed.signals.isSinglePost),
        };
      }
      if (parsed.ssrState && typeof parsed.ssrState === "object") {
        ctx.captured.ssrState = parsed.ssrState;
      }
      if (parsed.domSnapshot && typeof parsed.domSnapshot === "object") {
        ctx.captured.domSnapshot = parsed.domSnapshot;
        const nickname = parsed.domSnapshot.profile?.nickname;
        if (nickname) {
          ctx.state.pageHint = `已识别主页：${nickname}`;
        }
      }
      ctx.state.updatedAt = Date.now();
      if (ctx.waitResolve) {
        const resolve = ctx.waitResolve;
        ctx.waitResolve = null;
        resolve();
      }
    } catch {
      // Ignore malformed page-state JSON
    }
  }

  private handleModalAction(ev: PluginModalActionEvent): void {
    const ctx = this.jobs.get(ev.jobId);
    if (!ctx || ctx.cancelled) return;
    ctx.state.windowVisible = false;
    ctx.state.updatedAt = Date.now();

    if (ev.action === "closed") {
      appendLog(ctx.state, "info", "已收起内置网页窗口，可随时再次打开或继续");
      return;
    }

    if (ev.action === "resume") {
      appendLog(ctx.state, "info", "已完成页面操作，正在抓取数据…");
      void this.resumeAndFinalize(ctx);
    }
  }

  async startJob(params: MobileStartCollectParams): Promise<SocialCollectJobState> {
    if (this.activeLoginPlatform) {
      await this.stopPluginSession("*");
      this.activeLoginPlatform = null;
    }
    if (this.activeJobId) {
      const existing = this.jobs.get(this.activeJobId);
      if (existing && ACTIVE_STATUSES.has(existing.state.status)) {
        throw createHttpError(
          409,
          `当前已有正在进行的采集任务（${existing.state.contactNickname}），请先完成或取消。`,
          "collector_busy"
        );
      }
    }

    const parsedInput = parseSocialInput(params.inputText, params.selectedIndex ?? 0);
    if (!parsedInput.parsed) {
      throw createHttpError(
        400,
        parsedInput.error || "无效的社交媒体主页链接",
        "invalid_url"
      );
    }

    const { platform, originalUrl } = parsedInput.parsed;
    const cleanedUrl = normalizePlatformProfileUrl(
      parsedInput.parsed.cleanedUrl,
      platform
    );
    const platformMeta = SOCIAL_PLATFORM_META[platform];

    const requestedSections: Record<SocialSectionKey, boolean> = {
      posts: platformMeta.sections.posts.supported && (params.sections?.posts ?? true),
      recommends:
        platformMeta.sections.recommends.supported && (params.sections?.recommends ?? false),
      likes: platformMeta.sections.likes.supported && (params.sections?.likes ?? false),
      favorites:
        platformMeta.sections.favorites.supported && (params.sections?.favorites ?? false),
    };

    const jobId = newEntityId("sjob");
    const ownerId =
      params.ownerType === "self"
        ? params.selfProfileId || "default"
        : params.contactId || "";
    const ownerLabel =
      params.ownerType === "self"
        ? params.ownerLabel || "我的画像"
        : params.contactNickname || "联系人";

    const settingsSnap = await getAppSettingsSnapshot();
    const effectiveForceVisible = Boolean(
      settingsSnap.debugMode && params.forceVisible
    );

    const maxItemsPerSection =
      params.maxItemsPerSection !== undefined
        ? params.maxItemsPerSection
        : DEFAULT_MAX_ITEMS_PER_SECTION;

    const now = Date.now();
    const state: SocialCollectJobState = {
      jobId,
      ownerType: params.ownerType,
      ownerId,
      ownerLabel,
      contactId: ownerId,
      contactNickname: ownerLabel,
      platform,
      inputUrl: originalUrl,
      resolvedUrl: cleanedUrl,
      requestedSections,
      status: "launching",
      phase: "launching",
      browserMode: effectiveForceVisible ? "visible" : "headless",
      windowVisible: effectiveForceVisible,
      maxItemsPerSection,
      sectionProgress: makeInitialSectionProgress(platform, requestedSections),
      logs: [{ ts: now, level: "info", text: `正在初始化${platformMeta.label}静默采集会话…` }],
      startedAt: now,
      updatedAt: now,
    };

    const ctx: InternalJobContext = {
      state,
      platform,
      allowedHosts: [...platformMeta.allowedHosts],
      resolvedUrl: cleanedUrl,
      captured: {
        apiResponses: [],
        ssrState: null,
        domSnapshot: null,
        pageUrl: cleanedUrl,
        pageTitle: "",
        signals: {
          hasLoginWall: false,
          hasCaptcha: false,
          isSinglePost: parsedInput.parsed.isSinglePostHint,
        },
      },
      apiResponsesBytes: 0,
      selfSecUid: null,
      selfUid: null,
      cancelled: false,
      skipDeepDive: false,
      finalizing: false,
      listeners: [],
    };

    this.jobs.set(jobId, ctx);
    this.activeJobId = jobId;

    // Kick off async collection pipeline without blocking 202 response
    void this.runInitialPipeline(ctx, effectiveForceVisible);

    return cloneJob(state);
  }

  private async runInitialPipeline(
    ctx: InternalJobContext,
    forceVisible: boolean
  ): Promise<void> {
    try {
      await this.ensurePluginListeners();
      await this.refreshBrowserStatus();

      if (ctx.cancelled) return;

      // Resolve short-link & verify public DNS via Rust plugin (never swallow security/DNS errors)
      const resolved = await invoke<PluginResolveUrlResponse>(
        "plugin:social-collector|resolve_url",
        {
          request: {
            platform: ctx.platform,
            url: ctx.resolvedUrl,
            allowedHosts: ctx.allowedHosts,
          },
        }
      );
      if (resolved?.resolvedUrl) {
        const normalizedResolved = normalizePlatformProfileUrl(
          resolved.resolvedUrl,
          ctx.platform
        );
        if (!isAllowedPlatformUrl(normalizedResolved, ctx.platform)) {
          throw createHttpError(
            400,
            `解析后的链接不属于${SOCIAL_PLATFORM_META[ctx.platform].label}允许的域名，已拦截`,
            "invalid_url"
          );
        }
        ctx.resolvedUrl = normalizedResolved;
        ctx.state.resolvedUrl = normalizedResolved;
        ctx.captured.pageUrl = normalizedResolved;
        let displayHost = resolved.finalHost;
        try {
          displayHost = new URL(normalizedResolved).hostname;
        } catch {
          // Keep plugin finalHost fallback
        }
        appendLog(ctx.state, "info", `已解析目标主页地址：${displayHost}`);
      }

      if (ctx.cancelled) return;

      ctx.state.status = "navigating";
      ctx.state.phase = "navigating";
      ctx.state.updatedAt = Date.now();

      await invoke("plugin:social-collector|start_session", {
        request: {
          jobId: ctx.state.jobId,
          platform: ctx.platform,
          url: ctx.resolvedUrl,
          allowedHosts: ctx.allowedHosts,
          debugVisible: forceVisible,
        },
      });
      this.ensureBrowserStatus().browserRunning = true;

      if (forceVisible) {
        ctx.state.status = "waiting_for_user";
        ctx.state.windowVisible = true;
        ctx.state.waitReason = "unknown";
        ctx.state.waitMessage = "已打开内置网页窗口，请在完成后点击右上角「完成」开始抓取。";
        appendLog(ctx.state, "info", "已按调试模式直接显示内置网页");
        return;
      }

      // Wait silently for page-state & SPA API responses
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          ctx.waitResolve = null;
          resolve();
        }, 7000);
        ctx.waitResolve = () => {
          clearTimeout(timer);
          resolve();
        };
      });

      if (ctx.cancelled) return;

      // Extra settle window for SPA XHR/fetch capture
      await delay(3200);
      if (ctx.cancelled) return;

      await invoke("plugin:social-collector|trigger_capture", {
        request: { jobId: ctx.state.jobId },
      }).catch(() => {});
      await delay(1000);

      if (ctx.cancelled || ctx.finalizing || ctx.state.finishEarlyRequested) return;

      const preview = parseCapturedSocialData(
        ctx.platform,
        ctx.resolvedUrl,
        ctx.captured,
        ctx.state.requestedSections,
        {
          inputUrl: ctx.state.inputUrl,
          ownerType: ctx.state.ownerType,
          selfSecUid: ctx.selfSecUid,
          selfUid: ctx.selfUid,
          maxItemsPerSection: ctx.state.maxItemsPerSection,
        }
      );
      const totalItems = countCollectionItems(preview.collection.sections);
      const hasProfile = Boolean(preview.collection.profile.nickname?.trim());

      if (
        totalItems === 0 &&
        !hasProfile &&
        (ctx.captured.signals.hasCaptcha ||
          ctx.captured.signals.hasLoginWall ||
          ctx.captured.signals.isSinglePost)
      ) {
        const reason = ctx.captured.signals.hasCaptcha
          ? "captcha"
          : ctx.captured.signals.isSinglePost
            ? "single_post"
            : "login";
        ctx.state.status = "waiting_for_user";
        ctx.state.windowVisible = false;
        ctx.state.waitReason = reason;
        ctx.state.waitUrl = ctx.captured.pageUrl;
        ctx.state.waitMessage =
          reason === "captcha"
            ? "检测到安全验证，请点击「打开网页处理」，完成后点右上角「完成」继续。"
            : reason === "single_post"
              ? "当前为单条作品页，请打开网页进入作者主页后点击「完成」继续。"
              : "需要登录查看完整主页，请点击「打开网页登录」，完成后点「完成」继续。";
        appendLog(ctx.state, "warn", ctx.state.waitMessage);
        return;
      }

      if (totalItems === 0 && !hasProfile) {
        // Still allow quiet user intervention without auto-popping WebView
        ctx.state.status = "waiting_for_user";
        ctx.state.windowVisible = false;
        ctx.state.waitReason = "login";
        ctx.state.waitUrl = ctx.captured.pageUrl;
        ctx.state.waitMessage = "暂未在后台获取到公开内容，可点击「打开网页」登录后继续采集。";
        appendLog(ctx.state, "warn", ctx.state.waitMessage);
        return;
      }

      await this.finalizeJob(ctx);
    } catch (err) {
      if (ctx.cancelled) return;
      const msg = err instanceof Error ? err.message : String(err);
      ctx.state.status = "failed";
      ctx.state.errorCode = "collector_failed";
      ctx.state.errorMessage = msg;
      ctx.state.windowVisible = false;
      ctx.state.finishedAt = Date.now();
      ctx.state.updatedAt = Date.now();
      appendLog(ctx.state, "error", `采集失败：${msg}`);
      await this.stopPluginSession(ctx.state.jobId);
    } finally {
      if (this.activeJobId === ctx.state.jobId && !ACTIVE_STATUSES.has(ctx.state.status)) {
        this.activeJobId = null;
      }
    }
  }

  private async resumeAndFinalize(ctx: InternalJobContext): Promise<void> {
    if (ctx.cancelled || ctx.finalizing) return;
    ctx.finalizing = true;
    ctx.state.status = "collecting";
    ctx.state.phase = "profile";
    ctx.state.windowVisible = false;
    ctx.state.updatedAt = Date.now();

    try {
      await invoke("plugin:social-collector|hide_visible", {
        request: { jobId: ctx.state.jobId },
      }).catch(() => {});
      await invoke("plugin:social-collector|trigger_capture", {
        request: { jobId: ctx.state.jobId },
      }).catch(() => {});
      await delay(1400);
      if (ctx.cancelled) return;
      await this.finalizeJob(ctx, true);
    } catch (err) {
      if (ctx.cancelled) return;
      const msg = err instanceof Error ? err.message : String(err);
      ctx.state.status = "failed";
      ctx.state.errorMessage = msg;
      ctx.state.finishedAt = Date.now();
      ctx.state.updatedAt = Date.now();
      appendLog(ctx.state, "error", `继续采集失败：${msg}`);
      await this.stopPluginSession(ctx.state.jobId);
    }
  }

  private async finalizeJob(
    ctx: InternalJobContext,
    alreadyClaimed = false
  ): Promise<void> {
    if (ctx.cancelled || (!alreadyClaimed && ctx.finalizing)) return;
    ctx.finalizing = true;
    ctx.state.status = "collecting";
    ctx.state.phase = "profile";
    ctx.state.updatedAt = Date.now();

    try {
      const parsed = parseCapturedSocialData(
        ctx.platform,
        ctx.resolvedUrl,
        ctx.captured,
        ctx.state.requestedSections,
        {
          inputUrl: ctx.state.inputUrl,
          ownerType: ctx.state.ownerType,
          selfSecUid: ctx.selfSecUid,
          selfUid: ctx.selfUid,
          maxItemsPerSection: ctx.state.maxItemsPerSection,
        }
      );
      const { collection, ephemeralMedia } = parsed;

      for (const key of ALL_SOCIAL_SECTION_KEYS) {
        const sec = collection.sections[key];
        ctx.state.sectionProgress[key] = {
          status: sec.status,
          count: sec.items.length,
          ...(sec.statusMessage ? { message: sec.statusMessage } : {}),
        };
      }

      // Select & capture media images if enabled and not skipped
      const settingsSnap = await getAppSettingsSnapshot();
      const mediaSettings = settingsSnap.socialMediaAnalysis;

      if (ctx.skipDeepDive) {
        ctx.state.mediaCaptureProgress = {
          status: "skipped",
          total: 0,
          captured: 0,
          framesCaptured: 0,
          degradedCount: 0,
          failedCount: 0,
          skipReason: "user_skipped",
        };
      } else if (mediaSettings.enabled && mediaSettings.maxItemsPerSnapshot > 0) {
        ctx.state.phase = "selecting_media";
        ctx.state.mediaCaptureProgress = {
          status: "selecting",
          total: 0,
          captured: 0,
          framesCaptured: 0,
          degradedCount: 0,
          failedCount: 0,
        };
        ctx.state.updatedAt = Date.now();

        const selection = await selectSocialItemsForDeepDive({
          sections: collection.sections,
          ephemeralMedia,
          settings: mediaSettings,
        });

        if (selection.selected.length === 0) {
          ctx.state.mediaCaptureProgress = {
            status: "skipped",
            total: 0,
            captured: 0,
            framesCaptured: 0,
            degradedCount: 0,
            failedCount: 0,
            skipReason: selection.skipReason || "no_candidates",
          };
        } else {
          ctx.state.phase = "capturing_media";
          ctx.state.mediaCaptureProgress = {
            status: "capturing",
            total: selection.selected.length,
            captured: 0,
            framesCaptured: 0,
            degradedCount: 0,
            failedCount: 0,
          };
          ctx.state.updatedAt = Date.now();

          const allowedCdnHosts = [...PLATFORM_MEDIA_ALLOWED_DOMAINS[ctx.platform]];
          const maxImages = Math.max(1, Math.min(4, mediaSettings.maxImagesPerItem || 2));

          let capturedCount = 0;
          let degradedCount = 0;
          let failedCount = 0;

          for (const picked of selection.selected) {
            if (ctx.cancelled || ctx.skipDeepDive) break;
            ctx.state.mediaCaptureProgress.currentItemTitle =
              picked.item.title || picked.item.text.slice(0, 24);
            ctx.state.updatedAt = Date.now();

            const result = await this.captureItemImages(
              ctx,
              picked.media,
              allowedCdnHosts,
              maxImages
            );

            const targetMeta = picked.item.media;
            if (targetMeta) {
              targetMeta.selectedForDeepDive = true;
              targetMeta.selectionReason = picked.reason;
              targetMeta.selectionReasons = picked.reasons;
              if (picked.note) targetMeta.selectionNote = picked.note;
              targetMeta.captureStatus = result.captureStatus;
              targetMeta.capturedAssetIds = result.assetIds;
              targetMeta.capturedMedia = result.refs;
              if (result.error) targetMeta.captureError = result.error;
            }

            if (result.captureStatus === "captured") capturedCount++;
            else if (result.captureStatus === "degraded_cover_only") degradedCount++;
            else failedCount++;

            ctx.state.mediaCaptureProgress.captured = capturedCount;
            ctx.state.mediaCaptureProgress.degradedCount = degradedCount;
            ctx.state.mediaCaptureProgress.failedCount = failedCount;
            ctx.state.updatedAt = Date.now();
          }

          ctx.state.mediaCaptureProgress.status =
            degradedCount > 0 || failedCount > 0 ? "degraded" : "done";
          ctx.state.mediaCaptureProgress.currentItemTitle = undefined;
        }
      } else {
        ctx.state.mediaCaptureProgress = {
          status: "skipped",
          total: 0,
          captured: 0,
          framesCaptured: 0,
          degradedCount: 0,
          failedCount: 0,
          skipReason: !mediaSettings.enabled ? "disabled" : "limit_zero",
        };
      }

      if (ctx.cancelled) return;

      const snapshot = await createSocialSnapshot({
        ownerType: ctx.state.ownerType,
        contactId: ctx.state.ownerType === "contact" ? ctx.state.ownerId : null,
        selfProfileId: ctx.state.ownerType === "self" ? ctx.state.ownerId : null,
        platform: ctx.platform,
        sourceUrl: ctx.state.inputUrl,
        resolvedUrl: collection.resolvedUrl,
        profile: collection.profile,
        sections: collection.sections,
      });

      const totalItems = countCollectionItems(collection.sections);
      ctx.state.snapshotId = snapshot.id;
      ctx.state.snapshotMeta = {
        id: snapshot.id,
        platform: ctx.platform,
        ...(snapshot.profile.nickname ? { nickname: snapshot.profile.nickname } : {}),
        sectionCounts: {
          posts: collection.sections.posts.items.length,
          recommends: collection.sections.recommends.items.length,
          likes: collection.sections.likes.items.length,
          favorites: collection.sections.favorites.items.length,
        },
        totalItems,
        status: snapshot.status,
        ...(ctx.state.finishedEarly ? { finishedEarly: true } : {}),
      };
      delete ctx.state.snapshot;
      ctx.state.status = "completed";
      ctx.state.windowVisible = false;
      ctx.state.finishedAt = Date.now();
      ctx.state.updatedAt = Date.now();
      appendLog(
        ctx.state,
        "info",
        ctx.state.finishedEarly
          ? `已提前结束并保存，共获取 ${totalItems} 条内容`
          : `采集完成，共获取 ${totalItems} 条内容`
      );
    } catch (err) {
      if (!ctx.cancelled) {
        const msg = err instanceof Error ? err.message : String(err);
        ctx.state.status = "failed";
        ctx.state.errorCode = "finalize_failed";
        ctx.state.errorMessage = msg;
        ctx.state.windowVisible = false;
        ctx.state.finishedAt = Date.now();
        ctx.state.updatedAt = Date.now();
        appendLog(ctx.state, "error", `保存采集结果失败：${msg}`);
      }
    } finally {
      ctx.captured.apiResponses = [];
      ctx.apiResponsesBytes = 0;
      await this.stopPluginSession(ctx.state.jobId);
      if (this.activeJobId === ctx.state.jobId) {
        this.activeJobId = null;
      }
    }
  }

  private async captureItemImages(
    ctx: InternalJobContext,
    media: EphemeralItemMedia,
    allowedCdnHosts: string[],
    maxImages: number
  ): Promise<{
    captureStatus: "captured" | "degraded_cover_only" | "failed";
    assetIds: string[];
    refs: SocialCapturedMediaRef[];
    error?: string;
  }> {
    const urls: Array<{ url: string; kind: "image" | "cover" }> = [];
    if (media.mediaType === "video") {
      if (media.coverUrl) {
        urls.push({ url: media.coverUrl, kind: "cover" });
      }
    } else if (media.imageUrls && media.imageUrls.length > 0) {
      for (const u of media.imageUrls.slice(0, maxImages)) {
        urls.push({ url: u, kind: "image" });
      }
    } else if (media.coverUrl) {
      urls.push({ url: media.coverUrl, kind: "cover" });
    }

    const assetIds: string[] = [];
    const refs: SocialCapturedMediaRef[] = [];
    let lastError: string | undefined;

    for (const candidate of urls) {
      try {
        let imageCookies: string | null = null;
        if (candidate.url.startsWith("https://")) {
          try {
            const cookieResp = await invoke<PluginGetCookiesResponse>(
              "plugin:social-collector|get_cookies",
              { request: { url: candidate.url } }
            );
            imageCookies = cookieResp?.cookies || null;
          } catch {
            imageCookies = null;
          }
        }
        const fetched = await invoke<PluginFetchMediaResponse>(
          "plugin:social-collector|fetch_media_image",
          {
            request: {
              platform: ctx.platform,
              url: candidate.url,
              cookies: imageCookies,
              allowedCdnHosts,
            },
          }
        );
        const buffer = base64ToBytes(fetched.dataBase64);
        const asset = await saveMediaAssetBuffer({
          contactId: ctx.state.ownerType === "contact" ? ctx.state.ownerId : null,
          assetType: "social_item_image",
          buffer,
          mimeType: fetched.mimeType,
        });
        assetIds.push(asset.id);
        refs.push({ assetId: asset.id, kind: candidate.kind });
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    if (assetIds.length === 0) {
      return {
        captureStatus: "failed",
        assetIds,
        refs,
        error: lastError || "未能下载有效图片",
      };
    }
    if (media.mediaType === "video") {
      return {
        captureStatus: "degraded_cover_only",
        assetIds,
        refs,
      };
    }
    return {
      captureStatus: "captured",
      assetIds,
      refs,
    };
  }

  async performAction(
    jobId: string,
    action: string,
    ownerId: string,
    ownerType: SocialCollectOwnerType
  ): Promise<SocialCollectJobState> {
    const ctx = this.jobs.get(jobId);
    if (!ctx) {
      throw createHttpError(404, "未找到对应的采集任务", "job_not_found");
    }
    if (ctx.state.ownerType !== ownerType || ctx.state.ownerId !== ownerId) {
      throw createHttpError(403, "无权操作该采集任务", "forbidden");
    }

    switch (action) {
      case "open_visible": {
        const title = `登录${SOCIAL_PLATFORM_META[ctx.platform].label}`;
        await invoke("plugin:social-collector|open_visible", {
          request: { jobId, title },
        });
        ctx.state.windowVisible = true;
        ctx.state.browserMode = "visible";
        ctx.state.updatedAt = Date.now();
        appendLog(ctx.state, "info", "已打开内置网页窗口");
        break;
      }
      case "resume": {
        if (ctx.finalizing || ctx.cancelled) {
          throw createHttpError(409, "当前任务正在收尾，请稍候", "invalid_state");
        }
        void this.resumeAndFinalize(ctx);
        break;
      }
      case "capture_current": {
        if (ctx.finalizing || ctx.cancelled) {
          throw createHttpError(409, "当前任务正在收尾，请稍候", "invalid_state");
        }
        ctx.finalizing = true;
        ctx.state.status = "collecting";
        ctx.state.phase = "profile";
        ctx.state.updatedAt = Date.now();
        void (async () => {
          try {
            await invoke("plugin:social-collector|trigger_capture", {
              request: { jobId },
            }).catch(() => {});
            await delay(900);
            if (ctx.cancelled) return;
            await this.finalizeJob(ctx, true);
          } catch (err) {
            if (!ctx.cancelled) {
              const msg = err instanceof Error ? err.message : String(err);
              ctx.state.status = "failed";
              ctx.state.errorMessage = msg;
              ctx.state.finishedAt = Date.now();
              ctx.state.updatedAt = Date.now();
              appendLog(ctx.state, "error", `抓取当前页面失败：${msg}`);
            }
            await this.stopPluginSession(jobId);
          }
        })();
        break;
      }
      case "skip_deep_dive": {
        ctx.skipDeepDive = true;
        appendLog(ctx.state, "info", "已跳过视觉素材下载，仅保存文字信息");
        break;
      }
      case "finish_early": {
        if (ctx.cancelled) {
          throw createHttpError(409, "任务已取消", "invalid_state");
        }
        if (
          ctx.state.status !== "navigating" &&
          ctx.state.status !== "collecting" &&
          ctx.state.status !== "waiting_for_user"
        ) {
          throw createHttpError(409, "当前状态不支持提前完成", "invalid_state");
        }
        ctx.state.finishEarlyRequested = true;
        ctx.state.finishedEarly = true;
        ctx.state.updatedAt = Date.now();
        appendLog(ctx.state, "info", "收到提前完成指令，正在保存已收集内容…");
        if (!ctx.finalizing) {
          ctx.finalizing = true;
          ctx.state.status = "collecting";
          ctx.state.phase = "profile";
          ctx.state.windowVisible = false;
          void (async () => {
            try {
              await invoke("plugin:social-collector|hide_visible", {
                request: { jobId },
              }).catch(() => {});
              await invoke("plugin:social-collector|trigger_capture", {
                request: { jobId },
              }).catch(() => {});
              await delay(600);
              if (ctx.cancelled) return;
              await this.finalizeJob(ctx, true);
            } catch (err) {
              if (!ctx.cancelled) {
                const msg = err instanceof Error ? err.message : String(err);
                ctx.state.status = "failed";
                ctx.state.errorMessage = msg;
                ctx.state.finishedAt = Date.now();
                ctx.state.updatedAt = Date.now();
                appendLog(ctx.state, "error", `提前保存采集结果失败：${msg}`);
              }
              await this.stopPluginSession(jobId);
            }
          })();
        }
        break;
      }
      case "cancel": {
        ctx.cancelled = true;
        ctx.state.status = "cancelled";
        ctx.state.windowVisible = false;
        ctx.state.finishedAt = Date.now();
        ctx.state.updatedAt = Date.now();
        appendLog(ctx.state, "info", "已取消采集任务");
        await this.stopPluginSession(jobId);
        break;
      }
      default:
        throw createHttpError(400, `不支持的操作：${action}`, "invalid_action");
    }

    return cloneJob(ctx.state);
  }

  async closeBrowser(): Promise<{
    closed: boolean;
    browser: SocialBrowserRuntimeStatus;
  }> {
    const activeId = this.activeJobId;
    let closed = false;
    if (activeId) {
      const ctx = this.jobs.get(activeId);
      if (ctx) {
        ctx.cancelled = true;
        ctx.state.status = "cancelled";
        ctx.state.errorCode = "browser_closed";
        ctx.state.finishedAt = Date.now();
        ctx.state.windowVisible = false;
        ctx.state.updatedAt = Date.now();
      }
      await this.stopPluginSession(activeId);
      closed = true;
    } else {
      await this.stopPluginSession("*");
    }
    const status = this.ensureBrowserStatus();
    status.browserRunning = false;
    status.windowVisible = false;
    status.windowOpen = false;
    return { closed, browser: this.getBrowserStatus() };
  }

  async openDebugBrowser(url?: string): Promise<{
    browser: SocialBrowserRuntimeStatus;
    url: string;
  }> {
    const settingsSnap = await getAppSettingsSnapshot();
    if (!settingsSnap.debugMode) {
      throw createHttpError(
        403,
        "请先在设置中开启调试模式后再打开调试浏览器窗口。",
        "debug_mode_required"
      );
    }

    if (this.activeJobId) {
      const existing = this.jobs.get(this.activeJobId);
      if (existing && ACTIVE_STATUSES.has(existing.state.status)) {
        throw createHttpError(
          409,
          "当前已有正在进行的采集任务，请勿在任务运行时打开独立调试窗口。",
          "busy"
        );
      }
    }

    await this.ensurePluginListeners();
    const rawTarget = url?.trim() || "https://www.douyin.com/";
    const parsed = parseSocialInput(rawTarget, 0);
    if (!parsed.parsed) {
      throw createHttpError(
        400,
        parsed.error || "调试浏览器仅支持抖音、小红书或微博官方域名",
        "invalid_url"
      );
    }
    const platform: SocialPlatform = parsed.parsed.platform;
    const targetUrl = normalizePlatformProfileUrl(
      parsed.parsed.cleanedUrl,
      platform
    );
    const jobId = newEntityId("dbg");
    await invoke("plugin:social-collector|start_session", {
      request: {
        jobId,
        platform,
        url: targetUrl,
        allowedHosts: [...SOCIAL_PLATFORM_META[platform].allowedHosts],
        debugVisible: true,
      },
    });
    const status = this.ensureBrowserStatus();
    status.browserRunning = true;
    status.windowVisible = true;
    status.windowOpen = true;
    return { browser: this.getBrowserStatus(), url: targetUrl };
  }

  private async refreshAndPersistLoginHints(): Promise<
    Record<SocialPlatform, SocialPlatformSessionInfo>
  > {
    const res = await invoke<PluginLoginStatusResponse>(
      "plugin:social-collector|get_login_status"
    );
    const now = Date.now();
    const hints: Record<SocialPlatform, SocialPlatformSessionInfo> = {
      douyin: {
        status: res?.douyin ? "logged_in" : "logged_out",
        checkedAt: now,
      },
      xiaohongshu: {
        status: res?.xiaohongshu ? "logged_in" : "logged_out",
        checkedAt: now,
      },
      weibo: {
        status: res?.weibo ? "logged_in" : "logged_out",
        checkedAt: now,
      },
    };
    await saveSocialLoginHints(hints).catch(() => {});
    return hints;
  }

  async getSessionsStatus(): Promise<SocialSessionsStatusResponse> {
    await this.refreshBrowserStatus();
    const activeCtx = this.activeJobId ? this.jobs.get(this.activeJobId) : undefined;
    const busy = Boolean(activeCtx && ACTIVE_STATUSES.has(activeCtx.state.status));
    let platforms: Record<SocialPlatform, SocialPlatformSessionInfo>;
    try {
      platforms = await this.refreshAndPersistLoginHints();
    } catch {
      platforms = defaultSocialLoginHints("unknown", null);
    }
    return {
      browser: this.getBrowserStatus(),
      busy,
      ...(busy ? { busyReason: "collect_job" as const } : {}),
      activeLoginPlatform: this.activeLoginPlatform,
      canDetectStatus: true,
      platforms,
    };
  }

  async openLoginSession(
    platform: SocialPlatform
  ): Promise<SocialSessionLoginResponse> {
    const activeCtx = this.activeJobId ? this.jobs.get(this.activeJobId) : undefined;
    if (activeCtx && ACTIVE_STATUSES.has(activeCtx.state.status)) {
      throw createHttpError(
        409,
        "当前正在读取 TA 的主页，请等完成后再登录。",
        "busy"
      );
    }

    await this.ensurePluginListeners();
    try {
      await invoke("plugin:social-collector|open_login", {
        request: { platform },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith("BUSY:")) {
        throw createHttpError(409, msg.slice("BUSY:".length).trim(), "busy");
      }
      throw createHttpError(500, msg, "login_open_failed");
    }

    this.activeLoginPlatform = platform;
    const browserStatus = this.ensureBrowserStatus();
    browserStatus.browserRunning = true;
    browserStatus.windowVisible = true;
    browserStatus.windowOpen = true;

    let status: SocialPlatformSessionInfo["status"] = "unknown";
    try {
      const hints = await this.refreshAndPersistLoginHints();
      status = hints[platform].status;
    } catch {
      status = "unknown";
    }

    return {
      ok: true,
      platform,
      opened: true,
      status,
      activeLoginPlatform: this.activeLoginPlatform,
    };
  }

  async closeLoginSession(): Promise<SocialSessionsStatusResponse> {
    if (this.activeLoginPlatform) {
      await this.stopPluginSession("*");
      this.activeLoginPlatform = null;
    }
    return this.getSessionsStatus();
  }

  async clearLoginSession(
    platform: SocialPlatform | "all"
  ): Promise<SocialSessionsStatusResponse> {
    const activeCtx = this.activeJobId ? this.jobs.get(this.activeJobId) : undefined;
    if (activeCtx && ACTIVE_STATUSES.has(activeCtx.state.status)) {
      throw createHttpError(
        409,
        "当前正在读取 TA 的主页，请等完成后再清除登录状态。",
        "busy"
      );
    }

    try {
      await invoke("plugin:social-collector|clear_session", {
        request: { platform: platform === "all" ? null : platform },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith("BUSY:")) {
        throw createHttpError(409, msg.slice("BUSY:".length).trim(), "busy");
      }
      throw createHttpError(500, msg, "clear_session_failed");
    }

    if (platform === "all" || this.activeLoginPlatform === platform) {
      this.activeLoginPlatform = null;
    }
    const status = await this.getSessionsStatus();
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("newmeet:social-sessions-updated", {
          detail: { platform, cleared: true },
        })
      );
    }
    return status;
  }

  private async stopPluginSession(jobId: string): Promise<void> {
    try {
      await invoke("plugin:social-collector|stop_session", {
        request: { jobId },
      });
    } catch {
      // ignore teardown errors
    }
    if (this.activeJobId === jobId || jobId === "*") {
      this.activeJobId = null;
    }
    if (jobId === "*") {
      this.activeLoginPlatform = null;
    }
    const status = this.ensureBrowserStatus();
    status.browserRunning = false;
    status.windowVisible = false;
    status.windowOpen = false;
  }
}

export const mobileSocialCollector = new MobileSocialCollector();
