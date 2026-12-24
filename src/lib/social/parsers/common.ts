import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  SocialItemMediaMeta,
  SocialItemMediaType,
  SocialPlatform,
  SocialProfileInfo,
  SocialSectionItem,
  SocialSectionKey,
  SocialSectionResult,
} from "@/types/domain";
import { isAllowedPlatformUrl } from "../url-client";
import type { MobileCapturedDomCard } from "./types";

export const DEFAULT_MAX_ITEMS_PER_SECTION = 60;
export const DEFAULT_MAX_ITEM_TEXT = 240;
export const DEFAULT_MAX_ITEM_TITLE = 120;

export function createEmptyProfile(): SocialProfileInfo {
  return {
    stats: [],
    tags: [],
  };
}

export function createEmptySections(): Record<SocialSectionKey, SocialSectionResult> {
  return {
    posts: { key: "posts", status: "skipped", items: [] },
    recommends: { key: "recommends", status: "skipped", items: [] },
    likes: { key: "likes", status: "skipped", items: [] },
    favorites: { key: "favorites", status: "skipped", items: [] },
  };
}

export function normalizeText(
  value: unknown,
  maxLen = DEFAULT_MAX_ITEM_TEXT
): string {
  if (value === null || value === undefined) return "";
  const text = String(value)
    .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export function parseCountNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    return value >= 0 ? value : 0;
  }
  const s = String(value).replace(/,/g, "").trim();
  if (!s) return undefined;
  const match = s.match(/^([0-9]+(?:\.[0-9]+)?)\s*([亿万wWkKmM])?\+?$/);
  if (!match) {
    const plain = Number.parseFloat(s);
    return Number.isFinite(plain) && plain >= 0 ? plain : undefined;
  }
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num)) return undefined;
  const unit = match[2];
  if (!unit) return num;
  if (unit === "亿") return Math.round(num * 100_000_000);
  if (unit === "万" || unit === "w" || unit === "W") return Math.round(num * 10_000);
  if (unit === "k" || unit === "K") return Math.round(num * 1_000);
  if (unit === "m" || unit === "M") return Math.round(num * 1_000_000);
  return num;
}

export function formatCountText(value: unknown): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value >= 10000) {
      return `${(value / 10000).toFixed(1).replace(/\.0$/, "")}万`;
    }
    return String(Math.floor(value));
  }
  const s = normalizeText(value, 30);
  return s || undefined;
}

export function formatTimestamp(value: unknown): string | undefined {
  if (!value) return undefined;
  let d: Date | null = null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    d = new Date(ms);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      d = new Date(n > 1e12 ? n : n * 1000);
    } else {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) d = parsed;
      else return normalizeText(trimmed, 30);
    }
  }
  if (!d || Number.isNaN(d.getTime())) return undefined;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function normalizeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return undefined;
}

export function createInitialItemMediaMeta(params: {
  mediaType: SocialItemMediaType;
  imageCount?: number;
  durationSec?: number;
  isPinned?: boolean;
}): SocialItemMediaMeta {
  return {
    mediaType: params.mediaType,
    ...(params.imageCount !== undefined ? { imageCount: params.imageCount } : {}),
    ...(params.durationSec !== undefined ? { durationSec: params.durationSec } : {}),
    ...(params.isPinned ? { isPinned: true } : {}),
    selectedForDeepDive: false,
    captureStatus: "not_selected",
    capturedAssetIds: [],
  };
}

export function mergeProfileInfo(
  target: SocialProfileInfo,
  patch: Partial<SocialProfileInfo> | null | undefined
): void {
  if (!patch) return;
  if (patch.nickname && !target.nickname) target.nickname = normalizeText(patch.nickname, 80);
  if (patch.handle && !target.handle) target.handle = normalizeText(patch.handle, 80);
  if (patch.uid && !target.uid) target.uid = normalizeText(patch.uid, 120);
  if (patch.bio && (!target.bio || patch.bio.length > target.bio.length)) {
    target.bio = normalizeText(patch.bio, 500);
  }
  if (patch.ipLocation && !target.ipLocation) {
    target.ipLocation = normalizeText(patch.ipLocation, 60);
  }
  if (patch.gender && !target.gender) target.gender = normalizeText(patch.gender, 20);
  if (patch.verifiedText && !target.verifiedText) {
    target.verifiedText = normalizeText(patch.verifiedText, 120);
  }
  if (patch.stats && patch.stats.length > 0) {
    const existing = new Map(target.stats.map((s) => [s.label, s.value]));
    for (const st of patch.stats) {
      const label = normalizeText(st.label, 30);
      const value = normalizeText(st.value, 30);
      if (label && value && !existing.has(label)) {
        existing.set(label, value);
      }
    }
    target.stats = Array.from(existing.entries())
      .slice(0, 10)
      .map(([label, value]) => ({ label, value }));
  }
  if (patch.tags && patch.tags.length > 0) {
    const seen = new Set(target.tags);
    for (const raw of patch.tags) {
      const tag = normalizeText(raw, 40);
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        target.tags.push(tag);
      }
    }
    target.tags = target.tags.slice(0, 15);
  }
}

export function hashText(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return h;
}

