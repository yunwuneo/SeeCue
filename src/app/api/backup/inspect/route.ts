import { NextResponse } from "next/server";
import {
  inspectBackupFromNode,
  readBackupPayloadFromRequest,
} from "@/lib/backup/node-service";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsBinaryWriteAllowed } from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export async function POST(request: Request) {
  try {
    assertSettingsBinaryWriteAllowed(request);
    const { bytes, password } = await readBackupPayloadFromRequest(request);
    const result = await inspectBackupFromNode(bytes, password);
    return NextResponse.json(result, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    if (
      err instanceof AppHttpError &&
      (err.code === "password_required" || err.code === "invalid_password")
    ) {
      return NextResponse.json(
        {
          valid: false,
          encrypted: true,
          code: err.code,
          error: err.message,
        },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
