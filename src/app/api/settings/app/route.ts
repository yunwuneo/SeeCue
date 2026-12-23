import { NextResponse } from "next/server";
import { getRuntimePlatform } from "@/db";
import {
  AppSettingsUpdateSchema,
  getAppSettingsSnapshot,
  updateSocialMediaAnalysisSettings,
  updateUiPreferences,
} from "@/db/repositories";
import { AppHttpError, handleApiError } from "@/lib/http";
import {
  assertSettingsReadAllowed,
  assertSettingsWriteAllowed,
} from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export async function GET(request: Request) {
  try {
    assertSettingsReadAllowed(request);
    const snapshot = await getAppSettingsSnapshot({
      platform: getRuntimePlatform(),
    });
    return NextResponse.json(snapshot, {
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}

export async function PUT(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }

    const parsed = AppSettingsUpdateSchema.parse(body);
    if (parsed.socialMediaAnalysis !== undefined) {
      await updateSocialMediaAnalysisSettings(parsed.socialMediaAnalysis);
    }
    if (parsed.debugMode !== undefined) {
      await updateUiPreferences({ debugMode: parsed.debugMode });
    }
    const snapshot = await getAppSettingsSnapshot({
      platform: getRuntimePlatform(),
    });
    return NextResponse.json(snapshot, {
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
