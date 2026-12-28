import type { Page, Response } from "playwright-core";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  SocialItemMediaMeta,
  SocialItemMediaType,
  SocialPlatform,
  SocialProfileCollection,
  SocialProfileInfo,
  SocialSectionItem,
  SocialSectionKey,
  SocialSectionStatus,
} from "@/types/domain";
import {
  isAllowedPlatformUrl,
  isAuthOrChallengeSocialUrl,
  normalizePlatformProfileUrl,
} from "../url-client";
import type {
  SafeJsonListenerCleanup,
  SafeJsonListenerEntry,
  SafeJsonRequestMeta,
  SocialAdapterContext,
  SocialAdapterStore,
  SocialSectionPaginationState,
} from "./types";

const TERMINAL_SECTION_STATUSES = new Set<SocialSectionStatus>([
  "collected",
  "private",
  "unsupported",
  "empty",
  "failed",
]);

export function isTerminalSectionStatus(status: SocialSectionStatus): boolean {
  return TERMINAL_SECTION_STATUSES.has(status);
}

export function finalizeCapturedSections(
  store: SocialAdapterStore,
  requestedSections: Record<SocialSectionKey, boolean>,
  onProgress?: SocialAdapterContext["setSectionProgress"]
): void {
  for (const key of ALL_SOCIAL_SECTION_KEYS) {
    if (!requestedSections[key]) continue;
    const sec = store.sections[key];
    if (
      sec.items.length > 0 &&
      (sec.status === "skipped" || (sec.status as string) === "pending")
    ) {
      sec.status = "partial";
      sec.statusMessage = `当前页已捕获 ${sec.items.length} 条`;
      onProgress?.(key, {
        status: "partial",
        count: sec.items.length,
        message: sec.statusMessage,
      });
    }
  }
}

export const DEFAULT_MAX_ITEMS_PER_SECTION = 60;
export const MAX_DOM_FALLBACK_ITEMS_WHEN_UNLIMITED = 500;
export const DEFAULT_MAX_ITEM_TEXT = 240;
export const DEFAULT_MAX_ITEM_TITLE = 120;

const normalizedLandingTargets = new WeakMap<SocialAdapterContext, Set<string>>();

/**
 * When a short link resolves via client-side JS redirect inside the browser to a
 * mobile / share H5 URL (e.g. iesdouyin.com/share/user/..., m.weibo.cn/...,
 * m.xiaohongshu.com/...), redirect once to its canonical desktop counterpart.
 */
export async function normalizeLandedProfilePage(
  ctx: SocialAdapterContext
): Promise<void> {
  const currentUrl = ctx.page.url();
  if (!currentUrl || currentUrl === "about:blank") return;
  if (isAuthOrChallengeSocialUrl(currentUrl, ctx.platform)) return;
  if (!isAllowedPlatformUrl(currentUrl, ctx.platform)) return;

  const normalized = normalizePlatformProfileUrl(currentUrl, ctx.platform);
  if (
    !normalized ||
    normalized === currentUrl ||
    isAuthOrChallengeSocialUrl(normalized, ctx.platform) ||
    !isAllowedPlatformUrl(normalized, ctx.platform)
  ) {
    return;
  }

  let seen = normalizedLandingTargets.get(ctx);
  if (!seen) {
    seen = new Set<string>();
    normalizedLandingTargets.set(ctx, seen);
  }
  if (seen.has(normalized)) return;
  seen.add(normalized);

  ctx.log("info", "检测到移动端或分享落地页，已自动切换至桌面版主页");
  await ctx.page.goto(normalized, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await sleepAbortable(randomBetween(1200, 1800), ctx.signal, ctx.finishEarlySignal);
  ctx.resolvedUrl = normalized;
  ctx.updatePageInfo({ currentUrl: ctx.page.url() });
}

export const BOTTOM_END_TEXT_RE =
  /暂时没有更多了|已经到底|没有更多内容|仅展示半年内微博|没有更多了/;

export function updateSectionPagination(
  ctx: SocialAdapterContext,
  key: SocialSectionKey,
  patch: { hasMore?: boolean | null; emptyPage?: boolean }
): void {
  const pag = ctx.store.pagination[key];
  pag.lastApiAt = Date.now();
  if (patch.hasMore === true || patch.hasMore === false) {
    pag.hasMore = patch.hasMore;
  }
  if (patch.emptyPage === true) {
    pag.emptyApiPages += 1;
  } else if (patch.emptyPage === false) {
    pag.emptyApiPages = 0;
  }
}

export class CollectAbortedError extends Error {
  constructor(message = "采集任务已取消") {
    super(message);
    this.name = "CollectAbortedError";
  }
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new CollectAbortedError(
      typeof signal.reason === "string" ? signal.reason : "采集任务已取消"
    );
  }
}

