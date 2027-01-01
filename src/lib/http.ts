import "@/db/node-bootstrap";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AiConfigError } from "@/lib/ai/client";
import {
  AiConsentRequiredError,
  PrivacyPolicyRequiredError,
} from "@/lib/compliance";
import { SandboxDraftMissingError } from "@/lib/simulation-utils";

export class AppHttpError extends Error {
  statusCode: number;
  code?: string;
  details?: unknown;

  constructor(
    statusCode: number,
    message: string,
    code?: string,
    details?: unknown
  ) {
    super(message);
    this.name = "AppHttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function handleApiError(err: unknown) {
  if (err instanceof PrivacyPolicyRequiredError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        requiredVersion: err.requiredVersion,
      },
      { status: err.statusCode }
    );
  }
  if (err instanceof AiConsentRequiredError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        reason: err.reason,
        requiredVersion: err.requiredVersion,
        missingOrigins: err.missingOrigins,
        endpoints: err.endpoints,
      },
      { status: err.statusCode }
    );
  }
  if (err instanceof SandboxDraftMissingError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        parsedTranscript: err.parsedTranscript,
      },
      { status: err.statusCode }
    );
  }
  if (err instanceof AppHttpError) {
    return NextResponse.json(
      {
        error: err.message,
        ...(err.code !== undefined ? { code: err.code } : {}),
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      { status: err.statusCode }
    );
  }
  if (err instanceof AiConfigError) {
    return NextResponse.json({ error: err.message }, { status: err.statusCode });
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "请求参数校验失败",
        details: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      { status: 400 }
    );
  }
  const message = err instanceof Error ? err.message : "服务器内部错误";
  console.error("[API Error]", err);
  return NextResponse.json({ error: message }, { status: 500 });
}
