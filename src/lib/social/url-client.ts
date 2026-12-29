import type { SocialPlatform, SocialSectionKey } from "@/types/domain";

export interface SocialPlatformSectionMeta {
  key: SocialSectionKey;
  label: string;
  supported: boolean;
  defaultSelected: boolean;
  hidden?: boolean;
  note?: string;
}

export interface SocialPlatformMeta {
  platform: SocialPlatform;
  label: string;
  shortLabel: string;
  entryHosts: string[];
  allowedHosts: string[];
  sections: Record<SocialSectionKey, SocialPlatformSectionMeta>;
}

export const SOCIAL_PLATFORM_META: Record<SocialPlatform, SocialPlatformMeta> = {
  douyin: {
    platform: "douyin",
    label: "抖音",
    shortLabel: "抖音",
    entryHosts: ["v.douyin.com"],
    allowedHosts: ["douyin.com", "iesdouyin.com", "v.douyin.com"],
    sections: {
      posts: {
        key: "posts",
        label: "作品",
        supported: true,
        defaultSelected: true,
      },
      recommends: {
        key: "recommends",
        label: "推荐",
        supported: true,
        defaultSelected: true,
        note: "仅抖音：对方主动推荐的作品，代表较强的兴趣与价值共鸣信号",
      },
      likes: {
        key: "likes",
        label: "喜欢",
        supported: true,
        defaultSelected: true,
        note: "若对方未公开将自动标为私密，不属于错误",
      },
      favorites: {
        key: "favorites",
        label: "收藏",
        supported: true,
        defaultSelected: true,
        note: "若对方未公开将自动标为私密，不属于错误",
      },
    },
  },
  xiaohongshu: {
    platform: "xiaohongshu",
    label: "小红书",
    shortLabel: "小红书",
    entryHosts: ["xhslink.com"],
    allowedHosts: ["xiaohongshu.com", "xhslink.com"],
    sections: {
      posts: {
        key: "posts",
        label: "笔记",
        supported: true,
        defaultSelected: true,
      },
      recommends: {
        key: "recommends",
        label: "推荐",
        supported: false,
        defaultSelected: false,
        hidden: true,
      },
      likes: {
        key: "likes",
        label: "赞过",
        supported: true,
        defaultSelected: true,
      },
      favorites: {
        key: "favorites",
        label: "收藏",
        supported: true,
        defaultSelected: true,
      },
    },
  },
  weibo: {
    platform: "weibo",
    label: "微博",
    shortLabel: "微博",
    entryHosts: ["t.cn"],
    allowedHosts: [
      "weibo.com",
      "weibo.cn",
      "m.weibo.cn",
      "passport.weibo.com",
      "login.sina.com.cn",
      "passport.sina.com.cn",
      "t.cn",
    ],
    sections: {
      posts: {
        key: "posts",
        label: "微博",
        supported: true,
        defaultSelected: true,
      },
      recommends: {
        key: "recommends",
        label: "推荐",
        supported: false,
        defaultSelected: false,
        hidden: true,
      },
      likes: {
        key: "likes",
        label: "赞",
        supported: true,
        defaultSelected: true,
      },
      favorites: {
        key: "favorites",
        label: "收藏",
        supported: false,
        defaultSelected: false,
        note: "微博个人主页不支持查看他人收藏列表",
      },
    },
  },
};

export const SOCIAL_PLATFORM_LIST: SocialPlatform[] = [
  "douyin",
  "xiaohongshu",
  "weibo",
];

// Explicit allowlist of parameters that must NEVER be stripped per platform
const PROTECTED_QUERY_PARAMS: Record<SocialPlatform, Set<string>> = {
  xiaohongshu: new Set(["xsec_token", "xsec_source", "type", "channel_id"]),
  douyin: new Set(["sec_uid", "sec_user_id", "uid", "user_id", "showTab", "vid"]),
  weibo: new Set(["uid", "id", "tabtype", "containerid", "lfid"]),
};

