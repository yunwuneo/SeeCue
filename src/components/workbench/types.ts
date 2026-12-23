import { parseSandboxInputContext } from "@/lib/simulation-utils";
import type {
  SimulationFeedback,
  SimulationMode,
  SimulationRecord,
} from "@/types/domain";

export type WorkbenchScene = "live" | "review";
export type LivePath = "reply" | "draft";
export type MobilePane = "input" | "result";
export type HistoryFilter = "all" | SimulationMode;
export type QuickCueMode = "coach" | "sandbox";

export interface CoachDraft {
  context: string;
  goal: string;
  images: string[];
}

export interface SandboxDraft {
  draft: string;
  background: string;
  worry: string;
  images: string[];
  originSimId?: string;
  originLabel?: string;
}

export interface PostmortemDraft {
  context: string;
  focus: string;
  images: string[];
}

export interface OriginMeta {
  originSimId: string;
  originLabel?: string;
}

export const MODE_LABEL: Record<SimulationMode, string> = {
  coach: "帮我回",
  sandbox: "发前看看",
  postmortem: "聊后复盘",
};

export const HISTORY_MODE_LABEL: Record<SimulationMode, string> = {
  coach: "帮我回",
  sandbox: "发前看看",
  postmortem: "聊后复盘",
};

export const SCENE_HINT: Record<WorkbenchScene, string> = {
  live: "正在聊：贴过来帮你想怎么回，或发前看看反应",
  review: "聊完了：看看哪句变冷了，把经验留下来",
};

export const MODE_HINT: Record<SimulationMode, string> = {
  coach: "贴入对方刚发的话或截图，帮你拟 3 句顺口的回法",
  sandbox: "发之前先看看 TA 可能的反应，避开生硬或踩雷的说法",
  postmortem: "贴上一段聊完或聊冷的对话，理清原因并记住经验",
};

export const POSTMORTEM_FOCUS_CHIPS = [
  "从哪句开始变冷的",
  "我有没有太急或踩雷",
  "有没有错过拉近机会",
  "为什么这次聊得很顺",
] as const;

export const QUICK_CUE_EXAMPLE_CHIPS = [
  {
    label: "对方只回“嗯嗯最近好忙”",
    text: "对方：嗯嗯最近好忙\n（之前聊到周末要不要一起吃饭，隔了半天只回了这句）",
  },
  {
    label: "刚加上想自然开场",
    text: "刚通过好友，还没开始聊。对方朋友圈发了只很可爱的橘猫，也挺喜欢喝手冲。",
  },
] as const;

export const CUE_LOADING_STAGES = {
  coachWithImages: [
    "正在看你贴的聊天截图…",
    "先读懂 TA 这句话里的潜台词和温度…",
    "掂量一下现在说话的分寸…",
    "按你的口吻拟 3 句顺口的回法…",
  ],
  coach: [
    "先读懂 TA 这句话里的潜台词和温度…",
    "掂量一下现在说话的分寸…",
    "按你的口吻拟 3 句顺口的回法…",
  ],
  sandboxWithImages: [
    "正在看你贴的聊天截图…",
    "模拟 TA 看到这句时的第一反应…",
    "帮你看看有没有容易被误会的地方…",
    "顺手准备一版更顺口的改法…",
  ],
  sandbox: [
    "模拟 TA 看到这句时的第一反应…",
    "帮你看看有没有容易被误会的地方…",
    "顺手准备一版更顺口的改法…",
  ],
  postmortemWithImages: [
    "正在看你贴的聊天截图…",
    "顺着对话找情绪变化的那几句…",
    "整理下次可以直接用的经验…",
  ],
  postmortem: [
    "顺着对话找情绪变化的那几句…",
    "看看有没有错过的小信号…",
    "整理下次可以直接用的经验…",
  ],
} as const;

export interface FeedbackOptionItem {
  value: SimulationFeedback;
  label: string;
  dotClass: string;
}

export const FEEDBACK_PREFIX_BY_MODE: Record<SimulationMode, string> = {
  coach: "这次提词",
  sandbox: "这次预演",
  postmortem: "这次复盘",
};

