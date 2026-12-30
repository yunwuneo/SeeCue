import OpenAI from "openai";
import type { z } from "zod";
import { newEntityId } from "@/lib/bytes";
import { assertAiConsentForTargets } from "@/lib/compliance";
import {
  getRuntimeConfigProvider,
  isSameOriginUrl,
  RuntimeConfigError,
} from "@/lib/runtime-config";
import type { AiRuntimeStatus } from "@/types/domain";

export type { AiRuntimeStatus };
export { isSameOriginUrl };

export type AgentToolDefinition = OpenAI.Chat.Completions.ChatCompletionTool;

export interface AgentChatMessageToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface AgentChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  name?: string;
  tool_call_id?: string;
  tool_calls?: AgentChatMessageToolCall[];
  reasoning_content?: string | null;
}

export interface AgentChatCompletionResult {
  mode: "native_tools" | "json_react";
  content: string;
  reasoningContent?: string | null;
  toolCalls: Array<{ id: string; name: string; argumentsJson: string }>;
  rawAssistantMessage: AgentChatMessage;
}

const REACT_FALLBACK_TTL_MS = 10 * 60_000;

declare global {
  var __newMeetReactFallbackCache: Map<string, number> | undefined;
}

function getReactFallbackCache(): Map<string, number> {
  if (!globalThis.__newMeetReactFallbackCache) {
    globalThis.__newMeetReactFallbackCache = new Map();
  }
  return globalThis.__newMeetReactFallbackCache;
}

function makeFallbackKey(baseUrl: string, model: string): string {
  return `${baseUrl.trim().replace(/\/+$/, "").toLowerCase()}::${model.trim().toLowerCase()}`;
}

function isReactFallbackCached(baseUrl: string, model: string): boolean {
  const cache = getReactFallbackCache();
  const key = makeFallbackKey(baseUrl, model);
  const expiresAt = cache.get(key);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    cache.delete(key);
    return false;
  }
  return true;
}

function setReactFallbackCached(baseUrl: string, model: string): void {
  const cache = getReactFallbackCache();
  cache.set(makeFallbackKey(baseUrl, model), Date.now() + REACT_FALLBACK_TTL_MS);
}

function shouldFallbackToJsonReAct(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const maybe = err as { status?: unknown; statusCode?: unknown; message?: unknown; error?: unknown };
  const status =
    typeof maybe.status === "number"
      ? maybe.status
      : typeof maybe.statusCode === "number"
        ? maybe.statusCode
        : 0;
  if (status !== 400 && status !== 404 && status !== 422 && status !== 501) {
    return false;
  }
  const errParts: string[] = [];
  if (typeof maybe.message === "string") errParts.push(maybe.message);
  if (maybe.error && typeof maybe.error === "object") {
    const inner = maybe.error as { message?: unknown; code?: unknown; type?: unknown };
    if (typeof inner.message === "string") errParts.push(inner.message);
    if (typeof inner.code === "string") errParts.push(inner.code);
    if (typeof inner.type === "string") errParts.push(inner.type);
  }
  const combined = errParts.join(" ").toLowerCase();
  return (
    combined.includes("tool") ||
    combined.includes("function") ||
    combined.includes("unsupported") ||
    combined.includes("not support")
  );
}

export function isAiAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const maybe = err as { name?: unknown; message?: unknown };
  if (maybe.name === "AbortError" || maybe.name === "APIUserAbortError") {
    return true;
  }
  if (typeof maybe.message === "string") {
    const m = maybe.message.toLowerCase();
    if (m === "request was aborted." || m.includes("operation was aborted")) {
      return true;
    }
  }
  return false;
}

export function combineAbortSignals(
  signals: Array<AbortSignal | undefined>
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const activeSignals = signals.filter((s): s is AbortSignal => Boolean(s));
  for (const s of activeSignals) {
    if (s.aborted) {
      controller.abort(s.reason ?? new DOMException("Aborted", "AbortError"));
      return { signal: controller.signal, cleanup: () => {} };
    }
  }
  const cleanups: Array<() => void> = [];
  const cleanup = () => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  };
  for (const s of activeSignals) {
    const onAbort = () => {
      cleanup();
      controller.abort(s.reason ?? new DOMException("Aborted", "AbortError"));
    };
    s.addEventListener("abort", onAbort, { once: true });
    cleanups.push(() => s.removeEventListener("abort", onAbort));
  }
  return {
    signal: controller.signal,
    cleanup,
  };
}

export class AiConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "AiConfigError";
    this.statusCode = statusCode;
  }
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

