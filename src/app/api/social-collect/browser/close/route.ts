import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/http";
import { assertSameOriginOptionalJsonWriteAllowed } from "@/lib/settings-guard";
import { closeSocialBrowser } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOriginOptionalJsonWriteAllowed(request);
    const result = await closeSocialBrowser();
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
