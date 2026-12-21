import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getSelfProfile,
  listStyleSamples,
  upsertSelfProfile,
} from "@/db/repositories";
import { handleApiError } from "@/lib/http";

export const dynamic = "force-dynamic";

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
});

export async function GET() {
  try {
    const profile = getSelfProfile("default");
    const samples = listStyleSamples(profile.id);
    return NextResponse.json({ profile, samples });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const parsed = UpdateSelfProfileSchema.parse(body);
    const profile = upsertSelfProfile(parsed);
    return NextResponse.json({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}
