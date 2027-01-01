import { z } from "zod";
import { SIMULATE_LIMITS } from "@/lib/simulation-utils";

export const RelationshipStageEnum = z.enum([
  "initial",
  "warming",
  "flirting",
  "cooling",
  "dating",
  "work",
  "friend",
]);

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const IMAGE_DATA_URL_RE =
  /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/;

export const BASE64_IMAGE_DATA_URL_DETECT_RE =
  /data:image\/[a-zA-Z0-9.+-]+;base64,/i;

function estimateBase64Bytes(base64Payload: string): number {
  const len = base64Payload.length;
  let padding = 0;
  if (base64Payload.endsWith("==")) padding = 2;
  else if (base64Payload.endsWith("=")) padding = 1;
  return Math.floor((len * 3) / 4) - padding;
}

export const ImageDataUrlSchema = z
  .string()
  .min(1, "图片数据不能为空")
  .superRefine((value, ctx) => {
    const match = IMAGE_DATA_URL_RE.exec(value);
    if (!match || !match[1]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "仅支持 jpeg / jpg / png / webp / gif 格式的 base64 图片",
      });
      return;
    }
    if (estimateBase64Bytes(match[1]) > MAX_IMAGE_BYTES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "单张图片大小不能超过 6MB",
      });
    }
  });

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
  unsentDraft: z.string().nullable().optional(),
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

