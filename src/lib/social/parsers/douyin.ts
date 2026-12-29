import type {
  SocialCollectOwnerType,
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

const DOUYIN_RECOMMEND_PATHS = [
  "/aweme/v1/web/aweme/recommend",
  "/aweme/v1/web/aweme/familiar",
  "/aweme/v1/web/aweme/repost",
  "/aweme/v1/web/aweme/forward",
  "/aweme/v1/web/social/recommend",
  "/aweme/v1/web/repost/",
  "/aweme/v1/web/recommend/item",
  "/aweme/v1/web/user/repost",
  "/aweme/v1/web/profile/recommend",
];

const DOUYIN_PRIVACY_TEXT_RE =
  /设为私密|已设为私密|暂不公开|隐私保护|内容不可见|私密账号|对方已设置隐私|暂不可见|仅自己可见|由于该用户隐私设置|列表不可见|已隐藏|未公开|无法查看|暂无权限/;

const SEC_UID_PARAM_KEYS = new Set([
  "sec_user_id",
  "secUserId",
  "sec_uid",
  "secUid",
  "to_sec_uid",
  "target_sec_uid",
  "target_sec_user_id",
  "owner_sec_uid",
]);

const PRIMARY_SEC_UID_PARAM_KEYS = new Set([
  "sec_user_id",
  "secUserId",
  "sec_uid",
  "secUid",
]);

function isEmptyIdValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    return lower === "" || lower === "null" || lower === "undefined";
  }
  return false;
}

const UID_PARAM_KEYS = new Set([
  "user_id",
  "userId",
  "uid",
  "to_user_id",
  "target_user_id",
]);

const AWEME_LIST_KEYS = [
  "aweme_list",
  "recommend_list",
  "recommend_item_list",
  "repost_list",
  "forward_list",
  "familiar_list",
  "item_list",
  "feed_list",
  "cards",
  "items",
  "list",
] as const;

const AWEME_UNWRAP_KEYS = [
  "aweme_info",
  "aweme",
  "aweme_detail",
  "origin_aweme",
  "forward_aweme",
  "repost_aweme",
  "item_info",
  "recommend_aweme",
  "item",
] as const;

function extractStrictNumericUid(raw: unknown): string | null {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return /^\d{5,}$/.test(trimmed) ? trimmed : null;
  }
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 10000 ? String(raw) : null;
  }
  return null;
}

