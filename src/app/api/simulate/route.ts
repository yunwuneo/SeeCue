import { NextResponse } from "next/server";
import { z } from "zod";
import { getContactById, updateSimulationFeedback } from "@/db/repositories";
import { SimulateRequestSchema } from "@/lib/ai/schemas";
import { runSimulationWorkflow } from "@/lib/ai/workflows";
import { assertAiConsentForTargets } from "@/lib/compliance";
import { handleApiError } from "@/lib/http";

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
    const isRefine = Boolean(parsed.refinement);

    if (isRefine) {
      if (parsed.mode !== "coach") {
        return NextResponse.json(
          { error: "仅帮我回模式支持原地微调" },
          { status: 400 }
        );
      }
      if (hasDraft) {
        return NextResponse.json(
          { error: "微调请求不能同时携带 draftMessage" },
          { status: 400 }
        );
      }
      if (hasImages) {
        return NextResponse.json(
          { error: "微调请求不支持重新附带截图" },
          { status: 400 }
        );
      }
    } else {
      if (parsed.mode !== "sandbox" && hasDraft) {
        return NextResponse.json(
          { error: "仅发前看看模式支持 draftMessage 字段" },
          { status: 400 }
        );
      }

      if (parsed.mode === "sandbox") {
        if (!hasDraft && !hasInputContext && !hasImages) {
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
    }

    await assertAiConsentForTargets(hasImages ? ["deepseek", "vision"] : ["deepseek"]);

    let detectedDraft: string | null = null;
    const simulation = await runSimulationWorkflow({
      ...parsed,
      signal: request.signal,
      onDraftDetected: (draft) => {
        detectedDraft = draft;
      },
    });
    return NextResponse.json(
      detectedDraft ? { simulation, detectedDraft } : { simulation },
      { status: 201 }
    );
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
