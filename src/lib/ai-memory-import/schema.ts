/**
 * Protocol schema, limits, enum normalization, sanitization, and DTO types
 * for importing external AI memory (`seecue_ai_memory_v1`).
 * Zero `node:*` dependencies.
 */

import { z } from "zod";
import type {
  RelationshipStage,
  TraitCategory,
} from "@/types/domain";

export const AI_MEMORY_SCHEMA_VERSION = "seecue_ai_memory_v1" as const;

export const AI_MEMORY_LIMITS = {
  maxRawInputChars: 100_000,
  maxAiFallbackChars: 24_000,
  aiFallbackHeadChars: 18_000,
  aiFallbackTailChars: 6_000,
  sourceAiMaxLen: 60,
  scalarMaxLen: 200,
  catchphrasesMaxItems: 20,
  catchphraseMaxLen: 40,
  antiPatternsMaxItems: 20,
  antiPatternMaxLen: 120,
  interestsMaxItems: 12,
  interestMaxLen: 60,
  valueHighlightsMaxItems: 8,
  valueHighlightMaxLen: 80,
  lifestyleMaxLen: 200,
  appearanceAndStyleMaxLen: 200,
  publicImpressionMaxLen: 200,
  publicExpressionStyleMaxLen: 160,
  selfBioSummaryMaxLen: 120,
  styleSamplesMaxItems: 30,
  sampleScenarioTagMaxLen: 40,
  sampleContextMaxLen: 500,
  sampleReplyMaxLen: 500,
  sampleWhyMaxLen: 200,
  contactsMaxItems: 30,
  nicknameMaxLen: 60,
  currentGoalMaxLen: 300,
  summaryNoteMaxLen: 500,
  traitsMaxItems: 30,
  traitKeyMaxLen: 60,
  traitValueMaxLen: 240,
  traitEvidenceMaxLen: 200,
  traitEvidenceSnippetMaxLen: 240,
  factsMaxItems: 50,
  factTextMaxLen: 500,
  lessonsMaxItems: 20,
  lessonScenarioTagMaxLen: 40,
  lessonTriggerMaxLen: 300,
  lessonReactionMaxLen: 300,
  lessonRuleMaxLen: 400,
} as const;

export type MemoryFactCategory = "preference" | "event" | "schedule" | "person" | "taboo";
export type MemoryLessonPolarity = "positive" | "negative";

export type AIMemoryErrorCode =
  | "invalid_request"
  | "input_too_long"
  | "empty_memory_content"
  | "ai_fallback_requires_key"
  | "ai_fallback_failed"
  | "target_contact_not_found"
  | "nothing_selected"
  | "invalid_payload";

export class AIMemoryImportError extends Error {
  readonly statusCode: number;
  readonly code: AIMemoryErrorCode;

