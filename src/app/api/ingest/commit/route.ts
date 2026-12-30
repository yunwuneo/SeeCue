import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createChatSessionWithMessages,
  getContactById,
} from "@/db/repositories";
import { extractMemoryFromSession } from "@/lib/ai/workflows";
import { assertAiConsentForTargets } from "@/lib/compliance";
import { handleApiError } from "@/lib/http";

const CommitIngestSchema = z.object({
  contactId: z.string().min(1),
  source: z.enum(["screenshot", "text_paste", "csv"]).default("text_paste"),
  title: z.string().optional(),
  runExtraction: z.boolean().default(true),
  messages: z
    .array(
      z.object({
        sender: z.enum(["self", "target", "system"]),
        msgType: z.enum(["text", "sticker", "image_desc", "quote"]).default("text"),
        content: z.string().min(1),
        quotedContent: z.string().nullable().optional(),
        sentAtLabel: z.string().nullable().optional(),
      })
    )
    .min(1, "至少需要 1 条消息才能归档"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = CommitIngestSchema.parse(body);
    const contact = await getContactById(parsed.contactId);
    if (!contact) {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }

    if (parsed.runExtraction) {
      await assertAiConsentForTargets(["deepseek"]);
    }

    const { session, messages } = await createChatSessionWithMessages({
      contactId: contact.id,
      source: parsed.source,
      title: parsed.title || null,
      messages: parsed.messages,
    });

    let extraction = null;
    let extractionError: string | null = null;

    if (parsed.runExtraction) {
      try {
        extraction = await extractMemoryFromSession({
          contactId: contact.id,
          contactNickname: contact.nickname,
          sessionId: session.id,
          messages,
        });
      } catch (err) {
        extractionError =
          err instanceof Error ? err.message : "自动记忆抽取失败（对话本身已安全保存）";
      }
    }

    return NextResponse.json(
      {
        session,
        messagesCount: messages.length,
        extraction,
        extractionError,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
