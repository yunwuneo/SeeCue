import { ANALYSIS_MODULES } from "./analysis-modules";
import {
  ANALYSIS_CORE_KERNEL,
  CRISIS_OVERRIDE_HEADER,
  GENERATION_CORE_KERNEL,
  KERNEL_VERSION,
} from "./core-principles";
import { GENERATION_MODULES } from "./generation-modules";
import { assessSafetyRisk } from "./safety";
import { getKnowledgeTitleById } from "./titles";
import type {
  AnalysisKnowledgeModule,
  GenerationKnowledgeModule,
  KnowledgeRouteInput,
  KnowledgeSignalRule,
  RoutedKnowledgeBundle,
  RoutedModuleTrace,
  SafetyAssessment,
  SingleActionTag,
  Stage2GenerationHints,
} from "./types";

const STAGE1_MAX_CARDS = 3;
const STAGE1_MAX_CHARS = 1550;
const STAGE2_MAX_CARDS = 3;
const STAGE2_MAX_CHARS = 1050;
const SINGLE_CALL_ANALYSIS_MAX_CARDS = 2;
const SINGLE_CALL_ANALYSIS_MAX_CHARS = 1150;
const SINGLE_CALL_GENERATION_MAX_CARDS = 1;
const SINGLE_CALL_GENERATION_MAX_CHARS = 560;
const SINGLE_CALL_COMBINED_MAX_CHARS = 1700;

const ONLINE_DATING_HINT_RE =
  /网聊|网恋|截图|表情包|句号|语气|语音|约会软件|探探|soul|hinge|bumble|匹配|已读/i;

const CRISIS_GENERATION_CONSTRAINT =
  "【安全优先表达约束】：保持冷静克制、不激怒对方、不承诺保密或涉险；暂停幽默、调侃、暧昧口癖与浪漫推进。";

export { getKnowledgeTitleById };

