import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getSelfSocialSnapshotById,
  updateSelfSocialSnapshotSummary,
} from "@/db/repositories";
import { AppHttpError, handleApiError } from "@/lib/http";
import type {
  SelfSocialFusionDraft,
  SocialSnapshotSummary,
} from "@/types/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PatchSelfSocialSnapshotSchema = z.object({
  fusionStatus: z.enum(["pending", "merged", "dismissed"]),
  mergedCount: z.number().int().min(0).max(100).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ snapshotId: string }> }
) {
  try {
    const { snapshotId } = await context.params;
    const body = await request.json();
    const parsed = PatchSelfSocialSnapshotSchema.parse(body);

    const snapshot = await getSelfSocialSnapshotById(snapshotId, "default");
    if (!snapshot || !snapshot.summary?.selfFusion) {
      throw new AppHttpError(
        404,
        "本人社媒快照或融合草案不存在",
        "fusion_draft_not_found"
      );
    }

    const nextFusion: SelfSocialFusionDraft = {
      ...snapshot.summary.selfFusion,
      status: parsed.fusionStatus,
      ...(parsed.fusionStatus === "merged"
        ? {
            mergedAt: Date.now(),
            ...(parsed.mergedCount !== undefined
              ? { mergedCount: parsed.mergedCount }
              : {}),
          }
        : {}),
    };

    const nextSummary: SocialSnapshotSummary = {
      ...snapshot.summary,
      selfFusion: nextFusion,
    };

    const updatedSnapshot = await updateSelfSocialSnapshotSummary(
      snapshot.id,
      nextSummary
    );
    if (!updatedSnapshot) {
      throw new AppHttpError(
        404,
        "本人社媒快照不存在",
        "snapshot_not_found"
      );
    }

    return NextResponse.json({
      snapshot: updatedSnapshot,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
