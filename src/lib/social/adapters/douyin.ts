import type { SocialSectionItem, SocialSectionKey } from "@/types/domain";
import { detectSinglePostHint, isAllowedPlatformUrl } from "../url-client";
import {
  appendSectionItems,
  buildCollectionFromStore,
  detectCommonPageSignals,
  extractGenericDomCards,
  finalizeCapturedSections,
  formatCountText,
  formatTimestamp,
  isTerminalSectionStatus,
  mergeProfileInfo,
  normalizeText,
  randomBetween,
  registerSafeJsonListeners,
  setSectionStatus,
  sleepAbortable,
  smoothScrollCollect,
  throwIfAborted,
} from "./common";
import type { SocialAdapterContext, SocialPlatformAdapter } from "./types";

interface DouyinJobState {
  targetSecUid: string | null;
  targetProfileUrl: string;
  selfSecUid: string | null;
  activeCollectingSection: SocialSectionKey | null;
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
  "/aweme/v1/web/user/recommend",
  "/aweme/v1/web/aweme/familiar",
  "/aweme/v1/web/aweme/repost",
  "/aweme/v1/web/aweme/forward",
  "/aweme/v1/web/social/recommend",
];

const DOUYIN_EXCLUDED_RECOMMEND_PATHS = [
  "/aweme/post",
  "/aweme/favorite",
  "/aweme/listcollection",
  "/user/profile",
  "/tab/feed",
  "/aweme/related",
  "/comment/",
  "/im/",
  "/mix/",
  "/locate/post",
  "/feed",
  "/search/",
  "/live/",
  "/follow/",
  "/fans/",
];

export const LOCK_CLASS_RE =
  /(?:^|[\s_-])(?:lock(?:ed|icon)?|private)(?:$|[\s_-])/i;

const DOUYIN_PRIVACY_TEXT_RE =
  /设为私密|已设为私密|暂不公开|隐私保护|内容不可见|隐藏了(?:喜欢|收藏|推荐)|私密账号|对方已设置隐私|暂不可见|仅自己可见|由于该用户隐私设置|列表不可见|已隐藏|未公开|隐私设置|无法查看|暂无权限/;

function getJobState(ctx: SocialAdapterContext): DouyinJobState {
  let state = jobStates.get(ctx);
  if (!state) {
    state = {
      targetSecUid: extractDouyinSecUidFromUrl(ctx.resolvedUrl),
      targetProfileUrl: ctx.resolvedUrl,
      selfSecUid: null,
      activeCollectingSection: null,
    };
    jobStates.set(ctx, state);
  }
  return state;
}