export function randomBetween(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

export function sleepAbortable(
  ms: number,
  signal: AbortSignal,
  finishEarlySignal?: AbortSignal
): Promise<void> {
  if (signal.aborted) return Promise.reject(new CollectAbortedError());
  if (finishEarlySignal?.aborted) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      finishEarlySignal?.removeEventListener("abort", onFinishEarly);
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(new CollectAbortedError());
    };
    const onFinishEarly = () => {
      cleanup();
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    finishEarlySignal?.addEventListener("abort", onFinishEarly, { once: true });
  });
}

export function normalizeText(value: unknown, maxLen = DEFAULT_MAX_ITEM_TEXT): string {
  if (value === null || value === undefined) return "";
  const text = String(value)
    .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export function parseCountNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    return value >= 0 ? value : 0;
  }
  const s = String(value).replace(/,/g, "").trim();
  if (!s) return undefined;
  const match = s.match(/^([0-9]+(?:\.[0-9]+)?)\s*([亿万wWkKmM])?\+?$/);
  if (!match) {
    const plain = Number.parseFloat(s);
    return Number.isFinite(plain) && plain >= 0 ? plain : undefined;
  }
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num)) return undefined;
  const unit = match[2];
  if (!unit) return num;
  if (unit === "亿") return Math.round(num * 100_000_000);
  if (unit === "万" || unit === "w" || unit === "W") return Math.round(num * 10_000);
  if (unit === "k" || unit === "K") return Math.round(num * 1_000);
  if (unit === "m" || unit === "M") return Math.round(num * 1_000_000);
  return num;
}

export function createInitialItemMediaMeta(params: {
  mediaType: SocialItemMediaType;
  imageCount?: number;
  durationSec?: number;
  isPinned?: boolean;
}): SocialItemMediaMeta {
  return {
    mediaType: params.mediaType,
    ...(params.imageCount !== undefined ? { imageCount: params.imageCount } : {}),
    ...(params.durationSec !== undefined ? { durationSec: params.durationSec } : {}),
    ...(params.isPinned ? { isPinned: true } : {}),
    selectedForDeepDive: false,
    captureStatus: "not_selected",
    capturedAssetIds: [],
  };
}

export function formatCountText(value: unknown): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value >= 10000) {
      return `${(value / 10000).toFixed(1).replace(/\.0$/, "")}万`;
    }
    return String(Math.floor(value));
  }
  const s = normalizeText(value, 30);
  return s || undefined;
}

export function formatTimestamp(value: unknown): string | undefined {
  if (!value) return undefined;
  let d: Date | null = null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    d = new Date(ms);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      d = new Date(n > 1e12 ? n : n * 1000);
    } else {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) d = parsed;
      else return normalizeText(trimmed, 30);
    }
  }
  if (!d || Number.isNaN(d.getTime())) return undefined;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function mergeProfileInfo(
  target: SocialProfileInfo,
  patch: Partial<SocialProfileInfo>
): void {
  if (patch.nickname && !target.nickname) target.nickname = normalizeText(patch.nickname, 80);
  if (patch.handle && !target.handle) target.handle = normalizeText(patch.handle, 80);
  if (patch.uid && !target.uid) target.uid = normalizeText(patch.uid, 120);
  if (patch.bio && (!target.bio || patch.bio.length > target.bio.length)) {
    target.bio = normalizeText(patch.bio, 500);
  }
  if (patch.ipLocation && !target.ipLocation) {
    target.ipLocation = normalizeText(patch.ipLocation, 60);
  }
  if (patch.gender && !target.gender) target.gender = normalizeText(patch.gender, 20);
  if (patch.verifiedText && !target.verifiedText) {
    target.verifiedText = normalizeText(patch.verifiedText, 120);
  }
  if (patch.stats && patch.stats.length > 0) {
    const existing = new Map(target.stats.map((s) => [s.label, s.value]));
    for (const st of patch.stats) {
      const label = normalizeText(st.label, 30);
      const value = normalizeText(st.value, 30);
      if (label && value && !existing.has(label)) {
        existing.set(label, value);
      }
    }
    target.stats = Array.from(existing.entries())
      .slice(0, 10)
      .map(([label, value]) => ({ label, value }));
  }
  if (patch.tags && patch.tags.length > 0) {
    const seen = new Set(target.tags);
    for (const raw of patch.tags) {
      const tag = normalizeText(raw, 40);
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        target.tags.push(tag);
      }
    }
    target.tags = target.tags.slice(0, 15);
  }
}

