import { NextResponse } from "next/server";
import { z } from "zod";
import { updateSimulationFeedback } from "@/db/repositories";
import { runSimulationWorkflow } from "@/lib/ai/workflows";
import { handleApiError } from "@/lib/http";

const SimulateRequestSchema = z.object({
  contactId: z.string().min(1),
  mode: z.enum(["coach", "sandbox", "postmortem"]),
  userGoal: z.string().optional(),
  inputContext: z.string().default(""),
  stageOverride: z
    .enum(["initial", "warming", "flirting", "cooling", "dating", "work", "friend"])
    .optional(),
  imageDataUrls: z.array(z.string()).max(4).optional(),
});

const FeedbackSchema = z.object({
  simulationId: z.string().min(1),
  selectedOptionIdx: z.number().int().min(0).max(5).nullable().optional(),
  userFeedback: z
    .enum(["adopted", "ooc", "too_cringey", "worked", "backfired"])
    .nullable()
    .optional(),
  feedbackNote: z.string().nullable().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = SimulateRequestSchema.parse(body);
    if (!parsed.inputContext.trim() && (!parsed.imageDataUrls || parsed.imageDataUrls.length === 0)) {
      return NextResponse.json(
        { error: "请输入对话上下文/待测草稿，或直接粘贴截图" },
        { status: 400 }
      );
    }

    const simulation = await runSimulationWorkflow(parsed);
    return NextResponse.json({ simulation }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const { simulationId, ...patch } = FeedbackSchema.parse(body);
    updateSimulationFeedback(simulationId, patch);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