// Stage 1: Strategy Brain (Pure reasoning, no persona style interference)
export const CoachStrategyStageSchema = z.object({
  situationAnalysis: z.object({
    surfaceMeaning: z.string(),
    subtext: z.string(),
    emotionalTemperature: z.string(),
    confidenceCaveat: z.string(),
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
    })
  ),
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

export const ArchiveBatchDigestSchema = z.object({
  periodLabel: z.string().max(120),
  recurringThemes: z.array(z.string().max(100)).max(6).default([]),
  interestSignals: z.array(z.string().max(160)).max(6).default([]),
  aestheticAndTone: z.string().max(320),
  notableChangesOrContrast: z.string().max(320),
  representativeEvidence: z
    .array(
      z.object({
        itemId: z.string().max(120),
        quote: z.string().max(200),
      })
    )
    .max(4)
    .default([]),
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

// ==========================================
// Quick Cue (Instant Ear-Piece Mode)
// ==========================================

export const CoachRefinementMetaSchema = z.object({
  rootSimulationId: z.string().trim().min(1).max(80),
  parentSimulationId: z.string().trim().min(1).max(80),
  instruction: z.string().trim().min(1).max(SIMULATE_LIMITS.refinementInstruction),
  version: z.number().int().min(2).max(SIMULATE_LIMITS.maxRefinementVersion),
});

export const CoachStrategyOptionSchema = z.object({
  riskLevel: z.enum(["conservative", "balanced", "bold"]),
  riskLabel: z.string(),
  strategyName: z.string(),
  strategicIntent: z.string(),
  pitfallCheck: z.string(),
  messages: z.array(z.string()).min(1),
  toneNotes: z.string(),
});

export const CoachOutputSchema = z.object({
  mode: z.literal("coach").default("coach"),
  situationAnalysis: z.object({
    surfaceMeaning: z.string(),
    subtext: z.string(),
    emotionalTemperature: z.string(),
    confidenceCaveat: z.string(),
  }),
  antiPitfallAlerts: z.array(z.string()).default([]),
  options: z.array(CoachStrategyOptionSchema).min(1),
  refinementSummary: z.string().trim().min(1).max(240).optional(),
  refinement: CoachRefinementMetaSchema.optional(),
});

export const CoachRefineLlmOutputSchema = z.object({
  refinementSummary: z.string().trim().min(1).max(240),
  antiPitfallAlerts: z.array(z.string()).default([]),
  options: z.array(CoachStrategyOptionSchema).min(1).max(3),
});

export const QuickCueRefinementTurnSchema = z.object({
  version: z.number().int().min(1).max(SIMULATE_LIMITS.maxRefinementVersion),
  instruction: z.string().trim().min(1).max(SIMULATE_LIMITS.refinementInstruction),
  summary: z.string().trim().max(240).optional(),
});

export const SimulateRefinementRequestSchema = z.object({
  parentSimulationId: z.string().trim().min(1, "缺少要微调的记录 ID").max(80),
  instruction: z
    .string()
    .trim()
    .min(1, "请先写一句想怎么改")
    .max(SIMULATE_LIMITS.refinementInstruction, "微调要求最多 500 字"),
});

export const SimulateRequestSchema = z.object({
  contactId: z.string().trim().min(1),
  mode: z.enum(["coach", "sandbox", "postmortem"]),
  userGoal: z.string().max(SIMULATE_LIMITS.userGoal).optional(),
  inputContext: z.string().max(SIMULATE_LIMITS.inputContext).default(""),
  draftMessage: z.string().max(SIMULATE_LIMITS.draftMessage).optional(),
  stageOverride: RelationshipStageEnum.optional(),
  imageDataUrls: z.array(z.string().min(1)).max(4).optional(),
  refinement: SimulateRefinementRequestSchema.optional(),
});

export const CoachHandoffDraftSchema = z
  .object({
    source: z.enum(["contact_coach", "quick_cue_coach"]),
    contactId: z.string().trim().min(1).max(80).optional(),
    contactNickname: z.string().trim().max(80).optional(),
    simulationId: z.string().trim().min(1).max(80).optional(),
    stageSnapshot: RelationshipStageEnum,
    inputContext: z
      .string()
      .max(16_000)
      .refine(
        (val) => !BASE64_IMAGE_DATA_URL_DETECT_RE.test(val),
        "inputContext 不能包含 base64 图片数据"
      ),
    userGoal: z.string().max(SIMULATE_LIMITS.userGoal).nullable().optional(),
    versionNumber: z
      .number()
      .int()
      .min(1)
      .max(SIMULATE_LIMITS.maxRefinementVersion)
      .optional(),
    refinementInstruction: z
      .string()
      .max(SIMULATE_LIMITS.refinementInstruction)
      .nullable()
      .optional(),
    output: CoachOutputSchema,
  })
  .superRefine((data, ctx) => {
    const serialized = JSON.stringify(data.output);
    if (new TextEncoder().encode(serialized).length > 32_768) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["output"],
        message: "带入的回复结果体积超出上限（32KB）",
      });
    }
    if (BASE64_IMAGE_DATA_URL_DETECT_RE.test(serialized)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["output"],
        message: "带入的回复结果不能包含 base64 图片数据",
      });
    }
    if (data.source === "contact_coach" && !data.simulationId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["simulationId"],
        message: "联系人「帮我回」带入必须包含 simulationId",
      });
    }
    if (data.source === "quick_cue_coach" && data.inputContext.length > 4000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["inputContext"],
        message: "召唤军师带入的原文不能超过 4000 字",
      });
    }
  });