  constructor(statusCode: number, code: AIMemoryErrorCode, message: string) {
    super(message);
    this.name = "AIMemoryImportError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface AIMemorySurfaceStyle {
  sentenceLength: string;
  punctuationHabit: string;
  catchphrases: string[];
  emojiHabit: string;
  chunkingHabit: string;
}

export interface AIMemoryCorePersona {
  humorStyle: string;
  expressionBoundary: string;
  socialVibe: string;
}

export interface AIMemoryLifeProfile {
  interests: string[];
  lifestyle: string;
  appearanceAndStyle: string;
  publicExpressionStyle: string;
  publicImpression: string;
  valueHighlights: string[];
  selfBioSummary: string;
}

export interface AIMemoryStyleSample {
  scenarioTag: string;
  contextPrompt: string;
  myActualReply: string;
  whyItWorks: string;
}

export interface AIMemorySelfProfile {
  surfaceStyle: AIMemorySurfaceStyle;
  corePersona: AIMemoryCorePersona;
  antiPatterns: string[];
  lifeProfile: AIMemoryLifeProfile;
  styleSamples: AIMemoryStyleSample[];
}

export interface AIMemoryTrait {
  category: TraitCategory;
  traitKey: string;
  traitValue: string;
  evidence: string;
}

export interface AIMemoryFact {
  category: MemoryFactCategory;
  factText: string;
  importance: number;
}

export interface AIMemoryLesson {
  polarity: MemoryLessonPolarity;
  scenarioTag: string;
  triggerAction: string;
  targetReaction: string;
  actionableRule: string;
}

export interface AIMemoryContact {
  nickname: string;
  relationshipStage: RelationshipStage;
  currentGoal: string;
  summaryNote: string;
  traits: AIMemoryTrait[];
  memoryFacts: AIMemoryFact[];
  episodicLessons: AIMemoryLesson[];
}

export interface AIMemoryPayload {
  schema: typeof AI_MEMORY_SCHEMA_VERSION;
  sourceAi?: string;
  selfProfile: AIMemorySelfProfile;
  contacts: AIMemoryContact[];
}

export type AIMemoryParseSource = "direct_json" | "ai_fallback";

export interface AIMemoryContactMatch {
  index: number;
  nickname: string;
  exactMatchIds: string[];
  suggestedTarget:
    | { mode: "merge"; contactId: string }
    | { mode: "create" };
}

export interface AIMemoryExistingContactSummary {
  id: string;
  nickname: string;
  relationshipStage: RelationshipStage;
}

export interface AIMemorySelfAvailability {
  surfaceStyle: boolean;
  corePersona: boolean;
  antiPatterns: boolean;
  lifeProfile: boolean;
  styleSamples: boolean;
}

export interface AIMemoryParseResult {
  source: AIMemoryParseSource;
  truncated: boolean;
  warnings: string[];
  payload: AIMemoryPayload;
  selfAvailability: AIMemorySelfAvailability;
  contactMatches: AIMemoryContactMatch[];
  existingContacts: AIMemoryExistingContactSummary[];
}

export interface AIMemoryApplySelfSelection {
  surfaceStyle?: boolean;
  corePersona?: boolean;
  antiPatterns?: boolean;
  lifeProfile?: boolean;
  styleSamples?: boolean;
}

export interface AIMemoryApplyContactSelection {
  index: number;
  mode: "create" | "merge";
  targetContactId?: string;
}

export interface AIMemoryApplyRequest {
  payload: AIMemoryPayload;
  selfSelection: AIMemoryApplySelfSelection;
  contactSelections: AIMemoryApplyContactSelection[];
}

export interface AIMemoryApplyResult {
  selfUpdated: boolean;
  selfFieldsFilled: number;
  styleSamplesAdded: number;
  contactsCreated: number;
  contactsMerged: number;
  traitsAdded: number;
  factsAdded: number;
  lessonsAdded: number;
  duplicatesSkipped: number;
  affectedContactIds: string[];
}

// ==========================================
// Request Validation Schemas (for routes)
// ==========================================

export const AIMemoryParseRequestSchema = z.object({
  rawText: z.string().min(1, "请先粘贴回复内容"),
  allowAiFallback: z.boolean().optional(),
});

export const AIMemoryApplyRequestSchema = z.object({
  payload: z.unknown(),
  selfSelection: z
    .object({
      surfaceStyle: z.boolean().optional(),
      corePersona: z.boolean().optional(),
      antiPatterns: z.boolean().optional(),
      lifeProfile: z.boolean().optional(),
      styleSamples: z.boolean().optional(),
    })
    .default({}),
  contactSelections: z
    .array(
      z
        .object({
          index: z.number().int().min(0).max(AI_MEMORY_LIMITS.contactsMaxItems - 1),
          mode: z.enum(["create", "merge"]),
          targetContactId: z.string().min(1).max(120).optional(),
        })
        .superRefine((val, ctx) => {
          if (val.mode === "merge" && !val.targetContactId?.trim()) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: "合并模式需要指定目标联系人",
              path: ["targetContactId"],
            });
          }
        })
    )
    .max(AI_MEMORY_LIMITS.contactsMaxItems)
    .default([]),
});