export const FEEDBACK_OPTIONS_BY_MODE: Record<SimulationMode, FeedbackOptionItem[]> = {
  coach: [
    { value: "adopted", label: "用上了", dotClass: "bg-accent" },
    { value: "worked", label: "聊得顺", dotClass: "bg-success-fg" },
    { value: "ooc", label: "不像我", dotClass: "bg-warning-fg" },
    { value: "too_cringey", label: "有点刻意", dotClass: "bg-danger-fg" },
    { value: "backfired", label: "聊凉了", dotClass: "bg-danger-fg" },
  ],
  sandbox: [
    { value: "worked", label: "猜得挺准", dotClass: "bg-success-fg" },
    { value: "adopted", label: "按这版改了", dotClass: "bg-accent" },
    { value: "ooc", label: "改法不像我", dotClass: "bg-warning-fg" },
    { value: "too_cringey", label: "提醒太保守", dotClass: "bg-warning-fg" },
    { value: "backfired", label: "没猜中", dotClass: "bg-danger-fg" },
  ],
  postmortem: [
    { value: "worked", label: "说得很准", dotClass: "bg-success-fg" },
    { value: "adopted", label: "有启发", dotClass: "bg-accent" },
    { value: "ooc", label: "改法不像我", dotClass: "bg-warning-fg" },
    { value: "backfired", label: "没说到点上", dotClass: "bg-danger-fg" },
  ],
};

export const FEEDBACK_OPTIONS: FeedbackOptionItem[] = FEEDBACK_OPTIONS_BY_MODE.coach;

export function getFeedbackOptions(mode: SimulationMode): FeedbackOptionItem[] {
  return FEEDBACK_OPTIONS_BY_MODE[mode];
}

export function isModeInScene(mode: SimulationMode, scene: WorkbenchScene): boolean {
  return scene === "review" ? mode === "postmortem" : mode !== "postmortem";
}

export function getFeedbackDotClass(
  feedback: SimulationFeedback,
  mode?: SimulationMode
): string {
  if (mode) {
    const matched = FEEDBACK_OPTIONS_BY_MODE[mode].find((item) => item.value === feedback);
    if (matched) return matched.dotClass;
  }
  return FEEDBACK_OPTIONS.find((item) => item.value === feedback)?.dotClass ?? "bg-fg-muted";
}

export function getFeedbackLabel(
  feedback: SimulationFeedback,
  mode?: SimulationMode
): string {
  if (mode) {
    const matched = FEEDBACK_OPTIONS_BY_MODE[mode].find((item) => item.value === feedback);
    if (matched) return matched.label;
  }
  return FEEDBACK_OPTIONS.find((item) => item.value === feedback)?.label ?? "已反馈";
}

export function formatShortDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${min}`;
}

export function formatShortTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${min}`;
}

export function getSimulationSummary(sim: SimulationRecord): string {
  const source =
    sim.mode === "sandbox"
      ? parseSandboxInputContext(sim.inputContext).draftMessage
      : sim.inputContext;
  const firstLine = source
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((s) => s.trim())
    .find(Boolean);
  if (firstLine) return firstLine.replace(/\s+/g, " ");
  const normalized = source.replace(/\s+/g, " ").trim();
  return normalized || "截图对话";
}

/** Deterministic warm neutral/terracotta/sage/ochre tint for contact initials */
const AVATAR_TONES = [
  "bg-[#B85032]/14 text-[#8F3A21] dark:bg-[#DF7B5B]/18 dark:text-[#F0A48A]",
  "bg-[#4B637A]/14 text-[#364A5E] dark:bg-[#8FAAC4]/18 dark:text-[#AFC6DC]",
  "bg-[#2B6B4F]/14 text-[#1E513B] dark:bg-[#6FC29A]/18 dark:text-[#96D7B8]",
  "bg-[#96620C]/14 text-[#734A08] dark:bg-[#E6B95E]/18 dark:text-[#EECF88]",
  "bg-[#7A5448]/14 text-[#5D3F35] dark:bg-[#C69C8E]/18 dark:text-[#DFBEB2]",
] as const;

export function getContactAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function getContactInitial(nickname: string): string {
  const trimmed = nickname.trim();
  if (!trimmed) return "TA";
  return Array.from(trimmed)[0]?.toUpperCase() || "TA";
}