// Known tracking / share analytics query parameters safe to drop
const TRACKING_PARAM_EXACT = new Set([
  "from",
  "spm",
  "app_version",
  "share_from_user_hidden",
  "apptime",
  "share_id",
  "xhsshare",
  "appuid",
  "author_share",
  "share_token",
  "xhs_share",
  "u_code",
  "iid",
  "did",
  "with_sec_did",
  "timestamp",
  "share_link_id",
  "scene",
  "from_aid",
  "from_ssr",
  "share_sign",
  "share_version",
  "ts",
  "activity_info",
  "tt_from",
  "share_track_info",
  "enter_from",
  "target_id",
  "share_platform",
  "s_trans",
  "s_channel",
  "wm",
  "jump_from",
  "launchid",
  "luicode",
  "featurecode",
  "refer",
  "source",
  "is_from_webapp",
  "sender_device",
  "web_id",
  "fbclid",
  "gclid",
  "msclkid",
  "spm_id_from",
  "vd_source",
  "bsource",
  "is_all",
  "sudaref",
  "display",
  "retcode",
  "t",
]);

function isTrackingParam(key: string, platform: SocialPlatform): boolean {
  const lower = key.toLowerCase();
  if (PROTECTED_QUERY_PARAMS[platform].has(key)) return false;
  if (PROTECTED_QUERY_PARAMS[platform].has(lower)) return false;
  if (lower.startsWith("utm_")) return true;
  if (lower.startsWith("share_")) return true;
  return TRACKING_PARAM_EXACT.has(lower);
}

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function hostMatchesDomain(hostname: string, domain: string): boolean {
  const host = normalizeHostname(hostname);
  const base = normalizeHostname(domain);
  if (!host || !base) return false;
  return host === base || host.endsWith(`.${base}`);
}

export function isIpOrLocalHost(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return true;

  // Local / internal hostnames
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }

  // IPv6 literals (after stripping brackets)
  if (host.includes(":")) return true;

  // IPv4 dotted decimal literals (block all IP literals regardless of range)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;

  // Obfuscated integer / hex / octal IPv4 literals (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) return true;

  return false;
}

export function isAllowedNavigationHost(
  hostname: string,
  platform: SocialPlatform
): boolean {
  if (isIpOrLocalHost(hostname)) return false;
  const meta = SOCIAL_PLATFORM_META[platform];
  return meta.allowedHosts.some((domain) => hostMatchesDomain(hostname, domain));
}

export function detectPlatformFromHost(hostname: string): SocialPlatform | null {
  if (isIpOrLocalHost(hostname)) return null;
  for (const platform of SOCIAL_PLATFORM_LIST) {
    if (isAllowedNavigationHost(hostname, platform)) {
      return platform;
    }
  }
  return null;
}

export function isAllowedPlatformUrl(
  urlString: string,
  platform?: SocialPlatform
): boolean {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (url.port !== "") return false;
  if (isIpOrLocalHost(url.hostname)) return false;

  if (platform) {
    return isAllowedNavigationHost(url.hostname, platform);
  }
  return detectPlatformFromHost(url.hostname) !== null;
}

export function isShortLinkUrl(urlString: string, platform: SocialPlatform): boolean {
  try {
    const url = new URL(urlString);
    return SOCIAL_PLATFORM_META[platform].entryHosts.some((host) =>
      hostMatchesDomain(url.hostname, host)
    );
  } catch {
    return false;
  }
}

export function detectSinglePostHint(
  urlString: string,
  platform: SocialPlatform
): boolean {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }
  const p = url.pathname.toLowerCase();
  if (platform === "douyin") {
    return (
      p.includes("/video/") ||
      p.includes("/note/") ||
      p.includes("/slides/") ||
      p.includes("/share/video/") ||
      p.includes("/share/note/") ||
      url.searchParams.has("modal_id")
    );
  }
  if (platform === "xiaohongshu") {
    return (
      p.includes("/explore/") ||
      p.includes("/discovery/item/") ||
      p.includes("/search_result/")
    );
  }
  if (platform === "weibo") {
    if (p.includes("/detail/") || p.includes("/status/")) {
      return true;
    }
    const legacyMatch = url.pathname.match(/^\/(\d+)\/([a-z0-9]+)(?:\/|$)/i);
    if (legacyMatch && legacyMatch[2]) {
      const sub = legacyMatch[2].toLowerCase();
      return !WEIBO_PROFILE_SUBPATHS.has(sub);
    }
    return false;
  }
  return false;
}

