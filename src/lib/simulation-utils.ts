import type { SimulationRecord } from "@/types/domain";

export const MEMORY_LIMITS = {
  factText: 500,
  scenarioTag: 40,
  triggerAction: 300,
  targetReaction: 300,
  actionableRule: 400,
} as const;

export const SIMULATE_LIMITS = {
  userGoal: 500,
  inputContext: 12000,
  draftMessage: 2000,
  refinementInstruction: 500,
  maxRefinementVersion: 10,
  maxQuickCueHistoryTurns: 8,
} as const;

export class SandboxDraftMissingError extends Error {
  readonly statusCode = 422;
  readonly code = "SANDBOX_DRAFT_MISSING" as const;
  readonly parsedTranscript: string;

  constructor(
    parsedTranscript: string,
    message = "没在最后一张截图的输入框里识别出未发送草稿，请补填一句或换一张更清晰的截图。"
  ) {
    super(message);
    this.name = "SandboxDraftMissingError";
    const trimmed = parsedTranscript.trim();
    this.parsedTranscript =
      trimmed.length <= SIMULATE_LIMITS.inputContext
        ? trimmed
        : trimmed.slice(0, SIMULATE_LIMITS.inputContext);
  }
}

export function getSimulationRootId(sim: SimulationRecord): string {
  return (
    (sim.outputJson.mode === "coach" && sim.outputJson.refinement?.rootSimulationId) ||
    sim.id
  );
}

export function getSimulationVersion(sim: SimulationRecord): number {
  return sim.outputJson.mode === "coach" && sim.outputJson.refinement?.version
    ? sim.outputJson.refinement.version
    : 1;
}

export interface SimulationThreadGroup {
  rootId: string;
  root: SimulationRecord;
  latest: SimulationRecord;
  versions: SimulationRecord[];
  count: number;
}

export function groupSimulationsByThread(
  sims: SimulationRecord[]
): SimulationThreadGroup[] {
  const byRoot = new Map<string, SimulationRecord[]>();
  for (const sim of sims) {
    const rootId = getSimulationRootId(sim);
    const list = byRoot.get(rootId);
    if (list) {
      list.push(sim);
    } else {
      byRoot.set(rootId, [sim]);
    }
  }

  const groups: SimulationThreadGroup[] = [];
  for (const [rootId, items] of byRoot.entries()) {
    const versions = [...items].sort((a, b) => {
      const va = getSimulationVersion(a);
      const vb = getSimulationVersion(b);
      if (va !== vb) return va - vb;
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      return a.id.localeCompare(b.id);
    });
    const root = versions.find((s) => s.id === rootId) ?? versions[0]!;
    const latest = versions[versions.length - 1]!;
    groups.push({
      rootId,
      root,
      latest,
      versions,
      count: versions.length,
    });
  }

  groups.sort((a, b) => {
    if (a.latest.createdAt !== b.latest.createdAt) {
      return b.latest.createdAt - a.latest.createdAt;
    }
    return b.root.createdAt - a.root.createdAt;
  });

  return groups;
}

const SANDBOX_DRAFT_PREFIX = "【待测草稿】";
const SANDBOX_CONTEXT_SEPARATOR = "\n\n【聊天背景】\n";

export function normalizeLessonRuleFingerprint(
  polarity: "positive" | "negative",
  actionableRule: string
): string {
  const normalized = actionableRule
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[。！!？?；;]+$/g, "")
    .toLowerCase();
  return `${polarity}::${normalized}`;
}

export function formatSandboxInputContext(params: {
  draftMessage: string;
  chatContext?: string;
}): string {
  const draft = params.draftMessage.trim();
  const ctx = params.chatContext?.trim() || "";
  if (ctx) {
    return `${SANDBOX_DRAFT_PREFIX}${draft}${SANDBOX_CONTEXT_SEPARATOR}${ctx}`;
  }
  return `${SANDBOX_DRAFT_PREFIX}${draft}`;
}

export function parseSandboxInputContext(raw: string): {
  draftMessage: string;
  chatContext: string;
  isStructured: boolean;
} {
  if (!raw.startsWith(SANDBOX_DRAFT_PREFIX)) {
    return { draftMessage: raw, chatContext: "", isStructured: false };
  }
  const rest = raw.slice(SANDBOX_DRAFT_PREFIX.length);
  const sepIdx = rest.indexOf(SANDBOX_CONTEXT_SEPARATOR);
  if (sepIdx === -1) {
    return { draftMessage: rest, chatContext: "", isStructured: true };
  }
  return {
    draftMessage: rest.slice(0, sepIdx),
    chatContext: rest.slice(sepIdx + SANDBOX_CONTEXT_SEPARATOR.length),
    isStructured: true,
  };
}

export function clampString(value: string, maxLen: number): string {
  const trimmed = value.trim();
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}
