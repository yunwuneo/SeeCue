import type {
  ContactTraitRecord,
  EpisodicLessonRecord,
  RelationshipStage,
  SafetyCategory,
  SafetyNotice,
  SafetyRiskLevel,
  SimulationKnowledgeRefs,
  SimulationMode,
  SingleActionTag,
} from "@/types/domain";

export type {
  SafetyCategory,
  SafetyNotice,
  SafetyRiskLevel,
  SimulationKnowledgeRefs,
  SingleActionTag,
};

export type KnowledgePhase = "analysis" | "generation";

export interface KnowledgeSignalRule {
  pattern: RegExp;
  weight: number;
  label: string;
}

export interface AnalysisKnowledgeModule {
  id: string; // /^kb-[a-z0-9-]+$/
  title: string;
  phase: "analysis";
  priority: number; // kb-safety-crisis-cn = 1000, regular cards 10..100
  modes: readonly SimulationMode[];
  stageWeights: Partial<Record<RelationshipStage, number>>; // -4 .. +3
  strongSignals: readonly KnowledgeSignalRule[]; // 4 .. 6
  weakSignals: readonly KnowledgeSignalRule[]; // 1.5 .. 2.5
  traitHints?: readonly RegExp[];
  requiredForCrisis?: boolean; // only kb-safety-crisis-cn = true
  suppressInCrisis?: boolean;
  sourceRefs: readonly string[]; // source traceability only, not injected into Prompt
  content: string; // hard cap <= 420 chars
}

export interface GenerationKnowledgeModule {
  id: string; // /^expr-[a-z0-9-]+$/
  title: string;
  phase: "generation";
  alwaysInclude?: boolean; // only expr-orchestrator-core = true
  multiOptionOnly?: boolean; // only expr-three-tone-branches = true
  priority: number;
  modes: readonly SimulationMode[];
  stageWeights: Partial<Record<RelationshipStage, number>>;
  actionTags: readonly SingleActionTag[];
  linkedAnalysisIds?: readonly string[];
  signals: readonly KnowledgeSignalRule[];
  suppressInCrisis?: boolean;
  allowInCrisis?: boolean;
  sourceRefs: readonly string[];
  content: string; // hard cap: core <= 380; three-tone <= 220; others <= 340
}

export type SafetySource = "query" | "draft" | "goal" | "recent" | "memory";

export interface SafetyHit {
  category: SafetyCategory;
  severity: "caution" | "crisis";
  matchedLabel: string;
  matchedText: string;
  source: SafetySource;
}

export interface SafetyAssessment {
  level: SafetyRiskLevel;
  categories: SafetyCategory[];
  hits: SafetyHit[];
  suppressedIdioms: string[];
  forceSafetyMode: boolean; // level === "crisis"
}

export interface KnowledgeRouteInput {
  mode: SimulationMode;
  stage: RelationshipStage;
  queryText: string;
  draftMessage?: string;
  userGoal?: string;
  traits?: readonly Pick<
    ContactTraitRecord,
    "category" | "traitKey" | "traitValue" | "status"
  >[];
  negativeLessons?: readonly Pick<
    EpisodicLessonRecord,
    "scenarioTag" | "triggerAction" | "targetReaction" | "actionableRule"
  >[];
  recentMessages?: readonly {
    sender: "self" | "target" | "system";
    content: string;
  }[];
}

export interface Stage2GenerationHints {
  stage1SummaryText: string;
  primaryActions?: readonly SingleActionTag[];
  stage1SafetyLevel?: SafetyRiskLevel;
  rawOptionsCount: number;
}

export interface RoutedModuleTrace {
  id: string;
  title: string;
  score: number;
  reasons: string[];
}

export interface RoutedKnowledgeBundle {
  kernelVersion: string;
  safety: SafetyAssessment;
  analysisModules: AnalysisKnowledgeModule[];
  generationModules: GenerationKnowledgeModule[];
  analysisTrace: RoutedModuleTrace[];
  generationTrace: RoutedModuleTrace[];
  formattedAnalysisBlock: string;
  formattedGenerationBlock: string;
  knowledgeIds: string[];
  knowledgeLabels: string[];
  knowledgeRefs: SimulationKnowledgeRefs;
  charStats: {
    analysisTotalChars: number;
    generationTotalChars: number;
  };
}