export function dedupeAndTrimItems(
  items: SocialSectionItem[],
  maxItems: number | null = DEFAULT_MAX_ITEMS_PER_SECTION,
  maxTextLen = DEFAULT_MAX_ITEM_TEXT,
  maxTitleLen = DEFAULT_MAX_ITEM_TITLE,
  platform?: SocialPlatform
): SocialSectionItem[] {
  const seenIds = new Set<string>();
  const seenText = new Set<string>();
  const out: SocialSectionItem[] = [];

  for (const item of items) {
    const text = normalizeText(item.text, maxTextLen);
    const title = item.title ? normalizeText(item.title, maxTitleLen) : undefined;
    const hasMedia = Boolean(item.media && item.media.mediaType !== "text");
    if (!text && !title && !hasMedia) continue;

    const id = item.id ? normalizeText(item.id, 80) : "";
    const textKey = `${title || ""}|${text}`.slice(0, 100);
    if (id && seenIds.has(id)) continue;
    if (!id && seenText.has(textKey)) continue;
    if (id) seenIds.add(id);
    seenText.add(textKey);

    const safeUrl =
      item.url && isAllowedPlatformUrl(item.url, platform)
        ? item.url.slice(0, 400)
        : undefined;

    out.push({
      id: id || `dom_${out.length + 1}_${Math.abs(hashText(textKey)).toString(36)}`,
      ...(title ? { title } : {}),
      text,
      ...(item.publishedAt ? { publishedAt: normalizeText(item.publishedAt, 40) } : {}),
      ...(item.likesText ? { likesText: normalizeText(item.likesText, 30) } : {}),
      tags: Array.from(
        new Set((item.tags || []).map((t) => normalizeText(t, 30)).filter(Boolean))
      ).slice(0, 8),
      ...(item.isRepost ? { isRepost: true } : {}),
      ...(safeUrl ? { url: safeUrl } : {}),
      ...(item.media ? { media: item.media } : {}),
    });

    if (maxItems !== null && out.length >= maxItems) break;
  }

  return out;
}

export function safeParseJson(bodyText: string): unknown | null {
  if (!bodyText || typeof bodyText !== "string") return null;
  const trimmed = bodyText.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export interface MappedDomCardItem {
  item: SocialSectionItem;
  coverUrl?: string;
}

export function domCardsToItems(
  cards: MobileCapturedDomCard[] | undefined,
  idPrefix: string,
  platform: SocialPlatform,
  maxItems: number | null = DEFAULT_MAX_ITEMS_PER_SECTION
): MappedDomCardItem[] {
  if (!Array.isArray(cards) || cards.length === 0) return [];
  const seenIds = new Set<string>();
  const seenText = new Set<string>();
  const out: MappedDomCardItem[] = [];

  for (let idx = 0; idx < cards.length; idx++) {
    const card = cards[idx]!;
    const rawCover = normalizeHttpUrl(card.coverUrl);
    const text = normalizeText(card.text || card.title || "", DEFAULT_MAX_ITEM_TEXT);
    const title = card.title ? normalizeText(card.title, DEFAULT_MAX_ITEM_TITLE) : undefined;
    const hasMedia = Boolean(rawCover);
    if (!text && !title && !hasMedia) continue;

    const id =
      card.id && card.id.trim()
        ? normalizeText(card.id.trim(), 80)
        : `${idPrefix}_${idx + 1}_${Math.abs(hashText(`${title || ""}|${text}`)).toString(36)}`;
    const textKey = `${title || ""}|${text}`.slice(0, 100);
    if (id && seenIds.has(id)) continue;
    if (!id && seenText.has(textKey)) continue;
    if (id) seenIds.add(id);
    seenText.add(textKey);

    const safeUrl =
      card.url && isAllowedPlatformUrl(card.url, platform)
        ? card.url.slice(0, 400)
        : undefined;

    out.push({
      item: {
        id: id || `${idPrefix}_${out.length + 1}_${Math.abs(hashText(textKey)).toString(36)}`,
        ...(title ? { title } : {}),
        text,
        ...(card.publishedAt ? { publishedAt: normalizeText(card.publishedAt, 40) } : {}),
        ...(card.likesText ? { likesText: normalizeText(card.likesText, 30) } : {}),
        tags: Array.from(
          new Set((card.tags || []).map((t) => normalizeText(t, 30)).filter(Boolean))
        ).slice(0, 8),
        ...(safeUrl ? { url: safeUrl } : {}),
        ...(rawCover
          ? {
              media: createInitialItemMediaMeta({
                mediaType: "image",
              }),
            }
          : {}),
      },
      ...(rawCover ? { coverUrl: rawCover } : {}),
    });

    if (maxItems !== null && out.length >= maxItems) break;
  }

  return out;
}

export function finalizeSections(
  sections: Record<SocialSectionKey, SocialSectionResult>,
  platform: SocialPlatform,
  maxItems: number | null = DEFAULT_MAX_ITEMS_PER_SECTION
): Record<SocialSectionKey, SocialSectionResult> {
  const out = {} as Record<SocialSectionKey, SocialSectionResult>;
  for (const key of ALL_SOCIAL_SECTION_KEYS) {
    out[key] = {
      ...sections[key],
      items: dedupeAndTrimItems(
        sections[key].items,
        maxItems,
        DEFAULT_MAX_ITEM_TEXT,
        DEFAULT_MAX_ITEM_TITLE,
        platform
      ),
    };
  }
  return out;
}

export function extractHashtags(text: string): string[] {
  const tags: string[] = [];
  const matches = text.match(/#([^#\n]{1,24})#/g) || [];
  for (const tm of matches) {
    const cleaned = tm.replace(/#/g, "").trim();
    if (cleaned) tags.push(cleaned);
  }
  return tags.slice(0, 6);
}
