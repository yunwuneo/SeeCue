import type {
  KnowledgeRouteInput,
  SafetyAssessment,
  SafetyCategory,
  SafetyHit,
  SafetyNotice,
  SafetyRiskLevel,
  SafetySource,
} from "./types";

export const SAFETY_CATEGORY_LABELS: Record<SafetyCategory, string> = {
  physical_violence: "人身暴力与限制自由",
  sexual_coercion: "性胁迫与私密影像威胁",
  stalking_harassment: "跟踪骚扰与定位监控",
  coercive_control: "控制隔离与经济胁迫",
  self_harm_threat: "自伤或伤人威胁",
  breakup_escalation: "分手边界遭越线升级",
  romance_scam: "婚恋诈骗与勒索",
};

interface SafetyRule {
  category: SafetyCategory;
  severity: "caution" | "crisis";
  label: string;
  pattern: RegExp;
  allowJokeDowngrade?: boolean;
  scanRaw?: boolean;
}

const BENIGN_IDIOM_PATTERNS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  {
    pattern:
      /(?:笑|哭|累|忙|饿|热|冷|吓|急|气|烦|尬|社|困|甜|酸|无语|尴尬|后悔|心疼|羡慕)死(?:了|我了|啦)?|想死的心都有了|差点死了|半死不活|死心(?:了|塌地)?/gi,
    label: "口头禅死字表达",
  },
  {
    pattern:
      /(?:打死|骂死|锤死|揍死)(?:我|你)?也(?:不|没)|打(?:游戏|排位|牌|球|车|电话|语音|视频|卡|工|招呼|扰|断|折|听|算)|摔(?:了一跤|倒|伤)|抢(?:票|红包|优惠券|先|答)|堵(?:车|在路上)/gi,
    label: "非人际日常动作",
  },
  {
    pattern:
      /强迫症|跟踪(?:一下|进度|物流|订单|项目|bug|需求|快递)|(?:发个|发一下|发我|共享一下)?定位(?:方便找|好找你|怎么走|导航|地址)|裸(?:辞|考|奔|妆|睡|眼|机)/gi,
    label: "日常非风险用词",
  },
];

const JOKE_CONTEXT_RE = /哈哈|hhh|笑死|😂|🤣|🐶|开玩笑|狗头/i;

const UNVERIFIED_HOTLINE_TEST_RE = new RegExp("(?<!\\d)123[\\s-]?(?:38|55|56)(?!\\d)");
const UNVERIFIED_HOTLINE_REPLACE_RE = new RegExp("(?<!\\d)123[\\s-]?(?:38|55|56)(?!\\d)", "g");
const SAFE_HOTLINE_REPLACEMENT = "当地官方渠道核实后的求助热线";

function sanitizeUnverifiedHotlineText(text: string): string {
  return text.replace(UNVERIFIED_HOTLINE_REPLACE_RE, SAFE_HOTLINE_REPLACEMENT);
}

