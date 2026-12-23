"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  History,
  Image as ImageIcon,
  Info,
  Loader2,
  MessageSquareText,
  RotateCcw,
  ScanSearch,
  Send,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { isAbortError } from "@/lib/ai/client";
import { NAVIGATE_EVENT } from "@/lib/app-nav";
import { cn } from "@/lib/cn";
import { extractImagesFromClipboard } from "@/lib/image-paste";
import { OPEN_SETTINGS_EVENT, openQuickKeyModal } from "@/lib/settings-nav";
import {
  clampString,
  parseSandboxInputContext,
  SIMULATE_LIMITS,
} from "@/lib/simulation-utils";
import {
  ActionMenu,
  Button,
  SegmentedControl,
  type TabItem,
} from "./ui";
import { ImageDropStrip } from "./ImageDropStrip";
import { CoachResult } from "./workbench/CoachResult";
import { SandboxResult } from "./workbench/SandboxResult";
import { PostmortemResult } from "./workbench/PostmortemResult";
import { HistoryDrawer } from "./workbench/HistoryDrawer";
import { SimulationLoadingState } from "./workbench/SimulationLoadingState";
import {
  FEEDBACK_PREFIX_BY_MODE,
  formatShortDateTime,
  formatShortTime,
  getFeedbackOptions,
  isModeInScene,
  MODE_HINT,
  MODE_LABEL,
  POSTMORTEM_FOCUS_CHIPS,
  REFINEMENT_CHIPS,
  type ArchiveMemoryState,
  type CoachDraft,
  type LivePath,
  type MobilePane,
  type OriginMeta,
  type ParsedImageContext,
  type PostmortemDraft,
  type SandboxDraft,
  type WorkbenchScene,
} from "./workbench/types";
import type {
  CoachStrategyOption,
  ContactRecord,
  EpisodicLessonRecord,
  SimulationFeedback,
  SimulationMode,
  SimulationRecord,
  SimulationRefinementPreset,
} from "@/types/domain";

interface SimulationWorkbenchProps {
  isVisible?: boolean;
  contact: ContactRecord;
  simulations: SimulationRecord[];
  lessons?: EpisodicLessonRecord[];
  traitsCount?: number;
  factsCount?: number;
  visionConfigured: boolean;
  deepseekConfigured?: boolean;
  onRefresh: () => Promise<void>;
  onNavigateTab?: (tab: "profile" | "memory") => void;
  onOpenProposals?: () => void;
  onNavigateSelfAnti?: () => void;
}

const SCENE_ITEMS: Array<TabItem<WorkbenchScene>> = [
  { value: "live", label: "实战参谋", icon: MessageSquareText },
  { value: "review", label: "对话复盘", icon: ScanSearch },
];

const LIVE_PATH_ITEMS: Array<TabItem<LivePath>> = [
  { value: "reply", label: "帮我想怎么回" },
  { value: "draft", label: "测测草稿" },
];

const MOBILE_PANE_ITEMS: Array<TabItem<MobilePane>> = [
  { value: "input", label: "填写" },
  { value: "result", label: "结果" },
];

const FIELD_LABEL_CLASS = "flex items-center gap-1.5 text-xs font-medium text-fg-secondary";
const TEXTAREA_BASE_CLASS =
  "w-full resize-none rounded-lg border border-line bg-transparent px-3 py-2.5 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle transition-colors focus:border-accent/50 focus:outline-none";
const INPUT_BASE_CLASS =
  "h-9 max-md:h-11 w-full rounded-lg border border-line bg-transparent px-3 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle transition-colors focus:border-accent/50 focus:outline-none";

function ParsedContextBar({
  parsed,
  onToggle,
  onChangeText,
  onRemove,
}: {
  parsed: ParsedImageContext;
  onToggle: () => void;
  onChangeText: (text: string) => void;
  onRemove: () => void;
}) {
  return (
    <div className="rounded-lg border border-line bg-surface/50 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs text-fg-secondary transition-colors hover:text-fg focus-visible:outline-none"
        >
          {parsed.expanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
          )}
          <ImageIcon className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">
            已保留{" "}
            <span className="tabular-nums">{parsed.imageCount}</span>{" "}
            张截图识别出的文字
          </span>
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label="移除识别文字"
          title="移除识别文字"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-hover hover:text-fg-secondary focus-visible:outline-none"
        >
          <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      {parsed.expanded && (
        <textarea
          rows={4}
          maxLength={SIMULATE_LIMITS.inputContext}
          value={parsed.text}
          onChange={(e) => onChangeText(e.target.value)}
          aria-label="截图识别出的对话文字"
          className="nm-sensitive mt-2 w-full resize-y rounded-md border border-line bg-canvas px-2.5 py-2 text-xs leading-relaxed text-fg focus:border-accent/50 focus:outline-none"
        />
      )}
    </div>
  );
}

function combineInputAndParsed(raw: string, parsed?: ParsedImageContext | null): string {
  const trimmedRaw = raw.trim();
  const trimmedParsed = parsed?.text.trim() || "";
  if (!trimmedParsed) return raw;
  if (!trimmedRaw) return trimmedParsed;
  return `${trimmedRaw}\n\n${trimmedParsed}`;
}

