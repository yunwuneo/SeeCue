import { NextResponse } from "next/server";
import { z } from "zod";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";
import {
  SnapshotBuildError,
  buildSelfSocialSnapshotProfile,
} from "@/lib/social/snapshot-builder";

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
    assertSettingsWriteAllowed(request, { checkEditable: false });
    const body = await request.json();
    const parsed = BuildSelfSocialSchema.parse(body);

    const result = await buildSelfSocialSnapshotProfile({
      snapshotId: parsed.snapshotId,
      selfProfileId: "default",
      includeSections: parsed.includeSections,
      excludedItemIds: parsed.excludedItemIds,
      signal: request.signal,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof SnapshotBuildError) {
      return handleApiError(
        new AppHttpError(err.statusCode, err.message, err.code)
      );
    }
    return handleApiError(err);
  }
}
