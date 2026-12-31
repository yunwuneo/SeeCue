/**
 * Atomic confirmation execution for dangerous/overwrite Agent actions.
 * 100% pure TypeScript — ZERO `node:*` imports.
 * All SQL inside `db.transaction(async (tx) => ...)` strictly uses `tx` and `*WithDb(tx, ...)`.
 */

import { getDefaultDbAdapter } from "@/db/adapter";
import {
  applySelfProfileWithDb,
  createStyleSampleWithDb,
  deleteContactWithDb,
  normalizeSelfLifeProfile,
  updateAgentMessageWithDb,
} from "@/db/repositories";
import { SelfProfileDistillSchema } from "@/lib/ai/schemas";
import type {
  CorePersona,
  SelfLifeProfile,
  SurfaceStyle,
} from "@/types/domain";
import { isAgentMaintenanceActive } from "./engine";
import {
  hydrateAgentMessage,
  type AgentArtifact,
  type AgentConfirmResult,
  type AgentInvalidatedScope,
} from "./types";

export class AgentConfirmError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, message: string, code: string) {
    super(message);
    this.name = "AgentConfirmError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

type ConfirmationArtifact = Extract<AgentArtifact, { kind: "confirmation" }>;

function parseArtifactsJson(raw: unknown): AgentArtifact[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AgentArtifact[]) : [];
  } catch {
    return [];
  }
}

function mergeUniqueStrings(
  existing: string[],
  incoming: string[],
  maxItems = 24
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...existing, ...incoming]) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

