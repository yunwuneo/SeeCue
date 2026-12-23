import { parseSandboxInputContext } from "@/lib/simulation-utils";
import type {
  SimulationFeedback,
  SimulationMode,
  SimulationRecord,
  SimulationRefinementPreset,
} from "@/types/domain";

export type WorkbenchScene = "live" | "review";
export type LivePath = "reply" | "draft";
export type MobilePane = "input" | "result";
export type HistoryFilter = "all" | SimulationMode;

export interface ParsedImageContext {
  text: string;
  imageCount: number;
  expanded: boolean;
}

export interface CoachDraft {
  context: string;
  goal: string;
  images: string[];
  parsedImageContext?: ParsedImageContext | null;
}

export interface SandboxDraft {
  draft: string;
  background: string;
  worry: string;
  images: string[];
  parsedImageContext?: ParsedImageContext | null;
  originSimId?: string;
  originLabel?: string;
}

export interface PostmortemDraft {
  context: string;
  focus: string;
  images: string[];
  parsedImageContext?: ParsedImageContext | null;
  archiveToMemory: boolean;
}

export interface OriginMeta {
  originSimId: string;
  originLabel?: string;
}

export const REFINEMENT_CHIPS: Array<{
  preset: SimulationRefinementPreset;
  label: string;
}> = [
  { preset: "shorter", label: "更简短" },
  { preset: "relaxed", label: "更松弛" },
  { preset: "less_polite", label: "别太客气" },
  { preset: "different_angle", label: "换个方向" },
];

export type ArchiveMemoryState =
  | { status: "idle" }
  | { status: "archiving" }
  | {
      status: "archived";
      sessionId: string;
      alreadyArchived?: boolean;
      messagesCount?: number;
      factsCount?: number;
      lessonsCount?: number;
      proposalsCount?: number;
      extractionError?: string | null;
    }
  | { status: "error"; message: string };

export const MODE_LABEL: Record<SimulationMode, string> = {
  coach: "想怎么回",
  sandbox: "测测草稿",
  postmortem: "对话复盘",
};

export const HISTORY_MODE_LABEL: Record<SimulationMode, string> = {
  coach: "想怎么回",
  sandbox: "测草稿",
  postmortem: "复盘",
};

export const SCENE_HINT: Record<WorkbenchScene, string> = {
  live: "正在聊：想好怎么回，或发前测一测",
  review: "聊完了：看清哪里出了问题，存下经验",
};

export const MODE_HINT: Record<SimulationMode, string> = {
  coach: "贴入对方刚发的话，帮你出 3 档贴合你语气的回法",
  sandbox: "先测测打算发的话会不会踩雷，看对方可能的反应",
  postmortem: "导入聊完或聊崩的记录，找清原因并存下经验",
};

export const POSTMORTEM_FOCUS_CHIPS = [
  "从哪句开始变冷的",
  "我有没有太急或踩雷",
  "有没有错过拉近机会",
  "为什么这次聊得很顺",
] as const;

export interface FeedbackOptionItem {
  value: SimulationFeedback;
  label: string;
  dotClass: string;
}

export const FEEDBACK_PREFIX_BY_MODE: Record<SimulationMode, string> = {
  coach: "这次建议",
  sandbox: "这次排雷",
  postmortem: "这次复盘",
};

export const FEEDBACK_OPTIONS_BY_MODE: Record<SimulationMode, FeedbackOptionItem[]> = {
  coach: [
    { value: "adopted", label: "已采纳", dotClass: "bg-accent" },
    { value: "worked", label: "效果不错", dotClass: "bg-success-fg" },
    { value: "ooc", label: "不像我", dotClass: "bg-warning-fg" },
    { value: "too_cringey", label: "有点油", dotClass: "bg-danger-fg" },
    { value: "backfired", label: "发完聊凉了", dotClass: "bg-danger-fg" },
  ],
  sandbox: [
    { value: "worked", label: "预测很准", dotClass: "bg-success-fg" },
    { value: "adopted", label: "按建议改了", dotClass: "bg-accent" },
    { value: "ooc", label: "改写不像我", dotClass: "bg-warning-fg" },
    { value: "too_cringey", label: "提示太保守", dotClass: "bg-warning-fg" },
    { value: "backfired", label: "实际没猜中", dotClass: "bg-danger-fg" },
  ],
  postmortem: [
    { value: "worked", label: "归因很准", dotClass: "bg-success-fg" },
    { value: "adopted", label: "很有启发", dotClass: "bg-accent" },
    { value: "ooc", label: "替代回法不像我", dotClass: "bg-warning-fg" },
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
  const firstLine = source.replace(/\r\n/g, "\n").split("\n").map((s) => s.trim()).find(Boolean);
  if (firstLine) return firstLine.replace(/\s+/g, " ");
  const normalized = source.replace(/\s+/g, " ").trim();
  return normalized || "截图对话";
}
