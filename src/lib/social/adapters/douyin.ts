import type {
  SocialCollectOwnerType,
  SocialItemMediaType,
  SocialSectionItem,
  SocialSectionKey,
} from "@/types/domain";
import { detectSinglePostHint, isAllowedPlatformUrl } from "../url-client";
import {
  appendSectionItems,
  buildCollectionFromStore,
  CollectAbortedError,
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
  SafeJsonRequestMeta,
  SocialAdapterContext,
  SocialPlatformAdapter,
  SocialWaitForUserResult,
} from "./types";

const MAX_WAIT_ROUNDS = 10;

interface DouyinJobState {
  ownerType: SocialCollectOwnerType;
  initialResolvedUrl: string;
  initialTargetSecUid: string | null;
  targetSecUid: string | null;
  targetUid: string | null;
  targetProfileUrl: string;
  selfSecUid: string | null;
  selfUid: string | null;
  profileSourceSecUid: string | null;
  itemSourceProvenance: Record<SocialSectionKey, Map<string, Set<string>>>;
  warnedSelfMismatch: boolean;
  activeCollectingSection: SocialSectionKey | null;
  flushPendingResponses: ((timeoutMs?: number) => Promise<void>) | null;
  recommendDiagnostics: string[];
}

const jobStates = new WeakMap<SocialAdapterContext, DouyinJobState>();

const DOUYIN_SECTION_LABELS: Record<SocialSectionKey, string> = {
  posts: "作品",
  recommends: "推荐",
  likes: "喜欢",
  favorites: "收藏",
};

const DOUYIN_RECOMMEND_API_PATHS = [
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

const DOUYIN_EXCLUDED_RECOMMEND_PATH_REGEXES = [
  /\/user\/recommend\/?$/i,
  /\/familiar\/feed\/?$/i,
  /\/web\/feed\/?$/i,
];

const DOUYIN_EXCLUDED_RECOMMEND_PATHS = [
  "/aweme/post",
  "/aweme/favorite",
  "/aweme/listcollection",
  "/user/profile",
  "/tab/feed",
  "/channel/feed",
  "/follow/feed",
  "/module/feed",
  "/aweme/related",
  "/comment/",
  "/im/",
  "/mix/",
  "/locate/post",
  "/search/",
  "/live/",
  "/follow/",
  "/fans/",
  "/history/",
  "/record/",
  "/watch_history",
  "/notice/",
  "/message/",
  "/shop/",
  "/ecom/",
  "/product/",
  "/music/",
  "/challenge/",
  "/hotspot/",
  "/collection/",
  "/digg/",
  "/at/",
];

const DOUYIN_PHASE_AWARE_PATH_RE =
  /\/(?:aweme|social|familiar|repost|recommend)\/v\d+\/web\/|\/web\/api\/v\d+\//i;

const SAFE_PARAM_KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_.-]{0,39}$/;

const SEC_UID_PARAM_KEYS = new Set([
  "sec_user_id",
  "secUserId",
  "sec_uid",
  "secUid",
  "to_sec_uid",
  "toSecUid",
  "target_sec_uid",
  "targetSecUid",
  "target_sec_user_id",
  "targetSecUserId",
  "owner_sec_uid",
  "ownerSecUid",
  "sec_target_uid",
  "secTargetUid",
]);

const UID_PARAM_KEYS = new Set([
  "user_id",
  "userId",
  "uid",
  "to_user_id",
  "toUserId",
  "target_user_id",
  "targetUserId",
  "owner_uid",
  "ownerUid",
]);

const TO_USER_ID_PARAM_KEYS = new Set(["to_user_id", "toUserId"]);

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

const DOUYIN_AWEME_PLACEHOLDER_TEXTS = new Set([
  "（无文案视频）",
  "（无文案图文）",
]);

export const LOCK_CLASS_RE =
  /(?:^|[\s_-])(?:lock(?:ed|icon)?|private)(?:$|[\s_-])/i;

const DOUYIN_PRIVACY_TEXT_RE =
  /设为私密|已设为私密|暂不公开|隐私保护|内容不可见|私密账号|对方已设置隐私|暂不可见|仅自己可见|由于该用户隐私设置|列表不可见|已隐藏|未公开|隐私设置|无法查看|暂无权限/;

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

function getJobState(ctx: SocialAdapterContext): DouyinJobState {
  let state = jobStates.get(ctx);
  if (!state) {
    const initialSecUid = extractDouyinSecUidFromUrl(ctx.resolvedUrl);
    state = {
      ownerType: ctx.ownerType,
      initialResolvedUrl: ctx.resolvedUrl,
      initialTargetSecUid: initialSecUid,
      targetSecUid: initialSecUid,
      targetUid: null,
      targetProfileUrl: ctx.resolvedUrl,
      selfSecUid: null,
      selfUid: null,
      profileSourceSecUid: null,
      itemSourceProvenance: {
        posts: new Map(),
        recommends: new Map(),
        likes: new Map(),
        favorites: new Map(),
      },
      warnedSelfMismatch: false,
      activeCollectingSection: null,
      flushPendingResponses: null,
      recommendDiagnostics: [],
    };
    jobStates.set(ctx, state);
  }
  return state;
}

function isExplicitSelfAllowed(jobState: DouyinJobState): boolean {
  if (isOnSelfModeProfile(jobState)) return true;
  return Boolean(
    jobState.initialTargetSecUid &&
      jobState.selfSecUid &&
      jobState.initialTargetSecUid === jobState.selfSecUid
  );
}

function getBlockedSelfSecUid(jobState: DouyinJobState): string | null {
  if (isExplicitSelfAllowed(jobState)) return null;
  return jobState.selfSecUid;
}

function recordItemProvenance(
  jobState: DouyinJobState,
  key: SocialSectionKey,
  items: SocialSectionItem[],
  sourceTags: string[],
  presentIds: Set<string>
): void {
  const cleanTags = sourceTags.filter(Boolean);
  if (cleanTags.length === 0 || items.length === 0) return;
  const secTags = cleanTags.filter((t) => t.startsWith("sec:"));
  const effectiveTags =
    secTags.length > 0 ? secTags : cleanTags.filter((t) => t.startsWith("uid:"));
  const tagsToAdd = effectiveTags.length > 0 ? effectiveTags : cleanTags;
  const provMap = jobState.itemSourceProvenance[key];
  for (const item of items) {
    if (!item.id || !presentIds.has(item.id)) continue;
    let set = provMap.get(item.id);
    if (!set) {
      set = new Set<string>();
      provMap.set(item.id, set);
    }
    for (const tag of tagsToAdd) {
      set.add(tag);
    }
  }
}

function isOnSelfModeProfile(jobState: DouyinJobState): boolean {
  if (jobState.ownerType !== "self") return false;
  if (!jobState.targetSecUid) return true;
  if (jobState.selfSecUid && jobState.targetSecUid === jobState.selfSecUid) {
    return true;
  }
  return false;
}

export function syncTargetProfileUrl(
  ctx: SocialAdapterContext,
  candidateUrl: string
): void {
  const state = getJobState(ctx);
  if (!isAllowedPlatformUrl(candidateUrl, "douyin")) return;
  if (/\/user\/self(?:\/|\?|#|$)/i.test(candidateUrl)) {
    if (isOnSelfModeProfile(state)) {
      state.targetProfileUrl = candidateUrl;
      ctx.resolvedUrl = candidateUrl;
    }
    return;
  }
  const secUid = extractDouyinSecUidFromUrl(candidateUrl);
  if (secUid) {
    if (state.targetSecUid) {
      // Once locked, never allow a different secUid to overwrite it
      if (secUid !== state.targetSecUid) {
        return;
      }
      state.targetProfileUrl = candidateUrl;
      ctx.resolvedUrl = candidateUrl;
      if (state.selfSecUid) {
        ctx.onSelfProfileDetected?.({
          selfSecUid: state.selfSecUid,
          allowExplicitSelf: isExplicitSelfAllowed(state),
        });
      }
      return;
    }
    // Not locked yet: refuse to lock onto selfSecUid in contact mode unless explicitly pasted
    if (
      state.ownerType !== "self" &&
      !isExplicitSelfAllowed(state) &&
      state.selfSecUid &&
      secUid === state.selfSecUid
    ) {
      return;
    }
    state.targetSecUid = secUid;
    state.targetProfileUrl = candidateUrl;
    ctx.resolvedUrl = candidateUrl;
    if (state.selfSecUid) {
      ctx.onSelfProfileDetected?.({
        selfSecUid: state.selfSecUid,
        allowExplicitSelf: isExplicitSelfAllowed(state),
      });
    }
  } else if (!state.targetProfileUrl) {
    state.targetProfileUrl = candidateUrl;
  }
}

export function extractDouyinSecUidFromUrl(urlStr: string): string | null {
  if (!urlStr || typeof urlStr !== "string") return null;
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    return null;
  }

  const querySecUid = (
    url.searchParams.get("sec_uid") ||
    url.searchParams.get("sec_user_id") ||
    ""
  ).trim();

  const pathMatch = url.pathname.match(/\/(?:share\/)?user\/([^/?#]+)/i);
  if (pathMatch?.[1]) {
    let seg = pathMatch[1];
    try {
      seg = decodeURIComponent(seg);
    } catch {
      // Keep raw segment
    }
    seg = seg.trim();
    if (
      /^\d+$/.test(seg) &&
      querySecUid &&
      querySecUid.toLowerCase() !== "self" &&
      !/^\d+$/.test(querySecUid)
    ) {
      return querySecUid;
    }
    if (!seg || seg.toLowerCase() === "self") {
      return querySecUid && querySecUid.toLowerCase() !== "self"
        ? querySecUid
        : null;
    }
    return seg;
  }

  if (!querySecUid || querySecUid.toLowerCase() === "self") {
    return null;
  }
  return querySecUid;
}

export function isTargetDouyinPage(
  pageUrl: string,
  targetSecUid: string | null,
  selfSecUid?: string | null,
  ownerType: SocialCollectOwnerType = "contact",
  allowExplicitSelfTarget = false
): boolean {
  if (!pageUrl) return false;
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return false;
  }

  if (/^\/user\/self(?:\/|$)/i.test(url.pathname)) {
    if (ownerType === "self") {
      return !targetSecUid || (Boolean(selfSecUid) && targetSecUid === selfSecUid);
    }
    return false;
  }
  if (!/^\/user\/[^/]+/i.test(url.pathname)) return false;

  const pageSecUid = extractDouyinSecUidFromUrl(pageUrl);
  if (!pageSecUid) return false;

  if (
    ownerType !== "self" &&
    !allowExplicitSelfTarget &&
    selfSecUid &&
    pageSecUid === selfSecUid
  ) {
    return false;
  }

  if (targetSecUid && pageSecUid !== targetSecUid) {
    return false;
  }
  return true;
}

export interface TargetDouyinApiOptions {
  postData?: string | null;
  targetUid?: string | null;
  selfUid?: string | null;
  allowExplicitSelfTarget?: boolean;
}

export interface ExtractedDouyinIdentityParams {
  secUids: string[];
  uids: string[];
  paramKeys: string[];
  hasEmptySecUidParam: boolean;
  hasEmptyPrimarySecUserId: boolean;
}

export function sanitizeDouyinPathnameForLog(urlStr: string): string {
  const pathname = getSafePathname(urlStr);
  return pathname
    .split("/")
    .map((seg) => {
      if (!seg) return seg;
      if (seg.includes("MS4w") || /\d{6,}/.test(seg)) return "<redacted>";
      if (
        seg.length >= 20 &&
        /[A-Za-z]/.test(seg) &&
        /[\d_-]/.test(seg)
      ) {
        return "<redacted>";
      }
      return seg;
    })
    .join("/");
}

function recordRecommendDiagnostic(
  jobState: DouyinJobState,
  method: string,
  url: string,
  paramKeys: string[],
  reason: string
): void {
  if (jobState.recommendDiagnostics.length >= 5) return;
  const safePath = sanitizeDouyinPathnameForLog(url);
  const safeKeys = paramKeys
    .filter((k) => SAFE_PARAM_KEY_RE.test(k))
    .slice(0, 12);
  const line = `${method.toUpperCase()} ${safePath} keys=[${safeKeys.join(",")}] reason=${reason}`;
  if (!jobState.recommendDiagnostics.includes(line)) {
    jobState.recommendDiagnostics.push(line);
  }
}

export function isDouyinRecommendCandidatePath(urlStr: string): {
  eligible: boolean;
  kind: "explicit" | "phase_aware" | "none";
  reason?: string;
} {
  if (!isAllowedPlatformUrl(urlStr, "douyin")) {
    return { eligible: false, kind: "none", reason: "disallowed_host" };
  }
  const pathname = getSafePathname(urlStr).toLowerCase();
  for (const re of DOUYIN_EXCLUDED_RECOMMEND_PATH_REGEXES) {
    if (re.test(pathname)) {
      return { eligible: false, kind: "none", reason: "excluded_path" };
    }
  }
  if (DOUYIN_EXCLUDED_RECOMMEND_PATHS.some((p) => pathname.includes(p))) {
    return { eligible: false, kind: "none", reason: "excluded_path" };
  }
  if (DOUYIN_RECOMMEND_API_PATHS.some((p) => pathname.includes(p))) {
    return { eligible: true, kind: "explicit" };
  }
  if (DOUYIN_PHASE_AWARE_PATH_RE.test(pathname)) {
    return { eligible: true, kind: "phase_aware" };
  }
  return { eligible: false, kind: "none", reason: "non_matching_path" };
}

export function extractDouyinIdentityParams(
  reqUrl: string,
  postData?: string | null
): ExtractedDouyinIdentityParams {
  const secUidSet = new Set<string>();
  const uidSet = new Set<string>();
  const paramKeySet = new Set<string>();
  let hasEmptySecUidParam = false;
  let hasEmptyPrimarySecUserId = false;

  const recordEntry = (key: string, value: unknown) => {
    if (SAFE_PARAM_KEY_RE.test(key)) {
      paramKeySet.add(key);
    }

    if (TO_USER_ID_PARAM_KEYS.has(key)) {
      if (typeof value === "string") {
        const s = value.trim();
        if (!s) return;
        if (/^\d{5,}$/.test(s)) {
          uidSet.add(s);
        } else if (!/^\d+$/.test(s)) {
          secUidSet.add(s);
        }
      } else if (typeof value === "number") {
        const numUid = extractStrictNumericUid(value);
        if (numUid) uidSet.add(numUid);
      }
      return;
    }

    if (SEC_UID_PARAM_KEYS.has(key)) {
      if (isEmptyIdValue(value)) {
        hasEmptySecUidParam = true;
        if (PRIMARY_SEC_UID_PARAM_KEYS.has(key)) {
          hasEmptyPrimarySecUserId = true;
        }
        return;
      }
      if (typeof value === "string") {
        const s = value.trim();
        if (s) secUidSet.add(s);
      }
      return;
    }

    if (UID_PARAM_KEYS.has(key)) {
      const numUid = extractStrictNumericUid(value);
      if (numUid) uidSet.add(numUid);
    }
  };

  try {
    const url = new URL(reqUrl);
    let urlEntriesScanned = 0;
    for (const [key, value] of url.searchParams.entries()) {
      if (urlEntriesScanned >= 100) break;
      urlEntriesScanned++;
      recordEntry(key, value);
    }
  } catch {
    // Ignore malformed URL here; callers validate URL separately
  }

  if (typeof postData === "string" && postData.trim()) {
    const trimmed = postData.trim();
    let parsedJson = false;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        parsedJson = true;
        let visitedKeys = 0;
        const walk = (node: unknown, depth: number) => {
          if (depth > 2 || visitedKeys >= 100 || !node || typeof node !== "object") {
            return;
          }
          if (Array.isArray(node)) {
            if (depth >= 2) return;
            for (const item of node) {
              if (visitedKeys >= 100) break;
              walk(item, depth + 1);
            }
            return;
          }
          for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
            if (visitedKeys >= 100) break;
            visitedKeys++;
            recordEntry(key, value);
            if (depth < 2 && value && typeof value === "object") {
              walk(value, depth + 1);
            }
          }
        };
        walk(parsed, 0);
      } catch {
        parsedJson = false;
      }
    }

    if (!parsedJson && trimmed.includes("=")) {
      try {
        const params = new URLSearchParams(trimmed);
        let bodyEntriesScanned = 0;
        for (const [key, value] of params.entries()) {
          if (bodyEntriesScanned >= 100) break;
          bodyEntriesScanned++;
          recordEntry(key, value);
        }
      } catch {
        // Ignore unparseable body
      }
    }
  }

  return {
    secUids: Array.from(secUidSet),
    uids: Array.from(uidSet),
    paramKeys: Array.from(paramKeySet),
    hasEmptySecUidParam,
    hasEmptyPrimarySecUserId,
  };
}

