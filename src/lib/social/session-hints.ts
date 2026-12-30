/**
 * Shared pure TypeScript helpers & types for social platform manual login sessions.
 * ZERO `node:*` imports — safe for Web, Windows Desktop, and Android SPA.
 */

import type { DbAdapter } from "@/db/adapter";
import { getDefaultDbAdapter } from "@/db/adapter";
import type { SocialBrowserRuntimeStatus, SocialPlatform } from "@/types/domain";

export const SOCIAL_LOGIN_PLATFORMS = [
  "douyin",
  "xiaohongshu",
  "weibo",
] as const satisfies readonly SocialPlatform[];

export const SOCIAL_LOGIN_ENTRY_URLS: Record<SocialPlatform, string> = {
  douyin: "https://www.douyin.com/",
  xiaohongshu: "https://www.xiaohongshu.com/",
  weibo: "https://weibo.com/",
};

export const SOCIAL_PLATFORM_COOKIE_URLS: Record<SocialPlatform, string[]> = {
  douyin: [
    "https://www.douyin.com",
    "https://douyin.com",
    "https://iesdouyin.com",
  ],
  xiaohongshu: [
    "https://www.xiaohongshu.com",
    "https://xiaohongshu.com",
  ],
  weibo: [
    "https://weibo.com",
    "https://m.weibo.cn",
    "https://weibo.cn",
    "https://passport.weibo.com",
    "https://login.sina.com.cn",
    "https://passport.sina.com.cn",
  ],
};

export const SOCIAL_PLATFORM_COOKIE_DOMAIN_REGEX: Record<SocialPlatform, RegExp> = {
  douyin: /(^|\.)(douyin|iesdouyin)\.com$/i,
  xiaohongshu: /(^|\.)xiaohongshu\.com$/i,
  weibo: /(^|\.)(weibo\.com|weibo\.cn|sina\.com\.cn)$/i,
};

export const SOCIAL_LOGIN_HINTS_SETTING_KEY = "social_login_hints";

export type SocialLoginStatus = "logged_in" | "logged_out" | "unknown";

export interface SocialPlatformSessionInfo {
  status: SocialLoginStatus;
  checkedAt: number | null;
}

export interface SocialSessionsStatusResponse {
  browser: SocialBrowserRuntimeStatus;
  busy: boolean;
  busyReason?: "collect_job" | "transitioning" | "closing";
  activeLoginPlatform: SocialPlatform | null;
  canDetectStatus: boolean;
  platforms: Record<SocialPlatform, SocialPlatformSessionInfo>;
}

export interface SocialSessionLoginResponse {
  ok: true;
  platform: SocialPlatform;
  opened: true;
  status: SocialLoginStatus;
  activeLoginPlatform: SocialPlatform | null;
}

export interface CookieEntryLike {
  name: string;
  value: string;
  domain?: string;
  expires?: number;
}

export function defaultSocialLoginHints(
  status: SocialLoginStatus = "unknown",
  checkedAt: number | null = null
): Record<SocialPlatform, SocialPlatformSessionInfo> {
  return {
    douyin: { status, checkedAt },
    xiaohongshu: { status, checkedAt },
    weibo: { status, checkedAt },
  };
}

function isCookieActive(cookie: CookieEntryLike, nowSec: number): boolean {
  if (!cookie.value || !cookie.value.trim()) return false;
  if (
    typeof cookie.expires === "number" &&
    Number.isFinite(cookie.expires) &&
    cookie.expires > 0 &&
    cookie.expires <= nowSec
  ) {
    return false;
  }
  return true;
}

/**
 * Unified heuristic login status detection from cookies.
 * Fixes known false positives:
 * - Xiaohongshu: excludes device ID `a1`; only accepts `web_session` / `id_token`.
 * - Weibo: requires `SUB` AND (presence of `SUBP`/`ALF`/`SSOLoginState` OR `!SUB.startsWith("_2Ak")`).
 * - Douyin: accepts `sessionid` / `sessionid_ss` / `sid_tt` / `uid_tt` (excludes `ttwid`).
 */