export function dedupeAndTrimItems(
  items: SocialSectionItem[],
  maxItems: number | null = DEFAULT_MAX_ITEMS_PER_SECTION,
  maxTextLen = DEFAULT_MAX_ITEM_TEXT,
  maxTitleLen = DEFAULT_MAX_ITEM_TITLE,
  platform?: SocialPlatform
): SocialSectionItem[] {
  const seenIds = new Set<string>();
  const seenText = new Set<string>();
  const out: SocialSectionItem[] = [];

  for (const item of items) {
    const text = normalizeText(item.text, maxTextLen);
    const title = item.title ? normalizeText(item.title, maxTitleLen) : undefined;
    const hasMedia = Boolean(item.media && item.media.mediaType !== "text");
    if (!text && !title && !hasMedia) continue;

    const id = item.id ? normalizeText(item.id, 80) : "";
    const textKey = `${title || ""}|${text}`.slice(0, 100);
    if (id && seenIds.has(id)) continue;
    if (!id && seenText.has(textKey)) continue;
    if (id) seenIds.add(id);
    seenText.add(textKey);

    const safeUrl =
      item.url && isAllowedPlatformUrl(item.url, platform)
        ? item.url.slice(0, 400)
        : undefined;

    out.push({
      id: id || `dom_${out.length + 1}_${Math.abs(hashText(textKey)).toString(36)}`,
      ...(title ? { title } : {}),
      text,
      ...(item.publishedAt ? { publishedAt: normalizeText(item.publishedAt, 40) } : {}),
      ...(item.likesText ? { likesText: normalizeText(item.likesText, 30) } : {}),
      tags: Array.from(
        new Set((item.tags || []).map((t) => normalizeText(t, 30)).filter(Boolean))
      ).slice(0, 8),
      ...(item.isRepost ? { isRepost: true } : {}),
      ...(safeUrl ? { url: safeUrl } : {}),
      ...(item.media ? { media: item.media } : {}),
    });

    if (maxItems !== null && out.length >= maxItems) break;
  }

  return out;
}

function hashText(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return h;
}

export function appendSectionItems(
  ctx: SocialAdapterContext,
  key: SocialSectionKey,
  incoming: SocialSectionItem[]
): number {
  const section = ctx.store.sections[key];
  const prevLen = section.items.length;
  section.items = dedupeAndTrimItems(
    [...section.items, ...incoming],
    ctx.maxItemsPerSection,
    DEFAULT_MAX_ITEM_TEXT,
    DEFAULT_MAX_ITEM_TITLE,
    ctx.platform
  );
  if (section.items.length > prevLen) {
    ctx.store.lastSignalAt[key] = Date.now();
  }
  return section.items.length - prevLen;
}

export function setSectionStatus(
  ctx: SocialAdapterContext,
  key: SocialSectionKey,
  status: SocialSectionStatus,
  message?: string
): void {
  const section = ctx.store.sections[key];
  section.status = status;
  section.statusMessage = message;
  ctx.setSectionProgress(key, {
    status,
    count: section.items.length,
    ...(message ? { message } : {}),
  });
}

const MAX_SAFE_JSON_POST_DATA_LEN = 65_536;
const MAX_SAFE_JSON_FALLBACK_BODY_LEN = 5 * 1024 * 1024;

/**
 * Registers passive JSON response listeners on a Playwright Page.
 * Must be called BEFORE page.goto().
 */