export function isTargetDouyinApiResponse(
  reqUrl: string,
  targetSecUid: string | null,
  selfSecUid: string | null,
  currentPageUrl: string,
  requireExplicitSecUid: boolean,
  ownerType: SocialCollectOwnerType = "contact",
  allowSelfNoSecUid = false,
  options?: TargetDouyinApiOptions
): boolean {
  const isSelfModeTarget =
    ownerType === "self" &&
    (!targetSecUid || (Boolean(selfSecUid) && targetSecUid === selfSecUid));

  let url: URL;
  try {
    url = new URL(reqUrl);
  } catch {
    return false;
  }

  const { secUids, uids, hasEmptySecUidParam, hasEmptyPrimarySecUserId } =
    extractDouyinIdentityParams(url.href, options?.postData);

  if (isSelfModeTarget) {
    if (!isTargetDouyinPage(currentPageUrl, targetSecUid, selfSecUid, ownerType)) {
      return false;
    }
    const effectiveTargetSecUid =
      targetSecUid || extractDouyinSecUidFromUrl(currentPageUrl) || selfSecUid;
    if (secUids.length > 0) {
      const allValidSec = secUids.every((s) => {
        if (s.toLowerCase() === "self") return true;
        return Boolean(effectiveTargetSecUid) && s === effectiveTargetSecUid;
      });
      if (!allValidSec) return false;
    }
    if (uids.length > 0) {
      const effectiveSelfUid = options?.targetUid || options?.selfUid || null;
      if (effectiveSelfUid) {
        if (!uids.every((u) => u === effectiveSelfUid)) {
          return false;
        }
      } else if (secUids.length === 0) {
        return allowSelfNoSecUid || !requireExplicitSecUid;
      }
    }
    if (secUids.length === 0 && uids.length === 0) {
      return allowSelfNoSecUid || !requireExplicitSecUid;
    }
    return true;
  }

  const isSelfPage = /\/user\/self(?:\/|\?|#|$)/i.test(currentPageUrl || "");
  const allowSelfTarget = Boolean(options?.allowExplicitSelfTarget);

  // Contact mode (or self mode explicitly targeting a pasted secUid !== selfSecUid):
  // Keep 100% strict anti-cross-account isolation.
  if (isSelfPage) {
    return false;
  }

  if (hasEmptyPrimarySecUserId) {
    return false;
  }

  if (hasEmptySecUidParam && secUids.length === 0) {
    return false;
  }

  let effectiveTargetSecUid =
    targetSecUid || extractDouyinSecUidFromUrl(currentPageUrl);
  if (!allowSelfTarget && selfSecUid && effectiveTargetSecUid === selfSecUid) {
    return false;
  }
  if (!effectiveTargetSecUid) {
    return false;
  }

  if (secUids.some((s) => s.toLowerCase() === "self")) {
    return false;
  }

  if (!allowSelfTarget && selfSecUid && secUids.some((s) => s === selfSecUid)) {
    return false;
  }

  if (!allowSelfTarget && options?.selfUid && uids.some((u) => u === options.selfUid)) {
    return false;
  }

  if (secUids.some((s) => s !== effectiveTargetSecUid)) {
    return false;
  }

  if (uids.length > 0) {
    if (options?.targetUid) {
      if (uids.some((u) => u !== options.targetUid)) {
        return false;
      }
    } else if (secUids.length === 0) {
      return false;
    }
  }

  if (requireExplicitSecUid) {
    return secUids.length > 0 || (uids.length > 0 && Boolean(options?.targetUid));
  }

  if (secUids.length > 0 || (uids.length > 0 && Boolean(options?.targetUid))) {
    return true;
  }

  return isTargetDouyinPage(
    currentPageUrl,
    effectiveTargetSecUid,
    selfSecUid,
    "contact",
    allowSelfTarget
  );
}

function getSafePathname(urlStr: string): string {
  try {
    return new URL(urlStr).pathname;
  } catch {
    return urlStr.split("?")[0].split("#")[0];
  }
}

export interface ParseDouyinAwemeAuthorFilter {
  targetSecUid?: string | null;
  selfSecUid?: string | null;
  allowSelf?: boolean;
}

function normalizeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return undefined;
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
  // Prefer jpeg/webp/png over generic URLs
  const jpegOrWebp = nonHeic.filter((u) => /\.(?:jpe?g|webp|png)(?:\?|$|#)/i.test(u));
  return jpegOrWebp.length > 0 ? [...jpegOrWebp, ...nonHeic.filter((u) => !jpegOrWebp.includes(u))] : nonHeic;
}

function extractDouyinVideoUrls(videoObj: Record<string, unknown>): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const pushUrl = (raw: unknown) => {
    const u = normalizeHttpUrl(raw);
    if (!u || seen.has(u)) return;
    seen.add(u);
    candidates.push(u);
  };

  if (Array.isArray(videoObj.bit_rate)) {
    const sorted = [...videoObj.bit_rate]
      .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === "object"))
      .sort((a, b) => {
        const aH264 = a.is_h265 === 0 ? 0 : 1;
        const bH264 = b.is_h265 === 0 ? 0 : 1;
        if (aH264 !== bH264) return aH264 - bH264;
        const aAddr = a.play_addr && typeof a.play_addr === "object" ? (a.play_addr as Record<string, unknown>) : null;
        const bAddr = b.play_addr && typeof b.play_addr === "object" ? (b.play_addr as Record<string, unknown>) : null;
        const aW = typeof aAddr?.width === "number" ? aAddr.width : 0;
        const bW = typeof bAddr?.width === "number" ? bAddr.width : 0;
        // Prefer moderate resolution (~540..1080) to stay within 20MB cap
        const aDist = aW > 0 ? Math.abs(aW - 720) : 9999;
        const bDist = bW > 0 ? Math.abs(bW - 720) : 9999;
        if (aDist !== bDist) return aDist - bDist;
        const aSize = typeof aAddr?.data_size === "number" ? aAddr.data_size : Number.MAX_SAFE_INTEGER;
        const bSize = typeof bAddr?.data_size === "number" ? bAddr.data_size : Number.MAX_SAFE_INTEGER;
        return aSize - bSize;
      });
    for (const br of sorted) {
      const addr = br.play_addr && typeof br.play_addr === "object" ? (br.play_addr as Record<string, unknown>) : null;
      if (addr && Array.isArray(addr.url_list)) {
        for (const u of addr.url_list) pushUrl(u);
      }
    }
  }

  for (const field of ["play_addr", "play_addr_h264", "download_addr"]) {
    const addr = videoObj[field] && typeof videoObj[field] === "object" ? (videoObj[field] as Record<string, unknown>) : null;
    if (addr && Array.isArray(addr.url_list)) {
      for (const u of addr.url_list) pushUrl(u);
    }
  }

  return candidates.slice(0, 6);
}

function extractDouyinItemMedia(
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
      const imgObj = img as Record<string, unknown>;
      const picked = pickPreferredImageUrls(imgObj.url_list);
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
    const videoUrls = extractDouyinVideoUrls(videoObj);
    const rawDuration =
      typeof videoObj.duration === "number" && Number.isFinite(videoObj.duration) && videoObj.duration > 0
        ? videoObj.duration
        : typeof e.duration === "number" && Number.isFinite(e.duration) && e.duration > 0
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
      ...(videoUrls.length > 0 ? { videoUrls } : {}),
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

const AWEME_DEDICATED_LIST_KEYS = [
  "aweme_list",
  "recommend_list",
  "recommend_item_list",
  "repost_list",
  "forward_list",
  "familiar_list",
  "item_list",
  "feed_list",
] as const;

const AWEME_FALLBACK_LIST_KEYS = ["cards", "items", "list"] as const;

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

export function parseDouyinAwemeList(
  raw: unknown,
  authorFilter?: ParseDouyinAwemeAuthorFilter,
  ephemeralOut?: Map<string, EphemeralItemMedia>
): {
  items: SocialSectionItem[];
  isEmptyList: boolean;
  hasMore: boolean | null;
} {
  if (!raw || typeof raw !== "object") {
    return { items: [], isEmptyList: false, hasMore: null };
  }
  const obj = raw as Record<string, unknown>;
  const dataObj =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : null;
  const extraDataObj =
    obj.extra_data && typeof obj.extra_data === "object"
      ? (obj.extra_data as Record<string, unknown>)
      : null;

  const rawHasMore = obj.has_more ?? dataObj?.has_more ?? extraDataObj?.has_more;
  const hasMore =
    rawHasMore === 0 || rawHasMore === false || rawHasMore === "0"
      ? false
      : rawHasMore === 1 || rawHasMore === true || rawHasMore === "1"
        ? true
        : null;

  const containers: Array<Record<string, unknown>> = [obj];
  if (dataObj) containers.push(dataObj);
  if (extraDataObj) containers.push(extraDataObj);

  let list: unknown[] | null = null;
  let foundEmptyList = false;
  for (const key of AWEME_DEDICATED_LIST_KEYS) {
    for (const container of containers) {
      const val = container[key];
      if (Array.isArray(val)) {
        if (val.length > 0) {
          list = val;
          break;
        }
        foundEmptyList = true;
      }
    }
    if (list) break;
  }
  if (!list) {
    for (const key of AWEME_FALLBACK_LIST_KEYS) {
      for (const container of containers) {
        const val = container[key];
        if (Array.isArray(val)) {
          if (val.length > 0) {
            list = val;
            break;
          }
          foundEmptyList = true;
        }
      }
      if (list) break;
    }
  }

  if (!list) return { items: [], isEmptyList: foundEmptyList, hasMore };

  const items: SocialSectionItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const rawEntry = entry as Record<string, unknown>;
    let e: Record<string, unknown> = rawEntry;
    for (const unwrapKey of AWEME_UNWRAP_KEYS) {
      const candidate = rawEntry[unwrapKey];
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        const candidateObj = candidate as Record<string, unknown>;
        const candidateId = String(
          candidateObj.aweme_id ?? candidateObj.item_id ?? ""
        ).trim();
        if (/^\d{6,}$/.test(candidateId)) {
          e = candidateObj;
          break;
        }
      }
    }

    const awemeId = String(e.aweme_id ?? e.item_id ?? "").trim();
    if (!/^\d{6,}$/.test(awemeId)) continue;

    const hasVideoObj = Boolean(e.video && typeof e.video === "object");
    const hasImagesArr = Array.isArray(e.images) && e.images.length > 0;
    const hasAwemeType = typeof e.aweme_type === "number";
    const statsObj =
      e.statistics && typeof e.statistics === "object"
        ? (e.statistics as Record<string, unknown>)
        : null;
    const hasAwemeStats = Boolean(
      statsObj &&
        ("digg_count" in statsObj ||
          "comment_count" in statsObj ||
          "share_count" in statsObj ||
          "collect_count" in statsObj)
    );
    if (!hasVideoObj && !hasImagesArr && !hasAwemeType && !hasAwemeStats) {
      continue;
    }

    if (authorFilter) {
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
        if (
          authorFilter.targetSecUid &&
          authorSecUid !== authorFilter.targetSecUid
        ) {
          continue;
        }
      }
    }

    const desc = normalizeText(e.desc || e.preview_title || "");
    const stats = statsObj ?? {};
    const likesCount = parseCountNumber(stats.digg_count);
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
    const ephemeralMedia = extractDouyinItemMedia(e, likesCount);
    if (ephemeralMedia.mediaType !== "text" && ephemeralOut) {
      const existing = ephemeralOut.get(itemId);
      if (
        !existing ||
        (!existing.coverUrl && ephemeralMedia.coverUrl) ||
        (!existing.videoUrls?.length && ephemeralMedia.videoUrls?.length) ||
        (!existing.imageUrls?.length && ephemeralMedia.imageUrls?.length)
      ) {
        ephemeralOut.set(itemId, ephemeralMedia);
      }
    }

    const isImageNote =
      e.aweme_type === 68 ||
      ephemeralMedia.mediaType === "image" ||
      ephemeralMedia.mediaType === "image_set";
    const fallbackText = isImageNote ? "（无文案图文）" : "（无文案视频）";
    const contentUrl = isImageNote
      ? `https://www.douyin.com/note/${encodeURIComponent(awemeId)}`
      : `https://www.douyin.com/video/${encodeURIComponent(awemeId)}`;

    items.push({
      id: itemId,
      text: desc || fallbackText,
      publishedAt: formatTimestamp(e.create_time ?? rawEntry.create_time),
      likesText: formatCountText(stats.digg_count),
      tags: tags.filter(Boolean).slice(0, 8),
      url: contentUrl,
      media: createInitialItemMediaMeta({
        mediaType: ephemeralMedia.mediaType,
        imageCount: ephemeralMedia.imageCount,
        durationSec: ephemeralMedia.durationSec,
        isPinned: ephemeralMedia.isPinned,
      }),
    });
  }

  return { items, isEmptyList: list.length === 0, hasMore };
}