export async function executeAgentConfirmation(params: {
  conversationId: string;
  messageId: string;
  confirmationId: string;
  decision: "confirm" | "cancel";
}): Promise<AgentConfirmResult> {
  if (isAgentMaintenanceActive()) {
    throw new AgentConfirmError(
      409,
      "正在执行数据维护或清除操作，请稍后再试。",
      "maintenance_active"
    );
  }
  const { conversationId, messageId, confirmationId, decision } = params;
  const db = getDefaultDbAdapter();
  const now = Date.now();

  type TxOutcome =
    | { kind: "ok"; result: AgentConfirmResult }
    | { kind: "not_found"; message: string; code: string }
    | { kind: "already_resolved"; status: string }
    | { kind: "expired" }
    | { kind: "invalid_payload"; message: string };

  const outcome = await db.transaction<TxOutcome>(async (tx) => {
    const row = await tx.get<Record<string, unknown>>(
      `SELECT * FROM agent_messages
       WHERE id = ? AND conversation_id = ? AND role = 'assistant'`,
      [messageId, conversationId]
    );
    if (!row) {
      return {
        kind: "not_found",
        message: "未找到对应的助手消息。",
        code: "message_not_found",
      };
    }

    const artifacts = parseArtifactsJson(row.artifacts_json);
    const targetIdx = artifacts.findIndex(
      (a): a is ConfirmationArtifact =>
        a.kind === "confirmation" && a.confirmationId === confirmationId
    );
    if (targetIdx === -1) {
      return {
        kind: "not_found",
        message: "未找到对应的确认卡片。",
        code: "confirmation_not_found",
      };
    }

    const target = artifacts[targetIdx] as ConfirmationArtifact;
    if (target.status === "expired") {
      return { kind: "expired" };
    }
    if (target.status !== "pending") {
      return {
        kind: "already_resolved",
        status: target.status,
      };
    }

    // Expiration check: persist expired state and return tagged result so tx commits!
    if (!Number.isSafeInteger(target.expiresAt) || now >= target.expiresAt) {
      const expiredArtifact: ConfirmationArtifact = {
        ...target,
        status: "expired",
        resolvedAt: now,
        resolutionNote: "确认卡片已超过 15 分钟有效期，请重新发起请求。",
      };
      artifacts[targetIdx] = expiredArtifact;
      await updateAgentMessageWithDb(tx, messageId, {
        artifactsJson: JSON.stringify(artifacts),
      });
      return { kind: "expired" };
    }

    const invalidatedScopes: AgentInvalidatedScope[] = [];
    const affectedContactIds: string[] = [];
    let resolutionNote: string;

    if (decision === "cancel") {
      resolutionNote =
        target.actionType === "delete_contact"
          ? "已取消删除，联系人数据保持不变。"
          : "已取消应用，原有个人风格保持不变。";
    } else if (target.actionType === "delete_contact") {
      const payload = target.payload as { contactId?: unknown; nickname?: unknown };
      const contactId =
        typeof payload?.contactId === "string" ? payload.contactId.trim() : "";
      const nickname =
        typeof payload?.nickname === "string" ? payload.nickname.trim() : "联系人";
      if (!contactId) {
        return {
          kind: "invalid_payload",
          message: "确认卡片缺少有效的 contactId。",
        };
      }
      const deleted = await deleteContactWithDb(tx, contactId);
      invalidatedScopes.push("contacts", "contact_bundle");
      affectedContactIds.push(contactId);
      resolutionNote = deleted
        ? `已永久删除「${nickname}」及其关联数据。`
        : `「${nickname}」已不存在或此前已被删除。`;
    } else if (target.actionType === "apply_self_style_distill") {
      const payload = target.payload as { distilledProfile?: unknown };
      const parsed = SelfProfileDistillSchema.safeParse(payload?.distilledProfile);
      if (!parsed.success) {
        return {
          kind: "invalid_payload",
          message: "风格蒸馏数据校验失败，请重新生成。",
        };
      }
      const distilled = parsed.data;

      const selfRow = await tx.get<Record<string, unknown>>(
        "SELECT * FROM self_profiles WHERE id = 'default' LIMIT 1"
      );
      const currentName = selfRow ? String(selfRow.name ?? "我") : "我";
      const currentSurface: SurfaceStyle = selfRow
        ? (JSON.parse(String(selfRow.surface_style)) as SurfaceStyle)
        : {
            sentenceLength: "",
            punctuationHabit: "",
            catchphrases: [],
            emojiHabit: "",
            chunkingHabit: "",
          };
      const currentPersona: CorePersona = selfRow
        ? (JSON.parse(String(selfRow.core_persona)) as CorePersona)
        : {
            humorStyle: "",
            expressionBoundary: "",
            socialVibe: "",
          };
      const currentAntiPatterns: string[] = selfRow
        ? (JSON.parse(String(selfRow.anti_patterns)) as string[])
        : [];
      let currentLifeProfile: SelfLifeProfile = normalizeSelfLifeProfile(null);
      if (selfRow && typeof selfRow.life_profile === "string" && selfRow.life_profile.trim()) {
        try {
          currentLifeProfile = normalizeSelfLifeProfile(
            JSON.parse(selfRow.life_profile)
          );
        } catch {
          currentLifeProfile = normalizeSelfLifeProfile(null);
        }
      }

      const nextSurface: SurfaceStyle = {
        sentenceLength:
          distilled.surfaceStyle.sentenceLength.trim() ||
          currentSurface.sentenceLength,
        punctuationHabit:
          distilled.surfaceStyle.punctuationHabit.trim() ||
          currentSurface.punctuationHabit,
        catchphrases: mergeUniqueStrings(
          currentSurface.catchphrases,
          distilled.surfaceStyle.catchphrases,
          20
        ),
        emojiHabit:
          distilled.surfaceStyle.emojiHabit.trim() || currentSurface.emojiHabit,
        chunkingHabit:
          distilled.surfaceStyle.chunkingHabit.trim() ||
          currentSurface.chunkingHabit,
      };

      const nextPersona: CorePersona = {
        humorStyle:
          distilled.corePersona.humorStyle.trim() || currentPersona.humorStyle,
        expressionBoundary:
          distilled.corePersona.expressionBoundary.trim() ||
          currentPersona.expressionBoundary,
        socialVibe:
          distilled.corePersona.socialVibe.trim() || currentPersona.socialVibe,
      };

      const nextAntiPatterns = mergeUniqueStrings(
        currentAntiPatterns,
        distilled.antiPatterns,
        24
      );

      await applySelfProfileWithDb(tx, {
        id: "default",
        name: currentName,
        surfaceStyle: nextSurface,
        corePersona: nextPersona,
        antiPatterns: nextAntiPatterns,
        lifeProfile: currentLifeProfile,
      });

      let samplesAdded = 0;
      for (const sample of distilled.suggestedSamples.slice(0, 6)) {
        if (
          sample.scenarioTag.trim() &&
          sample.contextPrompt.trim() &&
          sample.myActualReply.trim()
        ) {
          await createStyleSampleWithDb(tx, {
            profileId: "default",
            scenarioTag: sample.scenarioTag.trim(),
            contextPrompt: sample.contextPrompt.trim(),
            myActualReply: sample.myActualReply.trim(),
            whyItWorks: sample.whyItWorks?.trim() || undefined,
          });
          samplesAdded += 1;
        }
      }

      invalidatedScopes.push("self");
      resolutionNote =
        samplesAdded > 0
          ? `已合入个人表达风格，并新增 ${samplesAdded} 条真实回复示例。`
          : "已合入个人表达风格。";
    } else {
      return {
        kind: "invalid_payload",
        message: "未知的确认操作类型。",
      };
    }

    const updatedArtifact: ConfirmationArtifact = {
      ...target,
      status: decision === "confirm" ? "confirmed" : "cancelled",
      resolvedAt: now,
      resolutionNote,
    };
    artifacts[targetIdx] = updatedArtifact;

    const updatedStored = await updateAgentMessageWithDb(tx, messageId, {
      artifactsJson: JSON.stringify(artifacts),
    });
    if (!updatedStored) {
      return {
        kind: "not_found",
        message: "消息更新失败，记录可能已被删除。",
        code: "message_not_found",
      };
    }

    return {
      kind: "ok",
      result: {
        ok: true,
        message: hydrateAgentMessage(updatedStored),
        artifact: updatedArtifact,
        invalidatedScopes: Array.from(new Set(invalidatedScopes)),
        affectedContactIds: Array.from(new Set(affectedContactIds)),
      },
    };
  });

  if (outcome.kind === "not_found") {
    throw new AgentConfirmError(404, outcome.message, outcome.code);
  }
  if (outcome.kind === "already_resolved") {
    throw new AgentConfirmError(
      409,
      `该确认卡片已处理（状态：${outcome.status}），不能重复执行。`,
      "already_resolved"
    );
  }
  if (outcome.kind === "expired") {
    throw new AgentConfirmError(
      410,
      "确认卡片已过期，请重新发起请求。",
      "confirmation_expired"
    );
  }
  if (outcome.kind === "invalid_payload") {
    throw new AgentConfirmError(400, outcome.message, "invalid_payload");
  }

  return outcome.result;
}
