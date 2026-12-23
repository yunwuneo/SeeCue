import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createEpisodicLessonIdempotent,
  createMemoryFacts,
  deleteEpisodicLesson,
  deleteMemoryFact,
  getContactById,
} from "@/db/repositories";
import { handleApiError } from "@/lib/http";
import { MEMORY_LIMITS } from "@/lib/simulation-utils";

const AddFactSchema = z.object({
  type: z.literal("fact"),
  category: z.enum(["preference", "event", "schedule", "person", "taboo"]),
  factText: z.string().trim().min(1).max(MEMORY_LIMITS.factText),
  importance: z.number().int().min(1).max(5).default(3),
});

const AddLessonSchema = z.object({
  type: z.literal("lesson"),
  polarity: z.enum(["positive", "negative"]),
  scenarioTag: z.string().trim().min(1).max(MEMORY_LIMITS.scenarioTag),
  triggerAction: z.string().trim().min(1).max(MEMORY_LIMITS.triggerAction),
  targetReaction: z.string().trim().min(1).max(MEMORY_LIMITS.targetReaction),
  actionableRule: z.string().trim().min(1).max(MEMORY_LIMITS.actionableRule),
});

const AddMemorySchema = z.discriminatedUnion("type", [AddFactSchema, AddLessonSchema]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!(await getContactById(id))) {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }
    const body = await request.json();
    const parsed = AddMemorySchema.parse(body);
    if (parsed.type === "fact") {
      const [fact] = await createMemoryFacts([
        {
          contactId: id,
          category: parsed.category,
          factText: parsed.factText,
          importance: parsed.importance,
        },
      ]);
      return NextResponse.json({ fact }, { status: 201 });
    }
    const { lesson, deduplicated } = await createEpisodicLessonIdempotent({
      contactId: id,
      polarity: parsed.polarity,
      scenarioTag: parsed.scenarioTag,
      triggerAction: parsed.triggerAction,
      targetReaction: parsed.targetReaction,
      actionableRule: parsed.actionableRule,
    });
    return NextResponse.json(
      { lesson, deduplicated },
      { status: deduplicated ? 200 : 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const itemId = searchParams.get("itemId");
    if (!type || !itemId) {
      return NextResponse.json({ error: "缺少 type 或 itemId 参数" }, { status: 400 });
    }
    if (type === "fact") {
      await deleteMemoryFact(itemId, id);
    } else if (type === "lesson") {
      await deleteEpisodicLesson(itemId, id);
    } else {
      return NextResponse.json({ error: "无效的 type 参数" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