export function registerSafeJsonListeners(
  page: Page,
  signal: AbortSignal,
  entries: SafeJsonListenerEntry[],
  onLog?: (level: "info" | "warn" | "error", text: string) => void
): SafeJsonListenerCleanup {
  const pending = new Set<Promise<void>>();
  let disposed = false;

  const handler = (response: Response) => {
    if (signal.aborted || disposed) return;
    try {
      if (!response.ok()) return;
      const headers = response.headers();
      const contentType = (headers["content-type"] || "").trim().toLowerCase();
      const request = response.request();
      const method = (request.method() || "GET").toUpperCase();
      const resourceType = request.resourceType();
      const status = response.status();

      const isJsonContentType = contentType.includes("json");
      const canFallbackNonJson =
        (resourceType === "xhr" || resourceType === "fetch") &&
        (contentType === "" || contentType.startsWith("text/plain"));

      if (!isJsonContentType && !canFallbackNonJson) return;

      const eligible = entries.filter(
        (e) => isJsonContentType || (e.allowNonJsonContentType && canFallbackNonJson)
      );
      if (eligible.length === 0) return;

      let postData: string | null = null;
      if (method !== "GET" && method !== "HEAD") {
        try {
          const rawPostData = request.postData();
          if (
            typeof rawPostData === "string" &&
            rawPostData.length <= MAX_SAFE_JSON_POST_DATA_LEN
          ) {
            postData = rawPostData;
          }
        } catch {
          postData = null;
        }
      }

      const meta: SafeJsonRequestMeta = {
        method,
        postData,
        contentType,
        status,
        resourceType,
      };

      const url = response.url();
      const matched = eligible.filter((e) => e.match(url, meta));
      if (matched.length === 0) return;

      const task = (async () => {
        let data: unknown;
        try {
          if (isJsonContentType) {
            data = await response.json();
          } else {
            const contentLengthHeader = headers["content-length"];
            if (contentLengthHeader !== undefined) {
              const contentLength = Number.parseInt(contentLengthHeader, 10);
              if (
                Number.isFinite(contentLength) &&
                contentLength > MAX_SAFE_JSON_FALLBACK_BODY_LEN
              ) {
                return;
              }
            }
            const text = await response.text();
            if (text.length > MAX_SAFE_JSON_FALLBACK_BODY_LEN) {
              return;
            }
            const trimmed = text.trimStart();
            if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
              return;
            }
            data = JSON.parse(trimmed);
          }
        } catch {
          return;
        }
        if (signal.aborted || disposed) return;

        for (const entry of matched) {
          try {
            entry.onJson(url, data, meta);
          } catch (err) {
            onLog?.(
              "warn",
              `解析响应数据时跳过异常片段: ${err instanceof Error ? err.message : "unknown"}`
            );
          }
        }
      })();

      pending.add(task);
      void task.finally(() => {
        pending.delete(task);
      });
    } catch {
      // Ignore closed page/response errors during navigation or teardown
    }
  };

  const flushPending = async (timeoutMs = 1500): Promise<void> => {
    if (pending.size === 0 || signal.aborted) return;
    const tasks = Array.from(pending);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    try {
      const timeoutPromise = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(0, timeoutMs));
      });
      const abortPromise = new Promise<void>((resolve) => {
        onAbort = () => resolve();
        signal.addEventListener("abort", onAbort, { once: true });
      });
      await Promise.race([
        Promise.allSettled(tasks).then(() => undefined),
        timeoutPromise,
        abortPromise,
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
  };

  page.on("response", handler);
  const cleanup: SafeJsonListenerCleanup = Object.assign(
    () => {
      disposed = true;
      page.off("response", handler);
    },
    { flushPending }
  );
  return cleanup;
}

export interface SmoothScrollCollectOptions {
  targetCount?: number | null;
  finishEarlySignal?: AbortSignal;
  getPagination?: () => SocialSectionPaginationState;
  onProgressHint?: (msg: string) => void;
  onCaptchaDetected?: () => Promise<boolean>; // 返回 true 表示中断当前滚动
  flushPending?: (timeoutMs?: number) => Promise<void>;
}

export interface SmoothScrollCollectResult {
  stoppedReason:
    | "target_reached"
    | "finish_early"
    | "no_more"
    | "stalled"
    | "captcha_or_login";
}

/**
 * Dynamic goal-driven smooth scrolling helper.
 * Supports both window scrolling and inner scrollable containers (e.g. #douyin-right-container).
 * Respects targetCount (null = unlimited), finishEarlySignal, API hasMore, bottom-end markers,
 * captcha callbacks, periodic breathing pauses (every 100 new items), and anti-stall fuses.
 */
