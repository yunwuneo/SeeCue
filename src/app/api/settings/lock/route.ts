import { NextResponse } from "next/server";
import "@/db/node-bootstrap";
import {
  getPrivacyLockPublicState,
  updatePrivacyLockConfig,
  UpdatePrivacyLockSchema,
} from "@/db/repositories";
import { handleApiError } from "@/lib/http";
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
    const state = await getPrivacyLockPublicState();
    return NextResponse.json(state, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}

export async function PUT(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    const parsed = UpdatePrivacyLockSchema.parse(await request.json());
    const result = await updatePrivacyLockConfig(parsed);
    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          code: result.code,
          ...(result.lockoutUntil !== undefined
            ? { lockoutUntil: result.lockoutUntil }
            : {}),
          ...(result.failedAttempts !== undefined
            ? { failedAttempts: result.failedAttempts }
            : {}),
        },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(result.state, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
