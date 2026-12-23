import { NextResponse } from "next/server";
import { z } from "zod";
import { createContact, listContacts } from "@/db/repositories";
import { handleApiError } from "@/lib/http";

export const dynamic = "force-dynamic";

const CreateContactSchema = z.object({
  nickname: z.string().min(1, "请填写对方昵称或代号"),
  relationshipStage: z
    .enum(["initial", "warming", "flirting", "cooling", "dating", "work", "friend"])
    .optional(),
  currentGoal: z.string().optional(),
  summaryNote: z.string().optional(),
});

export async function GET() {
  try {
    const contacts = await listContacts();
    return NextResponse.json({ contacts });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = CreateContactSchema.parse(body);
    const contact = await createContact(parsed);
    return NextResponse.json({ contact }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
