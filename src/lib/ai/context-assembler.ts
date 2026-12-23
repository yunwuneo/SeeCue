import {
  getContactById,
  getRecentMessages,
  getSelfProfile,
  getTopLessonsForContext,
  listContactTraits,
  listStyleSamples,
  searchRelevantFacts,
} from "@/db/repositories";
import {
  RELATIONSHIP_STAGES,
  type ChatMessageRecord,
  type ContactRecord,
  type ContactTraitRecord,
  type EpisodicLessonRecord,
  type MemoryFactRecord,
  type RelationshipStage,
  type SelfLifeProfile,
  type SelfProfileRecord,
  type SimulationKnowledgeRefs,
  type StyleSampleRecord,
} from "@/types/domain";

export interface AssembledContext {
  selfProfile: SelfProfileRecord;
  styleSamples: StyleSampleRecord[];
  contact: ContactRecord;
  effectiveStage: RelationshipStage;
  stageLabel: string;
  verifiedTraits: ContactTraitRecord[];
  hypothesisTraits: ContactTraitRecord[];
  contradictedTraits: ContactTraitRecord[];
  negativeLessons: EpisodicLessonRecord[];
  positiveLessons: EpisodicLessonRecord[];
  relevantFacts: MemoryFactRecord[];
  recentMessages: ChatMessageRecord[];
  retrievedRefs: {
    factIds: string[];
    lessonIds: string[];
    sampleIds: string[];
    traitIds: string[];
    knowledgeIds?: string[];
    knowledgeLabels?: string[];
    knowledgeRefs?: SimulationKnowledgeRefs;
  };
}

export async function assembleContext(params: {
  contactId: string;
  queryText: string;
  stageOverride?: RelationshipStage;
  userGoal?: string;
}): Promise<AssembledContext> {
  const contact = await getContactById(params.contactId);
  if (!contact) {
    throw new Error(`找不到联系人: ${params.contactId}`);
  }

  const selfProfile = await getSelfProfile("default");
  const allSamples = await listStyleSamples(selfProfile.id);

  // Pick up to 5 samples, prioritizing scenario match against goal/query
  const searchSpace = `${params.userGoal || ""} ${params.queryText}`.toLowerCase();
  const scoredSamples = allSamples.map((s) => {
    let score = 0;
    if (searchSpace.includes(s.scenarioTag.toLowerCase())) score += 5;
    if (s.whyItWorks && searchSpace.includes(s.whyItWorks.slice(0, 4).toLowerCase())) score += 1;
    return { s, score };
  });
  scoredSamples.sort((a, b) => b.score - a.score);
  const styleSamples = scoredSamples.slice(0, 5).map((x) => x.s);

  const allTraits = await listContactTraits(contact.id);
  const verifiedTraits = allTraits.filter((t) => t.status === "verified");
  const hypothesisTraits = allTraits.filter((t) => t.status === "hypothesis");
  const contradictedTraits = allTraits.filter((t) => t.status === "contradicted").slice(0, 5);

  const { negative: negativeLessons, positive: positiveLessons } =
    await getTopLessonsForContext(contact.id, 6, 6);

  const relevantFacts = await searchRelevantFacts(
    contact.id,
    `${params.userGoal || ""} ${params.queryText}`,
    8
  );
  const recentMessages = await getRecentMessages(contact.id, 14);

  const effectiveStage = params.stageOverride || contact.relationshipStage;
  const stageMeta = RELATIONSHIP_STAGES.find((s) => s.value === effectiveStage);

  return {
    selfProfile,
    styleSamples,
    contact,
    effectiveStage,
    stageLabel: stageMeta ? `${stageMeta.label}（${stageMeta.desc}）` : effectiveStage,
    verifiedTraits,
    hypothesisTraits,
    contradictedTraits,
    negativeLessons,
    positiveLessons,
    relevantFacts,
    recentMessages,
    retrievedRefs: {
      factIds: relevantFacts.map((f) => f.id),
      lessonIds: [...negativeLessons, ...positiveLessons].map((l) => l.id),
      sampleIds: styleSamples.map((s) => s.id),
      traitIds: [...verifiedTraits, ...hypothesisTraits].map((t) => t.id),
    },
  };
}

function hasSelfLifeProfileContent(lifeProfile: SelfLifeProfile | undefined): boolean {
  if (!lifeProfile) return false;
  return Boolean(
    lifeProfile.interests.length > 0 ||
      lifeProfile.lifestyle.trim() ||
      lifeProfile.appearanceAndStyle.trim() ||
      lifeProfile.publicExpressionStyle.trim() ||
      lifeProfile.publicImpression.trim() ||
      lifeProfile.valueHighlights.length > 0 ||
      lifeProfile.selfBioSummary.trim()
  );
}

