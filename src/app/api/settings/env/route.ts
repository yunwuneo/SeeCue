import { NextResponse } from "next/server";
import {
  getEnvSettings,
  maybeMigrateDesktopModelDefaults,
  updateEnvSettings,
} from "@/lib/env-config";
import { AppHttpError, handleApiError } from "@/lib/http";
import {
  assertSettingsReadAllowed,
  assertSettingsWriteAllowed,
  isLoopbackHostHeader,
} from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export async function GET(request: Request) {
  try {
    assertSettingsReadAllowed(request);
    await maybeMigrateDesktopModelDefaults();
    const data = getEnvSettings({
      isLoopbackHost: isLoopbackHostHeader(request),
    });
    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}

export async function PUT(request: Request) {
  try {
    assertSettingsWriteAllowed(request);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }

    const data = await updateEnvSettings(body, {
      isLoopbackHost: isLoopbackHostHeader(request),
    });
    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
