import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getSelfProfile,
  listSelfSocialSnapshots,
  listStyleSamples,
  upsertSelfProfile,
} from "@/db/repositories";
import { handleApiError } from "@/lib/http";

export const dynamic = "force-dynamic";

const SelfLifeProfileSchema = z.object({
  interests: z.array(z.string().max(60)).max(12),
  lifestyle: z.string().max(200),
  appearanceAndStyle: z.string().max(200),
  publicExpressionStyle: z.string().max(160),
  publicImpression: z.string().max(200),
  valueHighlights: z.array(z.string().max(80)).max(8),
  selfBioSummary: z.string().max(120),
  sourceSummary: z
    .object({
      lastMergedAt: z.number().finite().optional(),
      mergedSnapshotIds: z.array(z.string().max(80)).max(50).optional(),
      templateConfirmedAt: z.number().finite().optional(),
    })
    .optional(),
});

const UpdateSelfProfileSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  surfaceStyle: z.object({
    sentenceLength: z.string(),
    punctuationHabit: z.string(),
    catchphrases: z.array(z.string()),
    emojiHabit: z.string(),
    chunkingHabit: z.string(),
  }),
  corePersona: z.object({
    humorStyle: z.string(),
    expressionBoundary: z.string(),
    socialVibe: z.string(),
  }),
  antiPatterns: z.array(z.string()),
  lifeProfile: SelfLifeProfileSchema.optional(),
});

export async function GET() {
  try {
    const profile = await getSelfProfile("default");
    const samples = await listStyleSamples(profile.id);
    const socialSnapshots = await listSelfSocialSnapshots(profile.id, 10);
    return NextResponse.json({ profile, samples, socialSnapshots });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const parsed = UpdateSelfProfileSchema.parse(body);
    const profile = await upsertSelfProfile(parsed);
    const samples = await listStyleSamples(profile.id);
    const socialSnapshots = await listSelfSocialSnapshots(profile.id, 10);
    return NextResponse.json({ profile, samples, socialSnapshots });
  } catch (err) {
    return handleApiError(err);
  }
}
