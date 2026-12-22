import type { SocialPlatform } from "@/types/domain";
import {
  detectImageMimeFromMagic,
  isAllowedImageMimeHeader,
  isAllowedVideoMimeHeader,
  isValidVideoMagic,
  validatePlatformMediaUrl,
  type DetectedImageMime,
} from "./media-security";
import { assertHostResolvesToPublicIps } from "./url-server";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const PLATFORM_REFERERS: Record<SocialPlatform, string> = {
  douyin: "https://www.douyin.com/",
  xiaohongshu: "https://www.xiaohongshu.com/",
  weibo: "https://weibo.com/",
};

const MAX_REDIRECT_HOPS = 3;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB
export const IMAGE_TIMEOUT_MS = 8_000;
export const VIDEO_TIMEOUT_MS = 12_000;

export interface FetchSafeMediaOptions {
  url: string;
  platform: SocialPlatform;
  getCookiesForUrl?: (url: URL) => Promise<string | undefined>;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface FetchedSafeImage {
  buffer: Buffer;
  mimeType: DetectedImageMime;
  finalUrl: string;
}

export interface FetchedSafeVideo {
  buffer: Buffer;
  mimeType: string;
  finalUrl: string;
}

async function readStreamWithLimit(
  response: Response,
  maxBytes: number,
  controller: AbortController
): Promise<Buffer> {
  const contentLengthRaw = response.headers.get("content-length");
  if (contentLengthRaw) {
    const declared = Number(contentLengthRaw);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => {});
      controller.abort("size_limit_exceeded");
      throw new Error(`媒体文件大小超出限制（${declared} > ${maxBytes}）`);
    }
  }

  if (!response.body) {
    throw new Error("媒体响应体为空");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        controller.abort("size_limit_exceeded");
        throw new Error(`媒体下载实时大小超出限制（>${maxBytes} 字节）`);
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore lock release errors
    }
  }

  if (totalBytes === 0) {
    throw new Error("媒体下载内容为空");
  }

  return Buffer.concat(chunks, totalBytes);
}