function normalizeText(text: string | undefined): string {
  if (!text) return "";
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

interface WeightedChannel {
  name: "draft" | "goal" | "query" | "recent" | "stage1";
  text: string;
  weight: number;
}

function buildChannels(
  input: KnowledgeRouteInput,
  stage1SummaryText?: string
): WeightedChannel[] {
  const recentText = input.recentMessages?.length
    ? input.recentMessages
        .slice(-6)
        .map((m) => m.content)
        .join(" ")
        .slice(-600)
    : "";

  const channels: WeightedChannel[] = [
    { name: "draft", text: normalizeText(input.draftMessage), weight: 1.3 },
    { name: "goal", text: normalizeText(input.userGoal), weight: 1.2 },
    { name: "query", text: normalizeText(input.queryText), weight: 1.0 },
    { name: "recent", text: normalizeText(recentText), weight: 0.45 },
  ];

  if (stage1SummaryText) {
    channels.push({
      name: "stage1",
      text: normalizeText(stage1SummaryText),
      weight: 1.4,
    });
  }

  return channels.filter((c) => c.text.length > 0);
}

function scoreSignalRules(
  rules: readonly KnowledgeSignalRule[],
  channels: readonly WeightedChannel[],
  cap: number
): { score: number; reasons: string[] } {
  let total = 0;
  const reasons: string[] = [];

  for (const rule of rules) {
    let bestContribution = 0;
    let bestChannel = "";
    for (const ch of channels) {
      if (rule.pattern.test(ch.text)) {
        const contribution = rule.weight * ch.weight;
        if (contribution > bestContribution) {
          bestContribution = contribution;
          bestChannel = ch.name;
        }
      }
    }
    if (bestContribution > 0) {
      total += bestContribution;
      reasons.push(`${rule.label}(${bestChannel}:+${bestContribution.toFixed(1)})`);
    }
  }

  return { score: Math.min(total, cap), reasons };
}

function scoreMemoryHints(
  module: AnalysisKnowledgeModule,
  input: KnowledgeRouteInput
): { score: number; reasons: string[] } {
  if (!module.traitHints || module.traitHints.length === 0) {
    return { score: 0, reasons: [] };
  }

  let total = 0;
  const reasons: string[] = [];

  const traits = input.traits || [];
  const lessons = input.negativeLessons || [];

  for (const re of module.traitHints) {
    let matchedTraitWeight = 0;
    for (const t of traits) {
      const hay = `${t.traitKey} ${t.traitValue}`.toLowerCase();
      if (re.test(hay)) {
        const w = t.status === "verified" ? 1.0 : t.status === "hypothesis" ? 0.5 : 0;
        if (w > matchedTraitWeight) matchedTraitWeight = w;
      }
    }
    if (matchedTraitWeight > 0) {
      const delta = matchedTraitWeight * 0.55 * 2;
      total += delta;
      reasons.push(`画像提示(+${delta.toFixed(1)})`);
    }

    for (const l of lessons) {
      const hay =
        `${l.scenarioTag} ${l.triggerAction} ${l.targetReaction} ${l.actionableRule}`.toLowerCase();
      if (re.test(hay)) {
        const delta = 1.2 * 0.55 * 2;
        total += delta;
        reasons.push(`踩雷提示(+${delta.toFixed(1)})`);
        break;
      }
    }
  }

  return { score: Math.min(total, 4), reasons };
}

function formatAnalysisBlock(
  modules: readonly AnalysisKnowledgeModule[],
  safety: SafetyAssessment
): string {
  const sections: string[] = [];
  if (safety.forceSafetyMode) {
    sections.push(CRISIS_OVERRIDE_HEADER);
  }
  sections.push(ANALYSIS_CORE_KERNEL);
  for (const m of modules) {
    sections.push(`### ${m.title}\n${m.content}`);
  }
  return sections.join("\n\n");
}

function formatGenerationBlock(
  modules: readonly GenerationKnowledgeModule[],
  safety?: SafetyAssessment
): string {
  const sections: string[] = [GENERATION_CORE_KERNEL];
  if (safety?.forceSafetyMode) {
    sections.push(CRISIS_GENERATION_CONSTRAINT);
  }
  for (const m of modules) {
    sections.push(`### ${m.title}\n${m.content}`);
  }
  return sections.join("\n\n");
}

function greedyFitAnalysis(
  candidates: Array<{ module: AnalysisKnowledgeModule; trace: RoutedModuleTrace }>,
  safety: SafetyAssessment,
  maxCards: number,
  maxChars: number
): Array<{ module: AnalysisKnowledgeModule; trace: RoutedModuleTrace }> {
  const selected: Array<{ module: AnalysisKnowledgeModule; trace: RoutedModuleTrace }> = [];
  for (const item of candidates) {
    if (selected.length >= maxCards) break;
    const trial = [...selected.map((s) => s.module), item.module];
    const formatted = formatAnalysisBlock(trial, safety);
    if (formatted.length <= maxChars) {
      selected.push(item);
    } else if (selected.length === 0 && item.module.requiredForCrisis) {
      // Never drop the crisis safety card when safety mode is active
      selected.push(item);
      break;
    }
  }
  return selected;
}

function pickAnalysisModules(
  input: KnowledgeRouteInput,
  safety: SafetyAssessment
): {
  modules: AnalysisKnowledgeModule[];
  traces: RoutedModuleTrace[];
} {
  const channels = buildChannels(input);
  const scored: Array<{ module: AnalysisKnowledgeModule; trace: RoutedModuleTrace }> = [];

  for (const mod of ANALYSIS_MODULES) {
    if (!mod.modes.includes(input.mode)) continue;
    if (safety.forceSafetyMode && mod.suppressInCrisis) continue;

    if (safety.forceSafetyMode && mod.requiredForCrisis) {
      scored.push({
        module: mod,
        trace: {
          id: mod.id,
          title: mod.title,
          score: 1000,
          reasons: ["危机模式强制置顶"],
        },
      });
      continue;
    }

    const stageScore = mod.stageWeights[input.stage] ?? 0;
    const strong = scoreSignalRules(mod.strongSignals, channels, 16);
    const weak = scoreSignalRules(mod.weakSignals, channels, 6);
    const memory = scoreMemoryHints(mod, input);

    let safetyScore = 0;
    const safetyReasons: string[] = [];
    if (safety.level === "caution") {
      if (mod.id === "kb-safety-crisis-cn") {
        safetyScore += 6;
        safetyReasons.push("中度预警(+6.0)");
      }
      if (
        safety.categories.includes("coercive_control") &&
        mod.id === "kb-anti-manipulation"
      ) {
        safetyScore += 3;
        safetyReasons.push("控制风险联动(+3.0)");
      }
      if (
        safety.categories.includes("sexual_coercion") &&
        mod.id === "kb-consent-boundaries"
      ) {
        safetyScore += 3;
        safetyReasons.push("边界风险联动(+3.0)");
      }
    }

    const totalScore =
      stageScore + strong.score + weak.score + memory.score + safetyScore;
    if (totalScore < 3.5) continue;

    const reasons = [
      ...(stageScore !== 0 ? [`阶段(${input.stage}:${stageScore >= 0 ? "+" : ""}${stageScore})`] : []),
      ...strong.reasons,
      ...weak.reasons,
      ...memory.reasons,
      ...safetyReasons,
    ];

    scored.push({
      module: mod,
      trace: {
        id: mod.id,
        title: mod.title,
        score: Number(totalScore.toFixed(2)),
        reasons,
      },
    });
  }

  scored.sort((a, b) => {
    if (b.trace.score !== a.trace.score) return b.trace.score - a.trace.score;
    return b.module.priority - a.module.priority;
  });

  // Zero-hit fallback (non-crisis only)
  if (!safety.forceSafetyMode && scored.length === 0) {
    let fallbackId: string | null = null;
    if (
      input.stage === "initial" ||
      input.stage === "warming" ||
      input.stage === "flirting"
    ) {
      const combined = `${input.queryText || ""} ${input.userGoal || ""} ${input.draftMessage || ""}`;
      fallbackId = ONLINE_DATING_HINT_RE.test(combined)
        ? "kb-digital-dating"
        : "kb-attraction-pacing";
    } else if (input.stage === "cooling") {
      fallbackId = "kb-investment-exit";
    } else if (input.stage === "dating") {
      fallbackId = "kb-relationship-system";
    }
    // work / friend allow 0 analysis cards

    if (fallbackId) {
      const mod = ANALYSIS_MODULES.find(
        (m) => m.id === fallbackId && m.modes.includes(input.mode)
      );
      if (mod) {
        scored.push({
          module: mod,
          trace: {
            id: mod.id,
            title: mod.title,
            score: 0,
            reasons: [`阶段兜底(${input.stage})`],
          },
        });
      }
    }
  }

  const maxCards =
    input.mode === "coach" ? STAGE1_MAX_CARDS : SINGLE_CALL_ANALYSIS_MAX_CARDS;
  const maxChars =
    input.mode === "coach" ? STAGE1_MAX_CHARS : SINGLE_CALL_ANALYSIS_MAX_CHARS;

  const fitted = greedyFitAnalysis(scored, safety, maxCards, maxChars);
  return {
    modules: fitted.map((f) => f.module),
    traces: fitted.map((f) => f.trace),
  };
}

function pickBestCrisisGenerationCard(
  safety: SafetyAssessment
): GenerationKnowledgeModule | null {
  const prefersBoundary = safety.categories.some(
    (c) =>
      c === "self_harm_threat" ||
      c === "sexual_coercion" ||
      c === "coercive_control" ||
      c === "breakup_escalation"
  );
  const preferredId = prefersBoundary
    ? "expr-boundary-refusal"
    : "expr-cooldown-exit";
  return (
    GENERATION_MODULES.find(
      (m) =>
        m.id === preferredId && !m.alwaysInclude && m.allowInCrisis === true
    ) ?? null
  );
}

function scoreScenarioGenerationCards(
  input: KnowledgeRouteInput,
  selectedAnalysisIds: ReadonlySet<string>,
  safety: SafetyAssessment,
  hints?: Stage2GenerationHints
): Array<{ module: GenerationKnowledgeModule; trace: RoutedModuleTrace }> {
  if (safety.forceSafetyMode) {
    const crisisCard = pickBestCrisisGenerationCard(safety);
    if (!crisisCard) return [];
    return [
      {
        module: crisisCard,
        trace: {
          id: crisisCard.id,
          title: crisisCard.title,
          score: 1000,
          reasons: ["危机模式安全收线/边界首选"],
        },
      },
    ];
  }

  const channels = buildChannels(input, hints?.stage1SummaryText);
  const primaryActionSet = new Set<SingleActionTag>(hints?.primaryActions || []);
  const scored: Array<{ module: GenerationKnowledgeModule; trace: RoutedModuleTrace }> = [];

  for (const mod of GENERATION_MODULES) {
    if (mod.alwaysInclude || mod.multiOptionOnly) continue;
    if (!mod.modes.includes(input.mode)) continue;

    const stageScore = mod.stageWeights[input.stage] ?? 0;
    const sig = scoreSignalRules(mod.signals, channels, 12);

    let linkScore = 0;
    const linkReasons: string[] = [];
    if (mod.linkedAnalysisIds) {
      for (const id of mod.linkedAnalysisIds) {
        if (selectedAnalysisIds.has(id)) {
          linkScore += 3;
          linkReasons.push(`联动(${id}:+3.0)`);
        }
      }
      linkScore = Math.min(linkScore, 6);
    }

    let actionScore = 0;
    const actionReasons: string[] = [];
    if (primaryActionSet.size > 0) {
      const matched = mod.actionTags.find((tag) => primaryActionSet.has(tag));
      if (matched) {
        actionScore = 4;
        actionReasons.push(`主动作(${matched}:+4.0)`);
      }
    }

    const total = stageScore + sig.score + linkScore + actionScore;
    if (total < 3.0) continue;

    scored.push({
      module: mod,
      trace: {
        id: mod.id,
        title: mod.title,
        score: Number(total.toFixed(2)),
        reasons: [
          ...(stageScore !== 0 ? [`阶段(${input.stage}:${stageScore >= 0 ? "+" : ""}${stageScore})`] : []),
          ...sig.reasons,
          ...linkReasons,
          ...actionReasons,
        ],
      },
    });
  }

  scored.sort((a, b) => {
    if (b.trace.score !== a.trace.score) return b.trace.score - a.trace.score;
    return b.module.priority - a.module.priority;
  });

  return scored.slice(0, 1);
}

function buildKnowledgeMetadata(
  safety: SafetyAssessment,
  analysisModules: readonly AnalysisKnowledgeModule[],
  generationModules: readonly GenerationKnowledgeModule[]
) {
  const analysisIds = analysisModules.map((m) => m.id);
  const generationIds = generationModules.map((m) => m.id);
  const knowledgeIds = Array.from(new Set([...analysisIds, ...generationIds]));
  const knowledgeLabels = Array.from(
    new Set([
      ...analysisModules.map((m) => m.title),
      ...generationModules.map((m) => m.title),
    ])
  );
  return {
    knowledgeIds,
    knowledgeLabels,
    knowledgeRefs: {
      kernelVersion: KERNEL_VERSION,
      analysisIds,
      generationIds,
      safetyLevel: safety.level,
      ...(safety.categories.length > 0
        ? { safetyCategories: [...safety.categories] }
        : {}),
    },
  };
}

function pickGenerationModulesForSingleCall(
  input: KnowledgeRouteInput,
  selectedAnalysisIds: ReadonlySet<string>,
  safety: SafetyAssessment,
  analysisFormattedLen: number
): {
  modules: GenerationKnowledgeModule[];
  traces: RoutedModuleTrace[];
  formattedBlock: string;
} {
  const scenario = scoreScenarioGenerationCards(input, selectedAnalysisIds, safety);
  const coreCard = GENERATION_MODULES.find((m) => m.alwaysInclude) ?? null;
  const maxGenChars = Math.min(
    SINGLE_CALL_GENERATION_MAX_CHARS,
    Math.max(0, SINGLE_CALL_COMBINED_MAX_CHARS - analysisFormattedLen)
  );

  const ordered: Array<{
    module: GenerationKnowledgeModule;
    trace: RoutedModuleTrace;
  }> = [
    ...scenario,
    ...(coreCard && scenario.every((c) => c.module.id !== coreCard.id)
      ? [
          {
            module: coreCard,
            trace: {
              id: coreCard.id,
              title: coreCard.title,
              score: 0,
              reasons: ["默认兜底总纲"],
            },
          },
        ]
      : []),
  ];

  for (const cand of ordered) {
    const formatted = formatGenerationBlock([cand.module], safety);
    if (formatted.length <= maxGenChars) {
      return {
        modules: [cand.module],
        traces: [cand.trace],
        formattedBlock: formatted,
      };
    }
  }

  return {
    modules: [],
    traces: [],
    formattedBlock: formatGenerationBlock([], safety),
  };
}

function pickGenerationModulesForCoachStage2(
  input: KnowledgeRouteInput,
  selectedAnalysisIds: ReadonlySet<string>,
  safety: SafetyAssessment,
  hints?: Stage2GenerationHints
): {
  modules: GenerationKnowledgeModule[];
  traces: RoutedModuleTrace[];
  formattedBlock: string;
} {
  const coreCard = GENERATION_MODULES.find((m) => m.alwaysInclude) ?? null;
  const scenario = scoreScenarioGenerationCards(
    input,
    selectedAnalysisIds,
    safety,
    hints
  );
  const threeToneCard =
    !safety.forceSafetyMode && (hints?.rawOptionsCount ?? 3) >= 2
      ? GENERATION_MODULES.find((m) => m.multiOptionOnly) ?? null
      : null;

  const candidates: Array<{
    module: GenerationKnowledgeModule;
    trace: RoutedModuleTrace;
  }> = [];

  if (coreCard) {
    candidates.push({
      module: coreCard,
      trace: {
        id: coreCard.id,
        title: coreCard.title,
        score: 100,
        reasons: ["常驻表达总纲"],
      },
    });
  }

  candidates.push(...scenario);

  if (threeToneCard) {
    candidates.push({
      module: threeToneCard,
      trace: {
        id: threeToneCard.id,
        title: threeToneCard.title,
        score: 50,
        reasons: ["多档策略差异纪律"],
      },
    });
  }

  const selected: Array<{
    module: GenerationKnowledgeModule;
    trace: RoutedModuleTrace;
  }> = [];
  for (const item of candidates) {
    if (selected.length >= STAGE2_MAX_CARDS) break;
    const trial = [...selected.map((s) => s.module), item.module];
    if (formatGenerationBlock(trial, safety).length <= STAGE2_MAX_CHARS) {
      selected.push(item);
    }
  }

  const modules = selected.map((s) => s.module);
  return {
    modules,
    traces: selected.map((s) => s.trace),
    formattedBlock: formatGenerationBlock(modules, safety),
  };
}

export function routeKnowledge(input: KnowledgeRouteInput): RoutedKnowledgeBundle {
  const safety = assessSafetyRisk(input);
  const analysisPicked = pickAnalysisModules(input, safety);
  const formattedAnalysisBlock = formatAnalysisBlock(
    analysisPicked.modules,
    safety
  );
  const selectedAnalysisIds = new Set(analysisPicked.modules.map((m) => m.id));

  const genPicked =
    input.mode === "coach"
      ? pickGenerationModulesForCoachStage2(input, selectedAnalysisIds, safety)
      : pickGenerationModulesForSingleCall(
          input,
          selectedAnalysisIds,
          safety,
          formattedAnalysisBlock.length
        );

  const meta = buildKnowledgeMetadata(
    safety,
    analysisPicked.modules,
    genPicked.modules
  );

  return {
    kernelVersion: KERNEL_VERSION,
    safety,
    analysisModules: analysisPicked.modules,
    generationModules: genPicked.modules,
    analysisTrace: analysisPicked.traces,
    generationTrace: genPicked.traces,
    formattedAnalysisBlock,
    formattedGenerationBlock: genPicked.formattedBlock,
    knowledgeIds: meta.knowledgeIds,
    knowledgeLabels: meta.knowledgeLabels,
    knowledgeRefs: meta.knowledgeRefs,
    charStats: {
      analysisTotalChars: formattedAnalysisBlock.length,
      generationTotalChars: genPicked.formattedBlock.length,
    },
  };
}

/**
 * Coach Stage 2 二次路由：
 * 吸收 Stage 1 产出的意图摘要、primaryActions 与 safetyNotice.level，
 * 重新挑选最匹配的表达纪律卡并遵守 1,050 字硬预算。
 */
export function refineGenerationRoute(
  bundle: RoutedKnowledgeBundle,
  input: KnowledgeRouteInput,
  hints: Stage2GenerationHints
): RoutedKnowledgeBundle {
  const effectiveSafety: SafetyAssessment =
    hints.stage1SafetyLevel === "crisis" && !bundle.safety.forceSafetyMode
      ? {
          ...bundle.safety,
          level: "crisis",
          forceSafetyMode: true,
        }
      : bundle.safety;

  const selectedAnalysisIds = new Set(bundle.analysisModules.map((m) => m.id));
  const genPicked = pickGenerationModulesForCoachStage2(
    input,
    selectedAnalysisIds,
    effectiveSafety,
    hints
  );

  const meta = buildKnowledgeMetadata(
    effectiveSafety,
    bundle.analysisModules,
    genPicked.modules
  );

  return {
    ...bundle,
    safety: effectiveSafety,
    generationModules: genPicked.modules,
    generationTrace: genPicked.traces,
    formattedGenerationBlock: genPicked.formattedBlock,
    knowledgeIds: meta.knowledgeIds,
    knowledgeLabels: meta.knowledgeLabels,
    knowledgeRefs: meta.knowledgeRefs,
    charStats: {
      analysisTotalChars: bundle.formattedAnalysisBlock.length,
      generationTotalChars: genPicked.formattedBlock.length,
    },
  };
}
