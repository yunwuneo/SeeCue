import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createAgentConversation,
  getContactById,
  listAgentConversations,
} from "@/db/repositories";
import { AppHttpError, handleApiError } from "@/lib/http";
import {
  assertSettingsReadAllowed,
  assertSettingsWriteAllowed,
} from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const CreateConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(80).optional(),
    lastContactId: z.string().trim().min(1).nullable().optional(),
  })
  .optional();

export async function GET(request: Request) {
  try {
    assertSettingsReadAllowed(request);
    const url = new URL(request.url);
    const rawLimit = url.searchParams.get("limit");
    const limit =
      rawLimit && /^\d+$/.test(rawLimit) ? Number(rawLimit) : 50;
    const conversations = await listAgentConversations(limit);
    return NextResponse.json(
      { conversations },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });

    let body: unknown;
    const text = await request.text();
    if (text.trim()) {
      try {
        body = JSON.parse(text);
      } catch {
        throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
      }
    }

    const parsed = CreateConversationSchema.parse(body);
    if (parsed?.lastContactId) {
      const exists = await getContactById(parsed.lastContactId);
      if (!exists) {
        throw new AppHttpError(404, "指定的联系人不存在", "contact_not_found");
      }
    }

    const conversation = await createAgentConversation({
      title: parsed?.title,
      lastContactId: parsed?.lastContactId ?? null,
    });
    return NextResponse.json(
      { conversation },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
