import type {
  SocialItemMediaType,
  SocialSectionItem,
  SocialSectionKey,
} from "@/types/domain";
import { detectSinglePostHint, isAllowedPlatformUrl } from "../url-client";
import {
  appendSectionItems,
  buildCollectionFromStore,
  clickSemanticTab,
  createInitialItemMediaMeta,
  detectCommonPageSignals,
  extractGenericDomCards,
  finalizeCapturedSections,
  formatCountText,
  formatTimestamp,
  isTerminalSectionStatus,
  MAX_DOM_FALLBACK_ITEMS_WHEN_UNLIMITED,
  mergeProfileInfo,
  normalizeLandedProfilePage,
  normalizeText,
  parseCountNumber,
  randomBetween,
  registerSafeJsonListeners,
  setSectionStatus,
  sleepAbortable,
  smoothScrollCollect,
  throwIfAborted,
  updateSectionPagination,
} from "./common";
import type {
  EphemeralItemMedia,
  SocialAdapterContext,
  SocialPlatformAdapter,
} from "./types";

const MAX_WAIT_ROUNDS = 10;

interface XhsJobState {
  targetUserId: string | null;
  flushPendingResponses: ((timeoutMs?: number) => Promise<void>) | null;
}

const jobStates = new WeakMap<SocialAdapterContext, XhsJobState>();

function extractXhsUserIdFromUrl(urlStr: string): string | null {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    const match = u.pathname.match(/\/user\/profile\/([a-f0-9]+)/i);
    return match?.[1] ? match[1].toLowerCase() : null;
  } catch {
    const match = urlStr.match(/\/user\/profile\/([a-f0-9]+)/i);
    return match?.[1] ? match[1].toLowerCase() : null;
  }
}

function getJobState(ctx: SocialAdapterContext): XhsJobState {
  let state = jobStates.get(ctx);
  if (!state) {
    state = {
      targetUserId: extractXhsUserIdFromUrl(ctx.resolvedUrl),
      flushPendingResponses: null,
    };
    jobStates.set(ctx, state);
  }
  return state;
}

function isMatchingXhsApiUser(
  reqUrl: string,
  targetUserId: string | null,
  currentPageUrl: string
): boolean {
  // Never accept list API responses while still on a single note page
  if (!currentPageUrl || detectSinglePostHint(currentPageUrl, "xiaohongshu")) {
    return false;
  }
  const pageUserId = extractXhsUserIdFromUrl(currentPageUrl);
  if (targetUserId && pageUserId && pageUserId !== targetUserId) {
    return false;
  }
  if (!targetUserId) {
    return Boolean(pageUserId);
  }
  try {
    const u = new URL(reqUrl);
    const reqUserId = u.searchParams.get("user_id")?.trim().toLowerCase();
    if (!reqUserId) {
      return Boolean(pageUserId && pageUserId === targetUserId);
    }
    return reqUserId === targetUserId.toLowerCase();
  } catch {
    return false;
  }
}

function normalizeXhsCoverUrl(coverRaw: unknown): string | undefined {
  if (!coverRaw || typeof coverRaw !== "object") return undefined;
  const cover = coverRaw as Record<string, unknown>;
  const candidates: unknown[] = [cover.url_default, cover.url_pre, cover.url];
  if (Array.isArray(cover.info_list)) {
    for (const info of cover.info_list) {
      if (info && typeof info === "object") {
        candidates.push((info as Record<string, unknown>).url);
      }
    }
  }
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("//")) return `https:${trimmed}`;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
  }
  return undefined;
}

