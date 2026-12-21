import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createEpisodicLessons,
  createMemoryFacts,
  deleteEpisodicLesson,
  deleteMemoryFact,
} from "@/db/repositories";
import { handleApiError } from "@/lib/http";

const AddFactSchema = z.object({
  type: z.literal("fact"),
  category: z.enum(["preference", "event", "schedule", "person", "taboo"]),
  factText: z.string().min(1),
  importance: z.number().int().min(1).max(5).default(3),
});

const AddLessonSchema = z.object({
  type: z.literal("lesson"),
  polarity: z.enum(["positive", "negative"]),
  scenarioTag: z.string().min(1),
  triggerAction: z.string().min(1),
  targetReaction: z.string().min(1),
  actionableRule: z.string().min(1),
});

const AddMemorySchema = z.discriminatedUnion("type", [AddFactSchema, AddLessonSchema]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = AddMemorySchema.parse(body);
    if (parsed.type === "fact") {
      const [fact] = createMemoryFacts([
        {
          contactId: id,
          category: parsed.category,
          factText: parsed.factText,
          importance: parsed.importance,
        },
      ]);
      return NextResponse.json({ fact }, { status: 201 });
    }
    const [lesson] = createEpisodicLessons([
      {
        contactId: id,
        polarity: parsed.polarity,
        scenarioTag: parsed.scenarioTag,
        triggerAction: parsed.triggerAction,
        targetReaction: parsed.targetReaction,
        actionableRule: parsed.actionableRule,
      },
    ]);
    return NextResponse.json({ lesson }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const itemId = searchParams.get("itemId");
    if (!type || !itemId) {
      return NextResponse.json({ error: "缺少 type 或 itemId 参数" }, { status: 400 });
    }
    if (type === "fact") {
      deleteMemoryFact(itemId);
    } else if (type === "lesson") {
      deleteEpisodicLesson(itemId);
    } else {
      return NextResponse.json({ error: "无效的 type 参数" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