function parseDouyinProfile(
  raw: unknown,
  ctx: SocialAdapterContext,
  jobState: DouyinJobState,
  pageUrlOverride?: string
): void {
  if (!raw || typeof raw !== "object") return;
  const obj = raw as Record<string, unknown>;
  const user =
    obj.user && typeof obj.user === "object"
      ? (obj.user as Record<string, unknown>)
      : null;
  if (!user) return;

  const secUid = user.sec_uid ? String(user.sec_uid).trim() : "";
  if (!isOnSelfModeProfile(jobState) && !secUid) {
    return;
  }
  if (secUid && secUid.toLowerCase() === "self") {
    return;
  }
  const allowSelfTarget = isExplicitSelfAllowed(jobState);
  const effectivePageUrl = pageUrlOverride ?? ctx.page.url();
  const derivedSecUid = extractDouyinSecUidFromUrl(effectivePageUrl);
  const effectiveTargetSecUid =
    jobState.targetSecUid ||
    (!allowSelfTarget && jobState.selfSecUid && derivedSecUid === jobState.selfSecUid
      ? null
      : derivedSecUid);
  if (
    secUid &&
    !isOnSelfModeProfile(jobState) &&
    !allowSelfTarget &&
    jobState.selfSecUid &&
    secUid === jobState.selfSecUid
  ) {
    return;
  }
  if (jobState.targetSecUid && secUid && secUid !== jobState.targetSecUid) {
    return;
  }
  if (effectiveTargetSecUid && secUid && secUid !== effectiveTargetSecUid) {
    return;
  }
  if (secUid && !jobState.targetSecUid) {
    if (
      isOnSelfModeProfile(jobState) ||
      allowSelfTarget ||
      !jobState.selfSecUid ||
      secUid !== jobState.selfSecUid
    ) {
      jobState.targetSecUid = secUid;
      if (
        effectivePageUrl &&
        isAllowedPlatformUrl(effectivePageUrl, "douyin") &&
        derivedSecUid === secUid
      ) {
        jobState.targetProfileUrl = effectivePageUrl;
        ctx.resolvedUrl = effectivePageUrl;
      }
      if (jobState.selfSecUid) {
        ctx.onSelfProfileDetected?.({
          selfSecUid: jobState.selfSecUid,
          allowExplicitSelf: isExplicitSelfAllowed(jobState),
        });
      }
    }
  }

  const allowSelfAfterLock = isExplicitSelfAllowed(jobState);

  // Strictly lock numeric targetUid once when secUid is non-empty and passed target checks
  if (secUid && !jobState.targetUid) {
    const candidateUid =
      extractStrictNumericUid(user.uid_str) ??
      extractStrictNumericUid(user.uid);
    if (
      candidateUid &&
      (isOnSelfModeProfile(jobState) ||
        allowSelfAfterLock ||
        !jobState.selfUid ||
        candidateUid !== jobState.selfUid)
    ) {
      jobState.targetUid = candidateUid;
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
  const gender =
    user.gender === 1 ? "男" : user.gender === 2 ? "女" : undefined;

  if (secUid) {
    jobState.profileSourceSecUid = secUid;
  }

  mergeProfileInfo(ctx.store.profile, {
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
}

async function extractDouyinProfileFromDom(ctx: SocialAdapterContext): Promise<void> {
  const jobState = getJobState(ctx);
  const currentUrl = ctx.page.url();
  if (
    !isTargetDouyinPage(
      currentUrl,
      jobState.targetSecUid,
      jobState.selfSecUid,
      jobState.ownerType,
      isExplicitSelfAllowed(jobState)
    )
  ) {
    return;
  }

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
      const nickname = pick(['[data-e2e="user-info"] h1', "main h1", "h1"]);
      const bio = pick([
        '[data-e2e="user-info"] [class*="desc"]',
        '[data-e2e="user-info-desc"]',
        '[class*="signature"]',
      ]);
      const ipMatch = (document.body?.innerText || "").match(/IP属地[:：]\s*([^\s\n]+)/);
      const handleMatch = (document.body?.innerText || "").match(/抖音号[:：]\s*([A-Za-z0-9._-]+)/);
      const statItems: Array<{ label: string; value: string }> = [];
      const bodyText = document.body?.innerText || "";
      for (const label of ["关注", "粉丝", "获赞", "作品", "喜欢"]) {
        const re = new RegExp(`${label}\\s*([0-9.]+[万wWkK]?)`);
        const m = bodyText.match(re);
        if (m?.[1]) statItems.push({ label, value: m[1] });
      }
      return {
        nickname,
        bio,
        ipLocation: ipMatch?.[1],
        handle: handleMatch?.[1],
        stats: statItems,
      };
    });
    const domSecUid = extractDouyinSecUidFromUrl(currentUrl) ?? jobState.targetSecUid;
    if (domSecUid && !jobState.profileSourceSecUid) {
      jobState.profileSourceSecUid = domSecUid;
    }
    mergeProfileInfo(ctx.store.profile, domProfile);
  } catch {
    // Ignore DOM read failure
  }
}

interface DouyinTabStateEntry {
  key: string;
  className: string;
  ariaSelected: string | null;
  dataState: string | null;
  dataActive: string | null;
}

interface DouyinTabSnapshot {
  showTab: string | null;
  tabs: DouyinTabStateEntry[];
  cardSignatures: string[];
  hasVisibleLoginModal: boolean;
}

function isTabEntryActive(tab: DouyinTabStateEntry): boolean {
  if (tab.ariaSelected === "true") return true;
  if (tab.dataActive === "true") return true;
  if (tab.dataState === "active") return true;
  if (/(?:^|[\s_-])(?:active|selected)(?:$|[\s_-])/i.test(tab.className)) {
    return true;
  }
  return false;
}

function verifyDouyinTabActivated(
  pre: DouyinTabSnapshot,
  post: DouyinTabSnapshot,
  targetKey: SocialSectionKey | undefined,
  signalUpdated: boolean
): boolean {
  if (signalUpdated) return true;

  if (post.showTab !== pre.showTab && post.showTab) {
    const lowered = post.showTab.toLowerCase();
    if (targetKey === "posts" ? lowered === "post" : lowered !== "post") {
      return true;
    }
  }

  if (targetKey) {
    const postTarget = post.tabs.find((t) => t.key === targetKey);
    const postPosts = post.tabs.find((t) => t.key === "posts");
    if (
      postTarget &&
      isTabEntryActive(postTarget) &&
      (targetKey === "posts" || !postPosts || !isTabEntryActive(postPosts))
    ) {
      return true;
    }

    if (targetKey !== "posts") {
      const preTarget = pre.tabs.find((t) => t.key === targetKey);
      const prePosts = pre.tabs.find((t) => t.key === "posts");
      if (
        preTarget &&
        postTarget &&
        prePosts &&
        postPosts &&
        preTarget.className !== postTarget.className &&
        prePosts.className !== postPosts.className
      ) {
        return true;
      }
    }
  }

  return false;
}

async function readDouyinTabSnapshot(
  page: SocialAdapterContext["page"],
  targetSecUid: string | null,
  allowSelfHref: boolean,
  blockedSelfSecUid: string | null = null
): Promise<DouyinTabSnapshot> {
  try {
    return await page.evaluate(
      ({ expectedSecUid, allowSelf, selfSecUidToBlock }) => {
        const EXCLUDED_SELECTOR =
          'header, nav, aside, [role="dialog"], [role="menu"], [class*="popover" i], [class*="dropdown" i], [class*="drawer" i], [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i], #douyin-header, [data-e2e="douyin-header"], [class*="top-header" i], [class*="global-header" i], [class*="site-header" i]';

        const keyMatchers: Array<{ key: string; re: RegExp }> = [
          { key: "posts", re: /^作品(?:\s*[\d,.]+[万wWkK]?\+?)?$/ },
          { key: "recommends", re: /^推荐(?:过)?(?:\s*[\d,.]+[万wWkK]?\+?)?$/ },
          { key: "likes", re: /^喜欢(?:\s*[\d,.]+[万wWkK]?\+?)?$/ },
          { key: "favorites", re: /^收藏(?:\s*[\d,.]+[万wWkK]?\+?)?$/ },
        ];

        const isVisibleEl = (el: Element): el is HTMLElement => {
          if (!(el instanceof HTMLElement)) return false;
          if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
          const style = window.getComputedStyle(el);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.opacity === "0"
          ) {
            return false;
          }
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        };

        const isExcludedAnchor = (el: HTMLElement): boolean => {
          const anchor =
            el.tagName.toLowerCase() === "a"
              ? (el as HTMLAnchorElement)
              : (el.closest("a[href]") as HTMLAnchorElement | null) ||
                (el.querySelector("a[href]") as HTMLAnchorElement | null);
          if (!anchor) return false;
          const rawHref = anchor.getAttribute("href") || anchor.href || "";
          if (!rawHref) return false;
          let u: URL;
          try {
            u = new URL(rawHref, window.location.href);
          } catch {
            return false;
          }
          const path = u.pathname.toLowerCase();
          if (path === "/" || path === "") return true;
          if (!allowSelf && path.startsWith("/user/self")) return true;
          if (path.startsWith("/discover") || path.startsWith("/recommend")) return true;
          const userMatch = u.pathname.match(/\/user\/([^/?#]+)/i);
          if (userMatch?.[1]) {
            let seg = userMatch[1];
            try {
              seg = decodeURIComponent(seg);
            } catch {
              // ignore
            }
            if (!allowSelf && seg.toLowerCase() === "self") return true;
            if (selfSecUidToBlock && seg === selfSecUidToBlock) return true;
            if (
              seg.toLowerCase() !== "self" &&
              expectedSecUid &&
              seg !== expectedSecUid
            ) {
              return true;
            }
          }
          return false;
        };

        let container: HTMLElement | null = null;
        for (const sel of [
          '[data-e2e="user-tab-list"]',
          '[data-e2e="user-detail"] [role="tablist"]',
        ]) {
          const node = document.querySelector(sel);
          if (node && isVisibleEl(node) && !node.closest(EXCLUDED_SELECTOR)) {
            container = node;
            break;
          }
        }

        if (!container) {
          const postsRe = /^作品(?:\s*[\d,.]+[万wWkK]?\+?)?$/;
          const tabKeywordRe =
            /^(作品|推荐(?:过)?|喜欢|收藏|动态|合集)(?:\s*[\d,.]+[万wWkK]?\+?)?$/;
          const allNodes = Array.from(
            document.querySelectorAll(
              '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], button, a, div, span'
            )
          ) as HTMLElement[];
          let anchorPostsEl: HTMLElement | null = null;
          for (const el of allNodes) {
            if (el.closest(EXCLUDED_SELECTOR)) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.width > 240 || rect.height > 90) continue;
            if (rect.top < 72 || rect.left < 160) continue;
            const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
            if (postsRe.test(txt)) {
              anchorPostsEl = el;
              break;
            }
          }
          if (anchorPostsEl) {
            let cur: HTMLElement | null = anchorPostsEl.parentElement;
            for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
              if (cur.closest(EXCLUDED_SELECTOR)) break;
              const rect = cur.getBoundingClientRect();
              if (
                rect.height > 0 &&
                rect.height < 120 &&
                rect.top >= 72 &&
                rect.left >= 160
              ) {
                const subItems = Array.from(
                  cur.querySelectorAll(
                    '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], button, a, div, span'
                  )
                ) as HTMLElement[];
                const matchedLabels = new Set<string>();
                for (const sub of subItems) {
                  const t = (sub.innerText || sub.textContent || "")
                    .replace(/\s+/g, " ")
                    .trim();
                  if (t && t.length <= 24 && tabKeywordRe.test(t)) {
                    const keyMatch = t.match(/^(作品|推荐|喜欢|收藏|动态|合集)/);
                    if (keyMatch?.[1]) matchedLabels.add(keyMatch[1]);
                  }
                }
                if (matchedLabels.size >= 2) {
                  container = cur;
                  break;
                }
              }
              cur = cur.parentElement;
            }
          }
        }

        const tabs: DouyinTabStateEntry[] = [];
        if (container) {
          const seenKeys = new Set<string>();
          const candidates = Array.from(
            container.querySelectorAll(
              '[role="tab"], [class*="tab-item" i], [class*="tabItem"], [class*="semi-tabs-tab"], button, a, li, div, span'
            )
          ) as HTMLElement[];
          const ordered = [
            ...candidates.filter((el) => {
              const tag = el.tagName.toLowerCase();
              const role = el.getAttribute("role");
              const cls = (el.className || "").toString().toLowerCase();
              return (
                role === "tab" ||
                tag === "button" ||
                tag === "a" ||
                tag === "li" ||
                cls.includes("tab-item") ||
                cls.includes("tabitem") ||
                cls.includes("semi-tabs-tab")
              );
            }),
            ...candidates,
          ];
          for (const el of ordered) {
            if (!isVisibleEl(el) || isExcludedAnchor(el)) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width > 300 || rect.height > 100) continue;
            const text = (el.innerText || el.textContent || "")
              .replace(/\s+/g, " ")
              .trim();
            if (!text || text.length > 24) continue;
            for (const m of keyMatchers) {
              if (!seenKeys.has(m.key) && m.re.test(text)) {
                seenKeys.add(m.key);
                const wrapper =
                  (el.closest(
                    '[role="tab"], button, li, [class*="tab-item" i], [class*="tabItem"], [class*="semi-tabs-tab"]'
                  ) as HTMLElement | null) || el;
                const target = container.contains(wrapper) ? wrapper : el;
                tabs.push({
                  key: m.key,
                  className: (target.getAttribute("class") || "").trim(),
                  ariaSelected:
                    target.getAttribute("aria-selected") ??
                    el.getAttribute("aria-selected"),
                  dataState:
                    target.getAttribute("data-state") ??
                    el.getAttribute("data-state"),
                  dataActive:
                    target.getAttribute("data-active") ??
                    el.getAttribute("data-active"),
                });
              }
            }
          }
        }

        const tabBottom = container ? container.getBoundingClientRect().bottom : 0;
        const cardSignatures: string[] = [];
        const seenSigs = new Set<string>();
        const links = Array.from(
          document.querySelectorAll(
            'a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"], a[href*="modal_id="]'
          )
        ) as HTMLAnchorElement[];
        for (const a of links) {
          if (a.closest(EXCLUDED_SELECTOR)) continue;
          if (!isVisibleEl(a)) continue;
          const rect = a.getBoundingClientRect();
          if (rect.left < 160) continue;
          if (tabBottom > 0 && rect.top < tabBottom - 4) continue;
          const href = a.href || a.getAttribute("href") || "";
          const idMatch = href.match(/\/(?:video|note|slides)\/(\d+)|[?&]modal_id=(\d+)/);
          const sig = idMatch?.[1] || idMatch?.[2] || href.split("?")[0];
          if (sig && !seenSigs.has(sig)) {
            seenSigs.add(sig);
            cardSignatures.push(sig);
            if (cardSignatures.length >= 20) break;
          }
        }

        let hasVisibleLoginModal = false;
        const loginRe = /扫码登录|请先登录|登录后查看更多|立即登录|手机验证码登录|账号登录/;
        const modalNodes = Array.from(
          document.querySelectorAll(
            '[role="dialog"], [class*="login" i][class*="modal" i], [id*="login" i], [class*="login-panel" i]'
          )
        );
        for (const m of modalNodes) {
          if (!isVisibleEl(m)) continue;
          const txt = (m.innerText || "").slice(0, 500);
          if (loginRe.test(txt)) {
            hasVisibleLoginModal = true;
            break;
          }
        }

        let showTab: string | null = null;
        try {
          showTab = new URL(window.location.href).searchParams.get("showTab");
        } catch {
          showTab = null;
        }

        return { showTab, tabs, cardSignatures, hasVisibleLoginModal };
      },
      {
        expectedSecUid: targetSecUid,
        allowSelf: allowSelfHref,
        selfSecUidToBlock: blockedSelfSecUid,
      }
    );
  } catch {
    return {
      showTab: null,
      tabs: [],
      cardSignatures: [],
      hasVisibleLoginModal: false,
    };
  }
}

async function detectActiveDouyinProfileTab(
  page: SocialAdapterContext["page"],
  targetSecUid: string | null,
  allowSelfHref: boolean,
  blockedSelfSecUid: string | null = null
): Promise<SocialSectionKey | null> {
  const snap = await readDouyinTabSnapshot(
    page,
    targetSecUid,
    allowSelfHref,
    blockedSelfSecUid
  );
  if (snap.showTab) {
    const st = snap.showTab.toLowerCase();
    if (st === "recommend" || st === "repost" || st === "forward") return "recommends";
    if (st === "like" || st === "favorite") return "likes";
    if (st === "collect" || st === "favorite_collection") return "favorites";
    if (st === "post") return "posts";
  }
  const activeTabs = snap.tabs.filter((t) => isTabEntryActive(t));
  if (activeTabs.length === 1) {
    const k = activeTabs[0].key;
    if (k === "posts" || k === "recommends" || k === "likes" || k === "favorites") {
      return k;
    }
  }
  return null;
}

