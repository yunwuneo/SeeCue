/**
 * Cross-platform General Agent multi-step orchestration engine & NDJSON streamer.
 * 100% pure TypeScript — ZERO `node:*`, `playwright-core`, `@tauri-apps/*`, or `browser-manager.ts` imports.
 */

import {
  createAgentMessage,
  deleteAgentMessage,
  getAgentConversationById,
  getSelfProfile,
  listAgentMessages,
  listContacts,
  saveMediaAssetBuffer,
  updateAgentConversation,
  updateAgentMessage,
} from "@/db/repositories";
import {
  AiConfigError,
  createAgentChatCompletion,
  getAiStatus,
  isAiAbortError,
  type AgentChatMessage,
} from "@/lib/ai/client";
import { ImageDataUrlSchema } from "@/lib/ai/schemas";
import { registerBeforeBackupRestoreHook } from "@/lib/backup/importer";
import { detectSafeRasterMagic } from "@/lib/backup/schema";
import { base64ToBytes, utf8ToBytes } from "@/lib/bytes";
import {
  AiConsentRequiredError,
  PrivacyPolicyRequiredError,
  assertAiConsentForTargets,
  isComplianceError,
} from "@/lib/compliance";
import type { AgentMessageAttachment, AgentMessageStoredRecord } from "@/types/domain";
import { buildAgentSystemPrompt } from "./knowledge";
import {
  createActionLink,
  dedupeActionLinks,
  sanitizeMarkdownAndResolveLinks,
} from "./links";
import {
  executeAgentTool,
  getAgentToolDefinitions,
  getAgentToolSpec,
  type AgentToolContext,
} from "./tools";
import {
  hydrateAgentMessage,
  type AgentActionLink,
  type AgentArtifact,
  type AgentHostAdapter,
  type AgentInvalidatedScope,
  type AgentStreamEvent,
  type AgentToolTraceItem,
} from "./types";

const MAX_CONTENT_LENGTH = 8000;
const MAX_IMAGES_PER_TURN = 4;
const MAX_HISTORY_MESSAGES = 16;
const MAX_HISTORY_TOTAL_CHARS = 12_000;
const MAX_TOOL_STEPS = 6;
const MAX_TOOL_CALLS_PER_STEP = 4;
const MAX_TOTAL_TOOL_CALLS = 12;
const PER_STEP_TIMEOUT_MS = 90_000;
const TURN_WALL_CLOCK_MS = 180_000;
const HEARTBEAT_INTERVAL_MS = 15_000;
const MAX_TOOL_CALLS_JSON_BYTES = 24 * 1024;
const MAX_ARTIFACTS_JSON_BYTES = 96 * 1024;
const MAX_TOOL_RESULT_STRING_CHARS = 10_000;

interface ActiveAgentRun {
  controller: AbortController;
  settledPromise: Promise<void>;
  abortedByRestore: boolean;
  markSettled?: () => void;
}

declare global {
  var __newMeetAgentRuns: Map<string, ActiveAgentRun> | undefined;
  var __newMeetAgentRestoreHookRegistered: boolean | undefined;
  var __newMeetMaintenanceActive: boolean | undefined;
}

export function isAgentMaintenanceActive(): boolean {
  return Boolean(globalThis.__newMeetMaintenanceActive);
}

export function beginAgentMaintenance(): void {
  globalThis.__newMeetMaintenanceActive = true;
}

export function endAgentMaintenance(): void {
  globalThis.__newMeetMaintenanceActive = false;
}

function getActiveRuns(): Map<string, ActiveAgentRun> {
  if (!globalThis.__newMeetAgentRuns) {
    globalThis.__newMeetAgentRuns = new Map();
  }
  return globalThis.__newMeetAgentRuns;
}

function sanitizeErrorSecrets(raw: string): string {
  return raw
    .replace(/Bearer\s+\S+/gi, "Bearer ***")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-***");
}

function isTimeoutReason(reason: unknown): boolean {
  return (
    reason !== null &&
    typeof reason === "object" &&
    "name" in reason &&
    String((reason as { name?: unknown }).name) === "TimeoutError"
  );
}

export function isConversationBusy(conversationId: string): boolean {
  return getActiveRuns().has(conversationId);
}

export function abortConversationRun(conversationId: string): boolean {
  const run = getActiveRuns().get(conversationId);
  if (!run) return false;
  run.controller.abort(new DOMException("User aborted agent run.", "AbortError"));
  return true;
}

