import { NextResponse } from "next/server";
import { saveQuickCueToContact } from "@/db/repositories";
import { SaveQuickCueRequestSchema } from "@/lib/ai/schemas";
import { AppHttpError, handleApiError } from "@/lib/http";

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体不是合法的 JSON", "invalid_json");
    }
    const parsed = SaveQuickCueRequestSchema.parse(body);
    const result = await saveQuickCueToContact(parsed);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof Error && err.message === "contact_not_found") {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }
    return handleApiError(err);
  }
}