async function inspectAndClickDouyinProfileTab(
  page: SocialAdapterContext["page"],
  patterns: RegExp[],
  targetSecUid: string | null,
  options?: {
    allowSelfHref?: boolean;
    selfSecUid?: string | null;
    signal?: AbortSignal;
    getSignalAt?: () => number;
    sectionKey?: SocialSectionKey;
  }
): Promise<{
  status: "clicked" | "locked" | "not_found";
  hasLockIcon: boolean;
  tabActivated: boolean;
  preClickCardSignatures: string[];
  loginModalAppeared: boolean;
}> {
  const allowSelfHref = Boolean(options?.allowSelfHref);
  const blockedSelfSecUid = options?.selfSecUid ?? null;
  const preSnapshot = await readDouyinTabSnapshot(
    page,
    targetSecUid,
    allowSelfHref,
    blockedSelfSecUid
  );
  const signalAtBefore = options?.getSignalAt?.() ?? 0;

  try {
    const prep = await page.evaluate(
      ({ patternSpecs, expectedSecUid, lockClassSpec, allowSelf, selfSecUidToBlock }) => {
        const regexes = patternSpecs.map((p) => new RegExp(p.source, p.flags));
        const lockClassRe = new RegExp(lockClassSpec.source, lockClassSpec.flags);
        const lockLabelRe =
          /(?:^|[\s_-])(?:lock(?:ed|icon)?|private)(?:$|[\s_-])|私密|锁/i;
        const EXCLUDED_SELECTOR =
          'header, nav, aside, [role="dialog"], [role="menu"], [class*="popover" i], [class*="dropdown" i], [class*="drawer" i], [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i], #douyin-header, [data-e2e="douyin-header"], [class*="top-header" i], [class*="global-header" i], [class*="site-header" i]';

        const isVisibleEl = (el: Element): el is HTMLElement => {
          if (!(el instanceof HTMLElement)) return false;
          if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
          const style = window.getComputedStyle(el);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.opacity === "0"
          ) {
            return false;
          }
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        };

        const isExcludedAnchorHref = (el: HTMLElement): boolean => {
          const anchor =
            el.tagName.toLowerCase() === "a"
              ? (el as HTMLAnchorElement)
              : (el.closest("a[href]") as HTMLAnchorElement | null) ||
                (el.querySelector("a[href]") as HTMLAnchorElement | null);
          if (!anchor) return false;
          const rawHref = anchor.getAttribute("href") || anchor.href || "";
          if (!rawHref) return false;
          let u: URL;
          try {
            u = new URL(rawHref, window.location.href);
          } catch {
            return false;
          }
          const path = u.pathname.toLowerCase();
          if (path === "/" || path === "") return true;
          if (!allowSelf && path.startsWith("/user/self")) return true;
          if (path.startsWith("/discover") || path.startsWith("/recommend")) return true;
          if (u.searchParams.has("recommend") || path === "/jingxuan" || path === "/hot") {
            return true;
          }
          const userMatch = u.pathname.match(/\/user\/([^/?#]+)/i);
          if (userMatch?.[1]) {
            let seg = userMatch[1];
            try {
              seg = decodeURIComponent(seg);
            } catch {
              // ignore
            }
            if (!allowSelf && seg.toLowerCase() === "self") return true;
            if (selfSecUidToBlock && seg === selfSecUidToBlock) return true;
            if (
              seg.toLowerCase() !== "self" &&
              expectedSecUid &&
              seg !== expectedSecUid
            ) {
              return true;
            }
          }
          return false;
        };

        const checkLockIcon = (el: HTMLElement, text: string): boolean => {
          if (/私密/.test(text)) return true;
          const nodes: Element[] = [el, ...Array.from(el.querySelectorAll("*"))];
          for (const node of nodes) {
            const cls = node.getAttribute("class") || "";
            const aria = node.getAttribute("aria-label") || "";
            const titleText =
              node.tagName.toLowerCase() === "svg"
                ? node.querySelector("title")?.textContent || ""
                : "";
            if (
              (cls && lockClassRe.test(cls)) ||
              (aria && lockLabelRe.test(aria)) ||
              (titleText && lockLabelRe.test(titleText))
            ) {
              return true;
            }
          }
          return false;
        };

        const isVisibleTabCandidate = (el: HTMLElement): boolean => {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return false;
          if (rect.width > 300 || rect.height > 100) return false;
          const style = window.getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") return false;
          return true;
        };

        const resetScrollForOcclusion = () => {
          window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
          for (const sel of ["#douyin-right-container", "main"]) {
            const el = document.querySelector(sel);
            if (el instanceof HTMLElement && el.scrollTop > 0) {
              el.scrollTop = 0;
            }
          }
        };

        // Step 1: Prefer explicit profile tablist containers
        const containers: HTMLElement[] = [];
        for (const sel of [
          '[data-e2e="user-tab-list"]',
          '[data-e2e="user-detail"] [role="tablist"]',
        ]) {
          const nodes = Array.from(document.querySelectorAll(sel)) as HTMLElement[];
          for (const n of nodes) {
            if (
              isVisibleEl(n) &&
              !n.closest(EXCLUDED_SELECTOR) &&
              !containers.includes(n)
            ) {
              containers.push(n);
            }
          }
        }

        // Step 2: Dynamically find the horizontal tab strip anchored by "作品"
        if (containers.length === 0) {
          const postsRe = /^作品(?:\s*[\d,.]+[万wWkK]?\+?)?$/;
          const tabKeywordRe =
            /^(作品|推荐(?:过)?|喜欢|收藏|动态|合集)(?:\s*[\d,.]+[万wWkK]?\+?)?$/;
          const allNodes = Array.from(
            document.querySelectorAll(
              '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], button, a, div, span'
            )
          ) as HTMLElement[];

          let anchorPostsEl: HTMLElement | null = null;
          for (const el of allNodes) {
            if (el.closest(EXCLUDED_SELECTOR)) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.width > 240 || rect.height > 90) continue;
            if (rect.top < 72 || rect.left < 160) continue;
            const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
            if (postsRe.test(txt)) {
              anchorPostsEl = el;
              break;
            }
          }

          if (anchorPostsEl) {
            let cur: HTMLElement | null = anchorPostsEl.parentElement;
            for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
              if (cur.closest(EXCLUDED_SELECTOR)) break;
              const rect = cur.getBoundingClientRect();
              if (rect.height > 0 && rect.height < 120 && rect.top >= 72 && rect.left >= 160) {
                const subItems = Array.from(
                  cur.querySelectorAll(
                    '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], button, a, div, span'
                  )
                ) as HTMLElement[];
                const matchedLabels = new Set<string>();
                for (const sub of subItems) {
                  const t = (sub.innerText || sub.textContent || "").replace(/\s+/g, " ").trim();
                  if (t && t.length <= 24 && tabKeywordRe.test(t)) {
                    const keyMatch = t.match(/^(作品|推荐|喜欢|收藏|动态|合集)/);
                    if (keyMatch?.[1]) matchedLabels.add(keyMatch[1]);
                  }
                }
                if (matchedLabels.size >= 2) {
                  containers.push(cur);
                  break;
                }
              }
              cur = cur.parentElement;
            }
          }
        }

        if (containers.length === 0) {
          return {
            status: "not_found" as const,
            hasLockIcon: false,
            x: 0,
            y: 0,
            isOccluded: true,
          };
        }

        // Step 3: Search ONLY inside the scoped profile tab bar container(s)
        for (const container of containers) {
          const candidates = Array.from(
            container.querySelectorAll(
              '[role="tab"], [class*="tab-item" i], [class*="tabItem"], [class*="semi-tabs-tab"], [class*="Tab"], button, a, li, div, span'
            )
          ) as HTMLElement[];

          // Prefer clickable tab item containers over inner plain spans
          const ordered = [
            ...candidates.filter((el) => {
              const tag = el.tagName.toLowerCase();
              const role = el.getAttribute("role");
              const cls = (el.className || "").toString().toLowerCase();
              return (
                role === "tab" ||
                tag === "button" ||
                tag === "a" ||
                tag === "li" ||
                cls.includes("tab-item") ||
                cls.includes("tabitem") ||
                cls.includes("semi-tabs-tab")
              );
            }),
            ...candidates,
          ];

          const seen = new Set<HTMLElement>();
          for (const el of ordered) {
            if (seen.has(el)) continue;
            seen.add(el);
            if (!isVisibleTabCandidate(el)) continue;
            if (isExcludedAnchorHref(el)) continue;

            const text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
            if (!text || text.length > 24) continue;
            if (!regexes.some((re) => re.test(text))) continue;

            const tabWrapper =
              (el.closest(
                '[role="tab"], button, li, [class*="tab-item" i], [class*="tabItem"], [class*="semi-tabs-tab"]'
              ) as HTMLElement | null) || el;
            const checkTarget = container.contains(tabWrapper) ? tabWrapper : el;
            if (checkLockIcon(checkTarget, text)) {
              return {
                status: "locked" as const,
                hasLockIcon: true,
                x: 0,
                y: 0,
                isOccluded: false,
              };
            }

            const clickTarget = checkTarget;
            const checkCoords = () => {
              clickTarget.scrollIntoView({ block: "center", inline: "nearest" });
              const rect = clickTarget.getBoundingClientRect();
              const cx = rect.left + rect.width / 2;
              const cy = rect.top + rect.height / 2;
              if (
                rect.width <= 0 ||
                rect.height <= 0 ||
                cx < 0 ||
                cy < 0 ||
                cx > window.innerWidth ||
                cy > window.innerHeight
              ) {
                return { x: 0, y: 0, occluded: true };
              }
              const hit = document.elementFromPoint(cx, cy);
              const unoccluded = Boolean(
                hit &&
                  (clickTarget.contains(hit) ||
                    hit.contains(clickTarget) ||
                    hit === clickTarget)
              );
              return { x: cx, y: cy, occluded: !unoccluded };
            };

            let probe = checkCoords();
            if (probe.occluded) {
              resetScrollForOcclusion();
              probe = checkCoords();
            }

            if (probe.occluded || probe.x <= 0 || probe.y <= 0) {
              clickTarget.click();
              return {
                status: "fallback_clicked" as const,
                hasLockIcon: false,
                x: probe.x,
                y: probe.y,
                isOccluded: true,
              };
            }

            return {
              status: "ready" as const,
              hasLockIcon: false,
              x: probe.x,
              y: probe.y,
              isOccluded: false,
            };
          }
        }

        return {
          status: "not_found" as const,
          hasLockIcon: false,
          x: 0,
          y: 0,
          isOccluded: true,
        };
      },
      {
        patternSpecs: patterns.map((r) => ({ source: r.source, flags: r.flags })),
        expectedSecUid: targetSecUid,
        lockClassSpec: {
          source: LOCK_CLASS_RE.source,
          flags: LOCK_CLASS_RE.flags,
        },
        allowSelf: allowSelfHref,
        selfSecUidToBlock: blockedSelfSecUid,
      }
    );

    if (prep.status === "locked") {
      return {
        status: "locked",
        hasLockIcon: true,
        tabActivated: false,
        preClickCardSignatures: preSnapshot.cardSignatures,
        loginModalAppeared: false,
      };
    }
    if (prep.status === "not_found") {
      return {
        status: "not_found",
        hasLockIcon: false,
        tabActivated: false,
        preClickCardSignatures: preSnapshot.cardSignatures,
        loginModalAppeared: false,
      };
    }

    if (prep.status === "ready") {
      try {
        await page.mouse.click(prep.x, prep.y);
      } catch {
        // Fall through to the guarded !activated retry path below
      }
    }

    const waitShort = async () => {
      if (options?.signal) {
        await sleepAbortable(350, options.signal);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    };

    await waitShort();
    let postSnapshot = await readDouyinTabSnapshot(
      page,
      targetSecUid,
      allowSelfHref,
      blockedSelfSecUid
    );
    let activated = verifyDouyinTabActivated(
      preSnapshot,
      postSnapshot,
      options?.sectionKey,
      (options?.getSignalAt?.() ?? 0) > signalAtBefore
    );

    if (!activated) {
      // Retry once via clickable wrapper / DOM el.click()
      await page
        .evaluate(
          ({ patternSpecs, expectedSecUid, allowSelf, selfSecUidToBlock }) => {
            const regexes = patternSpecs.map((p) => new RegExp(p.source, p.flags));
            const EXCLUDED_SELECTOR =
              'header, nav, aside, [role="dialog"], [role="menu"], [class*="popover" i], [class*="dropdown" i], [class*="drawer" i], [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i], #douyin-header, [data-e2e="douyin-header"], [class*="top-header" i], [class*="global-header" i], [class*="site-header" i]';
            const isVisibleEl = (el: Element): el is HTMLElement => {
              if (!(el instanceof HTMLElement)) return false;
              if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
              const style = window.getComputedStyle(el);
              if (
                style.display === "none" ||
                style.visibility === "hidden" ||
                style.opacity === "0"
              ) {
                return false;
              }
              const rect = el.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0;
            };
            const isExcludedAnchorHref = (el: HTMLElement): boolean => {
              const anchor =
                el.tagName.toLowerCase() === "a"
                  ? (el as HTMLAnchorElement)
                  : (el.closest("a[href]") as HTMLAnchorElement | null) ||
                    (el.querySelector("a[href]") as HTMLAnchorElement | null);
              if (!anchor) return false;
              const rawHref = anchor.getAttribute("href") || anchor.href || "";
              if (!rawHref) return false;
              let u: URL;
              try {
                u = new URL(rawHref, window.location.href);
              } catch {
                return false;
              }
              const path = u.pathname.toLowerCase();
              if (path === "/" || path === "") return true;
              if (!allowSelf && path.startsWith("/user/self")) return true;
              if (path.startsWith("/discover") || path.startsWith("/recommend")) return true;
              if (u.searchParams.has("recommend") || path === "/jingxuan" || path === "/hot") {
                return true;
              }
              const userMatch = u.pathname.match(/\/user\/([^/?#]+)/i);
              if (userMatch?.[1]) {
                let seg = userMatch[1];
                try {
                  seg = decodeURIComponent(seg);
                } catch {
                  // ignore
                }
                if (!allowSelf && seg.toLowerCase() === "self") return true;
                if (selfSecUidToBlock && seg === selfSecUidToBlock) return true;
                if (
                  seg.toLowerCase() !== "self" &&
                  expectedSecUid &&
                  seg !== expectedSecUid
                ) {
                  return true;
                }
              }
              return false;
            };

            const containers: HTMLElement[] = [];
            for (const sel of [
              '[data-e2e="user-tab-list"]',
              '[data-e2e="user-detail"] [role="tablist"]',
            ]) {
              const n = document.querySelector(sel);
              if (n && isVisibleEl(n) && !n.closest(EXCLUDED_SELECTOR)) {
                containers.push(n);
              }
            }
            if (containers.length === 0) {
              const postsRe = /^作品(?:\s*[\d,.]+[万wWkK]?\+?)?$/;
              const tabKeywordRe =
                /^(作品|推荐(?:过)?|喜欢|收藏|动态|合集)(?:\s*[\d,.]+[万wWkK]?\+?)?$/;
              const allNodes = Array.from(
                document.querySelectorAll(
                  '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], button, a, div, span'
                )
              ) as HTMLElement[];
              let anchorPostsEl: HTMLElement | null = null;
              for (const el of allNodes) {
                if (el.closest(EXCLUDED_SELECTOR) || !isVisibleEl(el)) continue;
                const rect = el.getBoundingClientRect();
                if (rect.width > 240 || rect.height > 90) continue;
                if (rect.top < 72 || rect.left < 160) continue;
                const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
                if (postsRe.test(txt)) {
                  anchorPostsEl = el;
                  break;
                }
              }
              if (anchorPostsEl) {
                let cur: HTMLElement | null = anchorPostsEl.parentElement;
                for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
                  if (cur.closest(EXCLUDED_SELECTOR)) break;
                  const cr = cur.getBoundingClientRect();
                  if (cr.height > 0 && cr.height < 120 && cr.top >= 72 && cr.left >= 160) {
                    const subItems = Array.from(
                      cur.querySelectorAll(
                        '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], button, a, div, span'
                      )
                    ) as HTMLElement[];
                    const matchedLabels = new Set<string>();
                    for (const sub of subItems) {
                      const t = (sub.innerText || sub.textContent || "")
                        .replace(/\s+/g, " ")
                        .trim();
                      if (t && t.length <= 24 && tabKeywordRe.test(t)) {
                        const keyMatch = t.match(/^(作品|推荐|喜欢|收藏|动态|合集)/);
                        if (keyMatch?.[1]) matchedLabels.add(keyMatch[1]);
                      }
                    }
                    if (matchedLabels.size >= 2) {
                      containers.push(cur);
                      break;
                    }
                  }
                  cur = cur.parentElement;
                }
              }
            }
            for (const c of containers) {
              const items = Array.from(
                c.querySelectorAll(
                  '[role="tab"], button, li, [class*="tab-item" i], [class*="tabItem"], [class*="semi-tabs-tab"], a, div, span'
                )
              ) as HTMLElement[];
              for (const el of items) {
                if (!isVisibleEl(el)) continue;
                const rect = el.getBoundingClientRect();
                if (rect.width > 300 || rect.height > 100) continue;
                if (isExcludedAnchorHref(el)) continue;
                const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
                if (!txt || txt.length > 24 || !regexes.some((re) => re.test(txt))) continue;
                const wrapper =
                  (el.closest(
                    '[role="tab"], button, li, [class*="tab-item" i], [class*="tabItem"], [class*="semi-tabs-tab"]'
                  ) as HTMLElement | null) || el;
                if (c.contains(wrapper)) {
                  wrapper.click();
                  return true;
                }
                el.click();
                return true;
              }
            }
            return false;
          },
          {
            patternSpecs: patterns.map((r) => ({ source: r.source, flags: r.flags })),
            expectedSecUid: targetSecUid,
            allowSelf: allowSelfHref,
            selfSecUidToBlock: blockedSelfSecUid,
          }
        )
        .catch(() => false);
      await waitShort();
      postSnapshot = await readDouyinTabSnapshot(
        page,
        targetSecUid,
        allowSelfHref,
        blockedSelfSecUid
      );
      activated = verifyDouyinTabActivated(
        preSnapshot,
        postSnapshot,
        options?.sectionKey,
        (options?.getSignalAt?.() ?? 0) > signalAtBefore
      );
    }

    return {
      status: "clicked",
      hasLockIcon: false,
      tabActivated: activated,
      preClickCardSignatures: preSnapshot.cardSignatures,
      loginModalAppeared:
        !preSnapshot.hasVisibleLoginModal && postSnapshot.hasVisibleLoginModal,
    };
  } catch (err) {
    if (err instanceof CollectAbortedError) throw err;
    return {
      status: "not_found",
      hasLockIcon: false,
      tabActivated: false,
      preClickCardSignatures: preSnapshot.cardSignatures,
      loginModalAppeared: false,
    };
  }
}

async function detectDouyinSectionPrivacy(
  page: SocialAdapterContext["page"],
  sectionLabel: string,
  sectionKey?: SocialSectionKey
): Promise<boolean> {
  try {
    return await page.evaluate(
      ({ label, key, privacySpec, lockClassSpec }) => {
        const privacyRe = new RegExp(privacySpec.source, privacySpec.flags);
        const lockClassRe = new RegExp(lockClassSpec.source, lockClassSpec.flags);
        const lockLabelRe =
          /(?:^|[\s_-])(?:lock(?:ed|icon)?|private)(?:$|[\s_-])|私密|锁/i;

        const isVisible = (el: Element): el is HTMLElement => {
          if (!(el instanceof HTMLElement)) return false;
          if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
          const style = window.getComputedStyle(el);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.opacity === "0"
          ) {
            return false;
          }
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        };

        const otherSectionExclusions: Record<string, string> = {
          posts:
            '[data-e2e="user-like-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"], [data-e2e="user-recommend-list"], [data-e2e="user-repost-list"]',
          likes:
            '[data-e2e="user-post-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"], [data-e2e="user-recommend-list"], [data-e2e="user-repost-list"]',
          favorites:
            '[data-e2e="user-post-list"], [data-e2e="user-like-list"], [data-e2e="user-recommend-list"], [data-e2e="user-repost-list"]',
          recommends:
            '[data-e2e="user-post-list"], [data-e2e="user-like-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"]',
        };

        const isExcludedZone = (el: Element): boolean => {
          const tag = el.tagName.toLowerCase();
          if (tag === "script" || tag === "style" || tag === "noscript") return true;
          if (
            el.closest(
              '[data-e2e="user-info"], script, style, noscript, [hidden], [aria-hidden="true"]'
            )
          ) {
            return true;
          }
          if (key && otherSectionExclusions[key] && el.closest(otherSectionExclusions[key])) {
            return true;
          }
          return false;
        };

        const sectionListMap: Record<string, string[]> = {
          posts: ['[data-e2e="user-post-list"]'],
          likes: ['[data-e2e="user-like-list"]'],
          favorites: [
            '[data-e2e="user-favorite-list"]',
            '[data-e2e="user-collect-list"]',
          ],
          recommends: [
            '[data-e2e="user-recommend-list"]',
            '[data-e2e="user-repost-list"]',
          ],
        };

        const contentSelectors = [
          '[role="tabpanel"]:not([hidden])',
          ...(key && sectionListMap[key]
            ? sectionListMap[key]
            : [
                '[data-e2e="user-post-list"]',
                '[data-e2e="user-like-list"]',
                '[data-e2e="user-favorite-list"]',
                '[data-e2e="user-collect-list"]',
                '[data-e2e="user-recommend-list"]',
                '[data-e2e="user-repost-list"]',
              ]),
          '[data-e2e="user-tab-panel"]',
          '[class*="empty" i]',
        ];

        const contentLinkSel =
          'a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"], a[href*="modal_id="]';
        const hasVisibleDescendant = (root: Element, selector: string): boolean =>
          Array.from(root.querySelectorAll(selector)).some((node) => isVisible(node));

        const containers: HTMLElement[] = [];
        let sawVisibleOwnContent = false;
        for (const sel of contentSelectors) {
          for (const el of Array.from(document.querySelectorAll(sel))) {
            if (isExcludedZone(el) || !isVisible(el)) continue;
            if (
              key &&
              otherSectionExclusions[key] &&
              hasVisibleDescendant(el, otherSectionExclusions[key])
            ) {
              continue;
            }
            if (hasVisibleDescendant(el, contentLinkSel)) {
              sawVisibleOwnContent = true;
              continue;
            }
            if (!containers.includes(el)) containers.push(el);
          }
        }

        const textChunks: string[] = [];
        if (containers.length > 0) {
          for (const c of containers) {
            const txt = (c.innerText || "").trim();
            if (txt) textChunks.push(txt);
          }
        }

        // Also inspect visible leaf/small elements below the tab strip to catch
        // account-level private banners outside explicit tabpanel containers
        if (textChunks.length === 0 && !sawVisibleOwnContent) {
          const tabBar = document.querySelector(
            '[data-e2e="user-tab-list"], [data-e2e="user-detail"] [role="tablist"]'
          );
          const tabBottom = tabBar ? tabBar.getBoundingClientRect().bottom : 0;
          const root =
            document.querySelector('[data-e2e="user-detail"], main') || document.body;
          if (root) {
            const hasOwnVisibleLinkBelowTab = Array.from(
              root.querySelectorAll(contentLinkSel)
            ).some((link) => {
              if (isExcludedZone(link) || !isVisible(link)) return false;
              if (
                link.closest(
                  'header, nav, aside, [role="dialog"], [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i]'
                )
              ) {
                return false;
              }
              if (tabBottom > 0 && link.getBoundingClientRect().top < tabBottom - 4) {
                return false;
              }
              return true;
            });
            if (hasOwnVisibleLinkBelowTab) {
              sawVisibleOwnContent = true;
            } else {
              const candidates = Array.from(
                root.querySelectorAll("section, div, p, span")
              ) as HTMLElement[];
              for (const el of candidates) {
                if (el.children.length > 3) continue;
                if (isExcludedZone(el) || !isVisible(el)) continue;
                if (tabBottom > 0 && el.getBoundingClientRect().top < tabBottom - 4) {
                  continue;
                }
                if (
                  el.closest(contentLinkSel) ||
                  hasVisibleDescendant(el, contentLinkSel) ||
                  (key &&
                    otherSectionExclusions[key] &&
                    hasVisibleDescendant(el, otherSectionExclusions[key]))
                ) {
                  continue;
                }
                const t = (el.innerText || "").trim();
                if (t && t.length <= 300) textChunks.push(t);
              }
            }
          }
        }

        const text = textChunks.join("\n").slice(0, 5000);
        if (privacyRe.test(text)) {
          return true;
        }
        const re = new RegExp(
          `${label}(?:内容|列表)?(?:不可见|已隐藏|未公开|私密|无法查看|暂无权限)|私密${label}|隐藏了${label}`
        );
        if (re.test(text)) return true;

        if (sawVisibleOwnContent) {
          return false;
        }

        // Check lock icon in visible empty-state areas scoped by sectionKey when no content items exist
        const emptySelectors = [
          ...(key && sectionListMap[key]
            ? sectionListMap[key]
            : [
                '[data-e2e="user-post-list"]',
                '[data-e2e="user-like-list"]',
                '[data-e2e="user-favorite-list"]',
                '[data-e2e="user-collect-list"]',
                '[data-e2e="user-recommend-list"]',
                '[data-e2e="user-repost-list"]',
              ]),
          '[role="tabpanel"]:not([hidden])',
          '[class*="empty" i]',
        ];
        const emptyNodes = Array.from(
          document.querySelectorAll(emptySelectors.join(", "))
        );
        for (const node of emptyNodes) {
          if (isExcludedZone(node) || !isVisible(node)) continue;
          if (
            key &&
            otherSectionExclusions[key] &&
            hasVisibleDescendant(node, otherSectionExclusions[key])
          ) {
            continue;
          }
          const contentCount = node.querySelectorAll(contentLinkSel).length;
          if (contentCount > 0) continue;
          const subNodes: Element[] = [node, ...Array.from(node.querySelectorAll("*"))];
          for (const sub of subNodes) {
            if (isExcludedZone(sub)) continue;
            const cls = sub.getAttribute("class") || "";
            const aria = sub.getAttribute("aria-label") || "";
            const titleText =
              sub.tagName.toLowerCase() === "svg"
                ? sub.querySelector("title")?.textContent || ""
                : "";
            if (
              (cls && lockClassRe.test(cls)) ||
              (aria && lockLabelRe.test(aria)) ||
              (titleText && lockLabelRe.test(titleText))
            ) {
              return true;
            }
          }
        }
        return false;
      },
      {
        label: sectionLabel,
        key: sectionKey ?? "",
        privacySpec: {
          source: DOUYIN_PRIVACY_TEXT_RE.source,
          flags: DOUYIN_PRIVACY_TEXT_RE.flags,
        },
        lockClassSpec: {
          source: LOCK_CLASS_RE.source,
          flags: LOCK_CLASS_RE.flags,
        },
      }
    );
  } catch {
    return false;
  }
}

export function extractDouyinContentIdFromItem(
  item: SocialSectionItem
): string | null {
  if (item.url) {
    const m = item.url.match(/\/(?:video|note|slides)\/(\d+)|[?&]modal_id=(\d+)/);
    const id = m?.[1] || m?.[2];
    if (id) return id;
  }
  const idMatch = item.id.match(/^dy_(\d+)$/);
  if (idMatch?.[1]) return idMatch[1];
  return null;
}

export function filterRecommendsAgainstExisting(
  incoming: SocialSectionItem[],
  posts: SocialSectionItem[],
  options?: {
    mode?: "api" | "dom";
    otherSections?: SocialSectionItem[];
  }
): { items: SocialSectionItem[]; blockedReason?: string } {
  if (incoming.length === 0) return { items: [] };
  const mode = options?.mode ?? "api";

  const buildRefSets = (list: SocialSectionItem[]) => {
    const vids = new Set<string>();
    const texts = new Set<string>();
    for (const item of list) {
      const vid = extractDouyinContentIdFromItem(item);
      if (vid) vids.add(vid);
      const norm = normalizeText(item.text);
      if (norm && !DOUYIN_AWEME_PLACEHOLDER_TEXTS.has(norm)) {
        texts.add(norm);
      }
    }
    return { vids, texts };
  };

  const isOverlapping = (
    item: SocialSectionItem,
    refs: { vids: Set<string>; texts: Set<string> }
  ): boolean => {
    const vid = extractDouyinContentIdFromItem(item);
    if (vid) {
      // When content id exists, compare strictly by id only (never fall back to text)
      return refs.vids.has(vid);
    }
    const norm = normalizeText(item.text);
    if (!norm || DOUYIN_AWEME_PLACEHOLDER_TEXTS.has(norm)) return false;
    return refs.texts.has(norm);
  };

  if (posts.length > 0) {
    const postRefs = buildRefSets(posts);
    let overlapCount = 0;
    for (const item of incoming) {
      if (isOverlapping(item, postRefs)) overlapCount++;
    }
    const shouldBreak =
      (incoming.length >= 3 && overlapCount / incoming.length >= 0.8) ||
      (incoming.length < 3 && overlapCount === incoming.length);
    if (shouldBreak) {
      return { items: [], blockedReason: "overlap_with_posts" };
    }
  }

  if (mode === "dom") {
    const allRefs = buildRefSets([
      ...posts,
      ...(options?.otherSections ?? []),
    ]);
    return {
      items: incoming.filter((item) => !isOverlapping(item, allRefs)),
    };
  }

  return { items: incoming };
}

function mapRawDomRecommendCandidates(
  rawItems: Array<{ text: string; alt: string; url?: string }>,
  prefix: string
): SocialSectionItem[] {
  const out: SocialSectionItem[] = [];
  rawItems.forEach((r, idx) => {
    const safeUrl =
      r.url && isAllowedPlatformUrl(r.url, "douyin") ? r.url : undefined;
    const idMatch = safeUrl?.match(/\/(?:video|note|slides)\/(\d+)|[?&]modal_id=(\d+)/);
    const vid = idMatch?.[1] || idMatch?.[2] || null;
    const rawText = normalizeText(r.text || "") || normalizeText(r.alt || "");
    if (!vid && !rawText) return;
    const isNote = Boolean(safeUrl && /\/note\//.test(safeUrl));
    const fallbackText = isNote ? "（无文案图文）" : "（无文案视频）";
    out.push({
      id: vid ? `dy_${vid}` : `${prefix}_${idx + 1}`,
      text: rawText || fallbackText,
      tags: [],
      ...(safeUrl ? { url: safeUrl } : {}),
    });
  });
  return out;
}

async function extractDouyinSectionDomFallback(
  ctx: SocialAdapterContext,
  key: SocialSectionKey,
  options?: {
    tabActivated?: boolean;
    preClickCardSignatures?: string[];
    loginModalAppeared?: boolean;
  }
): Promise<SocialSectionItem[]> {
  if (key === "posts") {
    return extractGenericDomCards(
      ctx.page,
      ['[data-e2e="user-post-list"] li', 'main [data-e2e*="post"] a[href*="/video/"]'],
      "dy_posts",
      ctx.maxItemsPerSection,
      ctx.platform
    );
  }

  if (key === "likes" || key === "favorites") {
    if (options?.loginModalAppeared) {
      return [];
    }
    const jobState = getJobState(ctx);
    const blockedSelfSecUid = getBlockedSelfSecUid(jobState);
    const confirmedTab =
      options?.tabActivated === true ||
      (await detectActiveDouyinProfileTab(
        ctx.page,
        jobState.targetSecUid,
        isOnSelfModeProfile(jobState),
        blockedSelfSecUid
      )) === key;
    if (!confirmedTab) {
      return [];
    }

    const domLimit =
      ctx.maxItemsPerSection ?? MAX_DOM_FALLBACK_ITEMS_WHEN_UNLIMITED;
    const containerSelectors =
      key === "likes"
        ? ['[data-e2e="user-like-list"]']
        : ['[data-e2e="user-favorite-list"]', '[data-e2e="user-collect-list"]'];
    const prefix = key === "likes" ? "dy_likes" : "dy_favorites";

    let candidates: SocialSectionItem[] = [];
    try {
      const rawItems = await ctx.page.evaluate(
        ({ selectors, limit }) => {
          const EXCLUDED_SELECTOR =
            'header, nav, aside, footer, [role="dialog"], [role="menu"], [class*="popover" i], [class*="dropdown" i], [class*="drawer" i], [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i]';
          const linkSel =
            'a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"], a[href*="modal_id="]';
          const isVisible = (el: Element): boolean => {
            if (!(el instanceof HTMLElement)) return false;
            if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
            const s = window.getComputedStyle(el);
            if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") {
              return false;
            }
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };

          const out: Array<{ text: string; alt: string; url?: string }> = [];
          const seen = new Set<string>();
          for (const sel of selectors) {
            const containers = Array.from(document.querySelectorAll(sel));
            for (const container of containers) {
              if (!isVisible(container) || container.closest(EXCLUDED_SELECTOR)) continue;
              const nodes = Array.from(container.querySelectorAll("li"));
              const iterables: Element[] =
                nodes.length > 0 ? nodes : Array.from(container.querySelectorAll(linkSel));
              for (const node of iterables) {
                if (!isVisible(node) || node.closest(EXCLUDED_SELECTOR)) continue;
                const anchor =
                  node.tagName.toLowerCase() === "a"
                    ? (node as HTMLAnchorElement)
                    : (node.querySelector(linkSel) as HTMLAnchorElement | null);
                const href = anchor?.href || undefined;
                const img = node.querySelector("img") as HTMLImageElement | null;
                const text = (node.textContent || "").replace(/\s+/g, " ").trim();
                const alt = (img?.alt || "").replace(/\s+/g, " ").trim();
                const idMatch = href?.match(/\/(?:video|note|slides)\/(\d+)|[?&]modal_id=(\d+)/);
                const dedupeKey = idMatch?.[1] || idMatch?.[2] || (text || alt).slice(0, 80);
                if (!dedupeKey || seen.has(dedupeKey)) continue;
                seen.add(dedupeKey);
                out.push({ text: text.slice(0, 300), alt: alt.slice(0, 200), url: href });
                if (out.length >= limit) return out;
              }
            }
          }
          return out;
        },
        { selectors: containerSelectors, limit: domLimit }
      );
      candidates = mapRawDomRecommendCandidates(rawItems, prefix);
    } catch {
      candidates = [];
    }

    if (candidates.length === 0) return [];

    // Guard against stale/unchanged pre-click cards without falsely dropping 1-2 self-liked posts when tabActivated is confirmed
    const preSigs = options?.preClickCardSignatures ?? [];
    if (preSigs.length > 0) {
      const preSet = new Set(preSigs);
      const compareWindow = candidates.slice(0, preSet.size);
      const denominator = Math.min(compareWindow.length, preSet.size);
      let sigOverlap = 0;
      for (const item of compareWindow) {
        const cid = extractDouyinContentIdFromItem(item);
        const sig = cid ?? (item.url ? item.url.split("?")[0] : "");
        if (sig && preSet.has(sig)) sigOverlap++;
      }
      const unchanged =
        options?.tabActivated === true
          ? denominator >= 3 && sigOverlap / denominator >= 0.8
          : (denominator >= 3 && sigOverlap / denominator >= 0.8) ||
            (denominator > 0 && denominator < 3 && sigOverlap === denominator);
      if (unchanged) {
        ctx.log(
          "info",
          `抖音「${DOUYIN_SECTION_LABELS[key]}」DOM 候选卡片与点击前指纹高度重合，已熔断以防串页`
        );
        return [];
      }
    }

    return candidates;
  }

  // key === "recommends"
  const domRecommendLimit =
    ctx.maxItemsPerSection ?? MAX_DOM_FALLBACK_ITEMS_WHEN_UNLIMITED;
  let candidates: SocialSectionItem[] = [];

  // Tier 1: Dedicated recommend/repost list containers
  try {
    const tier1Raw = await ctx.page.evaluate((limit) => {
      const linkSel =
        'a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"], a[href*="modal_id="]';
      const nodes = Array.from(
        document.querySelectorAll(
          '[data-e2e="user-recommend-list"] li, [data-e2e="user-repost-list"] li'
        )
      );
      const out: Array<{ text: string; alt: string; url?: string }> = [];
      const seen = new Set<string>();
      for (const node of nodes) {
        const anchor =
          node.tagName.toLowerCase() === "a"
            ? (node as HTMLAnchorElement)
            : (node.querySelector(linkSel) as HTMLAnchorElement | null);
        const href = anchor?.href || undefined;
        const img = node.querySelector("img") as HTMLImageElement | null;
        const text = (node.textContent || "").replace(/\s+/g, " ").trim();
        const alt = (img?.alt || "").replace(/\s+/g, " ").trim();
        const idMatch = href?.match(/\/(?:video|note|slides)\/(\d+)|[?&]modal_id=(\d+)/);
        const dedupeKey = idMatch?.[1] || idMatch?.[2] || (text || alt).slice(0, 80);
        if (!dedupeKey || seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        out.push({ text: text.slice(0, 300), alt: alt.slice(0, 200), url: href });
        if (out.length >= limit) break;
      }
      return out;
    }, domRecommendLimit);
    candidates = mapRawDomRecommendCandidates(tier1Raw, "dy_recommends");
  } catch {
    candidates = [];
  }

  // Tier 2: Active tabpanel containers
  if (candidates.length === 0) {
    try {
      const panelItems = await ctx.page.evaluate((limit) => {
        const isVisible = (el: Element): boolean => {
          if (!(el instanceof HTMLElement)) return false;
          if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
          const style = window.getComputedStyle(el);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.opacity === "0"
          ) {
            return false;
          }
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        };
        const linkSel =
          'a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"], a[href*="modal_id="]';
        const panels = Array.from(
          document.querySelectorAll('[role="tabpanel"]:not([hidden]), [data-e2e="user-tab-panel"]')
        );
        const out: Array<{ text: string; alt: string; url?: string }> = [];
        const seen = new Set<string>();
        for (const panel of panels) {
          if (!isVisible(panel)) continue;
          const links = Array.from(panel.querySelectorAll(linkSel));
          for (const a of links) {
            if (!isVisible(a)) continue;
            if (
              a.closest(
                '[data-e2e="user-post-list"], [data-e2e="user-like-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"]'
              )
            ) {
              continue;
            }
            const card = a.closest("li") || a;
            const img = card.querySelector("img") as HTMLImageElement | null;
            const text = (card.textContent || "").replace(/\s+/g, " ").trim();
            const alt = (img?.alt || "").replace(/\s+/g, " ").trim();
            const href = (a as HTMLAnchorElement).href || undefined;
            const idMatch = href?.match(/\/(?:video|note|slides)\/(\d+)|[?&]modal_id=(\d+)/);
            const dedupeKey = idMatch?.[1] || idMatch?.[2] || (text || alt).slice(0, 80);
            if (!dedupeKey || seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            out.push({
              text: text.slice(0, 300),
              alt: alt.slice(0, 200),
              url: href,
            });
            if (out.length >= limit) return out;
          }
        }
        return out;
      }, domRecommendLimit);
      candidates = mapRawDomRecommendCandidates(panelItems, "dy_recommends_p");
    } catch {
      candidates = [];
    }
  }

  // Tier 3: Strictly gated fallback below the profile tab bar when tab activation is confirmed
  if (candidates.length === 0 && options?.tabActivated === true) {
    try {
      const tier3Raw = await ctx.page.evaluate((limit) => {
        const EXCLUDED_SELECTOR =
          'header, nav, aside, footer, [role="dialog"], [role="menu"], [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i], [data-e2e="user-info"], [data-e2e="user-tab-list"], [data-e2e="user-post-list"], [data-e2e="user-like-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"]';
        const linkSel =
          'a[href*="/video/"], a[href*="/note/"], a[href*="/slides/"], a[href*="modal_id="]';

        let tabBar: HTMLElement | null = null;
        for (const sel of [
          '[data-e2e="user-tab-list"]',
          '[data-e2e="user-detail"] [role="tablist"]',
        ]) {
          const el = document.querySelector(sel);
          if (el instanceof HTMLElement) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) {
              tabBar = el;
              break;
            }
          }
        }
        if (!tabBar) {
          const postsRe = /^作品(?:\s*[\d,.]+[万wWkK]?\+?)?$/;
          const tabKeywordRe =
            /^(作品|推荐(?:过)?|喜欢|收藏|动态|合集)(?:\s*[\d,.]+[万wWkK]?\+?)?$/;
          const allNodes = Array.from(
            document.querySelectorAll(
              '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], button, a, div, span'
            )
          ) as HTMLElement[];
          for (const el of allNodes) {
            if (el.closest(EXCLUDED_SELECTOR)) continue;
            const r = el.getBoundingClientRect();
            if (r.top < 72 || r.left < 160 || r.width === 0 || r.height === 0) continue;
            const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
            if (!postsRe.test(txt)) continue;
            let cur: HTMLElement | null = el.parentElement;
            for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
              if (cur.closest(EXCLUDED_SELECTOR)) break;
              const cr = cur.getBoundingClientRect();
              if (cr.height > 0 && cr.height < 120 && cr.left >= 160) {
                const labels = new Set<string>();
                for (const sub of Array.from(
                  cur.querySelectorAll('[role="tab"], button, a, div, span')
                ) as HTMLElement[]) {
                  const t = (sub.innerText || sub.textContent || "").replace(/\s+/g, " ").trim();
                  if (t && t.length <= 24 && tabKeywordRe.test(t)) {
                    const km = t.match(/^(作品|推荐|喜欢|收藏|动态|合集)/);
                    if (km?.[1]) labels.add(km[1]);
                  }
                }
                if (labels.size >= 2) {
                  tabBar = cur;
                  break;
                }
              }
              cur = cur.parentElement;
            }
            if (tabBar) break;
          }
        }
        if (!tabBar) return [];
        const tabBarBottom = tabBar.getBoundingClientRect().bottom;

        const isVisible = (el: Element): boolean => {
          if (!(el instanceof HTMLElement)) return false;
          if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
          const s = window.getComputedStyle(el);
          if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") {
            return false;
          }
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };

        const containers = Array.from(
          document.querySelectorAll('[data-e2e="scroll-list"], ul, main')
        ).filter((c) => {
          if (!isVisible(c) || c.closest(EXCLUDED_SELECTOR)) return false;
          const r = c.getBoundingClientRect();
          return r.top >= tabBarBottom - 4 && r.left >= 160;
        });

        const out: Array<{ text: string; alt: string; url?: string }> = [];
        const seen = new Set<string>();
        for (const container of containers) {
          const links = Array.from(container.querySelectorAll(linkSel));
          for (const a of links) {
            if (a.closest(EXCLUDED_SELECTOR) || !isVisible(a)) continue;
            const r = a.getBoundingClientRect();
            if (r.top < tabBarBottom - 4 || r.left < 160) continue;
            const card = a.closest("li") || a;
            const img = card.querySelector("img") as HTMLImageElement | null;
            const text = (card.textContent || "").replace(/\s+/g, " ").trim();
            const alt = (img?.alt || "").replace(/\s+/g, " ").trim();
            const href = (a as HTMLAnchorElement).href || undefined;
            const idMatch = href?.match(/\/(?:video|note|slides)\/(\d+)|[?&]modal_id=(\d+)/);
            const dedupeKey = idMatch?.[1] || idMatch?.[2] || (text || alt).slice(0, 80);
            if (!dedupeKey || seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            out.push({
              text: text.slice(0, 300),
              alt: alt.slice(0, 200),
              url: href,
            });
            if (out.length >= limit) return out;
          }
          if (out.length > 0) return out;
        }
        return out;
      }, domRecommendLimit);
      candidates = mapRawDomRecommendCandidates(tier3Raw, "dy_recommends_t3");
    } catch {
      candidates = [];
    }
  }

  if (candidates.length === 0) return [];

  // Guard against unchanged pre-click cards (e.g. tab switch visually failed)
  const preSigs = options?.preClickCardSignatures ?? [];
  if (preSigs.length > 0) {
    const preSet = new Set(preSigs);
    if (preSet.size > 0) {
      const compareWindow = candidates.slice(0, preSet.size);
      const denominator = Math.min(compareWindow.length, preSet.size);
      let sigOverlap = 0;
      for (const item of compareWindow) {
        const cid = extractDouyinContentIdFromItem(item);
        const sig = cid ?? (item.url ? item.url.split("?")[0] : "");
        if (sig && preSet.has(sig)) sigOverlap++;
      }
      const unchanged =
        (denominator >= 3 && sigOverlap / denominator >= 0.8) ||
        (denominator > 0 && denominator < 3 && sigOverlap === denominator);
      if (unchanged) {
        ctx.log("info", "抖音「推荐」DOM 候选卡片与点击前指纹高度重合，已熔断以防串页");
        return [];
      }
    }
  }

  // Strictly filter out items overlapping with posts/likes/favorites
  const filteredRes = filterRecommendsAgainstExisting(
    candidates,
    ctx.store.sections.posts.items,
    {
      mode: "dom",
      otherSections: [
        ...ctx.store.sections.likes.items,
        ...ctx.store.sections.favorites.items,
      ],
    }
  );
  if (filteredRes.blockedReason === "overlap_with_posts") {
    ctx.log("info", "抖音「推荐」DOM 候选列表与「作品」高度重合，已熔断以防串页");
    return [];
  }
  if (filteredRes.items.length === 0) {
    ctx.log("info", "抖音「推荐」DOM 候选列表与已有板块完全重合，已忽略以防串页");
    return [];
  }
  return filteredRes.items;
}