function parseXhsNotesPage(
  raw: unknown,
  ephemeralOut?: Map<string, EphemeralItemMedia>
): { items: SocialSectionItem[]; hasMore: boolean | null; isEmptyList: boolean } {
  if (!raw || typeof raw !== "object") {
    return { items: [], hasMore: null, isEmptyList: false };
  }
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;
  const rawHasMore = data.has_more;
  const hasMore =
    rawHasMore === false || rawHasMore === 0
      ? false
      : rawHasMore === true || rawHasMore === 1
        ? true
        : null;
  const notes = Array.isArray(data.notes) ? data.notes : [];
  const items: SocialSectionItem[] = [];

  for (const entry of notes) {
    if (!entry || typeof entry !== "object") continue;
    const n = entry as Record<string, unknown>;
    const noteId = n.note_id || n.id ? String(n.note_id || n.id) : "";
    const title = normalizeText(n.display_title || n.title || "", 120);
    const desc = normalizeText(n.desc || n.title || n.display_title || "");
    const interact =
      n.interact_info && typeof n.interact_info === "object"
        ? (n.interact_info as Record<string, unknown>)
        : {};
    const likesCount = parseCountNumber(interact.liked_count);
    const likesText = formatCountText(interact.liked_count);
    const time = formatTimestamp(n.time ?? n.last_update_time);
    const xsecToken = n.xsec_token ? String(n.xsec_token) : "";
    const url = noteId
      ? `https://www.xiaohongshu.com/explore/${encodeURIComponent(noteId)}${
          xsecToken ? `?xsec_token=${encodeURIComponent(xsecToken)}` : ""
        }`
      : undefined;

    const coverUrl = normalizeXhsCoverUrl(n.cover);
    const isVideo =
      n.type === "video" ||
      Boolean(n.video && typeof n.video === "object");
    const mediaType: SocialItemMediaType = isVideo
      ? "video"
      : coverUrl
        ? "image"
        : "text";
    const isPinned = Boolean(
      interact.sticky === true ||
        interact.sticky === 1 ||
        n.sticky === true ||
        n.sticky === 1
    );

    // Keep notes with empty title & desc if they carry a cover image/video
    if (!title && !desc && !coverUrl) continue;

    const itemId = noteId ? `xhs_${noteId}` : "";
    if (itemId && mediaType !== "text" && ephemeralOut) {
      const existing = ephemeralOut.get(itemId);
      if (!existing || (!existing.coverUrl && coverUrl)) {
        ephemeralOut.set(itemId, {
          mediaType,
          ...(coverUrl ? { coverUrl } : {}),
          ...(coverUrl && !isVideo ? { imageUrls: [coverUrl] } : {}),
          ...(isPinned ? { isPinned: true } : {}),
          ...(likesCount !== undefined ? { likesCount } : {}),
        });
      }
    }

    items.push({
      id: itemId,
      ...(title ? { title } : {}),
      text: desc || title || "",
      ...(time ? { publishedAt: time } : {}),
      ...(likesText ? { likesText } : {}),
      tags: [],
      ...(url ? { url } : {}),
      media: createInitialItemMediaMeta({
        mediaType,
        isPinned,
      }),
    });
  }

  return { items, hasMore, isEmptyList: notes.length === 0 };
}

async function extractXhsProfileFromDom(ctx: SocialAdapterContext): Promise<void> {
  try {
    const domProfile = await ctx.page.evaluate(() => {
      const pick = (selectors: string[]) => {
        for (const s of selectors) {
          const el = document.querySelector(s);
          const t = el?.textContent?.replace(/\s+/g, " ").trim();
          if (t) return t;
        }
        return undefined;
      };
      const nickname = pick([".user-name", '[class*="user-nickname"]', "main h1"]);
      const bio = pick([".user-desc", '[class*="user-desc"]']);
      const redIdRaw = pick([".user-redId", '[class*="user-redId"]']);
      const handle = redIdRaw
        ? redIdRaw.replace(/小红书号[:：]\s*/i, "").trim()
        : undefined;
      const ipRaw = pick([".user-IP", '[class*="user-IP"]']);
      const ipLocation = ipRaw
        ? ipRaw.replace(/IP属地[:：]\s*/i, "").trim()
        : undefined;

      const tags: string[] = [];
      document
        .querySelectorAll('.user-tags .tag-item, [class*="user-tags"] span')
        .forEach((el) => {
          const t = el.textContent?.replace(/\s+/g, " ").trim();
          if (t && t.length <= 24) tags.push(t);
        });

      const stats: Array<{ label: string; value: string }> = [];
      document
        .querySelectorAll('.data-info .info-part, [class*="data-info"] > div')
        .forEach((el) => {
          const value = el.querySelector(".count")?.textContent?.trim();
          const label = el.querySelector(".shows")?.textContent?.trim();
          if (value && label) {
            stats.push({ label, value });
          } else {
            const txt = el.textContent?.replace(/\s+/g, " ").trim() || "";
            const m = txt.match(/([0-9.]+[万wWkK]?)\s*(关注|粉丝|获赞与收藏|获赞)/);
            if (m) stats.push({ label: m[2], value: m[1] });
          }
        });

      return { nickname, bio, handle, ipLocation, tags, stats };
    });
    mergeProfileInfo(ctx.store.profile, domProfile);
  } catch {
    // Ignore DOM read failure
  }
}

