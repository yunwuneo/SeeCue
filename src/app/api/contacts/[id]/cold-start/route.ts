import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createContactTrait,
  getContactById,
  saveMediaAsset,
} from "@/db/repositories";
import { extractColdStartProfile } from "@/lib/ai/workflows";
import { assertAiConsentForTargets } from "@/lib/compliance";
import { handleApiError } from "@/lib/http";

const ColdStartSchema = z.object({
  rawText: z.string().optional(),
  imageDataUrls: z.array(z.string()).max(6).optional(),
  assetType: z.enum(["social_profile", "moments"]).default("moments"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const contact = await getContactById(id);
    if (!contact) {
      return NextResponse.json({ error: "联系人不存在" }, { status: 404 });
    }

    const body = await request.json();
    const parsed = ColdStartSchema.parse(body);
    if (!parsed.rawText?.trim() && (!parsed.imageDataUrls || parsed.imageDataUrls.length === 0)) {
      return NextResponse.json(
        { error: "请粘贴公开简介/朋友圈文案，或上传/粘贴截图" },
        { status: 400 }
      );
    }

    const hasImages = Boolean(parsed.imageDataUrls && parsed.imageDataUrls.length > 0);
    await assertAiConsentForTargets(hasImages ? ["deepseek", "vision"] : ["deepseek"]);

    const extracted = await extractColdStartProfile({
      contactNickname: contact.nickname,
      rawText: parsed.rawText,
      imageDataUrls: parsed.imageDataUrls,
    });

    const savedAssetIds: string[] = [];
    if (parsed.imageDataUrls?.length) {
      for (const dataUrl of parsed.imageDataUrls) {
        const asset = await saveMediaAsset({
          contactId: id,
          assetType: parsed.assetType,
          dataUrl,
          vlmRawJson: JSON.stringify(extracted),
        });
        savedAssetIds.push(asset.id);
      }
    }

    // Cold-start traits are ALWAYS tagged as low confidence + hypothesis
    const createdTraits = [];
    for (const t of extracted.traits) {
      createdTraits.push(
        await createContactTrait({
          contactId: id,
          category: t.category,
          traitKey: t.traitKey,
          traitValue: t.traitValue,
          sourceType: "cold_start_social",
          confidence: "low",
          status: "hypothesis",
          evidenceRef: JSON.stringify({
            assetIds: savedAssetIds,
            snippet: t.evidenceSnippet,
          }),
        })
      );
    }

    return NextResponse.json({
      traits: createdTraits,
      personaCautionNote: extracted.personaCautionNote,
      suggestedIcebreakers: extracted.suggestedIcebreakers,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