export function extractDouyinSecUid(urlStr: string): string | null {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    const q = (
      u.searchParams.get("sec_uid") ||
      u.searchParams.get("sec_user_id") ||
      ""
    ).trim();
    const pathMatch = u.pathname.match(/\/(?:share\/)?user\/([^/?#]+)/i);
    if (pathMatch?.[1]) {
      let seg = pathMatch[1];
      try {
        seg = decodeURIComponent(seg);
      } catch {
        // keep raw
      }
      seg = seg.trim();
      if (/^\d+$/.test(seg) && q && q.toLowerCase() !== "self" && !/^\d+$/.test(q)) {
        return q;
      }
      if (seg && seg.toLowerCase() !== "self") return seg;
    }
    if (q && q.toLowerCase() !== "self") return q;
    return null;
  } catch {
    return null;
  }
}

function extractIdentityParams(
  reqUrl: string,
  postData?: string | null
): {
  secUids: string[];
  uids: string[];
  hasEmptySecUidParam: boolean;
  hasEmptyPrimarySecUserId: boolean;
} {
  const secUids = new Set<string>();
  const uids = new Set<string>();
  let hasEmptySecUidParam = false;
  let hasEmptyPrimarySecUserId = false;

  const pushEntry = (k: string, v: unknown) => {
    if (k === "to_user_id" || k === "toUserId") {
      if (typeof v === "string") {
        const s = v.trim();
        if (/^\d{5,}$/.test(s)) uids.add(s);
        else if (s && !/^\d+$/.test(s)) secUids.add(s);
      }
      return;
    }
    if (SEC_UID_PARAM_KEYS.has(k)) {
      if (isEmptyIdValue(v)) {
        hasEmptySecUidParam = true;
        if (PRIMARY_SEC_UID_PARAM_KEYS.has(k)) {
          hasEmptyPrimarySecUserId = true;
        }
      } else if (typeof v === "string" && v.trim()) {
        secUids.add(v.trim());
      }
    } else if (UID_PARAM_KEYS.has(k)) {
      const n = extractStrictNumericUid(v);
      if (n) uids.add(n);
    }
  };

  try {
    const u = new URL(reqUrl);
    for (const [k, v] of u.searchParams.entries()) {
      pushEntry(k, v);
    }
  } catch {
    // ignore malformed URL
  }

  if (postData && postData.trim()) {
    const trimmed = postData.trim();
    if (trimmed.startsWith("{")) {
      const parsed = safeParseJson(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          pushEntry(k, v);
        }
      }
    } else if (trimmed.includes("=")) {
      try {
        for (const [k, v] of new URLSearchParams(trimmed).entries()) {
          pushEntry(k, v);
        }
      } catch {
        // ignore
      }
    }
  }

  return {
    secUids: Array.from(secUids),
    uids: Array.from(uids),
    hasEmptySecUidParam,
    hasEmptyPrimarySecUserId,
  };
}

function isMatchingTargetApi(
  reqUrl: string,
  postData: string | null | undefined,
  targetSecUid: string | null,
  targetUid: string | null,
  selfSecUid: string | null,
  selfUid: string | null,
  ownerType: SocialCollectOwnerType,
  requireExplicitId: boolean,
  respPageUrl?: string | null,
  allowExplicitSelfTarget?: boolean
): boolean {
  const { secUids, uids, hasEmptySecUidParam, hasEmptyPrimarySecUserId } =
    extractIdentityParams(reqUrl, postData);

  const isSelfMode =
    ownerType === "self" &&
    (!targetSecUid || (Boolean(selfSecUid) && targetSecUid === selfSecUid));

  if (isSelfMode) {
    if (respPageUrl && respPageUrl.trim()) {
      const respPageSecUid = extractDouyinSecUid(respPageUrl);
      const isSelfPage = /\/user\/self(?:\/|\?|#|$)/i.test(respPageUrl);
      const effectiveSelf = targetSecUid || selfSecUid;
      if (
        !isSelfPage &&
        respPageSecUid &&
        effectiveSelf &&
        respPageSecUid !== effectiveSelf &&
        secUids.length === 0 &&
        uids.length === 0
      ) {
        return false;
      }
    }
    if (secUids.length > 0) {
      const effective = targetSecUid || selfSecUid;
      return secUids.every(
        (s) => s.toLowerCase() === "self" || (Boolean(effective) && s === effective)
      );
    }
    return true;
  }

  const allowSelfTarget = Boolean(allowExplicitSelfTarget);

  if (respPageUrl && respPageUrl.trim()) {
    if (/\/user\/self(?:\/|\?|#|$)/i.test(respPageUrl)) {
      return false;
    }
    const respPageSecUid = extractDouyinSecUid(respPageUrl);
    if (!allowSelfTarget && selfSecUid && respPageSecUid === selfSecUid) {
      return false;
    }
    if (
      respPageSecUid &&
      respPageSecUid !== targetSecUid &&
      secUids.length === 0 &&
      uids.length === 0
    ) {
      return false;
    }
  }

  if (hasEmptyPrimarySecUserId) return false;
  if (hasEmptySecUidParam && secUids.length === 0) return false;

  if (!targetSecUid) {
    return false;
  }

  if (secUids.some((s) => s.toLowerCase() === "self")) return false;
  if (!allowSelfTarget && selfSecUid && (targetSecUid === selfSecUid || secUids.includes(selfSecUid))) {
    return false;
  }
  if (!allowSelfTarget && selfUid && (targetUid === selfUid || uids.includes(selfUid))) {
    return false;
  }
  if (secUids.some((s) => s !== targetSecUid)) return false;
  if (uids.length > 0) {
    if (targetUid) {
      if (uids.some((u) => u !== targetUid)) return false;
    } else if (secUids.length === 0) {
      return false;
    }
  }

  if (requireExplicitId) {
    return secUids.length > 0 || (uids.length > 0 && Boolean(targetUid));
  }
  return true;
}

function isHeicUrl(url: string): boolean {
  return /\.heic(?:\?|$|#)|~tplv-[^/?#]*heic/i.test(url);
}

function pickPreferredImageUrls(urlList: unknown): string[] {
  if (!Array.isArray(urlList)) return [];
  const valid: string[] = [];
  for (const entry of urlList) {
    const normalized = normalizeHttpUrl(entry);
    if (normalized) valid.push(normalized);
  }
  const nonHeic = valid.filter((u) => !isHeicUrl(u));
  if (nonHeic.length === 0) return valid;
  const preferred = nonHeic.filter((u) => /\.(?:jpe?g|webp|png)(?:\?|$|#)/i.test(u));
  return preferred.length > 0
    ? [...preferred, ...nonHeic.filter((u) => !preferred.includes(u))]
    : nonHeic;
}

function extractItemMedia(
  e: Record<string, unknown>,
  likesCount?: number
): EphemeralItemMedia {
  const isPinned = Boolean(e.is_top === 1 || e.is_top === true);
  const imagesArr = Array.isArray(e.images) ? e.images : [];
  const isImageSet = e.aweme_type === 68 || imagesArr.length > 0;
  const videoObj =
    e.video && typeof e.video === "object"
      ? (e.video as Record<string, unknown>)
      : null;

  if (isImageSet && imagesArr.length > 0) {
    const imageUrls: string[] = [];
    for (const img of imagesArr) {
      if (!img || typeof img !== "object") continue;
      const picked = pickPreferredImageUrls((img as Record<string, unknown>).url_list);
      if (picked[0]) imageUrls.push(picked[0]);
    }
    const coverFallback = videoObj
      ? pickPreferredImageUrls(
          (videoObj.cover as Record<string, unknown> | undefined)?.url_list ??
            (videoObj.origin_cover as Record<string, unknown> | undefined)?.url_list
        )[0]
      : undefined;
    const coverUrl = imageUrls[0] || coverFallback;
    return {
      mediaType: imageUrls.length === 1 ? "image" : "image_set",
      ...(coverUrl ? { coverUrl } : {}),
      ...(imageUrls.length > 0 ? { imageUrls } : {}),
      imageCount: imagesArr.length,
      ...(isPinned ? { isPinned: true } : {}),
      ...(likesCount !== undefined ? { likesCount } : {}),
    };
  }

  if (videoObj) {
    const coverCandidates = [
      ...pickPreferredImageUrls(
        (videoObj.cover as Record<string, unknown> | undefined)?.url_list
      ),
      ...pickPreferredImageUrls(
        (videoObj.origin_cover as Record<string, unknown> | undefined)?.url_list
      ),
      ...pickPreferredImageUrls(
        (videoObj.dynamic_cover as Record<string, unknown> | undefined)?.url_list
      ),
    ];
    const coverUrl = coverCandidates[0];
    const rawDuration =
      typeof videoObj.duration === "number" && videoObj.duration > 0
        ? videoObj.duration
        : typeof e.duration === "number" && e.duration > 0
          ? e.duration
          : undefined;
    const durationSec =
      rawDuration !== undefined
        ? rawDuration >= 300
          ? Math.round(rawDuration / 100) / 10
          : Math.round(rawDuration * 10) / 10
        : undefined;
    return {
      mediaType: "video" as SocialItemMediaType,
      ...(coverUrl ? { coverUrl } : {}),
      ...(durationSec !== undefined ? { durationSec } : {}),
      ...(isPinned ? { isPinned: true } : {}),
      ...(likesCount !== undefined ? { likesCount } : {}),
    };
  }

  return {
    mediaType: "text",
    ...(isPinned ? { isPinned: true } : {}),
    ...(likesCount !== undefined ? { likesCount } : {}),
  };
}

function parseUserObject(
  user: Record<string, unknown>,
  profile: SocialProfileInfo,
  state: {
    targetSecUid: string | null;
    targetUid: string | null;
    selfSecUid: string | null;
    selfUid: string | null;
    ownerType: SocialCollectOwnerType;
    allowExplicitSelfTarget?: boolean;
  }
): boolean {
  const secUid = user.sec_uid ? String(user.sec_uid).trim() : "";
  const isSelfMode =
    state.ownerType === "self" &&
    (!state.targetSecUid ||
      (Boolean(state.selfSecUid) && state.targetSecUid === state.selfSecUid));
  if (!isSelfMode && !secUid) return false;
  if (secUid && secUid.toLowerCase() === "self") return false;
  if (
    secUid &&
    !isSelfMode &&
    !state.allowExplicitSelfTarget &&
    state.selfSecUid &&
    secUid === state.selfSecUid
  ) {
    return false;
  }
  if (state.targetSecUid && secUid && secUid !== state.targetSecUid) return false;

  if (secUid && !state.targetSecUid) {
    state.targetSecUid = secUid;
  }
  if (secUid && !state.targetUid) {
    const candidateUid =
      extractStrictNumericUid(user.uid_str) ?? extractStrictNumericUid(user.uid);
    if (
      candidateUid &&
      (isSelfMode ||
        state.allowExplicitSelfTarget ||
        !state.selfUid ||
        candidateUid !== state.selfUid)
    ) {
      state.targetUid = candidateUid;
    }
  }

  const stats: Array<{ label: string; value: string }> = [];
  const pushStat = (label: string, val: unknown) => {
    const formatted = formatCountText(val);
    if (formatted) stats.push({ label, value: formatted });
  };
  pushStat("关注", user.following_count);
  pushStat("粉丝", user.follower_count ?? user.mplatform_followers_count);
  pushStat("获赞", user.total_favorited);
  pushStat("作品", user.aweme_count);

  const tags: string[] = [];
  if (user.school_name) tags.push(String(user.school_name));
  if (user.city || user.province) {
    tags.push([user.province, user.city].filter(Boolean).join(" "));
  }
  const gender = user.gender === 1 ? "男" : user.gender === 2 ? "女" : undefined;

  mergeProfileInfo(profile, {
    nickname: user.nickname ? String(user.nickname) : undefined,
    handle:
      user.unique_id && String(user.unique_id).trim()
        ? String(user.unique_id)
        : user.short_id
          ? String(user.short_id)
          : undefined,
    uid: secUid || (user.uid ? String(user.uid) : undefined),
    bio: user.signature ? String(user.signature) : undefined,
    ipLocation: user.ip_label ? String(user.ip_label) : undefined,
    gender,
    verifiedText:
      user.custom_verify || user.enterprise_verify_reason
        ? String(user.custom_verify || user.enterprise_verify_reason)
        : undefined,
    stats,
    tags,
  });
  return true;
}

function parseAwemeList(
  raw: unknown,
  authorFilter: {
    targetSecUid: string | null;
    selfSecUid: string | null;
    allowSelf: boolean;
    enforceAuthorMatch: boolean;
  },
  ephemeralOut: Map<string, EphemeralItemMedia>
): { items: SocialSectionItem[]; isEmptyList: boolean } {
  if (!raw || typeof raw !== "object") return { items: [], isEmptyList: false };
  const obj = raw as Record<string, unknown>;
  const containers: Array<Record<string, unknown>> = [obj];
  if (obj.data && typeof obj.data === "object") {
    containers.push(obj.data as Record<string, unknown>);
  }
  if (obj.extra_data && typeof obj.extra_data === "object") {
    containers.push(obj.extra_data as Record<string, unknown>);
  }

  let list: unknown[] | null = null;
  let foundEmpty = false;
  for (const key of AWEME_LIST_KEYS) {
    for (const c of containers) {
      const val = c[key];
      if (Array.isArray(val)) {
        if (val.length > 0) {
          list = val;
          break;
        }
        foundEmpty = true;
      }
    }
    if (list) break;
  }
  if (!list) return { items: [], isEmptyList: foundEmpty };

  const items: SocialSectionItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const rawEntry = entry as Record<string, unknown>;
    let e = rawEntry;
    for (const unwrapKey of AWEME_UNWRAP_KEYS) {
      const candidate = rawEntry[unwrapKey];
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        const candidateObj = candidate as Record<string, unknown>;
        const id = String(candidateObj.aweme_id ?? candidateObj.item_id ?? "").trim();
        if (/^\d{6,}$/.test(id)) {
          e = candidateObj;
          break;
        }
      }
    }

    const awemeId = String(e.aweme_id ?? e.item_id ?? "").trim();
    if (!/^\d{6,}$/.test(awemeId)) continue;

    const hasVideo = Boolean(e.video && typeof e.video === "object");
    const hasImages = Array.isArray(e.images) && e.images.length > 0;
    const hasType = typeof e.aweme_type === "number";
    const statsObj =
      e.statistics && typeof e.statistics === "object"
        ? (e.statistics as Record<string, unknown>)
        : null;
    if (!hasVideo && !hasImages && !hasType && !statsObj) continue;

    if (authorFilter.enforceAuthorMatch) {
      const author =
        e.author && typeof e.author === "object"
          ? (e.author as Record<string, unknown>)
          : null;
      const authorSecUid = author?.sec_uid ? String(author.sec_uid).trim() : "";
      if (authorSecUid) {
        if (authorSecUid.toLowerCase() === "self") continue;
        if (
          !authorFilter.allowSelf &&
          authorFilter.selfSecUid &&
          authorSecUid === authorFilter.selfSecUid &&
          authorFilter.targetSecUid !== authorFilter.selfSecUid
        ) {
          continue;
        }
        if (authorFilter.targetSecUid && authorSecUid !== authorFilter.targetSecUid) {
          continue;
        }
      }
    }

    const desc = normalizeText(e.desc || e.preview_title || "");
    const likesCount = parseCountNumber(statsObj?.digg_count);
    const tags: string[] = [];
    if (Array.isArray(e.text_extra)) {
      for (const te of e.text_extra) {
        if (te && typeof te === "object") {
          const hn = (te as Record<string, unknown>).hashtag_name;
          if (hn) tags.push(normalizeText(hn, 30));
        }
      }
    }

    const itemId = `dy_${awemeId}`;
    const media = extractItemMedia(e, likesCount);
    if (media.mediaType !== "text") {
      const existing = ephemeralOut.get(itemId);
      if (!existing || (!existing.coverUrl && media.coverUrl)) {
        ephemeralOut.set(itemId, media);
      }
    }

    const isImageNote =
      e.aweme_type === 68 ||
      media.mediaType === "image" ||
      media.mediaType === "image_set";
    const fallbackText = isImageNote ? "（无文案图文）" : "（无文案视频）";
    const contentUrl = isImageNote
      ? `https://www.douyin.com/note/${encodeURIComponent(awemeId)}`
      : `https://www.douyin.com/video/${encodeURIComponent(awemeId)}`;

    items.push({
      id: itemId,
      text: desc || fallbackText,
      publishedAt: formatTimestamp(e.create_time ?? rawEntry.create_time),
      likesText: formatCountText(statsObj?.digg_count),
      tags: tags.filter(Boolean).slice(0, 8),
      url: contentUrl,
      media: createInitialItemMediaMeta({
        mediaType: media.mediaType,
        imageCount: media.imageCount,
        durationSec: media.durationSec,
        isPinned: media.isPinned,
      }),
    });
  }

  return { items, isEmptyList: list.length === 0 };
}

function scanDouyinSsrState(
  root: unknown,
  profile: SocialProfileInfo,
  sections: Record<SocialSectionKey, SocialSectionResult>,
  ephemeralOut: Map<string, EphemeralItemMedia>,
  state: {
    targetSecUid: string | null;
    targetUid: string | null;
    selfSecUid: string | null;
    selfUid: string | null;
    ownerType: SocialCollectOwnerType;
    allowExplicitSelfTarget?: boolean;
  },
  requestedSections: Record<SocialSectionKey, boolean>
): void {
  if (!root || typeof root !== "object") return;
  const isSelfMode =
    state.ownerType === "self" &&
    (!state.targetSecUid ||
      (Boolean(state.selfSecUid) && state.targetSecUid === state.selfSecUid));
  const allowSelf = isSelfMode || Boolean(state.allowExplicitSelfTarget);
  const visited = new Set<object>();
  let visitedCount = 0;

  const walk = (node: unknown, depth: number) => {
    if (depth > 8 || visitedCount > 400 || !node || typeof node !== "object") return;
    if (visited.has(node as object)) return;
    visited.add(node as object);
    visitedCount++;

    if (Array.isArray(node)) {
      if (node.length > 0 && node[0] && typeof node[0] === "object") {
        const first = node[0] as Record<string, unknown>;
        if ("aweme_id" in first || "item_id" in first) {
          if (requestedSections.posts) {
            const { items } = parseAwemeList(
              { aweme_list: node },
              {
                targetSecUid: state.targetSecUid,
                selfSecUid: state.selfSecUid,
                allowSelf,
                enforceAuthorMatch: true,
              },
              ephemeralOut
            );
            if (items.length > 0) sections.posts.items.push(...items);
          }
          return;
        }
      }
      for (let i = 0; i < Math.min(node.length, 30); i++) {
        walk(node[i], depth + 1);
      }
      return;
    }

    const rec = node as Record<string, unknown>;
    if (rec.user && typeof rec.user === "object" && !Array.isArray(rec.user)) {
      const u = rec.user as Record<string, unknown>;
      if ("nickname" in u || "sec_uid" in u) {
        parseUserObject(u, profile, state);
      }
    }
    if (rec.userInfo && typeof rec.userInfo === "object") {
      const ui = rec.userInfo as Record<string, unknown>;
      if (ui.user && typeof ui.user === "object") {
        parseUserObject(ui.user as Record<string, unknown>, profile, state);
      }
    }
    if ("nickname" in rec && "sec_uid" in rec && typeof rec.sec_uid === "string") {
      parseUserObject(rec, profile, state);
    }

    for (const [k, v] of Object.entries(rec)) {
      if (k === "aweme_list" || k === "item_list") {
        if (requestedSections.posts && Array.isArray(v)) {
          const { items } = parseAwemeList(
            { aweme_list: v },
            {
              targetSecUid: state.targetSecUid,
              selfSecUid: state.selfSecUid,
              allowSelf,
              enforceAuthorMatch: true,
            },
            ephemeralOut
          );
          if (items.length > 0) sections.posts.items.push(...items);
        }
      } else if (v && typeof v === "object") {
        walk(v, depth + 1);
      }
    }
  };

  walk(root, 0);
}

export function parseDouyinCapture(
  targetUrl: string,
  captured: MobileCapturedPayload,
  requestedSections: Record<SocialSectionKey, boolean>,
  options?: ParseSocialCaptureOptions
): ParsedSocialCaptureResult {
  const ownerType: SocialCollectOwnerType = options?.ownerType ?? "contact";

  const state = {
    targetSecUid: null as string | null,
    targetUid: null as string | null,
    selfSecUid: options?.selfSecUid ?? null,
    selfUid: options?.selfUid ?? null,
    ownerType,
    allowExplicitSelfTarget: false,
  };

  // Pass 0: scan ALL profile/self responses first so selfSecUid / selfUid are locked before resolving targetSecUid
  for (const resp of captured.apiResponses) {
    if (resp.status < 200 || resp.status >= 300) continue;
    const lowerUrl = resp.url.toLowerCase();
    if (!lowerUrl.includes("/aweme/v1/web/user/profile/self")) continue;

    const data = safeParseJson(resp.bodyText);
    if (!data || typeof data !== "object") continue;
    const user = (data as Record<string, unknown>).user;
    if (!user || typeof user !== "object") continue;
    const userObj = user as Record<string, unknown>;

    const sec = userObj.sec_uid ? String(userObj.sec_uid).trim() : "";
    if (sec && sec.toLowerCase() !== "self") state.selfSecUid = sec;
    const uid =
      extractStrictNumericUid(userObj.uid_str) ??
      extractStrictNumericUid(userObj.uid);
    if (uid) state.selfUid = uid;
  }

  // Resolve targetSecUid and allowExplicitSelfTarget AFTER selfSecUid is known
  const urlSecUid = extractDouyinSecUid(targetUrl);
  const pageSecUid = extractDouyinSecUid(captured.pageUrl);
  const isCapturedSelfPath = /\/user\/self(?:\/|\?|#|$)/i.test(captured.pageUrl || "");
  const allowExplicitSelfTarget = Boolean(
    urlSecUid && state.selfSecUid && urlSecUid === state.selfSecUid
  );
  state.allowExplicitSelfTarget = allowExplicitSelfTarget;

  if (urlSecUid) {
    state.targetSecUid = urlSecUid;
  } else if (
    !isCapturedSelfPath &&
    pageSecUid &&
    (ownerType === "self" || !state.selfSecUid || pageSecUid !== state.selfSecUid)
  ) {
    state.targetSecUid = pageSecUid;
  }

  const isSelfMode =
    ownerType === "self" &&
    (!state.targetSecUid ||
      (Boolean(state.selfSecUid) && state.targetSecUid === state.selfSecUid));

  const profile = createEmptyProfile();
  const sections = createEmptySections();
  const ephemeralMedia = new Map<string, EphemeralItemMedia>();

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
      "douyin"
    );
  };

  // Pass 1: profile API responses (write profile/self only in self mode, verify profile/other)
  for (const resp of captured.apiResponses) {
    if (resp.status < 200 || resp.status >= 300) continue;
    const lowerUrl = resp.url.toLowerCase();
    const isProfileSelf = lowerUrl.includes("/aweme/v1/web/user/profile/self");
    const isProfileOther = lowerUrl.includes("/aweme/v1/web/user/profile/other");
    if (!isProfileSelf && !isProfileOther) continue;

    const data = safeParseJson(resp.bodyText);
    if (!data || typeof data !== "object") continue;
    const user = (data as Record<string, unknown>).user;
    if (!user || typeof user !== "object") continue;
    const userObj = user as Record<string, unknown>;

    if (isProfileSelf) {
      if (isSelfMode) {
        parseUserObject(userObj, profile, state);
      }
      continue;
    }

    // profile/other
    if (
      !isMatchingTargetApi(
        resp.url,
        resp.postData,
        state.targetSecUid,
        state.targetUid,
        state.selfSecUid,
        state.selfUid,
        ownerType,
        false,
        resp.pageUrl,
        allowExplicitSelfTarget
      )
    ) {
      continue;
    }
    parseUserObject(userObj, profile, state);
  }

  // Pass 2: section API responses
  const sawEmptySection = new Set<SocialSectionKey>();

  for (const resp of captured.apiResponses) {
    if (resp.status < 200 || resp.status >= 300) continue;
    const lowerUrl = resp.url.toLowerCase();
    const data = safeParseJson(resp.bodyText);
    if (!data || typeof data !== "object") continue;

    if (lowerUrl.includes("/aweme/v1/web/aweme/post")) {
      if (!requestedSections.posts) continue;
      if (
        !isMatchingTargetApi(
          resp.url,
          resp.postData,
          state.targetSecUid,
          state.targetUid,
          state.selfSecUid,
          state.selfUid,
          ownerType,
          false,
          resp.pageUrl,
          allowExplicitSelfTarget
        )
      ) {
        continue;
      }
      const { items, isEmptyList } = parseAwemeList(
        data,
        {
          targetSecUid: state.targetSecUid,
          selfSecUid: state.selfSecUid,
          allowSelf: isSelfMode || allowExplicitSelfTarget,
          enforceAuthorMatch: true,
        },
        ephemeralMedia
      );
      if (items.length > 0) pushItems("posts", items);
      else if (isEmptyList) sawEmptySection.add("posts");
      continue;
    }

    if (lowerUrl.includes("/aweme/v1/web/aweme/favorite")) {
      if (!requestedSections.likes) continue;
      if (
        !isMatchingTargetApi(
          resp.url,
          resp.postData,
          state.targetSecUid,
          state.targetUid,
          state.selfSecUid,
          state.selfUid,
          ownerType,
          true,
          resp.pageUrl,
          allowExplicitSelfTarget
        )
      ) {
        continue;
      }
      const { items, isEmptyList } = parseAwemeList(
        data,
        {
          targetSecUid: state.targetSecUid,
          selfSecUid: state.selfSecUid,
          allowSelf: isSelfMode || allowExplicitSelfTarget,
          enforceAuthorMatch: false,
        },
        ephemeralMedia
      );
      if (items.length > 0) pushItems("likes", items);
      else if (isEmptyList) sawEmptySection.add("likes");
      continue;
    }

    if (lowerUrl.includes("/aweme/v1/web/aweme/listcollection")) {
      if (!requestedSections.favorites) continue;
      if (
        !isMatchingTargetApi(
          resp.url,
          resp.postData,
          state.targetSecUid,
          state.targetUid,
          state.selfSecUid,
          state.selfUid,
          ownerType,
          true,
          resp.pageUrl,
          allowExplicitSelfTarget
        )
      ) {
        continue;
      }
      const { items, isEmptyList } = parseAwemeList(
        data,
        {
          targetSecUid: state.targetSecUid,
          selfSecUid: state.selfSecUid,
          allowSelf: isSelfMode || allowExplicitSelfTarget,
          enforceAuthorMatch: false,
        },
        ephemeralMedia
      );
      if (items.length > 0) pushItems("favorites", items);
      else if (isEmptyList) sawEmptySection.add("favorites");
      continue;
    }

    if (DOUYIN_RECOMMEND_PATHS.some((p) => lowerUrl.includes(p))) {
      if (!requestedSections.recommends) continue;
      if (
        !isMatchingTargetApi(
          resp.url,
          resp.postData,
          state.targetSecUid,
          state.targetUid,
          state.selfSecUid,
          state.selfUid,
          ownerType,
          true,
          resp.pageUrl,
          allowExplicitSelfTarget
        )
      ) {
        continue;
      }
      const { items, isEmptyList } = parseAwemeList(
        data,
        {
          targetSecUid: state.targetSecUid,
          selfSecUid: state.selfSecUid,
          allowSelf: isSelfMode || allowExplicitSelfTarget,
          enforceAuthorMatch: false,
        },
        ephemeralMedia
      );
      if (items.length > 0) pushItems("recommends", items);
      else if (isEmptyList) sawEmptySection.add("recommends");
    }
  }

  // Shared page eligibility gate for Pass 3 (SSR) and Pass 4 (DOM)
  const isDouyinPageEligible = (() => {
    if (!captured.pageUrl || captured.signals.hasLoginWall || captured.signals.isSinglePost) {
      return false;
    }
    if (detectSinglePostHint(captured.pageUrl, "douyin")) return false;
    try {
      const pu = new URL(captured.pageUrl);
      const p = pu.pathname.toLowerCase();
      if (/\/(?:login|passport|verify|captcha)/i.test(p)) return false;
      if (!isSelfMode && /\/user\/self(?:\/|$|\?)/i.test(p)) return false;
      if (!/\/(?:share\/)?user\/[^/?#]+/i.test(p)) return false;
    } catch {
      return false;
    }
    if (
      !isSelfMode &&
      !allowExplicitSelfTarget &&
      state.selfSecUid &&
      pageSecUid === state.selfSecUid
    ) {
      return false;
    }
    if (state.targetSecUid) {
      if (pageSecUid && pageSecUid !== state.targetSecUid) return false;
      if (!pageSecUid && !isSelfMode) return false;
    }
    return true;
  })();

  // Pass 3: SSR state (RENDER_DATA / _ROUTER_DATA)
  if (isDouyinPageEligible && captured.ssrState) {
    if (captured.ssrState.renderData) {
      scanDouyinSsrState(
        captured.ssrState.renderData,
        profile,
        sections,
        ephemeralMedia,
        state,
        requestedSections
      );
    }
    if (captured.ssrState.routerData) {
      scanDouyinSsrState(
        captured.ssrState.routerData,
        profile,
        sections,
        ephemeralMedia,
        state,
        requestedSections
      );
    }
  }

  // Pass 4: DOM fallback (strictly gated on matching target profile page)
  if (isDouyinPageEligible) {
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
        "dy_dom",
        "douyin",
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

  // Finalize section statuses
  const bodySample = captured.domSnapshot?.bodyTextSample || "";
  const isPrivateHint =
    Boolean(captured.domSnapshot?.isPrivateHint) ||
    DOUYIN_PRIVACY_TEXT_RE.test(bodySample);

  const labelMap: Record<SocialSectionKey, string> = {
    posts: "作品",
    recommends: "推荐",
    likes: "喜欢",
    favorites: "收藏",
  };

  for (const key of ["posts", "recommends", "likes", "favorites"] as const) {
    const sec = sections[key];
    if (!requestedSections[key]) {
      sec.status = "skipped";
      sec.statusMessage = "未勾选采集";
      continue;
    }
    if (sec.items.length > 0) {
      sec.status = "collected";
      sec.statusMessage = `已采集 ${sec.items.length} 条${labelMap[key]}`;
    } else if (captured.signals.hasLoginWall && key === "posts") {
      sec.status = "login_required";
      sec.statusMessage = "需要登录后查看完整主页";
    } else if (key !== "posts" && isPrivateHint) {
      sec.status = "private";
      sec.statusMessage = `对方未公开「${labelMap[key]}」列表`;
    } else if (sawEmptySection.has(key)) {
      sec.status = "empty";
      sec.statusMessage = `未采集到公开${labelMap[key]}内容`;
    } else if (key === "posts" && isPrivateHint) {
      sec.status = "private";
      sec.statusMessage = "对方已设置隐私保护";
    } else {
      sec.status = "empty";
      sec.statusMessage = `当前页未捕获到${labelMap[key]}数据`;
    }
  }

  const isForbiddenResolvedPage =
    !isSelfMode &&
    Boolean(captured.pageUrl) &&
    (isCapturedSelfPath ||
      (!allowExplicitSelfTarget &&
        Boolean(state.selfSecUid) &&
        pageSecUid === state.selfSecUid));

  return {
    collection: {
      platform: "douyin",
      inputUrl: options?.inputUrl || targetUrl,
      resolvedUrl: isForbiddenResolvedPage ? targetUrl : captured.pageUrl || targetUrl,
      collectedAt: Date.now(),
      profile,
      sections: finalizeSections(sections, "douyin", maxItems),
    },
    ephemeralMedia,
  };
}
