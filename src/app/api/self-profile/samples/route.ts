import { NextResponse } from "next/server";
import { z } from "zod";
import { createStyleSample, deleteStyleSample } from "@/db/repositories";
import { handleApiError } from "@/lib/http";

const CreateSampleSchema = z.object({
  scenarioTag: z.string().min(1),
  contextPrompt: z.string().min(1),
  myActualReply: z.string().min(1),
  whyItWorks: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = CreateSampleSchema.parse(body);
    const sample = await createStyleSample(parsed);
    return NextResponse.json({ sample }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "缺少 id 参数" }, { status: 400 });
    }
    await deleteStyleSample(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