export const QuickCueRequestSchema = z
  .object({
    mode: z.enum(["coach", "sandbox", "postmortem"]).default("coach"),
    inputContext: z.string().max(SIMULATE_LIMITS.inputContext).default(""),
    parsedTranscript: z.string().max(SIMULATE_LIMITS.inputContext).optional(),
    draftMessage: z.string().max(SIMULATE_LIMITS.draftMessage).optional(),
    userGoal: z.string().max(SIMULATE_LIMITS.userGoal).optional(),
    relationshipStage: RelationshipStageEnum.optional(),
    targetLabel: z.string().trim().max(40).optional(),
    imageDataUrls: z.array(ImageDataUrlSchema).max(4).optional(),
    refinement: z
      .object({
        instruction: z
          .string()
          .trim()
          .min(1, "请先写一句想怎么改")
          .max(SIMULATE_LIMITS.refinementInstruction, "微调要求最多 500 字"),
        previousOutput: CoachOutputSchema,
        priorTurns: z
          .array(QuickCueRefinementTurnSchema)
          .max(SIMULATE_LIMITS.maxQuickCueHistoryTurns)
          .optional(),
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    const hasDraft = Boolean(data.draftMessage?.trim());
    const hasInputContext = Boolean(data.inputContext.trim());
    const hasParsedTranscript = Boolean(data.parsedTranscript?.trim());
    const hasAnyContext = hasInputContext || hasParsedTranscript;
    const hasImages = Boolean(data.imageDataUrls && data.imageDataUrls.length > 0);
    const isRefine = Boolean(data.refinement);

    if (isRefine) {
      if (data.mode !== "coach") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["refinement"],
          message: "仅帮我回模式支持原地微调",
        });
      }
      if (hasDraft) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["draftMessage"],
          message: "微调请求不能同时携带 draftMessage",
        });
      }
      if (hasImages) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["imageDataUrls"],
          message: "微调请求不支持重新附带截图",
        });
      }
      if (!hasAnyContext) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["inputContext"],
          message: "微调请求需要保留原始对话上下文",
        });
      }
      const prevSerialized = JSON.stringify(data.refinement!.previousOutput);
      if (new TextEncoder().encode(prevSerialized).length > 32_768) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["refinement", "previousOutput"],
          message: "上一版回复结果体积超出上限（32KB）",
        });
      }
      if (BASE64_IMAGE_DATA_URL_DETECT_RE.test(prevSerialized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["refinement", "previousOutput"],
          message: "上一版回复结果不能包含 base64 图片数据",
        });
      }
      const maxPriorVersion = (data.refinement!.priorTurns ?? []).reduce(
        (max, turn) => Math.max(max, turn.version),
        data.refinement!.previousOutput.refinement?.version ?? 1
      );
      if (maxPriorVersion >= SIMULATE_LIMITS.maxRefinementVersion) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["refinement", "priorTurns"],
          message: `本轮微调已达 ${SIMULATE_LIMITS.maxRefinementVersion} 版上限，可带去问问 SeeCue 继续深聊`,
        });
      }
      return;
    }

    if (data.mode !== "sandbox" && hasDraft) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["draftMessage"],
        message: "仅发前看看模式支持 draftMessage 字段",
      });
    }

    if (data.mode === "sandbox" && !hasDraft && !hasImages) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["draftMessage"],
        message: "请填写你打算发出去的草稿内容，或粘贴包含输入框草稿的聊天截图",
      });
    }

    if (data.mode === "coach" && !hasAnyContext && !hasImages) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["inputContext"],
        message: "请输入对方说的话或粘贴聊天截图",
      });
    }

    if (data.mode === "postmortem" && !hasAnyContext && !hasImages) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["inputContext"],
        message: "请粘贴需要复盘的聊天记录，或粘贴聊天截图",
      });
    }
  });

export const QuickCueRefinementChainItemSchema = z.object({
  localId: z.string().trim().min(1).max(80),
  parentLocalId: z.string().trim().min(1).max(80).nullable().optional(),
  version: z.number().int().min(1).max(SIMULATE_LIMITS.maxRefinementVersion),
  instruction: z
    .string()
    .trim()
    .max(SIMULATE_LIMITS.refinementInstruction)
    .nullable()
    .optional(),
  outputJson: CoachOutputSchema,
  createdAt: z.number().int().positive().optional(),
});

