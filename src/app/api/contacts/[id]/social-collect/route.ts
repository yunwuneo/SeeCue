import { NextResponse } from "next/server";
import { z } from "zod";
import { getContactById } from "@/db/repositories";
import { assertPrivacyPolicyAccepted } from "@/lib/compliance";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";
import { startSocialCollectJob } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const StartSocialCollectSchema = z.object({
  inputText: z.string().min(1, "请粘贴社交媒体主页链接或分享口令").max(4000),
  selectedIndex: z.number().int().min(0).max(20).optional(),
  sections: z
    .object({
      posts: z.boolean().optional(),
      recommends: z.boolean().optional(),
      likes: z.boolean().optional(),
      favorites: z.boolean().optional(),
    })
    .optional(),
  forceVisible: z.boolean().optional(),
  maxItemsPerSection: z.union([z.number().int().min(1).safe(), z.null()]).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    await assertPrivacyPolicyAccepted();
    const { id } = await context.params;
    const contact = await getContactById(id);
    if (!contact) {
      throw new AppHttpError(404, "联系人不存在", "contact_not_found");
    }

    const body = await request.json();
    const parsed = StartSocialCollectSchema.parse(body);
    const job = await startSocialCollectJob({
      ownerType: "contact",
      contactId: contact.id,
      contactNickname: contact.nickname,
      inputText: parsed.inputText,
      selectedIndex: parsed.selectedIndex,
      sections: parsed.sections,
      forceVisible: parsed.forceVisible,
      maxItemsPerSection: parsed.maxItemsPerSection,
    });

    return NextResponse.json({ job }, { status: 202 });
  } catch (err) {
    return handleApiError(err);
  }
}
