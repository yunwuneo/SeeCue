import { NextResponse } from "next/server";
import { getWorkspaceOverview } from "@/db/repositories";
import { getAiStatus } from "@/lib/ai/client";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ai = getAiStatus();
    const overview = await getWorkspaceOverview(ai);
    return NextResponse.json(overview, {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
