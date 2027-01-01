/**
 * Pure Chinese export prompt for external AI assistants (ChatGPT / Claude / Gemini / 豆包等).
 * Zero `node:*` dependencies.
 */

export const AI_MEMORY_EXPORT_PROMPT = `请基于你对我的记忆、自定义指令和过往聊天，帮我整理一份适合导入「SeeCue 社交参谋」的记忆档案。

请整理以下两部分内容：
1. 我在日常人际聊天与社交沟通中的表达风格、核心性格画像、生活兴趣和真实高光回复示例；
2. 我在聊天中提过或常联系的具体联系人，以及你确定记住的 TA 的特征、共同记忆和相处经验。

请严格遵守以下要求：
- 只提取日常社交与人际沟通风格，过滤掉写代码、办公排版、Markdown 分点、工作汇报等工作/编程指令偏好；
- 只写你确定记住的内容，没有记忆的字段请留 "" 或 []，严禁猜测、补全或编造虚构联系人；
- 排除一切高敏隐私信息（身份证号、手机号、银行卡号、密码、验证码、详细门牌地址等）；
- 只输出单个 \`\`\`json ... \`\`\` 代码块，不要在代码块前后添加多余解释，字段严格遵循下方 \`seecue_ai_memory_v1\` 格式：

\`\`\`json
{
  "schema": "seecue_ai_memory_v1",
  "sourceAi": "填写你的名称，例如 ChatGPT / Claude / Gemini / 豆包",
  "selfProfile": {
    "surfaceStyle": {
      "sentenceLength": "平时发消息的句子长短习惯",
      "punctuationHabit": "标点和断句习惯",
      "catchphrases": ["常说的口癖或语气词"],
      "emojiHabit": "表情或 emoji 使用习惯",
      "chunkingHabit": "习惯一次发一段还是拆成多条短消息"
    },
    "corePersona": {
      "humorStyle": "幽默方式，例如冷幽默、轻微自嘲、爱吐槽",
      "expressionBoundary": "聊天分寸与边界，例如不讨好、不急于解释",
      "socialVibe": "整体给人的社交气质关键词"
    },
    "antiPatterns": ["我绝对不想说出的话或讨厌的表达方式"],
    "lifeProfile": {
      "interests": ["日常兴趣爱好"],
      "lifestyle": "生活方式与作息习惯",
      "appearanceAndStyle": "穿搭审美与外在气质",
      "publicExpressionStyle": "在朋友圈/社媒上的表达特点",
      "publicImpression": "给人的第一印象",
      "valueHighlights": ["看重的事或闪光点"],
      "selfBioSummary": "一句话自我概括"
    },
    "styleSamples": [
      {
        "scenarioTag": "场景标签，如 破冰 / 接梗 / 拒绝",
        "contextPrompt": "对方当时说的话或情境",
        "myActualReply": "我真实的回复",
        "whyItWorks": "这句回复的风格要点（可选）"
      }
    ]
  },
  "contacts": [
    {
      "nickname": "联系人称呼或备注名",
      "relationshipStage": "枚举之一: initial | warming | flirting | cooling | dating | work | friend",
      "currentGoal": "我目前和 TA 的相处目标（可选）",
      "summaryNote": "简短备注（可选）",
      "traits": [
        {
          "category": "枚举之一: interest | aesthetic | personality | comm_style | boundary | background",
          "traitKey": "特征名称，如 饮食偏好",
          "traitValue": "具体特征内容",
          "evidence": "简短记忆依据（可选）"
        }
      ],
      "memoryFacts": [
        {
          "category": "枚举之一: preference | event | schedule | person | taboo",
          "factText": "具体记住的一件小事或事实",
          "importance": 3
        }
      ],
      "episodicLessons": [
        {
          "polarity": "枚举之一: positive | negative",
          "scenarioTag": "场景标签",
          "triggerAction": "当时做了什么或说了什么",
          "targetReaction": "TA 的反应",
          "actionableRule": "以后相处时可直接照做的经验规则"
        }
      ]
    }
  ]
}
\`\`\``;
