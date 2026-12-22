import {
  clampString,
  MEMORY_LIMITS,
  normalizeLessonRuleFingerprint,
} from "@/lib/simulation-utils";
import type {
  PostmortemSimulationOutput,
  PostmortemSuggestedLesson,
  PostmortemTurningPoint,
} from "@/types/domain";

function dedupeByFingerprint(items: PostmortemSuggestedLesson[]): PostmortemSuggestedLesson[] {
  const seen = new Set<string>();
  const result: PostmortemSuggestedLesson[] = [];
  for (const item of items) {
    if (!item.actionableRule) continue;
    const fp = normalizeLessonRuleFingerprint(item.polarity, item.actionableRule);
    if (seen.has(fp)) continue;
    seen.add(fp);
    result.push(item);
  }
  return result;
}

function sanitizeLesson(raw: PostmortemSuggestedLesson): PostmortemSuggestedLesson {
  return {
    polarity: raw.polarity,
    scenarioTag: clampString(raw.scenarioTag || "复盘总结", MEMORY_LIMITS.scenarioTag) || "复盘总结",
    triggerAction:
      clampString(raw.triggerAction || "对话中的类似表达", MEMORY_LIMITS.triggerAction) ||
      "对话中的类似表达",
    targetReaction:
      clampString(raw.targetReaction || "对方反馈出现明显变化", MEMORY_LIMITS.targetReaction) ||
      "对方反馈出现明显变化",
    actionableRule: clampString(raw.actionableRule, MEMORY_LIMITS.actionableRule),
  };
}

function inferPolarityFromText(text: string): "positive" | "negative" {
  const positiveHint = /(有效|加分|顺畅|舒服|自然|不错|可以多|继续保持|拉近|主动|接住)/;
  const negativeHint = /(避免|不要|别再|忌|失分|冷场|敷衍|踩雷|太急|油腻|说教|压力|扣分|适得其反)/;
  if (positiveHint.test(text) && !negativeHint.test(text)) return "positive";
  return "negative";
}

function buildLessonFromTurningPoint(tp: PostmortemTurningPoint): PostmortemSuggestedLesson | null {
  const quote = tp.quote.trim();
  const analysis = tp.analysis.trim();
  if (!analysis && !quote) return null;

  const polarity: "positive" | "negative" = tp.impact === "positive" ? "positive" : "negative";
  const scenarioTag =
    tp.impact === "positive"
      ? "加分互动"
      : tp.impact === "missed_opportunity"
        ? "推进机会"
        : "避坑提醒";

  const triggerAction = quote
    ? `${tp.speaker === "self" ? "我说到" : "对方说到"}：「${quote.slice(0, 80)}」`
    : tp.speaker === "self"
      ? "我方的类似回应"
      : "对方的关键信号";

  const targetReaction =
    tp.impact === "positive"
      ? "对话氛围更轻松，对方愿意继续接话"
      : tp.impact === "missed_opportunity"
        ? "错过了自然拉近距离的机会"
        : "对方兴致下降或话题变得生硬";

  const altText = tp.betterAlternative?.filter(Boolean).join(" / ");
  const actionableRule =
    altText && polarity === "negative"
      ? `${analysis}；下次可改为：${altText}`
      : analysis || `留意类似情境：${altText || quote}`;

  return sanitizeLesson({
    polarity,
    scenarioTag,
    triggerAction,
    targetReaction,
    actionableRule,
  });
}

export function deriveSuggestedLessons(
  output: PostmortemSimulationOutput
): PostmortemSuggestedLesson[] {
  if (output.suggestedLessons && output.suggestedLessons.length > 0) {
    return dedupeByFingerprint(output.suggestedLessons.map(sanitizeLesson));
  }

  const derived: PostmortemSuggestedLesson[] = [];
  const takeaways = output.extractedTakeaways.map((item) => item.trim()).filter(Boolean);
  const negativePoints = output.turningPoints.filter((tp) => tp.impact !== "positive");
  const positivePoints = output.turningPoints.filter((tp) => tp.impact === "positive");

  if (takeaways.length > 0) {
    for (const takeaway of takeaways) {
      const polarity = inferPolarityFromText(takeaway);
      const matchedPoint =
        polarity === "positive" ? positivePoints[0] : negativePoints[0] ?? output.turningPoints[0];

      const triggerAction = matchedPoint?.quote?.trim()
        ? `相关原话：「${matchedPoint.quote.trim().slice(0, 80)}」`
        : "复盘总结的常见情境";

      const targetReaction =
        polarity === "positive" ? "对方反应更积极、愿意继续聊" : "容易让对方变冷或产生压力";

      derived.push(
        sanitizeLesson({
          polarity,
          scenarioTag: polarity === "positive" ? "有效做法" : "复盘避坑",
          triggerAction,
          targetReaction,
          actionableRule: takeaway,
        })
      );
    }
    return dedupeByFingerprint(derived).slice(0, 6);
  }

  for (const tp of output.turningPoints.slice(0, 4)) {
    const lesson = buildLessonFromTurningPoint(tp);
    if (lesson && lesson.actionableRule.length > 0) {
      derived.push(lesson);
    }
  }

  return dedupeByFingerprint(derived);
}
