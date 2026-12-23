"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  History,
  Info,
  MessageSquareText,
  RotateCcw,
  ScanSearch,
  Send,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { NAVIGATE_EVENT } from "@/lib/app-nav";
import { cn } from "@/lib/cn";
import { extractImagesFromClipboard } from "@/lib/image-paste";
import { getKnowledgeTitleById } from "@/lib/knowledge/titles";
import { OPEN_SETTINGS_EVENT, openQuickKeyModal } from "@/lib/settings-nav";
import {
  clampString,
  parseSandboxInputContext,
  SIMULATE_LIMITS,
} from "@/lib/simulation-utils";
import {
  ActionMenu,
  Button,
  IconButton,
  SegmentedControl,
  type TabItem,
} from "./ui";
import { ImageDropStrip } from "./ImageDropStrip";
import { CoachResult } from "./workbench/CoachResult";
import { SandboxResult } from "./workbench/SandboxResult";
import { PostmortemResult } from "./workbench/PostmortemResult";
import { SafetyAlertBanner } from "./workbench/SafetyAlertBanner";
import { HistoryDrawer } from "./workbench/HistoryDrawer";
import {
  FEEDBACK_PREFIX_BY_MODE,
  formatShortDateTime,
  formatShortTime,
  getFeedbackOptions,
  isModeInScene,
  MODE_HINT,
  MODE_LABEL,
  POSTMORTEM_FOCUS_CHIPS,
  type CoachDraft,
  type LivePath,
  type MobilePane,
  type OriginMeta,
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
}: SimulationWorkbenchProps) {
  const [scene, setScene] = useState<WorkbenchScene>("live");
  const [livePath, setLivePath] = useState<LivePath>("reply");
  const [mobilePane, setMobilePane] = useState<MobilePane>("input");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refsOpen, setRefsOpen] = useState(false);

  // Three completely independent drafts
  const [coachDraft, setCoachDraft] = useState<CoachDraft>({
    context: "",
    goal: "",
    images: [],
  });
  const [sandboxDraft, setSandboxDraft] = useState<SandboxDraft>({
    draft: "",
    background: "",
    worry: "",
    images: [],
  });
  const [postmortemDraft, setPostmortemDraft] = useState<PostmortemDraft>({
    context: "",
    focus: "",
    images: [],
  });

  // Simulation execution & derived result state
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [activeSimId, setActiveSimId] = useState<string | null>(null);
  const [pendingSim, setPendingSim] = useState<SimulationRecord | null>(null);
  const [originMap, setOriginMap] = useState<Record<string, OriginMeta>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const sandboxDraftRef = useRef<HTMLTextAreaElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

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

  const activeOriginSim = useMemo(() => {
    if (!activeSim || activeSim.mode !== "sandbox") return null;
    const meta = originMap[activeSim.id];
    if (!meta) return null;
    return allSims.find((sim) => sim.id === meta.originSimId) ?? null;
  }, [activeSim, originMap, allSims]);

  useEffect(() => {
    setRefsOpen(false);
  }, [activeSim?.id]);

  const canSubmit = useMemo(() => {
    if (activeMode === "coach") {
      return Boolean(coachDraft.context.trim() || coachDraft.images.length > 0);
    }
    if (activeMode === "sandbox") {
      return Boolean(sandboxDraft.draft.trim());
    }
    return Boolean(postmortemDraft.context.trim() || postmortemDraft.images.length > 0);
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

  const handleRun = async () => {
    if (running || !canSubmit) return;
    setRunning(true);
    setError("");
    setFeedbackError("");

    const modeAtSubmit = activeMode;
    const sandboxOriginAtSubmit =
      modeAtSubmit === "sandbox" && sandboxDraft.originSimId
        ? {
            originSimId: sandboxDraft.originSimId,
            originLabel: sandboxDraft.originLabel,
          }
        : null;

    const payload =
      modeAtSubmit === "coach"
        ? {
            contactId: contact.id,
            mode: "coach" as const,
            inputContext: coachDraft.context,
            userGoal: coachDraft.goal.trim() || undefined,
            imageDataUrls: coachDraft.images.length > 0 ? coachDraft.images : undefined,
          }
        : modeAtSubmit === "sandbox"
          ? {
              contactId: contact.id,
              mode: "sandbox" as const,
              draftMessage: sandboxDraft.draft.trim(),
              inputContext: sandboxDraft.background.trim(),
              userGoal: sandboxDraft.worry.trim() || undefined,
              imageDataUrls:
                sandboxDraft.images.length > 0 ? sandboxDraft.images : undefined,
            }
          : {
              contactId: contact.id,
              mode: "postmortem" as const,
              inputContext: postmortemDraft.context,
              userGoal: postmortemDraft.focus.trim() || undefined,
              imageDataUrls:
                postmortemDraft.images.length > 0 ? postmortemDraft.images : undefined,
            };

    try {
      const res = await apiFetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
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

      if (modeAtSubmit === "coach") {
        setCoachDraft((prev) => ({ ...prev, images: [] }));
      } else if (modeAtSubmit === "sandbox") {
        setSandboxDraft((prev) => ({ ...prev, images: [] }));
        if (sandboxOriginAtSubmit) {
          setOriginMap((prev) => ({
            ...prev,
            [created.id]: sandboxOriginAtSubmit,
          }));
        }
      } else {
        setPostmortemDraft((prev) => ({ ...prev, images: [] }));
      }

      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "推演失败");
    } finally {
      setRunning(false);
    }
  };

  const handleKeyDownSubmit = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleRun();
    }
  };

  const handleCopyMessages = async (key: string, messages: string[]) => {
    try {
      await navigator.clipboard.writeText(messages.join("\n"));
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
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
        originSimId: undefined,
        originLabel: undefined,
      });
      setScene("live");
      setLivePath("draft");
      setMobilePane("input");
      focusSandboxDraft();
      return;
    }

    setPostmortemDraft({
      context: clampString(sim.inputContext, SIMULATE_LIMITS.inputContext),
      focus: clampString(sim.userGoal ?? "", SIMULATE_LIMITS.userGoal),
      images: [],
    });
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
  const knowledgeLabels = useMemo(() => {
    const refs = activeSim?.retrievedRefs;
    if (!refs) return [];
    const rawLabels =
      refs.knowledgeLabels && refs.knowledgeLabels.length > 0
        ? refs.knowledgeLabels
        : (refs.knowledgeIds ?? []).map((id) => {
            const title = getKnowledgeTitleById(id).trim();
            return title === id ? "" : title;
          });
    const seen = new Set<string>();
    const clean: string[] = [];
    for (const label of rawLabels) {
      const trimmed = label.trim();
      if (!trimmed || /^(?:kb|expr)-[a-z0-9-]+$/i.test(trimmed) || seen.has(trimmed)) {
        continue;
      }
      seen.add(trimmed);
      clean.push(trimmed);
    }
    return clean;
  }, [activeSim?.retrievedRefs]);

  const refsSummary = activeSim?.retrievedRefs
    ? `参考了 ${activeSim.retrievedRefs.traitIds.length} 条印象、${activeSim.retrievedRefs.lessonIds.length} 条经验、${activeSim.retrievedRefs.factIds.length} 件记住的事、${activeSim.retrievedRefs.sampleIds.length} 条我的原话`
    : null;
  const refsTooltipText = refsSummary
    ? knowledgeLabels.length > 0
      ? `${refsSummary}；参考原则：${knowledgeLabels.join("、")}`
      : refsSummary
    : undefined;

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
                    className={TEXTAREA_BASE_CLASS}
                  />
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
                      className="w-full resize-none border-0 bg-transparent text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle focus:outline-none"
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
                    className={TEXTAREA_BASE_CLASS}
                  />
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
                    className={TEXTAREA_BASE_CLASS}
                  />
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
          {activeSim ? (
            <>
              {/* Result Header */}
              <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-4 sm:px-5">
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
                  {activeOriginSim && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 truncate px-2 text-xs text-fg-muted"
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

                <div className="flex shrink-0 items-center gap-1 max-md:gap-3">
                  {activeSim.retrievedRefs && (
                    <IconButton
                      icon={Info}
                      size="md"
                      label="查看本次参考依据"
                      title={refsTooltipText}
                      active={refsOpen}
                      aria-expanded={refsOpen}
                      aria-controls={refsOpen ? "wb-refs-panel" : undefined}
                      onClick={() => setRefsOpen((prev) => !prev)}
                    />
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

              {refsOpen && activeSim.retrievedRefs && (
                <div
                  id="wb-refs-panel"
                  className="max-h-36 shrink-0 space-y-1 overflow-y-auto break-words border-b border-line bg-surface/50 px-4 py-2.5 text-xs leading-relaxed sm:px-5"
                >
                  <div>
                    <span className="text-fg-subtle">档案参考：</span>
                    <span className="tabular-nums text-fg-secondary">
                      {activeSim.retrievedRefs.traitIds.length} 条印象 ·{" "}
                      {activeSim.retrievedRefs.lessonIds.length} 条经验 ·{" "}
                      {activeSim.retrievedRefs.factIds.length} 件记住的事 ·{" "}
                      {activeSim.retrievedRefs.sampleIds.length} 条我的原话
                    </span>
                  </div>
                  {knowledgeLabels.length > 0 && (
                    <div>
                      <span className="text-fg-subtle">参考原则：</span>
                      <span className="text-fg-secondary">
                        {knowledgeLabels.join("、")}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Result Scroll Area */}
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6">
                <div className="max-w-[760px] space-y-8">
                  {activeSim.outputJson.safetyNotice && (
                    <SafetyAlertBanner notice={activeSim.outputJson.safetyNotice} />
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
                  <p className="border-t border-line pt-4 text-[11px] leading-relaxed text-fg-subtle">
                    建议仅作个人沟通参考，不构成专业心理咨询、医疗诊断或法律意见。
                  </p>
                </div>
              </div>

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
