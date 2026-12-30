import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/http";
import { assertSettingsReadAllowed } from "@/lib/settings-guard";
import { getSocialSessionsStatus } from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export async function GET(request: Request) {
  try {
    assertSettingsReadAllowed(request);
    const data = await getSocialSessionsStatus();
    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
