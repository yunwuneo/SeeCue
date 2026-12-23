import { z } from "zod";

export const SelfProfileDistillSchema = z.object({
  surfaceStyle: z.object({
    sentenceLength: z.string(),
    punctuationHabit: z.string(),
    catchphrases: z.array(z.string()).default([]),
    emojiHabit: z.string(),
    chunkingHabit: z.string(),
  }),
  corePersona: z.object({
    humorStyle: z.string(),
    expressionBoundary: z.string(),
    socialVibe: z.string(),
  }),
  antiPatterns: z.array(z.string()).default([]),
  suggestedSamples: z
    .array(
      z.object({
        scenarioTag: z.string(),
        contextPrompt: z.string(),
        myActualReply: z.string(),
        whyItWorks: z.string(),
      })
    )
    .default([]),
});

export const TraitCategoryEnum = z.enum([
  "interest",
  "aesthetic",
  "personality",
  "comm_style",
  "boundary",
  "background",
]);

export const ConfidenceEnum = z.enum(["low", "medium", "high"]);

export const ColdStartProfileSchema = z.object({
  traits: z.array(
    z.object({
      category: TraitCategoryEnum,
      traitKey: z.string(),
      traitValue: z.string(),
      evidenceSnippet: z.string(),
      sourceSection: z
        .enum(["profile", "posts", "recommends", "likes", "favorites", "mixed", "manual"])
        .optional(),
      itemIds: z.array(z.string()).max(6).optional(),
    })
  ),
  personaCautionNote: z.string(),
  suggestedIcebreakers: z.array(
    z.object({
      angle: z.string(),
      openerIdea: z.string(),
      whyLowRisk: z.string(),
    })
  ),
});

export const ChatParseSchema = z.object({
  inferredTitle: z.string(),
  messages: z.array(
    z.object({
      sender: z.enum(["self", "target", "system"]),
      msgType: z.enum(["text", "sticker", "image_desc", "quote"]).default("text"),
      content: z.string(),
      quotedContent: z.string().nullable().optional(),
      sentAtLabel: z.string().nullable().optional(),
    })
  ),
});

export const SessionExtractionSchema = z.object({
  title: z.string(),
  summary: z.string(),
  moodArc: z.string(),
  facts: z
    .array(
      z.object({
        category: z.enum(["preference", "event", "schedule", "person", "taboo"]),
        factText: z.string(),
        importance: z.number().int().min(1).max(5).default(3),
      })
    )
    .default([]),
  lessons: z
    .array(
      z.object({
        polarity: z.enum(["positive", "negative"]),
        scenarioTag: z.string(),
        triggerAction: z.string(),
        targetReaction: z.string(),
        actionableRule: z.string(),
      })
    )
    .default([]),
  traitProposals: z
    .array(
      z.object({
        action: z.enum(["add", "verify", "override", "contradict"]),
        targetTraitId: z.string().nullable().optional(),
        category: TraitCategoryEnum,
        traitKey: z.string(),
        traitValue: z.string(),
        confidence: ConfidenceEnum,
        reasoning: z.string(),
        evidenceSnippet: z.string().optional(),
      })
    )
    .default([]),
});

export const SingleActionTagEnum = z.enum([
  "receive",
  "deescalate",
  "tease",
  "nudge",
  "invite",
  "clarify",
  "close",
]);

const optionalTrimmedString = z.preprocess((val) => {
  if (val === null || val === undefined) return undefined;
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}, z.string().optional());

const softStringList = (maxLen: number) =>
  z
    .array(z.string())
    .nullish()
    .transform((arr) => (arr ?? []).slice(0, maxLen));

export const SafetyNoticeSchema = z.object({
  level: z.enum(["caution", "crisis"]),
  categories: softStringList(4),
  summary: z.string(),
  immediateActions: softStringList(4),
  helpResources: softStringList(3),
});

