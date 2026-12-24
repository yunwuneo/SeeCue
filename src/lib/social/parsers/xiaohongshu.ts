import type {
  SocialItemMediaType,
  SocialProfileInfo,
  SocialSectionItem,
  SocialSectionKey,
  SocialSectionResult,
} from "@/types/domain";
import { detectSinglePostHint } from "../url-client";
import {
  DEFAULT_MAX_ITEMS_PER_SECTION,
  createEmptyProfile,
  createEmptySections,
  createInitialItemMediaMeta,
  dedupeAndTrimItems,
  domCardsToItems,
  finalizeSections,
  formatCountText,
  formatTimestamp,
  mergeProfileInfo,
  normalizeHttpUrl,
  normalizeText,
  parseCountNumber,
  safeParseJson,
} from "./common";
import type {
  EphemeralItemMedia,
  MobileCapturedPayload,
  ParsedSocialCaptureResult,
  ParseSocialCaptureOptions,
} from "./types";

const XHS_PRIVACY_RE = /对方已隐藏|仅自己可见|设为私密|该用户已开启隐私保护|暂不可见/;

export function extractXhsUserId(urlStr: string): string | null {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    const match = u.pathname.match(/\/user\/profile\/([a-f0-9]+)/i);
    return match?.[1] ? match[1].toLowerCase() : null;
  } catch {
    const match = urlStr.match(/\/user\/profile\/([a-f0-9]+)/i);
    return match?.[1] ? match[1].toLowerCase() : null;
  }
}

function isMatchingXhsApiUser(
  reqUrl: string,
  targetUserId: string | null,
  currentPageUrl: string
): boolean {
  if (!currentPageUrl || detectSinglePostHint(currentPageUrl, "xiaohongshu")) {
    return false;
  }
  const pageUserId = extractXhsUserId(currentPageUrl);
  if (targetUserId && pageUserId && pageUserId !== targetUserId) {
    return false;
  }
  if (!targetUserId) {
    return Boolean(pageUserId);
  }
  try {
    const u = new URL(reqUrl);
    const reqUserId = u.searchParams.get("user_id")?.trim().toLowerCase();
    if (!reqUserId) {
      return Boolean(pageUserId && pageUserId === targetUserId);
    }
    return reqUserId === targetUserId.toLowerCase();
  } catch {
    return false;
  }
}

function normalizeXhsCoverUrl(coverRaw: unknown): string | undefined {
  if (!coverRaw || typeof coverRaw !== "object") return undefined;
  const cover = coverRaw as Record<string, unknown>;
  const candidates: unknown[] = [cover.url_default, cover.url_pre, cover.url];
  if (Array.isArray(cover.info_list)) {
    for (const info of cover.info_list) {
      if (info && typeof info === "object") {
        candidates.push((info as Record<string, unknown>).url);
      }
    }
  }
  for (const raw of candidates) {
    const norm = normalizeHttpUrl(raw);
    if (norm) return norm;
  }
  return undefined;
}

