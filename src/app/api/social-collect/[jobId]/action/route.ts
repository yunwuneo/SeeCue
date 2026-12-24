import { NextResponse } from "next/server";
import { z } from "zod";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";
import { performJobAction } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ActionSchema = z.object({
  action: z.enum([
    "open_visible",
    "resume",
    "capture_current",
    "finish_early",
    "cancel",
    "skip_deep_dive",
  ]),
  contactId: z.string().min(1).optional(),
  ownerType: z.enum(["contact", "self"]).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    const { jobId } = await context.params;
    const body = await request.json();
    const parsed = ActionSchema.parse(body);
    const ownerType = parsed.ownerType ?? "contact";
    const ownerId =
      ownerType === "self" ? parsed.contactId || "default" : parsed.contactId;
    if (!ownerId) {
      throw new AppHttpError(400, "缺少 contactId 参数", "missing_contact_id");
    }
    const job = await performJobAction(
      jobId,
      parsed.action,
      ownerId,
      ownerType
    );
    return NextResponse.json({ job });
  } catch (err) {
    return handleApiError(err);
  }
}
