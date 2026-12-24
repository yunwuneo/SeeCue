import { NextResponse } from "next/server";
import { z } from "zod";
import {
  commitSocialSnapshotBuildTransaction,
  getContactById,
  getSocialSnapshotById,
  listContactTraits,
} from "@/db/repositories";
import {
  analyzeSnapshotSelectedMedia,
  extractColdStartProfile,
} from "@/lib/ai/workflows";
import { AppHttpError, handleApiError } from "@/lib/http";
import { ALL_SOCIAL_SECTION_KEYS } from "@/types/domain";
import type {
  SocialProfileCollection,
  SocialSectionKey,
  TraitEvidenceRef,
} from "@/types/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BuildSocialProfileSchema = z.object({
  snapshotId: z.string().min(1),
  includeSections: z
    .object({
      posts: z.boolean().default(true),
      recommends: z.boolean().default(true),
      likes: z.boolean().default(true),
      favorites: z.boolean().default(true),
    })
    .optional(),
  excludedItemIds: z.array(z.string().max(120)).max(50_000).optional(),
  supplementaryNote: z.string().max(4000).optional(),
  replaceExistingForSnapshot: z.boolean().default(false),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const contact = await getContactById(id);
    if (!contact) {
      throw new AppHttpError(404, "联系人不存在", "contact_not_found");
    }

    const body = await request.json();
    const parsed = BuildSocialProfileSchema.parse(body);

    const snapshot = await getSocialSnapshotById(parsed.snapshotId);
    if (!snapshot || snapshot.contactId !== contact.id) {
      throw new AppHttpError(404, "采集快照不存在或不属于该联系人", "snapshot_not_found");
    }

    const includeSections: Record<SocialSectionKey, boolean> = {
      posts: parsed.includeSections?.posts ?? true,
      recommends:
        snapshot.platform === "douyin"
          ? (parsed.includeSections?.recommends ?? true)
          : false,
      likes: parsed.includeSections?.likes ?? true,
      favorites: parsed.includeSections?.favorites ?? true,
    };
    const excludedSet = new Set(parsed.excludedItemIds || []);

    const filteredSections = {
      posts: includeSections.posts
        ? {
            ...snapshot.sections.posts,
            items: snapshot.sections.posts.items.filter((it) => !excludedSet.has(it.id)),
          }
        : { key: "posts" as const, status: "skipped" as const, statusMessage: "建档时未勾选", items: [] },
      recommends: includeSections.recommends
        ? {
            ...snapshot.sections.recommends,
            items: snapshot.sections.recommends.items.filter((it) => !excludedSet.has(it.id)),
          }
        : snapshot.platform !== "douyin"
          ? { key: "recommends" as const, status: "unsupported" as const, items: [] }
          : { key: "recommends" as const, status: "skipped" as const, statusMessage: "建档时未勾选", items: [] },
      likes: includeSections.likes
        ? {
            ...snapshot.sections.likes,
            items: snapshot.sections.likes.items.filter((it) => !excludedSet.has(it.id)),
          }
        : { key: "likes" as const, status: "skipped" as const, statusMessage: "建档时未勾选", items: [] },
      favorites: includeSections.favorites
        ? {
            ...snapshot.sections.favorites,
            items: snapshot.sections.favorites.items.filter((it) => !excludedSet.has(it.id)),
          }
        : {
            key: "favorites" as const,
            status: "skipped" as const,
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
    const supplementaryNote = parsed.supplementaryNote?.trim() || undefined;

    if (!hasProfileInfo && totalItems === 0 && !supplementaryNote) {
      throw new AppHttpError(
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
          parsed.replaceExistingForSnapshot &&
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
      });

    const extracted = await extractColdStartProfile({
      contactNickname: contact.nickname,
      socialCollection,
      visualInsights,
      supplementaryNote,
      existingTraitKeys,
      snapshotId: snapshot.id,
      archiveDigestCache: snapshot.archiveDigestCache,
    });

    const selectedTraits = extracted.traits.slice(0, 8);

    // Atomically delete old snapshot hypotheses (if replacing), insert new cold-start traits
    // (including captured media assetIds), and update snapshot summary/status inside a single SQLite transaction.
    let commitResult;
    try {
      commitResult = await commitSocialSnapshotBuildTransaction({
        contactId: contact.id,
        snapshotId: snapshot.id,
        replaceExistingForSnapshot: parsed.replaceExistingForSnapshot,
        traits: selectedTraits.map((trait) => {
          const citedIds = trait.itemIds || [];
          const assetIds =
            citedIds.length > 0
              ? Array.from(
                  new Set(
                    citedIds.flatMap((itemId) => itemsById.get(itemId)?.assetIds || [])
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
        throw new AppHttpError(404, "采集快照不存在或不属于该联系人", "snapshot_not_found");
      }
      throw txErr;
    }

    return NextResponse.json({
      snapshot: commitResult.snapshot,
      createdTraits: commitResult.createdTraits,
      createdTraitIds: commitResult.createdTraitIds,
      personaCautionNote: extracted.personaCautionNote,
      suggestedIcebreakers: extracted.suggestedIcebreakers,
      visualAnalysisStats,
      archiveDigestStats: extracted.archiveDigestStats,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
