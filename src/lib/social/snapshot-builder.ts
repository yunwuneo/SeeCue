/**
 * Cross-platform shared social snapshot profile builders.
 * 100% pure TypeScript with ZERO `node:*` imports so Next.js API routes,
 * mobile local-router, and the Agent `analyze_social_snapshot` tool can reuse it identically.
 */

import {
  commitSocialSnapshotBuildTransaction,
  getContactById,
  getSelfProfile,
  getSelfSocialSnapshotById,
  getSocialMediaAnalysisSettings,
  getSocialSnapshotById,
  listContactTraits,
  updateSelfSocialSnapshotSummary,
} from "@/db/repositories";
import { assertAiConsentForTargets } from "@/lib/compliance";
import {
  analyzeSnapshotSelectedMedia,
  distillSelfProfileFromSocial,
  extractColdStartProfile,
} from "@/lib/ai/workflows";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  ContactTraitRecord,
  SelfSocialFusionDraft,
  SocialArchiveDigestStats,
  SocialProfileCollection,
  SocialSectionKey,
  SocialSectionResult,
  SocialSnapshotRecord,
  SocialSnapshotSummary,
  TraitEvidenceRef,
  VisualAnalysisStats,
} from "@/types/domain";

export class SnapshotBuildError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, message: string, code: string) {
    super(message);
    this.name = "SnapshotBuildError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

async function assertSnapshotBuildAiConsent(
  snapshot: SocialSnapshotRecord,
  includedSections: Set<SocialSectionKey>,
  excludedItemIds: Set<string>
): Promise<void> {
  const mediaSettings = (await getSocialMediaAnalysisSettings()).settings;
  let hasCapturedMedia = false;
  if (mediaSettings.enabled && mediaSettings.maxItemsPerSnapshot > 0) {
    for (const key of ALL_SOCIAL_SECTION_KEYS) {
      if (!includedSections.has(key)) continue;
      const items = snapshot.sections[key]?.items || [];
      if (
        items.some(
          (item) =>
            !excludedItemIds.has(item.id) &&
            item.media?.selectedForDeepDive &&
            Array.isArray(item.media.capturedAssetIds) &&
            item.media.capturedAssetIds.length > 0
        )
      ) {
        hasCapturedMedia = true;
        break;
      }
    }
  }
  await assertAiConsentForTargets(
    hasCapturedMedia ? ["deepseek", "vision"] : ["deepseek"]
  );
}

export interface BuildContactSocialSnapshotParams {
  contactId: string;
  snapshotId: string;
  includeSections?: Partial<Record<SocialSectionKey, boolean>>;
  excludedItemIds?: string[];
  supplementaryNote?: string;
  replaceExistingForSnapshot?: boolean;
  signal?: AbortSignal;
}

export interface BuildContactSocialSnapshotResult {
  snapshot: SocialSnapshotRecord;
  createdTraits: ContactTraitRecord[];
  createdTraitIds: string[];
  personaCautionNote: string;
  suggestedIcebreakers: SocialSnapshotSummary["suggestedIcebreakers"];
  visualAnalysisStats: VisualAnalysisStats;
  archiveDigestStats?: SocialArchiveDigestStats;
}

export async function buildContactSocialSnapshotProfile(
  params: BuildContactSocialSnapshotParams
): Promise<BuildContactSocialSnapshotResult> {
  const contact = await getContactById(params.contactId);
  if (!contact) {
    throw new SnapshotBuildError(404, "联系人不存在", "contact_not_found");
  }

  const snapshot = await getSocialSnapshotById(params.snapshotId);
  if (!snapshot || snapshot.contactId !== contact.id) {
    throw new SnapshotBuildError(
      404,
      "采集快照不存在或不属于该联系人",
      "snapshot_not_found"
    );
  }

  const replaceExistingForSnapshot = Boolean(params.replaceExistingForSnapshot);
  const includeSections: Record<SocialSectionKey, boolean> = {
    posts: params.includeSections?.posts ?? true,
    recommends:
      snapshot.platform === "douyin"
        ? (params.includeSections?.recommends ?? true)
        : false,
    likes: params.includeSections?.likes ?? true,
    favorites: params.includeSections?.favorites ?? true,
  };
  const excludedSet = new Set(params.excludedItemIds || []);

  const filteredSections: Record<SocialSectionKey, SocialSectionResult> = {
    posts: includeSections.posts
      ? {
          ...snapshot.sections.posts,
          items: snapshot.sections.posts.items.filter(
            (it) => !excludedSet.has(it.id)
          ),
        }
      : {
          key: "posts",
          status: "skipped",
          statusMessage: "建档时未勾选",
          items: [],
        },
    recommends: includeSections.recommends
      ? {
          ...snapshot.sections.recommends,
          items: snapshot.sections.recommends.items.filter(
            (it) => !excludedSet.has(it.id)
          ),
        }
      : snapshot.platform !== "douyin"
        ? { key: "recommends", status: "unsupported", items: [] }
        : {
            key: "recommends",
            status: "skipped",
            statusMessage: "建档时未勾选",
            items: [],
          },
    likes: includeSections.likes
      ? {
          ...snapshot.sections.likes,
          items: snapshot.sections.likes.items.filter(
            (it) => !excludedSet.has(it.id)
          ),
        }
      : {
          key: "likes",
          status: "skipped",
          statusMessage: "建档时未勾选",
          items: [],
        },
    favorites: includeSections.favorites
      ? {
          ...snapshot.sections.favorites,
          items: snapshot.sections.favorites.items.filter(
            (it) => !excludedSet.has(it.id)
          ),
        }
      : {
          key: "favorites",
          status: "skipped",
          statusMessage: "建档时未勾选",
          items: [],
        },
  };

  const p = snapshot.profile;
  const hasProfileInfo = Boolean(
    p.nickname?.trim() ||
      p.handle?.trim() ||
      p.bio?.trim() ||
      p.ipLocation?.trim() ||
      p.verifiedText?.trim() ||
      p.tags.length > 0 ||
      p.stats.length > 0
  );
  const totalItems =
    filteredSections.posts.items.length +
    filteredSections.recommends.items.length +
    filteredSections.likes.items.length +
    filteredSections.favorites.items.length;
  const supplementaryNote = params.supplementaryNote?.trim() || undefined;

  if (!hasProfileInfo && totalItems === 0 && !supplementaryNote) {
    throw new SnapshotBuildError(
      400,
      "当前选中的主页资料、内容条目与补充备注均为空，请至少保留一项后再生成画像。",
      "empty_input"
    );
  }

  // Filter out old hypotheses belonging to this snapshot in memory before calling AI;
  // never delete DB rows before extractColdStartProfile succeeds.
  const existingTraitKeys = (await listContactTraits(contact.id))
    .filter((t) => {
      if (t.status !== "hypothesis" && t.status !== "verified") return false;
      if (
        replaceExistingForSnapshot &&
        t.status === "hypothesis" &&
        t.sourceType === "cold_start_social" &&
        t.evidenceRef
      ) {
        try {
          const ref = JSON.parse(t.evidenceRef) as TraitEvidenceRef;
          if (ref && typeof ref === "object" && ref.snapshotId === snapshot.id) {
            return false;
          }
        } catch {
          // Keep if evidenceRef is malformed
        }
      }
      return true;
    })
    .map((t) => t.traitKey);

  const socialCollection: SocialProfileCollection = {
    platform: snapshot.platform,
    inputUrl: snapshot.sourceUrl,
    resolvedUrl: snapshot.resolvedUrl,
    collectedAt: snapshot.createdAt,
    profile: snapshot.profile,
    sections: filteredSections,
  };

  const includedSectionKeys = ALL_SOCIAL_SECTION_KEYS.filter(
    (k) => includeSections[k]
  );
  await assertSnapshotBuildAiConsent(
    snapshot,
    new Set(includedSectionKeys),
    excludedSet
  );
  const itemsById = new Map<string, { assetIds: string[] }>();
  for (const key of includedSectionKeys) {
    for (const it of filteredSections[key].items) {
      itemsById.set(it.id, {
        assetIds: it.media?.capturedAssetIds || [],
      });
    }
  }

  const { visualInsights, stats: visualAnalysisStats } =
    await analyzeSnapshotSelectedMedia({
      snapshot,
      includedSections: new Set(includedSectionKeys),
      excludedItemIds: excludedSet,
      signal: params.signal,
    });
  assertNotAborted(params.signal);

  const extracted = await extractColdStartProfile({
    contactNickname: contact.nickname,
    socialCollection,
    visualInsights,
    supplementaryNote,
    existingTraitKeys,
    snapshotId: snapshot.id,
    archiveDigestCache: snapshot.archiveDigestCache,
    signal: params.signal,
  });
  assertNotAborted(params.signal);

  const selectedTraits = extracted.traits.slice(0, 8);

  // Atomically delete old snapshot hypotheses (if replacing), insert new cold-start traits
  // (including captured media assetIds), and update snapshot summary/status inside a single SQLite transaction.
  let commitResult;
  try {
    commitResult = await commitSocialSnapshotBuildTransaction({
      contactId: contact.id,
      snapshotId: snapshot.id,
      replaceExistingForSnapshot,
      traits: selectedTraits.map((trait) => {
        const citedIds = trait.itemIds || [];
        const assetIds =
          citedIds.length > 0
            ? Array.from(
                new Set(
                  citedIds.flatMap(
                    (itemId) => itemsById.get(itemId)?.assetIds || []
                  )
                )
              ).slice(0, 4)
            : [];
        return {
          category: trait.category,
          traitKey: trait.traitKey,
          traitValue: trait.traitValue,
          sourceSection:
            snapshot.platform !== "douyin" && trait.sourceSection === "recommends"
              ? "mixed"
              : (trait.sourceSection ?? "mixed"),
          evidenceSnippet: trait.evidenceSnippet,
          ...(assetIds.length > 0 ? { assetIds } : {}),
        };
      }),
      personaCautionNote: extracted.personaCautionNote,
      suggestedIcebreakers: extracted.suggestedIcebreakers,
      includedSections: includedSectionKeys,
      supplementaryNote,
      summaryKind: "contact_cold_start",
      visualAnalysisStats,
      archiveDigestStats: extracted.archiveDigestStats,
    });
  } catch (txErr) {
    if (txErr instanceof Error && txErr.message === "snapshot_not_found") {
      throw new SnapshotBuildError(
        404,
        "采集快照不存在或不属于该联系人",
        "snapshot_not_found"
      );
    }
    throw txErr;
  }

  return {
    snapshot: commitResult.snapshot,
    createdTraits: commitResult.createdTraits,
    createdTraitIds: commitResult.createdTraitIds,
    personaCautionNote: extracted.personaCautionNote,
    suggestedIcebreakers: extracted.suggestedIcebreakers,
    visualAnalysisStats,
    archiveDigestStats: extracted.archiveDigestStats,
  };
}

export interface BuildSelfSocialSnapshotParams {
  snapshotId: string;
  selfProfileId?: string;
  includeSections?: Partial<Record<SocialSectionKey, boolean>>;
  excludedItemIds?: string[];
  signal?: AbortSignal;
}

export interface BuildSelfSocialSnapshotResult {
  snapshot: SocialSnapshotRecord;
  fusionDraft: SelfSocialFusionDraft;
  visualAnalysisStats: VisualAnalysisStats;
  archiveDigestStats?: SocialArchiveDigestStats;
}

export async function buildSelfSocialSnapshotProfile(
  params: BuildSelfSocialSnapshotParams
): Promise<BuildSelfSocialSnapshotResult> {
  const selfProfileId = params.selfProfileId?.trim() || "default";
  const snapshot = await getSelfSocialSnapshotById(
    params.snapshotId,
    selfProfileId
  );
  if (!snapshot) {
    throw new SnapshotBuildError(
      404,
      "本人社媒采集快照不存在",
      "snapshot_not_found"
    );
  }

  const currentProfile = await getSelfProfile(selfProfileId);
  const excludedItemIds = new Set(params.excludedItemIds || []);

  const includeFlags: Record<SocialSectionKey, boolean> = {
    posts: params.includeSections?.posts ?? true,
    recommends:
      snapshot.platform === "douyin"
        ? (params.includeSections?.recommends ?? true)
        : false,
    likes: params.includeSections?.likes ?? true,
    favorites: params.includeSections?.favorites ?? true,
  };

  const filteredSections: Partial<Record<SocialSectionKey, SocialSectionResult>> =
    {};
  const includedSectionSet = new Set<SocialSectionKey>();
  let totalItems = 0;

  for (const key of ALL_SOCIAL_SECTION_KEYS) {
    if (key === "recommends" && snapshot.platform !== "douyin") {
      filteredSections[key] = {
        key,
        status: "unsupported",
        items: [],
      };
      continue;
    }
    if (!includeFlags[key]) {
      filteredSections[key] = {
        key,
        status: "skipped",
        statusMessage: "建档时未勾选",
        items: [],
      };
      continue;
    }
    includedSectionSet.add(key);
    const sec = snapshot.sections[key];
    const items = (sec?.items || []).filter(
      (it) => !excludedItemIds.has(it.id)
    );
    totalItems += items.length;
    filteredSections[key] = {
      ...sec,
      key,
      items,
    };
  }

  const p = snapshot.profile;
  const hasProfileInfo = Boolean(
    p.nickname?.trim() ||
      p.bio?.trim() ||
      p.tags.length > 0 ||
      p.ipLocation?.trim() ||
      p.handle?.trim() ||
      p.verifiedText?.trim() ||
      p.stats.length > 0
  );
  if (totalItems === 0 && !hasProfileInfo) {
    throw new SnapshotBuildError(
      400,
      "至少需要保留 1 条作品或具备主页基础资料后再生成自身画像融合草案。",
      "empty_input"
    );
  }

  await assertSnapshotBuildAiConsent(
    snapshot,
    includedSectionSet,
    excludedItemIds
  );

  const { visualInsights, stats: visualAnalysisStats } =
    await analyzeSnapshotSelectedMedia({
      snapshot,
      includedSections: includedSectionSet,
      excludedItemIds,
      signal: params.signal,
    });
  assertNotAborted(params.signal);

  const { archiveDigestStats, ...fusionDraft } =
    await distillSelfProfileFromSocial({
      currentProfile,
      snapshot,
      filteredSections,
      visualInsights,
      visualAnalysisStats,
      signal: params.signal,
    });
  assertNotAborted(params.signal);

  const includedSections = ALL_SOCIAL_SECTION_KEYS.filter((key) => {
    if (!includedSectionSet.has(key)) return false;
    const sec = filteredSections[key];
    return Boolean(
      sec &&
        (sec.items.length > 0 ||
          sec.status === "collected" ||
          sec.status === "partial")
    );
  });

  const nextSummary: SocialSnapshotSummary = {
    summaryKind: "self_merge",
    personaCautionNote: fusionDraft.personaSummaryNote,
    suggestedIcebreakers: [],
    createdTraitIds: [],
    builtAt: fusionDraft.generatedAt,
    includedSections,
    selfFusion: fusionDraft,
    visualAnalysisStats,
    ...(archiveDigestStats ? { archiveDigestStats } : {}),
  };

  const updatedSnapshot =
    (await updateSelfSocialSnapshotSummary(snapshot.id, nextSummary, "built")) ||
    snapshot;

  return {
    snapshot: updatedSnapshot,
    fusionDraft,
    visualAnalysisStats,
    archiveDigestStats,
  };
}
