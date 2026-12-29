import { NextResponse } from "next/server";
import { z } from "zod";
import {
  deleteAgentConversation,
  getAgentConversationById,
  getContactById,
  listAgentMessages,
  updateAgentConversation,
} from "@/db/repositories";
import { abortConversationRun, isConversationBusy } from "@/lib/agent/engine";
import { hydrateAgentMessage } from "@/lib/agent/types";
import { AppHttpError, handleApiError } from "@/lib/http";
import {
  assertSameOriginWriteHeaders,
  assertSettingsReadAllowed,
  assertSettingsWriteAllowed,
} from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const PatchConversationSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  pinned: z.boolean().optional(),
  lastContactId: z.string().trim().min(1).nullable().optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSettingsReadAllowed(request);
    const { id } = await context.params;
    const conversation = await getAgentConversationById(id);
    if (!conversation) {
      throw new AppHttpError(404, "对话不存在", "conversation_not_found");
    }
    const storedMessages = await listAgentMessages(id);
    return NextResponse.json(
      {
        conversation,
        messages: storedMessages.map(hydrateAgentMessage),
        busy: isConversationBusy(id),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}

export async function PATCH(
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

    const parsed = PatchConversationSchema.parse(body);
    if (parsed.lastContactId) {
      const contact = await getContactById(parsed.lastContactId);
      if (!contact) {
        throw new AppHttpError(404, "指定的联系人不存在", "contact_not_found");
      }
    }

    const updated = await updateAgentConversation(id, parsed);
    if (!updated) {
      throw new AppHttpError(404, "对话不存在", "conversation_not_found");
    }

    return NextResponse.json(
      { conversation: updated },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginWriteHeaders(request);
    const { id } = await context.params;
    abortConversationRun(id);
    const deleted = await deleteAgentConversation(id);
    if (!deleted) {
      throw new AppHttpError(404, "对话不存在", "conversation_not_found");
    }
    return NextResponse.json(
      { ok: true, id },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