export function detectPlatformLoginFromCookies(
  platform: SocialPlatform,
  cookies: CookieEntryLike[]
): boolean {
  const nowSec = Date.now() / 1000;
  const domainRe = SOCIAL_PLATFORM_COOKIE_DOMAIN_REGEX[platform];
  const activeByName = new Map<string, string>();

  for (const c of cookies) {
    if (!c.name) continue;
    if (c.domain && !domainRe.test(c.domain.trim())) continue;
    if (!isCookieActive(c, nowSec)) continue;
    const key = c.name.trim();
    if (!activeByName.has(key)) {
      activeByName.set(key, c.value.trim());
    }
  }

  if (platform === "xiaohongshu") {
    return activeByName.has("web_session") || activeByName.has("id_token");
  }

  if (platform === "weibo") {
    const sub = activeByName.get("SUB");
    if (!sub) return false;
    if (
      activeByName.has("SUBP") ||
      activeByName.has("ALF") ||
      activeByName.has("SSOLoginState")
    ) {
      return true;
    }
    return !sub.startsWith("_2Ak");
  }

  // douyin
  return (
    activeByName.has("sessionid") ||
    activeByName.has("sessionid_ss") ||
    activeByName.has("sid_tt") ||
    activeByName.has("uid_tt")
  );
}

export function parseCookieHeader(header: string): CookieEntryLike[] {
  if (!header) return [];
  const out: CookieEntryLike[] = [];
  for (const pair of header.split(";")) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();
    if (name && value) {
      out.push({ name, value });
    }
  }
  return out;
}

function normalizeHintItem(raw: unknown): SocialPlatformSessionInfo {
  if (!raw || typeof raw !== "object") {
    return { status: "unknown", checkedAt: null };
  }
  const obj = raw as { status?: unknown; checkedAt?: unknown };
  const status: SocialLoginStatus =
    obj.status === "logged_in" || obj.status === "logged_out" || obj.status === "unknown"
      ? obj.status
      : "unknown";
  const checkedAt =
    typeof obj.checkedAt === "number" && Number.isFinite(obj.checkedAt)
      ? obj.checkedAt
      : null;
  return { status, checkedAt };
}

export async function loadSocialLoginHints(
  db?: DbAdapter
): Promise<Record<SocialPlatform, SocialPlatformSessionInfo>> {
  const adapter = db ?? getDefaultDbAdapter();
  try {
    const row = await adapter.get<{ value_json: string }>(
      "SELECT value_json FROM app_settings WHERE key = ?",
      [SOCIAL_LOGIN_HINTS_SETTING_KEY]
    );
    if (!row?.value_json) {
      return defaultSocialLoginHints();
    }
    const parsed = JSON.parse(row.value_json) as Record<string, unknown>;
    return {
      douyin: normalizeHintItem(parsed.douyin),
      xiaohongshu: normalizeHintItem(parsed.xiaohongshu),
      weibo: normalizeHintItem(parsed.weibo),
    };
  } catch {
    return defaultSocialLoginHints();
  }
}

export async function saveSocialLoginHints(
  hints: Record<SocialPlatform, SocialPlatformSessionInfo>,
  db?: DbAdapter
): Promise<void> {
  const adapter = db ?? getDefaultDbAdapter();
  // Explicitly persist ONLY status enum & checkedAt timestamp — NEVER raw cookies!
  const sanitized = {
    douyin: {
      status: hints.douyin.status,
      checkedAt: hints.douyin.checkedAt,
    },
    xiaohongshu: {
      status: hints.xiaohongshu.status,
      checkedAt: hints.xiaohongshu.checkedAt,
    },
    weibo: {
      status: hints.weibo.status,
      checkedAt: hints.weibo.checkedAt,
    },
  };
  await adapter.run(
    `INSERT INTO app_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [SOCIAL_LOGIN_HINTS_SETTING_KEY, JSON.stringify(sanitized), Date.now()]
  );
}
