// Preset interactive sandbox data (fictional characters matching iOS screenshots)

export const STYLES = {
  short: {
    label: '短句连发 · 松弛随性',
    shortLabel: '短句连发·松弛随性',
    hint: '口头禅：笑死 / 确实 / 行吧',
    tags: ['短句连发', '克制点缀', '松弛随性'],
  },
  warm: {
    label: '一条把话说完 · 温和真诚',
    shortLabel: '一条把话说完·温和真诚',
    hint: '爱用语气词：呀 / 哈 / ～',
    tags: ['一条把话说完', '克制点缀', '温和真诚'],
  },
};

export const RISK_MAP = {
  low: { label: '比较稳妥', tone: 'success' },
  medium: { label: '稍微留意', tone: 'warning' },
  high: { label: '容易踩雷', tone: 'danger' },
};

export const FEEDBACK_OPTIONS = ['顺口已发', '确实管用', '不像我会说的', '翻车了'];

export const SCENARIOS = [
  {
    id: 'cafe',
    chip: '周末咖啡馆试探',
    contact: { name: '林夏', monogram: '林', stage: '聊得还行' },
    incoming: '城南那家新开的咖啡馆周五上了新豆子 周末想找个安静地方待会儿',
    coach: {
      temperature: '温和偏积极',
      subtext: '主动抛出地点和时间窗，是个带点开放性的分享信号，在看你怎么接。',
      literal: '她在说城南新咖啡馆上了新豆子，周末想找个安静地方。',
      caution: '「偏好安静文艺空间」目前还是待验证的猜测，邀约宜轻、留白。',
      redFlags: [
        '别连续追问几点去、跟谁去、远不远',
        '别把“想安静待会儿”硬改成正式约会安排',
      ],
      tiers: [
        {
          level: '稳妥',
          tone: 'success',
          strategy: '借豆子共鸣留白',
          bubbles: {
            short: ['浅烘吗', '要是果酸派 我有点心动'],
            warm: ['听起来好舒服呀，如果是浅烘果酸那款，我也挺想去尝尝的～'],
          },
          why: '先接住她分享的细节，不急着推进，给她留出主动邀请的空间。',
        },
        {
          level: '自然',
          tone: 'accent',
          strategy: '顺着话题搭一句',
          bubbles: {
            short: ['那家我路过好几次', '一直没进去 笑死'],
            warm: ['那家我路过好几次一直没进去，你去了记得告诉我值不值得呀'],
          },
          why: '把话题变成你们共同的小事，留一个她会想回的钩子。',
        },
        {
          level: '进取',
          tone: 'warning',
          strategy: '轻轻递个邀约',
          bubbles: {
            short: ['周六下午我也想找地方发呆', '要不拼个桌 各看各的'],
            warm: ['我周六下午也正好想找个地方安静待会儿，要不要一起去？各自看书也很好～'],
          },
          why: '顺着“安静”递邀约，“各看各的”降低了约会感的压力。',
        },
      ],
    },
    sandbox: {
      draft: '周六下午两点我来接你吧？你住哪边？',
      risk: 'medium',
      soundsLike: {
        short: '连抛两个封闭式提问，比你平时短句松弛的节奏急了点。',
        warm: '比你平时商量着来的语气直接，少了点询问感。',
      },
      plus: ['直接回应了她提到的周末计划，主题承接自然'],
      minus: [
        '“我来接你”跳过了对方确认，容易有边界压力',
        '“你住哪边”接近红灯里的查户口倾向',
      ],
      reactions: [
        {
          title: '高兴趣 / 心情不错',
          pct: 35,
          bubbles: ['哈哈不用接啦 我自己过去就行'],
          thinking: '愿意一起去，但觉得被接有点太正式。',
        },
        {
          title: '平淡 / 正常社交状态',
          pct: 45,
          bubbles: ['周末还不太确定耶 看周五加不加班'],
          thinking: '本来只是随口分享，突然敲定时间有点压力。',
          caution: '容易把轻松分享聊成做选择题',
        },
        {
          title: '有点退缩',
          pct: 20,
          bubbles: ['嗯…到时候再说吧'],
          thinking: '问到住址让人下意识收紧距离。',
        },
      ],
      rewrite: {
        short: ['周六下午我大概也在那边', '你要是去了喊我'],
        warm: ['周六下午我可能也会去那边转转，你要是在的话我们可以碰个面～'],
      },
    },
    postmortem: {
      transcript: [
        { who: 'ta', text: '城南那家新开的咖啡馆周五上了新豆子' },
        { who: 'me', text: '是吗 什么豆子' },
        { who: 'ta', text: '埃塞的 周末想找个安静地方待会儿' },
        { who: 'me', text: '那我带你去个超热闹的市集吧', turning: true },
        { who: 'ta', text: '哈哈 再看吧' },
      ],
      turningPoint: '她说“想找个安静地方”之后，你推荐了热闹的市集，温度从积极转为客气。',
      temperature: '积极 → 客气',
      keep: '接住她分享的具体细节（新豆子）比泛泛夸奖更有用',
      avoid: '她提到“安静”时，别推荐热闹的地方',
      memory: '林夏偏好浅烘手冲',
      proposal: { trait: '偏好安静的文艺空间', from: '待验证', to: '已确认' },
    },
  },
  {
    id: 'work',
    chip: '职场礼貌推脱',
    contact: { name: '陈默', monogram: '陈', stage: '工作往来' },
    incoming: '这周五前能帮忙把季度复盘的数据也顺手整理一下吗？就一点点',
    coach: {
      temperature: '客气但带压力',
      subtext: '“顺手”“一点点”在把请求说轻，其实希望你直接答应。',
      literal: '请你周五前额外整理季度复盘数据。',
      caution: '平级协作，拒绝时给个台阶更好处。',
      redFlags: [
        '别只说“没空”不给理由或替代方案',
        '别先答应再拖到最后一天说来不及',
      ],
      tiers: [
        {
          level: '稳妥',
          tone: 'success',
          strategy: '给替代方案',
          bubbles: {
            short: ['周五前有点悬', '我先把模板发你 数你填可以吗'],
            warm: ['这周手上排得比较满，周五前可能整理不完，我先把模板和口径发你，你看行不行？'],
          },
          why: '把边界说清的同时提供最小帮助，显得协作但不吃亏。',
        },
        {
          level: '自然',
          tone: 'accent',
          strategy: '说清边界与时间',
          bubbles: {
            short: ['这周真排满了', '下周一我可以接'],
            warm: ['这周我确实排不开了，下周一开始我可以帮你一起弄，来得及吗？'],
          },
          why: '直接报真实排期，既不硬扛也不生硬。',
        },
        {
          level: '进取',
          tone: 'warning',
          strategy: '换个筹码',
          bubbles: {
            short: ['可以 不过周四那个评审', '你帮我跟老板说挪半天'],
            warm: ['可以帮你整理，不过周四那个评审我可能赶不及，能不能帮我跟老板说一声往后挪半天？'],
          },
          why: '把隐藏成本摆到桌面上，让对方一起权衡优先级。',
        },
      ],
    },
    sandbox: {
      draft: '这不是我负责的吧 你找别人问问',
      risk: 'high',
      soundsLike: {
        short: '短是你的习惯，但少了缓冲词，听起来冷了点。',
        warm: '比你平时温和的说法冷硬很多，不太像你。',
      },
      plus: ['边界表达清楚，没有含糊拖延'],
      minus: [
        '容易被理解成直接推卸',
        '没有替代方案，像顺手把门关上',
      ],
      reactions: [
        {
          title: '尴尬收回',
          pct: 40,
          bubbles: ['哦好的 那我再问问'],
          thinking: '语气偏硬，以后找你协作会先犹豫一下。',
        },
        {
          title: '心里不爽',
          pct: 45,
          bubbles: ['就一点点而已嘛…'],
          thinking: '觉得你不给面子，可能会再施压一轮。',
          caution: '容易把平级沟通演变成僵持',
        },
        {
          title: '干脆理解',
          pct: 15,
          bubbles: ['行 我找小王'],
          thinking: '只认分工边界，不计较措辞。',
        },
      ],
      rewrite: {
        short: ['周五前有点悬', '我先把模板发你 数你填可以吗'],
        warm: ['这周手上排得比较满，周五前可能整理不完，我先把模板和口径发你，你看行不行？'],
      },
    },
    postmortem: {
      transcript: [
        { who: 'ta', text: '这周五前能帮忙整理下季度复盘数据吗？' },
        { who: 'me', text: '这周有点满呀' },
        { who: 'ta', text: '就半小时的事 帮个忙嘛' },
        { who: 'me', text: '那行吧 我晚上弄', turning: true },
        { who: 'ta', text: '太好了 谢啦！' },
      ],
      turningPoint: '对方第二次说“就半小时”时你松口答应了，后面加班到很晚。',
      temperature: '平稳 → 被动',
      keep: '先给替代方案再说边界，对方接受度高',
      avoid: '被二次追问时别临时松口',
      memory: '陈默季度末常临时找人帮忙',
      proposal: null,
    },
  },
  {
    id: 'icebreak',
    chip: '刚认识破冰',
    contact: { name: '周予安', monogram: '周', stage: '刚认识' },
    incoming: '哈哈 今天聊得挺开心的 你平时周末都干嘛呀',
    coach: {
      temperature: '轻松好奇',
      subtext: '在找共同话题，也在给继续聊下去开个口子。',
      literal: '问你周末平时做什么。',
      caution: '刚认识，关于 TA 的印象都还是待验证的猜测。',
      redFlags: [
        '别一口气列完整周末行程，像在填简历',
        '别反问得太快太密',
      ],
      tiers: [
        {
          level: '稳妥',
          tone: 'success',
          strategy: '简单分享 + 抛回',
          bubbles: {
            short: ['看情况 最近在练手冲', '你呢'],
            warm: ['最近周末常在家练手冲咖啡，偶尔出去走走，你呢？平时喜欢做什么～'],
          },
          why: '信息量刚好，顺手把球抛回给 TA。',
        },
        {
          level: '自然',
          tone: 'accent',
          strategy: '留个小钩子',
          bubbles: {
            short: ['上周末刚把一锅咖喱煮糊', '这周想雪耻 笑死'],
            warm: ['上周末试着煮咖喱结果煮糊了，这周还想再挑战一次，你会做饭吗？'],
          },
          why: '一点无伤大雅的小糗事，最容易让人笑着接话。',
        },
        {
          level: '进取',
          tone: 'warning',
          strategy: '顺势约下次',
          bubbles: {
            short: ['周末一般瞎逛', '你有好去处 带我一个'],
            warm: ['周末一般随便逛逛，你要是有喜欢的地方，下次可以带我一起去看看呀～'],
          },
          why: '保持轻松打趣的口吻，把邀约藏在玩笑里。',
        },
      ],
    },
    sandbox: {
      draft: '我周末一般宅着 偶尔出去看看展 你呢',
      risk: 'low',
      soundsLike: {
        short: '节奏和你平时一致，还留了反问口。',
        warm: '简单真诚，加个语气词会更像你。',
      },
      plus: ['自然抛回问题，方便对方接着聊', '提到看展，留出了具体兴趣点'],
      minus: ['可以再具体半句，比如最近想看什么'],
      reactions: [
        {
          title: '接住话题',
          pct: 60,
          bubbles: ['看展！最近有什么好看的吗'],
          thinking: '刚好也有兴趣，很顺地就聊开了。',
        },
        {
          title: '礼貌回应',
          pct: 30,
          bubbles: ['我也差不多 宅着哈哈'],
          thinking: '氛围轻松，没有压力。',
        },
        {
          title: '话题停住',
          pct: 10,
          bubbles: ['哈哈挺好'],
          thinking: '一时没想到怎么往下接。',
        },
      ],
      rewrite: null,
    },
    postmortem: {
      transcript: [
        { who: 'ta', text: '周末平时都干嘛呀' },
        { who: 'me', text: '瞎逛 偶尔做饭 你呢' },
        { who: 'ta', text: '我最近在学做饭 昨天把番茄炒蛋咸哭了' },
        { who: 'me', text: '救命 那你盐放早了 鸡蛋要最后放', turning: true },
        { who: 'ta', text: '学到了！下次试试' },
      ],
      turningPoint: '你接住了 TA 说的“最近在学做饭”，话题从客套转向具体，温度上升。',
      temperature: '客气 → 升温',
      keep: '从对方抛出的小细节往下聊',
      avoid: '别连续自我介绍，盖过对方',
      memory: '周予安最近在学做饭',
      proposal: null,
    },
  },
];