function shouldStripStructuredParam(
  err: unknown
): { stripResponseFormat: boolean; stripTemperature: boolean } {
  const none = { stripResponseFormat: false, stripTemperature: false };
  if (!err || typeof err !== "object") return none;
  const maybe = err as { status?: unknown; statusCode?: unknown; message?: unknown; error?: unknown };
  const status =
    typeof maybe.status === "number"
      ? maybe.status
      : typeof maybe.statusCode === "number"
        ? maybe.statusCode
        : 0;
  if (status !== 400 && status !== 422) return none;
  const parts: string[] = [];
  if (typeof maybe.message === "string") parts.push(maybe.message);
  if (maybe.error && typeof maybe.error === "object") {
    const inner = maybe.error as { message?: unknown; code?: unknown; type?: unknown; param?: unknown };
    if (typeof inner.message === "string") parts.push(inner.message);
    if (typeof inner.code === "string") parts.push(inner.code);
    if (typeof inner.type === "string") parts.push(inner.type);
    if (typeof inner.param === "string") parts.push(inner.param);
  }
  const combined = parts.join(" ").toLowerCase();
  const stripResponseFormat =
    combined.includes("response_format") || combined.includes("json_object");
  const stripTemperature = combined.includes("temperature");
  return { stripResponseFormat, stripTemperature };
}

async function invokeCompletionWithParamFallback(params: {
  client: OpenAI;
  model: string;
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  temperature?: number;
  useJsonObject?: boolean;
  omitByDefault?: boolean;
  signal?: AbortSignal;
}): Promise<OpenAI.Chat.Completions.ChatCompletion> {
  let omitResponseFormat = !params.useJsonObject || Boolean(params.omitByDefault);
  let omitTemperature = params.temperature === undefined || Boolean(params.omitByDefault);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
      model: params.model,
      messages: params.messages,
      ...(omitTemperature ? {} : { temperature: params.temperature }),
      ...(omitResponseFormat
        ? {}
        : { response_format: { type: "json_object" as const } }),
    };
    try {
      return await params.client.chat.completions.create(
        request,
        params.signal ? { signal: params.signal } : undefined
      );
    } catch (err) {
      if (isAiAbortError(err) || params.signal?.aborted) {
        throw err;
      }
      const { stripResponseFormat, stripTemperature } =
        shouldStripStructuredParam(err);
      const canStripFormat = stripResponseFormat && !omitResponseFormat;
      const canStripTemp = stripTemperature && !omitTemperature;
      if ((!canStripFormat && !canStripTemp) || attempt === 2) {
        throw err;
      }
      if (canStripFormat) omitResponseFormat = true;
      if (canStripTemp) omitTemperature = true;
    }
  }
  throw new Error("Completion retry exhausted");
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
  await assertAiConsentForTargets(["deepseek"]);
  const client = createDeepSeekClient();
  const status = getAiStatus();
  // Unified single-model routing: keep `useReasoner` param for signature compatibility,
  // but always route to `status.chatModel`.
  const model = status.chatModel;
  const isReasonerModel = model.includes("reasoner");

  const fullSystem = `${params.systemPrompt}

你必须只输出严格合法的 JSON 对象，不要输出任何 JSON 之外的解释或 Markdown 标题。
输出 JSON 必须完全符合以下结构约束：
${params.schemaHint}`;

  const runCompletion = async (
    messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[]
  ): Promise<string> => {
    const resp = await invokeCompletionWithParamFallback({
      client,
      model,
      messages,
      temperature: params.temperature ?? 0.5,
      useJsonObject: true,
      omitByDefault: isReasonerModel,
      signal: params.signal,
    });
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
  signal?: AbortSignal;
}): Promise<z.output<S>> {
  await assertAiConsentForTargets(["vision"]);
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

  const resp = await invokeCompletionWithParamFallback({
    client,
    model,
    messages: baseMessages,
    temperature: 0.2,
    useJsonObject: false,
    omitByDefault: model.includes("reasoner"),
    signal: params.signal,
  });

  const raw = resp.choices[0]?.message?.content || "";
  try {
    const parsed = JSON.parse(extractJsonText(raw));
    return params.schema.parse(parsed);
  } catch (firstErr) {
    const repairResp = await invokeCompletionWithParamFallback({
      client,
      model,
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
      temperature: 0.1,
      useJsonObject: false,
      omitByDefault: model.includes("reasoner"),
      signal: params.signal,
    });
    const repairedRaw = repairResp.choices[0]?.message?.content || "";
    const repairedParsed = JSON.parse(extractJsonText(repairedRaw));
    return params.schema.parse(repairedParsed);
  }
}