const AUTH_OR_CHALLENGE_EXACT_HOSTS = [
  "passport.weibo.com",
  "passport.weibo.cn",
  "login.sina.com.cn",
  "passport.sina.com.cn",
  "sso.douyin.com",
  "sec.douyin.com",
] as const;

const AUTH_OR_CHALLENGE_PATH_RE =
  /(?:^|\/)(?:visitor\/visitor|visitor|login|newlogin|passport|captcha|verifycenter|website-login)(?:\/|$)/i;

function upgradeInsecurePlatformUrl(
  urlString: string,
  platform?: SocialPlatform
): string {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return urlString;
  }
  if (url.protocol !== "http:") return urlString;
  if (url.username || url.password || url.port !== "") return urlString;
  if (isIpOrLocalHost(url.hostname)) return urlString;

  const targetPlatform = platform ?? detectPlatformFromHost(url.hostname);
  if (
    targetPlatform !== "douyin" &&
    targetPlatform !== "xiaohongshu" &&
    !(targetPlatform === "weibo" && hostMatchesDomain(url.hostname, "weibo.com"))
  ) {
    return urlString;
  }
  if (!isAllowedNavigationHost(url.hostname, targetPlatform)) {
    return urlString;
  }
  url.protocol = "https:";
  return url.toString();
}

export function isAuthOrChallengeSocialUrl(
  urlString: string,
  _platform?: SocialPlatform
): boolean {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }

  const host = normalizeHostname(url.hostname);
  if (!host) return false;

  if (
    AUTH_OR_CHALLENGE_EXACT_HOSTS.some((domain) => hostMatchesDomain(host, domain))
  ) {
    return true;
  }
  if (
    host.startsWith("passport.") ||
    host.startsWith("login.") ||
    host.startsWith("sso.") ||
    host.startsWith("verify.")
  ) {
    return true;
  }

  return AUTH_OR_CHALLENGE_PATH_RE.test(url.pathname);
}

