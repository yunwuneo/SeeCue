/**
 * Safe crash diagnostic report builder with strict secret/PII redaction.
 * Zero `node:*` imports.
 */

import { APP_VERSION } from "@/content/about-privacy";
import { getClientRuntimePlatform } from "@/lib/api-client";

const MAX_REPORT_LENGTH = 2000;

export function redactSensitiveText(raw: string): string {
  if (!raw) return "";
  let s = raw;
  // Data URLs / base64 image payloads
  s = s.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, "[IMAGE_DATA_REDACTED]");
  // Long raw base64 blobs
  s = s.replace(/(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{120,}={0,2}(?![A-Za-z0-9+/])/g, "[BASE64_REDACTED]");
  // URL userinfo (scheme://user:pass@ or scheme://user@)
  s = s.replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/\s:@]+(?::[^/\s@]*)?@/g, "$1[USERINFO_REDACTED]@");
  // api_key / api-key / apikey key-value pairs
  s = s.replace(/(["']?\bapi[_-]?key["']?\s*[:=]\s*["']?)[^\s"',;}&)]+/gi, "$1[API_KEY_REDACTED]");
  // API keys (sk-..., rk-..., pk-..., AIza..., gsk_..., Zhipu <hex>.<secret>)
  s = s.replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}\b/gi, "[API_KEY_REDACTED]");
  s = s.replace(/\bAIza[A-Za-z0-9_-]{20,}\b/g, "[API_KEY_REDACTED]");
  s = s.replace(/\bgsk_[A-Za-z0-9_-]{16,}\b/g, "[API_KEY_REDACTED]");
  s = s.replace(/\b[0-9a-f]{24,64}\.[A-Za-z0-9_-]{12,64}\b/gi, "[API_KEY_REDACTED]");
  // Bearer tokens
  s = s.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [TOKEN_REDACTED]");
  // URL query strings & hash fragments
  s = s.replace(/(https?:\/\/[^\s?#]+)[?#][^\s"')]*/gi, "$1[QUERY_REDACTED]");
  // file:/// URLs
  s = s.replace(/file:\/\/\/[^\s"')]+/gi, "[LOCAL_PATH_REDACTED]");
  // Windows absolute paths (backslash and forward slash, e.g. C:\Users\... or C:/Users/...)
  s = s.replace(
    /[A-Za-z]:[\\/](?:[^\\/:*?"<>|\r\n"'()]+[\\/])*[^\\/:*?"<>|\r\n"'()]*/g,
    "[LOCAL_PATH_REDACTED]"
  );
  // Unix absolute paths (/Users/..., /home/..., /data/user/..., /storage/...)
  s = s.replace(
    /(?:\/(?:Users|home|data|storage|mnt|var|tmp|opt|root)\/[^\s"')]+)/g,
    "[LOCAL_PATH_REDACTED]"
  );
  return s;
}

export interface SafeCrashReportInput {
  error: unknown;
  scope?: "app" | "view" | "next" | "global";
  componentStack?: string | null;
  digest?: string | null;
}

export function buildSafeCrashReport(input: SafeCrashReportInput): string {
  const errObj = input.error instanceof Error ? input.error : null;
  const errName = redactSensitiveText(errObj?.name || "Error");
  const errMessage = redactSensitiveText(
    errObj?.message || String(input.error ?? "Unknown error")
  );
  const stackLines = errObj?.stack
    ? redactSensitiveText(errObj.stack)
        .split("\n")
        .slice(0, 12)
        .join("\n")
    : "";
  const compLines = input.componentStack
    ? redactSensitiveText(input.componentStack)
        .split("\n")
        .slice(0, 10)
        .join("\n")
    : "";

  const lines = [
    `NewMeet Crash Report`,
    `Version: ${APP_VERSION}`,
    `Platform: ${getClientRuntimePlatform()}`,
    `Scope: ${input.scope ?? "app"}`,
    `Time: ${new Date().toISOString()}`,
    ...(input.digest ? [`Digest: ${redactSensitiveText(input.digest)}`] : []),
    `Error: ${errName}: ${errMessage}`,
    ...(stackLines ? [`--- Stack ---\n${stackLines}`] : []),
    ...(compLines ? [`--- Component Stack ---\n${compLines}`] : []),
  ];

  const joined = lines.join("\n");
  return joined.length > MAX_REPORT_LENGTH
    ? `${joined.slice(0, MAX_REPORT_LENGTH - 3)}...`
    : joined;
}