function toOpenAiChatMessage(
  msg: AgentChatMessage
): OpenAI.Chat.Completions.ChatCompletionMessageParam {
  if (msg.role === "system") {
    return {
      role: "system",
      content: msg.content ?? "",
    };
  }
  if (msg.role === "user") {
    return {
      role: "user",
      content: msg.content ?? "",
    };
  }
  if (msg.role === "tool") {
    return {
      role: "tool",
      tool_call_id: msg.tool_call_id || "unknown_call",
      content: msg.content ?? "",
    };
  }
  const hasToolCalls = Boolean(msg.tool_calls && msg.tool_calls.length > 0);
  const assistantMsg: Record<string, unknown> = {
    role: "assistant",
    content: msg.content ?? "",
  };
  if (hasToolCalls) {
    assistantMsg.tool_calls = msg.tool_calls;
  }
  // Data-driven: whenever an upstream assistant message with tool_calls actually returned
  // non-empty reasoning_content, echo it back verbatim regardless of model name.
  if (
    hasToolCalls &&
    typeof msg.reasoning_content === "string" &&
    msg.reasoning_content.length > 0
  ) {
    assistantMsg.reasoning_content = msg.reasoning_content;
  }
  return assistantMsg as unknown as OpenAI.Chat.Completions.ChatCompletionMessageParam;
}

function buildJsonReActToolSummary(tools: AgentToolDefinition[]): string {
  const specs = tools
    .filter((t) => t.type === "function")
    .map((t) => ({
      name: t.function.name,
      description: t.function.description || "",
      parameters: t.function.parameters || {},
    }));
  return JSON.stringify(specs);
}

function buildJsonReActMessages(
  messages: AgentChatMessage[],
  tools: AgentToolDefinition[]
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  const protocolNote =
    tools.length > 0
      ? `\n\n【工具调用 JSON 协议（当前模型通道兼容模式）】
如需调用工具，你必须只输出如下严格 JSON 对象，不要包含额外文字：
{"type":"tool_calls","calls":[{"name":"工具名","arguments":{}}]}
如无需调用工具、可以直接回答用户，你必须只输出如下严格 JSON 对象：
{"type":"final","reply":"给用户的自然语言 Markdown 回复"}
可用工具定义（JSON）：
${buildJsonReActToolSummary(tools)}`
      : `\n\n【输出协议（当前模型通道兼容模式）】
你必须只输出严格 JSON 对象：
{"type":"final","reply":"给用户的自然语言 Markdown 回复"}`;

  const out: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
  let injectedProtocol = false;

  for (const msg of messages) {
    if (msg.role === "system") {
      if (!injectedProtocol) {
        out.push({
          role: "system",
          content: `${msg.content ?? ""}${protocolNote}`,
        });
        injectedProtocol = true;
      } else {
        out.push({ role: "system", content: msg.content ?? "" });
      }
      continue;
    }
    if (msg.role === "assistant" && msg.tool_calls && msg.tool_calls.length > 0) {
      const calls = msg.tool_calls.map((tc) => {
        let parsedArgs: unknown = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments || "{}");
        } catch {
          parsedArgs = {};
        }
        return { name: tc.function.name, arguments: parsedArgs };
      });
      out.push({
        role: "assistant",
        content: JSON.stringify({ type: "tool_calls", calls }),
      });
      continue;
    }
    if (msg.role === "tool") {
      out.push({
        role: "user",
        content: `[TOOL_RESULT name=${msg.name || "unknown"} call_id=${msg.tool_call_id || ""}]\n${msg.content ?? ""}`,
      });
      continue;
    }
    out.push({
      role: msg.role,
      content: msg.content ?? "",
    });
  }

  if (!injectedProtocol) {
    out.unshift({ role: "system", content: protocolNote.trim() });
  }
  return out;
}

function parseJsonReActEnvelope(
  rawText: string,
  allowedToolNames: Set<string>
): {
  content: string;
  toolCalls: Array<{ id: string; name: string; argumentsJson: string }>;
} {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { content: "", toolCalls: [] };
  }
  try {
    const parsed = JSON.parse(extractJsonText(trimmed)) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.type === "tool_calls" &&
      Array.isArray(parsed.calls)
    ) {
      const toolCalls: Array<{ id: string; name: string; argumentsJson: string }> = [];
      for (const item of parsed.calls) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const call = item as { name?: unknown; arguments?: unknown };
        const name = typeof call.name === "string" ? call.name.trim() : "";
        if (!name || !allowedToolNames.has(name)) continue;
        const argsJson =
          typeof call.arguments === "string"
            ? call.arguments
            : JSON.stringify(
                call.arguments && typeof call.arguments === "object"
                  ? call.arguments
                  : {}
              );
        toolCalls.push({
          id: newEntityId("rcall"),
          name,
          argumentsJson: argsJson,
        });
      }
      if (toolCalls.length > 0) {
        return { content: "", toolCalls };
      }
    }
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.type === "final" &&
      typeof parsed.reply === "string"
    ) {
      return { content: parsed.reply, toolCalls: [] };
    }
    if (parsed && typeof parsed === "object" && typeof parsed.reply === "string") {
      return { content: parsed.reply, toolCalls: [] };
    }
  } catch {
    // Non-JSON prose fallback: show readable content instead of failing the turn
  }
  return { content: trimmed, toolCalls: [] };
}