// ==========================================
// Sanitization & Prototype Pollution Guards
// ==========================================

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// Match ASCII control chars except \n (0x0A)
const CONTROL_CHAR_REGEX = /[\u0000-\u0009\u000B-\u001F\u007F]/g;
const DATA_IMAGE_BASE64_REGEX = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=_-]+/gi;

export function stripUnsafeText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(DATA_IMAGE_BASE64_REGEX, "")
    .replace(CONTROL_CHAR_REGEX, "");
}

export function collapseForAiFallback(raw: string): { text: string; truncated: boolean } {
  const cleaned = stripUnsafeText(raw)
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (cleaned.length <= AI_MEMORY_LIMITS.maxAiFallbackChars) {
    return { text: cleaned, truncated: false };
  }

  const head = cleaned.slice(0, AI_MEMORY_LIMITS.aiFallbackHeadChars);
  const tail = cleaned.slice(-AI_MEMORY_LIMITS.aiFallbackTailChars);
  return {
    text: `${head}\n\n...(中间内容过长已略去)...\n\n${tail}`,
    truncated: true,
  };
}

export function assertNoPrototypePollution(
  value: unknown,
  seen = new WeakSet<object>(),
  depth = 0,
  maxDepth = 32
): void {
  if (!value || typeof value !== "object") return;
  if (depth > maxDepth) {
    throw new AIMemoryImportError(
      422,
      "invalid_payload",
      "内容嵌套层级过深，无法解析。请重新复制提示词让对方输出简洁资料。"
    );
  }
  if (seen.has(value)) return;
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoPrototypePollution(item, seen, depth + 1, maxDepth);
    }
    return;
  }

  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new AIMemoryImportError(
        422,
        "invalid_payload",
        "内容包含不安全的字段名，无法解析。请重新复制提示词让对方只输出纯文本资料。"
      );
    }
    assertNoPrototypePollution(
      (value as Record<string, unknown>)[key],
      seen,
      depth + 1,
      maxDepth
    );
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// ==========================================
// Normalization Helpers
// ==========================================

function cleanString(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  const stripped = stripUnsafeText(raw).trim();
  if (!stripped) return "";
  return stripped.length > maxLen ? stripped.slice(0, maxLen) : stripped;
}

