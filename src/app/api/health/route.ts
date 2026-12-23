import "@/db/node-bootstrap";
import { NextResponse } from "next/server";
import {
  getActiveDatabasePath,
  getDatabasePath,
  getDb,
  getRuntimePlatform,
  isDatabaseRestartRequired,
} from "@/db";
import { getAiStatus } from "@/lib/ai/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDb();
    const row = db.prepare("SELECT COUNT(*) as cnt FROM contacts").get() as { cnt: number };
    return NextResponse.json({
      ok: true,
      dbPath: getActiveDatabasePath() ?? getDatabasePath(),
      dbRestartRequired: isDatabaseRestartRequired(),
      contactsCount: Number(row?.cnt ?? 0),
      ai: getAiStatus(),
      runtime: { platform: getRuntimePlatform() },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "DB init failed" },
      { status: 500 }
    );
  }
}
