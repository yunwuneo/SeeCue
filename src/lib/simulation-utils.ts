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
} as const;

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
