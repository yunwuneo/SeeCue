import { AppHttpError } from "@/lib/http";

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseSafeHostHeader(
  rawHost: string | null,
  protocol: "http:" | "https:" = "http:"
): { host: string; hostname: string } | null {
  if (!rawHost) return null;
  const trimmed = rawHost.trim();
  if (!trimmed || /[\s@/\\?#]/.test(trimmed)) return null;
  try {
    const parsed = new URL(`${protocol}//${trimmed}`);
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      return null;
    }
    return {
      host: parsed.host.toLowerCase(),
      hostname: parsed.hostname.toLowerCase(),
    };
  } catch {
    return null;
  }
}

function getNormalizedRequestHost(
  request: Request,
  protocol: "http:" | "https:"
): string | null {
  const parsed = parseSafeHostHeader(request.headers.get("host"), protocol);
  return parsed ? parsed.host : null;
}

function assertUrlHeaderMatchesHost(
  headerValue: string,
  request: Request,
  headerName: "Origin" | "Referer"
): void {
  let parsed: URL;
  try {
    parsed = new URL(headerValue.trim());
  } catch {
    throw new AppHttpError(
      403,
      `已拒绝非法 ${headerName} 来源请求。`,
      "forbidden_origin"
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppHttpError(
      403,
      `已拒绝非 HTTP(S) 协议的 ${headerName} 来源请求。`,
      "forbidden_origin"
    );
  }

  const expectedHost = getNormalizedRequestHost(request, parsed.protocol);
  if (!expectedHost || parsed.host.toLowerCase() !== expectedHost) {
    throw new AppHttpError(
      403,
      `已拒绝跨源 ${headerName} 请求。`,
      "forbidden_origin"
    );
  }
}

export function isWebEnvEditEnabled(): boolean {
  const raw = process.env.NEWMEET_WEB_ENV_EDIT;
  if (raw === undefined) return true;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "false" || normalized === "0") {
    return false;
  }
  return true;
}

export function isLoopbackHostHeader(request: Request): boolean {
  const parsed = parseSafeHostHeader(request.headers.get("host"), "http:");
  if (!parsed) return false;
  return LOOPBACK_HOSTNAMES.has(parsed.hostname);
}

export function assertSettingsReadAllowed(request: Request): void {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new AppHttpError(
      403,
      "已拒绝非同源的跨站/跨端口读取环境配置。",
      "forbidden_origin"
    );
  }

  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  if (origin !== null) {
    assertUrlHeaderMatchesHost(origin, request, "Origin");
  } else if (referer !== null) {
    assertUrlHeaderMatchesHost(referer, request, "Referer");
  }
}

export function assertSameOriginWriteHeaders(request: Request): void {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new AppHttpError(
      403,
      "已拒绝非同源的跨站/跨端口写请求。",
      "forbidden_origin"
    );
  }

  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  if (origin !== null) {
    assertUrlHeaderMatchesHost(origin, request, "Origin");
  } else if (referer !== null) {
    assertUrlHeaderMatchesHost(referer, request, "Referer");
  } else if (request.headers.get("sec-fetch-mode") !== null) {
    throw new AppHttpError(
      403,
      "浏览器写请求缺少 Origin 或 Referer 来源头，已拒绝。",
      "forbidden_origin"
    );
  }
}

export function assertSettingsWriteAllowed(
  request: Request,
  options?: { checkEditable?: boolean }
): void {
  if (options?.checkEditable !== false && !isWebEnvEditEnabled()) {
    throw new AppHttpError(
      403,
      "当前服务已通过 NEWMEET_WEB_ENV_EDIT=false 锁定 Web 端环境配置修改。",
      "env_edit_disabled"
    );
  }

  const contentTypeRaw = request.headers.get("content-type") || "";
  const mediaType = contentTypeRaw.split(";")[0]?.trim().toLowerCase() || "";
  if (mediaType !== "application/json") {
    throw new AppHttpError(
      415,
      "仅接受 application/json 请求",
      "unsupported_media_type"
    );
  }

  assertSameOriginWriteHeaders(request);
}

export function assertSettingsBinaryWriteAllowed(request: Request): void {
  const contentTypeRaw = request.headers.get("content-type") || "";
  const mediaType = contentTypeRaw.split(";")[0]?.trim().toLowerCase() || "";
  if (
    mediaType !== "multipart/form-data" &&
    mediaType !== "application/octet-stream"
  ) {
    throw new AppHttpError(
      415,
      "仅接受 multipart/form-data 或 application/octet-stream 备份文件上传",
      "unsupported_media_type"
    );
  }

  assertSameOriginWriteHeaders(request);
}

export function assertSameOriginOptionalJsonWriteAllowed(request: Request): void {
  const contentTypeRaw = request.headers.get("content-type")?.trim() || "";
  if (contentTypeRaw) {
    const mediaType = contentTypeRaw.split(";")[0]?.trim().toLowerCase() || "";
    if (mediaType !== "application/json") {
      throw new AppHttpError(
        415,
        "仅接受 application/json 请求",
        "unsupported_media_type"
      );
    }
  }

  assertSameOriginWriteHeaders(request);
}
