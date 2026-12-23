import { NextResponse } from "next/server";
import {
  inspectBackupFromNode,
  readBackupBytesFromRequest,
} from "@/lib/backup/node-service";
import { handleApiError } from "@/lib/http";
import { assertSettingsBinaryWriteAllowed } from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export async function POST(request: Request) {
  try {
    assertSettingsBinaryWriteAllowed(request);
    const archiveBytes = await readBackupBytesFromRequest(request);
    const result = await inspectBackupFromNode(archiveBytes);
    return NextResponse.json(result, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