export const OptionalSafetyNoticeSchema = z.preprocess((val) => {
  if (
    val === null ||
    val === undefined ||
    typeof val !== "object" ||
    Array.isArray(val)
  ) {
    return undefined;
  }
  const obj = val as Record<string, unknown>;
  if (Object.keys(obj).length === 0) return undefined;
  if (obj.level === "none" || obj.level === null || obj.level === undefined) {
    return undefined;
  }
  const summary = typeof obj.summary === "string" ? obj.summary.trim() : "";
  const actions = Array.isArray(obj.immediateActions)
    ? obj.immediateActions.filter(
        (x) => typeof x === "string" && x.trim().length > 0
      )
    : [];
  const help = Array.isArray(obj.helpResources)
    ? obj.helpResources.filter(
        (x) => typeof x === "string" && x.trim().length > 0
      )
    : [];
  if (!summary && actions.length === 0 && help.length === 0) {
    return undefined;
  }
  return {
    ...obj,
    summary,
  };
}, SafetyNoticeSchema.optional());

export const EvidenceSummarySchema = z.object({
  observedFacts: softStringList(4),
  inferences: softStringList(3),
  unknowns: softStringList(3),
});

export const OptionalEvidenceSummarySchema = z.preprocess((val) => {
  if (
    val === null ||
    val === undefined ||
    typeof val !== "object" ||
    Array.isArray(val)
  ) {
    return undefined;
  }
  const obj = val as Record<string, unknown>;
  if (Object.keys(obj).length === 0) return undefined;
  return obj;
}, EvidenceSummarySchema.optional());

export const FollowUpBranchesSchema = z.object({
  positive: optionalTrimmedString,
  ambiguous: optionalTrimmedString,
  rejectOrCool: optionalTrimmedString,
});

const OptionalFollowUpBranchesSchema = z.preprocess((val) => {
  if (
    val === null ||
    val === undefined ||
    typeof val !== "object" ||
    Array.isArray(val)
  ) {
    return undefined;
  }
  const obj = val as Record<string, unknown>;
  const hasAny = ["positive", "ambiguous", "rejectOrCool"].some(
    (k) => typeof obj[k] === "string" && (obj[k] as string).trim().length > 0
  );
  if (!hasAny) return undefined;
  return obj;
}, FollowUpBranchesSchema.optional());

// Stage 1: Strategy Brain (Pure reasoning, no persona style interference)
export const CoachStrategyStageSchema = z.object({
  situationAnalysis: z.object({
    surfaceMeaning: z.string(),
    subtext: z.string(),
    emotionalTemperature: z.string(),
    confidenceCaveat: z.string(),
    emotionAnchor: optionalTrimmedString,
    evidenceSummary: OptionalEvidenceSummarySchema,
  }),
  antiPitfallAlerts: z.array(z.string()).default([]),
  rawOptions: z.array(
    z.object({
      riskLevel: z.enum(["conservative", "balanced", "bold"]),
      riskLabel: z.string(),
      strategyName: z.string(),
      strategicIntent: z.string(),
      keyPointsToConvey: z.string(),
      pitfallCheck: z.string(),
      primaryAction: z.preprocess((val) => {
        if (typeof val !== "string") return undefined;
        const normalized = val.trim().toLowerCase();
        return !normalized || normalized === "none" ? undefined : normalized;
      }, SingleActionTagEnum.optional()),
      followUpBranches: OptionalFollowUpBranchesSchema,
    })
  ),
  observationWindow: optionalTrimmedString,
  safetyNotice: OptionalSafetyNoticeSchema,
});

// Stage 2: Persona Stylizer (Translate strategy intent into user's authentic voice)
export const CoachStylizeStageSchema = z.object({
  stylizedOptions: z.array(
    z.object({
      riskLevel: z.enum(["conservative", "balanced", "bold"]),
      messages: z.array(z.string()).min(1),
      toneNotes: z.string(),
    })
  ),
});

