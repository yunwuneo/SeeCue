import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { AppHttpError } from "@/lib/http";
import type { SocialPlatform } from "@/types/domain";
import {
  cleanSocialTrackingParams,
  detectSinglePostHint,
  isAllowedPlatformUrl,
  isShortLinkUrl,
  parseSocialInput,
  SOCIAL_PLATFORM_META,
} from "./url-client";

const RESOLVE_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAX_REDIRECT_HOPS = 5;
const HOP_TIMEOUT_MS = 5000;

function isProxyFakeIpv4(a: number, b: number): boolean {
  // RFC 2544 (198.18.0.0/15) is the standard Fake-IP DNS pool used by
  // local TUN proxies (Clash / Mihomo / Sing-box / Surge / Shadowrocket).
  // Literal IP URLs are already blocked upfront by isAllowedPlatformUrl;
  // only DNS results for allowlisted platform domains reach this check.
  return a === 198 && (b === 18 || b === 19);
}

function isAllowedResolvedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((s) => Number(s));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b, c] = parts;
  if (isProxyFakeIpv4(a, b)) return true;
  if (a === 0) return false; // 0.0.0.0/8
  if (a === 10) return false; // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT / Tailscale
  if (a === 127) return false; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return false; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12 private
  if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24 IETF
  if (a === 192 && b === 0 && c === 2) return false; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return false; // 192.168.0.0/16 private
  if (a === 198 && b === 51 && c === 100) return false; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return false; // multicast, reserved & broadcast
  return true;
}

function expandIpv6Groups(ip: string): number[] | null {
  const lower = ip.toLowerCase();
  const doubleColonParts = lower.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const octets = token.split(".").map((s) => Number(s));
        if (
          octets.length !== 4 ||
          octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
        ) {
          return null;
        }
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        out.push(Number.parseInt(token, 16));
      }
    }
    return out;
  };

  const left = parseSide(doubleColonParts[0]);
  const right = doubleColonParts.length === 2 ? parseSide(doubleColonParts[1]) : [];
  if (!left || !right) return null;

  if (doubleColonParts.length === 1) {
    return left.length === 8 ? left : null;
  }
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isAllowedResolvedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/%.*$/, "");
  const version = isIP(ip);
  if (version === 4) {
    return isAllowedResolvedIpv4(ip);
  }
  if (version === 6) {
    const groups = expandIpv6Groups(ip);
    if (!groups) return false;

    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

    // Handle IPv4-mapped IPv6 (::ffff:a.b.c.d)
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
      const mappedIp = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
      return isAllowedResolvedIpv4(mappedIp);
    }

    // Allow fc00::/18 IPv6 Fake-IP pool used by Mihomo / Sing-box TUN mode
    // (strictly disjoint from AWS metadata fd00:ec2::254 and general ULA fd00::/8)
    if (g0 === 0xfc00 && (g1 & 0xc000) === 0) {
      return true;
    }

    // Reject unspecified, loopback, NAT64, ULA, link-local, multicast,
    // documentation, discard-only, 6to4, and Teredo — allow only global unicast (2000::/3).
    if (g0 < 0x2000 || g0 > 0x3fff) return false;
    if (g0 === 0x2002) return false; // 2002::/16 (6to4)
    if (g0 === 0x2001 && (g1 === 0x0db8 || g1 === 0x0000)) return false; // documentation / Teredo
    return true;
  }
  return false;
}

export async function assertHostResolvesToPublicIps(urlString: string): Promise<void> {
  const url = new URL(urlString);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new AppHttpError(
      400,
      `域名解析失败，已拦截访问：${hostname}`,
      "invalid_url"
    );
  }
  if (!records || records.length === 0) {
    throw new AppHttpError(
      400,
      `未能解析到公网地址，已拦截访问：${hostname}`,
      "invalid_url"
    );
  }
  for (const rec of records) {
    if (!isAllowedResolvedIp(rec.address)) {
      throw new AppHttpError(
        400,
        `检测到目标域名 ${hostname} 解析到了非公网地址（${rec.address}），已拦截访问`,
        "invalid_url"
      );
    }
  }
}

export interface ResolvedSocialUrl {
  platform: SocialPlatform;
  inputUrl: string;
  cleanedInputUrl: string;
  resolvedUrl: string;
  isShortLink: boolean;
  isSinglePostHint: boolean;
  removedTrackingParamsCount: number;
  warnings: string[];
}