export function syncTargetProfileUrl(
  ctx: SocialAdapterContext,
  candidateUrl: string
): void {
  const state = getJobState(ctx);
  if (!isAllowedPlatformUrl(candidateUrl, "douyin")) return;
  if (/\/user\/self(?:\/|\?|#|$)/i.test(candidateUrl)) return;
  const secUid = extractDouyinSecUidFromUrl(candidateUrl);
  if (secUid) {
    if (state.targetSecUid) {
      // Once locked, never allow a different secUid to overwrite it
      if (secUid !== state.targetSecUid) {
        return;
      }
      state.targetProfileUrl = candidateUrl;
      ctx.resolvedUrl = candidateUrl;
      return;
    }
    // Not locked yet: refuse to lock onto selfSecUid
    if (state.selfSecUid && secUid === state.selfSecUid) {
      return;
    }
    state.targetSecUid = secUid;
    state.targetProfileUrl = candidateUrl;
    ctx.resolvedUrl = candidateUrl;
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

  const pathMatch = url.pathname.match(/\/user\/([^/?#]+)/i);
  if (pathMatch?.[1]) {
    let seg = pathMatch[1];
    try {
      seg = decodeURIComponent(seg);
    } catch {
      // Keep raw segment
    }
    seg = seg.trim();
    if (!seg || seg.toLowerCase() === "self") {
      return null;
    }
    return seg;
  }

  const querySecUid = (
    url.searchParams.get("sec_uid") ||
    url.searchParams.get("sec_user_id") ||
    ""
  ).trim();
  if (!querySecUid || querySecUid.toLowerCase() === "self") {
    return null;
  }
  return querySecUid;
}

export function isTargetDouyinPage(
  pageUrl: string,
  targetSecUid: string | null,
  selfSecUid?: string | null
): boolean {
  if (!pageUrl) return false;
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return false;
  }

  if (/^\/user\/self(?:\/|$)/i.test(url.pathname)) return false;
  if (!/^\/user\/[^/]+/i.test(url.pathname)) return false;

  const pageSecUid = extractDouyinSecUidFromUrl(pageUrl);
  if (!pageSecUid) return false;

  if (!targetSecUid && selfSecUid && pageSecUid === selfSecUid) {
    return false;
  }

  if (targetSecUid && pageSecUid !== targetSecUid) {
    return false;
  }
  return true;
}

export function isTargetDouyinApiResponse(
  reqUrl: string,
  targetSecUid: string | null,
  selfSecUid: string | null,
  currentPageUrl: string,
  requireExplicitSecUid: boolean
): boolean {
  const isSelfPage = /\/user\/self(?:\/|\?|#|$)/i.test(currentPageUrl || "");
  if (isSelfPage) {
    return false;
  }

  let effectiveTargetSecUid =
    targetSecUid || extractDouyinSecUidFromUrl(currentPageUrl);
  if (!targetSecUid && selfSecUid && effectiveTargetSecUid === selfSecUid) {
    effectiveTargetSecUid = null;
  }
  if (!effectiveTargetSecUid) {
    return false;
  }

  let url: URL;
  try {
    url = new URL(reqUrl);
  } catch {
    return false;
  }

  const reqSecUid = (
    url.searchParams.get("sec_user_id") ||
    url.searchParams.get("sec_uid") ||
    url.searchParams.get("to_user_id") ||
    ""
  ).trim();

  if (reqSecUid && reqSecUid.toLowerCase() === "self") {
    return false;
  }

  if (
    selfSecUid &&
    reqSecUid &&
    reqSecUid === selfSecUid &&
    effectiveTargetSecUid !== selfSecUid
  ) {
    return false;
  }

  if (requireExplicitSecUid) {
    return Boolean(reqSecUid) && reqSecUid === effectiveTargetSecUid;
  }

  if (reqSecUid) {
    return reqSecUid === effectiveTargetSecUid;
  }

  return isTargetDouyinPage(currentPageUrl, effectiveTargetSecUid, selfSecUid);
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
}

export function parseDouyinAwemeList(
  raw: unknown,
  authorFilter?: ParseDouyinAwemeAuthorFilter
): {
  items: SocialSectionItem[];
  isEmptyList: boolean;
} {
  if (!raw || typeof raw !== "object") return { items: [], isEmptyList: false };
  const obj = raw as Record<string, unknown>;
  const dataObj =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : null;

  const list = Array.isArray(obj.aweme_list)
    ? obj.aweme_list
    : Array.isArray(obj.item_list)
      ? obj.item_list
      : Array.isArray(obj.recommend_list)
        ? obj.recommend_list
        : dataObj && Array.isArray(dataObj.aweme_list)
          ? dataObj.aweme_list
          : dataObj && Array.isArray(dataObj.item_list)
            ? dataObj.item_list
            : dataObj && Array.isArray(dataObj.recommend_list)
              ? dataObj.recommend_list
              : null;

  if (!list) return { items: [], isEmptyList: false };

  const items: SocialSectionItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const rawEntry = entry as Record<string, unknown>;
    const e =
      rawEntry.aweme_info && typeof rawEntry.aweme_info === "object"
        ? (rawEntry.aweme_info as Record<string, unknown>)
        : rawEntry.aweme && typeof rawEntry.aweme === "object"
          ? (rawEntry.aweme as Record<string, unknown>)
          : rawEntry;

    if (authorFilter) {
      const author =
        e.author && typeof e.author === "object"
          ? (e.author as Record<string, unknown>)
          : null;
      const authorSecUid = author?.sec_uid ? String(author.sec_uid).trim() : "";
      if (authorSecUid) {
        if (authorSecUid.toLowerCase() === "self") continue;
        if (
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

    const awemeId = e.aweme_id ? String(e.aweme_id) : "";
    const desc = normalizeText(e.desc || e.preview_title || "");
    if (!desc && !awemeId) continue;

    const stats =
      e.statistics && typeof e.statistics === "object"
        ? (e.statistics as Record<string, unknown>)
        : {};
    const tags: string[] = [];
    if (Array.isArray(e.text_extra)) {
      for (const te of e.text_extra) {
        if (te && typeof te === "object") {
          const hn = (te as Record<string, unknown>).hashtag_name;
          if (hn) tags.push(normalizeText(hn, 30));
        }
      }
    }

    items.push({
      id: awemeId ? `dy_${awemeId}` : "",
      text: desc || "（无文案视频）",
      publishedAt: formatTimestamp(e.create_time ?? rawEntry.create_time),
      likesText: formatCountText(stats.digg_count),
      tags: tags.filter(Boolean).slice(0, 8),
      url: awemeId
        ? `https://www.douyin.com/video/${encodeURIComponent(awemeId)}`
        : undefined,
    });
  }

  return { items, isEmptyList: list.length === 0 };
}

function parseDouyinProfile(
  raw: unknown,
  ctx: SocialAdapterContext,
  jobState: DouyinJobState
): void {
  if (!raw || typeof raw !== "object") return;
  const obj = raw as Record<string, unknown>;
  const user =
    obj.user && typeof obj.user === "object"
      ? (obj.user as Record<string, unknown>)
      : null;
  if (!user) return;

  const secUid = user.sec_uid ? String(user.sec_uid).trim() : "";
  if (secUid && secUid.toLowerCase() === "self") {
    return;
  }
  const derivedSecUid = extractDouyinSecUidFromUrl(ctx.page.url());
  const effectiveTargetSecUid =
    jobState.targetSecUid ||
    (jobState.selfSecUid && derivedSecUid === jobState.selfSecUid
      ? null
      : derivedSecUid);
  if (
    secUid &&
    jobState.selfSecUid &&
    secUid === jobState.selfSecUid &&
    effectiveTargetSecUid !== jobState.selfSecUid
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
    if (!jobState.selfSecUid || secUid !== jobState.selfSecUid) {
      jobState.targetSecUid = secUid;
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
  if (!isTargetDouyinPage(currentUrl, jobState.targetSecUid, jobState.selfSecUid)) {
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
    mergeProfileInfo(ctx.store.profile, domProfile);
  } catch {
    // Ignore DOM read failure
  }
}

async function inspectAndClickDouyinProfileTab(
  page: SocialAdapterContext["page"],
  patterns: RegExp[],
  targetSecUid: string | null
): Promise<{ status: "clicked" | "locked" | "not_found"; hasLockIcon: boolean }> {
  try {
    return await page.evaluate(
      ({ patternSources, expectedSecUid, lockClassSource }) => {
        const regexes = patternSources.map((p) => new RegExp(p));
        const lockClassRe = new RegExp(lockClassSource, "i");
        const lockLabelRe =
          /(?:^|[\s_-])(?:lock(?:ed|icon)?|private)(?:$|[\s_-])|私密|锁/i;
        const EXCLUDED_SELECTOR =
          'header, nav, aside, [data-e2e*="navigation"], #douyin-navigation, [class*="side-nav"], [class*="sidebar" i], [class*="header"]';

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
          if (path.startsWith("/user/self")) return true;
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
            if (seg.toLowerCase() === "self") return true;
            if (expectedSecUid && seg !== expectedSecUid) return true;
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

        // Step 1: Prefer explicit profile tablist containers
        const containers: HTMLElement[] = [];
        for (const sel of [
          '[data-e2e="user-tab-list"]',
          '[data-e2e="user-detail"] [role="tablist"]',
        ]) {
          const nodes = Array.from(document.querySelectorAll(sel)) as HTMLElement[];
          for (const n of nodes) {
            const rect = n.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0 && !containers.includes(n)) {
              containers.push(n);
            }
          }
        }

        // Step 2: Dynamically find the horizontal tab strip anchored by "作品"
        if (containers.length === 0) {
          const postsRe = /^作品(\s*\d+(?:\.\d+)?[万wWkK]?)?$/;
          const tabKeywordRe = /^(作品|推荐(?:过)?|喜欢|收藏|动态|合集)(\s*\d+(?:\.\d+)?[万wWkK]?)?$/;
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
                  if (t && t.length <= 20 && tabKeywordRe.test(t)) {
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
          return { status: "not_found" as const, hasLockIcon: false };
        }

        // Step 3: Search ONLY inside the scoped profile tab bar container(s)
        for (const container of containers) {
          const candidates = Array.from(
            container.querySelectorAll(
              '[role="tab"], [class*="tab-item"], [class*="tabItem"], [class*="Tab"], button, a, li, div, span'
            )
          ) as HTMLElement[];

          // Prefer semantic tab/button/anchor items first; fall back to leaf div/span
          const ordered = [
            ...candidates.filter((el) => {
              const tag = el.tagName.toLowerCase();
              const role = el.getAttribute("role");
              const cls = (el.className || "").toString().toLowerCase();
              return (
                role === "tab" ||
                tag === "button" ||
                tag === "a" ||
                cls.includes("tab-item") ||
                cls.includes("tabitem")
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

            // Check lock icon on matched item or its direct tab wrapper within the container
            const tabWrapper =
              (el.closest('[role="tab"], button, li') as HTMLElement | null) || el;
            const checkTarget = container.contains(tabWrapper) ? tabWrapper : el;
            const hasLockIcon = checkLockIcon(checkTarget, text);
            if (hasLockIcon) {
              return { status: "locked" as const, hasLockIcon: true };
            }

            el.click();
            return { status: "clicked" as const, hasLockIcon: false };
          }
        }

        return { status: "not_found" as const, hasLockIcon: false };
      },
      {
        patternSources: patterns.map((r) => r.source),
        expectedSecUid: targetSecUid,
        lockClassSource: LOCK_CLASS_RE.source,
      }
    );
  } catch {
    return { status: "not_found", hasLockIcon: false };
  }
}

async function detectDouyinSectionPrivacy(
  page: SocialAdapterContext["page"],
  sectionLabel: string,
  sectionKey?: SocialSectionKey
): Promise<boolean> {
  try {
    return await page.evaluate(
      ({ label, key, privacySource, lockClassSource }) => {
        const privacyRe = new RegExp(privacySource);
        const lockClassRe = new RegExp(lockClassSource, "i");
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

        const isExcludedZone = (el: Element): boolean => {
          const tag = el.tagName.toLowerCase();
          if (tag === "script" || tag === "style" || tag === "noscript") return true;
          return Boolean(
            el.closest(
              '[data-e2e="user-info"], script, style, noscript, [hidden], [aria-hidden="true"]'
            )
          );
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

        const containers: HTMLElement[] = [];
        for (const sel of contentSelectors) {
          for (const el of Array.from(document.querySelectorAll(sel))) {
            if (isExcludedZone(el) || !isVisible(el)) continue;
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
        if (textChunks.length === 0) {
          const tabBar = document.querySelector(
            '[data-e2e="user-tab-list"], [data-e2e="user-detail"] [role="tablist"]'
          );
          const tabBottom = tabBar ? tabBar.getBoundingClientRect().bottom : 0;
          const root =
            document.querySelector('[data-e2e="user-detail"], main') || document.body;
          if (root) {
            const candidates = Array.from(
              root.querySelectorAll("section, div, p, span")
            ) as HTMLElement[];
            for (const el of candidates) {
              if (el.children.length > 3) continue;
              if (isExcludedZone(el) || !isVisible(el)) continue;
              if (tabBottom > 0 && el.getBoundingClientRect().top < tabBottom - 4) {
                continue;
              }
              const t = (el.innerText || "").trim();
              if (t && t.length <= 300) textChunks.push(t);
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

        // Check lock icon in visible empty-state areas when there are no rendered video items
        const emptyNodes = Array.from(
          document.querySelectorAll(
            '[data-e2e="user-like-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"], [data-e2e="user-recommend-list"], [data-e2e="user-repost-list"], [role="tabpanel"]:not([hidden]), [class*="empty" i]'
          )
        );
        for (const node of emptyNodes) {
          if (isExcludedZone(node) || !isVisible(node)) continue;
          const videoCount = node.querySelectorAll('a[href*="/video/"]').length;
          if (videoCount > 0) continue;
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
        privacySource: DOUYIN_PRIVACY_TEXT_RE.source,
        lockClassSource: LOCK_CLASS_RE.source,
      }
    );
  } catch {
    return false;
  }
}

function extractVideoIdFromItem(item: SocialSectionItem): string | null {
  if (item.url) {
    const m = item.url.match(/\/video\/(\d+)/);
    if (m?.[1]) return m[1];
  }
  const idMatch = item.id.match(/^dy_(\d+)$/);
  if (idMatch?.[1]) return idMatch[1];
  return null;
}

async function extractDouyinSectionDomFallback(
  ctx: SocialAdapterContext,
  key: SocialSectionKey
): Promise<SocialSectionItem[]> {
  if (key === "posts") {
    return extractGenericDomCards(
      ctx.page,
      ['[data-e2e="user-post-list"] li', 'main [data-e2e*="post"] a[href*="/video/"]'],
      "dy_posts",
      undefined,
      ctx.platform
    );
  }

  if (key === "likes") {
    return extractGenericDomCards(
      ctx.page,
      ['[data-e2e="user-like-list"] li'],
      "dy_likes",
      undefined,
      ctx.platform
    );
  }

  if (key === "favorites") {
    return extractGenericDomCards(
      ctx.page,
      ['[data-e2e="user-favorite-list"] li', '[data-e2e="user-collect-list"] li'],
      "dy_favorites",
      undefined,
      ctx.platform
    );
  }

  // key === "recommends"
  const dedicated = await extractGenericDomCards(
    ctx.page,
    ['[data-e2e="user-recommend-list"] li', '[data-e2e="user-repost-list"] li'],
    "dy_recommends",
    undefined,
    ctx.platform
  );

  let candidates = dedicated;
  if (candidates.length === 0) {
    try {
      const panelItems = await ctx.page.evaluate(() => {
        const panels = Array.from(
          document.querySelectorAll('[role="tabpanel"]:not([hidden]), [data-e2e="user-tab-panel"]')
        );
        const out: Array<{ text: string; url?: string }> = [];
        const seen = new Set<string>();
        for (const panel of panels) {
          const links = Array.from(panel.querySelectorAll('a[href*="/video/"]'));
          for (const a of links) {
            if (
              a.closest(
                '[data-e2e="user-post-list"], [data-e2e="user-like-list"], [data-e2e="user-favorite-list"], [data-e2e="user-collect-list"]'
              )
            ) {
              continue;
            }
            const card = a.closest("li") || a;
            const text = (card.textContent || "").replace(/\s+/g, " ").trim();
            if (text.length < 4) continue;
            const key = text.slice(0, 80);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({
              text: text.slice(0, 300),
              url: (a as HTMLAnchorElement).href || undefined,
            });
            if (out.length >= 20) return out;
          }
        }
        return out;
      });
      candidates = panelItems.map((r, idx) => ({
        id: `dy_recommends_p_${idx + 1}`,
        text: normalizeText(r.text),
        tags: [],
        ...(r.url && isAllowedPlatformUrl(r.url, "douyin") ? { url: r.url } : {}),
      }));
    } catch {
      candidates = [];
    }
  }

  if (candidates.length === 0) return [];

  // Strictly filter out items identical to already-collected `posts` so a failed tab switch
  // can never mis-attribute posts as recommends.
  const postItems = ctx.store.sections.posts.items;
  if (postItems.length > 0) {
    const postVideoIds = new Set<string>();
    const postTexts = new Set<string>();
    for (const p of postItems) {
      const vid = extractVideoIdFromItem(p);
      if (vid) postVideoIds.add(vid);
      const t = normalizeText(p.text);
      if (t) postTexts.add(t);
    }
    const filtered = candidates.filter((item) => {
      const vid = extractVideoIdFromItem(item);
      if (vid && postVideoIds.has(vid)) return false;
      const t = normalizeText(item.text);
      if (t && postTexts.has(t)) return false;
      return true;
    });
    if (filtered.length === 0) {
      ctx.log("info", "抖音「推荐」DOM 候选列表与「作品」完全重合，已忽略以防串页");
      return [];
    }
    return filtered;
  }

  return candidates;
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

  const label = DOUYIN_SECTION_LABELS[key];
  ctx.setSectionProgress(key, {
    status: "collecting",
    count: ctx.store.sections[key].items.length,
  });

  try {
    // Ensure we start from the target profile page before interacting with tabs
    if (!isTargetDouyinPage(ctx.page.url(), jobState.targetSecUid, jobState.selfSecUid)) {
      await ensureBackOnTargetProfile(ctx, jobState, label);
      if (!isTargetDouyinPage(ctx.page.url(), jobState.targetSecUid, jobState.selfSecUid)) {
        if (key === "likes" || key === "favorites") {
          setSectionStatus(
            ctx,
            key,
            "private",
            `对方未公开「${label}」列表（隐私设置不可见）`
          );
        } else {
          setSectionStatus(ctx, key, "empty", `未处于目标主页，已跳过「${label}」`);
        }
        return;
      }
    }

    jobState.activeCollectingSection = key;

    const tabPatterns: Record<SocialSectionKey, RegExp[]> = {
      posts: [/^作品(\s*\d+(?:\.\d+)?[万wWkK]?)?$/],
      recommends: [/^推荐(?:过)?(\s*\d+(?:\.\d+)?[万wWkK]?)?$/],
      likes: [/^喜欢(\s*\d+(?:\.\d+)?[万wWkK]?)?$/],
      favorites: [/^收藏(\s*\d+(?:\.\d+)?[万wWkK]?)?$/],
    };

    const tabRes = await inspectAndClickDouyinProfileTab(
      ctx.page,
      tabPatterns[key],
      jobState.targetSecUid
    );

    if (key === "likes" || key === "favorites") {
      if (tabRes.status === "locked" || tabRes.status === "not_found") {
        setSectionStatus(
          ctx,
          key,
          "private",
          `对方未公开「${label}」列表（隐私设置不可见）`
        );
        ctx.log("info", `抖音「${label}」未公开或未展示入口，已标记为私密`);
        return;
      }
      await sleepAbortable(randomBetween(1200, 1800), ctx.signal);
    } else if (key === "recommends") {
      if (tabRes.status === "locked") {
        setSectionStatus(ctx, "recommends", "private", "对方未公开「推荐」列表");
        ctx.log("info", "抖音「推荐」Tab 带私密标记，已标记为私密");
        return;
      }
      if (tabRes.status === "not_found") {
        if (await detectDouyinSectionPrivacy(ctx.page, label, key)) {
          setSectionStatus(ctx, "recommends", "private", "对方未公开「推荐」列表");
          ctx.log("info", "抖音主页未展示「推荐」且检测到隐私提示，已标记为私密");
        } else {
          setSectionStatus(ctx, "recommends", "empty", "对方暂无公开「推荐」作品");
          ctx.log("info", "抖音主页未发现「推荐」Tab，已标记为暂无公开推荐");
        }
        return;
      }
      await sleepAbortable(randomBetween(1200, 1800), ctx.signal);
    } else {
      // posts
      if (tabRes.status === "clicked") {
        await sleepAbortable(randomBetween(900, 1300), ctx.signal);
      }
    }

    // Guard against accidental navigation away from target profile after clicking a tab
    if (!isTargetDouyinPage(ctx.page.url(), jobState.targetSecUid, jobState.selfSecUid)) {
      await ensureBackOnTargetProfile(ctx, jobState, label);
      if (key === "likes" || key === "favorites") {
        setSectionStatus(
          ctx,
          key,
          "private",
          `对方未公开「${label}」列表（隐私设置不可见）`
        );
      } else if (key === "recommends") {
        setSectionStatus(ctx, "recommends", "empty", "对方暂无公开「推荐」作品");
      } else {
        setSectionStatus(ctx, "posts", "empty", "未采集到公开作品内容");
      }
      return;
    }

    const signals = await detectCommonPageSignals(ctx.page);
    if (signals.hasCaptcha) {
      await ctx.waitForUser(
        "captcha",
        `采集「${label}」时遇到安全验证，请在浏览器窗口完成验证后点击“我已处理，继续”。`
      );
      await sleepAbortable(1000, ctx.signal);
    }

    const isPrivateBeforeScroll = await detectDouyinSectionPrivacy(ctx.page, label, key);
    if (isPrivateBeforeScroll && ctx.store.sections[key].items.length === 0) {
      const msg =
        key === "likes" || key === "favorites"
          ? `对方未公开「${label}」列表（隐私设置不可见）`
          : `对方未公开「${label}」列表`;
      setSectionStatus(ctx, key, "private", msg);
      ctx.log("info", `抖音「${label}」板块为私密状态`);
      return;
    }

    await smoothScrollCollect(
      ctx.page,
      ctx.signal,
      () => ctx.store.sections[key].items.length
    );

    // DOM fallback strictly scoped to current section AND verified target page
    if (
      ctx.store.sections[key].items.length === 0 &&
      isTargetDouyinPage(ctx.page.url(), jobState.targetSecUid, jobState.selfSecUid) &&
      !(await detectDouyinSectionPrivacy(ctx.page, label, key))
    ) {
      const domItems = await extractDouyinSectionDomFallback(ctx, key);
      if (domItems.length > 0) {
        appendSectionItems(ctx, key, domItems);
      }
    }

    const count = ctx.store.sections[key].items.length;
    if (count > 0) {
      setSectionStatus(ctx, key, "collected", `已采集 ${count} 条${label}`);
      ctx.log("info", `抖音「${label}」采集完成，共 ${count} 条`);
    } else if (await detectDouyinSectionPrivacy(ctx.page, label, key)) {
      const msg =
        key === "likes" || key === "favorites"
          ? `对方未公开「${label}」列表（隐私设置不可见）`
          : `对方未公开「${label}」列表`;
      setSectionStatus(ctx, key, "private", msg);
    } else if (key === "recommends") {
      setSectionStatus(ctx, "recommends", "empty", "对方暂无公开「推荐」作品");
    } else {
      setSectionStatus(ctx, key, "empty", `未采集到公开${label}内容`);
    }
  } finally {
    jobState.activeCollectingSection = null;
  }
}

export const douyinAdapter: SocialPlatformAdapter = {
  platform: "douyin",

  attachListeners(ctx) {
    const jobState = getJobState(ctx);
    const appendCaptured = (
      key: SocialSectionKey,
      items: SocialSectionItem[]
    ) => {
      if (items.length === 0) return;
      const added = appendSectionItems(ctx, key, items);
      if (added > 0 && !isTerminalSectionStatus(ctx.store.sections[key].status)) {
        ctx.setSectionProgress(key, {
          status: "collecting",
          count: ctx.store.sections[key].items.length,
        });
      }
    };

    return registerSafeJsonListeners(
      ctx.page,
      ctx.signal,
      [
        {
          match: (url) => url.includes("/aweme/v1/web/user/profile/self"),
          onJson: (_url, data) => {
            if (!data || typeof data !== "object") return;
            const user = (data as Record<string, unknown>).user;
            if (user && typeof user === "object") {
              const secUid = (user as Record<string, unknown>).sec_uid;
              if (secUid && typeof secUid === "string" && secUid.trim()) {
                // Kept in memory only to isolate self data from target contact
                jobState.selfSecUid = secUid.trim();
              }
            }
          },
        },
        {
          match: (url) => url.includes("/aweme/v1/web/user/profile/other"),
          onJson: (url, data) => {
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                ctx.page.url(),
                false
              )
            ) {
              return;
            }
            parseDouyinProfile(data, ctx, jobState);
          },
        },
        {
          match: (url) => url.includes("/aweme/v1/web/aweme/post"),
          onJson: (url, data) => {
            if (!ctx.requestedSections.posts) return;
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                ctx.page.url(),
                false
              )
            ) {
              return;
            }
            const derivedSecUid = extractDouyinSecUidFromUrl(ctx.page.url());
            const effectiveTargetSecUid =
              jobState.targetSecUid ||
              (jobState.selfSecUid && derivedSecUid === jobState.selfSecUid
                ? null
                : derivedSecUid);
            const { items } = parseDouyinAwemeList(data, {
              targetSecUid: effectiveTargetSecUid,
              selfSecUid: jobState.selfSecUid,
            });
            appendCaptured("posts", items);
          },
        },
        {
          match: (url) => url.includes("/aweme/v1/web/aweme/favorite"),
          onJson: (url, data) => {
            if (!ctx.requestedSections.likes) return;
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                ctx.page.url(),
                true
              )
            ) {
              return;
            }
            const { items } = parseDouyinAwemeList(data);
            appendCaptured("likes", items);
          },
        },
        {
          match: (url) => url.includes("/aweme/v1/web/aweme/listcollection"),
          onJson: (url, data) => {
            if (!ctx.requestedSections.favorites) return;
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                ctx.page.url(),
                true
              )
            ) {
              return;
            }
            const { items } = parseDouyinAwemeList(data);
            appendCaptured("favorites", items);
          },
        },
        {
          match: (url) =>
            DOUYIN_RECOMMEND_API_PATHS.some((p) => url.includes(p)),
          onJson: (url, data) => {
            if (!ctx.requestedSections.recommends) return;
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                ctx.page.url(),
                true
              )
            ) {
              return;
            }
            const { items } = parseDouyinAwemeList(data);
            appendCaptured("recommends", items);
          },
        },
        {
          // Phase-aware capture for Douyin's evolving recommend endpoint paths
          match: (url) => {
            if (jobState.activeCollectingSection !== "recommends") return false;
            if (!ctx.requestedSections.recommends) return false;
            if (!/\/aweme\/v\d+\/web\//.test(url)) return false;
            if (DOUYIN_RECOMMEND_API_PATHS.some((p) => url.includes(p))) return false;
            if (DOUYIN_EXCLUDED_RECOMMEND_PATHS.some((p) => url.includes(p))) return false;
            return true;
          },
          onJson: (url, data) => {
            if (jobState.activeCollectingSection !== "recommends") return;
            if (!ctx.requestedSections.recommends) return;
            if (
              !isTargetDouyinApiResponse(
                url,
                jobState.targetSecUid,
                jobState.selfSecUid,
                ctx.page.url(),
                true
              )
            ) {
              return;
            }
            const { items } = parseDouyinAwemeList(data);
            if (items.length > 0) {
              ctx.log(
                "info",
                `抖音「推荐」阶段感知捕获接口：${getSafePathname(url)}（${items.length} 条）`
              );
              appendCaptured("recommends", items);
            }
          },
        },
      ],
      ctx.log
    );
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
    syncTargetProfileUrl(ctx, ctx.page.url());
    ctx.updatePageInfo({ currentUrl: ctx.page.url() });

    // Single video link handling
    if (detectSinglePostHint(ctx.page.url(), "douyin")) {
      ctx.log("info", "检测到单条抖音视频页面，尝试定位作者主页");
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
        }, jobState.selfSecUid)
        .catch(() => null);

      const authorSecUid = authorUrl ? extractDouyinSecUidFromUrl(authorUrl) : null;
      if (
        authorUrl &&
        isAllowedPlatformUrl(authorUrl, "douyin") &&
        !/\/user\/self(?:\/|\?|#|$)/i.test(authorUrl) &&
        (!jobState.selfSecUid || authorSecUid !== jobState.selfSecUid)
      ) {
        ctx.log("info", `已定位作者主页，正在跳转：${authorUrl}`);
        await ctx.page.goto(authorUrl, {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        });
        await sleepAbortable(randomBetween(1500, 2200), ctx.signal);
        syncTargetProfileUrl(ctx, ctx.page.url());
        ctx.updatePageInfo({ currentUrl: ctx.page.url() });
      } else {
        await ctx.waitForUser(
          "single_post",
          "当前打开的是单条视频页，请在浏览器窗口手动点击作者头像进入TA的主页，然后点击“我已处理，继续”。"
        );
        syncTargetProfileUrl(ctx, ctx.page.url());
      }
    }

    // Check captcha / login wall
    let signals = await detectCommonPageSignals(ctx.page);
    if (signals.hasCaptcha) {
      await ctx.waitForUser(
        "captcha",
        "抖音触发了安全验证，请在弹出的浏览器窗口中手动完成后点击“我已处理，继续”。"
      );
      await sleepAbortable(1200, ctx.signal);
      syncTargetProfileUrl(ctx, ctx.page.url());
      signals = await detectCommonPageSignals(ctx.page);
    }

    await extractDouyinProfileFromDom(ctx);
    const hasBasicProfile = Boolean(ctx.store.profile.nickname || ctx.store.profile.bio);

    if (signals.hasLoginWall && !hasBasicProfile && ctx.store.sections.posts.items.length === 0) {
      await ctx.waitForUser(
        "login",
        "抖音需要登录后才能查看该主页内容，请在浏览器窗口完成扫码/登录后点击“我已处理，继续”。"
      );
      await sleepAbortable(1500, ctx.signal);
      syncTargetProfileUrl(ctx, ctx.page.url());
    }

    if (
      !isTargetDouyinPage(ctx.page.url(), jobState.targetSecUid, jobState.selfSecUid) &&
      jobState.targetProfileUrl &&
      ctx.page.url() !== jobState.targetProfileUrl
    ) {
      await ensureBackOnTargetProfile(ctx, jobState, "主页");
    }

    if (signals.isNotFound && !hasBasicProfile) {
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
    if (isTargetDouyinPage(ctx.page.url(), jobState.targetSecUid, jobState.selfSecUid)) {
      await extractDouyinProfileFromDom(ctx);
      if (ctx.requestedSections.posts && ctx.store.sections.posts.items.length === 0) {
        const domItems = await extractGenericDomCards(
          ctx.page,
          ['[data-e2e="user-post-list"] li', 'main [data-e2e*="post"] a[href*="/video/"]'],
          "dy_cap",
          undefined,
          ctx.platform
        );
        if (domItems.length > 0) {
          appendSectionItems(ctx, "posts", domItems);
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