async function detectXhsSectionPrivacy(
  page: SocialAdapterContext["page"],
  label: string
): Promise<boolean> {
  try {
    return await page.evaluate((sectionLabel) => {
      const text = (document.body?.innerText || "").slice(0, 4000);
      if (/对方已隐藏|仅自己可见|设为私密|该用户已开启隐私保护|暂不可见/.test(text)) {
        return true;
      }
      const re = new RegExp(`${sectionLabel}.*(隐藏|私密|不可见)`);
      return re.test(text);
    }, label);
  } catch {
    return false;
  }
}

async function extractXhsNoteCardsDom(
  idPrefix: string,
  page: SocialAdapterContext["page"],
  maxItems: number = MAX_DOM_FALLBACK_ITEMS_WHEN_UNLIMITED
): Promise<SocialSectionItem[]> {
  try {
    const raw = await page.evaluate((limit) => {
      const cards = Array.from(
        document.querySelectorAll("section.note-item, .note-item, [class*='note-item']")
      );
      const out: Array<{ title: string; text: string; likesText?: string; url?: string }> = [];
      const seen = new Set<string>();
      for (const card of cards) {
        const titleEl = card.querySelector('.title, .footer .title, a.title');
        const title = (titleEl?.textContent || "").replace(/\s+/g, " ").trim();
        const likesEl = card.querySelector('.like-wrapper .count, [class*="like"] .count');
        const likesText = (likesEl?.textContent || "").replace(/\s+/g, " ").trim() || undefined;
        const anchor = card.querySelector('a[href*="/explore/"], a[href*="/user/profile/"]') as HTMLAnchorElement | null;
        const fallbackText = (card.textContent || "").replace(/\s+/g, " ").trim();
        const text = title || fallbackText;
        if (text.length < 2) continue;
        const key = text.slice(0, 80);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          title: title.slice(0, 120),
          text: text.slice(0, 240),
          likesText,
          url: anchor?.href || undefined,
        });
        if (out.length >= limit) break;
      }
      return out;
    }, maxItems);
    return raw.map((item, idx) => ({
      id: `${idPrefix}_${idx + 1}`,
      ...(item.title ? { title: item.title } : {}),
      text: item.text,
      ...(item.likesText ? { likesText: item.likesText } : {}),
      tags: [],
      ...(item.url ? { url: item.url } : {}),
    }));
  } catch {
    return [];
  }
}

async function handleXhsSectionCaptcha(
  ctx: SocialAdapterContext,
  jobState: XhsJobState,
  label: string,
  tabPatterns: RegExp[]
): Promise<"resolved" | "finish_early" | "exhausted"> {
  let retryNotice: string | undefined;
  let round = 0;
  let signals = await detectCommonPageSignals(ctx.page);
  while (signals.hasCaptcha && !ctx.isFinishEarlyRequested() && round < MAX_WAIT_ROUNDS) {
    round++;
    const res = await ctx.waitForUser(
      "captcha",
      `采集小红书「${label}」时触发验证，请在浏览器窗口完成后点击“我已处理，继续”。`,
      retryNotice ? { retryNotice } : undefined
    );
    if (res.action === "finish_early") return "finish_early";
    await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
    await jobState.flushPendingResponses?.(1500);
    if (res.deescalated) {
      await clickSemanticTab(ctx.page, tabPatterns);
      await sleepAbortable(randomBetween(1000, 1500), ctx.signal, ctx.finishEarlySignal);
    }
    signals = await detectCommonPageSignals(ctx.page);
    if (signals.hasCaptcha && !ctx.isFinishEarlyRequested()) {
      retryNotice =
        res.trigger === "window_closed"
          ? "还没检测到验证通过，可以重新打开窗口继续验证。"
          : "还没检测到验证通过，请完成验证后再继续。";
    } else {
      retryNotice = undefined;
    }
  }
  if (ctx.isFinishEarlyRequested()) return "finish_early";
  return signals.hasCaptcha ? "exhausted" : "resolved";
}