function extractScreenshotTranscript(
  sim: SimulationRecord,
  contactNickname: string
): string {
  const messages = sim.outputJson.sourceMeta?.messages;
  if (messages && messages.length > 0) {
    return messages
      .map((m) => {
        const who =
          m.sender === "self"
            ? "我"
            : m.sender === "target"
              ? contactNickname
              : "系统";
        const quotePart = m.quotedContent ? ` (引用: "${m.quotedContent}")` : "";
        return `${who}${quotePart}：${m.content}`;
      })
      .join("\n")
      .trim();
  }
  const rawText =
    sim.mode === "sandbox"
      ? parseSandboxInputContext(sim.inputContext).chatContext
      : sim.inputContext;
  const marker = "[截图解析出的对话]\n";
  const markerIdx = rawText.indexOf(marker);
  if (markerIdx >= 0) {
    return rawText.slice(markerIdx + marker.length).trim();
  }
  return rawText.trim();
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function SimulationWorkbench({
  isVisible = true,
  contact,
  simulations,
  lessons = [],
  traitsCount = 0,
  factsCount = 0,
  visionConfigured,
  deepseekConfigured = false,
  onRefresh,
  onNavigateTab,
  onOpenProposals,
  onNavigateSelfAnti,
}: SimulationWorkbenchProps) {
  const [scene, setScene] = useState<WorkbenchScene>("live");
  const [livePath, setLivePath] = useState<LivePath>("reply");
  const [mobilePane, setMobilePane] = useState<MobilePane>("input");
  const [historyOpen, setHistoryOpen] = useState(false);

  // Three completely independent drafts
  const [coachDraft, setCoachDraft] = useState<CoachDraft>({
    context: "",
    goal: "",
    images: [],
    parsedImageContext: null,
  });
  const [sandboxDraft, setSandboxDraft] = useState<SandboxDraft>({
    draft: "",
    background: "",
    worry: "",
    images: [],
    parsedImageContext: null,
  });
  const [postmortemDraft, setPostmortemDraft] = useState<PostmortemDraft>({
    context: "",
    focus: "",
    images: [],
    parsedImageContext: null,
    archiveToMemory: true,
  });

  // Simulation execution & derived result state
  const [running, setRunning] = useState(false);
  const [runningMeta, setRunningMeta] = useState<{
    mode: SimulationMode;
    hasImages: boolean;
    isRefining: boolean;
  } | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [activeSimId, setActiveSimId] = useState<string | null>(null);
  const [pendingSim, setPendingSim] = useState<SimulationRecord | null>(null);
  const [originMap, setOriginMap] = useState<Record<string, OriginMeta>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [archiveStates, setArchiveStates] = useState<Record<string, ArchiveMemoryState>>({});
  const [sourceExpanded, setSourceExpanded] = useState(false);

  const sandboxDraftRef = useRef<HTMLTextAreaElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Abort any in-flight request when switching contacts
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [contact.id]);

  // 1-second elapsed timer while running
  useEffect(() => {
    if (!running) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    setElapsedSec(0);
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (!isVisible) {
      setHistoryOpen(false);
    }
  }, [isVisible]);

  useEffect(() => {
    const handleClose = () => {
      setHistoryOpen(false);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, handleClose);
    window.addEventListener(NAVIGATE_EVENT, handleClose);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, handleClose);
      window.removeEventListener(NAVIGATE_EVENT, handleClose);
    };
  }, []);

  useEffect(() => {
    if (pendingSim && simulations.some((s) => s.id === pendingSim.id)) {
      setPendingSim(null);
    }
  }, [pendingSim, simulations]);

  const activeMode: SimulationMode =
    scene === "review" ? "postmortem" : livePath === "draft" ? "sandbox" : "coach";

  const allSims = useMemo(() => {
    if (pendingSim && !simulations.some((s) => s.id === pendingSim.id)) {
      return [pendingSim, ...simulations];
    }
    return simulations;
  }, [pendingSim, simulations]);

  const activeSim = useMemo(() => {
    if (activeSimId) {
      const matched = allSims.find((sim) => sim.id === activeSimId);
      if (matched && isModeInScene(matched.mode, scene)) {
        return matched;
      }
    }
    return allSims.find((sim) => isModeInScene(sim.mode, scene)) ?? null;
  }, [activeSimId, allSims, scene]);

  // Reset source collapsible when switching active simulation
  useEffect(() => {
    setSourceExpanded(false);
  }, [activeSim?.id]);

  const activeOriginSim = useMemo(() => {
    if (!activeSim || activeSim.mode !== "sandbox") return null;
    const meta = originMap[activeSim.id];
    if (!meta) return null;
    return allSims.find((sim) => sim.id === meta.originSimId) ?? null;
  }, [activeSim, originMap, allSims]);

  const activeArchiveState: ArchiveMemoryState = useMemo(() => {
    if (!activeSim) return { status: "idle" };
    const local = archiveStates[activeSim.id];
    if (local) return local;
    const archivedSessionId = activeSim.outputJson.sourceMeta?.archivedSessionId;
    if (archivedSessionId) {
      return {
        status: "archived",
        sessionId: archivedSessionId,
        alreadyArchived: true,
      };
    }
    return { status: "idle" };
  }, [activeSim, archiveStates]);

  const activeSandboxParsed = useMemo(() => {
    if (!activeSim || activeSim.mode !== "sandbox") return null;
    return parseSandboxInputContext(activeSim.inputContext);
  }, [activeSim]);

  const canArchiveActiveSim = useMemo(() => {
    if (!activeSim) return false;
    if (activeSim.mode === "sandbox") {
      return Boolean(activeSandboxParsed?.chatContext.trim());
    }
    return Boolean(activeSim.inputContext.trim());
  }, [activeSim, activeSandboxParsed]);

  const canSubmit = useMemo(() => {
    if (activeMode === "coach") {
      return Boolean(
        coachDraft.context.trim() ||
          coachDraft.images.length > 0 ||
          coachDraft.parsedImageContext?.text.trim()
      );
    }
    if (activeMode === "sandbox") {
      return Boolean(sandboxDraft.draft.trim());
    }
    return Boolean(
      postmortemDraft.context.trim() ||
        postmortemDraft.images.length > 0 ||
        postmortemDraft.parsedImageContext?.text.trim()
    );
  }, [activeMode, coachDraft, sandboxDraft.draft, postmortemDraft]);

  const submitLabel = running
    ? activeMode === "coach"
      ? "正在想…"
      : activeMode === "sandbox"
        ? "正在推演对方反应…"
        : "正在复盘…"
    : activeMode === "coach"
      ? "生成回复"
      : activeMode === "sandbox"
        ? "开始排雷"
        : "开始复盘";

  const focusSandboxDraft = () => {
    window.requestAnimationFrame(() => {
      sandboxDraftRef.current?.focus();
    });
  };

  const handleSceneChange = (nextScene: WorkbenchScene) => {
    setScene(nextScene);
    setError("");
    setFeedbackError("");
  };

  const handleLivePathChange = (nextPath: LivePath) => {
    setLivePath(nextPath);
    setError("");
  };

  const handleCancelRunning = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setRunning(false);
    setRunningMeta(null);
    setElapsedSec(0);
  }, []);

  const handlePasteImages = async (
    e: React.ClipboardEvent,
    targetMode: SimulationMode
  ) => {
    const pasted = await extractImagesFromClipboard(e);
    if (pasted.length === 0) return;
    e.preventDefault();
    if (targetMode === "coach") {
      setCoachDraft((prev) => ({ ...prev, images: [...prev.images, ...pasted].slice(0, 4) }));
    } else if (targetMode === "sandbox") {
      setSandboxDraft((prev) => ({ ...prev, images: [...prev.images, ...pasted].slice(0, 4) }));
    } else {
      setPostmortemDraft((prev) => ({
        ...prev,
        images: [...prev.images, ...pasted].slice(0, 4),
      }));
    }
  };

  const executeSimulationRequest = async (opts: {
    mode: SimulationMode;
    hasImages: boolean;
    imageCount: number;
    isRefining: boolean;
    payload: Record<string, unknown>;
    sandboxOrigin?: OriginMeta | null;
  }) => {
    if (running) return;
    if (!deepseekConfigured) {
      openQuickKeyModal({
        reason:
          opts.mode === "sandbox"
            ? "填好 AI 钥匙后即可帮你发前排雷（草稿已保留）。"
            : opts.mode === "postmortem"
              ? "填好 AI 钥匙后即可复盘这段聊天（内容已保留）。"
              : "填好 AI 钥匙后即可继续生成回复（内容已保留）。",
      });
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setRunning(true);
    setRunningMeta({
      mode: opts.mode,
      hasImages: opts.hasImages,
      isRefining: opts.isRefining,
    });
    setError("");
    setFeedbackError("");
    setMobilePane("result");

    try {
      const res = await apiFetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts.payload),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted || res.status === 499) {
        return;
      }
      if (!res.ok) {
        throw new Error(data?.error || "推演失败");
      }

      const created: SimulationRecord = data.simulation;
      setPendingSim(created);
      setActiveSimId(created.id);
      if (created.mode === "postmortem") {
        setScene("review");
      } else {
        setScene("live");
        setLivePath(created.mode === "sandbox" ? "draft" : "reply");
      }
      setMobilePane("result");

      // Hydrate archive state if postmortem auto-archived
      if (data.archiveResult) {
        if (data.archiveResult.ok) {
          setArchiveStates((prev) => ({
            ...prev,
            [created.id]: {
              status: "archived",
              sessionId: data.archiveResult.sessionId,
              alreadyArchived: data.archiveResult.alreadyArchived,
              messagesCount: data.archiveResult.messagesCount,
              factsCount: data.archiveResult.factsCount,
              lessonsCount: data.archiveResult.lessonsCount,
              proposalsCount: data.archiveResult.proposalsCount,
              extractionError: data.archiveResult.extractionError,
            },
          }));
        } else {
          setArchiveStates((prev) => ({
            ...prev,
            [created.id]: {
              status: "error",
              message: data.archiveResult.error || "自动归档失败",
            },
          }));
        }
      }

      // Release large base64 images & retain parsed text context (screenshot transcript only)
      if (!opts.isRefining) {
        const transcriptOnly = opts.hasImages
          ? extractScreenshotTranscript(created, contact.nickname)
          : "";
        if (opts.mode === "coach") {
          setCoachDraft((prev) => ({
            ...prev,
            images: [],
            ...(opts.hasImages && transcriptOnly
              ? {
                  parsedImageContext: {
                    text: clampString(transcriptOnly, SIMULATE_LIMITS.inputContext),
                    imageCount: opts.imageCount,
                    expanded: false,
                  },
                }
              : {}),
          }));
        } else if (opts.mode === "sandbox") {
          setSandboxDraft((prev) => ({
            ...prev,
            images: [],
            ...(opts.hasImages && transcriptOnly
              ? {
                  parsedImageContext: {
                    text: clampString(transcriptOnly, SIMULATE_LIMITS.inputContext),
                    imageCount: opts.imageCount,
                    expanded: false,
                  },
                }
              : {}),
          }));
          if (opts.sandboxOrigin) {
            setOriginMap((prev) => ({
              ...prev,
              [created.id]: opts.sandboxOrigin!,
            }));
          }
        } else {
          setPostmortemDraft((prev) => ({
            ...prev,
            images: [],
            ...(opts.hasImages && transcriptOnly
              ? {
                  parsedImageContext: {
                    text: clampString(transcriptOnly, SIMULATE_LIMITS.inputContext),
                    imageCount: opts.imageCount,
                    expanded: false,
                  },
                }
              : {}),
          }));
        }
      }

      await onRefresh();
    } catch (e) {
      if (controller.signal.aborted || isAbortError(e)) {
        return;
      }
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : "推演失败");
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current) {
        setRunning(false);
        setRunningMeta(null);
      }
    }
  };

  const handleRun = async () => {
    if (running || !canSubmit) return;
    const modeAtSubmit = activeMode;
    const sandboxOriginAtSubmit =
      modeAtSubmit === "sandbox" && sandboxDraft.originSimId
        ? {
            originSimId: sandboxDraft.originSimId,
            originLabel: sandboxDraft.originLabel,
          }
        : null;

    if (modeAtSubmit === "coach") {
      const hasImages = coachDraft.images.length > 0;
      const inputContext = hasImages
        ? coachDraft.context
        : combineInputAndParsed(coachDraft.context, coachDraft.parsedImageContext);
      await executeSimulationRequest({
        mode: "coach",
        hasImages,
        imageCount: coachDraft.images.length,
        isRefining: false,
        payload: {
          contactId: contact.id,
          mode: "coach",
          inputContext,
          userGoal: coachDraft.goal.trim() || undefined,
          imageDataUrls: hasImages ? coachDraft.images : undefined,
        },
      });
      return;
    }

    if (modeAtSubmit === "sandbox") {
      const hasImages = sandboxDraft.images.length > 0;
      const inputContext = hasImages
        ? sandboxDraft.background.trim()
        : combineInputAndParsed(sandboxDraft.background, sandboxDraft.parsedImageContext).trim();
      await executeSimulationRequest({
        mode: "sandbox",
        hasImages,
        imageCount: sandboxDraft.images.length,
        isRefining: false,
        sandboxOrigin: sandboxOriginAtSubmit,
        payload: {
          contactId: contact.id,
          mode: "sandbox",
          draftMessage: sandboxDraft.draft.trim(),
          inputContext,
          userGoal: sandboxDraft.worry.trim() || undefined,
          imageDataUrls: hasImages ? sandboxDraft.images : undefined,
        },
      });
      return;
    }

    const hasImages = postmortemDraft.images.length > 0;
    const inputContext = hasImages
      ? postmortemDraft.context
      : combineInputAndParsed(postmortemDraft.context, postmortemDraft.parsedImageContext);
    await executeSimulationRequest({
      mode: "postmortem",
      hasImages,
      imageCount: postmortemDraft.images.length,
      isRefining: false,
      payload: {
        contactId: contact.id,
        mode: "postmortem",
        inputContext,
        userGoal: postmortemDraft.focus.trim() || undefined,
        imageDataUrls: hasImages ? postmortemDraft.images : undefined,
        archiveToMemory: postmortemDraft.archiveToMemory,
      },
    });
  };

  const handleRefine = async (
    sim: SimulationRecord,
    preset: SimulationRefinementPreset
  ) => {
    if (running || sim.mode === "postmortem") return;
    await executeSimulationRequest({
      mode: sim.mode,
      hasImages: false,
      imageCount: 0,
      isRefining: true,
      payload: {
        contactId: contact.id,
        mode: sim.mode,
        inputContext: "",
        baseSimulationId: sim.id,
        refinementPreset: preset,
      },
    });
  };

  const handleArchiveSimulation = async (sim: SimulationRecord) => {
    const current = archiveStates[sim.id];
    if (current?.status === "archiving") return;
    setArchiveStates((prev) => ({ ...prev, [sim.id]: { status: "archiving" } }));
    try {
      const res = await apiFetch(`/api/contacts/${contact.id}/archive-simulation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          simulationId: sim.id,
          runExtraction: true,
          includePostmortemLessons: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "存入记忆失败");
      }
      setArchiveStates((prev) => ({
        ...prev,
        [sim.id]: {
          status: "archived",
          sessionId: data.session?.id || "",
          alreadyArchived: Boolean(data.alreadyArchived),
          messagesCount: data.messagesCount ?? 0,
          factsCount: data.extraction?.facts?.length ?? 0,
          lessonsCount:
            (data.extraction?.lessons?.length ?? 0) +
            (typeof data.postmortemLessonsAdded === "number" ? data.postmortemLessonsAdded : 0),
          proposalsCount: data.extraction?.proposals?.length ?? 0,
          extractionError: data.extractionError ?? null,
        },
      }));
      if (data.simulation) {
        setPendingSim((prev) => (prev && prev.id === sim.id ? data.simulation : prev));
      }
      await onRefresh();
    } catch (e) {
      setArchiveStates((prev) => ({
        ...prev,
        [sim.id]: {
          status: "error",
          message: e instanceof Error ? e.message : "存入记忆失败",
        },
      }));
    }
  };

  const handleKeyDownSubmit = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleRun();
    }
  };

  const handleCopyMessages = async (key: string, messages: string[]) => {
    const ok = await copyTextWithFallback(messages.join("\n"));
    if (ok) {
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 1600);
    } else {
      setFeedbackError("复制失败，请手动复制");
    }
  };

  const handleTestCoachOption = (option: CoachStrategyOption) => {
    if (!activeSim) return;
    setSandboxDraft({
      draft: clampString(option.messages.join("\n"), SIMULATE_LIMITS.draftMessage),
      background: clampString(activeSim.inputContext, SIMULATE_LIMITS.inputContext),
      worry: clampString(activeSim.userGoal ?? "", SIMULATE_LIMITS.userGoal),
      images: [],
      parsedImageContext: null,
      originSimId: activeSim.id,
      originLabel: option.riskLabel,
    });
    setScene("live");
    setLivePath("draft");
    setMobilePane("input");
    setError("");
    focusSandboxDraft();
  };

  const handleRetestRewrite = (messages: string[]) => {
    const parsed = activeSim
      ? parseSandboxInputContext(activeSim.inputContext)
      : null;
    setSandboxDraft((prev) => ({
      ...prev,
      draft: clampString(messages.join("\n"), SIMULATE_LIMITS.draftMessage),
      background: parsed
        ? clampString(parsed.chatContext, SIMULATE_LIMITS.inputContext)
        : prev.background,
      worry: activeSim
        ? clampString(activeSim.userGoal ?? "", SIMULATE_LIMITS.userGoal)
        : prev.worry,
      images: [],
      parsedImageContext: null,
      originSimId: undefined,
      originLabel: undefined,
    }));
    setScene("live");
    setLivePath("draft");
    setMobilePane("input");
    setError("");
    focusSandboxDraft();
  };

  const handleFillBack = (sim: SimulationRecord) => {
    setError("");
    if (sim.mode === "coach") {
      setCoachDraft({
        context: clampString(sim.inputContext, SIMULATE_LIMITS.inputContext),
        goal: clampString(sim.userGoal ?? "", SIMULATE_LIMITS.userGoal),
        images: [],
        parsedImageContext: null,
      });
      setScene("live");
      setLivePath("reply");
      setMobilePane("input");
      return;
    }

    if (sim.mode === "sandbox") {
      const parsed = parseSandboxInputContext(sim.inputContext);
      setSandboxDraft({
        draft: clampString(parsed.draftMessage, SIMULATE_LIMITS.draftMessage),
        background: clampString(parsed.chatContext, SIMULATE_LIMITS.inputContext),
        worry: clampString(sim.userGoal ?? "", SIMULATE_LIMITS.userGoal),
        images: [],
        parsedImageContext: null,
        originSimId: undefined,
        originLabel: undefined,
      });
      setScene("live");
      setLivePath("draft");
      setMobilePane("input");
      focusSandboxDraft();
      return;
    }

    setPostmortemDraft((prev) => ({
      ...prev,
      context: clampString(sim.inputContext, SIMULATE_LIMITS.inputContext),
      focus: clampString(sim.userGoal ?? "", SIMULATE_LIMITS.userGoal),
      images: [],
      parsedImageContext: null,
    }));
    setScene("review");
    setMobilePane("input");
  };

  const handleSelectHistory = (sim: SimulationRecord) => {
    setActiveSimId(sim.id);
    setFeedbackError("");
    if (sim.mode === "postmortem") {
      setScene("review");
    } else {
      setScene("live");
      setLivePath(sim.mode === "sandbox" ? "draft" : "reply");
    }
    setMobilePane("result");
  };

  const handleFeedback = async (sim: SimulationRecord, next: SimulationFeedback) => {
    if (savingFeedback) return;
    const value: SimulationFeedback | null = sim.userFeedback === next ? null : next;
    setSavingFeedback(true);
    setFeedbackError("");
    try {
      const res = await apiFetch("/api/simulate", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ simulationId: sim.id, userFeedback: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "保存反馈失败");
      }
      setPendingSim((prev) =>
        prev && prev.id === sim.id ? { ...prev, userFeedback: value } : prev
      );
      await onRefresh();
    } catch (e) {
      setFeedbackError(e instanceof Error ? e.message : "保存反馈失败");
    } finally {
      setSavingFeedback(false);
    }
  };

  const hasContextHistory = traitsCount > 0 || lessons.length > 0 || factsCount > 0;
  const refsSummary = activeSim?.retrievedRefs
    ? `参考了 ${activeSim.retrievedRefs.traitIds.length} 条印象、${activeSim.retrievedRefs.lessonIds.length} 条经验、${activeSim.retrievedRefs.factIds.length} 件记住的事、${activeSim.retrievedRefs.sampleIds.length} 条我的原话`
    : null;

  const sourcePreviewText = useMemo(() => {
    if (!activeSim) return "";
    if (activeSim.mode === "sandbox" && activeSandboxParsed) {
      return activeSandboxParsed.draftMessage.replace(/\s+/g, " ").trim();
    }
    return activeSim.inputContext.replace(/\s+/g, " ").trim();
  }, [activeSim, activeSandboxParsed]);

  const showQuickTuneBar = Boolean(
    activeSim &&
      (activeSim.userFeedback === "ooc" ||
        (activeSim.mode === "coach" && activeSim.userFeedback === "too_cringey"))
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      {/* Top Toolbar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-4 md:px-5">
        <SegmentedControl
          ariaLabel="选择场景"
          value={scene}
          onChange={handleSceneChange}
          items={SCENE_ITEMS}
          disabled={running}
        />

        <Button
          variant="ghost"
          size="sm"
          icon={History}
          aria-label="参谋记录"
          disabled={running || allSims.length === 0}
          onClick={() => setHistoryOpen(true)}
        >
          <span className="hidden sm:inline">记录</span>
          <span className="tabular-nums text-fg-subtle">{allSims.length}</span>
        </Button>
      </div>

      {/* Mobile Pane Switcher */}
      <div className="flex h-9 shrink-0 items-center border-b border-line px-4 lg:hidden">
        <SegmentedControl
          ariaLabel="切换填写与结果"
          size="sm"
          value={mobilePane}
          onChange={setMobilePane}
          items={MOBILE_PANE_ITEMS}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
        />
      </div>

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Pane: Input */}
        <section
          aria-label="填写内容"
          className={cn(
            "w-full shrink-0 flex-col overflow-hidden border-line lg:flex lg:w-[380px] lg:border-r xl:w-[420px]",
            mobilePane === "input" ? "flex" : "hidden"
          )}
        >
          {scene === "live" && (
            <div className="flex h-11 shrink-0 items-center border-b border-line px-4">
              <SegmentedControl
                ariaLabel="选择实战方式"
                size="sm"
                value={livePath}
                onChange={handleLivePathChange}
                items={LIVE_PATH_ITEMS}
                disabled={running}
              />
            </div>
          )}

          {/* Form Scroll Area */}
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
            <p className="text-xs leading-relaxed text-fg-subtle">
              {MODE_HINT[activeMode]}
            </p>
            {activeMode === "coach" && (
              <>
                <div className="space-y-2">
                  <label htmlFor="wb-coach-context" className={FIELD_LABEL_CLASS}>
                    最近的聊天
                  </label>
                  <textarea
                    id="wb-coach-context"
                    rows={8}
                    maxLength={SIMULATE_LIMITS.inputContext}
                    value={coachDraft.context}
                    onChange={(e) =>
                      setCoachDraft((prev) => ({ ...prev, context: e.target.value }))
                    }
                    onPaste={(e) => void handlePasteImages(e, "coach")}
                    onKeyDown={handleKeyDownSubmit}
                    placeholder="粘贴最近几轮聊天，也可以直接粘贴截图"
                    className={cn("nm-sensitive", TEXTAREA_BASE_CLASS)}
                  />
                  {coachDraft.parsedImageContext && (
                    <ParsedContextBar
                      parsed={coachDraft.parsedImageContext}
                      onToggle={() =>
                        setCoachDraft((prev) =>
                          prev.parsedImageContext
                            ? {
                                ...prev,
                                parsedImageContext: {
                                  ...prev.parsedImageContext,
                                  expanded: !prev.parsedImageContext.expanded,
                                },
                              }
                            : prev
                        )
                      }
                      onChangeText={(text) =>
                        setCoachDraft((prev) =>
                          prev.parsedImageContext
                            ? {
                                ...prev,
                                parsedImageContext: { ...prev.parsedImageContext, text },
                              }
                            : prev
                        )
                      }
                      onRemove={() =>
                        setCoachDraft((prev) => ({ ...prev, parsedImageContext: null }))
                      }
                    />
                  )}
                  <ImageDropStrip
                    variant="compact"
                    images={coachDraft.images}
                    onChange={(images) => setCoachDraft((prev) => ({ ...prev, images }))}
                    visionConfigured={visionConfigured}
                    deepseekConfigured={deepseekConfigured}
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="wb-coach-goal" className={FIELD_LABEL_CLASS}>
                    <span>这次想达到什么</span>
                    <span className="font-normal text-fg-subtle">选填</span>
                  </label>
                  <input
                    id="wb-coach-goal"
                    type="text"
                    maxLength={SIMULATE_LIMITS.userGoal}
                    value={coachDraft.goal}
                    onChange={(e) =>
                      setCoachDraft((prev) => ({ ...prev, goal: e.target.value }))
                    }
                    onKeyDown={handleKeyDownSubmit}
                    placeholder="比如：自然约到周末"
                    className={INPUT_BASE_CLASS}
                  />
                </div>
              </>
            )}

            {activeMode === "sandbox" && (
              <>
                {sandboxDraft.originLabel && (
                  <p className="text-xs text-fg-subtle">
                    已带入「{sandboxDraft.originLabel}」回法，可以先改再测
                  </p>
                )}

                <div className="space-y-2">
                  <label htmlFor="wb-sandbox-draft" className={FIELD_LABEL_CLASS}>
                    我打算发的话
                  </label>
                  <div className="rounded-lg border border-accent/40 bg-accent/[0.04] p-2.5 transition-colors focus-within:border-accent/70">
                    <textarea
                      ref={sandboxDraftRef}
                      id="wb-sandbox-draft"
                      rows={3}
                      maxLength={SIMULATE_LIMITS.draftMessage}
                      value={sandboxDraft.draft}
                      onChange={(e) =>
                        setSandboxDraft((prev) => ({
                          ...prev,
                          draft: e.target.value,
                          originSimId: undefined,
                          originLabel: undefined,
                        }))
                      }
                      onKeyDown={handleKeyDownSubmit}
                      placeholder="把草稿贴这里，多条消息分行写"
                      className="nm-sensitive w-full resize-none border-0 bg-transparent text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-line pt-4">
                  <label
                    htmlFor="wb-sandbox-background"
                    className="flex items-center gap-1.5 text-xs font-medium text-fg-subtle"
                  >
                    <span>刚才的聊天背景</span>
                    <span className="font-normal text-fg-subtle">选填</span>
                  </label>
                  <textarea
                    id="wb-sandbox-background"
                    rows={4}
                    maxLength={SIMULATE_LIMITS.inputContext}
                    value={sandboxDraft.background}
                    onChange={(e) =>
                      setSandboxDraft((prev) => ({ ...prev, background: e.target.value }))
                    }
                    onPaste={(e) => void handlePasteImages(e, "sandbox")}
                    onKeyDown={handleKeyDownSubmit}
                    placeholder="贴上前面几句，判断会更准"
                    className={cn("nm-sensitive", TEXTAREA_BASE_CLASS)}
                  />
                  {sandboxDraft.parsedImageContext && (
                    <ParsedContextBar
                      parsed={sandboxDraft.parsedImageContext}
                      onToggle={() =>
                        setSandboxDraft((prev) =>
                          prev.parsedImageContext
                            ? {
                                ...prev,
                                parsedImageContext: {
                                  ...prev.parsedImageContext,
                                  expanded: !prev.parsedImageContext.expanded,
                                },
                              }
                            : prev
                        )
                      }
                      onChangeText={(text) =>
                        setSandboxDraft((prev) =>
                          prev.parsedImageContext
                            ? {
                                ...prev,
                                parsedImageContext: { ...prev.parsedImageContext, text },
                              }
                            : prev
                        )
                      }
                      onRemove={() =>
                        setSandboxDraft((prev) => ({ ...prev, parsedImageContext: null }))
                      }
                    />
                  )}
                  <ImageDropStrip
                    variant="compact"
                    images={sandboxDraft.images}
                    onChange={(images) =>
                      setSandboxDraft((prev) => ({ ...prev, images }))
                    }
                    visionConfigured={visionConfigured}
                    deepseekConfigured={deepseekConfigured}
                  />
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="wb-sandbox-worry"
                    className="flex items-center gap-1.5 text-xs font-medium text-fg-subtle"
                  >
                    <span>担心什么</span>
                    <span className="font-normal text-fg-subtle">选填</span>
                  </label>
                  <input
                    id="wb-sandbox-worry"
                    type="text"
                    maxLength={SIMULATE_LIMITS.userGoal}
                    value={sandboxDraft.worry}
                    onChange={(e) =>
                      setSandboxDraft((prev) => ({ ...prev, worry: e.target.value }))
                    }
                    onKeyDown={handleKeyDownSubmit}
                    placeholder="比如：会不会太刻意"
                    className={INPUT_BASE_CLASS}
                  />
                </div>
              </>
            )}

            {activeMode === "postmortem" && (
              <>
                <div className="space-y-2">
                  <label htmlFor="wb-pm-context" className={FIELD_LABEL_CLASS}>
                    那段聊天
                  </label>
                  <textarea
                    id="wb-pm-context"
                    rows={9}
                    maxLength={SIMULATE_LIMITS.inputContext}
                    value={postmortemDraft.context}
                    onChange={(e) =>
                      setPostmortemDraft((prev) => ({ ...prev, context: e.target.value }))
                    }
                    onPaste={(e) => void handlePasteImages(e, "postmortem")}
                    onKeyDown={handleKeyDownSubmit}
                    placeholder="粘贴一段聊崩、冷场或聊得很顺的完整对话，支持贴截图"
                    className={cn("nm-sensitive", TEXTAREA_BASE_CLASS)}
                  />
                  {postmortemDraft.parsedImageContext && (
                    <ParsedContextBar
                      parsed={postmortemDraft.parsedImageContext}
                      onToggle={() =>
                        setPostmortemDraft((prev) =>
                          prev.parsedImageContext
                            ? {
                                ...prev,
                                parsedImageContext: {
                                  ...prev.parsedImageContext,
                                  expanded: !prev.parsedImageContext.expanded,
                                },
                              }
                            : prev
                        )
                      }
                      onChangeText={(text) =>
                        setPostmortemDraft((prev) =>
                          prev.parsedImageContext
                            ? {
                                ...prev,
                                parsedImageContext: { ...prev.parsedImageContext, text },
                              }
                            : prev
                        )
                      }
                      onRemove={() =>
                        setPostmortemDraft((prev) => ({ ...prev, parsedImageContext: null }))
                      }
                    />
                  )}
                  <ImageDropStrip
                    variant="compact"
                    images={postmortemDraft.images}
                    onChange={(images) =>
                      setPostmortemDraft((prev) => ({ ...prev, images }))
                    }
                    visionConfigured={visionConfigured}
                    deepseekConfigured={deepseekConfigured}
                  />
                </div>

                <div className="space-y-2.5">
                  <label htmlFor="wb-pm-focus" className={FIELD_LABEL_CLASS}>
                    <span>想弄清什么</span>
                    <span className="font-normal text-fg-subtle">选填</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {POSTMORTEM_FOCUS_CHIPS.map((chip) => {
                      const active = postmortemDraft.focus.trim() === chip;
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() =>
                            setPostmortemDraft((prev) => ({
                              ...prev,
                              focus: prev.focus.trim() === chip ? "" : chip,
                            }))
                          }
                          className={cn(
                            "rounded-md border px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                            active
                              ? "border-line-strong bg-hover-strong text-fg"
                              : "border-line text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
                          )}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    id="wb-pm-focus"
                    type="text"
                    maxLength={SIMULATE_LIMITS.userGoal}
                    value={postmortemDraft.focus}
                    onChange={(e) =>
                      setPostmortemDraft((prev) => ({ ...prev, focus: e.target.value }))
                    }
                    onKeyDown={handleKeyDownSubmit}
                    placeholder="比如：从哪句开始对方变冷了"
                    className={INPUT_BASE_CLASS}
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 border-t border-line pt-3 text-xs text-fg-secondary">
                  <input
                    type="checkbox"
                    checked={postmortemDraft.archiveToMemory}
                    onChange={(e) =>
                      setPostmortemDraft((prev) => ({
                        ...prev,
                        archiveToMemory: e.target.checked,
                      }))
                    }
                    className="size-3.5 rounded border-line accent-accent"
                  />
                  <span>复盘同时归档记忆，并提取对方印象变化</span>
                </label>
              </>
            )}
          </div>

          {/* Fixed Bottom Action Bar */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-canvas px-4 py-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="min-w-0 flex-1">
              {error ? (
                <div className="flex items-start gap-1.5 text-xs text-danger-fg">
                  <AlertCircle
                    className="mt-0.5 size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="line-clamp-2">{error}</span>
                </div>
              ) : !deepseekConfigured ? (
                <div className="flex items-center gap-1.5 text-xs text-fg-subtle">
                  <span className="truncate">还没填写 AI 钥匙</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs text-fg-secondary"
                    onClick={() => openQuickKeyModal()}
                  >
                    去填写
                  </Button>
                </div>
              ) : !hasContextHistory ? (
                <div className="flex items-center gap-1.5 text-xs text-fg-subtle">
                  <span className="truncate">暂无历史画像与记忆</span>
                  {onNavigateTab && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs text-fg-secondary"
                      onClick={() => onNavigateTab("profile")}
                    >
                      去补画像
                    </Button>
                  )}
                </div>
              ) : (
                <p className="truncate text-xs text-fg-subtle">
                  会参考{" "}
                  <span className="tabular-nums text-fg-muted">{traitsCount}</span>{" "}
                  印象 ·{" "}
                  <span className="tabular-nums text-fg-muted">{lessons.length}</span>{" "}
                  经验 ·{" "}
                  <span className="tabular-nums text-fg-muted">{factsCount}</span>{" "}
                  记忆
                </p>
              )}
            </div>

            <Button
              variant="primary"
              icon={Send}
              loading={running}
              disabled={!canSubmit || running}
              title="Ctrl/⌘ + Enter 发送"
              onClick={() => void handleRun()}
            >
              {submitLabel}
            </Button>
          </div>
        </section>

        {/* Right Pane: Result Canvas */}
        <section
          aria-label="推演结果"
          className={cn(
            "min-w-0 flex-1 flex-col overflow-hidden lg:flex",
            mobilePane === "result" ? "flex" : "hidden"
          )}
        >
          {running && runningMeta ? (
            <SimulationLoadingState
              mode={runningMeta.mode}
              hasImages={runningMeta.hasImages}
              elapsedSec={elapsedSec}
              isRefining={runningMeta.isRefining}
              onCancel={handleCancelRunning}
            />
          ) : activeSim ? (
            <>
              {/* Result Header */}
              <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-5">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="shrink-0 font-medium text-fg-secondary">
                    {MODE_LABEL[activeSim.mode]}
                  </span>
                  <span className="text-fg-subtle" aria-hidden="true">
                    ·
                  </span>
                  <span className="shrink-0 tabular-nums text-fg-subtle">
                    {formatShortDateTime(activeSim.createdAt)}
                  </span>
                  {activeSim.outputJson.refinement && (
                    <span className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[11px] text-fg-muted">
                      已微调
                    </span>
                  )}
                  {activeOriginSim && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 min-w-0 shrink truncate px-2 text-xs text-fg-muted"
                      onClick={() => {
                        setActiveSimId(activeOriginSim.id);
                        setScene("live");
                        setLivePath("reply");
                      }}
                    >
                      <span>来自「想怎么回」</span>
                      <span className="tabular-nums">
                        {formatShortTime(activeOriginSim.createdAt)}
                      </span>
                    </Button>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {refsSummary && (
                    <span
                      tabIndex={0}
                      title={refsSummary}
                      aria-label={refsSummary}
                      className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-hover-subtle hover:text-fg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                    >
                      <Info className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                  )}
                  <ActionMenu
                    label="结果操作"
                    items={[
                      {
                        key: "fill-back",
                        label: "填回输入框",
                        icon: RotateCcw,
                        disabled: running,
                        onSelect: () => handleFillBack(activeSim),
                      },
                    ]}
                  />
                </div>
              </div>

              {/* Result Scroll Area */}
              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                <div className="max-w-[760px] space-y-6">
                  {/* Top collapsible 本轮原话 bar */}
                  {sourcePreviewText && (
                    <div className="border-b border-line pb-3">
                      <button
                        type="button"
                        onClick={() => setSourceExpanded((v) => !v)}
                        className="flex w-full items-center gap-1.5 text-left text-xs text-fg-subtle transition-colors hover:text-fg-secondary focus-visible:outline-none"
                      >
                        {sourceExpanded ? (
                          <ChevronDown className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <ChevronRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span className="shrink-0 font-medium text-fg-muted">
                          本轮原话
                        </span>
                        {!sourceExpanded && (
                          <span className="nm-sensitive truncate text-fg-subtle">
                            {sourcePreviewText}
                          </span>
                        )}
                      </button>

                      {sourceExpanded && (
                        <div className="nm-sensitive mt-2 space-y-2 pl-5 text-xs leading-relaxed text-fg-secondary">
                          {activeSim.mode === "sandbox" && activeSandboxParsed ? (
                            <>
                              <div>
                                <span className="text-fg-subtle">草稿：</span>
                                <span className="whitespace-pre-wrap">
                                  {activeSandboxParsed.draftMessage}
                                </span>
                              </div>
                              {activeSandboxParsed.chatContext.trim() && (
                                <div>
                                  <span className="text-fg-subtle">聊天背景：</span>
                                  <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md border border-line bg-surface/50 px-2.5 py-2 font-sans text-xs text-fg-secondary">
                                    {activeSandboxParsed.chatContext}
                                  </pre>
                                </div>
                              )}
                            </>
                          ) : (
                            <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md border border-line bg-surface/50 px-2.5 py-2 font-sans text-xs text-fg-secondary">
                              {activeSim.inputContext}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {activeSim.outputJson.mode === "coach" && (
                    <CoachResult
                      output={activeSim.outputJson}
                      copiedKey={copiedKey}
                      onCopy={handleCopyMessages}
                      onTestDraft={handleTestCoachOption}
                    />
                  )}
                  {activeSim.outputJson.mode === "sandbox" && (
                    <SandboxResult
                      output={activeSim.outputJson}
                      copiedKey={copiedKey}
                      onCopy={handleCopyMessages}
                      onRetestRewrite={handleRetestRewrite}
                    />
                  )}
                  {activeSim.outputJson.mode === "postmortem" && (
                    <PostmortemResult
                      key={activeSim.id}
                      contactId={contact.id}
                      output={activeSim.outputJson}
                      lessons={lessons}
                      copiedKey={copiedKey}
                      onCopy={handleCopyMessages}
                      onRefresh={onRefresh}
                    />
                  )}

                  {/* Refinement Chip Bar (coach only) */}
                  {activeSim.mode === "coach" && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
                      <span className="text-xs text-fg-subtle">微调一下</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {REFINEMENT_CHIPS.map((chip) => (
                          <button
                            key={chip.preset}
                            type="button"
                            disabled={running}
                            onClick={() => void handleRefine(activeSim, chip.preset)}
                            className="inline-flex h-7 items-center rounded-md border border-line px-2.5 text-xs text-fg-secondary transition-colors hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* One-click Archive to Memory Bar */}
                  <div className="border-t border-line pt-4">
                    {activeArchiveState.status === "archived" ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-fg-secondary">
                          <Check
                            className="size-3.5 shrink-0 text-success-fg"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>已存入记忆</span>
                          {!activeArchiveState.alreadyArchived && (
                            <span className="text-fg-subtle">
                              记住{" "}
                              <span className="tabular-nums text-fg-secondary">
                                {activeArchiveState.factsCount ?? 0}
                              </span>{" "}
                              件事 ·{" "}
                              <span className="tabular-nums text-fg-secondary">
                                {activeArchiveState.lessonsCount ?? 0}
                              </span>{" "}
                              条经验 ·{" "}
                              <span className="tabular-nums text-fg-secondary">
                                {activeArchiveState.proposalsCount ?? 0}
                              </span>{" "}
                              条待确认印象
                            </span>
                          )}
                          {activeArchiveState.extractionError && (
                            <span className="text-warning-fg">
                              （对话已存，自动提取失败）
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {onNavigateTab && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => onNavigateTab("memory")}
                            >
                              查看记忆
                            </Button>
                          )}
                          {(activeArchiveState.proposalsCount ?? 0) > 0 &&
                            (onOpenProposals || onNavigateTab) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                if (onOpenProposals) {
                                  onOpenProposals();
                                } else {
                                  onNavigateTab?.("profile");
                                }
                              }}
                            >
                              确认印象
                            </Button>
                          )}
                        </div>
                      </div>
                    ) : activeArchiveState.status === "archiving" ? (
                      <div className="inline-flex items-center gap-2 text-xs text-fg-muted">
                        <Loader2
                          className="size-3.5 shrink-0 motion-safe:animate-spin"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>正在存入记忆并提取印象…</span>
                      </div>
                    ) : activeArchiveState.status === "error" ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="min-w-0 flex-1 break-words text-danger-fg">
                          {activeArchiveState.message}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleArchiveSimulation(activeSim)}
                        >
                          重试
                        </Button>
                      </div>
                    ) : canArchiveActiveSim ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={BookmarkPlus}
                          disabled={running}
                          onClick={() => void handleArchiveSimulation(activeSim)}
                        >
                          顺手存入记忆并更新印象
                        </Button>
                      </div>
                    ) : (
                      <p className="text-xs text-fg-subtle">
                        这次草稿排雷没有附带聊天背景，不会把未发草稿存进记忆
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* OOC / Too Cringey Quick Adjustment Strip */}
              {showQuickTuneBar && (
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-surface/60 px-5 py-2 text-xs">
                  <span className="text-fg-secondary">马上调得更像你</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeSim.mode !== "postmortem" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={running}
                        onClick={() =>
                          void handleRefine(activeSim, "restrained_rewrite")
                        }
                      >
                        用更克制语气重写
                      </Button>
                    )}
                    {onNavigateSelfAnti && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={onNavigateSelfAnti}
                      >
                        去补充我的雷区
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Feedback Strip */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-2.5 max-md:pb-[max(0.625rem,env(safe-area-inset-bottom))]">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="shrink-0 text-fg-subtle">
                    {FEEDBACK_PREFIX_BY_MODE[activeSim.mode]}
                  </span>
                  {feedbackError && (
                    <span className="truncate text-danger-fg">{feedbackError}</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {getFeedbackOptions(activeSim.mode).map((item) => {
                    const selected = activeSim.userFeedback === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        disabled={savingFeedback}
                        aria-pressed={selected}
                        onClick={() => void handleFeedback(activeSim, item.value)}
                        className={cn(
                          "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
                          selected
                            ? "bg-hover-strong text-fg"
                            : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 rounded-full",
                            selected ? item.dotClass : "bg-fg-subtle"
                          )}
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              {scene === "review" ? (
                <>
                  <ScanSearch
                    className="size-5 text-fg-subtle"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div className="max-w-xs space-y-1.5">
                    <p className="text-sm font-medium text-fg-secondary">对话复盘</p>
                    <p className="text-xs leading-relaxed text-fg-subtle">
                      找出情绪拐点，一键把经验存进记忆。
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <MessageSquareText
                    className="size-5 text-fg-subtle"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div className="max-w-xs space-y-1.5">
                    <p className="text-sm font-medium text-fg-secondary">实战参谋</p>
                    <p className="text-xs leading-relaxed text-fg-subtle">
                      「帮我想怎么回」贴入对方消息出 3 档回法；「测测草稿」发前看对方可能的反应。
                    </p>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      </div>

      {/* History Drawer */}
      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        simulations={allSims}
        activeSimId={activeSim?.id ?? null}
        onSelect={handleSelectHistory}
      />
    </div>
  );
}
