/**
 * Shared Agent core types, artifact union, stream events, and host adapter contract.
 * 100% pure TypeScript — ZERO `node:*`, `playwright-core`, or `@tauri-apps/*` imports.
 */

import type { z } from "zod";
import type { SelfProfileDistillSchema } from "@/lib/ai/schemas";
import type { SettingsSectionId } from "@/lib/settings-nav";
import type {
  AgentMessageStoredRecord,
  AiConsentEndpointInfo,
  AiConsentRequiredReason,
  CoachSimulationOutput,
  PostmortemSimulationOutput,
  RelationshipStage,
  RuntimeDeploymentMode,
  RuntimePlatform,
  SandboxSimulationOutput,
  SimulationMode,
  SocialBrowserRuntimeStatus,
  SocialCollectJobState,
  SocialCollectOwnerType,
  SocialPlatform,
  SocialSectionKey,
  SocialSnapshotSummary,
} from "@/types/domain";

export type CoachOutput = CoachSimulationOutput;
export type SandboxOutput = SandboxSimulationOutput;
export type PostmortemOutput = PostmortemSimulationOutput;
export type SelfProfileDistillOutput = z.output<typeof SelfProfileDistillSchema>;

export type AgentInvalidatedScope =
  | "contacts"
  | "contact_bundle"
  | "self"
  | "settings";

export interface AgentToolTraceItem {
  callId: string;
  toolName: string;
  displayLabel: string;
  doneLabel: string;
  status: "running" | "ok" | "error";
  durationMs?: number;
  detail?: string;
  step: number;
}

export type AgentActionLinkTarget =
  | { view: "agent"; conversationId?: string }
  | { view: "cue"; cueMode?: "coach" | "sandbox" }
  | { view: "self" }
  | {
      view: "contact";
      contactId: string;
      openRelationDrawer?: boolean;
      relationTab?: "profile" | "memory" | "history";
      simulationId?: string;
      openProposals?: boolean;
      cueMode?: SimulationMode;
      openSocialCollector?: boolean;
    }
  | { view: "settings"; settingsSection?: SettingsSectionId }
  | { view: "guide"; guideSection?: string }
  | { view: "about"; aboutTab?: "about" | "privacy" | "terms" };

export type AgentActionLinkIconKind =
  | "contact"
  | "profile"
  | "memory"
  | "history"
  | "cue"
  | "self"
  | "settings_ai"
  | "settings_collector"
  | "settings_data"
  | "settings_advanced"
  | "guide"
  | "about";

export interface AgentActionLink {
  id: string;
  label: string;
  href: string; // Normalized seecue:// URI
  iconKind: AgentActionLinkIconKind;
  contactId?: string;
  contactNickname?: string;
  target: AgentActionLinkTarget;
}

export type AgentConfirmationPayload =
  | { contactId: string; nickname: string }
  | { distilledProfile: SelfProfileDistillOutput };

export type AgentConfirmationStatus =
  | "pending"
  | "confirmed"
  | "cancelled"
  | "expired";

export type AgentMutationType =
  | "contact_created"
  | "contact_updated"
  | "trait_changed"
  | "proposal_resolved"
  | "memory_changed"
  | "lesson_changed"
  | "chat_archived"
  | "cold_start_built"
  | "self_updated"
  | "feedback_saved"
  | "settings_updated";

export interface AgentCoachHandoffDraft {
  source: "contact_coach" | "quick_cue_coach";
  contactId?: string;
  contactNickname?: string;
  simulationId?: string;
  stageSnapshot: RelationshipStage;
  inputContext: string;
  userGoal?: string | null;
  versionNumber?: number;
  refinementInstruction?: string | null;
  output: CoachOutput;
}

export type AgentArtifact =
  | {
      kind: "coach_handoff";
      id: string;
      source: "contact_coach" | "quick_cue_coach";
      contactId?: string;
      contactNickname?: string;
      simulationId?: string;
      stageSnapshot: RelationshipStage;
      inputContext: string;
      userGoal?: string | null;
      versionNumber?: number;
      refinementInstruction?: string | null;
      output: CoachOutput;
      link?: AgentActionLink;
    }
  | {
      kind: "coach_result";
      id: string;
      contactId?: string;
      contactNickname?: string;
      simulationId?: string;
      stageSnapshot: RelationshipStage;
      inputSummary?: string;
      output: CoachOutput;
      link?: AgentActionLink;
    }
  | {
      kind: "sandbox_result";
      id: string;
      contactId?: string;
      contactNickname?: string;
      simulationId?: string;
      stageSnapshot: RelationshipStage;
      draftMessage: string;
      inputSummary?: string;
      output: SandboxOutput;
      link?: AgentActionLink;
    }
  | {
      kind: "postmortem_result";
      id: string;
      contactId: string;
      contactNickname: string;
      simulationId: string;
      output: PostmortemOutput;
      link?: AgentActionLink;
    }
  | {
      kind: "social_collect_job";
      id: string;
      jobId: string;
      ownerType: SocialCollectOwnerType;
      contactId?: string;
      contactNickname?: string;
      platform: SocialPlatform;
      normalizedUrl: string;
      initialJob: SocialCollectJobState;
      link?: AgentActionLink;
    }
  | {
      kind: "social_analysis_result";
      id: string;
      ownerType: SocialCollectOwnerType;
      snapshotId: string;
      contactId?: string;
      contactNickname?: string;
      platform: SocialPlatform;
      profileNickname?: string;
      personaCautionNote?: string;
      createdTraitsCount?: number;
      traitPreviews?: Array<{
        category: string;
        traitKey: string;
        traitValue: string;
      }>;
      suggestedIcebreakers?: SocialSnapshotSummary["suggestedIcebreakers"];
      selfSuggestionsCount?: number;
      link?: AgentActionLink;
    }
  | {
      kind: "confirmation";
      id: string;
      confirmationId: string;
      actionType: "delete_contact" | "apply_self_style_distill";
      dangerLevel: "danger" | "warning";
      title: string;
      summary: string;
      impactStats?: Array<{ label: string; count: number; unit: string }>;
      payload: AgentConfirmationPayload;
      status: AgentConfirmationStatus;
      expiresAt: number;
      resolvedAt?: number;
      resolutionNote?: string;
    }
  | {
      kind: "mutation";
      id: string;
      mutationType: AgentMutationType;
      summary: string;
      count?: number;
      link?: AgentActionLink;
    };