async function fetchWithSafeRedirects(
  options: FetchSafeMediaOptions & {
    acceptHeader: string;
    timeoutMs: number;
    maxBytes: number;
    validateContentType?: (contentType: string | null) => boolean;
    invalidMimeMessage?: (contentType: string | null) => string;
  }
): Promise<{
  buffer: Buffer;
  contentType: string | null;
  finalUrl: string;
}> {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort("timeout");
  }, options.timeoutMs);

  const onExternalAbort = () => {
    controller.abort("cancelled");
  };
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new Error("媒体下载已中止");
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    let currentUrl = options.url;
    let previousProtocol: string | null = null;

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      // Re-validate allowlist and DNS on EVERY hop before making any network request
      const validatedUrl = validatePlatformMediaUrl(currentUrl, options.platform);
      if (previousProtocol === "https:" && validatedUrl.protocol === "http:") {
        throw new Error("已拦截不安全的 HTTPS→HTTP 媒体协议降级");
      }
      await assertHostResolvesToPublicIps(validatedUrl.toString());

      const headers: Record<string, string> = {
        "User-Agent": DEFAULT_USER_AGENT,
        Referer: PLATFORM_REFERERS[options.platform],
        Accept: options.acceptHeader,
      };

      // Attach cookies ONLY over HTTPS after URL passes whitelist + public DNS validation
      if (validatedUrl.protocol === "https:" && options.getCookiesForUrl) {
        try {
          const cookieHeader = await options.getCookiesForUrl(validatedUrl);
          if (cookieHeader && cookieHeader.trim()) {
            headers.Cookie = cookieHeader.trim();
          }
        } catch {
          // Ignore cookie lookup failures safely
        }
      }

      const resp = await fetch(validatedUrl.toString(), {
        method: "GET",
        redirect: "manual",
        headers,
        signal: controller.signal,
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get("location");
        await resp.body?.cancel().catch(() => {});
        if (!location) {
          throw new Error(`媒体重定向缺少 Location（HTTP ${resp.status}）`);
        }
        if (hop >= MAX_REDIRECT_HOPS) {
          throw new Error("媒体重定向次数过多，已拦截");
        }
        let nextUrlObj: URL;
        try {
          nextUrlObj = new URL(location, validatedUrl.toString());
        } catch {
          throw new Error("媒体重定向地址无效");
        }
        if (validatedUrl.protocol === "https:" && nextUrlObj.protocol === "http:") {
          throw new Error("已拦截不安全的 HTTPS→HTTP 媒体重定向降级");
        }
        previousProtocol = validatedUrl.protocol;
        currentUrl = nextUrlObj.toString();
        continue;
      }

      if (!resp.ok) {
        await resp.body?.cancel().catch(() => {});
        throw new Error(`媒体下载失败（HTTP ${resp.status}）`);
      }

      const contentType = resp.headers.get("content-type");
      if (options.validateContentType && !options.validateContentType(contentType)) {
        await resp.body?.cancel().catch(() => {});
        throw new Error(
          options.invalidMimeMessage
            ? options.invalidMimeMessage(contentType)
            : `不支持的媒体 MIME 类型：${contentType || "unknown"}`
        );
      }

      const buffer = await readStreamWithLimit(resp, options.maxBytes, controller);
      return {
        buffer,
        contentType,
        finalUrl: validatedUrl.toString(),
      };
    }

    throw new Error("媒体重定向次数过多，已拦截");
  } catch (err) {
    if (timedOut) {
      throw new Error(`媒体下载超时（>${options.timeoutMs}ms）`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export async function fetchSafePlatformImage(
  options: FetchSafeMediaOptions
): Promise<FetchedSafeImage> {
  const { buffer, contentType, finalUrl } = await fetchWithSafeRedirects({
    ...options,
    acceptHeader: "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5",
    timeoutMs: options.timeoutMs ?? IMAGE_TIMEOUT_MS,
    maxBytes: options.maxBytes ?? MAX_IMAGE_BYTES,
    validateContentType: isAllowedImageMimeHeader,
    invalidMimeMessage: (ct) => `不支持的图片 MIME 类型：${ct || "unknown"}`,
  });

  if (!isAllowedImageMimeHeader(contentType)) {
    throw new Error(`不支持的图片 MIME 类型：${contentType || "unknown"}`);
  }

  const magicMime = detectImageMimeFromMagic(buffer);
  if (!magicMime) {
    throw new Error("图片文件魔数校验未通过");
  }

  return {
    buffer,
    mimeType: magicMime,
    finalUrl,
  };
}

export async function fetchSafePlatformVideo(
  options: FetchSafeMediaOptions
): Promise<FetchedSafeVideo> {
  const { buffer, contentType, finalUrl } = await fetchWithSafeRedirects({
    ...options,
    acceptHeader: "video/mp4,video/webm,video/*;q=0.8,*/*;q=0.1",
    timeoutMs: options.timeoutMs ?? VIDEO_TIMEOUT_MS,
    maxBytes: options.maxBytes ?? MAX_VIDEO_BYTES,
    validateContentType: isAllowedVideoMimeHeader,
    invalidMimeMessage: (ct) => `不支持的视频 MIME 类型：${ct || "unknown"}`,
  });

  if (!isAllowedVideoMimeHeader(contentType)) {
    throw new Error(`不支持的视频 MIME 类型：${contentType || "unknown"}`);
  }

  if (!isValidVideoMagic(buffer)) {
    throw new Error("视频文件魔数校验未通过");
  }

  const normalizedMime = contentType?.split(";")[0]?.trim().toLowerCase() || "video/mp4";
  return {
    buffer,
    mimeType: normalizedMime === "application/mp4" ? "video/mp4" : normalizedMime,
    finalUrl,
  };
}