function parseXhsNotesArray(
  notes: unknown[],
  ephemeralOut: Map<string, EphemeralItemMedia>
): SocialSectionItem[] {
  const items: SocialSectionItem[] = [];
  for (const entry of notes) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    const n =
      raw.noteCard && typeof raw.noteCard === "object"
        ? (raw.noteCard as Record<string, unknown>)
        : raw.note_card && typeof raw.note_card === "object"
          ? (raw.note_card as Record<string, unknown>)
          : raw;

    const noteId = String(n.note_id ?? n.noteId ?? raw.id ?? raw.note_id ?? "").trim();
    const title = normalizeText(n.display_title ?? n.displayTitle ?? n.title ?? "", 120);
    const desc = normalizeText(n.desc ?? n.title ?? n.display_title ?? n.displayTitle ?? "");
    const interact =
      (n.interact_info && typeof n.interact_info === "object"
        ? n.interact_info
        : n.interactInfo && typeof n.interactInfo === "object"
          ? n.interactInfo
          : {}) as Record<string, unknown>;

    const likesRaw = interact.liked_count ?? interact.likedCount;
    const likesCount = parseCountNumber(likesRaw);
    const likesText = formatCountText(likesRaw);
    const time = formatTimestamp(n.time ?? n.last_update_time);
    const xsecToken = String(raw.xsec_token ?? raw.xsecToken ?? n.xsec_token ?? "").trim();
    const url = noteId
      ? `https://www.xiaohongshu.com/explore/${encodeURIComponent(noteId)}${
          xsecToken ? `?xsec_token=${encodeURIComponent(xsecToken)}` : ""
        }`
      : undefined;

    const coverUrl = normalizeXhsCoverUrl(n.cover);
    const isVideo =
      n.type === "video" || Boolean(n.video && typeof n.video === "object");
    const mediaType: SocialItemMediaType = isVideo
      ? "video"
      : coverUrl
        ? "image"
        : "text";
    const isPinned = Boolean(
      interact.sticky === true ||
        interact.sticky === 1 ||
        n.sticky === true ||
        n.sticky === 1
    );

    if (!title && !desc && !coverUrl) continue;

    const itemId = noteId ? `xhs_${noteId}` : "";
    if (itemId && mediaType !== "text") {
      const existing = ephemeralOut.get(itemId);
      if (!existing || (!existing.coverUrl && coverUrl)) {
        ephemeralOut.set(itemId, {
          mediaType,
          ...(coverUrl ? { coverUrl } : {}),
          ...(coverUrl && !isVideo ? { imageUrls: [coverUrl] } : {}),
          ...(isPinned ? { isPinned: true } : {}),
          ...(likesCount !== undefined ? { likesCount } : {}),
        });
      }
    }

    items.push({
      id: itemId,
      ...(title ? { title } : {}),
      text: desc || title || "",
      ...(time ? { publishedAt: time } : {}),
      ...(likesText ? { likesText } : {}),
      tags: [],
      ...(url ? { url } : {}),
      media: createInitialItemMediaMeta({
        mediaType,
        isPinned,
      }),
    });
  }
  return items;
}

function parseXhsNotes(
  raw: unknown,
  ephemeralOut: Map<string, EphemeralItemMedia>
): { items: SocialSectionItem[]; isEmptyList: boolean } {
  if (!raw || typeof raw !== "object") return { items: [], isEmptyList: false };
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;
  if (!Array.isArray(data.notes)) return { items: [], isEmptyList: false };
  return {
    items: parseXhsNotesArray(data.notes, ephemeralOut),
    isEmptyList: data.notes.length === 0,
  };
}