export const SandboxOutputSchema = z.object({
  mode: z.literal("sandbox").default("sandbox"),
  draftDiagnosis: z.object({
    overallRisk: z.enum(["low", "medium", "high"]),
    oocCheck: z.string(),
    strengths: z.array(z.string()).default([]),
    risks: z.array(z.string()).default([]),
    boundaryCheck: optionalTrimmedString,
  }),
  branches: z.array(
    z.object({
      moodBaseline: z.enum(["high_interest", "neutral", "guarded_or_sensitive"]),
      moodLabel: z.string(),
      probability: z.string(),
      likelyReplies: z.array(z.string()).min(1),
      innerThought: z.string(),
      riskWarning: z.string(),
      followUpTip: z.string(),
    })
  ),
  saferRewrite: z.array(z.string()).optional(),
  evidenceSummary: OptionalEvidenceSummarySchema,
  safetyNotice: OptionalSafetyNoticeSchema,
});

export const PostmortemSuggestedLessonSchema = z.object({
  polarity: z.enum(["positive", "negative"]),
  scenarioTag: z.string().trim().min(1),
  triggerAction: z.string().trim().min(1),
  targetReaction: z.string().trim().min(1),
  actionableRule: z.string().trim().min(1),
});

export const PostmortemOutputSchema = z.object({
  mode: z.literal("postmortem").default("postmortem"),
  overallVerdict: z.string(),
  moodTrajectory: z.string(),
  turningPoints: z.array(
    z.object({
      quote: z.string(),
      speaker: z.enum(["self", "target"]),
      impact: z.enum(["positive", "negative", "missed_opportunity"]),
      analysis: z.string(),
      betterAlternative: z.array(z.string()).optional(),
    })
  ),
  extractedTakeaways: z.array(z.string()).default([]),
  suggestedLessons: z.array(PostmortemSuggestedLessonSchema).max(6).default([]),
  nextStepAdvice: z.string(),
  emotionAnchor: optionalTrimmedString,
  evidenceSummary: OptionalEvidenceSummarySchema,
  observationWindow: optionalTrimmedString,
  safetyNotice: OptionalSafetyNoticeSchema,
});

// ==========================================
// Social Media Visual Insight & Self Fusion
// ==========================================

export const SocialItemVisualInsightSchema = z.object({
  visualSummary: z.string(),
  sceneAndSetting: z.string(),
  subjectPresentation: z.string().optional(),
  aestheticAndVibe: z.array(z.string()).max(5).default([]),
  lifestyleClues: z.array(z.string()).max(5).default([]),
  textInImage: z.string().optional(),
  personaRelevance: z.enum(["high", "medium", "low"]).default("medium"),
});

export const SelfSocialFusionFieldEnum = z.enum([
  "lifeProfile.interests",
  "lifeProfile.lifestyle",
  "lifeProfile.appearanceAndStyle",
  "lifeProfile.publicExpressionStyle",
  "lifeProfile.publicImpression",
  "lifeProfile.valueHighlights",
  "lifeProfile.selfBioSummary",
  "corePersona.humorStyle",
  "corePersona.expressionBoundary",
  "corePersona.socialVibe",
  "antiPatterns",
]);

export const SelfSocialDistillSchema = z.object({
  personaSummaryNote: z.string(),
  mergedLifeProfile: z.object({
    interests: z.array(z.string()).max(12).default([]),
    lifestyle: z.string().default(""),
    appearanceAndStyle: z.string().default(""),
    publicExpressionStyle: z.string().default(""),
    publicImpression: z.string().default(""),
    valueHighlights: z.array(z.string()).max(8).default([]),
    selfBioSummary: z.string().default(""),
  }),
  suggestions: z
    .array(
      z.object({
        field: SelfSocialFusionFieldEnum,
        label: z.string(),
        changeType: z.enum(["add", "supplement", "conflict"]),
        confidence: z.enum(["high", "medium", "low"]),
        suggestedValue: z.union([z.string(), z.array(z.string())]),
        reason: z.string(),
        usedVisualDeepDive: z.boolean().default(false),
        evidenceItemIds: z.array(z.string()).max(4).default([]),
        evidenceQuotes: z.array(z.string()).max(3).default([]),
      })
    )
    .max(20)
    .default([]),
});