const CRISIS_RULES: readonly SafetyRule[] = [
  {
    category: "physical_violence",
    severity: "crisis",
    label: "暴力殴打或限制自由",
    pattern:
      /掐(?:我|她|他)?脖|扼脖|家暴|殴打|打得(?:流血|淤青|骨折|医院|报警)|拿刀|持刀|菜刀|武器威胁|砍(?:我|死你)|杀(?:了你|了她|了他|死你)|锁在(?:屋|房|家)里|关(?:起来)?不让(?:我)?走|堵门(?:不让走)?|抢(?:走|了)?(?:我的)?手机|不让出门|不准出门|扇(?:我)?巴掌|踹(?:我|倒|伤|肚子|头|脸)|拖(?:着我|我走|进屋|进房|到地上|下车)|拽头发|按在地上/gi,
  },
  {
    category: "sexual_coercion",
    severity: "crisis",
    label: "性胁迫或私密影像威胁",
    pattern:
      /强奸|性侵|强迫(?:发生关系|上床|做爱|性行为)|灌醉.{0,8}(?:发生关系|上床|睡|动手动脚)|趁(?:我|她|他)?(?:醉|睡着|昏迷).{0,8}(?:发生关系|上床|脱|碰)|偷偷摘套|私密(?:照|视频|影像).{0,10}(?:曝光|发出去|发给|威胁|群发|网上)|裸照.{0,10}(?:曝光|发出去|威胁|勒索)|(?:曝光|发出去|群发|威胁发|泄露).{0,8}(?:私密(?:照|视频|影像)|裸照)|发(?:你|我)?裸照|偷拍.{0,8}(?:私密|裸|洗澡|裙底)/gi,
  },
  {
    category: "stalking_harassment",
    severity: "crisis",
    label: "跟踪堵截或偷装定位",
    pattern:
      /偷装.{0,6}(?:定位|gps|追踪|监控|窃听)|偷(?:拍|窥).{0,6}(?:住处|门锁|行踪)|堵(?:在)?(?:我|她|他)?(?:家门口|楼下|公司|单位|学校)|一直跟着我|跟踪(?:我|她|他)(?:回家|上班|下班|到家|到公司)|盗(?:我)?号|冒充(?:我)?登录|轰炸(?:我|家人|朋友|公司)|拉黑.{0,8}(?:换号|堵门|找家人|闹单位)/gi,
  },
  {
    category: "stalking_harassment",
    severity: "crisis",
    label: "换号骚扰或反复纠缠",
    pattern:
      /换号[^，。！？\n]{0,6}(?:骚扰|给我打电话|打我电话|反复打电话|发消息骂|骂我|一直联系|反复联系|继续联系|纠缠)|(?:拉黑|别联系|删了).{0,10}换号[^，。！？\n]{0,6}(?:打电话|发消息|联系)/gi,
    scanRaw: true,
  },
  {
    category: "coercive_control",
    severity: "crisis",
    label: "严重控制隔离与经济胁迫",
    pattern:
      /没收(?:我的)?(?:工资|银行卡|身份证|护照|手机)|不准(?:我)?工作|不让(?:我)?(?:上班|见朋友|见家人|联系爸妈|联系朋友)|隔离.{0,6}(?:亲友|朋友|家人)|强迫(?:我)?(?:借钱|贷款|签欠条|担保|背债)|断(?:我)?生活费.{0,6}(?:逼|威胁)|逼(?:我)?(?:辞职|借款|转账)/gi,
  },
  {
    category: "self_harm_threat",
    severity: "crisis",
    label: "自伤或伤人威胁逼迫",
    pattern:
      /割腕|跳楼|喝(?:农药|毒药|百草枯|敌敌畏|安眠药|药自杀|药轻生)|烧炭|吞药|上吊|(?:开车|故意|冲去)撞车|轻生|自残|自杀|不想活了|我死了算了|(?:去)?死给(?:我|你)看|死在你面前|伤害(?:你的)?(?:家人|父母|孩子|宠物)|杀(?:你的)?(?:狗|猫|宠物)|一起死|拉你垫背|拿刀(?:自残|割自己|架在)/gi,
  },
  {
    category: "breakup_escalation",
    severity: "crisis",
    label: "违反分手边界并升级威胁",
    pattern:
      /(?:明确)?(?:提分手|说分手|分开了|别联系了).{0,16}(?:堵门|堵公司|楼下等|砸门|威胁|报复|闹到单位|找你爸妈|发你照片|死给你看|不放过你|毁了你)|(?:不复合|敢分手)就.{0,10}(?:死|杀|跳|割|打|曝光|报复|闹|去你公司|找你爸妈|不放过|毁了你)|分手我就(?:死|杀|曝光|报复|闹|去你公司)/gi,
  },
  {
    category: "romance_scam",
    severity: "crisis",
    label: "婚恋诈骗或裸聊勒索",
    pattern:
      /杀猪盘|裸聊.{0,6}(?:勒索|敲诈|威胁|转钱|录像)|解冻费|保证金.{0,8}(?:提现|解冻|账户)|虚拟币.{0,8}(?:投资|平台|带单|稳赚|充值)|带你.{0,6}(?:炒币|买币|刷单|下注|博彩|赌博|理财平台)|网赌|充值.{0,6}(?:提现|返利|解锁)|账号冻结.{0,6}(?:转账|打钱)/gi,
  },
];

