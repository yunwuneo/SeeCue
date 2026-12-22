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
  douyin: new Set(["sec_uid", "uid", "user_id", "showTab", "vid"]),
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

  const { cleanedUrl, removedCount } = cleanSocialTrackingParams(
    originalUrl,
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
