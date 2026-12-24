import type {
  SocialItemMediaType,
  SocialProfileInfo,
  SocialSectionItem,
  SocialSectionKey,
  SocialSectionResult,
} from "@/types/domain";
import { detectSinglePostHint } from "../url-client";
import {
  DEFAULT_MAX_ITEMS_PER_SECTION,
  createEmptyProfile,
  createEmptySections,
  createInitialItemMediaMeta,
  dedupeAndTrimItems,
  domCardsToItems,
  extractHashtags,
  finalizeSections,
  formatCountText,
  formatTimestamp,
  mergeProfileInfo,
  normalizeHttpUrl,
  normalizeText,
  parseCountNumber,
  safeParseJson,
} from "./common";
import type {
  EphemeralItemMedia,
  MobileCapturedPayload,
  ParsedSocialCaptureResult,
  ParseSocialCaptureOptions,
} from "./types";

const WEIBO_PRIVACY_RE =
  /仅自己可见|暂无内容|对方已设置|没有权限|全部可见范围|登录后查看/;

export function extractWeiboUid(urlStr: string): string | null {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    const pathMatch = u.pathname.match(/^\/(?:u|profile)\/(\d+)(?:\/|$)/i);
    if (pathMatch?.[1]) return pathMatch[1];
    const legacyMatch = u.pathname.match(
      /^\/(\d{6,})(?:\/(?:profile|home|info|fans|follow))?(?:\/|\?|#|$)/i
    );
    if (legacyMatch?.[1]) return legacyMatch[1];
    const qUid = u.searchParams.get("uid")?.trim();
    if (qUid && /^\d+$/.test(qUid)) return qUid;
    // m.weibo.cn containerid=100505<uid> or 107603<uid>
    const cid = u.searchParams.get("containerid")?.trim();
    const cidMatch = cid?.match(/^(?:100505|107603)(\d{5,})$/);
    if (cidMatch?.[1]) return cidMatch[1];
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
    if (
      /passport\.weibo\.com|login\.sina\.com\.cn|passport\.sina\.com\.cn/i.test(
        u.hostname
      )
    ) {
      return true;
    }
    const p = u.pathname.toLowerCase();
    if (p === "/" || p === "") return true;
    if (
      /^\/(?:mygroups|hot|tv|newlogin|login|visitor|search|fav|like|at|comment|chat|message|user\/self)(?:\/|$)/i.test(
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

  const pageUid = extractWeiboUid(pageUrl);
  if (pageUid) {
    return Boolean(reqUid) && reqUid === pageUid;
  }
  if (reqCustom) {
    return matchesWeiboCustomPath(pageUrl, reqCustom);
  }
  return false;
}

function isMatchingWeiboApiUid(
  reqUrl: string,
  targetUid: string | null,
  currentPageUrl: string
): boolean {
  if (!currentPageUrl || isWeiboNonProfilePage(currentPageUrl)) return false;
  try {
    const u = new URL(reqUrl);
    const reqUid = u.searchParams.get("uid")?.trim();
    const containerid = u.searchParams.get("containerid")?.trim() || "";
    const cidMatch = containerid.match(/^(?:100505|107603)(\d{5,})$/);
    const cidUid = cidMatch?.[1];
    const valueParam = u.searchParams.get("value")?.trim();
    const valUid = valueParam && /^\d{5,}$/.test(valueParam) ? valueParam : undefined;
    const effectiveReqUid = reqUid || cidUid || valUid;

    if (targetUid) {
      return effectiveReqUid === targetUid;
    }

    const pageUid = extractWeiboUid(currentPageUrl);
    if (pageUid) {
      return Boolean(effectiveReqUid) && effectiveReqUid === pageUid;
    }
    return false;
  } catch {
    return false;
  }
}

function extractWeiboPics(statusObj: Record<string, unknown>): string[] {
  const urls: string[] = [];

  // Desktop web API: pic_infos + pic_ids
  const picInfos =
    statusObj.pic_infos && typeof statusObj.pic_infos === "object"
      ? (statusObj.pic_infos as Record<string, unknown>)
      : null;
  if (picInfos) {
    const picIds = Array.isArray(statusObj.pic_ids)
      ? statusObj.pic_ids.map(String)
      : Object.keys(picInfos);
    for (const pid of picIds) {
      const info = picInfos[pid];
      if (!info || typeof info !== "object") continue;
      const rec = info as Record<string, unknown>;
      const pickUrl = (k: string) => {
        const sub = rec[k];
        return sub && typeof sub === "object"
          ? normalizeHttpUrl((sub as Record<string, unknown>).url)
          : undefined;
      };
      const u =
        pickUrl("bmiddle") || pickUrl("large") || pickUrl("largest") || pickUrl("original");
      if (u) urls.push(u);
    }
    return urls;
  }

  // Mobile H5 m.weibo.cn API: pics[]
  if (Array.isArray(statusObj.pics)) {
    for (const pic of statusObj.pics) {
      if (!pic || typeof pic !== "object") continue;
      const rec = pic as Record<string, unknown>;
      const large =
        rec.large && typeof rec.large === "object"
          ? normalizeHttpUrl((rec.large as Record<string, unknown>).url)
          : undefined;
      const u = normalizeHttpUrl(rec.url) || large;
      if (u) urls.push(u);
    }
  }

  return urls;
}

function extractWeiboMedia(
  s: Record<string, unknown>,
  rt: Record<string, unknown> | null,
  likesCount?: number
): EphemeralItemMedia {
  let imageUrls = extractWeiboPics(s);
  if (imageUrls.length === 0 && rt) {
    imageUrls = extractWeiboPics(rt);
  }

  const pageInfo =
    s.page_info && typeof s.page_info === "object"
      ? (s.page_info as Record<string, unknown>)
      : rt?.page_info && typeof rt.page_info === "object"
        ? (rt.page_info as Record<string, unknown>)
        : null;

  let pagePicUrl: string | undefined;
  let durationSec: number | undefined;
  let isVideo = false;

  if (pageInfo) {
    if (typeof pageInfo.page_pic === "string") {
      pagePicUrl = normalizeHttpUrl(pageInfo.page_pic);
    } else if (pageInfo.page_pic && typeof pageInfo.page_pic === "object") {
      pagePicUrl = normalizeHttpUrl(
        (pageInfo.page_pic as Record<string, unknown>).url
      );
    }
    const mediaInfo =
      pageInfo.media_info && typeof pageInfo.media_info === "object"
        ? (pageInfo.media_info as Record<string, unknown>)
        : null;
    if (mediaInfo && typeof mediaInfo.duration === "number" && mediaInfo.duration > 0) {
      durationSec = Math.round(mediaInfo.duration * 10) / 10;
    }
    isVideo =
      String(pageInfo.type) === "11" ||
      String(pageInfo.type).toLowerCase() === "video" ||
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
  if (isVideo) mediaType = "video";
  else if (imageUrls.length > 1) mediaType = "image_set";
  else if (imageUrls.length === 1 || pagePicUrl) mediaType = "image";

  const coverUrl = imageUrls[0] || pagePicUrl;
  return {
    mediaType,
    ...(coverUrl ? { coverUrl } : {}),
    ...(imageUrls.length > 0 ? { imageUrls } : {}),
    ...(imageUrls.length > 0 ? { imageCount: imageUrls.length } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    ...(isPinned ? { isPinned: true } : {}),
    ...(likesCount !== undefined ? { likesCount } : {}),
  };
}

function parseSingleStatus(
  s: Record<string, unknown>,
  ephemeralOut: Map<string, EphemeralItemMedia>,
  enforceUserUid: string | null
): SocialSectionItem | null {
  const user =
    s.user && typeof s.user === "object"
      ? (s.user as Record<string, unknown>)
      : null;
  const userId = user?.idstr
    ? String(user.idstr)
    : user?.id
      ? String(user.id)
      : "";
  if (enforceUserUid && userId && userId !== enforceUserUid) {
    return null;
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
    if (rtText) body = body ? `${body} // ${rtText}` : rtText;
    if (body && !body.startsWith("[转发]")) body = `[转发] ${body}`;
  }

  const likesCount = parseCountNumber(s.attitudes_count);
  const media = extractWeiboMedia(s, rt, likesCount);
  if (!body && media.mediaType === "text") return null;

  const tags = extractHashtags(body);
  const mblogid = s.mblogid ? String(s.mblogid) : s.bid ? String(s.bid) : "";
  const url =
    userId && mblogid
      ? `https://weibo.com/${encodeURIComponent(userId)}/${encodeURIComponent(mblogid)}`
      : undefined;

  const itemId = id ? `wb_${id}` : "";
  if (itemId && media.mediaType !== "text") {
    const existing = ephemeralOut.get(itemId);
    if (!existing || (!existing.coverUrl && media.coverUrl)) {
      ephemeralOut.set(itemId, media);
    }
  }

  return {
    id: itemId,
    text: normalizeText(body, 240),
    publishedAt: formatTimestamp(s.created_at),
    likesText: formatCountText(s.attitudes_count),
    tags,
    ...(isRepost ? { isRepost: true } : {}),
    ...(url ? { url } : {}),
    media: createInitialItemMediaMeta({
      mediaType: media.mediaType,
      imageCount: media.imageCount,
      durationSec: media.durationSec,
      isPinned: media.isPinned,
    }),
  };
}

function mergeWeiboUser(
  user: Record<string, unknown>,
  profile: SocialProfileInfo,
  state: { targetUid: string | null }
): void {
  const uid = user.idstr ? String(user.idstr) : user.id ? String(user.id) : "";
  if (uid && /^\d+$/.test(uid)) {
    if (state.targetUid && state.targetUid !== uid) return;
    if (!state.targetUid) state.targetUid = uid;
  } else if (state.targetUid) {
    return;
  }

  const stats: Array<{ label: string; value: string }> = [];
  const pushStat = (label: string, val: unknown) => {
    const formatted = formatCountText(val);
    if (formatted) stats.push({ label, value: formatted });
  };
  pushStat("关注", user.friends_count ?? user.follow_count);
  pushStat("粉丝", user.followers_count);
  pushStat("微博", user.statuses_count);

  const gender =
    user.gender === "m" ? "男" : user.gender === "f" ? "女" : undefined;

  mergeProfileInfo(profile, {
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

export function parseWeiboCapture(
  targetUrl: string,
  captured: MobileCapturedPayload,
  requestedSections: Record<SocialSectionKey, boolean>,
  options?: ParseSocialCaptureOptions
): ParsedSocialCaptureResult {
  const state = {
    targetUid: extractWeiboUid(targetUrl) || extractWeiboUid(captured.pageUrl),
  };
  const profile = createEmptyProfile();
  const sections = createEmptySections();
  const ephemeralMedia = new Map<string, EphemeralItemMedia>();
  const sawEmptySection = new Set<SocialSectionKey>();

  const maxItems =
    options?.maxItemsPerSection !== undefined
      ? options.maxItemsPerSection
      : DEFAULT_MAX_ITEMS_PER_SECTION;

  const pushItems = (key: SocialSectionKey, incoming: SocialSectionItem[]) => {
    if (!requestedSections[key] || incoming.length === 0) return;
    sections[key].items = dedupeAndTrimItems(
      [...sections[key].items, ...incoming],
      maxItems,
      240,
      120,
      "weibo"
    );
  };

  // Pass 1: profile endpoints first (desktop & mobile H5)
  for (const resp of captured.apiResponses) {
    if (resp.status < 200 || resp.status >= 300) continue;
    const lowerUrl = resp.url.toLowerCase();
    const raw = safeParseJson(resp.bodyText);
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const data =
      obj.data && typeof obj.data === "object"
        ? (obj.data as Record<string, unknown>)
        : obj;

    if (lowerUrl.includes("/ajax/profile/info")) {
      if (!doesWeiboProfileInfoReqMatchPage(resp.url, captured.pageUrl, state.targetUid)) {
        continue;
      }
      if (data.user && typeof data.user === "object") {
        mergeWeiboUser(data.user as Record<string, unknown>, profile, state);
      }
      continue;
    }

    if (lowerUrl.includes("/ajax/profile/detail")) {
      if (!isMatchingWeiboApiUid(resp.url, state.targetUid, captured.pageUrl)) {
        continue;
      }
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
          if (item && typeof item === "object" && (item as Record<string, unknown>).name) {
            tags.push(String((item as Record<string, unknown>).name));
          }
        }
      }
      mergeProfileInfo(profile, {
        bio: data.description ? String(data.description) : undefined,
        ipLocation: data.ip_location
          ? String(data.ip_location).replace(/^IP属地[:：]\s*/i, "")
          : undefined,
        tags,
      });
      continue;
    }

    // Mobile H5 m.weibo.cn /api/container/getIndex userInfo
    if (lowerUrl.includes("/api/container/getindex")) {
      if (!isMatchingWeiboApiUid(resp.url, state.targetUid, captured.pageUrl)) {
        continue;
      }
      if (data.userInfo && typeof data.userInfo === "object") {
        mergeWeiboUser(data.userInfo as Record<string, unknown>, profile, state);
      }
    }
  }

  // Pass 2: statuses endpoints (desktop & mobile H5)
  for (const resp of captured.apiResponses) {
    if (resp.status < 200 || resp.status >= 300) continue;
    const lowerUrl = resp.url.toLowerCase();
    const raw = safeParseJson(resp.bodyText);
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const data =
      obj.data && typeof obj.data === "object"
        ? (obj.data as Record<string, unknown>)
        : obj;

    if (lowerUrl.includes("/ajax/statuses/mymblog")) {
      if (!requestedSections.posts) continue;
      if (!isMatchingWeiboApiUid(resp.url, state.targetUid, captured.pageUrl)) continue;
      const list = Array.isArray(data.list) ? data.list : null;
      if (!list) continue;
      const parsed: SocialSectionItem[] = [];
      for (const entry of list) {
        if (entry && typeof entry === "object") {
          const item = parseSingleStatus(
            entry as Record<string, unknown>,
            ephemeralMedia,
            state.targetUid
          );
          if (item) parsed.push(item);
        }
      }
      if (parsed.length > 0) pushItems("posts", parsed);
      else if (list.length === 0) sawEmptySection.add("posts");
      continue;
    }

    if (lowerUrl.includes("/ajax/statuses/likelist")) {
      if (!requestedSections.likes) continue;
      if (!isMatchingWeiboApiUid(resp.url, state.targetUid, captured.pageUrl)) continue;
      const list = Array.isArray(data.list) ? data.list : null;
      if (!list) continue;
      const parsed: SocialSectionItem[] = [];
      for (const entry of list) {
        if (entry && typeof entry === "object") {
          const item = parseSingleStatus(
            entry as Record<string, unknown>,
            ephemeralMedia,
            null
          );
          if (item) parsed.push(item);
        }
      }
      if (parsed.length > 0) pushItems("likes", parsed);
      else if (list.length === 0) sawEmptySection.add("likes");
      continue;
    }

    // Mobile H5 m.weibo.cn /api/container/getIndex cards[]
    if (lowerUrl.includes("/api/container/getindex") && Array.isArray(data.cards)) {
      if (!requestedSections.posts) continue;
      if (!isMatchingWeiboApiUid(resp.url, state.targetUid, captured.pageUrl)) continue;
      const parsed: SocialSectionItem[] = [];
      for (const card of data.cards) {
        if (!card || typeof card !== "object") continue;
        const c = card as Record<string, unknown>;
        if (c.mblog && typeof c.mblog === "object") {
          const item = parseSingleStatus(
            c.mblog as Record<string, unknown>,
            ephemeralMedia,
            state.targetUid
          );
          if (item) parsed.push(item);
        }
      }
      if (parsed.length > 0) pushItems("posts", parsed);
      else if (data.cards.length === 0) sawEmptySection.add("posts");
    }
  }

  // Pass 3: DOM fallback (strictly gated on matching target profile page)
  const pageWeiboUid = extractWeiboUid(captured.pageUrl);
  const isWeiboDomEligible =
    Boolean(captured.pageUrl) &&
    !captured.signals.hasLoginWall &&
    !captured.signals.isSinglePost &&
    !isWeiboNonProfilePage(captured.pageUrl) &&
    (!state.targetUid || pageWeiboUid === state.targetUid);

  if (isWeiboDomEligible) {
    if (captured.domSnapshot?.profile) {
      mergeProfileInfo(profile, captured.domSnapshot.profile);
    }
    if (
      requestedSections.posts &&
      sections.posts.items.length === 0 &&
      captured.domSnapshot?.cards?.length
    ) {
      const domMapped = domCardsToItems(
        captured.domSnapshot.cards,
        "wb_dom",
        "weibo",
        maxItems
      );
      const domItems: SocialSectionItem[] = [];
      for (const entry of domMapped) {
        domItems.push(entry.item);
        if (entry.coverUrl && entry.item.id) {
          ephemeralMedia.set(entry.item.id, {
            mediaType: "image",
            coverUrl: entry.coverUrl,
            imageUrls: [entry.coverUrl],
          });
        }
      }
      pushItems("posts", domItems);
    }
  }

  const isPrivateHint =
    Boolean(captured.domSnapshot?.isPrivateHint) ||
    WEIBO_PRIVACY_RE.test(captured.domSnapshot?.bodyTextSample || "");

  sections.recommends.status = "unsupported";
  sections.recommends.statusMessage = "微博不支持「推荐」板块";
  sections.favorites.status = "unsupported";
  sections.favorites.statusMessage = "微博个人主页不支持查看他人收藏列表";

  const labels: Record<"posts" | "likes", string> = {
    posts: "微博",
    likes: "赞",
  };
  for (const key of ["posts", "likes"] as const) {
    const sec = sections[key];
    if (!requestedSections[key]) {
      sec.status = "skipped";
      sec.statusMessage = "未勾选采集";
      continue;
    }
    if (sec.items.length > 0) {
      sec.status = "collected";
      sec.statusMessage = `已采集 ${sec.items.length} 条${labels[key]}`;
    } else if (captured.signals.hasLoginWall) {
      sec.status = "login_required";
      sec.statusMessage = `查看「${labels[key]}」需要访客验证或登录`;
    } else if (isPrivateHint) {
      sec.status = "private";
      sec.statusMessage = `「${labels[key]}」内容暂不可见或需权限`;
    } else if (sawEmptySection.has(key)) {
      sec.status = "empty";
      sec.statusMessage = `未采集到公开${labels[key]}内容`;
    } else {
      sec.status = "empty";
      sec.statusMessage = `当前页未捕获到${labels[key]}数据`;
    }
  }

  return {
    collection: {
      platform: "weibo",
      inputUrl: options?.inputUrl || targetUrl,
      resolvedUrl: captured.pageUrl || targetUrl,
      collectedAt: Date.now(),
      profile,
      sections: finalizeSections(sections, "weibo", maxItems),
    },
    ephemeralMedia,
  };
}
