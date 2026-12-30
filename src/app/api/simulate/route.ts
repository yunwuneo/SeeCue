import { NextResponse } from "next/server";
import { z } from "zod";
import { getContactById, updateSimulationFeedback } from "@/db/repositories";
import { runSimulationWorkflow } from "@/lib/ai/workflows";
import { assertAiConsentForTargets } from "@/lib/compliance";
import { handleApiError } from "@/lib/http";
import { SIMULATE_LIMITS } from "@/lib/simulation-utils";

const SimulateRequestSchema = z.object({
  contactId: z.string().trim().min(1),
  mode: z.enum(["coach", "sandbox", "postmortem"]),
  userGoal: z.string().max(SIMULATE_LIMITS.userGoal).optional(),
  inputContext: z.string().max(SIMULATE_LIMITS.inputContext).default(""),
  draftMessage: z.string().max(SIMULATE_LIMITS.draftMessage).optional(),
  stageOverride: z
    .enum(["initial", "warming", "flirting", "cooling", "dating", "work", "friend"])
    .optional(),
  imageDataUrls: z.array(z.string().min(1)).max(4).optional(),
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

    if (!(await getContactById(parsed.contactId))) {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }

    const hasDraft = Boolean(parsed.draftMessage?.trim());
    const hasInputContext = Boolean(parsed.inputContext.trim());
    const hasImages = Boolean(parsed.imageDataUrls && parsed.imageDataUrls.length > 0);

    if (parsed.mode !== "sandbox" && hasDraft) {
      return NextResponse.json(
        { error: "仅发前看看模式支持 draftMessage 字段" },
        { status: 400 }
      );
    }

    if (parsed.mode === "sandbox") {
      if (!hasDraft && !hasInputContext) {
        return NextResponse.json(
          { error: "请填写你打算发出去的草稿内容" },
          { status: 400 }
        );
      }
    } else if (!hasInputContext && !hasImages) {
      return NextResponse.json(
        { error: "请输入聊天记录或粘贴对话截图" },
        { status: 400 }
      );
    }

    await assertAiConsentForTargets(hasImages ? ["deepseek", "vision"] : ["deepseek"]);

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
    await updateSimulationFeedback(simulationId, patch);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
