import "@/db/node-bootstrap";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AiConfigError, isAbortError } from "@/lib/ai/client";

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
  if (isAbortError(err)) {
    return NextResponse.json({ error: "请求已取消" }, { status: 499 });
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