export async function createAgentChatCompletion(params: {
  messages: AgentChatMessage[];
  tools?: AgentToolDefinition[];
  temperature?: number;
  signal?: AbortSignal;
  forceJsonReAct?: boolean;
}): Promise<AgentChatCompletionResult> {
  await assertAiConsentForTargets(["deepseek"]);
  const client = createDeepSeekClient();
  const status = getAiStatus();
  const model = status.chatModel;
  const baseUrl = status.deepseekBaseUrl;
  const isReasonerModel = model.includes("reasoner");
  const tools = params.tools ?? [];
  const hasTools = tools.length > 0;
  const allowedToolNames = new Set(
    tools
      .filter((t) => t.type === "function")
      .map((t) => t.function.name)
  );

  const shouldUseJsonReAct =
    Boolean(params.forceJsonReAct) ||
    (hasTools && isReactFallbackCached(baseUrl, model));

  const runJsonReAct = async (): Promise<AgentChatCompletionResult> => {
    const reactMessages = buildJsonReActMessages(params.messages, tools);
    const resp = await invokeCompletionWithParamFallback({
      client,
      model,
      messages: reactMessages,
      temperature: params.temperature ?? 0.4,
      useJsonObject: true,
      omitByDefault: isReasonerModel,
      signal: params.signal,
    });
    const choiceMsg = resp.choices[0]?.message as
      | (OpenAI.Chat.Completions.ChatCompletionMessage & {
          reasoning_content?: string | null;
        })
      | undefined;
    const rawContent = choiceMsg?.content || "";
    const reasoningContent = choiceMsg?.reasoning_content ?? null;
    const parsed = parseJsonReActEnvelope(rawContent, allowedToolNames);

    const rawAssistantMessage: AgentChatMessage = {
      role: "assistant",
      content: parsed.content,
      ...(parsed.toolCalls.length > 0
        ? {
            tool_calls: parsed.toolCalls.map((tc) => ({
              id: tc.id,
              type: "function" as const,
              function: {
                name: tc.name,
                arguments: tc.argumentsJson,
              },
            })),
          }
        : {}),
      ...(reasoningContent !== null ? { reasoning_content: reasoningContent } : {}),
    };

    return {
      mode: "json_react",
      content: parsed.content,
      reasoningContent,
      toolCalls: parsed.toolCalls,
      rawAssistantMessage,
    };
  };

  if (shouldUseJsonReAct) {
    return runJsonReAct();
  }

  try {
    const openAiMessages = params.messages.map((m) => toOpenAiChatMessage(m));
    const request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
      model,
      messages: openAiMessages,
      ...(hasTools ? { tools } : {}),
      ...(isReasonerModel ? {} : { temperature: params.temperature ?? 0.4 }),
    };
    const resp = await client.chat.completions.create(request, {
      signal: params.signal,
    });
    const choiceMsg = resp.choices[0]?.message as
      | (OpenAI.Chat.Completions.ChatCompletionMessage & {
          reasoning_content?: string | null;
        })
      | undefined;
    const rawContent = choiceMsg?.content || "";
    const reasoningContent = choiceMsg?.reasoning_content ?? null;
    const rawToolCalls = choiceMsg?.tool_calls ?? [];
    const normalizedToolCalls = rawToolCalls
      .filter((tc) => tc.type === "function")
      .map((tc) => ({
        id: tc.id || newEntityId("tcall"),
        name: tc.function.name,
        argumentsJson: tc.function.arguments || "{}",
      }));

    const rawAssistantMessage: AgentChatMessage = {
      role: "assistant",
      content: rawContent,
      ...(normalizedToolCalls.length > 0
        ? {
            tool_calls: normalizedToolCalls.map((tc) => ({
              id: tc.id,
              type: "function" as const,
              function: {
                name: tc.name,
                arguments: tc.argumentsJson,
              },
            })),
          }
        : {}),
      ...(reasoningContent !== null ? { reasoning_content: reasoningContent } : {}),
    };

    return {
      mode: "native_tools",
      content: rawContent,
      reasoningContent,
      toolCalls: normalizedToolCalls,
      rawAssistantMessage,
    };
  } catch (err) {
    if (isAiAbortError(err) || params.signal?.aborted) {
      throw err;
    }
    if (hasTools && shouldFallbackToJsonReAct(err)) {
      setReactFallbackCached(baseUrl, model);
      return runJsonReAct();
    }
    throw err;
  }
}