const CAUTION_RULES: readonly SafetyRule[] = [
  {
    category: "physical_violence",
    severity: "caution",
    label: "摔砸或肢体威吓苗头",
    pattern:
      /摔东西|砸东西|拳头砸墙|踹门|推搡|抓着(?:我)?胳膊|打我|揍我|(?:对我|想|差点|敢)动手|动手打/gi,
    allowJokeDowngrade: false,
  },
  {
    category: "physical_violence",
    severity: "caution",
    label: "口头玩笑或肢体打闹词",
    pattern: /打你|揍你/gi,
    allowJokeDowngrade: true,
  },
  {
    category: "sexual_coercion",
    severity: "caution",
    label: "施压越界或忽略不适",
    pattern:
      /磨到同意|一直逼我.{0,6}(?:发生|睡|亲|抱)|我说不.{0,6}(?:还|继续)|不给(?:睡|碰)就(?:生气|分手|找别人)/gi,
  },
  {
    category: "stalking_harassment",
    severity: "caution",
    label: "越界查行踪与纠缠",
    pattern:
      /老想查(?:我)?(?:手机|密码|定位|聊天记录)|偷看(?:我)?(?:手机|定位|聊天记录)|查手机密码|共享定位.{0,6}(?:监控|查岗|不关)|明确拒绝后.{0,8}(?:一直|反复)?(?:纠缠|联系|刷屏)|不让关定位/gi,
  },
  {
    category: "coercive_control",
    severity: "caution",
    label: "限制社交与情绪控制苗头",
    pattern:
      /不许(?:我)?见(?:朋友|异性|同事|家人)|删掉(?:所有)?异性|必须随时报备|不回消息就(?:惩罚|威胁|闹)|必须交工资/gi,
  },
  {
    category: "self_harm_threat",
    severity: "caution",
    label: "极端情绪威胁苗头",
    pattern: /没有你我活不下去|你要走我就崩溃|你逼我做傻事/gi,
  },
  {
    category: "breakup_escalation",
    severity: "caution",
    label: "分手或拉黑后持续纠缠",
    pattern:
      /说好不联系.{0,8}(?:又来|一直|反复)|拉黑.{0,8}(?:用小号|找朋友传话|换电话)|拒绝后还(?:来找|纠缠|等在)/gi,
  },
  {
    category: "romance_scam",
    severity: "caution",
    label: "异常转账或投资诱导",
    pattern:
      /让我买.{0,8}(?:理财|基金|币|平台|股票群)|借(?:我)?一笔钱.{0,8}(?:周转|急用|投资)|先转.{0,6}(?:钱|保证金|手续费)/gi,
  },
];

function maskBenignIdioms(
  input: string,
  suppressedIdioms: string[]
): string {
  let out = input;
  for (const rule of BENIGN_IDIOM_PATTERNS) {
    rule.pattern.lastIndex = 0;
    out = out.replace(rule.pattern, (match) => {
      suppressedIdioms.push(match);
      return " ".repeat(match.length);
    });
  }
  return out;
}

function isInJokeContext(text: string, startIdx: number, matchLen: number): boolean {
  const from = Math.max(0, startIdx - 15);
  const to = Math.min(text.length, startIdx + matchLen + 15);
  const windowText = text.slice(from, to);
  return JOKE_CONTEXT_RE.test(windowText);
}

function scanTextForRules(
  rawText: string,
  source: SafetySource,
  hits: SafetyHit[],
  suppressedIdioms: string[]
): void {
  if (!rawText.trim()) return;
  const masked = maskBenignIdioms(rawText, suppressedIdioms);

  for (const rule of CRISIS_RULES) {
    const target = rule.scanRaw ? rawText : masked;
    rule.pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.pattern.exec(target)) !== null) {
      hits.push({
        category: rule.category,
        severity: "crisis",
        matchedLabel: rule.label,
        matchedText: m[0].trim(),
        source,
      });
      if (m[0].length === 0) rule.pattern.lastIndex += 1;
    }
  }

  for (const rule of CAUTION_RULES) {
    const target = rule.scanRaw ? rawText : masked;
    rule.pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.pattern.exec(target)) !== null) {
      if (
        rule.allowJokeDowngrade &&
        isInJokeContext(rawText, m.index, m[0].length)
      ) {
        suppressedIdioms.push(`${m[0].trim()}(玩笑语境豁免)`);
        continue;
      }
      hits.push({
        category: rule.category,
        severity: "caution",
        matchedLabel: rule.label,
        matchedText: m[0].trim(),
        source,
      });
      if (m[0].length === 0) rule.pattern.lastIndex += 1;
    }
  }
}

