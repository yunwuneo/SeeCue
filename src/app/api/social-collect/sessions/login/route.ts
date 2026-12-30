import { NextResponse } from "next/server";
import { z } from "zod";
import { assertPrivacyPolicyAccepted } from "@/lib/compliance";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";
import { openSocialLoginSession } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const LoginSchema = z
  .object({
    platform: z.enum(["douyin", "xiaohongshu", "weibo"]),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    await assertPrivacyPolicyAccepted();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }

    const { platform } = LoginSchema.parse(body);
    const result = await openSocialLoginSession(platform);
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