export async function smoothScrollCollect(
  getPage: () => Page,
  signal: AbortSignal,
  getCount: () => number,
  options?: SmoothScrollCollectOptions
): Promise<SmoothScrollCollectResult> {
  const targetCount =
    options?.targetCount === undefined
      ? DEFAULT_MAX_ITEMS_PER_SECTION
      : options.targetCount;
  const finishEarlySignal = options?.finishEarlySignal;
  const getPagination = options?.getPagination;
  const onProgressHint = options?.onProgressHint;
  const onCaptchaDetected = options?.onCaptchaDetected;
  const flushPending = options?.flushPending;

  let prevCount = getCount();
  let lastRestAtCount = prevCount;
  let lastProgressAt = Date.now();
  let atBottomNoNewRounds = 0;
  let bottomTextNoNewRounds = 0;
  let prevScrollHeight = -1;
  let lastWindowY: number | null = null;
  let usedInnerScroll = false;
  let stoppedReason: SmoothScrollCollectResult["stoppedReason"] = "stalled";

  const scrollStepBy = async (
    stepPxOrRatio: { ratio?: number; fixedPx?: number },
    behavior: "smooth" | "auto" = "smooth"
  ): Promise<{
    winY: number;
    docHeight: number;
    innerScrollTop: number;
    innerScrollHeight: number;
    innerClientHeight: number;
    atBottom: boolean;
    remainingScroll: number;
    scrolledInner: boolean;
    hasBottomText: boolean;
  }> => {
    const result = await getPage().evaluate(
      ({ ratio, fixedPx, prevWinY, scrollBehavior, bottomPattern }) => {
        const isScrollableCandidate = (el: Element): el is HTMLElement => {
          if (!(el instanceof HTMLElement)) return false;
          const style = window.getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") {
            return false;
          }
          const oy = style.overflowY;
          if (oy !== "auto" && oy !== "scroll" && oy !== "overlay") {
            return false;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width < 300 || rect.height < 200) return false;
          return el.scrollHeight > el.clientHeight + 50;
        };

        const findInnerContainer = (): HTMLElement | null => {
          for (const sel of ["#douyin-right-container", "main"]) {
            const el = document.querySelector(sel);
            if (el && isScrollableCandidate(el)) return el;
          }
          let best: HTMLElement | null = null;
          let bestRange = 0;
          const all = document.querySelectorAll("div, section, article, main");
          for (const el of Array.from(all)) {
            if (!isScrollableCandidate(el)) continue;
            const range = el.scrollHeight - el.clientHeight;
            if (range > bestRange) {
              bestRange = range;
              best = el;
            }
          }
          return best;
        };

        const winY = window.scrollY;
        const winH = window.innerHeight || 860;
        const docHeight = document.documentElement.scrollHeight;
        const docCanScroll = docHeight > winH + 50;
        const winAtBottom = winY + winH >= docHeight - 24;
        const winDidNotMove = prevWinY !== null && Math.abs(winY - prevWinY) < 8;
        const step =
          fixedPx !== undefined ? fixedPx : Math.max(480, Math.round(winH * (ratio ?? 1.1)));

        const inner =
          !docCanScroll || winAtBottom || winDidNotMove
            ? findInnerContainer()
            : null;

        let scrolledInner = false;
        if (fixedPx !== undefined) {
          if (inner) {
            inner.scrollBy({ top: step, behavior: scrollBehavior });
            scrolledInner = true;
          } else {
            window.scrollBy({ top: step, behavior: scrollBehavior });
          }
        } else {
          if (docCanScroll && !winAtBottom) {
            window.scrollBy({ top: step, behavior: scrollBehavior });
          }
          if (inner) {
            inner.scrollBy({ top: step, behavior: scrollBehavior });
            scrolledInner = true;
          }
        }

        const innerScrollTop = inner ? inner.scrollTop : 0;
        const innerScrollHeight = inner ? inner.scrollHeight : 0;
        const innerClientHeight = inner ? inner.clientHeight : 0;

        const remainingScroll = inner
          ? Math.max(0, innerScrollHeight - (innerScrollTop + innerClientHeight))
          : Math.max(0, docHeight - (winY + winH));
        const atBottom = remainingScroll <= 120;

        const textSampleSource = inner
          ? inner.innerText || ""
          : document.body?.innerText || "";
        const bottomSlice = textSampleSource.slice(-1500);
        const hasBottomText = new RegExp(bottomPattern).test(bottomSlice);

        return {
          winY,
          docHeight,
          innerScrollTop,
          innerScrollHeight,
          innerClientHeight,
          atBottom,
          remainingScroll,
          scrolledInner,
          hasBottomText,
        };
      },
      {
        ratio: stepPxOrRatio.ratio,
        fixedPx: stepPxOrRatio.fixedPx,
        prevWinY: lastWindowY,
        scrollBehavior: behavior,
        bottomPattern: BOTTOM_END_TEXT_RE.source,
      }
    );
    lastWindowY = result.winY;
    if (result.scrolledInner) {
      usedInnerScroll = true;
    }
    return result;
  };

  try {
    while (true) {
      throwIfAborted(signal);
      if (finishEarlySignal?.aborted) {
        stoppedReason = "finish_early";
        break;
      }

      const currentCount = getCount();
      if (targetCount !== null && currentCount >= targetCount) {
        stoppedReason = "target_reached";
        break;
      }

      const pagBefore = getPagination?.();
      if (pagBefore && pagBefore.hasMore === false) {
        await flushPending?.(800);
        stoppedReason = "no_more";
        break;
      }

      let scrollInfo;
      try {
        const stepRatio = 1.0 + Math.random() * 0.25;
        scrollInfo = await scrollStepBy({ ratio: stepRatio }, "smooth");
      } catch {
        throwIfAborted(signal);
        if (finishEarlySignal?.aborted) {
          stoppedReason = "finish_early";
          break;
        }
        stoppedReason = "stalled";
        break;
      }

      const waitMs =
        scrollInfo.remainingScroll > 400
          ? randomBetween(350, 600)
          : randomBetween(950, 1550);
      await sleepAbortable(waitMs, signal, finishEarlySignal);

      throwIfAborted(signal);
      if (finishEarlySignal?.aborted) {
        stoppedReason = "finish_early";
        break;
      }

      // If an API response just arrived within the last 600ms, let in-flight JSON settle briefly
      const pagAfterWait = getPagination?.();
      if (
        pagAfterWait &&
        pagAfterWait.lastApiAt > 0 &&
        Date.now() - pagAfterWait.lastApiAt < 600
      ) {
        await sleepAbortable(500, signal, finishEarlySignal);
        throwIfAborted(signal);
        if (finishEarlySignal?.aborted) {
          stoppedReason = "finish_early";
          break;
        }
      }

      const pagNow = getPagination?.();
      if (pagNow && pagNow.hasMore === false) {
        await flushPending?.(800);
        stoppedReason = "no_more";
        break;
      }

      const nextCount = getCount();
      if (targetCount !== null && nextCount >= targetCount) {
        stoppedReason = "target_reached";
        break;
      }

      const currentHeight = scrollInfo.scrolledInner
        ? scrollInfo.innerScrollHeight
        : scrollInfo.docHeight;
      const heightGrew = prevScrollHeight >= 0 && currentHeight > prevScrollHeight + 24;
      prevScrollHeight = currentHeight;

      if (nextCount > prevCount) {
        prevCount = nextCount;
        lastProgressAt = Date.now();
        atBottomNoNewRounds = 0;
        bottomTextNoNewRounds = 0;

        if (nextCount - lastRestAtCount >= 100) {
          lastRestAtCount = nextCount;
          onProgressHint?.(`已累计采集 ${nextCount} 条，短暂停顿以降低风控…`);
          await sleepAbortable(randomBetween(1800, 2600), signal, finishEarlySignal);
          throwIfAborted(signal);
          if (finishEarlySignal?.aborted) {
            stoppedReason = "finish_early";
            break;
          }
        }
        continue;
      }

      // No new items in this round; only burn stall/nudge budget while at bottom
      if (scrollInfo.atBottom) {
        atBottomNoNewRounds += 1;
      } else {
        atBottomNoNewRounds = 0;
      }

      if (scrollInfo.hasBottomText) {
        bottomTextNoNewRounds += 1;
        if (bottomTextNoNewRounds >= 2) {
          await flushPending?.(800);
          stoppedReason = "no_more";
          break;
        }
      } else {
        bottomTextNoNewRounds = 0;
      }

      if (atBottomNoNewRounds === 2) {
        // Wake lazy-load intersection sentinels: scroll up 240px then down 600px
        try {
          await scrollStepBy({ fixedPx: -240 }, "auto");
          await sleepAbortable(260, signal, finishEarlySignal);
          throwIfAborted(signal);
          if (finishEarlySignal?.aborted) {
            stoppedReason = "finish_early";
            break;
          }
          await scrollStepBy({ fixedPx: 600 }, "smooth");
          await sleepAbortable(randomBetween(700, 1000), signal, finishEarlySignal);
          throwIfAborted(signal);
          if (finishEarlySignal?.aborted) {
            stoppedReason = "finish_early";
            break;
          }
        } catch (err) {
          if (err instanceof CollectAbortedError) throw err;
        }

        if (!finishEarlySignal?.aborted) {
          const postNudgePag = getPagination?.();
          if (postNudgePag && postNudgePag.hasMore === false) {
            await flushPending?.(800);
            stoppedReason = "no_more";
            break;
          }
          const postNudgeCount = getCount();
          if (targetCount !== null && postNudgeCount >= targetCount) {
            stoppedReason = "target_reached";
            break;
          }
          if (postNudgeCount > prevCount) {
            prevCount = postNudgeCount;
            lastProgressAt = Date.now();
            atBottomNoNewRounds = 0;
            bottomTextNoNewRounds = 0;
            continue;
          }

          const signals = await detectCommonPageSignals(getPage());
          if (signals.hasCaptcha && !finishEarlySignal?.aborted) {
            if (onCaptchaDetected) {
              const shouldStop = await onCaptchaDetected();
              if (shouldStop) {
                stoppedReason = "captcha_or_login";
                break;
              }
              // Captcha was resolved; reset stall trackers and keep scrolling
              atBottomNoNewRounds = 0;
              bottomTextNoNewRounds = 0;
              lastProgressAt = Date.now();
              prevScrollHeight = -1;
              lastWindowY = null;
              usedInnerScroll = false;
              continue;
            }
            stoppedReason = "captcha_or_login";
            break;
          }
        }
      }

      const lastActivityAt = Math.max(lastProgressAt, getPagination?.()?.lastApiAt ?? 0);
      const stalledByTime = Date.now() - lastActivityAt >= 15_000;
      const stalledByRounds = atBottomNoNewRounds >= 4 && !heightGrew;

      if (stalledByTime && !finishEarlySignal?.aborted) {
        const midSignals = await detectCommonPageSignals(getPage());
        if (midSignals.hasCaptcha && !finishEarlySignal?.aborted) {
          if (onCaptchaDetected) {
            const shouldStop = await onCaptchaDetected();
            if (shouldStop) {
              stoppedReason = "captcha_or_login";
              break;
            }
            atBottomNoNewRounds = 0;
            bottomTextNoNewRounds = 0;
            lastProgressAt = Date.now();
            prevScrollHeight = -1;
            lastWindowY = null;
            usedInnerScroll = false;
            continue;
          }
          stoppedReason = "captcha_or_login";
          break;
        }
      }

      if (stalledByRounds || stalledByTime) {
        await flushPending?.(800);
        stoppedReason = "stalled";
        break;
      }
    }
  } finally {
    // Return gently toward top so tab bar stays easy to interact with
    try {
      await getPage().evaluate((resetInner) => {
        window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        if (!resetInner) return;
        const isScrollableResettable = (el: Element): el is HTMLElement => {
          if (!(el instanceof HTMLElement)) return false;
          if (el.scrollTop <= 0) return false;
          const style = window.getComputedStyle(el);
          const oy = style.overflowY;
          if (oy !== "auto" && oy !== "scroll" && oy !== "overlay") return false;
          const rect = el.getBoundingClientRect();
          if (rect.width < 300 || rect.height < 200) return false;
          return el.scrollHeight > el.clientHeight + 50;
        };
        for (const sel of ["#douyin-right-container", "main"]) {
          const el = document.querySelector(sel);
          if (el instanceof HTMLElement && el.scrollTop > 0) {
            el.scrollTop = 0;
          }
        }
        const candidates = document.querySelectorAll("div, section, article, main");
        for (const el of Array.from(candidates)) {
          if (isScrollableResettable(el)) {
            el.scrollTop = 0;
          }
        }
      }, usedInnerScroll);
    } catch {
      // Ignore
    }
  }

  return { stoppedReason };
}

