import { NextResponse } from "next/server";
import { z } from "zod";
import { abortAllActiveAgentRuns } from "@/lib/agent/engine";
import {
  acceptDesktopCaptureConsent,
  acceptPrivacyPolicy,
  acceptSocialCollectNotice,
  declinePrivacyPolicy,
  getComplianceStatusSummary,
  grantAiConsent,
  PrivacyPolicyRequiredError,
  revokeAiConsent,
  revokeDesktopCaptureConsent,
  revokePrivacyPolicy,
} from "@/lib/compliance";
import { AppHttpError, handleApiError } from "@/lib/http";
import {
  assertSettingsReadAllowed,
  assertSettingsWriteAllowed,
} from "@/lib/settings-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const ComplianceActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("accept_privacy_policy"),
      version: z.number().int().min(1).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("decline_privacy_policy"),
    })
    .strict(),
  z
    .object({
      action: z.literal("grant_ai_consent"),
      version: z.number().int().min(1).optional(),
      origins: z.array(z.string().min(1)).min(1, "至少需要指定一个 AI 服务地址"),
    })
    .strict(),
  z
    .object({
      action: z.literal("revoke_ai_consent"),
      origins: z.array(z.string().min(1)).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("revoke_privacy_policy"),
    })
    .strict(),
  z
    .object({
      action: z.literal("accept_social_collect_notice"),
      version: z.number().int().min(1).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("accept_desktop_capture"),
    })
    .strict(),
  z
    .object({
      action: z.literal("revoke_desktop_capture"),
    })
    .strict(),
]);

export async function GET(request: Request) {
  try {
    assertSettingsReadAllowed(request);
    const summary = await getComplianceStatusSummary();
    return NextResponse.json(summary, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppHttpError(400, "请求体必须是合法 JSON。", "invalid_json");
    }

    const parsed = ComplianceActionSchema.parse(body);

    switch (parsed.action) {
      case "accept_privacy_policy":
        await acceptPrivacyPolicy(parsed.version);
        break;
      case "decline_privacy_policy":
        await abortAllActiveAgentRuns({ forRestore: false });
        await declinePrivacyPolicy();
        break;
      case "grant_ai_consent":
        await grantAiConsent(parsed.version, parsed.origins);
        break;
      case "revoke_ai_consent":
        await abortAllActiveAgentRuns({ forRestore: false });
        await revokeAiConsent(parsed.origins);
        break;
      case "revoke_privacy_policy":
        await abortAllActiveAgentRuns({ forRestore: false });
        await revokePrivacyPolicy();
        break;
      case "accept_social_collect_notice":
        await acceptSocialCollectNotice(parsed.version);
        break;
      case "accept_desktop_capture":
        try {
          await acceptDesktopCaptureConsent();
        } catch (err) {
          if (err instanceof PrivacyPolicyRequiredError) {
            throw new AppHttpError(400, err.message, err.code, {
              requiredVersion: err.requiredVersion,
            });
          }
          throw err;
        }
        break;
      case "revoke_desktop_capture":
        await revokeDesktopCaptureConsent();
        break;
    }

    const summary = await getComplianceStatusSummary();
    return NextResponse.json(summary, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