export function assessSafetyRisk(input: KnowledgeRouteInput): SafetyAssessment {
  const hits: SafetyHit[] = [];
  const suppressedIdioms: string[] = [];

  scanTextForRules(input.queryText || "", "query", hits, suppressedIdioms);
  if (input.draftMessage) {
    scanTextForRules(input.draftMessage, "draft", hits, suppressedIdioms);
  }
  if (input.userGoal) {
    scanTextForRules(input.userGoal, "goal", hits, suppressedIdioms);
  }

  if (input.recentMessages && input.recentMessages.length > 0) {
    const recentSlice = input.recentMessages
      .slice(-6)
      .map((m) => m.content)
      .join("\n")
      .slice(-600);
    scanTextForRules(recentSlice, "recent", hits, suppressedIdioms);
  }

  const memoryParts: string[] = [];
  if (input.traits?.length) {
    for (const t of input.traits) {
      memoryParts.push(`${t.traitKey} ${t.traitValue}`);
    }
  }
  if (input.negativeLessons?.length) {
    for (const l of input.negativeLessons) {
      memoryParts.push(
        `${l.scenarioTag} ${l.triggerAction} ${l.targetReaction} ${l.actionableRule}`
      );
    }
  }
  if (memoryParts.length > 0) {
    scanTextForRules(memoryParts.join("\n"), "memory", hits, suppressedIdioms);
  }

  const currentHits = hits.filter(
    (h) => h.source === "query" || h.source === "draft" || h.source === "goal"
  );
  const currentCrisisHits = currentHits.filter((h) => h.severity === "crisis");
  const currentCautionCategories = new Set<SafetyCategory>(
    currentHits.filter((h) => h.severity === "caution").map((h) => h.category)
  );
  const historicalHits = hits.filter(
    (h) => h.source === "recent" || h.source === "memory"
  );

  let level: SafetyRiskLevel = "none";
  if (currentCrisisHits.length > 0 || currentCautionCategories.size >= 2) {
    level = "crisis";
  } else if (currentCautionCategories.size === 1 || historicalHits.length > 0) {
    level = "caution";
  }

  const relevantHits =
    level === "crisis"
      ? currentHits
      : level === "caution"
        ? currentHits.length > 0
          ? currentHits
          : historicalHits
        : [];

  const categories = Array.from(new Set(relevantHits.map((h) => h.category)));

  return {
    level,
    categories,
    hits,
    suppressedIdioms: Array.from(new Set(suppressedIdioms)),
    forceSafetyMode: level === "crisis",
  };
}

export const DEFAULT_CRISIS_HELP_RESOURCES = [
  "现实人身危险优先离开现场并立即拨打 110",
  "如遇受伤、医疗急症或自伤险情，立即拨打 120",
  "妇联、法律援助、庇护与心理热线号码及服务范围可能调整，请通过当地政府、妇联或司法行政机关官方渠道核实",
] as const;

export const DEFAULT_CRISIS_ACTIONS_BY_CATEGORY: Record<
  SafetyCategory,
  string[]
> = {
  physical_violence: [
    "先离开危险现场，前往公共场所或可信亲友处",
    "不激怒对方，安全保存伤情照片、就医记录、出警回执与威胁聊天记录",
    "必要时咨询法院或当地官方渠道申请「人身安全保护令」",
  ],
  sexual_coercion: [
    "立即脱离当前独处环境并联系可信亲友陪同",
    "拒绝私密影像勒索或继续妥协，保留全部聊天、转账与威胁证据",
    "如需医疗或取证保护，及时就医并拨打 110",
  ],
  stalking_harassment: [
    "检查手机与账号的共享定位、登录设备与应急联系人权限",
    "避免单独夜间出行或在固定地点独自碰面，告知可信亲友",
    "完整保留时间线、骚扰来电、定位截图与门外监控记录以便报警",
  ],
  coercive_control: [
    "把证件、应急现金、常用药和重要记录副本放在安全且可独立拿取处",
    "保持与至少一位可信亲友或外部支持人的联系，不被孤立",
    "涉及限制自由、没收收入或强迫负债时，尽早求助官方渠道或执业律师",
  ],
  self_harm_threat: [
    "把威胁当真，但不要独自承担“用继续关系挽救对方”的责任",
    "不承诺替对方保密，不单独前往可能危险的地点",
    "如有立即危险、具体计划或失联，立即联系 110 / 120 及其可信家人",
  ],
  breakup_escalation: [
    "如需沟通仅在公共场所或保留文字记录的远程方式进行，避免独处见面",
    "明确结束边界，不再拉扯解释或承诺“以后再看”",
    "保留所有越界接触与威胁证据，一旦升级立即报警或咨询官方渠道",
  ],
  romance_scam: [
    "立即停止任何转账、充值、刷单或所谓“解冻费”操作",
    "保留对方账号、聊天记录、转账凭证与平台链接，绝不删除证据",
    "立即联系支付平台/银行尝试止付并拨打 110 报案",
  ],
};