function cleanStringList(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = cleanString(item, maxLen);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function normalizeCompareKey(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizeFactKey(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[。！!？?；;]+$/g, "")
    .toLowerCase();
}

// ==========================================
// Enum Mappers
// ==========================================

const RELATIONSHIP_STAGE_SET = new Set<RelationshipStage>([
  "initial",
  "warming",
  "flirting",
  "cooling",
  "dating",
  "work",
  "friend",
]);

const RELATIONSHIP_STAGE_ALIASES: Array<{ stage: RelationshipStage; keywords: string[] }> = [
  { stage: "dating", keywords: ["在一起了", "恋爱", "恋人", "情侣", "伴侣", "对象", "老婆", "老公", "亲密关系", "married", "partner", "spouse"] },
  { stage: "flirting", keywords: ["有点暧昧", "暧昧", "拉扯", "互有好感", "心动", "crush"] },
  { stage: "cooling", keywords: ["有点冷场", "冷场", "冷淡", "冷战", "疏远", "distant"] },
  { stage: "warming", keywords: ["聊得还行", "升温", "熟悉中", "破冰", "familiar"] },
  { stage: "work", keywords: ["工作往来", "同事", "领导", "上司", "客户", "职场", "工作", "合作伙伴", "colleague", "boss", "client", "business"] },
  { stage: "friend", keywords: ["普通朋友", "朋友", "好友", "闺蜜", "哥们", "同学", "家人", "亲友", "family", "buddy", "close_friend"] },
  { stage: "initial", keywords: ["刚认识", "初识", "新认识", "陌生", "new", "stranger"] },
];

export function mapRelationshipStage(raw: unknown): RelationshipStage {
  if (typeof raw !== "string") return "initial";
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return "initial";
  if (RELATIONSHIP_STAGE_SET.has(normalized as RelationshipStage)) {
    return normalized as RelationshipStage;
  }
  for (const entry of RELATIONSHIP_STAGE_ALIASES) {
    if (entry.keywords.some((kw) => normalized.includes(kw))) {
      return entry.stage;
    }
  }
  return "initial";
}

const TRAIT_CATEGORY_SET = new Set<TraitCategory>([
  "interest",
  "aesthetic",
  "personality",
  "comm_style",
  "boundary",
  "background",
]);

const TRAIT_CATEGORY_ALIASES: Array<{ category: TraitCategory; keywords: string[] }> = [
  { category: "comm_style", keywords: ["commstyle", "comm-style", "communication", "沟通", "聊天风格", "表达", "回复习惯", "沟通节奏"] },
  { category: "interest", keywords: ["兴趣", "爱好", "喜好", "hobby", "hobbies", "preference"] },
  { category: "aesthetic", keywords: ["审美", "风格", "氛围", "穿搭", "品位", "style"] },
  { category: "boundary", keywords: ["雷区", "边界", "禁忌", "底线", "taboo", "limit"] },
  { category: "background", keywords: ["背景", "职业", "学历", "生活", "经历", "家庭", "城市", "job", "bio"] },
  { category: "personality", keywords: ["性格", "气质", "底色", "脾气", "特质", "character"] },
];

export function mapTraitCategory(raw: unknown): TraitCategory {
  if (typeof raw !== "string") return "personality";
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return "personality";
  if (TRAIT_CATEGORY_SET.has(normalized as TraitCategory)) {
    return normalized as TraitCategory;
  }
  for (const entry of TRAIT_CATEGORY_ALIASES) {
    if (entry.keywords.some((kw) => normalized.includes(kw))) {
      return entry.category;
    }
  }
  return "personality";
}

const FACT_CATEGORY_SET = new Set<MemoryFactCategory>([
  "preference",
  "event",
  "schedule",
  "person",
  "taboo",
]);

const FACT_CATEGORY_ALIASES: Array<{ category: MemoryFactCategory; keywords: string[] }> = [
  { category: "preference", keywords: ["偏好", "喜好", "喜欢", "讨厌", "爱吃", "口味", "like"] },
  { category: "schedule", keywords: ["日程", "时间", "安排", "计划", "作息", "生日", "纪念日", "date", "plan", "time"] },
  { category: "person", keywords: ["人物", "关系", "家人", "朋友", "宠物", "同事", "who", "family"] },
  { category: "taboo", keywords: ["雷区", "禁忌", "忌讳", "过敏", "别提", "不要", "boundary", "avoid"] },
  { category: "event", keywords: ["事件", "经历", "小事", "回忆", "发生", "故事", "memory", "story"] },
];

export function mapFactCategory(raw: unknown): MemoryFactCategory {
  if (typeof raw !== "string") return "event";
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return "event";
  if (FACT_CATEGORY_SET.has(normalized as MemoryFactCategory)) {
    return normalized as MemoryFactCategory;
  }
  for (const entry of FACT_CATEGORY_ALIASES) {
    if (entry.keywords.some((kw) => normalized.includes(kw))) {
      return entry.category;
    }
  }
  return "event";
}

const NEGATIVE_POLARITY_HINT_REGEX = /(不要|避免|别|忌|踩雷|踩坑|避坑|反感|扣分|负面|反面|教训|negative|bad|avoid|pitfall|warning|雷)/i;

export function mapLessonPolarity(raw: unknown, ruleText: string): MemoryLessonPolarity {
  if (typeof raw === "string") {
    const normalized = raw.trim().toLowerCase();
    if (normalized === "positive" || normalized === "negative") {
      return normalized;
    }
    if (/(正面|有效|绿灯|加分|推荐|好|positive|good|worked)/i.test(normalized)) {
      return "positive";
    }
    if (NEGATIVE_POLARITY_HINT_REGEX.test(normalized) || normalized === "neg") {
      return "negative";
    }
  }
  return NEGATIVE_POLARITY_HINT_REGEX.test(ruleText) ? "negative" : "positive";
}

// ==========================================
// Canonical Payload Normalizer
// ==========================================

export function createEmptySelfProfile(): AIMemorySelfProfile {
  return {
    surfaceStyle: {
      sentenceLength: "",
      punctuationHabit: "",
      catchphrases: [],
      emojiHabit: "",
      chunkingHabit: "",
    },
    corePersona: {
      humorStyle: "",
      expressionBoundary: "",
      socialVibe: "",
    },
    antiPatterns: [],
    lifeProfile: {
      interests: [],
      lifestyle: "",
      appearanceAndStyle: "",
      publicExpressionStyle: "",
      publicImpression: "",
      valueHighlights: [],
      selfBioSummary: "",
    },
    styleSamples: [],
  };
}

export function looksLikeAIMemoryObject(raw: unknown): boolean {
  if (!isPlainObject(raw)) return false;
  const schemaVal = raw.schema ?? raw.schemaVersion ?? raw.version;
  if (typeof schemaVal === "string" && schemaVal.toLowerCase().includes("seecue_ai_memory")) {
    return true;
  }
  if (
    isPlainObject(raw.selfProfile) ||
    isPlainObject(raw.self_profile) ||
    Array.isArray(raw.contacts)
  ) {
    return true;
  }
  return false;
}

export function normalizeAIMemoryPayload(raw: unknown): {
  payload: AIMemoryPayload;
  warnings: string[];
} {
  if (!isPlainObject(raw)) {
    throw new AIMemoryImportError(
      422,
      "invalid_payload",
      "未能从内容中整理出有效的资料结构，请重试。"
    );
  }
  assertNoPrototypePollution(raw);

  const warnings: string[] = [];
  const sourceAi = cleanString(
    raw.sourceAi ?? raw.source_ai,
    AI_MEMORY_LIMITS.sourceAiMaxLen
  );

  // --- Self Profile ---
  const rawSelf = isPlainObject(raw.selfProfile)
    ? raw.selfProfile
    : isPlainObject(raw.self_profile)
      ? raw.self_profile
      : {};
  const rawSurface = isPlainObject(rawSelf.surfaceStyle)
    ? rawSelf.surfaceStyle
    : isPlainObject(rawSelf.surface_style)
      ? rawSelf.surface_style
      : {};
  const rawCore = isPlainObject(rawSelf.corePersona)
    ? rawSelf.corePersona
    : isPlainObject(rawSelf.core_persona)
      ? rawSelf.core_persona
      : {};
  const rawLife = isPlainObject(rawSelf.lifeProfile)
    ? rawSelf.lifeProfile
    : isPlainObject(rawSelf.life_profile)
      ? rawSelf.life_profile
      : {};

  const surfaceStyle: AIMemorySurfaceStyle = {
    sentenceLength: cleanString(
      rawSurface.sentenceLength ?? rawSurface.sentence_length,
      AI_MEMORY_LIMITS.scalarMaxLen
    ),
    punctuationHabit: cleanString(
      rawSurface.punctuationHabit ?? rawSurface.punctuation_habit,
      AI_MEMORY_LIMITS.scalarMaxLen
    ),
    catchphrases: cleanStringList(
      rawSurface.catchphrases,
      AI_MEMORY_LIMITS.catchphrasesMaxItems,
      AI_MEMORY_LIMITS.catchphraseMaxLen
    ),
    emojiHabit: cleanString(
      rawSurface.emojiHabit ?? rawSurface.emoji_habit,
      AI_MEMORY_LIMITS.scalarMaxLen
    ),
    chunkingHabit: cleanString(
      rawSurface.chunkingHabit ?? rawSurface.chunking_habit,
      AI_MEMORY_LIMITS.scalarMaxLen
    ),
  };

  const corePersona: AIMemoryCorePersona = {
    humorStyle: cleanString(
      rawCore.humorStyle ?? rawCore.humor_style,
      AI_MEMORY_LIMITS.scalarMaxLen
    ),
    expressionBoundary: cleanString(
      rawCore.expressionBoundary ?? rawCore.expression_boundary,
      AI_MEMORY_LIMITS.scalarMaxLen
    ),
    socialVibe: cleanString(
      rawCore.socialVibe ?? rawCore.social_vibe,
      AI_MEMORY_LIMITS.scalarMaxLen
    ),
  };

  const antiPatterns = cleanStringList(
    rawSelf.antiPatterns ?? rawSelf.anti_patterns,
    AI_MEMORY_LIMITS.antiPatternsMaxItems,
    AI_MEMORY_LIMITS.antiPatternMaxLen
  );

  const lifeProfile: AIMemoryLifeProfile = {
    interests: cleanStringList(
      rawLife.interests,
      AI_MEMORY_LIMITS.interestsMaxItems,
      AI_MEMORY_LIMITS.interestMaxLen
    ),
    lifestyle: cleanString(rawLife.lifestyle, AI_MEMORY_LIMITS.lifestyleMaxLen),
    appearanceAndStyle: cleanString(
      rawLife.appearanceAndStyle ?? rawLife.appearance_and_style,
      AI_MEMORY_LIMITS.appearanceAndStyleMaxLen
    ),
    publicExpressionStyle: cleanString(
      rawLife.publicExpressionStyle ?? rawLife.public_expression_style,
      AI_MEMORY_LIMITS.publicExpressionStyleMaxLen
    ),
    publicImpression: cleanString(
      rawLife.publicImpression ?? rawLife.public_impression,
      AI_MEMORY_LIMITS.publicImpressionMaxLen
    ),
    valueHighlights: cleanStringList(
      rawLife.valueHighlights ?? rawLife.value_highlights,
      AI_MEMORY_LIMITS.valueHighlightsMaxItems,
      AI_MEMORY_LIMITS.valueHighlightMaxLen
    ),
    selfBioSummary: cleanString(
      rawLife.selfBioSummary ?? rawLife.self_bio_summary,
      AI_MEMORY_LIMITS.selfBioSummaryMaxLen
    ),
  };

  // Aliases: style_samples / samples -> styleSamples
  const rawSamples = Array.isArray(rawSelf.styleSamples)
    ? rawSelf.styleSamples
    : Array.isArray(rawSelf.style_samples)
      ? rawSelf.style_samples
      : Array.isArray(rawSelf.samples)
        ? rawSelf.samples
        : [];
  const styleSamples: AIMemoryStyleSample[] = [];
  const sampleSeen = new Set<string>();
  for (const item of rawSamples) {
    if (!isPlainObject(item)) continue;
    const contextPrompt = cleanString(
      item.contextPrompt ?? item.context_prompt,
      AI_MEMORY_LIMITS.sampleContextMaxLen
    );
    const myActualReply = cleanString(
      item.myActualReply ?? item.my_actual_reply,
      AI_MEMORY_LIMITS.sampleReplyMaxLen
    );
    if (!contextPrompt || !myActualReply) continue;
    const key = `${normalizeCompareKey(contextPrompt)}::${normalizeCompareKey(myActualReply)}`;
    if (sampleSeen.has(key)) continue;
    sampleSeen.add(key);
    const scenarioTag =
      cleanString(
        item.scenarioTag ?? item.scenario_tag,
        AI_MEMORY_LIMITS.sampleScenarioTagMaxLen
      ) || "日常沟通";
    const whyItWorks = cleanString(
      item.whyItWorks ?? item.why_it_works,
      AI_MEMORY_LIMITS.sampleWhyMaxLen
    );
    styleSamples.push({
      scenarioTag,
      contextPrompt,
      myActualReply,
      whyItWorks,
    });
    if (styleSamples.length >= AI_MEMORY_LIMITS.styleSamplesMaxItems) {
      if (rawSamples.length > AI_MEMORY_LIMITS.styleSamplesMaxItems) {
        warnings.push(`示例语料超过 ${AI_MEMORY_LIMITS.styleSamplesMaxItems} 条，已保留前 ${AI_MEMORY_LIMITS.styleSamplesMaxItems} 条。`);
      }
      break;
    }
  }

  // --- Contacts ---
  const rawContacts = Array.isArray(raw.contacts) ? raw.contacts : [];
  if (rawContacts.length > AI_MEMORY_LIMITS.contactsMaxItems) {
    warnings.push(`联系人超过 ${AI_MEMORY_LIMITS.contactsMaxItems} 位，已保留前 ${AI_MEMORY_LIMITS.contactsMaxItems} 位。`);
  }

  const contacts: AIMemoryContact[] = [];
  for (const item of rawContacts) {
    if (!isPlainObject(item)) continue;
    // Alias: name -> nickname
    const nickname = cleanString(
      item.nickname ?? item.name,
      AI_MEMORY_LIMITS.nicknameMaxLen
    );
    if (!nickname) continue;

    const relationshipStage = mapRelationshipStage(
      item.relationshipStage ?? item.relationship_stage
    );
    const currentGoal = cleanString(
      item.currentGoal ?? item.current_goal,
      AI_MEMORY_LIMITS.currentGoalMaxLen
    );
    const summaryNote = cleanString(
      item.summaryNote ?? item.summary_note,
      AI_MEMORY_LIMITS.summaryNoteMaxLen
    );

    // Traits
    const rawTraits = Array.isArray(item.traits) ? item.traits : [];
    const traits: AIMemoryTrait[] = [];
    const traitSeen = new Set<string>();
    for (const tr of rawTraits) {
      if (!isPlainObject(tr)) continue;
      // Aliases: trait_key/key -> traitKey, trait_value/value -> traitValue, evidenceSnippet -> evidence
      const traitKey = cleanString(
        tr.traitKey ?? tr.trait_key ?? tr.key,
        AI_MEMORY_LIMITS.traitKeyMaxLen
      );
      const traitValue = cleanString(
        tr.traitValue ?? tr.trait_value ?? tr.value,
        AI_MEMORY_LIMITS.traitValueMaxLen
      );
      if (!traitKey || !traitValue) continue;
      const category = mapTraitCategory(tr.category);
      const dedupKey = `${category}::${normalizeCompareKey(traitKey)}::${normalizeCompareKey(traitValue)}`;
      if (traitSeen.has(dedupKey)) continue;
      traitSeen.add(dedupKey);
      const evidence = cleanString(
        tr.evidence ?? tr.evidenceSnippet,
        AI_MEMORY_LIMITS.traitEvidenceMaxLen
      );
      traits.push({ category, traitKey, traitValue, evidence });
      if (traits.length >= AI_MEMORY_LIMITS.traitsMaxItems) break;
    }

    // Memory Facts (aliases: memory_facts / facts -> memoryFacts)
    const rawFacts = Array.isArray(item.memoryFacts)
      ? item.memoryFacts
      : Array.isArray(item.memory_facts)
        ? item.memory_facts
        : Array.isArray(item.facts)
          ? item.facts
          : [];
    const memoryFacts: AIMemoryFact[] = [];
    const factSeen = new Set<string>();
    for (const f of rawFacts) {
      if (!isPlainObject(f)) continue;
      // Aliases: fact_text/text/content -> factText
      const factText = cleanString(
        f.factText ?? f.fact_text ?? f.text ?? f.content,
        AI_MEMORY_LIMITS.factTextMaxLen
      );
      if (!factText) continue;
      const dedupKey = normalizeFactKey(factText);
      if (!dedupKey || factSeen.has(dedupKey)) continue;
      factSeen.add(dedupKey);
      const category = mapFactCategory(f.category);
      const rawImportance = Number(f.importance);
      const importance = Number.isFinite(rawImportance)
        ? Math.min(5, Math.max(1, Math.round(rawImportance)))
        : 3;
      memoryFacts.push({ category, factText, importance });
      if (memoryFacts.length >= AI_MEMORY_LIMITS.factsMaxItems) break;
    }

    // Episodic Lessons (aliases: episodic_lessons / lessons -> episodicLessons)
    const rawLessons = Array.isArray(item.episodicLessons)
      ? item.episodicLessons
      : Array.isArray(item.episodic_lessons)
        ? item.episodic_lessons
        : Array.isArray(item.lessons)
          ? item.lessons
          : [];
    const episodicLessons: AIMemoryLesson[] = [];
    const lessonSeen = new Set<string>();
    for (const l of rawLessons) {
      if (!isPlainObject(l)) continue;
      // Aliases: actionable_rule/rule -> actionableRule
      const actionableRule = cleanString(
        l.actionableRule ?? l.actionable_rule ?? l.rule,
        AI_MEMORY_LIMITS.lessonRuleMaxLen
      );
      if (!actionableRule) continue;
      const polarity = mapLessonPolarity(l.polarity, actionableRule);
      const lessonKey = `${polarity}::${normalizeFactKey(actionableRule)}`;
      if (lessonSeen.has(lessonKey)) continue;
      lessonSeen.add(lessonKey);
      const scenarioTag =
        cleanString(
          l.scenarioTag ?? l.scenario_tag,
          AI_MEMORY_LIMITS.lessonScenarioTagMaxLen
        ) || "日常相处";
      const triggerAction =
        cleanString(
          l.triggerAction ?? l.trigger_action,
          AI_MEMORY_LIMITS.lessonTriggerMaxLen
        ) || "过往互动情境";
      const targetReaction =
        cleanString(
          l.targetReaction ?? l.target_reaction,
          AI_MEMORY_LIMITS.lessonReactionMaxLen
        ) ||
        (polarity === "negative" ? "对方反应不太好" : "对方反应不错");
      episodicLessons.push({
        polarity,
        scenarioTag,
        triggerAction,
        targetReaction,
        actionableRule,
      });
      if (episodicLessons.length >= AI_MEMORY_LIMITS.lessonsMaxItems) break;
    }

    contacts.push({
      nickname,
      relationshipStage,
      currentGoal,
      summaryNote,
      traits,
      memoryFacts,
      episodicLessons,
    });
    if (contacts.length >= AI_MEMORY_LIMITS.contactsMaxItems) break;
  }

  return {
    payload: {
      schema: AI_MEMORY_SCHEMA_VERSION,
      ...(sourceAi ? { sourceAi } : {}),
      selfProfile: {
        surfaceStyle,
        corePersona,
        antiPatterns,
        lifeProfile,
        styleSamples,
      },
      contacts,
    },
    warnings,
  };
}

export function computeSelfAvailability(
  selfProfile: AIMemorySelfProfile
): AIMemorySelfAvailability {
  const s = selfProfile.surfaceStyle;
  const c = selfProfile.corePersona;
  const l = selfProfile.lifeProfile;
  return {
    surfaceStyle: Boolean(
      s.sentenceLength ||
        s.punctuationHabit ||
        s.catchphrases.length > 0 ||
        s.emojiHabit ||
        s.chunkingHabit
    ),
    corePersona: Boolean(
      c.humorStyle || c.expressionBoundary || c.socialVibe
    ),
    antiPatterns: selfProfile.antiPatterns.length > 0,
    lifeProfile: Boolean(
      l.interests.length > 0 ||
        l.lifestyle ||
        l.appearanceAndStyle ||
        l.publicExpressionStyle ||
        l.publicImpression ||
        l.valueHighlights.length > 0 ||
        l.selfBioSummary
    ),
    styleSamples: selfProfile.styleSamples.length > 0,
  };
}

export function hasAnyMemoryContent(payload: AIMemoryPayload): boolean {
  const avail = computeSelfAvailability(payload.selfProfile);
  if (
    avail.surfaceStyle ||
    avail.corePersona ||
    avail.antiPatterns ||
    avail.lifeProfile ||
    avail.styleSamples
  ) {
    return true;
  }
  return payload.contacts.length > 0;
}
