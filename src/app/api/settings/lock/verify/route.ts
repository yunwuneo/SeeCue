import { NextResponse } from "next/server";
import { z } from "zod";
import "@/db/node-bootstrap";
import { verifyPrivacyLockPin } from "@/db/repositories";
import { handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const VerifyPinSchema = z
  .object({
    pin: z.string(),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    const { pin } = VerifyPinSchema.parse(await request.json());
    const result = await verifyPrivacyLockPin(pin);
    return NextResponse.json(
      {
        ok: result.ok,
        failedAttempts: result.failedAttempts,
        lockoutUntil: result.lockoutUntil,
        ...(result.code ? { code: result.code } : {}),
        ...(result.error ? { error: result.error } : {}),
      },
      { status: result.status, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
