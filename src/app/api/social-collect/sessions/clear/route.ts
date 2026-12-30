import { NextResponse } from "next/server";
import { z } from "zod";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";
import { clearSocialLoginSession } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const ClearSchema = z
  .object({
    platform: z.enum(["douyin", "xiaohongshu", "weibo", "all"]),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }

    const { platform } = ClearSchema.parse(body);
    const result = await clearSocialLoginSession(platform);
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