async function ensureBackOnTargetProfile(
  ctx: SocialAdapterContext,
  jobState: DouyinJobState,
  label: string
): Promise<void> {
  const driftedPath = getSafePathname(ctx.page.url());
  ctx.log(
    "warn",
    `切换「${label}」Tab 后页面偏离目标主页（${driftedPath}），正在返回目标主页`
  );
  if (jobState.targetProfileUrl && isAllowedPlatformUrl(jobState.targetProfileUrl, "douyin")) {
    await ctx.page
      .goto(jobState.targetProfileUrl, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      })
      .catch(() => {});
    await sleepAbortable(randomBetween(1000, 1500), ctx.signal);
    await normalizeLandedProfilePage(ctx);
    syncTargetProfileUrl(ctx, ctx.page.url());
    ctx.updatePageInfo({ currentUrl: ctx.page.url() });
  }
}

async function collectDouyinSection(
  ctx: SocialAdapterContext,
  key: SocialSectionKey
): Promise<void> {
  throwIfAborted(ctx.signal);
  const jobState = getJobState(ctx);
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

  const label = DOUYIN_SECTION_LABELS[key];
  const finalizeEmptyOrPrivate = (
    status: "empty" | "private",
    message: string,
    nonEmptyStatus: "collected" | "partial" = "collected"
  ): boolean => {
    const latestCount = ctx.store.sections[key].items.length;
    if (latestCount > 0) {
      setSectionStatus(
        ctx,
        key,
        nonEmptyStatus,
        nonEmptyStatus === "partial"
          ? `已采集 ${latestCount} 条${label}（期间页面偏离目标主页）`
          : `已采集 ${latestCount} 条${label}`
      );
      return false;
    }
    setSectionStatus(ctx, key, status, message);
    return true;
  };
  ctx.setSectionProgress(key, {
    status: "collecting",
    count: ctx.store.sections[key].items.length,
  });

  try {
    // Ensure we start from the target profile page before interacting with tabs
    if (
      !isTargetDouyinPage(
        ctx.page.url(),
        jobState.targetSecUid,
        jobState.selfSecUid,
        jobState.ownerType,
        isExplicitSelfAllowed(jobState)
      )
    ) {
      await ensureBackOnTargetProfile(ctx, jobState, label);
      if (
        !isTargetDouyinPage(
          ctx.page.url(),
          jobState.targetSecUid,
          jobState.selfSecUid,
          jobState.ownerType,
          isExplicitSelfAllowed(jobState)
        )
      ) {
        if (key === "likes" || key === "favorites") {
          finalizeEmptyOrPrivate(
            "private",
            `对方未公开「${label}」列表（隐私设置不可见）`,
            "partial"
          );
        } else {
          finalizeEmptyOrPrivate(
            "empty",
            `未处于目标主页，已跳过「${label}」`,
            "partial"
          );
        }
        return;
      }
    }

    jobState.activeCollectingSection = key;
    if (key === "recommends") {
      jobState.recommendDiagnostics = [];
    }

    const tabPatterns: Record<SocialSectionKey, RegExp[]> = {
      posts: [/^作品(?:\s*[\d,.]+[万wWkK]?\+?)?$/],
      recommends: [/^推荐(?:过)?(?:\s*[\d,.]+[万wWkK]?\+?)?$/],
      likes: [/^喜欢(?:\s*[\d,.]+[万wWkK]?\+?)?$/],
      favorites: [/^收藏(?:\s*[\d,.]+[万wWkK]?\+?)?$/],
    };

    const tabRes = await inspectAndClickDouyinProfileTab(
      ctx.page,
      tabPatterns[key],
      jobState.targetSecUid,
      {
        allowSelfHref: isOnSelfModeProfile(jobState),
        selfSecUid: getBlockedSelfSecUid(jobState),
        signal: ctx.signal,
        getSignalAt: () => ctx.store.lastSignalAt[key],
        sectionKey: key,
      }
    );

    if (key === "likes" || key === "favorites") {
      if (tabRes.status === "locked" || tabRes.status === "not_found") {
        if (
          finalizeEmptyOrPrivate(
            "private",
            `对方未公开「${label}」列表（隐私设置不可见）`
          )
        ) {
          ctx.log("info", `抖音「${label}」未公开或未展示入口，已标记为私密`);
        }
        return;
      }
      await sleepAbortable(randomBetween(1200, 1800), ctx.signal);
    } else if (key === "recommends") {
      if (tabRes.status === "locked") {
        if (finalizeEmptyOrPrivate("private", "对方未公开「推荐」列表")) {
          ctx.log("info", "抖音「推荐」Tab 带私密标记，已标记为私密");
        }
        return;
      }
      if (tabRes.status === "not_found") {
        if (await detectDouyinSectionPrivacy(ctx.page, label, key)) {
          if (finalizeEmptyOrPrivate("private", "对方未公开「推荐」列表")) {
            ctx.log("info", "抖音主页未展示「推荐」且检测到隐私提示，已标记为私密");
          }
        } else if (finalizeEmptyOrPrivate("empty", "对方暂无公开「推荐」作品")) {
          ctx.log("info", "抖音主页未发现「推荐」Tab，已标记为暂无公开推荐");
        }
        return;
      }
      if (tabRes.loginModalAppeared) {
        ctx.log(
          "warn",
          "切换抖音「推荐」后检测到新弹出的登录提示遮罩，可能需要先登录才能查看推荐内容"
        );
      }

      // Bounded response wait (poll every 250ms, up to 3500ms)
      const preSigKey = tabRes.preClickCardSignatures.join(",");
      let lastChangedSigKey = "";
      let stableChangePolls = 0;
      const deadline = Date.now() + 3500;
      while (Date.now() < deadline) {
        throwIfAborted(ctx.signal);
        if (ctx.store.sections.recommends.items.length > 0) break;
        if (await detectDouyinSectionPrivacy(ctx.page, label, "recommends")) break;
        if (preSigKey) {
          const curSnap = await readDouyinTabSnapshot(
            ctx.page,
            jobState.targetSecUid,
            isOnSelfModeProfile(jobState),
            getBlockedSelfSecUid(jobState)
          );
          const curSigKey = curSnap.cardSignatures.join(",");
          if (curSigKey && curSigKey !== preSigKey) {
            if (curSigKey === lastChangedSigKey) {
              stableChangePolls++;
              if (stableChangePolls >= 2) break;
            } else {
              lastChangedSigKey = curSigKey;
              stableChangePolls = 1;
            }
          }
        }
        await sleepAbortable(250, ctx.signal);
      }
    } else {
      // posts
      if (tabRes.status === "clicked") {
        await sleepAbortable(randomBetween(900, 1300), ctx.signal);
      }
    }

    // Guard against accidental navigation away from target profile after clicking a tab
    if (
      !isTargetDouyinPage(
        ctx.page.url(),
        jobState.targetSecUid,
        jobState.selfSecUid,
        jobState.ownerType,
        isExplicitSelfAllowed(jobState)
      )
    ) {
      await ensureBackOnTargetProfile(ctx, jobState, label);
      if (key === "likes" || key === "favorites") {
        finalizeEmptyOrPrivate(
          "private",
          `对方未公开「${label}」列表（隐私设置不可见）`,
          "partial"
        );
      } else if (key === "recommends") {
        finalizeEmptyOrPrivate("empty", "对方暂无公开「推荐」作品", "partial");
      } else {
        finalizeEmptyOrPrivate("empty", "未采集到公开作品内容", "partial");
      }
      return;
    }

    const reclickSectionTab = async () => {
      await inspectAndClickDouyinProfileTab(
        ctx.page,
        tabPatterns[key],
        jobState.targetSecUid,
        {
          allowSelfHref: isOnSelfModeProfile(jobState),
          selfSecUid: getBlockedSelfSecUid(jobState),
          signal: ctx.signal,
          getSignalAt: () => ctx.store.lastSignalAt[key],
          sectionKey: key,
        }
      );
      await sleepAbortable(randomBetween(900, 1400), ctx.signal, ctx.finishEarlySignal);
    };

    const handleSectionCaptcha = async (): Promise<
      "resolved" | "finish_early" | "exhausted"
    > => {
      let retryNotice: string | undefined;
      let round = 0;
      let capSignals = await detectCommonPageSignals(ctx.page);
      while (
        capSignals.hasCaptcha &&
        !ctx.isFinishEarlyRequested() &&
        round < MAX_WAIT_ROUNDS
      ) {
        round++;
        const savedSection = jobState.activeCollectingSection;
        jobState.activeCollectingSection = null;
        let resTrigger: SocialWaitForUserResult["trigger"] = "user_resume";
        try {
          const res = await ctx.waitForUser(
            "captcha",
            `采集「${label}」时遇到安全验证，请在浏览器窗口完成验证后点击“我已处理，继续”。`,
            retryNotice ? { retryNotice } : undefined
          );
          resTrigger = res.trigger;
          if (res.action === "finish_early") return "finish_early";
          await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
          await jobState.flushPendingResponses?.(1500);
          syncTargetProfileUrl(ctx, ctx.page.url());
          if (res.deescalated) {
            jobState.activeCollectingSection = key;
            await reclickSectionTab();
          }
        } finally {
          jobState.activeCollectingSection = savedSection;
        }
        capSignals = await detectCommonPageSignals(ctx.page);
        if (capSignals.hasCaptcha && !ctx.isFinishEarlyRequested()) {
          retryNotice =
            resTrigger === "window_closed"
              ? "还没检测到验证通过，可以重新打开窗口继续验证。"
              : "还没检测到验证通过，请完成验证后再继续。";
        } else {
          retryNotice = undefined;
        }
      }
      if (ctx.isFinishEarlyRequested()) return "finish_early";
      return capSignals.hasCaptcha ? "exhausted" : "resolved";
    };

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

    const initialCaptcha = await handleSectionCaptcha();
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

    const isPrivateBeforeScroll = await detectDouyinSectionPrivacy(ctx.page, label, key);
    if (isPrivateBeforeScroll && ctx.store.sections[key].items.length === 0) {
      const msg =
        key === "likes" || key === "favorites"
          ? `对方未公开「${label}」列表（隐私设置不可见）`
          : `对方未公开「${label}」列表`;
      if (finalizeEmptyOrPrivate("private", msg)) {
        ctx.log("info", `抖音「${label}」板块为私密状态`);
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
          const capRes = await handleSectionCaptcha();
          return capRes !== "resolved";
        },
      }
    );

    if (scrollRes.stoppedReason === "finish_early" || ctx.isFinishEarlyRequested()) {
      await jobState.flushPendingResponses?.(1200);
      const earlyCount = ctx.store.sections[key].items.length;
      if (earlyCount > 0) {
        setSectionStatus(ctx, key, "partial", `已采集 ${earlyCount} 条${label}（已提前结束）`);
        ctx.log("info", `抖音「${label}」已提前结束，保留 ${earlyCount} 条`);
      } else {
        setSectionStatus(ctx, key, "skipped", "提前结束，未采集此板块");
      }
      return;
    }

    await jobState.flushPendingResponses?.(1500);

    // DOM fallback strictly scoped to current section AND verified target page
    if (
      ctx.store.sections[key].items.length === 0 &&
      isTargetDouyinPage(
        ctx.page.url(),
        jobState.targetSecUid,
        jobState.selfSecUid,
        jobState.ownerType,
        isExplicitSelfAllowed(jobState)
      ) &&
      !(await detectDouyinSectionPrivacy(ctx.page, label, key))
    ) {
      const domItems = await extractDouyinSectionDomFallback(ctx, key, {
        tabActivated: tabRes.tabActivated,
        preClickCardSignatures: tabRes.preClickCardSignatures,
        loginModalAppeared: tabRes.loginModalAppeared,
      });
      if (domItems.length > 0) {
        appendSectionItems(ctx, key, domItems);
        const domSecUid =
          extractDouyinSecUidFromUrl(ctx.page.url()) ?? jobState.targetSecUid;
        if (domSecUid) {
          const presentIds = new Set(
            ctx.store.sections[key].items.map((it) => it.id)
          );
          recordItemProvenance(
            jobState,
            key,
            domItems,
            [`sec:${domSecUid}`],
            presentIds
          );
        }
      }
    }

    await jobState.flushPendingResponses?.(1500);

    const count = ctx.store.sections[key].items.length;
    if (count > 0) {
      setSectionStatus(ctx, key, "collected", `已采集 ${count} 条${label}`);
      ctx.log("info", `抖音「${label}」采集完成，共 ${count} 条`);
    } else if (await detectDouyinSectionPrivacy(ctx.page, label, key)) {
      const msg =
        key === "likes" || key === "favorites"
          ? `对方未公开「${label}」列表（隐私设置不可见）`
          : `对方未公开「${label}」列表`;
      finalizeEmptyOrPrivate("private", msg);
    } else if (key === "recommends") {
      if (finalizeEmptyOrPrivate("empty", "对方暂无公开「推荐」作品")) {
        const diagText =
          jobState.recommendDiagnostics.length > 0
            ? `；候选接口：${jobState.recommendDiagnostics.join(" | ")}`
            : "；未观测到匹配或非排除的候选接口";
        ctx.log(
          "info",
          `抖音「推荐」采集为 0 条（Tab=${tabRes.status}, activated=${String(tabRes.tabActivated)}${diagText}）`
        );
      }
    } else {
      finalizeEmptyOrPrivate("empty", `未采集到公开${label}内容`);
    }
  } finally {
    jobState.activeCollectingSection = null;
  }
}

