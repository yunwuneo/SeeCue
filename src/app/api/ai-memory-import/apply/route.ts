import { NextResponse } from "next/server";
import "@/db/node-bootstrap";
import { getDefaultDbAdapter } from "@/db/adapter";
import {
  AIMemoryApplyRequestSchema,
  AIMemoryImportError,
  applyExternalAIMemory,
} from "@/lib/ai-memory-import";
import { runWithMaintenanceLock } from "@/lib/backup/node-service";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSameOriginWriteHeaders } from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

function assertJsonContentType(request: Request): void {
  const contentTypeRaw = request.headers.get("content-type") || "";
  const mediaType = contentTypeRaw.split(";")[0]?.trim().toLowerCase() || "";
  if (mediaType !== "application/json") {
    throw new AppHttpError(
      415,
      "仅接受 application/json 请求",
      "unsupported_media_type"
    );
  }
}

export async function POST(request: Request) {
  try {
    assertSameOriginWriteHeaders(request);
    assertJsonContentType(request);
    const body = await request.json().catch(() => {
      throw new AppHttpError(400, "请求内容格式不正确", "invalid_json");
    });
    const parsed = AIMemoryApplyRequestSchema.parse(body);
    const result = await runWithMaintenanceLock(
      () =>
        applyExternalAIMemory({
          db: getDefaultDbAdapter(),
          rawPayload: parsed.payload,
          selfSelection: parsed.selfSelection,
          contactSelections: parsed.contactSelections,
        }),
      {
        busyMessage: "正在处理备份、恢复或清除数据，请稍候再导入。",
        busyCode: "maintenance_busy",
      }
    );
    return NextResponse.json(result, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    if (err instanceof AIMemoryImportError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
