import type { SocialPlatform, SocialSourceSection } from "@/types/domain";

export interface DisplayableEvidence {
  sourceLabel?: string;
  platform?: SocialPlatform;
  sourceSection?: SocialSourceSection;
  snippet?: string;
  assetIds: string[];
  snapshotId?: string;
  sessionId?: string;
}

const VALID_PLATFORMS = new Set<SocialPlatform>([
  "douyin",
  "xiaohongshu",
  "weibo",
]);

const VALID_SOURCE_SECTIONS = new Set<SocialSourceSection>([
  "profile",
  "posts",
  "recommends",
  "likes",
  "favorites",
  "mixed",
  "manual",
]);

const PLATFORM_LABELS: Record<SocialPlatform, string> = {
  douyin: "抖音",
  xiaohongshu: "小红书",
  weibo: "微博",
};

const PLATFORM_SECTION_LABELS: Record<
  SocialPlatform,
  Partial<Record<SocialSourceSection, string>>
> = {
  douyin: {
    posts: "作品",
    recommends: "推荐",
    likes: "喜欢",
    favorites: "收藏",
  },
  xiaohongshu: {
    posts: "笔记",
    likes: "赞过",
    favorites: "收藏",
  },
  weibo: {
    posts: "微博",
    likes: "赞",
  },
};

const GENERIC_SECTION_LABELS: Record<SocialSourceSection, string> = {
  profile: "主页资料",
  posts: "作品",
  recommends: "推荐",
  likes: "点赞",
  favorites: "收藏",
  mixed: "综合主页",
  manual: "手动补充",
};

const INTERNAL_ID_RE =
  /^(?:ct|tr|pr|cs|cm|mf|el|sim|snap|ma|ss|smp|ac|amsg|sjob)_[a-z0-9_-]{6,}$/i;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JSON_KEY_DUMP_RE =
  /"(?:snapshotId|sessionId|assetIds|sourceSection|platform|evidenceRef|traitId)"\s*:/i;

