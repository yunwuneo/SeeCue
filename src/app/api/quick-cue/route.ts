import { NextResponse } from "next/server";
import { QuickCueRequestSchema } from "@/lib/ai/schemas";
import { runQuickCueWorkflow } from "@/lib/ai/workflows";
import { assertAiConsentForTargets } from "@/lib/compliance";
import { AppHttpError, handleApiError } from "@/lib/http";

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体不是合法的 JSON", "invalid_json");
    }
    const parsed = QuickCueRequestSchema.parse(body);
    const hasImages = Boolean(parsed.imageDataUrls && parsed.imageDataUrls.length > 0);
    await assertAiConsentForTargets(hasImages ? ["deepseek", "vision"] : ["deepseek"]);
    const quickCue = await runQuickCueWorkflow({
      ...parsed,
      signal: request.signal,
    });
    return NextResponse.json({ quickCue }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
