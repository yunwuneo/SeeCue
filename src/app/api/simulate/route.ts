import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getContactById,
  getSimulationById,
  updateSimulationFeedback,
} from "@/db/repositories";
import { isAbortError } from "@/lib/ai/client";
import {
  archiveSimulationToMemory,
  runSimulationWorkflow,
} from "@/lib/ai/workflows";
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
  baseSimulationId: z.string().trim().min(1).optional(),
  refinementPreset: z
    .enum([
      "shorter",
      "relaxed",
      "less_polite",
      "different_angle",
      "restrained_rewrite",
    ])
    .optional(),
  refinementNote: z.string().max(200).optional(),
  archiveToMemory: z.boolean().optional(),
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

    const contact = await getContactById(parsed.contactId);
    if (!contact) {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }

    if (parsed.mode === "postmortem" && parsed.refinementPreset) {
      return NextResponse.json(
        { error: "复盘模式暂不支持微调重写" },
        { status: 400 }
      );
    }

    let baseSimulation = undefined;
    if (parsed.baseSimulationId) {
      const found = await getSimulationById(parsed.baseSimulationId);
      if (!found || found.contactId !== parsed.contactId) {
        return NextResponse.json(
          { error: "未找到对应的历史推演记录" },
          { status: 404 }
        );
      }
      if (found.mode !== parsed.mode) {
        return NextResponse.json(
          { error: "微调记录与当前推演模式不一致" },
          { status: 400 }
        );
      }
      baseSimulation = found;
    }

    const hasDraft = Boolean(parsed.draftMessage?.trim());
    const hasInputContext = Boolean(parsed.inputContext.trim());
    const hasImages = Boolean(parsed.imageDataUrls && parsed.imageDataUrls.length > 0);
    const hasBase = Boolean(baseSimulation);

    if (parsed.mode !== "sandbox" && hasDraft) {
      return NextResponse.json(
        { error: "仅草稿排雷模式支持 draftMessage 字段" },
        { status: 400 }
      );
    }

    if (parsed.mode === "sandbox") {
      if (!hasDraft && !hasInputContext && !hasBase) {
        return NextResponse.json(
          { error: "请填写你打算发出去的草稿内容" },
          { status: 400 }
        );
      }
    } else if (!hasInputContext && !hasImages && !hasBase) {
      return NextResponse.json(
        { error: "请输入聊天记录或粘贴对话截图" },
        { status: 400 }
      );
    }

    const runResult = await runSimulationWorkflow({
      ...parsed,
      baseSimulation,
      signal: request.signal,
    });

    let simulation = runResult.simulation;
    let archiveResult:
      | {
          ok: true;
          alreadyArchived: boolean;
          sessionId: string;
          messagesCount: number;
          factsCount: number;
          lessonsCount: number;
          proposalsCount: number;
          extractionError: string | null;
        }
      | { ok: false; error: string }
      | undefined;

    if (parsed.mode === "postmortem" && parsed.archiveToMemory === true) {
      try {
        const archived = await archiveSimulationToMemory({
          contactId: contact.id,
          contactNickname: contact.nickname,
          simulation,
          title: runResult.inferredTitle,
          runExtraction: true,
          includePostmortemLessons: true,
          inMemoryParsedMessages: runResult.parsedMessages,
          signal: request.signal,
        });
        if (archived.simulation) {
          simulation = archived.simulation;
        }
        archiveResult = {
          ok: true,
          alreadyArchived: archived.alreadyArchived,
          sessionId: archived.session.id,
          messagesCount: archived.messagesCount,
          factsCount: archived.extraction?.facts.length ?? 0,
          lessonsCount:
            (archived.extraction?.lessons.length ?? 0) +
            archived.postmortemLessonsAdded,
          proposalsCount: archived.extraction?.proposals.length ?? 0,
          extractionError: archived.extractionError,
        };
      } catch (archErr) {
        if (request.signal.aborted || isAbortError(archErr)) {
          throw archErr;
        }
        archiveResult = {
          ok: false,
          error:
            archErr instanceof Error
              ? archErr.message
              : "复盘已生成，但自动归档记忆失败",
        };
      }
    }

    return NextResponse.json(
      {
        simulation,
        ...(archiveResult !== undefined ? { archiveResult } : {}),
      },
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
