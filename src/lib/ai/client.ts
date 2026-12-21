import OpenAI from "openai";
import type { z } from "zod";

export class AiConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "AiConfigError";
    this.statusCode = statusCode;
  }
}

export interface AiRuntimeStatus {
  deepseekConfigured: boolean;
  deepseekBaseUrl: string;
  chatModel: string;
  reasonerModel: string;
  visionConfigured: boolean;
  visionBaseUrl: string;
  visionModel: string;
}

export function getAiStatus(): AiRuntimeStatus {
  const dsKey = process.env.DEEPSEEK_API_KEY?.trim() || "";
  const hasDsKey = Boolean(dsKey && dsKey !== "sk-your-deepseek-api-key");
  const deepseekBaseUrl =
    process.env.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com";

  const customVisionKey = process.env.VISION_API_KEY?.trim() || "";
  const visionConfigured = Boolean(customVisionKey || hasDsKey);
  const visionBaseUrl =
    process.env.VISION_BASE_URL?.trim() || deepseekBaseUrl;
  const visionModel =
    process.env.DEEPSEEK_VISION_MODEL?.trim() ||
    process.env.VISION_MODEL?.trim() ||
    "deepseek-flash";

  return {
    deepseekConfigured: hasDsKey,
    deepseekBaseUrl,
    chatModel: process.env.DEEPSEEK_CHAT_MODEL?.trim() || "deepseek-chat",
    reasonerModel: process.env.DEEPSEEK_REASONER_MODEL?.trim() || "deepseek-chat",
    visionConfigured,
    visionBaseUrl,
    visionModel,
  };
}

function createDeepSeekClient(): OpenAI {
  const status = getAiStatus();
  if (!status.deepseekConfigured) {
    throw new AiConfigError(
      "未配置 DEEPSEEK_API_KEY。请在项目根目录复制 .env.example 为 .env.local 并填入你的 DeepSeek API Key，然后重启服务。",
      400
    );
  }
  return new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY!.trim(),
    baseURL: status.deepseekBaseUrl,
  });
}

function createVisionClient(): { client: OpenAI; model: string } {
  const status = getAiStatus();
  const customVisionKey = process.env.VISION_API_KEY?.trim() || "";
  const apiKey = customVisionKey || (status.deepseekConfigured ? process.env.DEEPSEEK_API_KEY!.trim() : "");

  if (!apiKey) {
    throw new AiConfigError(
      "未配置 DEEPSEEK_API_KEY。填入 DeepSeek API Key 后即可直接通过 deepseek-flash 解析朋友圈与聊天截图（也支持通过 VISION_API_KEY 单独覆盖）。",
      400
    );
  }
  return {
    client: new OpenAI({
      apiKey,
      baseURL: status.visionBaseUrl,
    }),
    model: status.visionModel,
  };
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
}): Promise<z.output<S>> {
  const client = createDeepSeekClient();
  const status = getAiStatus();
  const model = params.useReasoner ? status.reasonerModel : status.chatModel;
  const isReasonerModel = model.includes("reasoner");

  const fullSystem = `${params.systemPrompt}

你必须只输出严格合法的 JSON 对象，不要输出任何 JSON 之外的解释或 Markdown 标题。
输出 JSON 必须完全符合以下结构约束：
${params.schemaHint}`;

  const runCompletion = async (
    messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[]
  ): Promise<string> => {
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
    const resp = await client.chat.completions.create(request);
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
}): Promise<z.output<S>> {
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

  const resp = await client.chat.completions.create({
    model,
    temperature: 0.2,
    messages: baseMessages,
  });

  const raw = resp.choices[0]?.message?.content || "";
  try {
    const parsed = JSON.parse(extractJsonText(raw));
    return params.schema.parse(parsed);
  } catch (firstErr) {
    const repairResp = await client.chat.completions.create({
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
    });
    const repairedRaw = repairResp.choices[0]?.message?.content || "";
    const repairedParsed = JSON.parse(extractJsonText(repairedRaw));
    return params.schema.parse(repairedParsed);
  }
}