export async function abortAllActiveAgentRuns(options?: {
  forRestore?: boolean;
}): Promise<void> {
  const forRestore = options?.forRestore ?? true;
  const runs = getActiveRuns();
  const entries = Array.from(runs.values());
  if (entries.length === 0) return;
  const settledPromises: Promise<void>[] = [];
  for (const run of entries) {
    if (forRestore) {
      run.abortedByRestore = true;
    }
    settledPromises.push(run.settledPromise);
    try {
      run.controller.abort(
        new DOMException(
          forRestore ? "Backup restore started" : "Consent revoked",
          "AbortError"
        )
      );
    } catch {
      // Ignore abort listener errors during shutdown
    }
  }
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(settledPromises),
      new Promise<void>((resolve) => {
        timeoutId = setTimeout(resolve, 2000);
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

// Register pre-restore abort hook once (survives HMR)
if (!globalThis.__newMeetAgentRestoreHookRegistered) {
  registerBeforeBackupRestoreHook(async () => {
    await abortAllActiveAgentRuns();
  });
  globalThis.__newMeetAgentRestoreHookRegistered = true;
}

function jsonErrorResponse(
  status: number,
  error: string,
  code?: string
): Response {
  return new Response(
    JSON.stringify({
      error,
      ...(code ? { code } : {}),
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}

function deriveConversationTitle(content: string, hasImages: boolean): string {
  const cleaned = content.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return hasImages ? "截图咨询" : "新对话";
  }
  return cleaned.length > 18 ? `${cleaned.slice(0, 17)}…` : cleaned;
}

function byteLength(str: string): number {
  return utf8ToBytes(str).byteLength;
}

function capToolCallsForStorage(traces: AgentToolTraceItem[]): string {
  let copy = traces.map((t) => ({ ...t }));
  let json = JSON.stringify(copy);
  if (byteLength(json) <= MAX_TOOL_CALLS_JSON_BYTES) return json;
  copy = copy.map(({ detail: _d, ...rest }) => rest);
  json = JSON.stringify(copy);
  if (byteLength(json) <= MAX_TOOL_CALLS_JSON_BYTES) return json;
  while (copy.length > 1 && byteLength(json) > MAX_TOOL_CALLS_JSON_BYTES) {
    copy.shift();
    json = JSON.stringify(copy);
  }
  return json;
}

function capArtifactsForStorage(artifacts: AgentArtifact[]): string {
  const json = JSON.stringify(artifacts);
  if (byteLength(json) <= MAX_ARTIFACTS_JSON_BYTES) return json;
  // Preserve confirmations & high-value cards, trim verbose mutation details or oldest non-confirmations
  const copy = [...artifacts];
  let out = json;
  for (let i = 0; i < copy.length && byteLength(out) > MAX_ARTIFACTS_JSON_BYTES; i++) {
    const item = copy[i]!;
    if (item.kind === "social_collect_job") {
      copy[i] = {
        ...item,
        initialJob: {
          ...item.initialJob,
          logs: item.initialJob.logs.slice(-5),
        },
      };
      out = JSON.stringify(copy);
    }
  }
  while (copy.length > 1 && byteLength(out) > MAX_ARTIFACTS_JSON_BYTES) {
    const dropIdx = copy.findIndex((a) => a.kind !== "confirmation");
    if (dropIdx === -1) break;
    copy.splice(dropIdx, 1);
    out = JSON.stringify(copy);
  }
  return out;
}

function summarizeArtifactLine(artifact: AgentArtifact): string {
  switch (artifact.kind) {
    case "coach_result":
      return `[回复参谋卡片${artifact.contactNickname ? `·${artifact.contactNickname}` : ""}]`;
    case "sandbox_result":
      return `[发前体检卡片·风险${artifact.output.draftDiagnosis.overallRisk}]`;
    case "postmortem_result":
      return `[复盘报告卡片·${artifact.contactNickname}]`;
    case "social_collect_job":
      return `[社媒采集任务·${artifact.platform}·jobId=${artifact.jobId}]`;
    case "social_analysis_result":
      return `[社媒分析卡片·${artifact.platform}${artifact.snapshotId ? `·snapshotId=${artifact.snapshotId}` : ""}]`;
    case "confirmation":
      return `[确认卡片·${artifact.actionType}·状态=${artifact.status}]`;
    case "mutation":
      return `[操作回执: ${artifact.summary}]`;
  }
}

function formatHistoryToChatMessages(
  rows: AgentMessageStoredRecord[],
  conversationAssetIds: Set<string>
): AgentChatMessage[] {
  const relevant = rows
    .filter((r) => r.role === "user" || r.role === "assistant")
    .filter((r) => r.status !== "streaming")
    .slice(-MAX_HISTORY_MESSAGES);

  const built: AgentChatMessage[] = [];
  let totalChars = 0;

  for (let i = relevant.length - 1; i >= 0; i--) {
    const row = relevant[i]!;
    let text = row.content || "";

    if (row.role === "user" && row.attachments.length > 0) {
      const ids = row.attachments.map((a) => {
        conversationAssetIds.add(a.assetId);
        return a.assetId;
      });
      const tag = `[附带图片 mediaAssetIds: ${JSON.stringify(ids)}]`;
      text = text.trim() ? `${text}\n${tag}` : tag;
    }

    if (row.role === "assistant" && row.artifactsJson) {
      try {
        const parsed = JSON.parse(row.artifactsJson) as AgentArtifact[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          const summary = parsed.map(summarizeArtifactLine).join(" ");
          text = text.trim() ? `${text}\n${summary}` : summary;
        }
      } catch {
        // Ignore malformed historical artifacts
      }
    }

    if (!text.trim()) continue;
    const clipped =
      text.length > 2400 ? `${text.slice(0, 2390)}…（已截断）` : text;
    if (totalChars + clipped.length > MAX_HISTORY_TOTAL_CHARS && built.length > 0) {
      break;
    }
    totalChars += clipped.length;
    built.unshift({
      role: row.role,
      content: clipped,
    });
  }

  return built;
}

function canonicalizeArgsJson(raw: string): string {
  try {
    const parsed = JSON.parse(raw || "{}");
    const sortKeys = (val: unknown): unknown => {
      if (Array.isArray(val)) return val.map(sortKeys);
      if (val && typeof val === "object") {
        const sorted: Record<string, unknown> = {};
        for (const k of Object.keys(val as Record<string, unknown>).sort()) {
          sorted[k] = sortKeys((val as Record<string, unknown>)[k]);
        }
        return sorted;
      }
      return val;
    };
    return JSON.stringify(sortKeys(parsed));
  } catch {
    return (raw || "").trim();
  }
}

function createLinkedStepSignal(
  parentSignal: AbortSignal,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onParentAbort = () => {
    controller.abort(
      parentSignal.reason || new DOMException("Aborted", "AbortError")
    );
  };
  if (parentSignal.aborted) {
    onParentAbort();
    return { signal: controller.signal, cleanup: () => {} };
  }
  parentSignal.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException(`Step timed out after ${timeoutMs}ms`, "TimeoutError")
    );
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal.removeEventListener("abort", onParentAbort);
    },
  };
}

export interface CreateAgentTurnParams {
  conversationId: string;
  content: string;
  imageDataUrls?: string[];
  activeContactId?: string;
  host: AgentHostAdapter;
  signal?: AbortSignal;
}

export async function createAgentTurnNdjsonResponse(
  params: CreateAgentTurnParams
): Promise<Response> {
  if (isAgentMaintenanceActive()) {
    return jsonErrorResponse(
      409,
      "正在执行数据维护或清除操作，请稍后再试。",
      "maintenance_active"
    );
  }
  const { conversationId, activeContactId, host } = params;
  const content = (params.content || "").trim();
  const rawImages = params.imageDataUrls ?? [];

  if (content.length > MAX_CONTENT_LENGTH) {
    return jsonErrorResponse(
      400,
      `消息内容过长（最多 ${MAX_CONTENT_LENGTH} 字）`,
      "content_too_long"
    );
  }
  if (rawImages.length > MAX_IMAGES_PER_TURN) {
    return jsonErrorResponse(
      400,
      `单条消息最多附带 ${MAX_IMAGES_PER_TURN} 张图片`,
      "too_many_images"
    );
  }
  if (!content && rawImages.length === 0) {
    return jsonErrorResponse(400, "请输入内容或附带图片", "empty_message");
  }

  const conversation = await getAgentConversationById(conversationId);
  if (!conversation) {
    return jsonErrorResponse(404, "对话不存在", "conversation_not_found");
  }

  // Check single-conversation concurrency lock synchronously before awaiting heavy I/O
  const runs = getActiveRuns();
  if (runs.has(conversationId)) {
    return jsonErrorResponse(
      409,
      "该对话正在生成中，请先等待完成或点击停止。",
      "conversation_busy"
    );
  }

  // Fail-fast on Vision config if user attached images (never silently drop images)
  const aiStatus = getAiStatus();
  if (rawImages.length > 0 && !aiStatus.visionConfigured) {
    return jsonErrorResponse(
      400,
      "当前尚未配置可用的看图服务，暂时无法读取图片。请前往「设置 → AI 连接」配置，或改为发送文字。",
      "vision_not_configured"
    );
  }

  // Pre-stream compliance preflight BEFORE acquiring run lock, persisting images/DB rows, or opening NDJSON stream
  try {
    await assertAiConsentForTargets(
      rawImages.length > 0 ? ["deepseek", "vision"] : ["deepseek"]
    );
  } catch (consentErr) {
    if (consentErr instanceof PrivacyPolicyRequiredError) {
      return new Response(
        JSON.stringify({
          error: consentErr.message,
          code: consentErr.code,
          requiredVersion: consentErr.requiredVersion,
        }),
        {
          status: consentErr.statusCode,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }
    if (consentErr instanceof AiConsentRequiredError) {
      return new Response(
        JSON.stringify({
          error: consentErr.message,
          code: consentErr.code,
          reason: consentErr.reason,
          requiredVersion: consentErr.requiredVersion,
          missingOrigins: consentErr.missingOrigins,
          endpoints: consentErr.endpoints,
        }),
        {
          status: consentErr.statusCode,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }
    throw consentErr;
  }

  // Validate image data URLs + binary magic bytes BEFORE persisting anything
  const validatedBuffers: Array<{
    dataUrl: string;
    bytes: Uint8Array;
    mimeType: string;
  }> = [];

  for (const rawUrl of rawImages) {
    const parsedUrl = ImageDataUrlSchema.safeParse(rawUrl);
    if (!parsedUrl.success) {
      return jsonErrorResponse(
        400,
        parsedUrl.error.issues[0]?.message || "图片格式不合法",
        "invalid_image"
      );
    }
    const commaIdx = rawUrl.indexOf(",");
    const base64Body = commaIdx !== -1 ? rawUrl.slice(commaIdx + 1) : rawUrl;
    const bytes = base64ToBytes(base64Body);
    const detected = detectSafeRasterMagic(bytes);
    if (!detected) {
      return jsonErrorResponse(
        400,
        "检测到不受支持或已损坏的图片文件（仅允许 PNG/JPG/WebP/GIF 位图）",
        "invalid_image_magic"
      );
    }
    validatedBuffers.push({
      dataUrl: rawUrl,
      bytes,
      mimeType: detected.mime,
    });
  }

  // Acquire run lock synchronously before persisting user/assistant placeholders
  if (runs.has(conversationId)) {
    return jsonErrorResponse(
      409,
      "该对话正在生成中，请先等待完成或点击停止。",
      "conversation_busy"
    );
  }
  let markSettled!: () => void;
  const settledPromise = new Promise<void>((resolve) => {
    markSettled = resolve;
  });
  const runController = new AbortController();
  const activeRun: ActiveAgentRun = {
    controller: runController,
    settledPromise,
    abortedByRestore: false,
    markSettled,
  };
  runs.set(conversationId, activeRun);

  let cleanupExternalAbort: (() => void) | undefined;
  const releaseLock = () => {
    cleanupExternalAbort?.();
    cleanupExternalAbort = undefined;
    if (runs.get(conversationId) === activeRun) {
      runs.delete(conversationId);
    }
    activeRun.markSettled?.();
    activeRun.markSettled = undefined;
  };

  if (params.signal) {
    const onExternalAbort = () => {
      runController.abort(
        params.signal?.reason || new DOMException("Client disconnected", "AbortError")
      );
    };
    if (params.signal.aborted) {
      onExternalAbort();
    } else {
      params.signal.addEventListener("abort", onExternalAbort, { once: true });
      cleanupExternalAbort = () => {
        params.signal?.removeEventListener("abort", onExternalAbort);
      };
    }
  }

  let userMessageStored: AgentMessageStoredRecord;
  let assistantMessageStored: AgentMessageStoredRecord;
  let updatedConversationTitle: string | undefined;
  const turnAttachmentCache = new Map<string, string>();
  const currentTurnAssetIds: string[] = [];

  try {
    // Save validated images to MediaStore (DB only stores { assetId, mimeType }, NEVER base64)
    const attachments: AgentMessageAttachment[] = [];
    for (const img of validatedBuffers) {
      const saved = await saveMediaAssetBuffer({
        contactId: null,
        assetType: "agent_attachment",
        buffer: img.bytes,
        mimeType: img.mimeType,
      });
      attachments.push({ assetId: saved.id, mimeType: img.mimeType });
      turnAttachmentCache.set(saved.id, img.dataUrl);
      currentTurnAssetIds.push(saved.id);
    }

    // Load prior history before creating current turn messages
    const priorHistoryRows = await listAgentMessages(
      conversationId,
      MAX_HISTORY_MESSAGES + 4
    );

    const now = Date.now();
    userMessageStored = await createAgentMessage({
      conversationId,
      role: "user",
      content,
      status: "completed",
      attachments,
      createdAt: now,
    });

    assistantMessageStored = await createAgentMessage({
      conversationId,
      role: "assistant",
      content: "",
      status: "streaming",
      createdAt: now + 1,
    });

    if (conversation.title === "新对话") {
      const candidate = deriveConversationTitle(content, attachments.length > 0);
      if (candidate !== "新对话") {
        await updateAgentConversation(conversationId, { title: candidate });
        updatedConversationTitle = candidate;
      }
    }

    // Store priorHistoryRows on closure via local variable
    const encoder = new TextEncoder();
    let streamClosed = false;
    let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
    let wallClockTimer: ReturnType<typeof setTimeout> | undefined;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const emit = (event: AgentStreamEvent) => {
          if (streamClosed) return;
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          } catch {
            streamClosed = true;
          }
        };

        const closeStream = () => {
          if (streamClosed) return;
          streamClosed = true;
          try {
            controller.close();
          } catch {
            // Already closed/cancelled
          }
        };

        void (async () => {
          const traces: AgentToolTraceItem[] = [];
          const artifacts: AgentArtifact[] = [];
          const collectedLinks: AgentActionLink[] = [];
          const invalidatedScopesSet = new Set<AgentInvalidatedScope>();
          const affectedContactIdsSet = new Set<string>();
          const conversationAssetIds = new Set<string>(currentTurnAssetIds);
          const validContactIds = new Set<string>();
          const validSimulationIds = new Set<string>();
          const deletedContactIds = new Set<string>();
          const seenFingerprints = new Set<string>();
          let lastTouchedContactId: string | null = null;
          let totalToolCalls = 0;

          const checkpoint = async (extra?: {
            content?: string;
            status?: AgentMessageStoredRecord["status"];
            links?: AgentActionLink[];
            errorMessage?: string | null;
          }) => {
            if (activeRun.abortedByRestore) {
              return undefined;
            }
            return updateAgentMessage(assistantMessageStored.id, {
              toolCallsJson: capToolCallsForStorage(traces),
              artifactsJson: capArtifactsForStorage(artifacts),
              ...(extra?.content !== undefined ? { content: extra.content } : {}),
              ...(extra?.status !== undefined ? { status: extra.status } : {}),
              ...(extra?.links !== undefined
                ? { linksJson: JSON.stringify(extra.links) }
                : {}),
              ...(extra?.errorMessage !== undefined
                ? { errorMessage: extra.errorMessage }
                : {}),
            });
          };

          let lastStepAbortReason: unknown;

          try {
            emit({
              type: "run_started",
              conversationId,
              userMessage: hydrateAgentMessage(userMessageStored),
              assistantMessageId: assistantMessageStored.id,
            });

            if (updatedConversationTitle) {
              emit({
                type: "conversation_updated",
                conversationId,
                title: updatedConversationTitle,
                updatedAt: Date.now(),
              });
            }

            // Heartbeat keep-alive (15s)
            heartbeatTimer = setInterval(() => {
              emit({ type: "ping", ts: Date.now() });
            }, HEARTBEAT_INTERVAL_MS);

            // Whole-turn wall-clock timeout (180s)
            wallClockTimer = setTimeout(() => {
              runController.abort(
                new DOMException("Turn exceeded maximum runtime.", "TimeoutError")
              );
            }, TURN_WALL_CLOCK_MS);

            const [selfProfile, contacts] = await Promise.all([
              getSelfProfile("default"),
              listContacts(),
            ]);
            for (const c of contacts) validContactIds.add(c.id);

            const systemPrompt = buildAgentSystemPrompt({
              runtimePlatform: host.getRuntimePlatform(),
              aiStatus: getAiStatus(),
              browserStatus: host.getBrowserStatus(),
              selfProfile,
              contacts,
              activeContactId: activeContactId || conversation.lastContactId || undefined,
            });

            const historyMessages = formatHistoryToChatMessages(
              priorHistoryRows,
              conversationAssetIds
            );

            let currentUserPrompt = content || "请先帮我看看这些图片。";
            if (currentTurnAssetIds.length > 0) {
              currentUserPrompt += `\n[本轮附带图片 mediaAssetIds: ${JSON.stringify(currentTurnAssetIds)}]`;
            }

            const llmMessages: AgentChatMessage[] = [
              { role: "system", content: systemPrompt },
              ...historyMessages,
              { role: "user", content: currentUserPrompt },
            ];

            const tools = getAgentToolDefinitions();
            const toolCtx: AgentToolContext = {
              conversationId,
              host,
              signal: runController.signal,
              conversationAssetIds,
              turnAttachmentCache,
              currentTurnAssetIds,
              validContactIds,
              validSimulationIds,
              deletedContactIds,
              touchContact: (cid: string) => {
                lastTouchedContactId = cid;
              },
            };

            let finalRawReply = "";
            let needForcedSummary = false;

            for (let step = 1; step <= MAX_TOOL_STEPS; step++) {
              if (runController.signal.aborted) {
                throw runController.signal.reason || new DOMException("Aborted", "AbortError");
              }

              emit({
                type: "status",
                label: step === 1 ? "正在理解你的问题…" : "正在继续梳理…",
                step,
              });

              const { signal: stepSignal, cleanup: cleanupStep } =
                createLinkedStepSignal(runController.signal, PER_STEP_TIMEOUT_MS);
              lastStepAbortReason = undefined;

              let completion;
              try {
                completion = await createAgentChatCompletion({
                  messages: llmMessages,
                  tools,
                  temperature: 0.4,
                  signal: stepSignal,
                });
              } finally {
                if (stepSignal.aborted) {
                  lastStepAbortReason = stepSignal.reason;
                }
                cleanupStep();
              }

              if (completion.toolCalls.length === 0) {
                finalRawReply = completion.content.trim();
                break;
              }

              if (step === MAX_TOOL_STEPS || totalToolCalls >= MAX_TOTAL_TOOL_CALLS) {
                needForcedSummary = true;
                break;
              }

              // Slice stepCalls first and trim assistant tool_calls in sync to avoid dangling tool_call_id
              const remainingQuota = MAX_TOTAL_TOOL_CALLS - totalToolCalls;
              const stepCalls = completion.toolCalls.slice(
                0,
                Math.min(MAX_TOOL_CALLS_PER_STEP, Math.max(1, remainingQuota))
              );
              const allowedCallIds = new Set(stepCalls.map((c) => c.id));
              const trimmedToolCalls = completion.rawAssistantMessage.tool_calls?.filter(
                (tc) => allowedCallIds.has(tc.id)
              );
              llmMessages.push({
                ...completion.rawAssistantMessage,
                ...(trimmedToolCalls ? { tool_calls: trimmedToolCalls } : {}),
              });

              for (const call of stepCalls) {
                if (runController.signal.aborted) {
                  throw runController.signal.reason || new DOMException("Aborted", "AbortError");
                }

                totalToolCalls += 1;
                const spec = getAgentToolSpec(call.name);
                const trace: AgentToolTraceItem = {
                  callId: call.id,
                  toolName: call.name,
                  displayLabel: spec?.runningLabel || "正在处理…",
                  doneLabel: spec?.doneLabel || "已完成",
                  status: "running",
                  step,
                };
                traces.push(trace);
                emit({ type: "tool_start", trace: { ...trace } });

                const fingerprint = `${call.name}::${canonicalizeArgsJson(call.argumentsJson)}`;
                const startedAt = Date.now();

                let toolPayloadStr: string;
                let stepInvalidated: AgentInvalidatedScope[] = [];
                let stepAffected: string[] = [];

                if (seenFingerprints.has(fingerprint)) {
                  trace.status = "ok";
                  trace.durationMs = 0;
                  trace.detail = undefined;
                  toolPayloadStr = JSON.stringify({
                    error: "本轮已执行过完全相同的操作，请直接基于现有结果总结回复用户。",
                  });
                } else {
                  seenFingerprints.add(fingerprint);
                  try {
                    const execRes = await executeAgentTool(
                      call.name,
                      call.argumentsJson,
                      toolCtx
                    );
                    trace.status = "ok";
                    trace.durationMs = Math.max(0, Date.now() - startedAt);
                    if (execRes.traceDetail) {
                      trace.detail = execRes.traceDetail;
                    }

                    stepInvalidated = execRes.invalidatedScopes;
                    stepAffected = execRes.affectedContactIds;
                    for (const sc of stepInvalidated) invalidatedScopesSet.add(sc);
                    for (const cid of stepAffected) affectedContactIdsSet.add(cid);

                    for (const art of execRes.artifacts) {
                      artifacts.push(art);
                      emit({ type: "artifact", artifact: art });
                    }
                    for (const lnk of execRes.links) {
                      collectedLinks.push(lnk);
                    }

                    const rawJson = JSON.stringify(execRes.toolResult);
                    toolPayloadStr =
                      rawJson.length > MAX_TOOL_RESULT_STRING_CHARS
                        ? `${rawJson.slice(0, MAX_TOOL_RESULT_STRING_CHARS - 30)}…(结果已裁剪)`
                        : rawJson;
                  } catch (toolErr) {
                    if (isComplianceError(toolErr)) {
                      throw toolErr;
                    }
                    if (isAiAbortError(toolErr) || runController.signal.aborted) {
                      throw toolErr;
                    }
                    trace.status = "error";
                    trace.durationMs = Math.max(0, Date.now() - startedAt);
                    const rawErrMsg =
                      toolErr instanceof Error ? toolErr.message : String(toolErr);
                    const safeErrMsg = sanitizeErrorSecrets(rawErrMsg);
                    trace.detail = "这一步没成功，换种方式继续处理";
                    toolPayloadStr = JSON.stringify({ error: safeErrMsg });
                  }
                }

                emit({
                  type: "tool_end",
                  trace: { ...trace },
                  ...(stepInvalidated.length > 0
                    ? { invalidatedScopes: stepInvalidated }
                    : {}),
                  ...(stepAffected.length > 0
                    ? { affectedContactIds: stepAffected }
                    : {}),
                });

                llmMessages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  name: call.name,
                  content: toolPayloadStr,
                });

                // Checkpoint progress to SQLite after every tool call
                await checkpoint();
              }

              if (totalToolCalls >= MAX_TOTAL_TOOL_CALLS) {
                needForcedSummary = true;
                break;
              }
            }

            if (needForcedSummary && !finalRawReply) {
              emit({ type: "status", label: "正在整理回复…", step: MAX_TOOL_STEPS + 1 });
              const { signal: summarySignal, cleanup: cleanupSummary } =
                createLinkedStepSignal(runController.signal, PER_STEP_TIMEOUT_MS);
              lastStepAbortReason = undefined;
              try {
                const summaryMessages: AgentChatMessage[] = [
                  ...llmMessages,
                  {
                    role: "user",
                    content:
                      "请停止继续调用工具，直接基于上方已完成的结果用简洁自然的中文总结回复用户。",
                  },
                ];
                const summaryCompletion = await createAgentChatCompletion({
                  messages: summaryMessages,
                  tools: [],
                  temperature: 0.4,
                  signal: summarySignal,
                });
                finalRawReply = summaryCompletion.content.trim();
              } finally {
                if (summarySignal.aborted) {
                  lastStepAbortReason = summarySignal.reason;
                }
                cleanupSummary();
              }
            }

            if (!finalRawReply) {
              finalRawReply =
                artifacts.length > 0
                  ? "已帮你处理好，结果见下方卡片。"
                  : "这次没能整理出合适的回复，你可以换个说法再问我一次。";
            }

            const { sanitizedMarkdown, extractedLinks } =
              sanitizeMarkdownAndResolveLinks(finalRawReply, {
                validContactIds,
                validSimulationIds,
                deletedContactIds,
              });

            const finalLinks = dedupeActionLinks(
              [...collectedLinks, ...extractedLinks],
              artifacts,
              deletedContactIds,
              3
            );

            emit({ type: "text_delta", delta: sanitizedMarkdown });

            const persisted = await checkpoint({
              content: sanitizedMarkdown,
              status: "completed",
              links: finalLinks,
              errorMessage: null,
            });

            if (
              !activeRun.abortedByRestore &&
              lastTouchedContactId &&
              lastTouchedContactId !== conversation.lastContactId
            ) {
              await updateAgentConversation(conversationId, {
                lastContactId: lastTouchedContactId,
              });
              emit({
                type: "conversation_updated",
                conversationId,
                lastContactId: lastTouchedContactId,
                updatedAt: Date.now(),
              });
            }

            const finalMsg = hydrateAgentMessage(
              persisted ?? {
                ...assistantMessageStored,
                content: sanitizedMarkdown,
                status: "completed",
                toolCallsJson: capToolCallsForStorage(traces),
                artifactsJson: capArtifactsForStorage(artifacts),
                linksJson: JSON.stringify(finalLinks),
              }
            );

            emit({
              type: "done",
              message: finalMsg,
              invalidatedScopes: Array.from(invalidatedScopesSet),
              affectedContactIds: Array.from(affectedContactIdsSet),
            });
          } catch (err) {
            const isAborted =
              runController.signal.aborted || isAiAbortError(err);

            if (isAborted) {
              const isTimeout =
                isTimeoutReason(err) ||
                isTimeoutReason(runController.signal.reason) ||
                isTimeoutReason(lastStepAbortReason);
              let persisted: AgentMessageStoredRecord | null | undefined;
              if (!activeRun.abortedByRestore) {
                try {
                  persisted = await checkpoint({
                    status: "aborted",
                    errorMessage: isTimeout ? "生成超时，已保留已完成步骤" : "已停止生成",
                  });
                } catch {
                  // Ignore checkpoint failure during abort cleanup
                }
              }
              const finalMsg = hydrateAgentMessage(
                persisted ?? {
                  ...assistantMessageStored,
                  status: "aborted",
                  errorMessage: isTimeout ? "生成超时，已保留已完成步骤" : "已停止生成",
                  toolCallsJson: capToolCallsForStorage(traces),
                  artifactsJson: capArtifactsForStorage(artifacts),
                }
              );
              emit({
                type: "aborted",
                message: finalMsg,
                invalidatedScopes: Array.from(invalidatedScopesSet),
                affectedContactIds: Array.from(affectedContactIdsSet),
              });
              return;
            }

            const rawErrMessage =
              err instanceof Error ? err.message : "处理请求时出错，请稍后重试。";
            const errMessage = sanitizeErrorSecrets(rawErrMessage);
            const isComplianceErr =
              err instanceof PrivacyPolicyRequiredError ||
              err instanceof AiConsentRequiredError;
            const hasSideEffects =
              invalidatedScopesSet.size > 0 ||
              affectedContactIdsSet.size > 0 ||
              artifacts.length > 0;

            if (
              isComplianceErr &&
              !hasSideEffects &&
              !activeRun.abortedByRestore
            ) {
              try {
                await Promise.all([
                  deleteAgentMessage(userMessageStored.id),
                  deleteAgentMessage(assistantMessageStored.id),
                ]);
              } catch {
                // Ignore cleanup failure before emitting compliance error
              }
              if (err instanceof PrivacyPolicyRequiredError) {
                emit({
                  type: "error",
                  error: err.message,
                  code: err.code,
                  requiredVersion: err.requiredVersion,
                  invalidatedScopes: [],
                  affectedContactIds: [],
                });
              } else {
                emit({
                  type: "error",
                  error: err.message,
                  code: err.code,
                  reason: err.reason,
                  requiredVersion: err.requiredVersion,
                  missingOrigins: err.missingOrigins,
                  endpoints: err.endpoints,
                  invalidatedScopes: [],
                  affectedContactIds: [],
                });
              }
              return;
            }

            const isConfigErr = err instanceof AiConfigError;
            const actionLink = isConfigErr
              ? createActionLink({
                  label: "前往 AI 连接设置",
                  target: { view: "settings", settingsSection: "ai" },
                })
              : undefined;
            const finalLinks = actionLink ? [actionLink] : undefined;

            let persisted: AgentMessageStoredRecord | null | undefined;
            if (!activeRun.abortedByRestore) {
              try {
                persisted = await checkpoint({
                  status: "error",
                  errorMessage: errMessage,
                  ...(finalLinks ? { links: finalLinks } : {}),
                });
              } catch {
                // Ignore checkpoint failure during error cleanup
              }
            }
            const finalMsg = hydrateAgentMessage(
              persisted ?? {
                ...assistantMessageStored,
                status: "error",
                errorMessage: errMessage,
                toolCallsJson: capToolCallsForStorage(traces),
                artifactsJson: capArtifactsForStorage(artifacts),
                linksJson: finalLinks ? JSON.stringify(finalLinks) : null,
              }
            );

            if (err instanceof PrivacyPolicyRequiredError) {
              emit({
                type: "error",
                error: err.message,
                code: err.code,
                requiredVersion: err.requiredVersion,
                message: finalMsg,
                invalidatedScopes: Array.from(invalidatedScopesSet),
                affectedContactIds: Array.from(affectedContactIdsSet),
              });
            } else if (err instanceof AiConsentRequiredError) {
              emit({
                type: "error",
                error: err.message,
                code: err.code,
                reason: err.reason,
                requiredVersion: err.requiredVersion,
                missingOrigins: err.missingOrigins,
                endpoints: err.endpoints,
                message: finalMsg,
                invalidatedScopes: Array.from(invalidatedScopesSet),
                affectedContactIds: Array.from(affectedContactIdsSet),
              });
            } else {
              emit({
                type: "error",
                error: errMessage,
                ...(isConfigErr ? { code: "ai_config_error" } : {}),
                ...(actionLink ? { actionLink } : {}),
                message: finalMsg,
                invalidatedScopes: Array.from(invalidatedScopesSet),
                affectedContactIds: Array.from(affectedContactIdsSet),
              });
            }
          } finally {
            if (heartbeatTimer) {
              clearInterval(heartbeatTimer);
              heartbeatTimer = undefined;
            }
            if (wallClockTimer) {
              clearTimeout(wallClockTimer);
              wallClockTimer = undefined;
            }
            releaseLock();
            closeStream();
          }
        })();
      },
      cancel() {
        streamClosed = true;
        runController.abort(new DOMException("Stream cancelled by client.", "AbortError"));
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (setupErr) {
    releaseLock();
    const message = sanitizeErrorSecrets(
      setupErr instanceof Error ? setupErr.message : "启动对话失败"
    );
    return jsonErrorResponse(500, message, "agent_setup_failed");
  }
}
