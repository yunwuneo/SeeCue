import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { resolveMediaAssetSafePath } from "@/db/adapters/node-media";
import { getMediaAssetById } from "@/db/repositories";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsReadAllowed } from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

const ALLOWED_EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSettingsReadAllowed(request);

    const { id } = await context.params;
    if (!id || !SAFE_ID_RE.test(id)) {
      throw new AppHttpError(400, "无效的媒体资源 ID", "invalid_asset_id");
    }

    const asset = await getMediaAssetById(id);
    if (!asset) {
      throw new AppHttpError(404, "媒体资源不存在", "asset_not_found");
    }

    const safePath = resolveMediaAssetSafePath(asset);
    if (!safePath) {
      throw new AppHttpError(404, "媒体文件不存在或不可访问", "asset_not_found");
    }

    const ext = path.extname(safePath).toLowerCase();
    const contentType = ALLOWED_EXT_TO_MIME[ext];
    if (!contentType) {
      throw new AppHttpError(404, "不支持的媒体文件类型", "unsupported_asset_type");
    }

    const fileBuffer = fs.readFileSync(safePath);
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
