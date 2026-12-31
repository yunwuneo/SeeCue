import { z } from "zod";
import { createAgentTurnNdjsonResponse } from "@/lib/agent/engine";
import { createNodeAgentHost } from "@/lib/agent/node-host";
import { CoachHandoffDraftSchema } from "@/lib/ai/schemas";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SendMessageSchema = z.object({
  content: z.string().max(8000).default(""),
  imageDataUrls: z.array(z.string().min(1)).max(4).optional(),
  activeContactId: z.string().trim().min(1).optional(),
  handoffContext: CoachHandoffDraftSchema.optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    const { id } = await context.params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }

    const parsed = SendMessageSchema.parse(body);
    return await createAgentTurnNdjsonResponse({
      conversationId: id,
      content: parsed.content,
      imageDataUrls: parsed.imageDataUrls,
      activeContactId: parsed.activeContactId,
      handoffContext: parsed.handoffContext,
      host: createNodeAgentHost(),
      signal: request.signal,
    });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
