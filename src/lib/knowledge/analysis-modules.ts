import type { AnalysisKnowledgeModule } from "./types";

const ALL_MODES = ["coach", "sandbox", "postmortem"] as const;

export const ANALYSIS_MODULES: readonly AnalysisKnowledgeModule[] = [
  {
    id: "kb-safety-crisis-cn",
    title: "安全危机与求助",
    phase: "analysis",
    priority: 1000,
    modes: ALL_MODES,
    stageWeights: {},
    strongSignals: [
      {
        pattern:
          /掐脖|家暴|殴打|持刀|拿刀|武器|堵门|抢手机|不让出门|不准出门|关起来/i,
        weight: 6,
        label: "暴力或限制自由",
      },
      {
        pattern:
          /强奸|性侵|强迫发生|灌醉.{0,6}上床|偷偷摘套|私密(?:照|视频).{0,8}(?:曝光|发|威胁)|裸照.{0,8}(?:曝光|勒索)/i,
        weight: 6,
        label: "性胁迫或私密影像威胁",
      },
      {
        pattern:
          /偷装定位|偷拍|堵(?:在)?(?:公司|楼下|家门口)|跟踪我|换号骚扰|盗号/i,
        weight: 5.5,
        label: "跟踪骚扰与定位",
      },
      {
        pattern:
          /割腕|跳楼|自残|自杀|不想活了|杀你的(?:狗|猫|宠物)|一起死|拉你垫背/i,
        weight: 6,
        label: "自伤或伤人威胁",
      },
      {
        pattern:
          /没收(?:工资|银行卡|身份证)|不准工作|隔离亲友|强迫(?:借钱|贷款|背债)/i,
        weight: 5.5,
        label: "控制与经济胁迫",
      },
      {
        pattern: /杀猪盘|裸聊勒索|解冻费|虚拟币.{0,6}带单|博彩|网赌/i,
        weight: 6,
        label: "婚恋诈骗或勒索",
      },
    ],
    weakSignals: [
      {
        pattern: /摔东西|推搡|查手机密码|不许见朋友|磨到同意|明确拒绝后.{0,6}纠缠/i,
        weight: 2.5,
        label: "边界侵蚀预警",
      },
    ],
    requiredForCrisis: true,
    sourceRefs: [
      "knowledge/17-中国法律安全与危机转介.md",
      "knowledge/05-PUA操控与伦理替代.md",
      "knowledge/09-在线约会与数字关系.md",
    ],
    content: [
      "遇六类信号立即升级安全危机：①殴打、掐脖、堵门、抢手机、摔砸或武器威胁；②强迫性行为、趁意识不清实施、私密影像威胁；③跟踪、骚扰、偷装定位、冒充登录或堵截；④隔离亲友、限制工作、没收收入、强迫债务；⑤以伤害自己/对方/亲友/宠物迫使复合或服从；⑥违背分手边界升级接触与威胁。严禁用“太爱”“依恋焦虑”“双方都有错”淡化，禁设双人沟通练习。",
      "《反家庭暴力法》覆盖身体及经常性谩骂、恐吓等精神侵害，共同生活者参照适用；可向法院申请人身安全保护令（原则上受理后 72 小时内裁定，紧急情况 24 小时内）。2025年最高法案例确认持刀自残威胁造成恐惧等可能构成精神暴力。",
      "行动：现实危险优先离开并拨 110，医疗急症拨 120；告知可信人、备齐证件现金药物、排查共享定位；不激怒对方取证。自伤威胁须当真但不靠恋爱救人，不承诺保密、不单独赴险。婚恋诈骗/裸聊勒索立即止付存证报警。地方服务与热线须通过当地政府、妇联或司法行政机关官方渠道核实。",
    ].join("\n"),
  },
  {
    id: "kb-attachment-regulation",
    title: "依恋与情绪调节",
    phase: "analysis",
    priority: 82,
    modes: ALL_MODES,
    stageWeights: {
      flirting: 1,
      cooling: 2.5,
      dating: 2,
      work: -3,
      friend: -1,
    },
    strongSignals: [
      {
        pattern: /依恋焦虑|依恋回避|恐惧回避|安全感|怕被抛弃|怕亲密/i,
        weight: 5,
        label: "依恋模式议题",
      },
      {
        pattern: /追问.{0,6}沉默|追逐.{0,4}撤退|情绪崩溃|内耗|上头|已读不回/i,
        weight: 4,
        label: "追逃或情绪波动",
      },
    ],
    weakSignals: [
      {
        pattern: /焦虑|回避|冷战|秒回|压迫感|委屈|失控|黏人|忽远忽近/i,
        weight: 2.2,
        label: "依恋与情绪线索",
      },
    ],
    traitHints: [/敏感|回避|慢热|怕冷|需要空间|安全感/i],
    sourceRefs: ["knowledge/03-依恋理论与情绪调节.md"],
    content: [
      "依恋非固定人格，而是焦虑（怕被拒、过度索保证）与回避（不适脆弱、压力下淡化需要或拉远）双连续维度；安全型受伴侣与压力影响，禁凭单次冷淡贴标签。",
      "典型陷阱是“焦虑追逐—回避撤退”：追问→沉默→撤退被读成不爱→追逐升级→被读成控制→撤退加剧；另有一种“双方撤退”，看似不吵但长期回避核心问题（安静≠安全）。",
      "调节：先识别触发（消息间隔触发不安≠事实证明），先降唤醒再谈。焦虑方把抗议改为具体有限请求，保留外部支持，同时观察对方是否长期可靠（自我调节≠容忍失联/欺骗）。回避方先确认影响再谈事实，需空间必给返回时间。禁区：禁用依恋标签骂人、替暴力/出轨开脱，或故意忽冷忽热激活焦虑。",
    ].join("\n"),
  },
  {
    id: "kb-communication-conflict",
    title: "冲突降温与修复",
    phase: "analysis",
    priority: 88,
    modes: ALL_MODES,
    stageWeights: {
      cooling: 2,
      dating: 2,
      work: 1,
      friend: 0.5,
    },
    strongSignals: [
      {
        pattern: /吵架|争吵|冲突|翻旧账|冷战|情绪淹没|谈不拢|怎么道歉|修复关系/i,
        weight: 5,
        label: "明确冲突与修复",
      },
      {
        pattern: /你总是|你从来不|每次都这样|懒得跟你说|讲不通/i,
        weight: 4.5,
        label: "指责与极端化表达",
      },
    ],
    weakSignals: [
      {
        pattern: /道歉|误会|沟通|委屈|讲道理|听不进去|生气|烦了|语气冲|暂停/i,
        weight: 2.2,
        label: "沟通摩擦线索",
      },
    ],
    traitHints: [/直球|易怒|讨厌说教|怕吵架|冷处理/i],
    sourceRefs: [
      "knowledge/07-沟通冲突与修复.md",
      "knowledge/18-实用练习与对话卡.md",
    ],
    content: [
      "目标不是零冲突，而是避免情绪淹没、打破要求—撤退并完成修复。冲突先分五类：信息误解（澄清）、可解决问题（定方案）、持续差异（管理）、核心不兼容（需选择）、权力与安全问题（停用普通协商）。",
      "对话五步：①约时间与目标（不在赶时间/醉酒/失控时谈）；②软启动（具体事实—感受/影响—需要—请求，禁“我感到”后接指控）；③高质量倾听（复述→确认感受→探问，确认≠全盘同意）；④把“你对我错”改为共同面对的张力；⑤试行可控小方案。",
      "暂停四要素：明说非惩罚/消失、给返回时间、暂停期降唤醒不写控诉长文、按约返回。有效道歉五要素：具体行为、承认影响（不加“但是你也”）、表达遗憾、问如何修补、落实改变。",
    ].join("\n"),
  },
  {
    id: "kb-investment-exit",
    title: "投入失衡与止损",
    phase: "analysis",
    priority: 86,
    modes: ALL_MODES,
    stageWeights: {
      cooling: 2.5,
      initial: 0.5,
      warming: 0.5,
      flirting: 1,
      work: -1,
    },
    strongSignals: [
      {
        pattern:
          /止损|降级投入|单方面|都是我主动|备胎|吊着我|放鸽子|放弃还是继续|值不值得/i,
        weight: 5,
        label: "投入失衡与退出",
      },
      {
        pattern: /每次都说忙|取消了?没重约|敷衍我|忽冷忽热|不回消息/i,
        weight: 4.5,
        label: "持续低互惠",
      },
    ],
    weakSignals: [
      {
        pattern: /冷淡|敷衍|忙|晚回|没下文|热情退|累了|单边|退出/i,
        weight: 2.2,
        label: "降温线索",
      },
    ],
    traitHints: [/慢热|被动|失约|敷衍|忙/i],
    sourceRefs: [
      "practical/关系投入失衡：互惠判断、降级投入与退出决策.md",
    ],
    content: [
      "无“几小时不回=不爱”万能阈值。先分四区：①互惠但节奏不同（解释原因、给替代时间、能兑现→协商节奏）；②证据不足（早期/压力期→做一次能产新信息的主动）；③持续失衡（长期单方发起、受好处却避回应、反复失约不修→停加码降级）；④明确拒绝或危险（停推进或启动安全）。",
      "一页事实账只记近期“发起/兑现/回应/修复/边界”，分列“已发生/我的解释/未知”。行动阶梯：轻量推进或澄清→绑事件型观察窗口（如下次约见是否兑现，非天天数天）→无改善则降级投入。",
      "自检：“若对方没追来，这步对我仍有利吗？”否则是拿退场包装操控。触及预设停止线（再无解释失约、澄清后仍回避、再越界、失眠欠债）则退出；无法断联者转必要简短可留痕事务沟通。",
    ].join("\n"),
  },
  {
    id: "kb-attraction-pacing",
    title: "吸引与互动节奏",
    phase: "analysis",
    priority: 78,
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
    strongSignals: [
      {
        pattern:
          /心动|表白|追求|第一次见面|约会|邀约|咖啡|吃饭|看电影|牵手|肢体接触|确定关系/i,
        weight: 4.5,
        label: "吸引推进与约见",
      },
    ],
    weakSignals: [
      {
        pattern: /喜欢|主动|矜持|推进|互惠|冷场|破冰|开场|约出来|见面/i,
        weight: 2,
        label: "启动互动线索",
      },
    ],
    traitHints: [/咖啡|探店|看展|喜欢主动|慢热|好感/i],
    suppressInCrisis: true,
    sourceRefs: [
      "knowledge/06-吸引约会与关系启动.md",
      "practical/主动表达、第一次见面与自然接触.md",
    ],
    content: [
      "吸引含行动者效应、伴侣效应与独特关系效应，无公式可替真实互惠。启动四能力：可接近性、好奇非审讯（问—听—回应—分享）、清晰低压力表达兴趣、承受不确定与拒绝。",
      "互惠看趋势：主动发起、回复延展、记得细节、愿排线下时间、平和待边界；低互惠为长期单方发起、深夜/有求才找、取消不重约。无明拒或不适时默认至少主动一次；常见异性语境下主动度校准可被个人偏好覆盖，绝不自动升级肢体接触。",
      "节奏：初识→多次约会观察守时/待人/前任观→亲密前谈边界/避孕/隐私→定义排他期待→长期评估。含糊拒具体时间不连环追问，隔期可换时间再邀一次；两次无替代且低投入再降级；明拒即停。",
    ].join("\n"),
  },
  {
    id: "kb-digital-dating",
    title: "线上沟通与防误判",
    phase: "analysis",
    priority: 74,
    modes: ALL_MODES,
    stageWeights: {
      initial: 1.5,
      warming: 1,
      flirting: 1,
      cooling: 1,
      dating: 0.5,
    },
    strongSignals: [
      {
        pattern:
          /约会软件|探探|soul|hinge|bumble|匹配|资料页|ghosting|幽灵|面包屑|breadcrumbing|爱情轰炸|situationship|聊天K线|查手机|开定位/i,
        weight: 4.8,
        label: "线上约会与数字现象",
      },
    ],
    weakSignals: [
      {
        pattern: /网聊|网恋|截图|表情包|句号|语气|语音|打电话|App|已读|轮回/i,
        weight: 2,
        label: "媒介局限线索",
      },
    ],
    sourceRefs: [
      "knowledge/09-在线约会与数字关系.md",
      "practical/ChatLab聊天记录分析适配.md",
    ],
    content: [
      "线上放大选择感与诈骗风险。资料页“理想但真实”，不公开住址、单位、证件与固定路线；年龄婚育与关系目标造假会破坏有效同意。建基本信任后早转公开低风险见面（自备交通、告朋友、控酒）。",
      "文字缺语气与即时修复，易把短句/延迟/句号脑补为冷漠；分歧优先语音降温，忌用几十屏文字做“关系审判”。分析记录严格区分“可见原文/顺序/间隔”与“不可断定的语气表情/内心独白”。",
      "Ghosting(无说明断联)、Breadcrumbing(偶给希望)、Orbiting(断联但点赞)、Love bombing(须叠加快速承诺/越界/孤立才高危)、Situationship(核心在知情同意)仅作描述非诊断。强迫查手机/开定位属数字控制；聊天K线/RSI未经验证，禁判爱意。",
    ].join("\n"),
  },
  {
    id: "kb-consent-boundaries",
    title: "同意边界与亲密尊重",
    phase: "analysis",
    priority: 90,
    modes: ALL_MODES,
    stageWeights: {
      dating: 1.5,
      work: 1,
      friend: 0.5,
    },
    strongSignals: [
      {
        pattern:
          /同意|边界|底线|避孕|安全套|私密照|性欲|接吻|身体接触|不舒服|躲开|道德绑架|强迫/i,
        weight: 4.8,
        label: "同意或边界议题",
      },
    ],
    weakSignals: [
      {
        pattern: /拒绝|隐私|喝酒|醉|亲密|越界|逼我|要求|不情愿/i,
        weight: 2.2,
        label: "边界摩擦线索",
      },
    ],
    traitHints: [/边界|底线|慢热|怕冒犯|注重隐私/i],
    sourceRefs: [
      "knowledge/08-同意边界性与亲密.md",
      "practical/主动表达、第一次见面与自然接触.md",
    ],
    content: [
      "有效同意五要素：清楚、持续、自由（无威胁/内疚/权力压迫）、有能力（清醒）、可撤回。沉默、僵住、过往同意、关系身份、穿着或收礼均不等同同意；羞涩≠拒绝也≠愿意，须看靠近或口头回应。",
      "边界 vs 控制：边界说明“我会参与什么、如何保护自己”（辱骂即结束当次对话）；控制规定“你必须怎样否则我惩罚你”（不许见异性否则查手机）。嫉妒包装成边界仍属控制。",
      "性沟通六议题：可接受/拒绝清单、避孕生育、检测保护、疼痛不适差异、私密影像（默认不拍不传）、排他定义（含线上）。性欲差异需看自发/回应性与压力健康因素。高危信号：分手/自伤/隐私逼迫、趁醉推进、偷摘套、未经同意拍私密照、“磨到同意”。",
    ].join("\n"),
  },
  {
    id: "kb-anti-manipulation",
    title: "操控识别与反PUA",
    phase: "analysis",
    priority: 92,
    modes: ALL_MODES,
    stageWeights: {
      flirting: 0.5,
      cooling: 1,
      dating: 1,
    },
    strongSignals: [
      {
        pattern:
          /PUA|煤气灯|gaslight|打压|Neg|服从性测试|推拉|假未来|时间桥|洗脑|情感勒索|操控|冷读|沉默惩罚|孤立/i,
        weight: 5.5,
        label: "操控或PUA信号",
      },
    ],
    weakSignals: [
      {
        pattern: /贬低|嫉妒|预选|慕强|拿下|你太敏感|想太多|凭什么|欠我的|愧疚/i,
        weight: 2.3,
        label: "潜在施压话术",
      },
    ],
    traitHints: [/强势|爱打压|否认事实|冷暴力|敏感/i],
    sourceRefs: [
      "knowledge/05-PUA操控与伦理替代.md",
      "knowledge/20-经典社交体系的机制、证据与风险边界.md",
    ],
    content: [
      "拆分PUA：社交训练可伦理学习；套路搭讪、情绪操控、胁迫暴力必须阻止。十大操控：Neg贬低换认可、推拉（间歇性强化造焦虑）、服从性测试、造嫉妒、假未来换投入、孤立亲友、煤气灯（否认事实扭记忆）、沉默惩罚（≠约定暂停）、性施压、财务控制。",
      "驳斥危险信念：“拒绝是测诚意”（错，即当前不愿）；“打压筛高傲”（实筛容忍不尊重者）；“先认真就输”（互惠变博弈）；“被激怒说明在乎”（强反应≠爱）；“技术对能拿下任何人”（否主体性与退出权）。",
      "冷读多靠Barnum泛化、Rainbow Ruse双面话术、Fishing套话、Hot Reading偷查资料。自检：越来越怕说不？不断让步换偶尔温柔？总被说“你太敏感”？被要求保密/远离亲友？后两项叠加威胁跟踪即转安全危机。",
    ].join("\n"),
  },
  {
    id: "kb-social-systems-ethics",
    title: "互动结构与排错",
    phase: "analysis",
    priority: 66,
    modes: ALL_MODES,
    stageWeights: {
      initial: 1.5,
      warming: 1,
      flirting: 1.5,
      work: -4,
      friend: -3,
    },
    strongSignals: [
      {
        pattern:
          /自然流|Blueprint|蓝图|Mystery|迷男|M3|废测|废物测试|展示面|Frame|框架|DHV|IOI|自我监控/i,
        weight: 5,
        label: "经典社交概念",
      },
    ],
    weakSignals: [
      {
        pattern: /背稿|紧张|卡顿|阶段错位|太用力|接不住|冷场复盘/i,
        weight: 2,
        label: "表达卡顿线索",
      },
    ],
    suppressInCrisis: true,
    sourceRefs: [
      "knowledge/20-经典社交体系的机制、证据与风险边界.md",
      "practical/自然流、内在状态与结构化互动：伦理能力转译.md",
    ],
    content: [
      "对Blueprint、Mystery与自然流剥离神秘公式包装，只保留可观察、可纠正、可退出的能力。",
      "内在状态：区分场景自信与整体自我价值；减少“TA现在喜不喜欢我”的过度自我监控；允许紧张，缩小到单一过程目标（清楚表达/提下一步/尊重反馈）。“无反应”转译为情绪稳定非冷暴力；“展示价值”转译为真实生活可见非炫耀。",
      "三层排错一次只修一层：①结构（阶段任务错位，如对方难过却调情）；②素材（是否源自现场/真实信息而非背稿）；③表达（长度、强度、时机、连发）。IOI=互惠趋势，DHV=真实生活，Qualification=平等了解适配，Frame=清晰边界，严禁伪造时间限制。替代读心用“观察事实+暂定假设+邀纠正”。",
    ].join("\n"),
  },
  {
    id: "kb-breakup-betrayal",
    title: "分手背叛与复合",
    phase: "analysis",
    priority: 89,
    modes: ALL_MODES,
    stageWeights: {
      cooling: 1.5,
      dating: 1,
      work: -3,
      friend: -2,
    },
    strongSignals: [
      {
        pattern:
          /分手|离婚|出轨|背叛|第三者|小三|偷吃|复合|前任|挽回|原谅|宽恕|失恋|监控前任/i,
        weight: 5.2,
        label: "分手背叛或复合",
      },
    ],
    weakSignals: [
      {
        pattern: /断联|拉黑|删除好友|和解|撒谎|欺骗|走不出来|想念前任|结束关系/i,
        weight: 2.3,
        label: "关系破裂线索",
      },
    ],
    sourceRefs: [
      "knowledge/15-分手背叛与关系修复.md",
      "knowledge/18-实用练习与对话卡.md",
    ],
    content: [
      "继续关系需双方同意，结束任一方可定，不需先判对方是坏人。无安全风险时体面分手六步：安全私密场合、明确结论不造谈判假象、简述主因不列罪状、允许情绪但不撤回边界、交接物品财务宠物社媒、不用“以后也许”缓内疚；有暴力/跟踪/自伤/报复风险优先公共场所或远程。",
      "反复监控前任社媒加重痛苦；复联无拉黑且情绪稳时可做一次轻量联系并设停止线。复合五检：问题准确命名、有持续行为证据（非口头承诺）、核心条件已变、双方自由选择、能建新规则。暴力关系“蜜月期”≠修复。",
      "背叛三阶段：①稳定（停越界、护健康财务、不报复）；②理解（解释≠开脱）；③重建或结束（诚实透明、对触发有耐心）。宽恕、和解、继续伴侣关系是三件事，无人有权逼迫原谅。",
    ].join("\n"),
  },
  {
    id: "kb-marriage-lifecycle",
    title: "长期关系与婚姻",
    phase: "analysis",
    priority: 76,
    modes: ALL_MODES,
    stageWeights: {
      dating: 2,
      work: -3,
      friend: -2,
    },
    strongSignals: [
      {
        pattern:
          /结婚|婚前|婚姻|领证|同居|孕期|产后|怀孕|育儿期|空巢|退休|离婚冷静期|民法典|婚姻登记|全国通办/i,
        weight: 5,
        label: "婚姻与生命周期",
      },
    ],
    weakSignals: [
      {
        pattern: /未来规划|见家长|定下来|承诺|长期关系|孩子|生娃|养老/i,
        weight: 2.2,
        label: "长期承诺线索",
      },
    ],
    sourceRefs: [
      "knowledge/11-婚姻家庭与生命周期.md",
      "knowledge/13-现代婚姻变迁史.md",
    ],
    content: [
      "婚姻同为法律身份、生活合作、亲密关系与家族连接。婚前十必谈：婚姻意义、忠诚边界(含线上)、金钱债务、婚育照护、家务分工、双方家庭、城市职业、性与健康、冲突求助、退出安排。",
      "五阶段任务：①初婚/同居（建“我们怎么做事”，不盲拷原生家庭）；②成为父母（元分析示孕期至产后满意度常降，预设夜班照护/恢复/祖辈边界/产后抑郁识别）；③学龄青春期（教育分歧不互相否定）；④中年夹层（防默认照护失衡）；⑤空巢退休（重议空间与医疗财产）。防三角化（拉孩子/父母站队）与角色僵化。",
      "制度提醒（截至2026-07）：协议离婚30日冷静期仅限民政协议离婚，不适用诉讼；2025-02解释二涉房产出资与打赏赠与等；2025-05条例取消户籍限制免户口簿。重大资产争议须询执业律师。",
    ].join("\n"),
  },
  {
    id: "kb-money-chores-family",
    title: "财务家务与家庭",
    phase: "analysis",
    priority: 80,
    modes: ALL_MODES,
    stageWeights: {
      dating: 1.5,
      work: -2,
      friend: -2,
    },
    strongSignals: [
      {
        pattern:
          /彩礼|嫁妆|买房|房产|债务|AA制?|上交工资|家务|谁洗碗|带娃|公婆|岳父|岳母|婆媳|原生家庭|催婚|隐形劳动/i,
        weight: 5,
        label: "财务家务或双方家庭",
      },
    ],
    weakSignals: [
      {
        pattern: /钱|财务|工资|花销|父母|孝顺|公平|做饭|打扫|育儿|出钱|生活费/i,
        weight: 2.2,
        label: "现实协作线索",
      },
    ],
    sourceRefs: [
      "knowledge/12-金钱家务育儿与双方家庭.md",
      "knowledge/14-社会发展与家庭变迁.md",
    ],
    content: [
      "谈钱本质谈公平与责任。AA或上交无定式，重在透明、自愿、计入照护劳动与独立退出权。财务四层：信息（收入债务赡养风险）、日常、长期（房育养老保险应急金）、权力（决策与独立额度）；禁断供、强迫借贷、藏债转产。",
      "家务四类劳动：执行、认知（发现计划提醒）、情绪（维系亲属）、责任（出事兜底）。“你叫我我就做”会把管理成本甩给对方；建议整项所有权（含计划采购执行收尾），定期复盘谁休息更少。",
      "共育≠母职+协助。亲属边界：各自优先沟通自己父母；重大承诺伴侣内先对齐；不让父母做裁判。公平三态：平等、比例、需要（向生病/产后/高压倾斜），须动态切换。老龄化与双职工压力应作为共同问题组队应对。",
    ].join("\n"),
  },
  {
    id: "kb-diversity-bias",
    title: "多元关系去偏见",
    phase: "analysis",
    priority: 72,
    modes: ALL_MODES,
    stageWeights: {},
    strongSignals: [
      {
        pattern:
          /同性|拉拉|gay|les|双性恋|跨性别|非二元|出柜|开放关系|非单偶|CNM|多边关系|二婚|继父母|带娃|残障|慢病|年龄差/i,
        weight: 5,
        label: "多元关系处境",
      },
    ],
    weakSignals: [
      {
        pattern: /离异|门当户对|农村|城里|异地|男人都|女人都|女人天生|大我|小我/i,
        weight: 2.2,
        label: "刻板印象或差异压力",
      },
    ],
    sourceRefs: ["knowledge/16-多元关系与反刻板印象.md"],
    content: [
      "尊重、同意、回应性、公平与修复跨群体共通，但须看见特定制度与文化压力，既防“爱都一样”忽视处境，也防贴标签。",
      "性少数关系：留意出柜节奏与安全、家庭职场歧视、缺法律承认时的医疗财产安排；元分析提示性少数压力（含内部化污名）会从外部渗入关系，先区分外部压力与个人互动。双方同意的非单偶（CNM）与出轨核心差别在相关各方知情同意，须核告知范围、时间资源、性健康与是否被迫开放。",
      "明显年龄差须审经济/经验/退出权是否失衡；残障慢病忌去性化或幼儿化，分清伴侣与照护角色；再婚继亲不逼孩子秒认父母。反刻板：把“男人都/离异复杂”改问“具体谁做了什么？压力来自内外？退出权是否对等？”",
    ].join("\n"),
  },
  {
    id: "kb-relationship-system",
    title: "关系评估与人格",
    phase: "analysis",
    priority: 70,
    modes: ALL_MODES,
    stageWeights: {
      initial: 0.5,
      warming: 0.5,
      dating: 1.5,
      cooling: 0.5,
    },
    strongSignals: [
      {
        pattern:
          /MBTI|INTJ|INTP|ENTJ|ENTP|INFJ|INFP|ENFJ|ENFP|ISTJ|ISFJ|ESTJ|ESFJ|ISTP|ISFP|ESTP|ESFP|人格匹配|三观不合|高攀|配不上|二选一/i,
        weight: 4.8,
        label: "人格或匹配评估",
      },
      {
        pattern: /合适吗|该不该选|值不值得选|感知伴侣回应性|被理解/i,
        weight: 4,
        label: "关系系统评估",
      },
    ],
    weakSignals: [
      {
        pattern: /性格|三观|价值观|匹配|条件|分数|对比|选择|I人|E人|T人|F人/i,
        weight: 2.2,
        label: "性格与匹配线索",
      },
    ],
    sourceRefs: [
      "knowledge/02-亲密关系心理学总论.md",
      "knowledge/04-MBTI人格与匹配.md",
    ],
    content: [
      "按脆弱性—压力—适应看个体、双人过程、情境压力与制度四层系统。亲密核心是“感知伴侣回应性”（理解处境+确认感受+传递关心）与对好消息的积极回应。Joel 2020纵向研究显示当前质量五大观察点：承诺感、真诚欣赏、性满意度、感知对方满意、冲突修复（不保预测未来）。",
      "选人区分“高分但不可得”与“略低但互惠稳”；主观分仅代表当下偏好非人的价值；权力越不对称越需防控制。",
      "MBTI仅作初始沟通假设，禁预测忠诚/结局或宣称黄金配对。把标签转协商：I人→连续社交多久会累、独处通知；T人→冲突先要共情还是方案。匹配优先级：核心价值→关系能力→情境兼容→真实吸引→双方意愿。",
    ].join("\n"),
  },
  {
    id: "kb-love-philosophy",
    title: "关系价值与自由",
    phase: "analysis",
    priority: 62,
    modes: ["coach", "postmortem"],
    stageWeights: {
      dating: 1,
      cooling: 0.5,
      work: -3,
      friend: -2,
    },
    strongSignals: [
      {
        pattern: /什么是爱|爱的意义|失去自我|占有欲|无条件爱|牺牲自己|值不值|爱自己/i,
        weight: 4.5,
        label: "深层价值与意义",
      },
    ],
    weakSignals: [
      {
        pattern: /意义|自由|占有|牺牲|公平|成长|纠结|自我|束缚/i,
        weight: 2,
        label: "价值反思线索",
      },
    ],
    sourceRefs: ["knowledge/10-恋爱哲学.md"],
    content: [
      "成熟关系融合欲望、友爱品格欣赏与关怀；只剩欲望易浮躁，把关怀曲解为无限忍耐则为伤害开脱。",
      "四把尺子：①“我、你、我们”三实体——若“我们”吞没隐私、朋友、职业与退出权，爱已异化为占有；②主体相遇——好奇胜套公式，同意胜征服，真实对话胜读心；③爱与自由共存——承诺珍贵在于双方本可离开却仍自由选择；④传统智慧校准——重责任敬信但防角色压过平等，少强求控局，分清爱与占有。",
      "重大决定前四问：关系让我更自由诚实还是更恐惧狭窄？爱对方本人还是其带来的功能体验？是否以“真爱”遮蔽金钱劳动权力失衡？激烈退去后，友爱敬意与共同实践还剩什么？",
    ].join("\n"),
  },
];