export const SaveQuickCueRequestSchema = z
  .object({
    target: z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("existing"),
        contactId: z.string().trim().min(1, "请选择联系人"),
      }),
      z.object({
        kind: z.literal("new"),
        nickname: z.string().trim().min(1, "请填写对方昵称或代号").max(80),
        relationshipStage: RelationshipStageEnum.default("initial"),
        currentGoal: z.string().trim().max(SIMULATE_LIMITS.userGoal).optional(),
      }),
    ]),
    mode: z.enum(["coach", "sandbox", "postmortem"]),
    stageSnapshot: RelationshipStageEnum.nullable().optional(),
    userGoal: z.string().trim().max(SIMULATE_LIMITS.userGoal).nullable().optional(),
    inputContext: z
      .string()
      .trim()
      .min(1, "缺少对话上下文")
      .max(SIMULATE_LIMITS.inputContext + 4000)
      .refine(
        (val) => !BASE64_IMAGE_DATA_URL_DETECT_RE.test(val),
        "inputContext 不能包含 base64 图片数据"
      ),
    outputJson: z.discriminatedUnion("mode", [
      CoachOutputSchema,
      SandboxOutputSchema,
      PostmortemOutputSchema,
    ]),
    userFeedback: z
      .enum(["adopted", "ooc", "too_cringey", "worked", "backfired"])
      .nullable()
      .optional(),
    refinementChain: z
      .array(QuickCueRefinementChainItemSchema)
      .min(1)
      .max(SIMULATE_LIMITS.maxRefinementVersion)
      .optional(),
    activeLocalId: z.string().trim().min(1).max(80).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.outputJson.mode !== data.mode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["outputJson", "mode"],
        message: "outputJson.mode 必须与 mode 一致",
      });
    }
    const serialized = JSON.stringify(data.outputJson);
    if (new TextEncoder().encode(serialized).length > 65_536) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["outputJson"],
        message: "保存的推演结果体积超出上限（64KB）",
      });
    }
    if (BASE64_IMAGE_DATA_URL_DETECT_RE.test(serialized)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["outputJson"],
        message: "outputJson 不能包含 base64 图片数据",
      });
    }

    if (data.refinementChain) {
      if (data.mode !== "coach") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["refinementChain"],
          message: "仅帮我回模式支持保存多版微调记录",
        });
      }
      const seenIds = new Set<string>();
      const seenVersions = new Set<number>();
      const parentById = new Map<string, string | null>();
      for (let i = 0; i < data.refinementChain.length; i++) {
        const item = data.refinementChain[i]!;
        if (seenIds.has(item.localId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["refinementChain", i, "localId"],
            message: "版本链存在重复 localId",
          });
        }
        if (seenVersions.has(item.version)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["refinementChain", i, "version"],
            message: "版本链存在重复版本号",
          });
        }
        if (item.parentLocalId && item.parentLocalId === item.localId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["refinementChain", i, "parentLocalId"],
            message: "版本链不能存在自引用",
          });
        }
        seenIds.add(item.localId);
        seenVersions.add(item.version);
        parentById.set(item.localId, item.parentLocalId ?? null);
        const itemStr = JSON.stringify(item.outputJson);
        if (new TextEncoder().encode(itemStr).length > 32_768) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["refinementChain", i, "outputJson"],
            message: "单个版本结果体积超出上限（32KB）",
          });
        }
        if (BASE64_IMAGE_DATA_URL_DETECT_RE.test(itemStr)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["refinementChain", i, "outputJson"],
            message: "版本结果不能包含 base64 图片数据",
          });
        }
      }
      for (let i = 0; i < data.refinementChain.length; i++) {
        const item = data.refinementChain[i]!;
        if (!item.parentLocalId || item.parentLocalId === item.localId) continue;
        const visited = new Set<string>([item.localId]);
        let cursor: string | null | undefined = item.parentLocalId;
        while (cursor) {
          if (visited.has(cursor)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["refinementChain", i, "parentLocalId"],
              message: "版本链存在循环引用",
            });
            break;
          }
          visited.add(cursor);
          cursor = parentById.get(cursor) ?? null;
        }
      }
      if (data.activeLocalId && !seenIds.has(data.activeLocalId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["activeLocalId"],
          message: "activeLocalId 不在版本链中",
        });
      }
      const chainBytes = new TextEncoder().encode(
        JSON.stringify(data.refinementChain)
      ).length;
      if (chainBytes > 256_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["refinementChain"],
          message: "版本链总体积超出上限",
        });
      }
    }
  });
