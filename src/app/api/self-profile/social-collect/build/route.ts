import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getSelfProfile,
  getSelfSocialSnapshotById,
  updateSelfSocialSnapshotSummary,
} from "@/db/repositories";
import {
  analyzeSnapshotSelectedMedia,
  distillSelfProfileFromSocial,
} from "@/lib/ai/workflows";
import { AppHttpError, handleApiError } from "@/lib/http";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  SocialSectionKey,
  SocialSectionResult,
  SocialSnapshotSummary,
} from "@/types/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BuildSelfSocialSchema = z.object({
  snapshotId: z.string().min(1),
  includeSections: z
    .object({
      posts: z.boolean().optional(),
      recommends: z.boolean().optional(),
      likes: z.boolean().optional(),
      favorites: z.boolean().optional(),
    })
    .optional(),
  excludedItemIds: z.array(z.string().max(120)).max(50_000).optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = BuildSelfSocialSchema.parse(body);

    const snapshot = await getSelfSocialSnapshotById(parsed.snapshotId, "default");
    if (!snapshot) {
      throw new AppHttpError(404, "本人社媒采集快照不存在", "snapshot_not_found");
    }

    const currentProfile = await getSelfProfile("default");
    const excludedItemIds = new Set(parsed.excludedItemIds || []);

    const includeFlags: Record<SocialSectionKey, boolean> = {
      posts: parsed.includeSections?.posts ?? true,
      recommends:
        snapshot.platform === "douyin"
          ? (parsed.includeSections?.recommends ?? true)
          : false,
      likes: parsed.includeSections?.likes ?? true,
      favorites: parsed.includeSections?.favorites ?? true,
    };

    const filteredSections: Partial<Record<SocialSectionKey, SocialSectionResult>> = {};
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
      const items = (sec?.items || []).filter((it) => !excludedItemIds.has(it.id));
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
      throw new AppHttpError(
        400,
        "至少需要保留 1 条作品或具备主页基础资料后再生成自身画像融合草案。",
        "empty_input"
      );
    }

    const { visualInsights, stats: visualAnalysisStats } =
      await analyzeSnapshotSelectedMedia({
        snapshot,
        includedSections: includedSectionSet,
        excludedItemIds,
      });

    const { archiveDigestStats, ...fusionDraft } = await distillSelfProfileFromSocial({
      currentProfile,
      snapshot,
      filteredSections,
      visualInsights,
      visualAnalysisStats,
    });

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

    return NextResponse.json({
      snapshot: updatedSnapshot,
      fusionDraft,
      visualAnalysisStats,
      archiveDigestStats,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
