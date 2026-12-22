import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/http";
import { getCollectorStatus } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const contactId = url.searchParams.get("contactId")?.trim() || undefined;
    const jobId = url.searchParams.get("jobId")?.trim() || undefined;
    return NextResponse.json(getCollectorStatus(contactId, jobId));
  } catch (err) {
    return handleApiError(err);
  }
}
