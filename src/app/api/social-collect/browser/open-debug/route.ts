import { NextResponse } from "next/server";
import { z } from "zod";
import { assertPrivacyPolicyAccepted } from "@/lib/compliance";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSameOriginOptionalJsonWriteAllowed } from "@/lib/settings-guard";
import { openDebugBrowserWindow } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OpenDebugSchema = z
  .object({
    url: z.string().max(1000).optional(),
  })
  .optional();

export async function POST(request: Request) {
  try {
    assertSameOriginOptionalJsonWriteAllowed(request);
    await assertPrivacyPolicyAccepted();
    let rawBody: unknown = undefined;
    const text = await request.text();
    if (text.trim()) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
      }
    }
    const parsed = OpenDebugSchema.parse(rawBody);
    const result = await openDebugBrowserWindow(parsed?.url);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
