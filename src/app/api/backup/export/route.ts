import { NextResponse } from "next/server";
import { z } from "zod";
import { exportBackupFromNode } from "@/lib/backup/node-service";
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

const ExportBodySchema = z
  .object({
    includeMedia: z.boolean().optional(),
    password: z.string().optional(),
  })
  .strict();

function formatExportFilename(isoTimestamp: string): string {
  const datePart = isoTimestamp.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return `newmeet-backup-${datePart}.newmeet`;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `newmeet-backup-${y}-${m}-${d}.newmeet`;
}

function buildExportResponse(result: {
  archiveBytes: Uint8Array;
  manifest: {
    exportedAt: string;
    schemaVersion: number;
    appVersion: string;
    includeMediaAssets: boolean;
    counts: Record<string, number>;
    mediaCount: number;
    totalMediaBytes: number;
  };
  skippedMediaCount: number;
  encrypted: boolean;
}) {
  const { archiveBytes, manifest, skippedMediaCount, encrypted } = result;
  const filename = formatExportFilename(manifest.exportedAt);
  const statsHeader = JSON.stringify({
    exportedAt: manifest.exportedAt,
    schemaVersion: manifest.schemaVersion,
    appVersion: manifest.appVersion,
    includeMediaAssets: manifest.includeMediaAssets,
    encrypted,
    contacts: manifest.counts.contacts ?? 0,
    records: manifest.counts.records ?? 0,
    mediaCount: manifest.mediaCount,
    totalMediaBytes: manifest.totalMediaBytes,
    skippedMediaCount,
    archiveBytes: archiveBytes.byteLength,
  });

  const body = Buffer.from(
    archiveBytes.buffer,
    archiveBytes.byteOffset,
    archiveBytes.byteLength
  );

  return new NextResponse(body, {
    status: 200,
    headers: {
      ...NO_STORE_HEADERS,
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(body.byteLength),
      "X-Content-Type-Options": "nosniff",
      "X-NewMeet-Backup-Stats": encodeURIComponent(statsHeader),
    },
  });
}

export async function GET(request: Request) {
  try {
    assertSettingsReadAllowed(request);

    const url = new URL(request.url);
    const includeMediaParam = url.searchParams.get("includeMedia");
    const includeMediaAssets =
      includeMediaParam === null
        ? true
        : includeMediaParam !== "0" &&
          includeMediaParam.toLowerCase() !== "false";

    const result = await exportBackupFromNode(includeMediaAssets);
    return buildExportResponse(result);
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    const raw = await request.json();
    const parsed = ExportBodySchema.parse(raw);
    const includeMediaAssets = parsed.includeMedia !== false;
    const password =
      typeof parsed.password === "string" && parsed.password.length > 0
        ? parsed.password
        : undefined;

    const result = await exportBackupFromNode(includeMediaAssets, password);
    return buildExportResponse(result);
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
