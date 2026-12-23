import { NextResponse } from "next/server";
import { z } from "zod";
import { getContactById, getSimulationById } from "@/db/repositories";
import { archiveSimulationToMemory } from "@/lib/ai/workflows";
import { AppHttpError, handleApiError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ArchiveSimulationSchema = z.object({
  simulationId: z.string().trim().min(1),
  title: z.string().max(80).optional(),
  runExtraction: z.boolean().default(true),
  includePostmortemLessons: z.boolean().default(true),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const contact = await getContactById(id);
    if (!contact) {
      throw new AppHttpError(404, "联系人不存在", "contact_not_found");
    }

    const body = await request.json();
    const parsed = ArchiveSimulationSchema.parse(body);

    const simulation = await getSimulationById(parsed.simulationId);
    if (!simulation || simulation.contactId !== contact.id) {
      throw new AppHttpError(404, "参谋记录不存在或不属于该联系人", "simulation_not_found");
    }

    const result = await archiveSimulationToMemory({
      contactId: contact.id,
      contactNickname: contact.nickname,
      simulation,
      title: parsed.title,
      runExtraction: parsed.runExtraction,
      includePostmortemLessons: parsed.includePostmortemLessons,
      signal: request.signal,
    });

    return NextResponse.json(
      {
        alreadyArchived: result.alreadyArchived,
        session: result.session,
        messagesCount: result.messagesCount,
        reusedParsedMessages: result.reusedParsedMessages,
        extraction: result.extraction,
        postmortemLessonsAdded: result.postmortemLessonsAdded,
        extractionError: result.extractionError,
        simulation: result.simulation ?? simulation,
      },
      { status: 200 }
    );
  } catch (err) {
    if (err && typeof err === "object" && "statusCode" in err) {
      const maybe = err as { statusCode?: unknown; message?: unknown; code?: unknown };
      if (typeof maybe.statusCode === "number" && typeof maybe.message === "string") {
        return handleApiError(
          new AppHttpError(
            maybe.statusCode,
            maybe.message,
            typeof maybe.code === "string" ? maybe.code : undefined
          )
        );
      }
    }
    return handleApiError(err);
  }
}
