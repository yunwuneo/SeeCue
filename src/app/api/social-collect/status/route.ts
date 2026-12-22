import { NextResponse } from "next/server";
import { AppHttpError, handleApiError } from "@/lib/http";
import { getCollectorStatus } from "@/lib/social/browser-manager";
import type { SocialCollectOwnerType } from "@/types/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const rawOwnerType = url.searchParams.get("ownerType")?.trim();
    let ownerType: SocialCollectOwnerType = "contact";
    if (rawOwnerType) {
      if (rawOwnerType !== "contact" && rawOwnerType !== "self") {
        throw new AppHttpError(400, "无效的 ownerType 参数", "invalid_owner_type");
      }
      ownerType = rawOwnerType;
    }
    const contactId = url.searchParams.get("contactId")?.trim() || undefined;
    const jobId = url.searchParams.get("jobId")?.trim() || undefined;
    return NextResponse.json(getCollectorStatus(contactId, jobId, ownerType));
  } catch (err) {
    return handleApiError(err);
  }
}