export interface CommonPageSignals {
  url: string;
  title: string;
  bodyTextSample: string;
  hasCaptcha: boolean;
  hasLoginWall: boolean;
  isNotFound: boolean;
  hint?: string;
}

export async function detectCommonPageSignals(page: Page): Promise<CommonPageSignals> {
  const url = page.url();
  let title = "";
  let bodyTextSample = "";

  try {
    const snap = await page.evaluate(() => {
      const txt = (document.body?.innerText || "").slice(0, 2500);
      return {
        title: document.title || "",
        txt,
      };
    });
    title = snap.title;
    bodyTextSample = snap.txt;
  } catch {
    return {
      url,
      title,
      bodyTextSample,
      hasCaptcha: false,
      hasLoginWall: false,
      isNotFound: false,
    };
  }

  const combined = `${title}\n${bodyTextSample}`;

  const hasCaptcha =
    /验证码|安全验证|人机验证|拖动滑块|完成拼图|请点击下图|旋转图片|环境异常|访问频次过高/.test(
      combined
    ) || /captcha|verifycenter|sec\.douyin|baxia/i.test(url);

  const hasLoginWall =
    /扫码登录|请先登录|登录后查看更多|立即登录|手机验证码登录|使用.*扫码|账号登录/.test(
      combined
    ) || /passport\.weibo\.com|login\.sina\.com\.cn|\/login\b/i.test(url);

  const isNotFound =
    /用户不存在|账号已注销|该账号已封禁|抱歉，您访问的页面不存在|页面不存在|内容不存在|已删除|找不到该用户/.test(
      combined
    );

  let hint: string | undefined;
  if (hasCaptcha) hint = "检测到安全验证或验证码，请在弹出的浏览器窗口手动完成";
  else if (isNotFound) hint = "页面提示该账号不存在或已注销";
  else if (hasLoginWall) hint = "页面需要登录才能查看完整内容";

  return {
    url,
    title,
    bodyTextSample,
    hasCaptcha,
    hasLoginWall,
    isNotFound,
    hint,
  };
}

