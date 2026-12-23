import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createContactTrait,
  deleteContactTrait,
  updateContactTrait,
} from "@/db/repositories";
import { handleApiError } from "@/lib/http";

const CreateTraitSchema = z.object({
  category: z.enum([
    "interest",
    "aesthetic",
    "personality",
    "comm_style",
    "boundary",
    "background",
  ]),
  traitKey: z.string().min(1),
  traitValue: z.string().min(1),
  sourceType: z.enum(["cold_start_social", "real_chat", "user_manual"]).default("user_manual"),
  confidence: z.enum(["low", "medium", "high"]).default("medium"),
  status: z.enum(["hypothesis", "verified", "contradicted", "archived"]).default("verified"),
});

const PatchTraitSchema = z.object({
  traitId: z.string().min(1),
  traitKey: z.string().min(1).optional(),
  traitValue: z.string().min(1).optional(),
  confidence: z.enum(["low", "medium", "high"]).optional(),
  status: z.enum(["hypothesis", "verified", "contradicted", "archived"]).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = CreateTraitSchema.parse(body);
    const trait = await createContactTrait({
      contactId: id,
      ...parsed,
    });
    return NextResponse.json({ trait }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const { traitId, ...patch } = PatchTraitSchema.parse(body);
    const trait = await updateContactTrait(traitId, patch);
    if (!trait) {
      return NextResponse.json({ error: "画像条目不存在" }, { status: 404 });
    }
    return NextResponse.json({ trait });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const traitId = searchParams.get("traitId");
    if (!traitId) {
      return NextResponse.json({ error: "缺少 traitId" }, { status: 400 });
    }
    await deleteContactTrait(traitId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