function parseXhsInitialState(
  initialState: unknown,
  targetUserId: string | null,
  profile: SocialProfileInfo,
  sections: Record<SocialSectionKey, SocialSectionResult>,
  ephemeralOut: Map<string, EphemeralItemMedia>,
  requestedSections: Record<SocialSectionKey, boolean>,
  maxItems: number | null
): void {
  if (!initialState || typeof initialState !== "object") return;
  const root = initialState as Record<string, unknown>;
  const userState =
    root.user && typeof root.user === "object"
      ? (root.user as Record<string, unknown>)
      : null;
  if (!userState) return;

  const pageData =
    userState.userPageData && typeof userState.userPageData === "object"
      ? (userState.userPageData as Record<string, unknown>)
      : null;

  if (pageData) {
    const basic =
      pageData.basicInfo && typeof pageData.basicInfo === "object"
        ? (pageData.basicInfo as Record<string, unknown>)
        : null;
    const stats: Array<{ label: string; value: string }> = [];
    if (Array.isArray(pageData.interactions)) {
      for (const inter of pageData.interactions) {
        if (!inter || typeof inter !== "object") continue;
        const rec = inter as Record<string, unknown>;
        const label = normalizeText(rec.name, 20);
        const value = formatCountText(rec.count);
        if (label && value) stats.push({ label, value });
      }
    }
    const tags: string[] = [];
    if (Array.isArray(pageData.tags)) {
      for (const t of pageData.tags) {
        if (t && typeof t === "object") {
          const name = (t as Record<string, unknown>).name;
          if (name) tags.push(String(name));
        }
      }
    }
    if (basic) {
      const gender =
        basic.gender === 1 ? "男" : basic.gender === 2 ? "女" : undefined;
      mergeProfileInfo(profile, {
        nickname: basic.nickname ? String(basic.nickname) : undefined,
        handle: basic.redId ? String(basic.redId) : undefined,
        uid: targetUserId || undefined,
        bio: basic.desc ? String(basic.desc) : undefined,
        ipLocation: basic.ipLocation ? String(basic.ipLocation) : undefined,
        gender,
        stats,
        tags,
      });
    }
  }

  // Notes in SSR state (only when not on a single-note page)
  if (Array.isArray(userState.notes)) {
    const flatNotes: unknown[] = [];
    for (const bucket of userState.notes) {
      if (Array.isArray(bucket)) flatNotes.push(...bucket);
      else if (bucket && typeof bucket === "object") flatNotes.push(bucket);
    }
    if (requestedSections.posts && flatNotes.length > 0) {
      const items = parseXhsNotesArray(flatNotes, ephemeralOut);
      if (items.length > 0) {
        sections.posts.items = dedupeAndTrimItems(
          [...sections.posts.items, ...items],
          maxItems,
          240,
          120,
          "xiaohongshu"
        );
      }
    }
  }
}

