import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/http";
import { performJobAction } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ActionSchema = z.object({
  action: z.enum(["resume", "capture_current", "cancel"]),
  contactId: z.string().min(1),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const body = await request.json();
    const parsed = ActionSchema.parse(body);
    const job = await performJobAction(jobId, parsed.action, parsed.contactId);
    return NextResponse.json({ job });
  } catch (err) {
    return handleApiError(err);
  }
}
