import { NextResponse } from "next/server";
import { z } from "zod";
import {
  deleteContact,
  getContactById,
  listChatSessions,
  listContactTraits,
  listEpisodicLessons,
  listMemoryFacts,
  listProposals,
  listSimulations,
  listSocialSnapshots,
  updateContact,
} from "@/db/repositories";
import { handleApiError } from "@/lib/http";
import { cancelContactSocialJobs } from "@/lib/social/browser-manager";

export const dynamic = "force-dynamic";

const UpdateContactSchema = z.object({
  nickname: z.string().min(1).optional(),
  relationshipStage: z
    .enum(["initial", "warming", "flirting", "cooling", "dating", "work", "friend"])
    .optional(),
  currentGoal: z.string().nullable().optional(),
  summaryNote: z.string().nullable().optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const contact = await getContactById(id);
    if (!contact) {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }
    return NextResponse.json({
      contact,
      traits: await listContactTraits(id),
      proposals: await listProposals(id, "pending"),
      sessions: await listChatSessions(id),
      facts: await listMemoryFacts(id),
      lessons: await listEpisodicLessons(id),
      simulations: await listSimulations(id, 15),
      socialSnapshots: await listSocialSnapshots(id, 5),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = UpdateContactSchema.parse(body);
    const contact = await updateContact(id, parsed);
    if (!contact) {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }
    return NextResponse.json({ contact });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    cancelContactSocialJobs(id);
    const result = await deleteContact(id);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
