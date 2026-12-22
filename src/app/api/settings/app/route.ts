import { NextResponse } from "next/server";
import {
  AppSettingsUpdateSchema,
  DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS,
  getSocialMediaAnalysisSettings,
  updateSocialMediaAnalysisSettings,
} from "@/db/repositories";
import { getAiStatus } from "@/lib/ai/client";
import { AppHttpError, handleApiError } from "@/lib/http";
import {
  assertSettingsReadAllowed,
  assertSettingsWriteAllowed,
} from "@/lib/settings-guard";
import type { AppSettingsSnapshot } from "@/types/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

function buildSnapshotResponse(
  socialMediaAnalysis: AppSettingsSnapshot["socialMediaAnalysis"],
  updatedAt: number | null
): AppSettingsSnapshot {
  const aiStatus = getAiStatus();
  return {
    socialMediaAnalysis,
    defaults: DEFAULT_SOCIAL_MEDIA_ANALYSIS_SETTINGS,
    aiVisionAvailable: aiStatus.visionConfigured,
    visionModel: aiStatus.visionModel,
    updatedAt,
  };
}

export async function GET(request: Request) {
  try {
    assertSettingsReadAllowed(request);
    const { settings, updatedAt } = getSocialMediaAnalysisSettings();
    return NextResponse.json(buildSnapshotResponse(settings, updatedAt), {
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
    const { settings, updatedAt } = updateSocialMediaAnalysisSettings(
      parsed.socialMediaAnalysis
    );
    return NextResponse.json(buildSnapshotResponse(settings, updatedAt), {
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
