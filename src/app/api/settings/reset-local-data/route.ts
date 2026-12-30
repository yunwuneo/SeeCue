import { NextResponse } from "next/server";
import { AppHttpError, handleApiError } from "@/lib/http";
import { ResetLocalDataRequestSchema } from "@/lib/local-reset";
import { executeNodeLocalDataReset } from "@/lib/local-reset-node";
import {
  assertSettingsWriteAllowed,
  isWebEnvEditEnabled,
} from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }

    const parsed = ResetLocalDataRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppHttpError(
        400,
        "确认参数不正确，请重新输入确认词后再试。",
        "invalid_confirmation"
      );
    }

    if (parsed.data.clearApiKeys && !isWebEnvEditEnabled()) {
      throw new AppHttpError(
        403,
        "当前服务已通过 NEWMEET_WEB_ENV_EDIT=false 锁定 Web 端 API Key 修改，请取消勾选「同时清除 API Key 与模型配置」后再试。",
        "env_edit_disabled"
      );
    }

    const result = await executeNodeLocalDataReset(parsed.data);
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