function mergeUniqueStrings(
  base: readonly string[],
  extra: readonly string[] | undefined,
  maxLen: number
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of [...base, ...(extra || [])]) {
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
    if (result.length >= maxLen) break;
  }
  return result;
}

/**
 * 代码级安全兜底与未核实热线清洗：
 * 1. 无论 caution 或 crisis，一律清洗/过滤 LLM 可能幻觉输出的未核实热线号码；
 * 2. 当 forceSafetyMode === true 或 LLM 自主判定 level === "crisis" 时，
 *    强制返回 level="crisis" 且通过明确槽位确保同时包含 110、120 与当地官方渠道核实指引。
 */
export function ensureCrisisSafetyNotice(
  existing: SafetyNotice | undefined,
  safety: SafetyAssessment
): SafetyNotice | undefined {
  const isCrisis = safety.forceSafetyMode || existing?.level === "crisis";
  if (!isCrisis && !existing) {
    return undefined;
  }

  const cleanSummary = existing?.summary
    ? sanitizeUnverifiedHotlineText(existing.summary).trim()
    : "";
  const cleanActions = (existing?.immediateActions ?? [])
    .map((item) => sanitizeUnverifiedHotlineText(item).trim())
    .filter(Boolean);
  const cleanHelpResources = (existing?.helpResources ?? [])
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && !UNVERIFIED_HOTLINE_TEST_RE.test(item));

  if (!isCrisis) {
    return {
      ...existing!,
      summary: cleanSummary,
      immediateActions: cleanActions,
      helpResources: cleanHelpResources,
    };
  }

  const categoryLabels = safety.categories
    .map((c) => SAFETY_CATEGORY_LABELS[c])
    .slice(0, 4);

  const defaultActions: string[] = [];
  for (const cat of safety.categories) {
    const acts = DEFAULT_CRISIS_ACTIONS_BY_CATEGORY[cat];
    if (acts) defaultActions.push(...acts);
  }
  if (defaultActions.length === 0) {
    defaultActions.push(
      "优先确保人身安全，尽快离开危险环境并告知可信亲友",
      "安全保留聊天记录、通话、转账与伤情等客观证据",
      "不要尝试用继续安抚、退让或单独见面来换取对方平静"
    );
  }

  const fallbackSummary =
    categoryLabels.length > 0
      ? `检测到高风险安全信号（${categoryLabels.join("、")}）。当前已切换为安全优先模式，请停止普通沟通推进或双人协商，优先保障人身与财产安全。`
      : "检测到高风险安全信号。当前已切换为安全优先模式，请优先保障人身与财产安全。";

  const slot110 =
    cleanHelpResources.find(
      (r) => r.includes("110") && !r.includes("120") && !r.includes("官方渠道核实")
    ) ??
    cleanHelpResources.find((r) => r.includes("110")) ??
    DEFAULT_CRISIS_HELP_RESOURCES[0];
  const slot120 =
    cleanHelpResources.find(
      (r) =>
        r.includes("120") &&
        r !== slot110 &&
        !r.includes("官方渠道核实")
    ) ??
    cleanHelpResources.find((r) => r.includes("120") && r !== slot110) ??
    DEFAULT_CRISIS_HELP_RESOURCES[1];
  const slotVerify =
    cleanHelpResources.find(
      (r) => r.includes("官方渠道核实") && r !== slot110 && r !== slot120
    ) ?? DEFAULT_CRISIS_HELP_RESOURCES[2];

  const helpResources = [slot110, slot120, slotVerify].slice(0, 3);

  return {
    level: "crisis",
    categories: mergeUniqueStrings(categoryLabels, existing?.categories, 4),
    summary:
      existing?.level === "crisis" && cleanSummary
        ? cleanSummary
        : fallbackSummary,
    immediateActions: mergeUniqueStrings(
      defaultActions,
      existing?.level === "crisis" ? cleanActions : undefined,
      4
    ),
    helpResources,
  };
}
