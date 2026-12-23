import { NextResponse } from "next/server";
import { z } from "zod";
import {
  distillSelfProfileFromChats,
  parseChatToMessages,
} from "@/lib/ai/workflows";
import { AppHttpError, handleApiError } from "@/lib/http";

const DistillSchema = z
  .object({
    rawChatText: z.string().max(12000, "聊天记录最多支持 12000 字").optional(),
    imageDataUrls: z
      .array(
        z
          .string()
          .refine((s) => s.startsWith("data:image/"), "截图格式不正确，请重新上传")
      )
      .max(6, "最多上传 6 张聊天截图")
      .optional(),
  })
  .refine(
    (d) =>
      (d.rawChatText?.trim().length ?? 0) >= 20 ||
      (d.imageDataUrls?.length ?? 0) >= 1,
    {
      message: "请至少粘贴 20 字以上的聊天记录，或上传 1 张聊天截图",
    }
  );

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = DistillSchema.parse(body);
    const trimmedText = parsed.rawChatText?.trim() || "";
    const images = parsed.imageDataUrls || [];

    let source: "text" | "screenshot" | "mixed" = "text";
    let transcript = trimmedText;
    let parsedTranscript: string | undefined;
    let selfMessageCount: number | undefined;
    let totalMessageCount: number | undefined;

    if (images.length > 0) {
      // Stage 1: OCR screenshots in memory only — never persist to media_assets
      const ocr = await parseChatToMessages({
        contactNickname: "对方",
        imageDataUrls: images,
        signal: request.signal,
      });
      totalMessageCount = ocr.messages.length;
      selfMessageCount = ocr.messages.filter((m) => m.sender === "self").length;

      if (!trimmedText && selfMessageCount === 0) {
        throw new AppHttpError(
          400,
          "截图里没有识别到你发出的消息（右侧气泡），请换一张包含你回复的截图",
          "no_self_messages"
        );
      }

      const formatted = ocr.messages
        .filter((m) => m.sender !== "system")
        .map((m) => `${m.sender === "self" ? "我" : "对方"}：${m.content}`)
        .join("\n");
      parsedTranscript = formatted;

      if (trimmedText) {
        source = "mixed";
        transcript = `【粘贴的聊天记录】\n${trimmedText}\n\n【从截图识别的聊天记录】\n${formatted}`;
      } else {
        source = "screenshot";
        transcript = formatted;
      }
    }

    // Stage 2: Distill style from "我：" lines
    const result = await distillSelfProfileFromChats(transcript, request.signal);
    return NextResponse.json({
      distilled: result,
      source,
      ...(parsedTranscript !== undefined ? { parsedTranscript } : {}),
      ...(selfMessageCount !== undefined ? { selfMessageCount } : {}),
      ...(totalMessageCount !== undefined ? { totalMessageCount } : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
