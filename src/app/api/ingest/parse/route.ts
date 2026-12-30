import { NextResponse } from "next/server";
import { z } from "zod";
import { getContactById, saveMediaAsset } from "@/db/repositories";
import { parseChatToMessages } from "@/lib/ai/workflows";
import { assertAiConsentForTargets } from "@/lib/compliance";
import { handleApiError } from "@/lib/http";

const ParseChatSchema = z.object({
  contactId: z.string().min(1),
  rawText: z.string().optional(),
  imageDataUrls: z.array(z.string()).max(6).optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = ParseChatSchema.parse(body);
    const contact = await getContactById(parsed.contactId);
    if (!contact) {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }

    if (!parsed.rawText?.trim() && (!parsed.imageDataUrls || parsed.imageDataUrls.length === 0)) {
      return NextResponse.json({ error: "请粘贴聊天文本或上传聊天截图" }, { status: 400 });
    }

    const hasImages = Boolean(parsed.imageDataUrls && parsed.imageDataUrls.length > 0);
    await assertAiConsentForTargets(hasImages ? ["deepseek", "vision"] : ["deepseek"]);

    const result = await parseChatToMessages({
      contactNickname: contact.nickname,
      rawText: parsed.rawText,
      imageDataUrls: parsed.imageDataUrls,
    });

    if (parsed.imageDataUrls?.length) {
      for (const dataUrl of parsed.imageDataUrls) {
        await saveMediaAsset({
          contactId: contact.id,
          assetType: "chat_screenshot",
          dataUrl,
          vlmRawJson: JSON.stringify(result),
        });
      }
    }

    return NextResponse.json({
      inferredTitle: result.inferredTitle,
      messages: result.messages,
      source: parsed.imageDataUrls?.length ? "screenshot" : "text_paste",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