export async function extractGenericDomCards(
  page: Page,
  selectors: string[],
  idPrefix: string,
  maxItems: number | null = DEFAULT_MAX_ITEMS_PER_SECTION,
  platform?: SocialPlatform
): Promise<SocialSectionItem[]> {
  const domLimit = maxItems === null ? MAX_DOM_FALLBACK_ITEMS_WHEN_UNLIMITED : maxItems;
  try {
    const rawItems = await page.evaluate(
      ({ sels, limit }) => {
        const results: Array<{ text: string; url?: string }> = [];
        const seen = new Set<string>();
        for (const sel of sels) {
          const nodes = Array.from(document.querySelectorAll(sel));
          if (nodes.length === 0) continue;
          for (const node of nodes) {
            const text = (node.textContent || "").replace(/\s+/g, " ").trim();
            if (text.length < 4) continue;
            const key = text.slice(0, 80);
            if (seen.has(key)) continue;
            seen.add(key);
            const anchor =
              node.tagName.toLowerCase() === "a"
                ? (node as HTMLAnchorElement)
                : node.querySelector("a[href]") as HTMLAnchorElement | null;
            results.push({
              text: text.slice(0, 300),
              url: anchor?.href || undefined,
            });
            if (results.length >= limit) return results;
          }
          if (results.length > 0) return results;
        }
        return results;
      },
      { sels: selectors, limit: domLimit }
    );

    return dedupeAndTrimItems(
      rawItems.map((r, idx) => ({
        id: `${idPrefix}_${idx + 1}_${Math.abs(hashText(r.text)).toString(36)}`,
        text: r.text,
        tags: [],
        ...(r.url ? { url: r.url } : {}),
      })),
      maxItems,
      DEFAULT_MAX_ITEM_TEXT,
      DEFAULT_MAX_ITEM_TITLE,
      platform
    );
  } catch {
    return [];
  }
}