async function collectXhsSection(
  ctx: SocialAdapterContext,
  key: SocialSectionKey
): Promise<void> {
  throwIfAborted(ctx.signal);
  const jobState = getJobState(ctx);

  if (key === "recommends") {
    setSectionStatus(ctx, "recommends", "unsupported", "小红书不支持「推荐」板块");
    return;
  }

  ctx.setPhase(key);

  if (!ctx.requestedSections[key]) {
    setSectionStatus(ctx, key, "skipped", "未勾选采集");
    return;
  }

  if (ctx.isFinishEarlyRequested()) {
    if (
      ctx.store.sections[key].items.length === 0 &&
      !isTerminalSectionStatus(ctx.store.sections[key].status)
    ) {
      setSectionStatus(ctx, key, "skipped", "提前结束，未采集此板块");
    }
    return;
  }

  ctx.setSectionProgress(key, {
    status: "collecting",
    count: ctx.store.sections[key].items.length,
  });

  const label = key === "posts" ? "笔记" : key === "favorites" ? "收藏" : "赞过";
  const tabPatterns =
    key === "posts"
      ? [/^笔记(\s*\d+)?$/]
      : key === "favorites"
        ? [/^收藏(\s*\d+)?$/]
        : [/^赞过(\s*\d+)?$/, /^点赞(\s*\d+)?$/];

  // Semantic tab switch only — NEVER click into any note detail page!
  const clicked = await clickSemanticTab(ctx.page, tabPatterns);
  if (clicked === "not_found" && key !== "posts") {
    setSectionStatus(ctx, key, "unsupported", `当前页面未展示「${label}」Tab`);
    ctx.log("info", `小红书未找到「${label}」Tab，已跳过`);
    return;
  }

  await sleepAbortable(randomBetween(1200, 1800), ctx.signal, ctx.finishEarlySignal);

  if (ctx.isFinishEarlyRequested()) {
    await jobState.flushPendingResponses?.(1200);
    const earlyCount = ctx.store.sections[key].items.length;
    if (earlyCount > 0) {
      setSectionStatus(ctx, key, "partial", `已采集 ${earlyCount} 条${label}（已提前结束）`);
    } else {
      setSectionStatus(ctx, key, "skipped", "提前结束，未采集此板块");
    }
    return;
  }

  const initialCaptcha = await handleXhsSectionCaptcha(ctx, jobState, label, tabPatterns);
  if (initialCaptcha === "finish_early") {
    await jobState.flushPendingResponses?.(1200);
    const earlyCount = ctx.store.sections[key].items.length;
    if (earlyCount > 0) {
      setSectionStatus(ctx, key, "partial", `已采集 ${earlyCount} 条${label}（已提前结束）`);
    } else {
      setSectionStatus(ctx, key, "skipped", "提前结束，未采集此板块");
    }
    return;
  }

  if (await detectXhsSectionPrivacy(ctx.page, label)) {
    if (ctx.store.sections[key].items.length === 0) {
      setSectionStatus(ctx, key, "private", `对方已隐藏「${label}」列表`);
      ctx.log("info", `小红书「${label}」为私密/隐藏状态`);
      return;
    }
  }

  const scrollRes = await smoothScrollCollect(
    () => ctx.page,
    ctx.signal,
    () => ctx.store.sections[key].items.length,
    {
      targetCount: ctx.maxItemsPerSection,
      finishEarlySignal: ctx.finishEarlySignal,
      getPagination: () => ctx.store.pagination[key],
      flushPending: (ms) => jobState.flushPendingResponses?.(ms) ?? Promise.resolve(),
      onProgressHint: (msg) => ctx.log("info", msg),
      onCaptchaDetected: async () => {
        const capRes = await handleXhsSectionCaptcha(ctx, jobState, label, tabPatterns);
        return capRes !== "resolved";
      },
    }
  );

  if (scrollRes.stoppedReason === "finish_early" || ctx.isFinishEarlyRequested()) {
    await jobState.flushPendingResponses?.(1200);
    const earlyCount = ctx.store.sections[key].items.length;
    if (earlyCount > 0) {
      setSectionStatus(ctx, key, "partial", `已采集 ${earlyCount} 条${label}（已提前结束）`);
      ctx.log("info", `小红书「${label}」已提前结束，保留 ${earlyCount} 条`);
    } else {
      setSectionStatus(ctx, key, "skipped", "提前结束，未采集此板块");
    }
    return;
  }

  await jobState.flushPendingResponses?.(1500);

  // DOM card fallback (reads list card title/likes only, never opens note details)
  if (ctx.store.sections[key].items.length === 0) {
    const domCards = await extractXhsNoteCardsDom(
      `xhs_${key}`,
      ctx.page,
      ctx.maxItemsPerSection ?? MAX_DOM_FALLBACK_ITEMS_WHEN_UNLIMITED
    );
    if (domCards.length > 0) {
      appendSectionItems(ctx, key, domCards);
    }
  }

  const count = ctx.store.sections[key].items.length;
  if (count > 0) {
    setSectionStatus(ctx, key, "collected", `已采集 ${count} 条${label}`);
    ctx.log("info", `小红书「${label}」采集完成，共 ${count} 条`);
  } else if (await detectXhsSectionPrivacy(ctx.page, label)) {
    setSectionStatus(ctx, key, "private", `对方未公开「${label}」列表`);
  } else if ((await detectCommonPageSignals(ctx.page)).hasLoginWall) {
    setSectionStatus(ctx, key, "login_required", `查看「${label}」可能需要登录`);
  } else {
    setSectionStatus(ctx, key, "empty", `未采集到公开${label}内容`);
  }
}

