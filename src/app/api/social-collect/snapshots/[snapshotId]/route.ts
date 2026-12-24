import { NextResponse } from "next/server";
import { getSocialSnapshotForOwner } from "@/db/repositories";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsReadAllowed } from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ snapshotId: string }> }
) {
  try {
    assertSettingsReadAllowed(request);
    const { snapshotId } = await context.params;
    const { searchParams } = new URL(request.url);
    const rawOwnerType = searchParams.get("ownerType");
    if (
      rawOwnerType !== null &&
      rawOwnerType !== "" &&
      rawOwnerType !== "contact" &&
      rawOwnerType !== "self"
    ) {
      throw new AppHttpError(400, "非法的 ownerType 参数", "invalid_owner_type");
    }
    const ownerType = rawOwnerType === "self" ? "self" : "contact";
    const contactId = searchParams.get("contactId")?.trim() || "";

    const ownerId = ownerType === "self" ? contactId || "default" : contactId;
    if (ownerType === "contact" && !ownerId) {
      throw new AppHttpError(400, "缺少 contactId 参数", "missing_contact_id");
    }

    const snapshot = await getSocialSnapshotForOwner({
      snapshotId,
      ownerType,
      ownerId,
    });
    if (!snapshot) {
      throw new AppHttpError(404, "未找到对应的采集快照", "snapshot_not_found");
    }

    return NextResponse.json({ snapshot });
  } catch (err) {
    return handleApiError(err);
  }
}