export const douyinAdapter: SocialPlatformAdapter = {
  platform: "douyin",

  attachListeners(ctx) {
    const jobState = getJobState(ctx);
    const reqSnapshots = new WeakMap<
      SafeJsonRequestMeta,
      {
        phase: SocialSectionKey | null;
        pageUrl: string;
        isRestoringNavigation: boolean;
      }
    >();

    const appendCaptured = (
      key: SocialSectionKey,
      items: SocialSectionItem[],
      options?: { allowAfterTerminal?: boolean; sourceTags?: string[] }
    ): number => {
      if (items.length === 0) return 0;
      const section = ctx.store.sections[key];
      if (
        !ctx.requestedSections[key] ||
        section.status === "private" ||
        section.status === "unsupported" ||
        section.status === "failed"
      ) {
        return 0;
      }
      const wasTerminal = isTerminalSectionStatus(section.status);
      if (wasTerminal && !options?.allowAfterTerminal) return 0;

      const added = appendSectionItems(ctx, key, items);
      // Always record provenance for matching items currently in store (even duplicates),
      // so late profile/self rollback won't delete items co-sourced from the real target.
      if (options?.sourceTags && options.sourceTags.length > 0) {
        const presentIds = new Set(section.items.map((it) => it.id));
        recordItemProvenance(jobState, key, items, options.sourceTags, presentIds);
      }
      if (added <= 0) return 0;
      if (section.status === "partial") {
        section.statusMessage = `后续捕获 ${section.items.length} 条${DOUYIN_SECTION_LABELS[key]}`;
        ctx.setSectionProgress(key, {
          status: "partial",
          count: section.items.length,
          message: section.statusMessage,
        });
      } else if (!wasTerminal) {
        ctx.setSectionProgress(key, {
          status: "collecting",
          count: section.items.length,
        });
      } else if (section.status === "empty") {
        setSectionStatus(
          ctx,
          key,
          "partial",
          `后续捕获 ${section.items.length} 条${DOUYIN_SECTION_LABELS[key]}`
        );
      } else if (section.status === "collected") {
        section.statusMessage = `已采集 ${section.items.length} 条${DOUYIN_SECTION_LABELS[key]}`;
        ctx.setSectionProgress(key, {
          status: "collected",
          count: section.items.length,
          message: section.statusMessage,
        });
      }
      return added;
    };

    const buildSourceTags = (
      reqUrl: string,
      postData: string | null | undefined,
      fallbackSecUid: string | null
    ): string[] => {
      const { secUids, uids } = extractDouyinIdentityParams(reqUrl, postData);
      const secTags = new Set<string>();
      for (const s of secUids) {
        if (s && s.toLowerCase() !== "self") secTags.add(`sec:${s}`);
      }
      if (
        secTags.size === 0 &&
        fallbackSecUid &&
        fallbackSecUid.toLowerCase() !== "self"
      ) {
        secTags.add(`sec:${fallbackSecUid}`);
      }
      if (secTags.size > 0) {
        return Array.from(secTags);
      }
      const uidTags = new Set<string>();
      for (const u of uids) {
        if (u) uidTags.add(`uid:${u}`);
      }
      return Array.from(uidTags);
    };

    const isRestoringUnsafeForSection = (
      pageUrlAtArrival: string,
      selfModeActive: boolean,
      allowExplicitSelf: boolean,
      isRestoringAtArrival: boolean
    ): boolean => {
      if (selfModeActive || !isRestoringAtArrival) return false;
      if (!jobState.targetSecUid) return true;
      if (/\/user\/self(?:\/|\?|#|$)/i.test(pageUrlAtArrival)) return true;
      if (
        !allowExplicitSelf &&
        jobState.selfSecUid &&
        extractDouyinSecUidFromUrl(pageUrlAtArrival) === jobState.selfSecUid
      ) {
        return true;
      }
      return false;
    };

    const rollbackSelfContamination = (
      normalizedSelf: string | null,
      selfUid: string | null
    ): void => {
      const rollbackReasons: string[] = [];
      const selfUrlHit = (candidate: string | null | undefined): boolean => {
        if (!candidate) return false;
        if (/\/user\/self(?:\/|\?|#|$)/i.test(candidate)) return true;
        if (normalizedSelf) {
          return extractDouyinSecUidFromUrl(candidate) === normalizedSelf;
        }
        return false;
      };

      if (normalizedSelf && jobState.targetSecUid === normalizedSelf) {
        jobState.targetSecUid = null;
        jobState.targetProfileUrl = jobState.initialResolvedUrl;
        ctx.resolvedUrl = jobState.initialResolvedUrl;
        rollbackReasons.push("targetSecUid");
      }

      if (jobState.targetUid && selfUid && jobState.targetUid === selfUid) {
        jobState.targetUid = null;
        rollbackReasons.push("targetUid");
      }

      if (selfUrlHit(jobState.targetProfileUrl)) {
        jobState.targetProfileUrl = jobState.initialResolvedUrl;
        ctx.resolvedUrl = jobState.initialResolvedUrl;
        rollbackReasons.push("targetProfileUrl");
      }

      if (normalizedSelf && jobState.profileSourceSecUid === normalizedSelf) {
        ctx.store.profile = { stats: [], tags: [] };
        jobState.profileSourceSecUid = null;
        rollbackReasons.push("profile");
      }

      const selfTags = new Set<string>();
      if (normalizedSelf) selfTags.add(`sec:${normalizedSelf}`);
      if (selfUid) selfTags.add(`uid:${selfUid}`);

      let removedAnyItems = false;
      if (selfTags.size > 0) {
        for (const key of ["posts", "recommends", "likes", "favorites"] as const) {
          const provMap = jobState.itemSourceProvenance[key];
          const removedIds = new Set<string>();
          for (const [itemId, tagSet] of Array.from(provMap.entries())) {
            for (const t of selfTags) {
              tagSet.delete(t);
            }
            if (tagSet.size === 0) {
              removedIds.add(itemId);
              provMap.delete(itemId);
            }
          }
          if (removedIds.size === 0) continue;

          removedAnyItems = true;
          const section = ctx.store.sections[key];
          const beforeLen = section.items.length;
          section.items = section.items.filter((it) => !removedIds.has(it.id));
          if (section.items.length === beforeLen) continue;

          ctx.store.pagination[key] = {
            hasMore: null,
            emptyApiPages: 0,
            lastApiAt: 0,
          };
          const remaining = section.items.length;
          const label = DOUYIN_SECTION_LABELS[key];
          if (remaining === 0) {
            ctx.store.lastSignalAt[key] = 0;
            if (section.status !== "skipped" && section.status !== "unsupported") {
              const wasTerminal =
                isTerminalSectionStatus(section.status) ||
                section.status === "partial";
              const clearedMessage = "已清除误混入的自身账号数据，待重新采集";
              if (ctx.requestedSections[key] && wasTerminal) {
                section.status = "empty";
                section.statusMessage = clearedMessage;
                ctx.setSectionProgress(key, {
                  status:
                    jobState.activeCollectingSection === key
                      ? "collecting"
                      : "empty",
                  count: 0,
                  message: clearedMessage,
                });
              } else {
                section.status = "skipped";
                section.statusMessage = undefined;
                ctx.setSectionProgress(key, {
                  status:
                    jobState.activeCollectingSection === key
                      ? "collecting"
                      : "pending",
                  count: 0,
                });
              }
            } else if (section.status === "skipped" && ctx.requestedSections[key]) {
              ctx.setSectionProgress(key, {
                status:
                  jobState.activeCollectingSection === key
                    ? "collecting"
                    : "pending",
                count: 0,
              });
            }
          } else {
            section.statusMessage = `已采集 ${remaining} 条${label}`;
            ctx.setSectionProgress(key, {
              status:
                jobState.activeCollectingSection === key
                  ? "collecting"
                  : section.status,
              count: remaining,
              message: section.statusMessage,
            });
          }
          rollbackReasons.push(`${key}(-${beforeLen - remaining})`);
        }
      }

      if (removedAnyItems) {
        const retainedIds = new Set<string>();
        for (const key of ["posts", "recommends", "likes", "favorites"] as const) {
          for (const it of ctx.store.sections[key].items) {
            if (it.id) retainedIds.add(it.id);
          }
        }
        for (const mediaId of Array.from(ctx.ephemeralMedia.keys())) {
          if (!retainedIds.has(mediaId)) {
            ctx.ephemeralMedia.delete(mediaId);
          }
        }
      }

      if (rollbackReasons.length > 0) {
        ctx.log(
          "warn",
          `检测到晚到的登录账号身份响应，已回滚可能混入的自身数据：${rollbackReasons.join(", ")}`
        );
      }
    };

    const cleanup = registerSafeJsonListeners(
      ctx.page,
      ctx.signal,
      [
        {
          match: (url) => url.includes("/aweme/v1/web/user/profile/self"),
          onJson: (_url, data) => {
            if (!data || typeof data !== "object") return;
            const user = (data as Record<string, unknown>).user;
            if (user && typeof user === "object") {
              const userObj = user as Record<string, unknown>;
              const selfUid =
                extractStrictNumericUid(userObj.uid_str) ??
                extractStrictNumericUid(userObj.uid);
              if (selfUid) {
                jobState.selfUid = selfUid;
              }

              const secUid = userObj.sec_uid;
              let normalizedSelf: string | null = null;
              if (secUid && typeof secUid === "string" && secUid.trim()) {
                normalizedSelf = secUid.trim();
                // Kept in memory only to isolate self data from target contact
                jobState.selfSecUid = normalizedSelf;
                const allowExplicitSelf = isExplicitSelfAllowed(jobState);
                ctx.onSelfProfileDetected?.({
                  selfSecUid: normalizedSelf,
                  allowExplicitSelf,
                });

                if (jobState.ownerType === "self") {
                  const isExplicitSelfUrl =
                    /\/user\/self(?:\/|\?|#|$)/i.test(jobState.targetProfileUrl || "") ||
                    /\/user\/self(?:\/|\?|#|$)/i.test(ctx.page.url() || "");
                  if (jobState.targetSecUid === normalizedSelf) {
                    parseDouyinProfile(data, ctx, jobState);
                  } else if (!jobState.targetSecUid && isExplicitSelfUrl) {
                    jobState.targetSecUid = normalizedSelf;
                    parseDouyinProfile(data, ctx, jobState);
                  } else if (
                    jobState.targetSecUid &&
                    jobState.targetSecUid !== normalizedSelf &&
                    !jobState.warnedSelfMismatch
                  ) {
                    jobState.warnedSelfMismatch = true;
                    ctx.log(
                      "warn",
                      "粘贴的抖音主页 secUid 与当前登录账号不一致，将按粘贴链接采集且不覆盖本账号资料"
                    );
                  }
                }
              }

              const allowExplicitSelf = isExplicitSelfAllowed(jobState);
              if (!isOnSelfModeProfile(jobState) && !allowExplicitSelf) {
                rollbackSelfContamination(normalizedSelf, jobState.selfUid);
              }
            }
          },
        },
        {
          match: (url, meta) => {
            if (!url.includes("/aweme/v1/web/user/profile/other")) return false;
            if (meta) {
              reqSnapshots.set(meta, {
                phase: jobState.activeCollectingSection,
                pageUrl: ctx.page.url(),
                isRestoringNavigation: Boolean(ctx.isRestoringNavigation),
              });
            }
            return true;
          },
          onJson: (url, data, meta) => {
            const snap = meta ? reqSnapshots.get(meta) : undefined;
            const pageUrlAtArrival = snap ? snap.pageUrl : ctx.page.url();
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                pageUrlAtArrival,
                false,
                jobState.ownerType,
                false,
                {
                  postData: meta?.postData,
                  targetUid: jobState.targetUid,
                  selfUid: jobState.selfUid,
                  allowExplicitSelfTarget: isExplicitSelfAllowed(jobState),
                }
              )
            ) {
              return;
            }
            parseDouyinProfile(data, ctx, jobState, pageUrlAtArrival);
          },
        },
        {
          match: (url, meta) => {
            if (!url.includes("/aweme/v1/web/aweme/post")) return false;
            if (meta) {
              reqSnapshots.set(meta, {
                phase: jobState.activeCollectingSection,
                pageUrl: ctx.page.url(),
                isRestoringNavigation: Boolean(ctx.isRestoringNavigation),
              });
            }
            return true;
          },
          onJson: (url, data, meta) => {
            if (!ctx.requestedSections.posts) return;
            const snap = meta ? reqSnapshots.get(meta) : undefined;
            const phaseAtArrival = snap ? snap.phase : jobState.activeCollectingSection;
            const pageUrlAtArrival = snap ? snap.pageUrl : ctx.page.url();
            const selfModeActive = isOnSelfModeProfile(jobState);
            const allowExplicitSelf = isExplicitSelfAllowed(jobState);
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                pageUrlAtArrival,
                false,
                jobState.ownerType,
                selfModeActive && phaseAtArrival === "posts",
                {
                  postData: meta?.postData,
                  targetUid: jobState.targetUid,
                  selfUid: jobState.selfUid,
                  allowExplicitSelfTarget: allowExplicitSelf,
                }
              )
            ) {
              return;
            }
            const derivedSecUid = extractDouyinSecUidFromUrl(pageUrlAtArrival);
            const effectiveTargetSecUid =
              jobState.targetSecUid ||
              (selfModeActive
                ? jobState.selfSecUid
                : !allowExplicitSelf &&
                    jobState.selfSecUid &&
                    derivedSecUid === jobState.selfSecUid
                  ? null
                  : derivedSecUid);
            const { items, isEmptyList, hasMore } = parseDouyinAwemeList(
              data,
              {
                targetSecUid: effectiveTargetSecUid,
                selfSecUid: jobState.selfSecUid,
                allowSelf: selfModeActive || allowExplicitSelf,
              },
              ctx.ephemeralMedia
            );
            updateSectionPagination(ctx, "posts", {
              hasMore,
              emptyPage: isEmptyList || items.length === 0,
            });
            const sourceTags = buildSourceTags(
              url,
              meta?.postData,
              effectiveTargetSecUid
            );
            appendCaptured("posts", items, {
              allowAfterTerminal: true,
              sourceTags,
            });
          },
        },
        {
          match: (url, meta) => {
            if (!url.includes("/aweme/v1/web/aweme/favorite")) return false;
            if (meta) {
              reqSnapshots.set(meta, {
                phase: jobState.activeCollectingSection,
                pageUrl: ctx.page.url(),
                isRestoringNavigation: Boolean(ctx.isRestoringNavigation),
              });
            }
            return true;
          },
          onJson: (url, data, meta) => {
            if (!ctx.requestedSections.likes) return;
            const snap = meta ? reqSnapshots.get(meta) : undefined;
            const phaseAtArrival = snap ? snap.phase : jobState.activeCollectingSection;
            const pageUrlAtArrival = snap ? snap.pageUrl : ctx.page.url();
            const isRestoringAtArrival = snap
              ? snap.isRestoringNavigation
              : Boolean(ctx.isRestoringNavigation);
            const selfModeActive = isOnSelfModeProfile(jobState);
            const allowExplicitSelf = isExplicitSelfAllowed(jobState);
            if (
              isRestoringUnsafeForSection(
                pageUrlAtArrival,
                selfModeActive,
                allowExplicitSelf,
                isRestoringAtArrival
              )
            ) {
              return;
            }
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                pageUrlAtArrival,
                true,
                jobState.ownerType,
                selfModeActive && phaseAtArrival === "likes",
                {
                  postData: meta?.postData,
                  targetUid: jobState.targetUid,
                  selfUid: jobState.selfUid,
                  allowExplicitSelfTarget: allowExplicitSelf,
                }
              )
            ) {
              return;
            }
            const { items, isEmptyList, hasMore } = parseDouyinAwemeList(
              data,
              undefined,
              ctx.ephemeralMedia
            );
            updateSectionPagination(ctx, "likes", {
              hasMore,
              emptyPage: isEmptyList || items.length === 0,
            });
            const fallbackSecUid =
              jobState.targetSecUid || extractDouyinSecUidFromUrl(pageUrlAtArrival);
            const sourceTags = buildSourceTags(
              url,
              meta?.postData,
              fallbackSecUid
            );
            appendCaptured("likes", items, {
              allowAfterTerminal: true,
              sourceTags,
            });
          },
        },
        {
          match: (url, meta) => {
            if (!url.includes("/aweme/v1/web/aweme/listcollection")) return false;
            if (meta) {
              reqSnapshots.set(meta, {
                phase: jobState.activeCollectingSection,
                pageUrl: ctx.page.url(),
                isRestoringNavigation: Boolean(ctx.isRestoringNavigation),
              });
            }
            return true;
          },
          onJson: (url, data, meta) => {
            if (!ctx.requestedSections.favorites) return;
            const snap = meta ? reqSnapshots.get(meta) : undefined;
            const phaseAtArrival = snap ? snap.phase : jobState.activeCollectingSection;
            const pageUrlAtArrival = snap ? snap.pageUrl : ctx.page.url();
            const isRestoringAtArrival = snap
              ? snap.isRestoringNavigation
              : Boolean(ctx.isRestoringNavigation);
            const selfModeActive = isOnSelfModeProfile(jobState);
            const allowExplicitSelf = isExplicitSelfAllowed(jobState);
            if (
              isRestoringUnsafeForSection(
                pageUrlAtArrival,
                selfModeActive,
                allowExplicitSelf,
                isRestoringAtArrival
              )
            ) {
              return;
            }
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                pageUrlAtArrival,
                true,
                jobState.ownerType,
                selfModeActive && phaseAtArrival === "favorites",
                {
                  postData: meta?.postData,
                  targetUid: jobState.targetUid,
                  selfUid: jobState.selfUid,
                  allowExplicitSelfTarget: allowExplicitSelf,
                }
              )
            ) {
              return;
            }
            const { items, isEmptyList, hasMore } = parseDouyinAwemeList(
              data,
              undefined,
              ctx.ephemeralMedia
            );
            updateSectionPagination(ctx, "favorites", {
              hasMore,
              emptyPage: isEmptyList || items.length === 0,
            });
            const fallbackSecUid =
              jobState.targetSecUid || extractDouyinSecUidFromUrl(pageUrlAtArrival);
            const sourceTags = buildSourceTags(
              url,
              meta?.postData,
              fallbackSecUid
            );
            appendCaptured("favorites", items, {
              allowAfterTerminal: true,
              sourceTags,
            });
          },
        },
        {
          allowNonJsonContentType: true,
          match: (url, meta) => {
            if (!ctx.requestedSections.recommends) return false;
            const candidate = isDouyinRecommendCandidatePath(url);
            if (!candidate.eligible || candidate.kind !== "explicit") {
              return false;
            }
            if (meta) {
              reqSnapshots.set(meta, {
                phase: jobState.activeCollectingSection,
                pageUrl: ctx.page.url(),
                isRestoringNavigation: Boolean(ctx.isRestoringNavigation),
              });
            }
            return true;
          },
          onJson: (url, data, meta) => {
            if (!ctx.requestedSections.recommends) return;
            const snap = meta ? reqSnapshots.get(meta) : undefined;
            const phaseAtArrival = snap ? snap.phase : jobState.activeCollectingSection;
            const pageUrlAtArrival = snap ? snap.pageUrl : ctx.page.url();
            const isRestoringAtArrival = snap
              ? snap.isRestoringNavigation
              : Boolean(ctx.isRestoringNavigation);
            const selfModeActive = isOnSelfModeProfile(jobState);
            const allowExplicitSelf = isExplicitSelfAllowed(jobState);
            if (
              isRestoringUnsafeForSection(
                pageUrlAtArrival,
                selfModeActive,
                allowExplicitSelf,
                isRestoringAtArrival
              )
            ) {
              return;
            }
            const { paramKeys } = extractDouyinIdentityParams(url, meta?.postData);

            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                pageUrlAtArrival,
                true,
                jobState.ownerType,
                selfModeActive && phaseAtArrival === "recommends",
                {
                  postData: meta?.postData,
                  targetUid: jobState.targetUid,
                  selfUid: jobState.selfUid,
                  allowExplicitSelfTarget: allowExplicitSelf,
                }
              )
            ) {
              if (phaseAtArrival === "recommends") {
                recordRecommendDiagnostic(
                  jobState,
                  meta?.method || "GET",
                  url,
                  paramKeys,
                  "identity_mismatch"
                );
              }
              return;
            }
            const { items, isEmptyList, hasMore } = parseDouyinAwemeList(
              data,
              undefined,
              ctx.ephemeralMedia
            );
            if (items.length === 0) {
              if (hasMore !== null || isEmptyList) {
                updateSectionPagination(ctx, "recommends", {
                  hasMore,
                  emptyPage: isEmptyList || items.length === 0,
                });
              }
              if (phaseAtArrival === "recommends") {
                recordRecommendDiagnostic(
                  jobState,
                  meta?.method || "GET",
                  url,
                  paramKeys,
                  "no_aweme_items"
                );
              }
              return;
            }
            const filtered = filterRecommendsAgainstExisting(
              items,
              ctx.store.sections.posts.items,
              { mode: "api" }
            );
            if (filtered.blockedReason) {
              if (phaseAtArrival === "recommends") {
                recordRecommendDiagnostic(
                  jobState,
                  meta?.method || "GET",
                  url,
                  paramKeys,
                  filtered.blockedReason
                );
              }
              return;
            }
            updateSectionPagination(ctx, "recommends", {
              hasMore,
              emptyPage: filtered.items.length === 0,
            });
            const fallbackSecUid =
              jobState.targetSecUid || extractDouyinSecUidFromUrl(pageUrlAtArrival);
            const sourceTags = buildSourceTags(
              url,
              meta?.postData,
              fallbackSecUid
            );
            appendCaptured("recommends", filtered.items, {
              allowAfterTerminal: true,
              sourceTags,
            });
          },
        },
        {
          // Phase-aware capture for Douyin's evolving recommend endpoint paths
          allowNonJsonContentType: true,
          match: (url, meta) => {
            if (ctx.isRestoringNavigation) return false;
            if (jobState.activeCollectingSection !== "recommends") return false;
            if (!ctx.requestedSections.recommends) return false;
            const candidate = isDouyinRecommendCandidatePath(url);
            if (!candidate.eligible || candidate.kind !== "phase_aware") {
              return false;
            }
            if (meta) {
              reqSnapshots.set(meta, {
                phase: jobState.activeCollectingSection,
                pageUrl: ctx.page.url(),
                isRestoringNavigation: Boolean(ctx.isRestoringNavigation),
              });
            }
            return true;
          },
          onJson: (url, data, meta) => {
            if (!ctx.requestedSections.recommends) return;
            const snap = meta ? reqSnapshots.get(meta) : undefined;
            const isRestoringAtArrival = snap
              ? snap.isRestoringNavigation
              : Boolean(ctx.isRestoringNavigation);
            if (isRestoringAtArrival) return;
            const phaseAtArrival = snap ? snap.phase : jobState.activeCollectingSection;
            if (phaseAtArrival !== "recommends") return;
            const pageUrlAtArrival = snap ? snap.pageUrl : ctx.page.url();
            const selfModeActive = isOnSelfModeProfile(jobState);
            const allowExplicitSelf = isExplicitSelfAllowed(jobState);
            const { paramKeys } = extractDouyinIdentityParams(url, meta?.postData);

            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                pageUrlAtArrival,
                true,
                jobState.ownerType,
                selfModeActive,
                {
                  postData: meta?.postData,
                  targetUid: jobState.targetUid,
                  selfUid: jobState.selfUid,
                  allowExplicitSelfTarget: allowExplicitSelf,
                }
              )
            ) {
              recordRecommendDiagnostic(
                jobState,
                meta?.method || "GET",
                url,
                paramKeys,
                "identity_mismatch"
              );
              return;
            }
            const { items, hasMore } = parseDouyinAwemeList(
              data,
              undefined,
              ctx.ephemeralMedia
            );
            if (items.length === 0) {
              recordRecommendDiagnostic(
                jobState,
                meta?.method || "GET",
                url,
                paramKeys,
                "no_aweme_items"
              );
              return;
            }
            const filtered = filterRecommendsAgainstExisting(
              items,
              ctx.store.sections.posts.items,
              { mode: "api" }
            );
            if (filtered.blockedReason) {
              recordRecommendDiagnostic(
                jobState,
                meta?.method || "GET",
                url,
                paramKeys,
                filtered.blockedReason
              );
              return;
            }
            if (filtered.items.length > 0) {
              if (!isTerminalSectionStatus(ctx.store.sections.recommends.status)) {
                updateSectionPagination(ctx, "recommends", {
                  hasMore,
                  emptyPage: false,
                });
                const fallbackSecUid =
                  jobState.targetSecUid || extractDouyinSecUidFromUrl(pageUrlAtArrival);
                const sourceTags = buildSourceTags(
                  url,
                  meta?.postData,
                  fallbackSecUid
                );
                const added = appendCaptured("recommends", filtered.items, {
                  allowAfterTerminal: false,
                  sourceTags,
                });
                if (added > 0) {
                  ctx.log(
                    "info",
                    `抖音「推荐」阶段感知捕获接口：${sanitizeDouyinPathnameForLog(url)}（${added} 条）`
                  );
                }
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
    ctx.updatePageInfo({ currentUrl: ctx.page.url() });
    ctx.log("info", `正在打开抖音页面：${ctx.resolvedUrl}`);

    await ctx.page.goto(ctx.resolvedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleepAbortable(randomBetween(1600, 2400), ctx.signal);
    await normalizeLandedProfilePage(ctx);
    syncTargetProfileUrl(ctx, ctx.page.url());
    ctx.updatePageInfo({ currentUrl: ctx.page.url() });

    // Single video link handling
    if (detectSinglePostHint(ctx.page.url(), "douyin")) {
      ctx.log("info", "检测到单条抖音视频页面，尝试定位作者主页");
      const filterSelfSecUid =
        jobState.ownerType !== "self" ? jobState.selfSecUid : null;
      const authorUrl = await ctx.page
        .evaluate((selfSecUid) => {
          const EXCLUDED_NAV =
            'header, nav, aside, [data-e2e*="navigation"], #douyin-navigation';

          const isValidAuthorLink = (el: HTMLAnchorElement): boolean => {
            const rawHref = el.getAttribute("href") || el.href || "";
            if (!rawHref) return false;
            let u: URL;
            try {
              u = new URL(rawHref, window.location.href);
            } catch {
              return false;
            }
            const match = u.pathname.match(/^\/user\/([^/?#]+)/i);
            if (!match?.[1]) return false;
            let seg = match[1];
            try {
              seg = decodeURIComponent(seg);
            } catch {
              // Keep raw segment
            }
            seg = seg.trim();
            if (!seg || seg.toLowerCase() === "self") return false;
            if (selfSecUid && seg === selfSecUid) return false;
            return true;
          };

          // Step 1: Explicit video author uniqueid link
          const primaryLinks = Array.from(
            document.querySelectorAll(
              '[data-e2e="video-author-uniqueid"] a[href*="/user/"]'
            )
          ) as HTMLAnchorElement[];
          for (const link of primaryLinks) {
            if (isValidAuthorLink(link)) return link.href;
          }

          // Step 2: Main content user link excluding navigation chrome
          const mainLinks = Array.from(
            document.querySelectorAll('main a[href*="/user/"]')
          ) as HTMLAnchorElement[];
          for (const link of mainLinks) {
            if (link.closest(EXCLUDED_NAV)) continue;
            if (isValidAuthorLink(link)) return link.href;
          }

          return null;
        }, filterSelfSecUid)
        .catch(() => null);

      const authorSecUid = authorUrl ? extractDouyinSecUidFromUrl(authorUrl) : null;
      if (
        authorUrl &&
        isAllowedPlatformUrl(authorUrl, "douyin") &&
        !/\/user\/self(?:\/|\?|#|$)/i.test(authorUrl) &&
        (!filterSelfSecUid || authorSecUid !== filterSelfSecUid)
      ) {
        ctx.log("info", `已定位作者主页，正在跳转：${authorUrl}`);
        await ctx.page.goto(authorUrl, {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        });
        await sleepAbortable(randomBetween(1500, 2200), ctx.signal, ctx.finishEarlySignal);
        syncTargetProfileUrl(ctx, ctx.page.url());
        ctx.updatePageInfo({ currentUrl: ctx.page.url() });
      } else {
        let singleRound = 0;
        let singleRetryNotice: string | undefined;
        while (
          detectSinglePostHint(ctx.page.url(), "douyin") &&
          !ctx.isFinishEarlyRequested() &&
          singleRound < MAX_WAIT_ROUNDS
        ) {
          singleRound++;
          const res = await ctx.waitForUser(
            "single_post",
            "当前打开的是单条视频页，请在浏览器窗口手动点击作者头像进入TA的主页，然后点击“我已处理，继续”。",
            singleRetryNotice ? { retryNotice: singleRetryNotice } : undefined
          );
          if (res.action === "finish_early") break;
          await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
          await jobState.flushPendingResponses?.(1500);
          syncTargetProfileUrl(ctx, ctx.page.url());
          await extractDouyinProfileFromDom(ctx);
          ctx.updatePageInfo({ currentUrl: ctx.page.url() });
          if (
            detectSinglePostHint(ctx.page.url(), "douyin") &&
            !ctx.isFinishEarlyRequested()
          ) {
            singleRetryNotice =
              res.trigger === "window_closed"
                ? "还没检测到进入作者主页，可以重新打开窗口点进作者头像。"
                : "当前仍是单条视频页，请点击作者头像进入主页后再继续。";
          } else {
            singleRetryNotice = undefined;
          }
        }
      }
    }

    // Check captcha / login wall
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
        "抖音触发了安全验证，请在弹出的浏览器窗口中手动完成后点击“我已处理，继续”。",
        captchaRetryNotice ? { retryNotice: captchaRetryNotice } : undefined
      );
      if (res.action === "finish_early") break;
      await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
      await jobState.flushPendingResponses?.(1500);
      syncTargetProfileUrl(ctx, ctx.page.url());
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

    await extractDouyinProfileFromDom(ctx);
    const hasBasicProfile = () =>
      Boolean(ctx.store.profile.nickname || ctx.store.profile.bio);
    const needsLoginWait = () =>
      signals.hasLoginWall &&
      !hasBasicProfile() &&
      ctx.store.sections.posts.items.length === 0;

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
        "抖音需要登录后才能查看该主页内容，请在浏览器窗口完成扫码/登录后点击“我已处理，继续”。",
        loginRetryNotice ? { retryNotice: loginRetryNotice } : undefined
      );
      if (res.action === "finish_early") break;
      await sleepAbortable(1800, ctx.signal, ctx.finishEarlySignal);
      await jobState.flushPendingResponses?.(1500);
      syncTargetProfileUrl(ctx, ctx.page.url());
      signals = await detectCommonPageSignals(ctx.page);
      await extractDouyinProfileFromDom(ctx);
      if (needsLoginWait() && !ctx.isFinishEarlyRequested()) {
        loginRetryNotice =
          res.trigger === "window_closed"
            ? "还没检测到登录完成，可以重新打开窗口继续登录。"
            : "还没检测到登录完成，请确认已登录后再继续。";
      } else {
        loginRetryNotice = undefined;
      }
    }

    if (
      !ctx.isFinishEarlyRequested() &&
      !isTargetDouyinPage(
        ctx.page.url(),
        jobState.targetSecUid,
        jobState.selfSecUid,
        jobState.ownerType,
        isExplicitSelfAllowed(jobState)
      ) &&
      jobState.targetProfileUrl &&
      ctx.page.url() !== jobState.targetProfileUrl
    ) {
      await ensureBackOnTargetProfile(ctx, jobState, "主页");
    }

    if (signals.isNotFound && !hasBasicProfile()) {
      ctx.log("warn", "页面提示该抖音账号可能不存在或已注销");
    }

    ctx.setPhase("profile");
    syncTargetProfileUrl(ctx, ctx.page.url());
    await extractDouyinProfileFromDom(ctx);
    ctx.updatePageInfo({
      currentUrl: ctx.page.url(),
      pageHint: ctx.store.profile.nickname
        ? `已识别主页：${ctx.store.profile.nickname}`
        : undefined,
    });

    if (jobState.targetSecUid) {
      ctx.log("info", "已锁定目标抖音主页标识，启用账号隔离防串号保护");
    }

    await collectDouyinSection(ctx, "posts");
    await collectDouyinSection(ctx, "recommends");
    await collectDouyinSection(ctx, "likes");
    await collectDouyinSection(ctx, "favorites");

    return buildCollectionFromStore(ctx);
  },

  async captureCurrent(ctx) {
    const jobState = getJobState(ctx);
    await jobState.flushPendingResponses?.(1000);
    if (
      isTargetDouyinPage(
        ctx.page.url(),
        jobState.targetSecUid,
        jobState.selfSecUid,
        jobState.ownerType,
        isExplicitSelfAllowed(jobState)
      )
    ) {
      await extractDouyinProfileFromDom(ctx);
      const activeTab = await detectActiveDouyinProfileTab(
        ctx.page,
        jobState.targetSecUid,
        isOnSelfModeProfile(jobState),
        getBlockedSelfSecUid(jobState)
      );
      if (
        activeTab === "recommends" &&
        ctx.requestedSections.recommends &&
        ctx.store.sections.recommends.items.length === 0
      ) {
        const domItems = await extractDouyinSectionDomFallback(ctx, "recommends", {
          tabActivated: true,
        });
        if (domItems.length > 0) {
          appendSectionItems(ctx, "recommends", domItems);
          const domSecUid =
            extractDouyinSecUidFromUrl(ctx.page.url()) ?? jobState.targetSecUid;
          if (domSecUid) {
            recordItemProvenance(
              jobState,
              "recommends",
              domItems,
              [`sec:${domSecUid}`],
              new Set(ctx.store.sections.recommends.items.map((it) => it.id))
            );
          }
          setSectionStatus(
            ctx,
            "recommends",
            "partial",
            `手动抓取当前页推荐 ${domItems.length} 条`
          );
        }
      } else if (
        activeTab !== "recommends" &&
        activeTab !== "likes" &&
        activeTab !== "favorites" &&
        ctx.requestedSections.posts &&
        ctx.store.sections.posts.items.length === 0
      ) {
        const domItems = await extractGenericDomCards(
          ctx.page,
          ['[data-e2e="user-post-list"] li', 'main [data-e2e*="post"] a[href*="/video/"]'],
          "dy_cap",
          ctx.maxItemsPerSection,
          ctx.platform
        );
        if (domItems.length > 0) {
          appendSectionItems(ctx, "posts", domItems);
          const domSecUid =
            extractDouyinSecUidFromUrl(ctx.page.url()) ?? jobState.targetSecUid;
          if (domSecUid) {
            recordItemProvenance(
              jobState,
              "posts",
              domItems,
              [`sec:${domSecUid}`],
              new Set(ctx.store.sections.posts.items.map((it) => it.id))
            );
          }
          setSectionStatus(ctx, "posts", "partial", `手动抓取当前页 ${domItems.length} 条`);
        }
      }
    } else {
      ctx.log("warn", "当前页面不是目标抖音主页，已跳过 DOM 抓取以防混入他人数据");
    }
    finalizeCapturedSections(ctx.store, ctx.requestedSections, ctx.setSectionProgress);
    return buildCollectionFromStore(ctx);
  },
};
