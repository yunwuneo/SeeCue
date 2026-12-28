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

interface WeiboJobState {
  targetUid: string | null;
  flushPendingResponses: ((timeoutMs?: number) => Promise<void>) | null;
}

const jobStates = new WeakMap<SocialAdapterContext, WeiboJobState>();

function extractWeiboUidFromUrl(urlStr: string): string | null {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    const pathMatch = u.pathname.match(/^\/(?:u|profile)\/(\d+)(?:\/|$)/i);
    if (pathMatch?.[1]) return pathMatch[1];
    const legacyMatch = u.pathname.match(
      /^\/(\d{6,})(?:\/(?:profile|home|info|fans|follow))?(?:\/|\?|#|$)/i
    );
    if (legacyMatch?.[1]) return legacyMatch[1];
    const queryUid = u.searchParams.get("uid")?.trim();
    if (queryUid && /^\d+$/.test(queryUid)) return queryUid;
    return null;
  } catch {
    return null;
  }
}

function isWeiboNonProfilePage(pageUrl: string): boolean {
  if (!pageUrl) return true;
  if (detectSinglePostHint(pageUrl, "weibo")) return true;
  try {
    const u = new URL(pageUrl);
    if (/passport\.weibo\.com|login\.sina\.com\.cn|passport\.sina\.com\.cn/i.test(u.hostname)) {
      return true;
    }
    const p = u.pathname.toLowerCase();
    if (p === "/" || p === "") return true;
    if (
      /^\/(?:mygroups|hot|tv|newlogin|login|visitor|search|fav|like|at|comment|chat|message)(?:\/|$)/i.test(
        p
      )
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function matchesWeiboCustomPath(pageUrl: string, custom: string): boolean {
  if (!custom) return false;
  try {
    const pu = new URL(pageUrl);
    const parts = pu.pathname.split("/").filter(Boolean);
    if (parts.length === 0) return false;
    const candidate = parts[0].toLowerCase() === "n" ? parts[1] : parts[0];
    if (!candidate) return false;
    let decoded = candidate;
    try {
      decoded = decodeURIComponent(candidate);
    } catch {
      // Keep raw segment
    }
    const lowerCustom = custom.toLowerCase();
    return (
      decoded.toLowerCase() === lowerCustom ||
      candidate.toLowerCase() === lowerCustom
    );
  } catch {
    return false;
  }
}

function doesWeiboProfileInfoReqMatchPage(
  reqUrl: string,
  pageUrl: string,
  targetUid: string | null
): boolean {
  if (!pageUrl || isWeiboNonProfilePage(pageUrl)) return false;
  let reqUid = "";
  let reqCustom = "";
  try {
    const u = new URL(reqUrl);
    reqUid = (u.searchParams.get("uid") || "").trim();
    reqCustom = (u.searchParams.get("custom") || "").trim();
  } catch {
    return false;
  }

  if (targetUid) {
    if (reqUid) return reqUid === targetUid;
    if (reqCustom) return matchesWeiboCustomPath(pageUrl, reqCustom);
    return false;
  }

  const pageUid = extractWeiboUidFromUrl(pageUrl);
  if (pageUid) {
    return Boolean(reqUid) && reqUid === pageUid;
  }
  if (reqCustom) {
    return matchesWeiboCustomPath(pageUrl, reqCustom);
  }
  return false;
}

function getJobState(ctx: SocialAdapterContext): WeiboJobState {
  let state = jobStates.get(ctx);
  if (!state) {
    state = {
      targetUid: extractWeiboUidFromUrl(ctx.resolvedUrl),
      flushPendingResponses: null,
    };
    jobStates.set(ctx, state);
  }
  return state;
}

function isMatchingWeiboApiUid(
  reqUrl: string,
  targetUid: string | null,
  currentPageUrl?: string
): boolean {
  if (targetUid) {
    try {
      const u = new URL(reqUrl);
      const reqUid = u.searchParams.get("uid")?.trim();
      if (!reqUid) return false;
      return reqUid === targetUid;
    } catch {
      return false;
    }
  }
  if (!currentPageUrl || isWeiboNonProfilePage(currentPageUrl)) {
    return false;
  }
  return true;
}

function normalizeWeiboMediaUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return undefined;
}

function parseWeiboProfileInfo(
  raw: unknown,
  ctx: SocialAdapterContext,
  jobState: WeiboJobState,
  reqUrl: string
): void {
  if (!doesWeiboProfileInfoReqMatchPage(reqUrl, ctx.page.url(), jobState.targetUid)) {
    return;
  }
  if (!raw || typeof raw !== "object") return;
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;
  const user =
    data.user && typeof data.user === "object"
      ? (data.user as Record<string, unknown>)
      : null;
  if (!user) return;

  const uid = user.idstr ? String(user.idstr) : user.id ? String(user.id) : "";
  if (uid && /^\d+$/.test(uid)) {
    if (jobState.targetUid && jobState.targetUid !== uid) {
      return;
    }
    if (!jobState.targetUid) {
      const pageUid = extractWeiboUidFromUrl(ctx.page.url());
      if (pageUid && pageUid !== uid) {
        return;
      }
      jobState.targetUid = uid;
    }
  } else if (jobState.targetUid) {
    return;
  }

  const stats: Array<{ label: string; value: string }> = [];
  const pushStat = (label: string, val: unknown) => {
    const formatted = formatCountText(val);
    if (formatted) stats.push({ label, value: formatted });
  };
  pushStat("关注", user.friends_count);
  pushStat("粉丝", user.followers_count);
  pushStat("微博", user.statuses_count);

  const gender =
    user.gender === "m" ? "男" : user.gender === "f" ? "女" : undefined;

  mergeProfileInfo(ctx.store.profile, {
    nickname: user.screen_name ? String(user.screen_name) : undefined,
    handle: user.domain ? String(user.domain) : undefined,
    uid: uid || undefined,
    bio: user.description ? String(user.description) : undefined,
    ipLocation: user.location ? String(user.location) : undefined,
    gender,
    verifiedText: user.verified_reason ? String(user.verified_reason) : undefined,
    stats,
  });
}

function parseWeiboProfileDetail(raw: unknown, ctx: SocialAdapterContext): void {
  if (!raw || typeof raw !== "object") return;
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;

  const tags: string[] = [];
  if (data.education && typeof data.education === "object") {
    const school = (data.education as Record<string, unknown>).school;
    if (school) tags.push(String(school));
  }
  if (data.career && typeof data.career === "object") {
    const company = (data.career as Record<string, unknown>).company;
    if (company) tags.push(String(company));
  }
  if (Array.isArray(data.label_desc)) {
    for (const item of data.label_desc) {
      if (item && typeof item === "object") {
        const name = (item as Record<string, unknown>).name;
        if (name) tags.push(String(name));
      }
    }
  }

  mergeProfileInfo(ctx.store.profile, {
    bio: data.description ? String(data.description) : undefined,
    ipLocation: data.ip_location
      ? String(data.ip_location).replace(/^IP属地[:：]\s*/i, "")
      : undefined,
    tags,
  });
}

function extractWeiboPicsFromStatus(
  statusObj: Record<string, unknown>
): string[] {
  const urls: string[] = [];
  const picInfos =
    statusObj.pic_infos && typeof statusObj.pic_infos === "object"
      ? (statusObj.pic_infos as Record<string, unknown>)
      : null;
  if (!picInfos) return urls;

  const picIds = Array.isArray(statusObj.pic_ids)
    ? statusObj.pic_ids.map((id) => String(id))
    : Object.keys(picInfos);

  for (const pid of picIds) {
    const info = picInfos[pid];
    if (!info || typeof info !== "object") continue;
    const infoObj = info as Record<string, unknown>;
    const bmiddle = infoObj.bmiddle && typeof infoObj.bmiddle === "object" ? (infoObj.bmiddle as Record<string, unknown>).url : undefined;
    const large = infoObj.large && typeof infoObj.large === "object" ? (infoObj.large as Record<string, unknown>).url : undefined;
    const largest = infoObj.largest && typeof infoObj.largest === "object" ? (infoObj.largest as Record<string, unknown>).url : undefined;
    const original = infoObj.original && typeof infoObj.original === "object" ? (infoObj.original as Record<string, unknown>).url : undefined;
    const url =
      normalizeWeiboMediaUrl(bmiddle) ||
      normalizeWeiboMediaUrl(large) ||
      normalizeWeiboMediaUrl(largest) ||
      normalizeWeiboMediaUrl(original);
    if (url) urls.push(url);
  }
  return urls;
}

function extractWeiboMedia(
  s: Record<string, unknown>,
  rt: Record<string, unknown> | null,
  likesCount?: number
): EphemeralItemMedia {
  let imageUrls = extractWeiboPicsFromStatus(s);
  if (imageUrls.length === 0 && rt) {
    imageUrls = extractWeiboPicsFromStatus(rt);
  }

  const pageInfo =
    s.page_info && typeof s.page_info === "object"
      ? (s.page_info as Record<string, unknown>)
      : rt?.page_info && typeof rt.page_info === "object"
        ? (rt.page_info as Record<string, unknown>)
        : null;

  let pagePicUrl: string | undefined;
  let videoUrls: string[] = [];
  let durationSec: number | undefined;
  let isVideoPage = false;

  if (pageInfo) {
    if (typeof pageInfo.page_pic === "string") {
      pagePicUrl = normalizeWeiboMediaUrl(pageInfo.page_pic);
    } else if (pageInfo.page_pic && typeof pageInfo.page_pic === "object") {
      pagePicUrl = normalizeWeiboMediaUrl(
        (pageInfo.page_pic as Record<string, unknown>).url
      );
    }

    const mediaInfo =
      pageInfo.media_info && typeof pageInfo.media_info === "object"
        ? (pageInfo.media_info as Record<string, unknown>)
        : null;

    if (mediaInfo) {
      const seen = new Set<string>();
      for (const field of [
        "mp4_sd_url",
        "mp4_720p_mp4",
        "stream_url",
        "stream_url_hd",
        "mp4_hd_url",
      ]) {
        const u = normalizeWeiboMediaUrl(mediaInfo[field]);
        if (u && !seen.has(u)) {
          seen.add(u);
          videoUrls.push(u);
        }
      }
      if (
        typeof mediaInfo.duration === "number" &&
        Number.isFinite(mediaInfo.duration) &&
        mediaInfo.duration > 0
      ) {
        durationSec = Math.round(mediaInfo.duration * 10) / 10;
      }
    }

    isVideoPage =
      videoUrls.length > 0 ||
      String(pageInfo.type) === "11" ||
      String(pageInfo.object_type).toLowerCase() === "video";
  }

  const titleObj =
    s.title && typeof s.title === "object"
      ? (s.title as Record<string, unknown>)
      : null;
  const isPinned = Boolean(
    (typeof titleObj?.text === "string" && titleObj.text.includes("置顶")) ||
      s.isTop === 1 ||
      s.mblogtype === 2
  );

  let mediaType: SocialItemMediaType = "text";
  if (isVideoPage) {
    mediaType = "video";
  } else if (imageUrls.length > 1) {
    mediaType = "image_set";
  } else if (imageUrls.length === 1 || pagePicUrl) {
    mediaType = "image";
  }

  const coverUrl = imageUrls[0] || pagePicUrl;
  return {
    mediaType,
    ...(coverUrl ? { coverUrl } : {}),
    ...(imageUrls.length > 0 ? { imageUrls } : {}),
    ...(videoUrls.length > 0 ? { videoUrls } : {}),
    ...(imageUrls.length > 0 ? { imageCount: imageUrls.length } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    ...(isPinned ? { isPinned: true } : {}),
    ...(likesCount !== undefined ? { likesCount } : {}),
  };
}

function parseWeiboStatuses(
  raw: unknown,
  ephemeralOut?: Map<string, EphemeralItemMedia>,
  enforceUserUid?: string | null
): SocialSectionItem[] {
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;
  const list = Array.isArray(data.list) ? data.list : [];
  const items: SocialSectionItem[] = [];

  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const s = entry as Record<string, unknown>;
    const user =
      s.user && typeof s.user === "object"
        ? (s.user as Record<string, unknown>)
        : null;
    const userId = user?.idstr ? String(user.idstr) : user?.id ? String(user.id) : "";
    if (enforceUserUid && userId && userId !== enforceUserUid) {
      continue;
    }

    const id = s.idstr ? String(s.idstr) : s.id ? String(s.id) : "";
    const isRepost = Boolean(s.retweeted_status);
    const rt =
      isRepost && s.retweeted_status && typeof s.retweeted_status === "object"
        ? (s.retweeted_status as Record<string, unknown>)
        : null;
    let body = normalizeText(s.text_raw || s.text || "");
    if (rt) {
      const rtText = normalizeText(rt.text_raw || rt.text || "", 120);
      if (rtText) {
        body = body ? `${body} // ${rtText}` : rtText;
      }
      if (body && !body.startsWith("[转发]")) {
        body = `[转发] ${body}`;
      }
    }

    const likesCount = parseCountNumber(s.attitudes_count);
    const ephemeralMedia = extractWeiboMedia(s, rt, likesCount);

    // Keep pure image / video weibos even when body text is empty
    if (!body && ephemeralMedia.mediaType === "text") continue;

    // Extract #topic# tags
    const tags: string[] = [];
    const topicMatches = body.match(/#([^#\n]{1,24})#/g) || [];
    for (const tm of topicMatches) {
      tags.push(tm.replace(/#/g, "").trim());
    }

    const mblogid = s.mblogid ? String(s.mblogid) : "";
    const url =
      userId && mblogid
        ? `https://weibo.com/${encodeURIComponent(userId)}/${encodeURIComponent(mblogid)}`
        : undefined;

    const itemId = id ? `wb_${id}` : "";
    if (itemId && ephemeralMedia.mediaType !== "text" && ephemeralOut) {
      const existing = ephemeralOut.get(itemId);
      if (
        !existing ||
        (!existing.coverUrl && ephemeralMedia.coverUrl) ||
        (!existing.imageUrls?.length && ephemeralMedia.imageUrls?.length) ||
        (!existing.videoUrls?.length && ephemeralMedia.videoUrls?.length)
      ) {
        ephemeralOut.set(itemId, ephemeralMedia);
      }
    }

    items.push({
      id: itemId,
      text: normalizeText(body, 240),
      publishedAt: formatTimestamp(s.created_at),
      likesText: formatCountText(s.attitudes_count),
      tags: tags.slice(0, 6),
      ...(isRepost ? { isRepost: true } : {}),
      ...(url ? { url } : {}),
      media: createInitialItemMediaMeta({
        mediaType: ephemeralMedia.mediaType,
        imageCount: ephemeralMedia.imageCount,
        durationSec: ephemeralMedia.durationSec,
        isPinned: ephemeralMedia.isPinned,
      }),
    });
  }

  return items;
}

async function extractWeiboProfileFromDom(ctx: SocialAdapterContext): Promise<void> {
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
      const nickname = pick([
        '[class*="ProfileHeader_name"]',
        ".profile-name",
        "h1",
      ]);
      const bio = pick([
        '[class*="ProfileHeader_intro"]',
        '[class*="ProfileHeader_desc"]',
        ".profile-desc",
      ]);
      const bodyText = document.body?.innerText || "";
      const ipMatch = bodyText.match(/IP属地[:：]\s*([^\s\n]+)/);
      const stats: Array<{ label: string; value: string }> = [];
      for (const label of ["粉丝", "关注", "微博"]) {
        const re = new RegExp(`([0-9.]+[万wWkK]?)\\s*${label}`);
        const m = bodyText.match(re);
        if (m?.[1]) stats.push({ label, value: m[1] });
      }
      return {
        nickname,
        bio,
        ipLocation: ipMatch?.[1],
        stats,
      };
    });
    mergeProfileInfo(ctx.store.profile, domProfile);
  } catch {
    // Ignore DOM read failure
  }
}

function extractWeiboPagination(
  raw: unknown,
  kind: "mymblog" | "likelist"
): { hasMore: boolean | null; isEmptyList: boolean } {
  if (!raw || typeof raw !== "object") {
    return { hasMore: null, isEmptyList: false };
  }
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;
  if (obj.ok === 0 || !Array.isArray(data.list)) {
    return { hasMore: null, isEmptyList: false };
  }
  const list = data.list;
  if (list.length === 0) {
    return { hasMore: false, isEmptyList: true };
  }
  if (kind === "mymblog") {
    if (
      data.bottom_tips_visible === true ||
      !data.since_id ||
      data.since_id === "0" ||
      data.since_id === 0
    ) {
      return { hasMore: false, isEmptyList: false };
    }
    return { hasMore: true, isEmptyList: false };
  }
  // likelist
  if (
    data.max_id === 0 ||
    data.max_id === "0" ||
    data.next_cursor === 0 ||
    data.next_cursor === "0"
  ) {
    return { hasMore: false, isEmptyList: false };
  }
  return { hasMore: true, isEmptyList: false };
}

async function handleWeiboSectionCaptcha(
  ctx: SocialAdapterContext,
  jobState: WeiboJobState,
  key: SocialSectionKey,
  label: string
): Promise<"resolved" | "finish_early" | "exhausted"> {
  let retryNotice: string | undefined;
  let round = 0;
  let signals = await detectCommonPageSignals(ctx.page);
  while (signals.hasCaptcha && !ctx.isFinishEarlyRequested() && round < MAX_WAIT_ROUNDS) {
    round++;
    const res = await ctx.waitForUser(
      "captcha",
      `采集微博「${label}」时触发安全验证，请在浏览器窗口完成后点击“我已处理，继续”。`,
      retryNotice ? { retryNotice } : undefined
    );
    if (res.action === "finish_early") return "finish_early";
    await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
    await jobState.flushPendingResponses?.(1500);
    if (res.deescalated) {
      if (key === "posts") {
        await clickSemanticTab(ctx.page, [/^微博$/]);
      } else if (key === "likes") {
        await clickSemanticTab(ctx.page, [/^赞$/, /^点赞$/]);
      }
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

async function collectWeiboSection(
  ctx: SocialAdapterContext,
  key: SocialSectionKey
): Promise<void> {
  throwIfAborted(ctx.signal);
  const jobState = getJobState(ctx);

  if (key === "recommends") {
    setSectionStatus(ctx, "recommends", "unsupported", "微博不支持「推荐」板块");
    return;
  }

  ctx.setPhase(key);

  if (key === "favorites") {
    setSectionStatus(
      ctx,
      "favorites",
      "unsupported",
      "微博个人主页不支持查看他人收藏列表"
    );
    return;
  }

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

  if (key === "posts") {
    // Switch from "精选" to "微博" tab if available
    const clicked = await clickSemanticTab(ctx.page, [/^微博$/]);
    if (clicked === "clicked") {
      await sleepAbortable(randomBetween(1100, 1600), ctx.signal, ctx.finishEarlySignal);
    }
  } else if (key === "likes") {
    const clicked = await clickSemanticTab(ctx.page, [/^赞$/, /^点赞$/]);
    if (clicked === "not_found") {
      setSectionStatus(ctx, "likes", "unsupported", "当前微博主页未展示「赞」Tab");
      return;
    }
    await sleepAbortable(randomBetween(1200, 1800), ctx.signal, ctx.finishEarlySignal);
  }

  const label = key === "posts" ? "微博" : "赞";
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

  const initialCaptcha = await handleWeiboSectionCaptcha(ctx, jobState, key, label);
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
        const capRes = await handleWeiboSectionCaptcha(ctx, jobState, key, label);
        return capRes !== "resolved";
      },
    }
  );

  if (scrollRes.stoppedReason === "finish_early" || ctx.isFinishEarlyRequested()) {
    await jobState.flushPendingResponses?.(1200);
    const earlyCount = ctx.store.sections[key].items.length;
    if (earlyCount > 0) {
      setSectionStatus(ctx, key, "partial", `已采集 ${earlyCount} 条${label}（已提前结束）`);
      ctx.log("info", `微博「${label}」已提前结束，保留 ${earlyCount} 条`);
    } else {
      setSectionStatus(ctx, key, "skipped", "提前结束，未采集此板块");
    }
    return;
  }

  await jobState.flushPendingResponses?.(1500);

  // DOM fallback
  if (ctx.store.sections[key].items.length === 0) {
    const domItems = await extractGenericDomCards(
      ctx.page,
      [
        "article",
        '[class*="Feed_body"]',
        '[class*="detail_wbtext"]',
        ".wb-text",
      ],
      `wb_${key}`,
      ctx.maxItemsPerSection,
      ctx.platform
    );
    if (domItems.length > 0) {
      appendSectionItems(ctx, key, domItems);
    }
  }

  const count = ctx.store.sections[key].items.length;
  if (count > 0) {
    setSectionStatus(ctx, key, "collected", `已采集 ${count} 条${label}`);
    ctx.log("info", `微博「${label}」采集完成，共 ${count} 条`);
  } else {
    const isPrivate = await ctx.page
      .evaluate(() =>
        /仅自己可见|暂无内容|对方已设置|没有权限|全部可见范围|登录后查看/.test(
          (document.body?.innerText || "").slice(0, 3000)
        )
      )
      .catch(() => false);
    if (isPrivate) {
      setSectionStatus(ctx, key, "private", `「${label}」内容暂不可见或需权限`);
    } else {
      setSectionStatus(ctx, key, "empty", `未采集到公开${label}内容`);
    }
  }
}

export const weiboAdapter: SocialPlatformAdapter = {
  platform: "weibo",

  attachListeners(ctx) {
    const jobState = getJobState(ctx);
    const cleanup = registerSafeJsonListeners(
      ctx.page,
      ctx.signal,
      [
        {
          match: (url) => url.toLowerCase().includes("/ajax/profile/info"),
          onJson: (url, data) => parseWeiboProfileInfo(data, ctx, jobState, url),
        },
        {
          match: (url) => url.toLowerCase().includes("/ajax/profile/detail"),
          onJson: (url, data) => {
            if (!isMatchingWeiboApiUid(url, jobState.targetUid, ctx.page.url())) return;
            parseWeiboProfileDetail(data, ctx);
          },
        },
        {
          match: (url) => url.toLowerCase().includes("/ajax/statuses/mymblog"),
          onJson: (url, data) => {
            if (!ctx.requestedSections.posts) return;
            if (!isMatchingWeiboApiUid(url, jobState.targetUid, ctx.page.url())) return;
            const pag = extractWeiboPagination(data, "mymblog");
            const items = parseWeiboStatuses(
              data,
              ctx.ephemeralMedia,
              jobState.targetUid
            );
            updateSectionPagination(ctx, "posts", {
              hasMore: pag.hasMore,
              emptyPage: pag.isEmptyList || items.length === 0,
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
          match: (url) => url.toLowerCase().includes("/ajax/statuses/likelist"),
          onJson: (url, data) => {
            if (!ctx.requestedSections.likes) return;
            if (!isMatchingWeiboApiUid(url, jobState.targetUid, ctx.page.url())) return;
            const pag = extractWeiboPagination(data, "likelist");
            const items = parseWeiboStatuses(data, ctx.ephemeralMedia);
            updateSectionPagination(ctx, "likes", {
              hasMore: pag.hasMore,
              emptyPage: pag.isEmptyList || items.length === 0,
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
    ctx.log("info", `正在打开微博页面：${ctx.resolvedUrl}`);

    await ctx.page.goto(ctx.resolvedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleepAbortable(randomBetween(2000, 3000), ctx.signal);
    await normalizeLandedProfilePage(ctx);
    const initialUid = extractWeiboUidFromUrl(ctx.page.url());
    if (!jobState.targetUid && initialUid) {
      jobState.targetUid = initialUid;
    }
    ctx.updatePageInfo({ currentUrl: ctx.page.url() });

    const syncCurrentProfileUrl = () => {
      if (isAllowedPlatformUrl(ctx.page.url(), "weibo")) {
        if (!isWeiboNonProfilePage(ctx.page.url())) {
          ctx.resolvedUrl = ctx.page.url();
        }
        const uid = extractWeiboUidFromUrl(ctx.page.url());
        if (!jobState.targetUid && uid) {
          jobState.targetUid = uid;
        }
      }
      ctx.updatePageInfo({ currentUrl: ctx.page.url() });
    };

    // Weibo visitor / passport login redirect is allowed in allowlist
    let signals = await detectCommonPageSignals(ctx.page);
    const needsWeiboLogin = () =>
      (/passport\.weibo\.com|login\.sina\.com\.cn/i.test(ctx.page.url()) ||
        signals.hasLoginWall) &&
      !ctx.store.profile.nickname &&
      ctx.store.sections.posts.items.length === 0;

    if (
      /passport\.weibo\.com|login\.sina\.com\.cn/i.test(ctx.page.url()) ||
      signals.hasLoginWall
    ) {
      await extractWeiboProfileFromDom(ctx);
      let loginRound = 0;
      let loginRetryNotice: string | undefined;
      while (
        needsWeiboLogin() &&
        !ctx.isFinishEarlyRequested() &&
        loginRound < MAX_WAIT_ROUNDS
      ) {
        loginRound++;
        const res = await ctx.waitForUser(
          "login",
          "微博需要访客验证或登录后查看主页，请在浏览器窗口完成后点击“我已处理，继续”。",
          loginRetryNotice ? { retryNotice: loginRetryNotice } : undefined
        );
        if (res.action === "finish_early") break;
        await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
        await jobState.flushPendingResponses?.(1500);
        syncCurrentProfileUrl();
        signals = await detectCommonPageSignals(ctx.page);
        await extractWeiboProfileFromDom(ctx);
        if (needsWeiboLogin() && !ctx.isFinishEarlyRequested()) {
          loginRetryNotice =
            res.trigger === "window_closed"
              ? "还没检测到登录完成，可以重新打开窗口继续登录。"
              : "还没检测到登录完成，请确认已登录后再继续。";
        } else {
          loginRetryNotice = undefined;
        }
      }
    }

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
        "微博触发了安全验证，请在浏览器窗口完成后点击“我已处理，继续”。",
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

    // Single post redirect handling
    if (detectSinglePostHint(ctx.page.url(), "weibo")) {
      const authorUrl = await ctx.page
        .evaluate(() => {
          const link = document.querySelector(
            'header a[href*="weibo.com/u/"], a[href*="/u/"]'
          ) as HTMLAnchorElement | null;
          return link?.href || null;
        })
        .catch(() => null);

      if (authorUrl && isAllowedPlatformUrl(authorUrl, "weibo")) {
        await ctx.page.goto(authorUrl, {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        });
        await sleepAbortable(randomBetween(1500, 2200), ctx.signal, ctx.finishEarlySignal);
        syncCurrentProfileUrl();
      } else {
        let singleRound = 0;
        let singleRetryNotice: string | undefined;
        while (
          detectSinglePostHint(ctx.page.url(), "weibo") &&
          !ctx.isFinishEarlyRequested() &&
          singleRound < MAX_WAIT_ROUNDS
        ) {
          singleRound++;
          const res = await ctx.waitForUser(
            "single_post",
            "当前打开的是单条微博，请在浏览器窗口点击作者头像进入主页后，再点击“我已处理，继续”。",
            singleRetryNotice ? { retryNotice: singleRetryNotice } : undefined
          );
          if (res.action === "finish_early") break;
          await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
          await jobState.flushPendingResponses?.(1500);
          syncCurrentProfileUrl();
          await extractWeiboProfileFromDom(ctx);
          if (
            detectSinglePostHint(ctx.page.url(), "weibo") &&
            !ctx.isFinishEarlyRequested()
          ) {
            singleRetryNotice =
              res.trigger === "window_closed"
                ? "还没检测到进入作者主页，可以重新打开窗口点进作者头像。"
                : "当前仍是单条微博页，请点击作者头像进入主页后再继续。";
          } else {
            singleRetryNotice = undefined;
          }
        }
      }
    }

    ctx.setPhase("profile");
    if (isAllowedPlatformUrl(ctx.page.url(), "weibo")) {
      ctx.resolvedUrl = ctx.page.url();
      const uid = extractWeiboUidFromUrl(ctx.page.url());
      if (!jobState.targetUid && uid) {
        jobState.targetUid = uid;
      }
    }
    await extractWeiboProfileFromDom(ctx);
    ctx.updatePageInfo({
      currentUrl: ctx.page.url(),
      pageHint: ctx.store.profile.nickname
        ? `已识别主页：${ctx.store.profile.nickname}`
        : undefined,
    });

    setSectionStatus(ctx, "recommends", "unsupported", "微博不支持「推荐」板块");
    await collectWeiboSection(ctx, "posts");
    await collectWeiboSection(ctx, "likes");
    await collectWeiboSection(ctx, "favorites");

    return buildCollectionFromStore(ctx);
  },

  async captureCurrent(ctx) {
    await extractWeiboProfileFromDom(ctx);
    if (ctx.store.sections.posts.items.length === 0) {
      const domItems = await extractGenericDomCards(
        ctx.page,
        ["article", '[class*="Feed_body"]', ".wb-text"],
        "wb_cap",
        ctx.maxItemsPerSection,
        ctx.platform
      );
      if (domItems.length > 0) {
        appendSectionItems(ctx, "posts", domItems);
        setSectionStatus(ctx, "posts", "partial", `手动抓取当前页 ${domItems.length} 条`);
      }
    }
    setSectionStatus(ctx, "recommends", "unsupported", "微博不支持「推荐」板块");
    setSectionStatus(
      ctx,
      "favorites",
      "unsupported",
      "微博个人主页不支持查看他人收藏列表"
    );
    finalizeCapturedSections(ctx.store, ctx.requestedSections, ctx.setSectionProgress);
    return buildCollectionFromStore(ctx);
  },
};