export const xiaohongshuAdapter: SocialPlatformAdapter = {
  platform: "xiaohongshu",

  attachListeners(ctx) {
    const jobState = getJobState(ctx);
    const cleanup = registerSafeJsonListeners(
      ctx.page,
      ctx.signal,
      [
        {
          match: (url) => url.includes("/api/sns/web/v1/user_posted"),
          onJson: (url, data) => {
            if (!ctx.requestedSections.posts) return;
            if (!isMatchingXhsApiUser(url, jobState.targetUserId, ctx.page.url())) return;
            const { items, hasMore, isEmptyList } = parseXhsNotesPage(data, ctx.ephemeralMedia);
            updateSectionPagination(ctx, "posts", {
              hasMore,
              emptyPage: isEmptyList || items.length === 0,
            });
            if (items.length > 0) {
              const added = appendSectionItems(ctx, "posts", items);
              if (added > 0 && !isTerminalSectionStatus(ctx.store.sections.posts.status)) {
                ctx.setSectionProgress("posts", {
                  status: "collecting",
                  count: ctx.store.sections.posts.items.length,
                });
              }
            }
          },
        },
        {
          match: (url) =>
            url.includes("/api/sns/web/v2/note/collect/page") ||
            url.includes("/api/sns/web/v1/note/collect/page"),
          onJson: (url, data) => {
            if (!ctx.requestedSections.favorites) return;
            if (!isMatchingXhsApiUser(url, jobState.targetUserId, ctx.page.url())) return;
            const { items, hasMore, isEmptyList } = parseXhsNotesPage(data, ctx.ephemeralMedia);
            updateSectionPagination(ctx, "favorites", {
              hasMore,
              emptyPage: isEmptyList || items.length === 0,
            });
            if (items.length > 0) {
              const added = appendSectionItems(ctx, "favorites", items);
              if (
                added > 0 &&
                !isTerminalSectionStatus(ctx.store.sections.favorites.status)
              ) {
                ctx.setSectionProgress("favorites", {
                  status: "collecting",
                  count: ctx.store.sections.favorites.items.length,
                });
              }
            }
          },
        },
        {
          match: (url) => url.includes("/api/sns/web/v1/note/like/page"),
          onJson: (url, data) => {
            if (!ctx.requestedSections.likes) return;
            if (!isMatchingXhsApiUser(url, jobState.targetUserId, ctx.page.url())) return;
            const { items, hasMore, isEmptyList } = parseXhsNotesPage(data, ctx.ephemeralMedia);
            updateSectionPagination(ctx, "likes", {
              hasMore,
              emptyPage: isEmptyList || items.length === 0,
            });
            if (items.length > 0) {
              const added = appendSectionItems(ctx, "likes", items);
              if (added > 0 && !isTerminalSectionStatus(ctx.store.sections.likes.status)) {
                ctx.setSectionProgress("likes", {
                  status: "collecting",
                  count: ctx.store.sections.likes.items.length,
                });
              }
            }
          },
        },
      ],
      ctx.log
    );
    jobState.flushPendingResponses = cleanup.flushPending;
    return () => {
      jobState.flushPendingResponses = null;
      cleanup();
    };
  },

  async collect(ctx) {
    throwIfAborted(ctx.signal);
    const jobState = getJobState(ctx);
    ctx.setPhase("navigating");
    ctx.log("info", `正在打开小红书页面：${ctx.resolvedUrl}`);

    await ctx.page.goto(ctx.resolvedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleepAbortable(randomBetween(1600, 2400), ctx.signal);
    await normalizeLandedProfilePage(ctx);
    const initialUid = extractXhsUserIdFromUrl(ctx.page.url());
    if (!jobState.targetUserId && initialUid) {
      jobState.targetUserId = initialUid;
    }
    ctx.updatePageInfo({ currentUrl: ctx.page.url() });

    const syncCurrentProfileUrl = () => {
      if (isAllowedPlatformUrl(ctx.page.url(), "xiaohongshu")) {
        ctx.resolvedUrl = ctx.page.url();
        const uid = extractXhsUserIdFromUrl(ctx.page.url());
        if (!jobState.targetUserId && uid) {
          jobState.targetUserId = uid;
        }
      }
      ctx.updatePageInfo({ currentUrl: ctx.page.url() });
    };

    // Single note link handling
    if (detectSinglePostHint(ctx.page.url(), "xiaohongshu")) {
      ctx.log("info", "检测到单篇小红书笔记页面，尝试定位作者主页");
      const authorUrl = await ctx.page
        .evaluate(() => {
          const link = document.querySelector(
            '.author-wrapper a[href*="/user/profile/"], a[href*="/user/profile/"]'
          ) as HTMLAnchorElement | null;
          return link?.href || null;
        })
        .catch(() => null);

      if (authorUrl && isAllowedPlatformUrl(authorUrl, "xiaohongshu")) {
        ctx.log("info", `已定位作者主页，正在跳转`);
        await ctx.page.goto(authorUrl, {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        });
        await sleepAbortable(randomBetween(1400, 2000), ctx.signal, ctx.finishEarlySignal);
        syncCurrentProfileUrl();
      } else {
        let singleRound = 0;
        let singleRetryNotice: string | undefined;
        while (
          detectSinglePostHint(ctx.page.url(), "xiaohongshu") &&
          !ctx.isFinishEarlyRequested() &&
          singleRound < MAX_WAIT_ROUNDS
        ) {
          singleRound++;
          const res = await ctx.waitForUser(
            "single_post",
            "当前是单篇小红书笔记页，请在浏览器窗口手动点击作者头像进入主页后，再点击“我已处理，继续”。",
            singleRetryNotice ? { retryNotice: singleRetryNotice } : undefined
          );
          if (res.action === "finish_early") break;
          await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
          await jobState.flushPendingResponses?.(1500);
          syncCurrentProfileUrl();
          await extractXhsProfileFromDom(ctx);
          if (
            detectSinglePostHint(ctx.page.url(), "xiaohongshu") &&
            !ctx.isFinishEarlyRequested()
          ) {
            singleRetryNotice =
              res.trigger === "window_closed"
                ? "还没检测到进入作者主页，可以重新打开窗口点进作者头像。"
                : "当前仍是单篇笔记页，请点击作者头像进入主页后再继续。";
          } else {
            singleRetryNotice = undefined;
          }
        }
      }
    }

    let signals = await detectCommonPageSignals(ctx.page);
    let captchaRound = 0;
    let captchaRetryNotice: string | undefined;
    while (
      signals.hasCaptcha &&
      !ctx.isFinishEarlyRequested() &&
      captchaRound < MAX_WAIT_ROUNDS
    ) {
      captchaRound++;
      const res = await ctx.waitForUser(
        "captcha",
        "小红书触发了安全验证，请在弹出的浏览器窗口完成后点击“我已处理，继续”。",
        captchaRetryNotice ? { retryNotice: captchaRetryNotice } : undefined
      );
      if (res.action === "finish_early") break;
      await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
      await jobState.flushPendingResponses?.(1500);
      syncCurrentProfileUrl();
      signals = await detectCommonPageSignals(ctx.page);
      if (signals.hasCaptcha && !ctx.isFinishEarlyRequested()) {
        captchaRetryNotice =
          res.trigger === "window_closed"
            ? "还没检测到验证通过，可以重新打开窗口继续验证。"
            : "还没检测到验证通过，请完成验证后再继续。";
      } else {
        captchaRetryNotice = undefined;
      }
    }

    await extractXhsProfileFromDom(ctx);
    const needsLoginWait = () => {
      const hasProfile = Boolean(ctx.store.profile.nickname || ctx.store.profile.handle);
      return (
        signals.hasLoginWall &&
        !hasProfile &&
        ctx.store.sections.posts.items.length === 0
      );
    };

    let loginRound = 0;
    let loginRetryNotice: string | undefined;
    while (
      needsLoginWait() &&
      !ctx.isFinishEarlyRequested() &&
      loginRound < MAX_WAIT_ROUNDS
    ) {
      loginRound++;
      const res = await ctx.waitForUser(
        "login",
        "小红书提示需要登录查看主页，请在浏览器窗口扫码登录后点击“我已处理，继续”。",
        loginRetryNotice ? { retryNotice: loginRetryNotice } : undefined
      );
      if (res.action === "finish_early") break;
      await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
      await jobState.flushPendingResponses?.(1500);
      syncCurrentProfileUrl();
      signals = await detectCommonPageSignals(ctx.page);
      await extractXhsProfileFromDom(ctx);
      if (needsLoginWait() && !ctx.isFinishEarlyRequested()) {
        loginRetryNotice =
          res.trigger === "window_closed"
            ? "还没检测到登录完成，可以重新打开窗口继续登录。"
            : "还没检测到登录完成，请确认已登录后再继续。";
      } else {
        loginRetryNotice = undefined;
      }
    }

    ctx.setPhase("profile");
    if (isAllowedPlatformUrl(ctx.page.url(), "xiaohongshu")) {
      ctx.resolvedUrl = ctx.page.url();
      const uid = extractXhsUserIdFromUrl(ctx.page.url());
      if (!jobState.targetUserId && uid) {
        jobState.targetUserId = uid;
      }
    }
    await extractXhsProfileFromDom(ctx);
    ctx.updatePageInfo({
      currentUrl: ctx.page.url(),
      pageHint: ctx.store.profile.nickname
        ? `已识别主页：${ctx.store.profile.nickname}`
        : undefined,
    });

    setSectionStatus(ctx, "recommends", "unsupported", "小红书不支持「推荐」板块");
    await collectXhsSection(ctx, "posts");
    await collectXhsSection(ctx, "favorites");
    await collectXhsSection(ctx, "likes");

    return buildCollectionFromStore(ctx);
  },

  async captureCurrent(ctx) {
    await extractXhsProfileFromDom(ctx);
    if (ctx.store.sections.posts.items.length === 0) {
      const cards = await extractXhsNoteCardsDom(
        "xhs_cap",
        ctx.page,
        ctx.maxItemsPerSection ?? MAX_DOM_FALLBACK_ITEMS_WHEN_UNLIMITED
      );
      if (cards.length > 0) {
        appendSectionItems(ctx, "posts", cards);
        setSectionStatus(ctx, "posts", "partial", `手动抓取当前页 ${cards.length} 条`);
      } else {
        const generic = await extractGenericDomCards(
          ctx.page,
          ["section.note-item", ".note-item"],
          "xhs_cap_g",
          ctx.maxItemsPerSection,
          ctx.platform
        );
        if (generic.length > 0) {
          appendSectionItems(ctx, "posts", generic);
          setSectionStatus(ctx, "posts", "partial", `手动抓取当前页 ${generic.length} 条`);
        }
      }
    }
    setSectionStatus(ctx, "recommends", "unsupported", "小红书不支持「推荐」板块");
    finalizeCapturedSections(ctx.store, ctx.requestedSections, ctx.setSectionProgress);
    return buildCollectionFromStore(ctx);
  },
};
