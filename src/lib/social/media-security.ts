import type { SocialPlatform } from "@/types/domain";
import { isIpOrLocalHost } from "./url-client";

export const PLATFORM_MEDIA_ALLOWED_DOMAINS: Record<SocialPlatform, readonly string[]> = {
  douyin: [
    "douyinpic.com",
    "douyinvod.com",
    "douyincdn.com",
    "byteimg.com",
    "pstatp.com",
    "snssdk.com",
    "amemv.com",
    "toutiaoimg.com",
    "toutiaovod.com",
    "ibytedtos.com",
    "bytecdn.cn",
    "zjcdn.com",
    "bytevcloudapi.com",
    "ixigua.com",
    "volccdn.com",
  ],
  xiaohongshu: [
    "xhscdn.com",
    "xiaohongshu.com",
  ],
  weibo: [
    "sinaimg.cn",
    "weibocdn.com",
    "weibo.cn",
    "weibo.com",
    "miaopai.com",
  ],
};

export type DetectedImageMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/gif"
  | "image/avif";

const ALLOWED_IMAGE_MIMES = new Set<string>([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

const ALLOWED_VIDEO_MIMES = new Set<string>([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
  "video/3gpp",
  "application/mp4",
]);

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function hostMatchesSuffix(hostname: string, suffix: string): boolean {
  const host = normalizeHostname(hostname);
  const base = normalizeHostname(suffix);
  if (!host || !base) return false;
  return host === base || host.endsWith(`.${base}`);
}

/**
 * Validates that a media URL strictly belongs to the given social platform's
 * allowlisted CDN domains, uses safe protocols, has no credentials or
 * non-default ports, and is not an IP literal or local hostname.
 */
export function validatePlatformMediaUrl(
  rawUrl: string,
  platform: SocialPlatform
): URL {
  if (!rawUrl || typeof rawUrl !== "string") {
    throw new Error("媒体 URL 为空");
  }

  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error("媒体 URL 格式无效");
  }

  const allowHttp = platform === "weibo";
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    throw new Error(`不允许的媒体协议：${url.protocol}`);
  }

  if (url.username || url.password) {
    throw new Error("不允许包含账号密码的媒体 URL");
  }

  if (url.port !== "") {
    throw new Error(`不允许非默认端口的媒体 URL：${url.port}`);
  }

  if (isIpOrLocalHost(url.hostname)) {
    throw new Error(`已拦截 IP 或本地域名媒体地址：${url.hostname}`);
  }

  const allowlist = PLATFORM_MEDIA_ALLOWED_DOMAINS[platform];
  const allowed = allowlist.some((suffix) => hostMatchesSuffix(url.hostname, suffix));
  if (!allowed) {
    throw new Error(`媒体域名不在${platform}白名单内：${url.hostname}`);
  }

  return url;
}

export function isAllowedImageMimeHeader(contentType: string | null): boolean {
  if (!contentType) return false;
  const mime = contentType.split(";")[0]?.trim().toLowerCase() || "";
  if (mime === "image/svg+xml") return false;
  return ALLOWED_IMAGE_MIMES.has(mime);
}

export function isAllowedVideoMimeHeader(contentType: string | null): boolean {
  if (!contentType) return false;
  const mime = contentType.split(";")[0]?.trim().toLowerCase() || "";
  return ALLOWED_VIDEO_MIMES.has(mime);
}

/**
 * Inspects binary magic bytes to identify safe raster image formats.
 * Explicitly never returns image/svg+xml.
 */
export function detectImageMimeFromMagic(buf: Buffer): DetectedImageMime | null {
  if (!buf || buf.length < 4) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }

  // GIF: GIF87a or GIF89a
  if (
    buf.length >= 6 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return "image/gif";
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  // AVIF: ....ftyp(avif|avis) or compatible brand inside ftyp box
  if (buf.length >= 12 && buf.toString("ascii", 4, 8) === "ftyp") {
    const majorBrand = buf.toString("ascii", 8, 12).toLowerCase();
    if (majorBrand === "avif" || majorBrand === "avis") {
      return "image/avif";
    }
    const boxSize = Math.min(buf.length, buf.readUInt32BE(0) || buf.length, 64);
    for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
      const brand = buf.toString("ascii", offset, offset + 4).toLowerCase();
      if (brand === "avif" || brand === "avis") {
        return "image/avif";
      }
    }
  }

  return null;
}

/**
 * Inspects binary magic bytes for MP4/ISO-BMFF (ftyp) or WebM/Matroska (EBML).
 */
export function isValidVideoMagic(buf: Buffer): boolean {
  if (!buf || buf.length < 4) return false;

  // EBML (WebM / MKV): 1A 45 DF A3
  if (
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  ) {
    return true;
  }

  // ISO BMFF (MP4 / MOV / M4V): ftyp box at offset 4
  if (buf.length >= 12 && buf.toString("ascii", 4, 8) === "ftyp") {
    return true;
  }

  return false;
}
