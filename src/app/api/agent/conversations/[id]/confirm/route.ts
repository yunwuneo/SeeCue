import { NextResponse } from "next/server";
import { z } from "zod";
import {
  AgentConfirmError,
  executeAgentConfirmation,
} from "@/lib/agent/confirm";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const ConfirmSchema = z.object({
  messageId: z.string().trim().min(1),
  confirmationId: z.string().trim().min(1),
  decision: z.enum(["confirm", "cancel"]),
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

    const parsed = ConfirmSchema.parse(body);
    const result = await executeAgentConfirmation({
      conversationId: id,
      messageId: parsed.messageId,
      confirmationId: parsed.confirmationId,
      decision: parsed.decision,
    });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof AgentConfirmError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
