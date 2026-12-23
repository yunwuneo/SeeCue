import OpenAI from "openai";
import type { z } from "zod";
import {
  getRuntimeConfigProvider,
  isSameOriginUrl,
  RuntimeConfigError,
} from "@/lib/runtime-config";
import type { AiRuntimeStatus } from "@/types/domain";

export type { AiRuntimeStatus };
export { isSameOriginUrl };

export class AiConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "AiConfigError";
    this.statusCode = statusCode;
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === "string") {
    return err.startsWith("ABORTED:");
  }
  if (err instanceof Error) {
    if (err.name === "AbortError" || err.name === "APIUserAbortError") {
      return true;
    }
    if (
      err.message.startsWith("ABORTED:") ||
      err.message === "Request was aborted."
    ) {
      return true;
    }
  }
  if (typeof err === "object") {
    const maybe = err as { name?: unknown; message?: unknown };
    if (maybe.name === "AbortError" || maybe.name === "APIUserAbortError") {
      return true;
    }
    if (typeof maybe.message === "string" && maybe.message.startsWith("ABORTED:")) {
      return true;
    }
  }
  return false;
}

function createAbortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

export function getAiStatus(): AiRuntimeStatus {
  return getRuntimeConfigProvider().getAiStatus();
}

function createDeepSeekClient(): OpenAI {
  const provider = getRuntimeConfigProvider();
  try {
    const config = provider.getOpenAiClientConfig("deepseek");
    const fetchImpl = config.fetch ?? provider.getFetch?.();
    return new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
      ...(config.dangerouslyAllowBrowser ? { dangerouslyAllowBrowser: true } : {}),
    });
  } catch (err) {
    if (err instanceof RuntimeConfigError) {
      throw new AiConfigError(err.message, err.statusCode);
    }
    throw err;
  }
}

function createVisionClient(): { client: OpenAI; model: string } {
  const provider = getRuntimeConfigProvider();
  try {
    const config = provider.getOpenAiClientConfig("vision");
    const fetchImpl = config.fetch ?? provider.getFetch?.();
    return {
      client: new OpenAI({
        apiKey: config.apiKey,
        baseURL: config.baseURL,
        ...(fetchImpl ? { fetch: fetchImpl } : {}),
        ...(config.dangerouslyAllowBrowser ? { dangerouslyAllowBrowser: true } : {}),
      }),
      model: config.model,
    };
  } catch (err) {
    if (err instanceof RuntimeConfigError) {
      throw new AiConfigError(err.message, err.statusCode);
    }
    throw err;
  }
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  // Handle ```json ... ``` fences
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  // Handle leading/trailing prose around a top-level JSON object
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export async function generateStructuredJson<S extends z.ZodTypeAny>(params: {
  schema: S;
  systemPrompt: string;
  userPrompt: string;
  schemaHint: string;
  useReasoner?: boolean;
  temperature?: number;
  signal?: AbortSignal;
}): Promise<z.output<S>> {
  if (params.signal?.aborted) {
    throw createAbortError();
  }
  const client = createDeepSeekClient();
  const status = getAiStatus();
  const model = params.useReasoner ? status.reasonerModel : status.chatModel;
  const isReasonerModel = model.includes("reasoner");

  const fullSystem = `${params.systemPrompt}

你必须只输出严格合法的 JSON 对象，不要输出任何 JSON 之外的解释或 Markdown 标题。
输出 JSON 必须完全符合以下结构约束：
${params.schemaHint}`;

  const requestOptions = params.signal ? { signal: params.signal } : undefined;

  const runCompletion = async (
    messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[]
  ): Promise<string> => {
    if (params.signal?.aborted) {
      throw createAbortError();
    }
    const request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
      model,
      messages,
      ...(isReasonerModel
        ? {}
        : {
            temperature: params.temperature ?? 0.5,
            response_format: { type: "json_object" as const },
          }),
    };
    const resp = await client.chat.completions.create(request, requestOptions);
    return resp.choices[0]?.message?.content || "";
  };

  const baseMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: fullSystem },
    { role: "user", content: params.userPrompt },
  ];

  const firstRaw = await runCompletion(baseMessages);
  try {
    const parsed = JSON.parse(extractJsonText(firstRaw));
    return params.schema.parse(parsed);
  } catch (firstErr) {
    if (params.signal?.aborted) {
      throw createAbortError();
    }
    if (isAbortError(firstErr)) {
      throw firstErr;
    }
    // One-shot automatic repair for malformed JSON or schema mismatch
    const repairMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      ...baseMessages,
      { role: "assistant", content: firstRaw },
      {
        role: "user",
        content: `上面的输出未能通过 JSON Schema 校验，错误如下：
${firstErr instanceof Error ? firstErr.message : String(firstErr)}

请严格修复字段名和类型，仅输出合法的 JSON 对象，不要包含其他文字。`,
      },
    ];
    const repairedRaw = await runCompletion(repairMessages);
    const repairedParsed = JSON.parse(extractJsonText(repairedRaw));
    return params.schema.parse(repairedParsed);
  }
}

export async function generateVisionStructuredJson<S extends z.ZodTypeAny>(params: {
  schema: S;
  systemPrompt: string;
  userPrompt: string;
  imageDataUrls: string[];
  schemaHint: string;
  signal?: AbortSignal;
}): Promise<z.output<S>> {
  if (params.signal?.aborted) {
    throw createAbortError();
  }
  const { client, model } = createVisionClient();
  const fullSystem = `${params.systemPrompt}

你必须只输出严格合法的 JSON 对象，不要输出任何额外解释。
输出 JSON 必须完全符合以下结构约束：
${params.schemaHint}`;

  const contentParts: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
    { type: "text", text: params.userPrompt },
    ...params.imageDataUrls.map(
      (url): OpenAI.Chat.Completions.ChatCompletionContentPart => ({
        type: "image_url",
        image_url: { url },
      })
    ),
  ];

  const baseMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: fullSystem },
    { role: "user", content: contentParts },
  ];

  const requestOptions = params.signal ? { signal: params.signal } : undefined;

  const resp = await client.chat.completions.create(
    {
      model,
      temperature: 0.2,
      messages: baseMessages,
    },
    requestOptions
  );

  const raw = resp.choices[0]?.message?.content || "";
  try {
    const parsed = JSON.parse(extractJsonText(raw));
    return params.schema.parse(parsed);
  } catch (firstErr) {
    if (params.signal?.aborted) {
      throw createAbortError();
    }
    if (isAbortError(firstErr)) {
      throw firstErr;
    }
    const repairResp = await client.chat.completions.create(
      {
        model,
        temperature: 0.1,
        messages: [
          ...baseMessages,
          { role: "assistant", content: raw },
          {
            role: "user",
            content: `上面的输出未能通过 JSON Schema 校验，错误如下：
${firstErr instanceof Error ? firstErr.message : String(firstErr)}

请严格修复字段名和类型，仅输出合法的 JSON 对象，不要包含其他文字。`,
          },
        ],
      },
      requestOptions
    );
    const repairedRaw = repairResp.choices[0]?.message?.content || "";
    const repairedParsed = JSON.parse(extractJsonText(repairedRaw));
    return params.schema.parse(repairedParsed);
  }
}