export function isCanonicalDesktopProfileUrl(
  urlString: string,
  platform: SocialPlatform
): boolean {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password || url.port !== "") return false;
  if (isIpOrLocalHost(url.hostname)) return false;
  if (isAuthOrChallengeSocialUrl(urlString, platform)) return false;
  if (detectSinglePostHint(urlString, platform)) return false;

  const host = normalizeHostname(url.hostname);
  if (platform === "douyin") {
    if (host !== "www.douyin.com") return false;
    const m = url.pathname.match(/^\/user\/([A-Za-z0-9_-]+)\/?$/);
    return Boolean(m && m[1].toLowerCase() !== "self");
  }
  if (platform === "weibo") {
    if (host !== "weibo.com") return false;
    if (/^\/u\/\d{5,}\/?$/.test(url.pathname)) return true;
    const nameMatch = url.pathname.match(/^\/n\/([^/?#\\@]+)\/?$/);
    if (!nameMatch?.[1]) return false;
    try {
      const decoded = decodeURIComponent(nameMatch[1]);
      return Boolean(decoded && !decoded.includes(".."));
    } catch {
      return false;
    }
  }
  if (platform === "xiaohongshu") {
    if (host !== "www.xiaohongshu.com") return false;
    return /^\/user\/profile\/[a-f0-9]+\/?$/i.test(url.pathname);
  }
  return false;
}

export function normalizePlatformProfileUrl(
  urlString: string,
  platform: SocialPlatform
): string {
  const upgraded = upgradeInsecurePlatformUrl(urlString, platform);
  let cleanedUrl: string;
  try {
    cleanedUrl = cleanSocialTrackingParams(upgraded, platform).cleanedUrl;
  } catch {
    return upgraded;
  }

  let url: URL;
  try {
    url = new URL(cleanedUrl);
  } catch {
    return cleanedUrl;
  }

  if (!isAllowedPlatformUrl(cleanedUrl, platform)) {
    return cleanedUrl;
  }

  // Never rewrite login / visitor / challenge callbacks back to profile URLs
  if (isAuthOrChallengeSocialUrl(cleanedUrl, platform)) {
    return cleanedUrl;
  }

  const host = normalizeHostname(url.hostname);
  let candidate = cleanedUrl;

  if (platform === "douyin") {
    if (hostMatchesDomain(host, "iesdouyin.com")) {
      const shareVideoMatch = url.pathname.match(/^\/share\/video\/(\d+)\/?$/);
      if (shareVideoMatch?.[1]) {
        candidate = `https://www.douyin.com/video/${shareVideoMatch[1]}`;
        return isAllowedPlatformUrl(candidate, platform) ? candidate : cleanedUrl;
      }
      const shareNoteMatch = url.pathname.match(
        /^\/share\/(?:note|slides)\/(\d+)\/?$/
      );
      if (shareNoteMatch?.[1]) {
        candidate = `https://www.douyin.com/note/${shareNoteMatch[1]}`;
        return isAllowedPlatformUrl(candidate, platform) ? candidate : cleanedUrl;
      }
    }

    if (
      detectSinglePostHint(cleanedUrl, "douyin") ||
      /^\/(?:aweme|api)(?:\/|$)/i.test(url.pathname)
    ) {
      return cleanedUrl;
    }

    // Rule A: /share/user/<sec_uid> on douyin.com or iesdouyin.com
    if (
      hostMatchesDomain(host, "douyin.com") ||
      hostMatchesDomain(host, "iesdouyin.com")
    ) {
      const shareUserMatch = url.pathname.match(/\/share\/user\/([A-Za-z0-9_-]+)/);
      if (shareUserMatch?.[1]) {
        const pathId = shareUserMatch[1];
        const querySecUid = (
          url.searchParams.get("sec_uid") ||
          url.searchParams.get("sec_user_id") ||
          ""
        ).trim();
        if (
          /^\d+$/.test(pathId) &&
          querySecUid &&
          /^[A-Za-z0-9_-]+$/.test(querySecUid) &&
          querySecUid.toLowerCase() !== "self" &&
          !/^\d+$/.test(querySecUid)
        ) {
          candidate = `https://www.douyin.com/user/${querySecUid}`;
          return isAllowedPlatformUrl(candidate, platform) ? candidate : cleanedUrl;
        }
        if (pathId.toLowerCase() !== "self") {
          candidate = `https://www.douyin.com/user/${pathId}`;
          return isAllowedPlatformUrl(candidate, platform) ? candidate : cleanedUrl;
        }
      }
    }

    // Rule B: sec_uid / sec_user_id query param on mobile / share routes only
    if (
      hostMatchesDomain(host, "iesdouyin.com") ||
      host === "m.douyin.com" ||
      /^\/share\/(?:user|profile)(?:\/|$)/i.test(url.pathname)
    ) {
      const secUid = (
        url.searchParams.get("sec_uid") ||
        url.searchParams.get("sec_user_id") ||
        ""
      ).trim();
      if (
        secUid &&
        /^[A-Za-z0-9_-]+$/.test(secUid) &&
        secUid.toLowerCase() !== "self"
      ) {
        candidate = `https://www.douyin.com/user/${secUid}`;
      }
    }
  } else if (platform === "weibo") {
    if (detectSinglePostHint(cleanedUrl, "weibo")) {
      return cleanedUrl;
    }
    if (
      (hostMatchesDomain(host, "m.weibo.cn") ||
        hostMatchesDomain(host, "weibo.cn")) &&
      !hostMatchesDomain(host, "passport.weibo.cn")
    ) {
      const mobileUserMatch = url.pathname.match(/^\/(?:u|profile)\/(\d{5,})\/?$/);
      if (mobileUserMatch?.[1]) {
        candidate = `https://weibo.com/u/${mobileUserMatch[1]}`;
      } else {
        const containerPathMatch = url.pathname.match(
          /^\/p\/(?:100505|107603)(\d{5,})(?:\/(?:home|weibo|album|info))?\/?$/i
        );
        if (containerPathMatch?.[1]) {
          candidate = `https://weibo.com/u/${containerPathMatch[1]}`;
        } else if (/^\/p\/index\/?$/i.test(url.pathname)) {
          const containerId = url.searchParams.get("containerid")?.trim() || "";
          const cm = containerId.match(/^(?:100505|107603)(\d{5,})/i);
          if (cm?.[1]) {
            candidate = `https://weibo.com/u/${cm[1]}`;
          }
        } else if (host === "weibo.cn") {
          const rootUidMatch = url.pathname.match(/^\/(\d{5,})\/?$/);
          if (rootUidMatch?.[1]) {
            candidate = `https://weibo.com/u/${rootUidMatch[1]}`;
          }
        }

        if (candidate === cleanedUrl) {
          const nameMatch = url.pathname.match(/^\/n\/([^/?#\\@]+)\/?$/);
          if (nameMatch?.[1]) {
            try {
              const decoded = decodeURIComponent(nameMatch[1]);
              if (
                decoded &&
                !decoded.includes("..") &&
                !decoded.includes("/") &&
                !decoded.includes("\\") &&
                !decoded.includes("@")
              ) {
                candidate = `https://weibo.com/n/${encodeURIComponent(decoded)}`;
              }
            } catch {
              // Keep cleanedUrl on malformed percent encoding
            }
          }
        }
      }
    }
  } else if (platform === "xiaohongshu") {
    if (detectSinglePostHint(cleanedUrl, "xiaohongshu")) {
      return cleanedUrl;
    }
    const directMatch =
      host === "m.xiaohongshu.com" || host === "xiaohongshu.com"
        ? url.pathname.match(/^\/(?:h5\/)?user\/profile\/([a-f0-9]+)\/?$/i)
        : null;
    const h5SubdomainMatch =
      !directMatch && hostMatchesDomain(host, "xiaohongshu.com")
        ? url.pathname.match(/^\/h5\/user\/profile\/([a-f0-9]+)\/?$/i)
        : null;
    const uid = directMatch?.[1] || h5SubdomainMatch?.[1];
    if (uid) {
      const out = new URL(cleanedUrl);
      out.protocol = "https:";
      out.hostname = "www.xiaohongshu.com";
      out.pathname = `/user/profile/${uid}`;
      out.hash = "";
      candidate = out.toString();
    }
  }

  return isAllowedPlatformUrl(candidate, platform) ? candidate : cleanedUrl;
}

export function cleanSocialTrackingParams(
  urlString: string,
  platform: SocialPlatform
): { cleanedUrl: string; removedCount: number } {
  const url = new URL(urlString);
  const toDelete: string[] = [];
  for (const key of url.searchParams.keys()) {
    if (isTrackingParam(key, platform)) {
      toDelete.push(key);
    }
  }
  for (const key of toDelete) {
    url.searchParams.delete(key);
  }
  return { cleanedUrl: url.toString(), removedCount: toDelete.length };
}

const WEIBO_PROFILE_SUBPATHS = new Set([
  "profile",
  "fans",
  "follow",
  "home",
  "info",
]);

const TRAILING_PUNCT_RE = /[，。、；：！？）》】」』”’.,;:!?)}\]>'"`~\s]+$/;

export function extractSocialUrlsFromText(inputText: string): string[] {
  if (!inputText) return [];
  const matches = inputText.match(/https?:\/\/[^\s<>"'`\u3000]+/gi) || [];
  const seen = new Set<string>();
  const results: string[] = [];

  for (const raw of matches) {
    let cleaned = raw.trim().replace(TRAILING_PUNCT_RE, "").trim();
    // Preserve CJK characters in normal URL paths (e.g. Weibo custom paths);
    // only trim directly-appended CJK share text on known short-link entry hosts.
    try {
      const probe = new URL(cleaned);
      const isEntryShortHost = SOCIAL_PLATFORM_LIST.some((pl) =>
        SOCIAL_PLATFORM_META[pl].entryHosts.some((h) =>
          hostMatchesDomain(probe.hostname, h)
        )
      );
      if (isEntryShortHost) {
        const cjkTail = cleaned.match(/^(https?:\/\/[^\u4e00-\u9fff]+)/i);
        if (cjkTail && cjkTail[1]) {
          cleaned = cjkTail[1].replace(TRAILING_PUNCT_RE, "").trim();
        }
      }
    } catch {
      // Keep cleaned for validation below
    }
    if (!cleaned || seen.has(cleaned)) continue;
    try {
      const u = new URL(cleaned);
      if (u.protocol === "http:" || u.protocol === "https:") {
        seen.add(cleaned);
        results.push(cleaned);
      }
    } catch {
      // Skip invalid URL fragment
    }
  }

  return results;
}

export interface ParsedSocialUrl {
  platform: SocialPlatform;
  originalUrl: string;
  cleanedUrl: string;
  removedTrackingParamsCount: number;
  isShortLink: boolean;
  isSinglePostHint: boolean;
  extractedFromShareText: boolean;
}

export interface SocialInputParseResult {
  rawText: string;
  candidates: string[];
  selectedIndex: number;
  parsed: ParsedSocialUrl | null;
  error?: string;
}

export function parseSocialInput(
  inputText: string,
  selectedIndex = 0
): SocialInputParseResult {
  const rawText = inputText ?? "";
  const candidates = extractSocialUrlsFromText(rawText);

  if (candidates.length === 0) {
    return {
      rawText,
      candidates: [],
      selectedIndex: 0,
      parsed: null,
      error: "未识别到有效的 http/https 链接，请粘贴抖音、小红书或微博主页链接或分享口令。",
    };
  }

  const safeIndex =
    Number.isInteger(selectedIndex) &&
    selectedIndex >= 0 &&
    selectedIndex < candidates.length
      ? selectedIndex
      : 0;

  const originalUrl = candidates[safeIndex];
  let urlObj: URL;
  try {
    urlObj = new URL(originalUrl);
  } catch {
    return {
      rawText,
      candidates,
      selectedIndex: safeIndex,
      parsed: null,
      error: "链接格式无效，请检查后重试。",
    };
  }

  if (urlObj.protocol !== "http:" && urlObj.protocol !== "https:") {
    return {
      rawText,
      candidates,
      selectedIndex: safeIndex,
      parsed: null,
      error: "仅支持 http 或 https 链接。",
    };
  }

  if (urlObj.username || urlObj.password) {
    return {
      rawText,
      candidates,
      selectedIndex: safeIndex,
      parsed: null,
      error: "不允许包含账号密码信息的链接。",
    };
  }

  if (urlObj.port !== "") {
    return {
      rawText,
      candidates,
      selectedIndex: safeIndex,
      parsed: null,
      error: "仅允许标准 80/443 端口的公开主页链接。",
    };
  }

  if (isIpOrLocalHost(urlObj.hostname)) {
    return {
      rawText,
      candidates,
      selectedIndex: safeIndex,
      parsed: null,
      error: "出于安全考虑，不允许访问本地地址或 IP 地址。",
    };
  }

  const platform = detectPlatformFromHost(urlObj.hostname);
  if (!platform || !isAllowedPlatformUrl(originalUrl, platform)) {
    return {
      rawText,
      candidates,
      selectedIndex: safeIndex,
      parsed: null,
      error: "暂不支持该域名。目前仅支持抖音、小红书、微博主页或官方短链。",
    };
  }

  const upgradedUrl = upgradeInsecurePlatformUrl(originalUrl, platform);
  const { cleanedUrl, removedCount } = cleanSocialTrackingParams(
    upgradedUrl,
    platform
  );

  return {
    rawText,
    candidates,
    selectedIndex: safeIndex,
    parsed: {
      platform,
      originalUrl,
      cleanedUrl,
      removedTrackingParamsCount: removedCount,
      isShortLink: isShortLinkUrl(cleanedUrl, platform),
      isSinglePostHint: detectSinglePostHint(cleanedUrl, platform),
      extractedFromShareText: rawText.trim() !== originalUrl.trim(),
    },
  };
}
