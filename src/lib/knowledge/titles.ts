export const KNOWLEDGE_TITLES: Readonly<Record<string, string>> = {
  // Analysis modules (15)
  "kb-safety-crisis-cn": "安全危机与求助",
  "kb-attachment-regulation": "依恋与情绪调节",
  "kb-communication-conflict": "冲突降温与修复",
  "kb-investment-exit": "投入失衡与止损",
  "kb-attraction-pacing": "吸引与互动节奏",
  "kb-digital-dating": "线上沟通与防误判",
  "kb-consent-boundaries": "同意边界与亲密尊重",
  "kb-anti-manipulation": "操控识别与反PUA",
  "kb-social-systems-ethics": "互动结构与排错",
  "kb-breakup-betrayal": "分手背叛与复合",
  "kb-marriage-lifecycle": "长期关系与婚姻",
  "kb-money-chores-family": "财务家务与家庭",
  "kb-diversity-bias": "多元关系去偏见",
  "kb-relationship-system": "关系评估与人格",
  "kb-love-philosophy": "关系价值与自由",
  // Generation modules (7)
  "expr-orchestrator-core": "单动作与口吻校准",
  "expr-opening-flirting": "破冰接话与约见",
  "expr-cooldown-exit": "降压与体面收线",
  "expr-conflict-repair": "降温澄清与道歉",
  "expr-boundary-refusal": "边界与体面拒绝",
  "expr-intimacy-depth": "共情夸奖与协商",
  "expr-three-tone-branches": "三档风格差异",
};

export function getKnowledgeTitleById(id: string): string {
  return KNOWLEDGE_TITLES[id] ?? id;
}
