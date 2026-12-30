import { NextResponse } from "next/server";
import { z } from "zod";
import { distillSelfProfileFromChats } from "@/lib/ai/workflows";
import { assertAiConsentForTargets } from "@/lib/compliance";
import { handleApiError } from "@/lib/http";

const DistillSchema = z.object({
  rawChatText: z.string().min(20, "请至少粘贴 20 字以上的历史聊天记录以便提取风格"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { rawChatText } = DistillSchema.parse(body);
    await assertAiConsentForTargets(["deepseek"]);
    const result = await distillSelfProfileFromChats(rawChatText);
    return NextResponse.json({ distilled: result });
  } catch (err) {
    return handleApiError(err);
  }
}