function normalizePlatformProfileUrl(
  urlString: string,
  platform: SocialPlatform
): string {
  const { cleanedUrl } = cleanSocialTrackingParams(urlString, platform);
  let url: URL;
  try {
    url = new URL(cleanedUrl);
  } catch {
    return cleanedUrl;
  }

  const host = url.hostname.toLowerCase();

  if (platform === "douyin") {
    // iesdouyin.com/share/user/<sec_uid> -> https://www.douyin.com/user/<sec_uid>
    const shareUserMatch = url.pathname.match(/\/share\/user\/([A-Za-z0-9_-]+)/);
    if (shareUserMatch && shareUserMatch[1]) {
      return `https://www.douyin.com/user/${shareUserMatch[1]}`;
    }
    // Any douyin/iesdouyin non-single-post URL carrying sec_uid query param
    const secUid = url.searchParams.get("sec_uid")?.trim();
    if (
      secUid &&
      (host.endsWith("iesdouyin.com") || host.endsWith("douyin.com")) &&
      !detectSinglePostHint(cleanedUrl, "douyin") &&
      /^[A-Za-z0-9_-]+$/.test(secUid)
    ) {
      return `https://www.douyin.com/user/${secUid}`;
    }
    return cleanedUrl;
  }

  if (platform === "xiaohongshu") {
    // Preserve xsec_token and xsec_source completely (already protected by cleanSocialTrackingParams)
    return cleanedUrl;
  }

  if (platform === "weibo") {
    // m.weibo.cn/u/<uid> or m.weibo.cn/profile/<uid> -> https://weibo.com/u/<uid>
    if (host === "m.weibo.cn" || host.endsWith(".m.weibo.cn")) {
      const mobileUserMatch = url.pathname.match(/^\/(?:u|profile)\/(\d+)\/?$/);
      if (mobileUserMatch && mobileUserMatch[1]) {
        return `https://weibo.com/u/${mobileUserMatch[1]}`;
      }
    }
    return cleanedUrl;
  }

  return cleanedUrl;
}

export async function resolveAndNormalizeSocialUrl(
  inputText: string,
  selectedIndex = 0
): Promise<ResolvedSocialUrl> {
  const parseResult = parseSocialInput(inputText, selectedIndex);
  if (!parseResult.parsed) {
    throw new AppHttpError(
      400,
      parseResult.error || "无效的社交媒体主页链接",
      "invalid_url"
    );
  }

  const { parsed } = parseResult;
  const warnings: string[] = [];
  let currentUrl = parsed.cleanedUrl;

  if (parsed.isShortLink) {
    const isWeiboGenericShortLink = parsed.platform === "weibo";
    let resolvedFinal = false;

    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
      if (!isAllowedPlatformUrl(currentUrl, parsed.platform)) {
        const label = SOCIAL_PLATFORM_META[parsed.platform].label;
        throw new AppHttpError(
          400,
          `短链接跳转到了非${label}域名，已拦截`,
          "invalid_url"
        );
      }

      // Resolve DNS and enforce public unicast IPs before every hop fetch
      await assertHostResolvesToPublicIps(currentUrl);

      let resp: Response;
      try {
        resp = await fetch(currentUrl, {
          method: "GET",
          redirect: "manual",
          headers: {
            "User-Agent": RESOLVE_UA,
            Accept:
              "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9",
          },
          signal: AbortSignal.timeout(HOP_TIMEOUT_MS),
        });
      } catch (err) {
        if (isWeiboGenericShortLink) {
          throw new AppHttpError(
            400,
            `微博短链预解析失败，出于安全考虑已拦截，请直接使用微博主页完整链接 (${err instanceof Error ? err.message : "unknown"})`,
            "invalid_url"
          );
        }
        warnings.push(
          `短链接预解析超时或网络受限，将在内建浏览器中直接打开 (${err instanceof Error ? err.message : "unknown"})`
        );
        resolvedFinal = true;
        break;
      }

      const location = resp.headers.get("location");
      // Always cancel body to avoid leaking open connections
      await resp.body?.cancel().catch(() => {});

      if (resp.status >= 300 && resp.status < 400 && location) {
        let nextUrl: string;
        try {
          nextUrl = new URL(location, currentUrl).toString();
        } catch {
          throw new AppHttpError(400, "短链接返回了无效的重定向地址", "invalid_url");
        }

        if (!isAllowedPlatformUrl(nextUrl, parsed.platform)) {
          const label = SOCIAL_PLATFORM_META[parsed.platform].label;
          throw new AppHttpError(
            400,
            `短链接跳转到了非${label}域名，已拦截`,
            "invalid_url"
          );
        }

        currentUrl = nextUrl;
        continue;
      }

      // 200 (likely JS redirect on v.douyin.com / xhslink.com) or other final status
      resolvedFinal = true;
      break;
    }

    if (!resolvedFinal) {
      throw new AppHttpError(400, "短链接跳转次数过多，已拦截", "invalid_url");
    }

    // Never allow the browser to open an unresolved generic t.cn link
    if (isWeiboGenericShortLink && isShortLinkUrl(currentUrl, "weibo")) {
      throw new AppHttpError(
        400,
        "短链接未跳转到有效的微博正式域名，已拦截，请粘贴微博主页完整链接",
        "invalid_url"
      );
    }
  }

  const normalizedUrl = normalizePlatformProfileUrl(currentUrl, parsed.platform);
  if (!isAllowedPlatformUrl(normalizedUrl, parsed.platform)) {
    const label = SOCIAL_PLATFORM_META[parsed.platform].label;
    throw new AppHttpError(
      400,
      `解析后的链接不属于${label}允许的域名，已拦截`,
      "invalid_url"
    );
  }

  return {
    platform: parsed.platform,
    inputUrl: parsed.originalUrl,
    cleanedInputUrl: parsed.cleanedUrl,
    resolvedUrl: normalizedUrl,
    isShortLink: parsed.isShortLink,
    isSinglePostHint: detectSinglePostHint(normalizedUrl, parsed.platform),
    removedTrackingParamsCount: parsed.removedTrackingParamsCount,
    warnings,
  };
}