export interface AgentMessageView
  extends Omit<
    AgentMessageStoredRecord,
    "toolCallsJson" | "artifactsJson" | "linksJson"
  > {
  toolCalls: AgentToolTraceItem[];
  artifacts: AgentArtifact[];
  links: AgentActionLink[];
}

function safeParseArray<T>(raw: string | null | undefined): T[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function hydrateAgentMessage(
  row: AgentMessageStoredRecord
): AgentMessageView {
  const { toolCallsJson, artifactsJson, linksJson, ...rest } = row;
  return {
    ...rest,
    toolCalls: safeParseArray<AgentToolTraceItem>(toolCallsJson),
    artifacts: safeParseArray<AgentArtifact>(artifactsJson),
    links: safeParseArray<AgentActionLink>(linksJson),
  };
}

export type AgentStreamEvent =
  | {
      type: "run_started";
      conversationId: string;
      userMessage: AgentMessageView;
      assistantMessageId: string;
    }
  | {
      type: "conversation_updated";
      conversationId: string;
      title?: string;
      lastContactId?: string | null;
      updatedAt: number;
    }
  | {
      type: "status";
      label: string;
      step: number;
    }
  | {
      type: "tool_start";
      trace: AgentToolTraceItem;
    }
  | {
      type: "tool_end";
      trace: AgentToolTraceItem;
      invalidatedScopes?: AgentInvalidatedScope[];
      affectedContactIds?: string[];
    }
  | {
      type: "artifact";
      artifact: AgentArtifact;
    }
  | {
      type: "text_delta";
      delta: string;
    }
  | {
      type: "ping";
      ts: number;
    }
  | {
      type: "done";
      message: AgentMessageView;
      invalidatedScopes: AgentInvalidatedScope[];
      affectedContactIds: string[];
    }
  | {
      type: "aborted";
      message: AgentMessageView;
      invalidatedScopes: AgentInvalidatedScope[];
      affectedContactIds: string[];
    }
  | {
      type: "error";
      error: string;
      code?: string;
      reason?: AiConsentRequiredReason;
      requiredVersion?: number;
      missingOrigins?: string[];
      endpoints?: AiConsentEndpointInfo[];
      actionLink?: AgentActionLink;
      message?: AgentMessageView;
      invalidatedScopes?: AgentInvalidatedScope[];
      affectedContactIds?: string[];
    };

export interface AgentHostStartSocialCollectParams {
  ownerType: SocialCollectOwnerType;
  contactId?: string;
  contactNickname?: string;
  selfProfileId?: string;
  ownerLabel?: string;
  inputText: string;
  selectedIndex?: number;
  sections: Record<SocialSectionKey, boolean>;
  maxItemsPerSection?: number | null;
  forceVisible?: boolean;
}

export interface AgentHostSocialCollectStatusResult {
  browser: SocialBrowserRuntimeStatus;
  activeJob: SocialCollectJobState | null;
  job: SocialCollectJobState | null;
  busyWithOtherContact: {
    ownerType: SocialCollectOwnerType;
    ownerId: string;
    contactId: string;
    contactNickname: string;
    platform: SocialPlatform;
    status: SocialCollectJobState["status"];
    startedAt: number;
  } | null;
}

export const PUBLIC_SOCIAL_UNAVAILABLE_MESSAGE =
  "公开网页体验版暂不支持采集社交主页。请粘贴截图或文字，或下载 App、使用自托管版采集。";

export interface AgentHostAdapter {
  deploymentMode?: RuntimeDeploymentMode;
  supportsSocialCollect?: boolean;
  sanitizeErrorMessage?(err: unknown): string;
  getRuntimePlatform(): RuntimePlatform;
  getBrowserStatus(): SocialBrowserRuntimeStatus;
  getSocialCollectStatus(params: {
    ownerType: SocialCollectOwnerType;
    contactId?: string;
    jobId?: string;
  }): AgentHostSocialCollectStatusResult;
  startSocialCollect(
    params: AgentHostStartSocialCollectParams
  ): Promise<SocialCollectJobState>;
}

export interface AgentConfirmResult {
  ok: true;
  message: AgentMessageView;
  artifact: Extract<AgentArtifact, { kind: "confirmation" }>;
  invalidatedScopes: AgentInvalidatedScope[];
  affectedContactIds: string[];
}