function stripBomAndTrim(raw: string): string {
  return raw.replace(/^\uFEFF+/, "").trim();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function looksLikeJsonStructure(s: string): boolean {
  return s.startsWith("{") || s.startsWith("[");
}

function isInternalId(s: string): boolean {
  return INTERNAL_ID_RE.test(s) || UUID_RE.test(s);
}

function isSafeAssetId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 160) return false;
  if (/[/\\?#\s]/.test(trimmed)) return false;
  return true;
}

export function sanitizeReadableSnippet(text?: string | null): string | undefined {
  if (typeof text !== "string") return undefined;
  const cleaned = stripBomAndTrim(text);
  if (!cleaned) return undefined;

  // Guard against double-encoded JSON strings slipped into snippet fields
  if (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length > 2) {
    try {
      const unwrapped = JSON.parse(cleaned);
      if (typeof unwrapped === "string") {
        const inner = stripBomAndTrim(unwrapped);
        if (!inner || looksLikeJsonStructure(inner) || JSON_KEY_DUMP_RE.test(inner) || isInternalId(inner)) {
          return undefined;
        }
        return inner;
      }
      if (isPlainObject(unwrapped) || Array.isArray(unwrapped)) {
        return undefined;
      }
    } catch {
      // fall through to normal checks
    }
  }

  if (looksLikeJsonStructure(cleaned)) return undefined;
  if (JSON_KEY_DUMP_RE.test(cleaned)) return undefined;
  if (isInternalId(cleaned)) return undefined;

  return cleaned;
}

export function formatEvidenceSourceLabel(
  platform?: SocialPlatform,
  sourceSection?: SocialSourceSection,
  hasSessionId = false,
  hasSnippet = false,
  _hasAssets = false
): string | undefined {
  void _hasAssets;
  if (platform || sourceSection) {
    const platformLabel = platform ? PLATFORM_LABELS[platform] : "";
    const sectionLabel = sourceSection
      ? (platform && PLATFORM_SECTION_LABELS[platform][sourceSection]) ||
        GENERIC_SECTION_LABELS[sourceSection]
      : undefined;

    if (sourceSection === "recommends") {
      return `${platformLabel || "抖音"} · 推荐`;
    }
    if (platformLabel && sectionLabel) {
      return `${platformLabel} · ${sectionLabel}`;
    }
    if (platformLabel) {
      return platformLabel;
    }
    return sectionLabel;
  }

  if (hasSessionId && hasSnippet) return "真实聊天记录";
  return undefined;
}

function tryDecodeJsonObject(raw: string): {
  isJsonLike: boolean;
  value: Record<string, unknown> | null;
} {
  let candidate = stripBomAndTrim(raw);
  if (!candidate) return { isJsonLike: false, value: null };

  // Handle direct { ... } / [ ... ]
  if (looksLikeJsonStructure(candidate)) {
    try {
      let parsed: unknown = JSON.parse(candidate);
      // Unwrap at most 1 extra stringification layer
      if (typeof parsed === "string") {
        const inner = stripBomAndTrim(parsed);
        if (looksLikeJsonStructure(inner)) {
          parsed = JSON.parse(inner);
        } else {
          return { isJsonLike: true, value: null };
        }
      }
      return {
        isJsonLike: true,
        value: isPlainObject(parsed) ? parsed : null,
      };
    } catch {
      return { isJsonLike: true, value: null };
    }
  }

  // Handle double-encoded JSON object strings: "{\"platform\":\"douyin\"}"
  if (candidate.startsWith('"') && candidate.endsWith('"') && candidate.length > 2) {
    try {
      const unwrapped = JSON.parse(candidate);
      if (typeof unwrapped === "string") {
        const inner = stripBomAndTrim(unwrapped);
        if (looksLikeJsonStructure(inner)) {
          try {
            const parsed = JSON.parse(inner);
            return {
              isJsonLike: true,
              value: isPlainObject(parsed) ? parsed : null,
            };
          } catch {
            return { isJsonLike: true, value: null };
          }
        }
      } else if (isPlainObject(unwrapped) || Array.isArray(unwrapped)) {
        return { isJsonLike: true, value: null };
      }
    } catch {
      // Not a valid JSON string literal; treat as plain text below
    }
  }

  return { isJsonLike: false, value: null };
}

export function parseDisplayableEvidence(
  evidenceRef?: string | null
): DisplayableEvidence | null {
  if (typeof evidenceRef !== "string") return null;
  const trimmed = stripBomAndTrim(evidenceRef);
  if (!trimmed) return null;

  const { isJsonLike, value: parsed } = tryDecodeJsonObject(trimmed);

  if (isJsonLike) {
    if (!parsed) return null;

    const platform =
      typeof parsed.platform === "string" &&
      VALID_PLATFORMS.has(parsed.platform as SocialPlatform)
        ? (parsed.platform as SocialPlatform)
        : undefined;

    const sourceSection =
      typeof parsed.sourceSection === "string" &&
      VALID_SOURCE_SECTIONS.has(parsed.sourceSection as SocialSourceSection)
        ? (parsed.sourceSection as SocialSourceSection)
        : undefined;

    const snippet =
      typeof parsed.snippet === "string"
        ? sanitizeReadableSnippet(parsed.snippet)
        : undefined;

    const assetIds = Array.isArray(parsed.assetIds)
      ? Array.from(
          new Set(
            parsed.assetIds
              .filter(isSafeAssetId)
              .map((id) => id.trim())
          )
        ).slice(0, 6)
      : [];

    const snapshotId =
      typeof parsed.snapshotId === "string" && parsed.snapshotId.trim()
        ? parsed.snapshotId.trim()
        : undefined;

    const sessionId =
      typeof parsed.sessionId === "string" && parsed.sessionId.trim()
        ? parsed.sessionId.trim()
        : undefined;

    const sourceLabel = formatEvidenceSourceLabel(
      platform,
      sourceSection,
      Boolean(sessionId),
      Boolean(snippet),
      assetIds.length > 0
    );

    if (!sourceLabel && !snippet && assetIds.length === 0) {
      return null;
    }

    return {
      sourceLabel,
      platform,
      sourceSection,
      snippet,
      assetIds,
      snapshotId,
      sessionId,
    };
  }

  const snippet = sanitizeReadableSnippet(trimmed);
  if (!snippet) return null;

  return {
    snippet,
    assetIds: [],
  };
}
