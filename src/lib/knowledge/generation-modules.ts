import type { GenerationKnowledgeModule } from "./types";

const ALL_MODES = ["coach", "sandbox", "postmortem"] as const;

/**
 * 7 张零黑话表达纪律卡（严格禁止学术/心理学名词）
 * 字数硬上限：core <= 380；three-tone <= 220；其余场景卡 <= 340
 */
export const GENERATION_MODULES: readonly GenerationKnowledgeModule[] = [
  {
    id: "expr-orchestrator-core",
    title: "单动作与口吻校准",
    phase: "generation",
    alwaysInclude: true,
    allowInCrisis: true,
    priority: 100,
    modes: ALL_MODES,
    stageWeights: {},
    actionTags: [
      "receive",
      "deescalate",
      "tease",
      "nudge",
      "invite",
      "clarify",
      "close",
    ],
    signals: [],
    sourceRefs: [
      "practical/实战话术编排器：从一句回复到后续分支.md",
      "practical/00-导读与使用分级.md",
      "practical/提升表达逻辑性：从混乱到清晰的实用指南.md",
    ],
    content: [
      "1.七选一单动作：一条消息只做一个主动作（至多带一个极轻辅助），禁把安慰+打趣+邀约+追问+收线塞进一条：承接/降压/调侃/轻推/约见/澄清/收线。",
      "2.三层按需组合：事实时间层、轻松画面层、真诚感受层，不硬凑齐。承接重感受，约见重时间与退路，打趣重轻松留出口。",
      "3.结论先行做减法：去流水账、去无关堆砌；对方只问一句就给简短可直接发的成品。",
      "4.五项口吻对齐：长度贴近对方（一句绝不回小作文）、熟络度一致、留本人语气词与标点、适应文字/语音场景、去性别套话。",
      "5.禁区：不连发追问；不说“永远/一定/我完全懂你”等过满承诺；禁分析腔或客服腔。",
    ].join("\n"),
  },
  {
    id: "expr-opening-flirting",
    title: "破冰接话与约见",
    phase: "generation",
    suppressInCrisis: true,
    priority: 80,
    modes: ALL_MODES,
    stageWeights: {
      initial: 2,
      warming: 2,
      flirting: 2.5,
      cooling: -1,
      dating: 0.5,
      work: -4,
      friend: -4,
    },
    actionTags: ["tease", "nudge", "invite"],
    linkedAnalysisIds: ["kb-attraction-pacing", "kb-social-systems-ethics"],
    signals: [
      {
        pattern: /破冰|开场|约会|邀约|咖啡|吃饭|看电影|第一次见面|调侃|接话|冷场|推进/i,
        weight: 3.5,
        label: "破冰与约见场景",
      },
    ],
    sourceRefs: [
      "practical/场景感、松弛感与社交校准：从接话到关系推进.md",
      "practical/主动表达、第一次见面与自然接触.md",
      "practical/巧妙接话技巧：让沟通更流畅的实用指南.md",
      "practical/聊天化被动为主动：引导互动的实用指南.md",
    ],
    content: [
      "破冰：眼前/原话具体观察+自己真实感受+好接的小问题或邀请。",
      "接话四拍（接-放-给-抛）：接住对方情绪或关键词，带出画面感，补一句自己的小态度免查户口，留方便接的话头。",
      "轻松调情：拿当下小事、轻微自嘲、具体欣赏或小反差带画面；想表达好感就直说想多了解，少绕圈猜测。",
      "约见：具体活动+大致时间+可拒绝台阶，不用“有空一起”空约；初次见面后真喜欢可较快提记住的细节和下次见。",
      "看反馈收放：对方延展/反问/给时间只升半级；礼貌短答/说忙累立刻降力度或收尾；明确拒绝即停。禁查户口连问、拿外貌身材痛处开玩笑、装阔装稀缺或硬撩疲惫对方。",
    ].join("\n"),
  },
  {
    id: "expr-cooldown-exit",
    title: "降压与体面收线",
    phase: "generation",
    allowInCrisis: true,
    priority: 85,
    modes: ALL_MODES,
    stageWeights: {
      cooling: 2.5,
      initial: 0.5,
      work: 0.5,
    },
    actionTags: ["deescalate", "close"],
    linkedAnalysisIds: ["kb-investment-exit", "kb-breakup-betrayal"],
    signals: [
      {
        pattern:
          /冷淡|敷衍|放鸽子|取消|迟到|尴尬|止损|退出|降级|收线|分手|不回|软拒|只回哈哈/i,
        weight: 3.5,
        label: "降压与收线场景",
      },
    ],
    sourceRefs: [
      "practical/关系投入失衡：互惠判断、降级投入与退出决策.md",
      "practical/化解尴尬：轻松救场的实用指南.md",
      "practical/00-导读与使用分级.md",
    ],
    content: [
      "接软拒/只回哈哈：不解释不挽尊，简短收住，把下次定时间的主动轻放回对方手上。",
      "小失误/尴尬：真实短版本（简短说明+道歉+补救），可轻自嘲小失误但别自贬或连环道歉；冷场就借前面话题轻转或留白。",
      "降温澄清/收手：简短说自己感受与需求，不堆截图、不翻旧账、不逼立刻表态；退一步时用“我按自己节奏照顾好自己”，别用惩罚口气。",
      "体面结束：结论明确，不留“以后再说”；无法断联则只谈必要事务、留文字确认。",
      "禁区：禁讽刺账单式控诉、狠话“你会后悔”、假装有新人；禁编容易穿帮的假理由；别因对方一次忙就发长文绝交；危急情况用简短安全收线不激怒。",
    ].join("\n"),
  },
  {
    id: "expr-conflict-repair",
    title: "降温澄清与道歉",
    phase: "generation",
    suppressInCrisis: true,
    priority: 88,
    modes: ALL_MODES,
    stageWeights: {
      cooling: 2,
      dating: 2,
      work: 1,
    },
    actionTags: ["receive", "clarify", "deescalate"],
    linkedAnalysisIds: ["kb-communication-conflict", "kb-attachment-regulation"],
    signals: [
      {
        pattern: /吵架|争吵|冲突|指责|道歉|修复|冷战|误会|翻旧账|委屈|暂停|不满/i,
        weight: 3.8,
        label: "冲突与修复场景",
      },
    ],
    sourceRefs: [
      "practical/万能吵架技巧：理性冲突处理指南.md",
      "knowledge/07-沟通冲突与修复.md",
    ],
    content: [
      "提不满/澄清：具体发生的事（去掉“总是/从不/根本”）+对我的真实影响+当下这一个具体请求。一次只谈一件事。",
      "回应对方的指责：不接气话对骂；先认对方此刻情绪，再拉回具体事情，不急着分对错站队。",
      "想先停一下：明说不是冷战消失+给大概回来继续的时间（如先歇二三十分钟）+到点真回来。",
      "真诚道歉：点清自己具体哪一步没做好+承认给对方的影响+简单说声抱歉+问怎么补或下次怎么做；不加“但是你也……”稀释责任。",
      "禁区：禁翻旧账、贴人标签、语气压人、长篇辩解；禁把客气话写成阴阳怪气的命令。",
    ].join("\n"),
  },
  {
    id: "expr-boundary-refusal",
    title: "边界与体面拒绝",
    phase: "generation",
    allowInCrisis: true,
    priority: 90,
    modes: ALL_MODES,
    stageWeights: {
      work: 2.5,
      friend: 1.5,
      cooling: 0.5,
      dating: 0.5,
    },
    actionTags: ["close", "clarify"],
    linkedAnalysisIds: [
      "kb-consent-boundaries",
      "kb-anti-manipulation",
      "kb-safety-crisis-cn",
    ],
    signals: [
      {
        pattern:
          /拒绝|加班|越界|底线|边界|道德绑架|施压|勒索|隐私|打探|逼我|不舒服|借钱|催婚|强迫|自伤/i,
        weight: 3.8,
        label: "拒绝与护边界场景",
      },
    ],
    sourceRefs: [
      "practical/高情商拒绝他人：体面护边界的实用指南.md",
      "practical/提高气场：从内到外的力量感塑造指南.md",
      "practical/废话文学回复指南：轻松应对各类场景.md",
    ],
    content: [
      "四种拒绝按关系选：①缓冲式（熟人低冲突：先认可请求合理+说自身客观限制+短致歉）；②替代式（需维护的关系：明拒核心要求+给力所能及小替代）；③边界式（过度索取/绑架：不找脆弱借口，直亮长期个人规矩，温和但不晃动）；④延迟式（突发不确定：先说要确认+给明确答复时间，到期必回）。",
      "语气稳：短句、不飘不犹豫、不反复自证解释。无关紧要的寒暄打探（如薪资催婚）可轻松含糊把话转开。",
      "遇自伤逼迫时边界句：明说“我会认真对待你的安全并联系能帮到你的人，但不会用继续关系交换你不伤害自己”。",
      "禁区：禁“再说吧/我看看”留虚假指望；禁过度愧疚；禁在严肃安全议题耍滑。",
    ].join("\n"),
  },
  {
    id: "expr-intimacy-depth",
    title: "共情夸奖与协商",
    phase: "generation",
    suppressInCrisis: true,
    priority: 76,
    modes: ALL_MODES,
    stageWeights: {
      dating: 2.5,
      warming: 1,
      friend: 1,
    },
    actionTags: ["receive", "nudge"],
    linkedAnalysisIds: [
      "kb-relationship-system",
      "kb-money-chores-family",
      "kb-marriage-lifecycle",
    ],
    signals: [
      {
        pattern:
          /难过|受挫|加班累|焦虑|开心|升职|夸|安慰|倾诉|彩礼|家务|带娃|父母|规划/i,
        weight: 3.5,
        label: "共情赞美与协商场景",
      },
    ],
    sourceRefs: [
      "practical/为他人提供情绪价值：温暖且有效的回应指南.md",
      "practical/万能夸人的话术技巧：真诚认可的实用指南.md",
    ],
    content: [
      "对方低落/受挫：先接住当下感受（别急着讲道理或说“这有啥”），可简短带一句自己懂的那点累或留白，最后给轻选项（“想先吐吐槽，还是歇会/一起捋捋？”）。",
      "对方开心/报喜：跟着开心，顺着问具体细节和过程，不泼冷水不抢话头。",
      "真诚夸人：具体小动作/过程细节+显出的好品质+对我的真实影响；夸付出过程，不只夸结果或长相。",
      "聊现实分工（钱/家务/父母）：把“谁没做好”换成“我们怎么排规则”，提一个好试行的小办法。",
      "禁区：禁空泛敷衍（你真棒/加油/别难过）；禁拉踩第三人对比夸；禁未经同意猛灌鸡汤或甩长篇方案。",
    ].join("\n"),
  },
  {
    id: "expr-three-tone-branches",
    title: "三档风格差异",
    phase: "generation",
    multiOptionOnly: true,
    suppressInCrisis: true,
    priority: 50,
    modes: ["coach"],
    stageWeights: {},
    actionTags: ["receive", "deescalate", "tease", "nudge", "invite", "clarify", "close"],
    signals: [],
    sourceRefs: [
      "practical/00-导读与使用分级.md",
      "practical/实战话术编排器：从一句回复到后续分支.md",
    ],
    content: [
      "有真实权衡时拉开三档台词梯度（勿硬造油腻台词）：",
      "-稳健版：措辞平和、留余地、低风险；",
      "-策略/轻撩版：更短更有画面、幽默或留白（不越边界）；",
      "-边界/干脆版：短句直白、清晰不讨好（非羞辱冷暴力）。",
      "toneNotes 只写一句语气差异与为何不违和，别在台词里塞发送时机或后续假设。",
    ].join("\n"),
  },
];