export function parseXiaohongshuCapture(
  targetUrl: string,
  captured: MobileCapturedPayload,
  requestedSections: Record<SocialSectionKey, boolean>,
  options?: ParseSocialCaptureOptions
): ParsedSocialCaptureResult {
  const targetUserId =
    extractXhsUserId(targetUrl) || extractXhsUserId(captured.pageUrl);
  const profile = createEmptyProfile();
  const sections = createEmptySections();
  const ephemeralMedia = new Map<string, EphemeralItemMedia>();
  const sawEmptySection = new Set<SocialSectionKey>();

  const maxItems =
    options?.maxItemsPerSection !== undefined
      ? options.maxItemsPerSection
      : DEFAULT_MAX_ITEMS_PER_SECTION;

  const pushItems = (key: SocialSectionKey, incoming: SocialSectionItem[]) => {
    if (!requestedSections[key] || incoming.length === 0) return;
    sections[key].items = dedupeAndTrimItems(
      [...sections[key].items, ...incoming],
      maxItems,
      240,
      120,
      "xiaohongshu"
    );
  };

  for (const resp of captured.apiResponses) {
    if (resp.status < 200 || resp.status >= 300) continue;
    const lowerUrl = resp.url.toLowerCase();
    const isPosts = lowerUrl.includes("/api/sns/web/v1/user_posted");
    const isLikes = lowerUrl.includes("/api/sns/web/v1/note/like/page");
    const isCollects =
      lowerUrl.includes("/api/sns/web/v2/note/collect/page") ||
      lowerUrl.includes("/api/sns/web/v1/note/collect/page");
    if (!isPosts && !isLikes && !isCollects) continue;

    if (!isMatchingXhsApiUser(resp.url, targetUserId, captured.pageUrl)) {
      continue;
    }

    const data = safeParseJson(resp.bodyText);
    if (!data) continue;
    const { items, isEmptyList } = parseXhsNotes(data, ephemeralMedia);

    const key: SocialSectionKey = isPosts
      ? "posts"
      : isLikes
        ? "likes"
        : "favorites";
    if (!requestedSections[key]) continue;
    if (items.length > 0) pushItems(key, items);
    else if (isEmptyList) sawEmptySection.add(key);
  }

  // SSR state fallback/enrichment
  if (
    captured.ssrState?.initialState &&
    !detectSinglePostHint(captured.pageUrl, "xiaohongshu")
  ) {
    parseXhsInitialState(
      captured.ssrState.initialState,
      targetUserId,
      profile,
      sections,
      ephemeralMedia,
      requestedSections,
      maxItems
    );
  }

  // DOM fallback (strictly gated on matching target profile page)
  const pageUserId = extractXhsUserId(captured.pageUrl);
  const isXhsDomEligible = (() => {
    if (!captured.pageUrl || captured.signals.hasLoginWall || captured.signals.isSinglePost) {
      return false;
    }
    if (detectSinglePostHint(captured.pageUrl, "xiaohongshu")) return false;
    try {
      const p = new URL(captured.pageUrl).pathname.toLowerCase();
      if (/\/(?:login|captcha|explore|discovery\/item)/i.test(p)) return false;
      if (options?.ownerType !== "self" && /\/user\/self(?:\/|$|\?)/i.test(p)) return false;
    } catch {
      return false;
    }
    if (targetUserId && pageUserId !== targetUserId) return false;
    if (!targetUserId && !pageUserId) return false;
    return true;
  })();

  if (isXhsDomEligible) {
    if (captured.domSnapshot?.profile) {
      mergeProfileInfo(profile, captured.domSnapshot.profile);
    }
    if (
      requestedSections.posts &&
      sections.posts.items.length === 0 &&
      captured.domSnapshot?.cards?.length
    ) {
      const domMapped = domCardsToItems(
        captured.domSnapshot.cards,
        "xhs_dom",
        "xiaohongshu",
        maxItems
      );
      const domItems: SocialSectionItem[] = [];
      for (const entry of domMapped) {
        domItems.push(entry.item);
        if (entry.coverUrl && entry.item.id) {
          ephemeralMedia.set(entry.item.id, {
            mediaType: "image",
            coverUrl: entry.coverUrl,
            imageUrls: [entry.coverUrl],
          });
        }
      }
      pushItems("posts", domItems);
    }
  }

  const isPrivateHint =
    Boolean(captured.domSnapshot?.isPrivateHint) ||
    XHS_PRIVACY_RE.test(captured.domSnapshot?.bodyTextSample || "");

  sections.recommends.status = "unsupported";
  sections.recommends.statusMessage = "小红书不支持「推荐」板块";

  const labels: Record<"posts" | "likes" | "favorites", string> = {
    posts: "笔记",
    likes: "赞过",
    favorites: "收藏",
  };

  for (const key of ["posts", "likes", "favorites"] as const) {
    const sec = sections[key];
    if (!requestedSections[key]) {
      sec.status = "skipped";
      sec.statusMessage = "未勾选采集";
      continue;
    }
    if (sec.items.length > 0) {
      sec.status = "collected";
      sec.statusMessage = `已采集 ${sec.items.length} 条${labels[key]}`;
    } else if (captured.signals.hasLoginWall) {
      sec.status = "login_required";
      sec.statusMessage = `查看「${labels[key]}」可能需要登录`;
    } else if (key !== "posts" && isPrivateHint) {
      sec.status = "private";
      sec.statusMessage = `对方已隐藏「${labels[key]}」列表`;
    } else if (sawEmptySection.has(key)) {
      sec.status = "empty";
      sec.statusMessage = `未采集到公开${labels[key]}内容`;
    } else {
      sec.status = "empty";
      sec.statusMessage = `当前页未捕获到${labels[key]}数据`;
    }
  }

  return {
    collection: {
      platform: "xiaohongshu",
      inputUrl: options?.inputUrl || targetUrl,
      resolvedUrl: captured.pageUrl || targetUrl,
      collectedAt: Date.now(),
      profile,
      sections: finalizeSections(sections, "xiaohongshu", maxItems),
    },
    ephemeralMedia,
  };
}
