import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AiConfigError } from "@/lib/ai/client";

export function handleApiError(err: unknown) {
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