export async function clickSemanticTab(
  page: Page,
  patterns: RegExp[]
): Promise<"clicked" | "not_found"> {
  try {
    const clicked = await page.evaluate((patternSources) => {
      const regexes = patternSources.map((p) => new RegExp(p));
      const candidates = Array.from(
        document.querySelectorAll(
          '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], header a, button, a'
        )
      );
      for (const el of candidates) {
        const htmlEl = el as HTMLElement;
        if (htmlEl.closest('aside, nav, [class*="side-bar"]')) continue;
        const rect = htmlEl.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        // Skip very large container elements
        if (rect.width > 360 || rect.height > 120) continue;
        const text = (htmlEl.innerText || htmlEl.textContent || "")
          .replace(/\s+/g, " ")
          .trim();
        if (!text || text.length > 24) continue;
        if (regexes.some((re) => re.test(text))) {
          htmlEl.click();
          return true;
        }
      }
      return false;
    }, patterns.map((r) => r.source));
    return clicked ? "clicked" : "not_found";
  } catch {
    return "not_found";
  }
}

export async function hasSemanticTab(
  page: Page,
  patterns: RegExp[]
): Promise<boolean> {
  try {
    return await page.evaluate((patternSources) => {
      const regexes = patternSources.map((p) => new RegExp(p));
      const candidates = Array.from(
        document.querySelectorAll(
          '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], nav a, button, span, div'
        )
      );
      for (const el of candidates) {
        const htmlEl = el as HTMLElement;
        const rect = htmlEl.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.width > 300 || rect.height > 100) continue;
        const text = (htmlEl.innerText || htmlEl.textContent || "")
          .replace(/\s+/g, " ")
          .trim();
        if (!text || text.length > 20) continue;
        if (regexes.some((re) => re.test(text))) {
          return true;
        }
      }
      return false;
    }, patterns.map((r) => r.source));
  } catch {
    return false;
  }
}

export function buildCollectionFromStore(
  ctx: SocialAdapterContext
): SocialProfileCollection {
  return {
    platform: ctx.platform,
    inputUrl: ctx.inputUrl,
    resolvedUrl: ctx.resolvedUrl,
    collectedAt: Date.now(),
    profile: {
      ...ctx.store.profile,
      stats: [...ctx.store.profile.stats],
      tags: [...ctx.store.profile.tags],
    },
    sections: {
      posts: {
        ...ctx.store.sections.posts,
        items: dedupeAndTrimItems(
          ctx.store.sections.posts.items,
          ctx.maxItemsPerSection,
          DEFAULT_MAX_ITEM_TEXT,
          DEFAULT_MAX_ITEM_TITLE,
          ctx.platform
        ),
      },
      recommends: {
        ...ctx.store.sections.recommends,
        items: dedupeAndTrimItems(
          ctx.store.sections.recommends.items,
          ctx.maxItemsPerSection,
          DEFAULT_MAX_ITEM_TEXT,
          DEFAULT_MAX_ITEM_TITLE,
          ctx.platform
        ),
      },
      likes: {
        ...ctx.store.sections.likes,
        items: dedupeAndTrimItems(
          ctx.store.sections.likes.items,
          ctx.maxItemsPerSection,
          DEFAULT_MAX_ITEM_TEXT,
          DEFAULT_MAX_ITEM_TITLE,
          ctx.platform
        ),
      },
      favorites: {
        ...ctx.store.sections.favorites,
        items: dedupeAndTrimItems(
          ctx.store.sections.favorites.items,
          ctx.maxItemsPerSection,
          DEFAULT_MAX_ITEM_TEXT,
          DEFAULT_MAX_ITEM_TITLE,
          ctx.platform
        ),
      },
    },
  };
}