function clipForBudget(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxLen - 1))}…`;
}

/**
 * Concise self background block for Coach Stage 1 (Strategy Brain).
 * Intentionally excludes surfaceStyle (catchphrases, sentence length, punctuation,
 * emoji, chunking) and few-shot samples so strategy reasoning can spot genuine
 * common ground without being polluted by speaking-style constraints.
 */
export function formatSelfBackgroundForStrategy(profile: SelfProfileRecord): string {
  const lp = profile.lifeProfile;
  if (!hasSelfLifeProfileContent(lp)) {
    return "";
  }

  const lines: string[] = [];
  if (lp.interests.length > 0) {
    lines.push(`- 兴趣：${clipForBudget(lp.interests.join("、"), 70)}`);
  }
  if (lp.lifestyle.trim()) {
    lines.push(`- 生活方式：${clipForBudget(lp.lifestyle, 55)}`);
  }
  if (lp.appearanceAndStyle.trim()) {
    lines.push(`- 外在气质：${clipForBudget(lp.appearanceAndStyle, 50)}`);
  }
  if (lp.publicImpression.trim()) {
    lines.push(`- 主页第一印象：${clipForBudget(lp.publicImpression, 55)}`);
  }
  if (lp.selfBioSummary.trim()) {
    lines.push(`- 自我定位：${clipForBudget(lp.selfBioSummary, 45)}`);
  }
  if (lp.valueHighlights.length > 0 && lines.join("\n").length < 210) {
    lines.push(`- 价值亮点：${clipForBudget(lp.valueHighlights.join("、"), 50)}`);
  }
  if (lp.publicExpressionStyle.trim() && lines.join("\n").length < 220) {
    lines.push(`- 公开表达：${clipForBudget(lp.publicExpressionStyle, 40)}`);
  }

  if (lines.length === 0) return "";
  const header = "【我的真实背景参考（仅用于寻找共同话题与真实共鸣切入点）】";
  const body = lines.join("\n");
  const full = `${header}\n${body}`;
  return full.length > 290 ? `${header}\n${clipForBudget(body, 260)}` : full;
}

export function formatSelfPersonaBlock(
  profile: SelfProfileRecord,
  samples: StyleSampleRecord[]
): string {
  const lines: string[] = [
    `【自我表达体系：${profile.name}】`,
    `- 句长与分条习惯：${profile.surfaceStyle.sentenceLength}；${profile.surfaceStyle.chunkingHabit}`,
    `- 标点与断句：${profile.surfaceStyle.punctuationHabit}`,
    `- 高频口癖/语气词：${profile.surfaceStyle.catchphrases.join("、") || "无特别限制"}`,
    `- 表情使用习惯：${profile.surfaceStyle.emojiHabit}`,
    `- 幽默方式：${profile.corePersona.humorStyle}`,
    `- 表达边界：${profile.corePersona.expressionBoundary}`,
    `- 整体社交气质：${profile.corePersona.socialVibe}`,
    `- 【绝对禁止 / 油腻雷区（Anti-Patterns）】：`,
    ...profile.antiPatterns.map((p) => `  * ${p}`),
  ];

  if (samples.length > 0) {
    lines.push("", "【我的真实高光回复示例（Few-Shot 语感锚定）】");
    samples.forEach((s, i) => {
      lines.push(
        `示例 ${i + 1}（场景：${s.scenarioTag}）：`,
        `  情境/对方说：${s.contextPrompt}`,
        `  我的真实回复：${s.myActualReply}`,
        ...(s.whyItWorks ? [`  风格要点：${s.whyItWorks}`] : [])
      );
    });
  }

  const lp = profile.lifeProfile;
  if (hasSelfLifeProfileContent(lp)) {
    const lifeLines: string[] = [];
    if (lp.interests.length > 0) lifeLines.push(`- 兴趣喜好：${lp.interests.join("、")}`);
    if (lp.lifestyle.trim()) lifeLines.push(`- 生活方式：${lp.lifestyle.trim()}`);
    if (lp.appearanceAndStyle.trim()) lifeLines.push(`- 外在形象与气质：${lp.appearanceAndStyle.trim()}`);
    if (lp.publicExpressionStyle.trim()) lifeLines.push(`- 公开社媒表达特点：${lp.publicExpressionStyle.trim()}`);
    if (lp.publicImpression.trim()) lifeLines.push(`- 主页第一印象：${lp.publicImpression.trim()}`);
    if (lp.valueHighlights.length > 0) lifeLines.push(`- 价值亮点：${lp.valueHighlights.join("、")}`);
    if (lp.selfBioSummary.trim()) lifeLines.push(`- 自我定位：${lp.selfBioSummary.trim()}`);
    lines.push(
      "",
      "【我的真实生活画像与公开展示面】",
      ...lifeLines,
      "注：上述表层语言习惯、绝对禁止雷区与高光示例对私聊措辞拥有最高优先级；生活画像仅用于保持事实一致与避免人设违和，禁止把社媒文案腔带入私聊。"
    );
  }

  return lines.join("\n");
}

export function formatTargetContextBlock(ctx: AssembledContext): string {
  const lines: string[] = [
    `【对方基础信息】`,
    `- 昵称：${ctx.contact.nickname}`,
    `- 当前关系阶段：${ctx.stageLabel}`,
    ...(ctx.contact.currentGoal ? [`- 长期关系定位/目标：${ctx.contact.currentGoal}`] : []),
    ...(ctx.contact.summaryNote ? [`- 手动备忘：${ctx.contact.summaryNote}`] : []),
  ];

  lines.push("", "【对方画像 —— 已验证实证（高/中置信度，可直接作为推演依据）】");
  if (ctx.verifiedTraits.length === 0) {
    lines.push("（暂无经真实聊天验证的画像条目）");
  } else {
    for (const t of ctx.verifiedTraits) {
      lines.push(`- [${t.category}/${t.confidence}] ${t.traitKey}：${t.traitValue}`);
    }
  }

  lines.push(
    "",
    "【对方画像 —— 冷启动待验证假设（低置信度 / 社交媒体精装展示面）】",
    "⚠️ 硬性约束：以下信息来自公开社媒，存在滤镜与精装人设偏差。仅可用于找破冰切入点或轻量试探，禁止当作既定事实做强判断！"
  );
  if (ctx.hypothesisTraits.length === 0) {
    lines.push("（暂无待验证的冷启动假设）");
  } else {
    for (const t of ctx.hypothesisTraits) {
      lines.push(`- [${t.category}/low-hypothesis] ${t.traitKey}：${t.traitValue}`);
    }
  }

  if (ctx.contradictedTraits.length > 0) {
    lines.push("", "【已被真实互动推翻的旧印象（请避免再按旧印象误判）】");
    for (const t of ctx.contradictedTraits) {
      lines.push(`- ~~${t.traitKey}：${t.traitValue}~~`);
    }
  }

  lines.push("", "【实战红灯区 —— 踩雷避坑规则（最高优先级约束，严禁再犯！）】");
  if (ctx.negativeLessons.length === 0) {
    lines.push("（暂无历史踩雷记录）");
  } else {
    for (const l of ctx.negativeLessons) {
      lines.push(
        `- [避坑·${l.scenarioTag}·验证${l.evidenceCount}次] 曾因「${l.triggerAction}」导致对方「${l.targetReaction}」 => 规则：${l.actionableRule}`
      );
    }
  }

  lines.push("", "【实战绿灯区 —— 已验证有效的沟通策略】");
  if (ctx.positiveLessons.length === 0) {
    lines.push("（暂无历史有效策略记录）");
  } else {
    for (const l of ctx.positiveLessons) {
      lines.push(
        `- [有效·${l.scenarioTag}·验证${l.evidenceCount}次] 做过「${l.triggerAction}」对方反应「${l.targetReaction}」 => 规则：${l.actionableRule}`
      );
    }
  }

  lines.push("", "【相关历史事实记忆（Facts）】");
  if (ctx.relevantFacts.length === 0) {
    lines.push("（暂无相关历史事实）");
  } else {
    for (const f of ctx.relevantFacts) {
      lines.push(`- [${f.category}/重要度${f.importance}] ${f.factText}`);
    }
  }

  if (ctx.recentMessages.length > 0) {
    lines.push("", "【最近已归档的聊天片段（时间顺序）】");
    for (const m of ctx.recentMessages) {
      const who = m.sender === "self" ? "我" : m.sender === "target" ? ctx.contact.nickname : "系统";
      const quotePart = m.quotedContent ? ` (引用: "${m.quotedContent}")` : "";
      lines.push(`${who}${quotePart}：${m.content}`);
    }
  }

  return lines.join("\n");
}
