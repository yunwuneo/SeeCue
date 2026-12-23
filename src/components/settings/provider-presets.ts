export interface AiProviderPresetItem {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  keyUrl: string;
  topUpUrl: string;
}

export const DEEPSEEK_DEFAULT_URL = "https://api.deepseek.com";
export const DEEPSEEK_KEY_URL = "https://platform.deepseek.com/api_keys";
export const DEEPSEEK_TOPUP_URL = "https://platform.deepseek.com/top_up";

export const COMPATIBLE_PROVIDER_PRESETS: readonly AiProviderPresetItem[] = [
  {
    id: "siliconflow",
    label: "硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "deepseek-ai/DeepSeek-V3",
    keyUrl: "https://cloud.siliconflow.cn/account/ak",
    topUpUrl: "https://cloud.siliconflow.cn/expensebill",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "deepseek/deepseek-chat-v3-0324",
    keyUrl: "https://openrouter.ai/keys",
    topUpUrl: "https://openrouter.ai/credits",
  },
  {
    id: "qwen",
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    keyUrl: "https://bailian.console.aliyun.com/",
    topUpUrl: "https://billing-cost.console.aliyun.com/",
  },
  {
    id: "zhipu",
    label: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-plus",
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    topUpUrl: "https://open.bigmodel.cn/finance/overview",
  },
  {
    id: "kimi",
    label: "Kimi",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    keyUrl: "https://platform.moonshot.cn/console/api-keys",
    topUpUrl: "https://platform.moonshot.cn/console/pay",
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    keyUrl: "https://platform.openai.com/api-keys",
    topUpUrl: "https://platform.openai.com/settings/organization/billing",
  },
];

function tryNormalizeOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function findPresetByBaseUrl(
  rawUrl: string
): AiProviderPresetItem | undefined {
  const origin = tryNormalizeOrigin(rawUrl);
  if (!origin) return undefined;
  return COMPATIBLE_PROVIDER_PRESETS.find(
    (item) => tryNormalizeOrigin(item.baseUrl) === origin
  );
}

export function resolveProviderTopUpUrl(rawBaseUrl?: string): string {
  if (!rawBaseUrl?.trim()) return DEEPSEEK_TOPUP_URL;
  const origin = tryNormalizeOrigin(rawBaseUrl);
  if (!origin || origin === "https://api.deepseek.com") {
    return DEEPSEEK_TOPUP_URL;
  }
  return findPresetByBaseUrl(rawBaseUrl)?.topUpUrl || DEEPSEEK_TOPUP_URL;
}
