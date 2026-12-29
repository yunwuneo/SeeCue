import { NextResponse } from "next/server";
import { z } from "zod";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";
import {
  SnapshotBuildError,
  buildContactSocialSnapshotProfile,
} from "@/lib/social/snapshot-builder";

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
    assertSettingsWriteAllowed(request, { checkEditable: false });
    const { id } = await context.params;
    const body = await request.json();
    const parsed = BuildSocialProfileSchema.parse(body);

    const result = await buildContactSocialSnapshotProfile({
      contactId: id,
      snapshotId: parsed.snapshotId,
      includeSections: parsed.includeSections,
      excludedItemIds: parsed.excludedItemIds,
      supplementaryNote: parsed.supplementaryNote,
      replaceExistingForSnapshot: parsed.replaceExistingForSnapshot,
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
