"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BookmarkPlus,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  History,
  KeyRound,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { apiFetch, isMobileLocalRuntime } from "@/lib/api-client";
import { navigateApp, type RelationDrawerTab } from "@/lib/app-nav";
import type { AgentCoachHandoffDraft } from "@/lib/agent/types";
import { cn } from "@/lib/cn";
import { openQuickKeyModal } from "@/lib/settings-nav";
import {
  clampString,
  getSimulationRootId,
  getSimulationVersion,
  parseSandboxInputContext,
  SIMULATE_LIMITS,
} from "@/lib/simulation-utils";
import {
  RELATIONSHIP_STAGES,
  type CoachSimulationOutput,
  type CoachStrategyOption,
  type ContactRecord,
  type EpisodicLessonRecord,
  type QuickCueResultData,
  type RelationshipStage,
  type SaveQuickCueResponse,
  type SimulationFeedback,
  type SimulationMode,
  type SimulationRecord,
} from "@/types/domain";
import { SeeCueCatHead, SeeCueCatPeek, SeeCueDots } from "@/components/SeeCueCat";
import { formatRelativeTime } from "@/components/agent/shared";
import {
  ActionMenu,
  AiDisclaimer,
  Button,
  IconButton,
  SegmentedControl,
  type TabItem,
} from "@/components/ui";
import { CoachResult, type CoachVersionProps } from "@/components/workbench/CoachResult";
import { CoachRefineBar } from "@/components/workbench/CoachRefineBar";
import { SandboxResult } from "@/components/workbench/SandboxResult";
import { PostmortemResult } from "@/components/workbench/PostmortemResult";
import {
  CUE_LOADING_STAGES,
  FEEDBACK_PREFIX_BY_MODE,
  formatShortDateTime,
  formatShortTime,
  getContactAvatarTone,
  getContactInitial,
  getFeedbackOptions,
  getSimulationSummary,
  MODE_LABEL,
  QUICK_CUE_EXAMPLE_CHIPS,
  type CoachDraft,
  type OriginMeta,
  type PostmortemDraft,
  type QuickCueMode,
  type SandboxDraft,
} from "@/components/workbench/types";
import { CueInputPane } from "./CueInputPane";
import {
  SaveQuickCueModal,
  type SaveQuickCueChainItemPayload,
} from "./SaveQuickCueModal";

interface QuickCueVersionEntry {
  localId: string;
  parentLocalId: string | null;
  version: number;
  instruction: string | null;
  outputJson: CoachSimulationOutput;
  createdAt: number;
}

function makeQuickCueLocalId(): string {
  return `qcv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatVersionSummary(params: {
  version: number;
  summary?: string | null;
  instruction?: string | null;
}): string {
  if (params.version <= 1) return "最初的建议";
  const cleanedSummary = params.summary?.trim();
  if (cleanedSummary) return cleanedSummary;
  const cleanedInst = params.instruction?.replace(/\s+/g, " ").trim();
  if (cleanedInst) {
    const chars = Array.from(cleanedInst);
    const short = chars.length > 20 ? `${chars.slice(0, 20).join("")}…` : cleanedInst;
    return `按「${short}」改的`;
  }
  return "微调后的建议";
}

export interface CueStageProps {
  /** null = Quick Cue flash mode; non-null = Contact mode */
  contact: ContactRecord | null;
  contacts?: ContactRecord[];
  simulations?: SimulationRecord[];
  lessons?: EpisodicLessonRecord[];
  traitsCount?: number;
  factsCount?: number;
  proposalsCount?: number;
  visionConfigured: boolean;
  deepseekConfigured: boolean;
  onRefresh?: () => Promise<void>;
  onOpenRelationDrawer?: (tab?: RelationDrawerTab) => void;
  onSelectContact?: (contactId: string) => void;
  onOpenSelf?: () => void;
  onBackToOverview?: () => void;
  onBackToContacts?: () => void;
  onUpdateStage?: (stage: RelationshipStage) => Promise<void>;
  onDeleteContact?: () => void;
  onQuickCueSaved?: (res: SaveQuickCueResponse) => Promise<void> | void;
  initialMode?: SimulationMode;
  initialSimId?: string | null;
  pendingSavedSim?: SimulationRecord | null;
  selectedSimIdFromDrawer?: string | null;
  selectedSimSignal?: number;
  onActiveSimChange?: (simId: string | null) => void;
  requestedMode?: SimulationMode | null;
  requestedModeSignal?: number;
  handoffQuickResult?: QuickCueResultData | null;
  handoffQuickResultSignal?: number;
}

const QUICK_MODE_ITEMS: Array<TabItem<QuickCueMode>> = [
  { value: "coach", label: "帮我回" },
  { value: "sandbox", label: "发前看看" },
];

const CONTACT_MODE_ITEMS: Array<TabItem<SimulationMode>> = [
  { value: "coach", label: "帮我回" },
  { value: "sandbox", label: "发前看看" },
  { value: "postmortem", label: "聊后复盘" },
];

function CueWaveLoader({ stages }: { stages: readonly string[] }) {
  const [stageIdx, setStageIdx] = useState(0);

  useEffect(() => {
    setStageIdx(0);
    if (stages.length <= 1) return;
    const timer = window.setInterval(() => {
      setStageIdx((prev) => (prev + 1) % stages.length);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [stages]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[260px] flex-1 flex-col items-center justify-center gap-3.5 px-6 py-16 text-center"
    >
      <SeeCueCatHead mood="thinking" size={48} animated />
      <SeeCueDots active />
      <p className="text-[13px] text-fg-muted transition-opacity">
        {stages[stageIdx] ?? stages[0]}
      </p>
    </div>
  );
}

export function CueStage({
  contact,
  contacts = [],
  simulations = [],
  lessons = [],
  traitsCount = 0,
  factsCount = 0,
  proposalsCount = 0,
  visionConfigured,
  deepseekConfigured,
  onRefresh,
  onOpenRelationDrawer,
  onSelectContact,
  onOpenSelf,
  onBackToOverview,
  onBackToContacts,
  onUpdateStage,
  onDeleteContact,
  onQuickCueSaved,
  initialMode = "coach",
  initialSimId = null,
  pendingSavedSim = null,
  selectedSimIdFromDrawer = null,
  selectedSimSignal = 0,
  onActiveSimChange,
  requestedMode = null,
  requestedModeSignal = 0,
  handoffQuickResult = null,
  handoffQuickResultSignal = 0,
}: CueStageProps) {
  const isQuickCue = contact === null;
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    setIsMobile(
      isMobileLocalRuntime() ||
        (typeof window !== "undefined" &&
          window.matchMedia("(pointer: coarse)").matches)
    );
  }, []);

  // Mode states
  const [quickMode, setQuickMode] = useState<QuickCueMode>("coach");
  const [contactMode, setContactMode] = useState<SimulationMode>(
    () => (contact ? (pendingSavedSim?.mode ?? initialMode) : "coach")
  );
  const [quickStage, setQuickStage] = useState<RelationshipStage>("initial");

  // Draft states (kept separate so switching modes never drops text)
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

  // Execution & result state
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [quickResult, setQuickResult] = useState<QuickCueResultData | null>(null);
  const [quickCueVersions, setQuickCueVersions] = useState<QuickCueVersionEntry[]>([]);
  const [activeQuickCueLocalId, setActiveQuickCueLocalId] = useState<string | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveModalTab, setSaveModalTab] = useState<"existing" | "new">("existing");

  // Coach in-place refinement state
  const [refining, setRefining] = useState(false);
  const [refiningInstruction, setRefiningInstruction] = useState<string | null>(null);
  const [refineError, setRefineError] = useState<string | null>(null);
  const [refineSuccessSeq, setRefineSuccessSeq] = useState(0);
  const [refineInputFocused, setRefineInputFocused] = useState(false);
  const wasComposerFocusedRef = useRef(false);
  const refineAbortRef = useRef<AbortController | null>(null);
  const refineSeqRef = useRef(0);
  const resultScrollRef = useRef<HTMLDivElement | null>(null);

  // Contact simulation selection
  const [activeSimId, setActiveSimId] = useState<string | null>(
    () => (contact ? (pendingSavedSim?.id ?? initialSimId ?? null) : null)
  );
  const [pendingSim, setPendingSim] = useState<SimulationRecord | null>(
    () => (contact && pendingSavedSim?.contactId === contact.id ? pendingSavedSim : null)
  );
  const [originMap, setOriginMap] = useState<Record<string, OriginMeta>>({});

  // Responsive compact input toggle (for medium/mobile result states)
  const [compactInputOpen, setCompactInputOpen] = useState<boolean>(
    () => Boolean(contact && !pendingSavedSim && !initialSimId)
  );

  // Hero peeking cat micro-interaction state
  const [heroDragging, setHeroDragging] = useState(false);
  const [heroSubmitHover, setHeroSubmitHover] = useState(false);
  const [heroInputFocused, setHeroInputFocused] = useState(false);

  const sandboxDraftRef = useRef<HTMLTextAreaElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const prevHandledSignalRef = useRef(selectedSimSignal);
  const prevRequestedModeSignalRef = useRef(requestedModeSignal);
  const prevHandoffQuickResultSignalRef = useRef(0);

  const activeMode: SimulationMode = isQuickCue ? quickMode : contactMode;

  const cancelRefine = () => {
    refineSeqRef.current += 1;
    if (refineAbortRef.current) {
      refineAbortRef.current.abort();
      refineAbortRef.current = null;
    }
    setRefining(false);
    setRefiningInstruction(null);
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (refineAbortRef.current) {
        refineAbortRef.current.abort();
        refineAbortRef.current = null;
      }
    };
  }, []);

  const scrollToCueHeader = () => {
    window.requestAnimationFrame(() => {
      const container = resultScrollRef.current;
      const target = container?.querySelector<HTMLElement>(
        '[data-coach-cue-header="true"]'
      );
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  };

  // Reconcile pendingSim once contact bundle refreshes
  useEffect(() => {
    if (pendingSim && simulations.some((s) => s.id === pendingSim.id)) {
      setPendingSim(null);
    }
  }, [pendingSim, simulations]);

  // Zero-flicker handoff from Quick Cue save -> Contact mode
  useEffect(() => {
    if (!contact || !pendingSavedSim || pendingSavedSim.contactId !== contact.id) {
      return;
    }
    setPendingSim(pendingSavedSim);
    setActiveSimId(pendingSavedSim.id);
    setContactMode(pendingSavedSim.mode);
    setCompactInputOpen(false);
  }, [contact, pendingSavedSim]);

  // Accept handed-off Quick Cue result (e.g. from Windows desktop pet)
  useEffect(() => {
    if (
      !isQuickCue ||
      !handoffQuickResult ||
      handoffQuickResultSignal === prevHandoffQuickResultSignalRef.current
    ) {
      return;
    }
    prevHandoffQuickResultSignalRef.current = handoffQuickResultSignal;
    cancelRefine();
    setRefineError(null);
    setError("");
    setFeedbackError("");
    setCompactInputOpen(false);
    setQuickResult(handoffQuickResult);
    if (handoffQuickResult.mode === "coach" || handoffQuickResult.mode === "sandbox") {
      setQuickMode(handoffQuickResult.mode);
    }
    if (handoffQuickResult.outputJson.mode === "coach") {
      const localId = makeQuickCueLocalId();
      setQuickCueVersions([
        {
          localId,
          parentLocalId: null,
          version: 1,
          instruction: null,
          outputJson: handoffQuickResult.outputJson,
          createdAt: handoffQuickResult.meta.generatedAt || Date.now(),
        },
      ]);
      setActiveQuickCueLocalId(localId);
    } else {
      setQuickCueVersions([]);
      setActiveQuickCueLocalId(null);
    }
  }, [isQuickCue, handoffQuickResult, handoffQuickResultSignal]);

  // Handle requested mode switches from deep links
  useEffect(() => {
    if (!requestedMode || requestedModeSignal === prevRequestedModeSignalRef.current) {
      return;
    }
    prevRequestedModeSignalRef.current = requestedModeSignal;
    if (isQuickCue) {
      if (requestedMode === "coach" || requestedMode === "sandbox") {
        cancelRefine();
        setRefineError(null);
        setQuickMode(requestedMode);
        setError("");
      }
    } else {
      cancelRefine();
      setRefineError(null);
      setContactMode(requestedMode);
      setActiveSimId(null);
      setCompactInputOpen(true);
      setError("");
      setFeedbackError("");
    }
  }, [isQuickCue, requestedMode, requestedModeSignal]);

  // Handle history selection from RelationDrawer
  useEffect(() => {
    if (
      !contact ||
      !selectedSimIdFromDrawer ||
      selectedSimSignal === prevHandledSignalRef.current
    ) {
      return;
    }
    prevHandledSignalRef.current = selectedSimSignal;
    const matched = [
      ...(pendingSim ? [pendingSim] : []),
      ...simulations,
    ].find((s) => s.id === selectedSimIdFromDrawer);
    if (matched) {
      cancelRefine();
      setRefineError(null);
      setActiveSimId(matched.id);
      setContactMode(matched.mode);
      setFeedbackError("");
      setCompactInputOpen(false);
    }
  }, [contact, selectedSimIdFromDrawer, selectedSimSignal, simulations, pendingSim]);

  const allSims = useMemo(() => {
    if (pendingSim && !simulations.some((s) => s.id === pendingSim.id)) {
      return [pendingSim, ...simulations];
    }
    return simulations;
  }, [pendingSim, simulations]);

  const activeSim = useMemo(() => {
    if (isQuickCue || !activeSimId) return null;
    const matched = allSims.find((s) => s.id === activeSimId);
    if (!matched || matched.mode !== contactMode) return null;
    return matched;
  }, [isQuickCue, activeSimId, allSims, contactMode]);

  const activeCoachThread = useMemo(() => {
    if (isQuickCue || !activeSim || activeSim.mode !== "coach") return [];
    const rootId = getSimulationRootId(activeSim);
    return allSims
      .filter((s) => s.mode === "coach" && getSimulationRootId(s) === rootId)
      .sort((a, b) => {
        const va = getSimulationVersion(a);
        const vb = getSimulationVersion(b);
        if (va !== vb) return va - vb;
        if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
        return a.id.localeCompare(b.id);
      });
  }, [isQuickCue, activeSim, allSims]);

  const activeQuickCueEntry = useMemo(() => {
    if (!isQuickCue || quickCueVersions.length === 0) return null;
    if (activeQuickCueLocalId) {
      const found = quickCueVersions.find((v) => v.localId === activeQuickCueLocalId);
      if (found) return found;
    }
    return quickCueVersions[quickCueVersions.length - 1] ?? null;
  }, [isQuickCue, quickCueVersions, activeQuickCueLocalId]);

  const displayedQuickCoachOutput: CoachSimulationOutput | null = useMemo(() => {
    if (!isQuickCue || !quickResult || quickResult.outputJson.mode !== "coach") {
      return null;
    }
    return activeQuickCueEntry?.outputJson ?? quickResult.outputJson;
  }, [isQuickCue, quickResult, activeQuickCueEntry]);

  const latestModeSim = useMemo(() => {
    if (isQuickCue) return null;
    return allSims.find((s) => s.mode === contactMode) ?? null;
  }, [isQuickCue, allSims, contactMode]);

  useEffect(() => {
    onActiveSimChange?.(activeSim?.id ?? null);
  }, [activeSim?.id, onActiveSimChange]);

  const activeOriginSim = useMemo(() => {
    if (!activeSim || activeSim.mode !== "sandbox") return null;
    const meta = originMap[activeSim.id];
    if (!meta) return null;
    return allSims.find((s) => s.id === meta.originSimId) ?? null;
  }, [activeSim, originMap, allSims]);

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
      ? "正在拟回法…"
      : activeMode === "sandbox"
        ? "正在看反应…"
        : "正在复盘…"
    : activeMode === "coach"
      ? "帮我想怎么回"
      : activeMode === "sandbox"
        ? "发前看看反应"
        : "开始复盘";

  const loadingStages = useMemo(() => {
    const hasImages =
      activeMode === "coach"
        ? coachDraft.images.length > 0
        : activeMode === "sandbox"
          ? sandboxDraft.images.length > 0
          : postmortemDraft.images.length > 0;
    if (activeMode === "coach") {
      return hasImages ? CUE_LOADING_STAGES.coachWithImages : CUE_LOADING_STAGES.coach;
    }
    if (activeMode === "sandbox") {
      return hasImages ? CUE_LOADING_STAGES.sandboxWithImages : CUE_LOADING_STAGES.sandbox;
    }
    return hasImages
      ? CUE_LOADING_STAGES.postmortemWithImages
      : CUE_LOADING_STAGES.postmortem;
  }, [
    activeMode,
    coachDraft.images.length,
    sandboxDraft.images.length,
    postmortemDraft.images.length,
  ]);

  const focusSandboxDraft = () => {
    window.requestAnimationFrame(() => {
      const candidates = document.querySelectorAll<HTMLTextAreaElement>(
        '[data-sandbox-draft="true"]'
      );
      for (const el of candidates) {
        if (el.getClientRects().length > 0) {
          el.focus();
          break;
        }
      }
    });
  };

  const handleCopy = async (key: string, messages: string[]) => {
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
      setFeedbackError("复制没成功，长按或选中复制一下");
    }
  };

  const handleRunQuickCue = async () => {
    if (running || !canSubmit) return;
    if (!deepseekConfigured) {
      openQuickKeyModal();
      return;
    }

    setRunning(true);
    setError("");
    setRefineError(null);
    cancelRefine();
    setCompactInputOpen(false);
    setHeroInputFocused(false);
    const modeAtSubmit = quickMode;

    const payload =
      modeAtSubmit === "coach"
        ? {
            mode: "coach" as const,
            inputContext: coachDraft.context,
            userGoal: coachDraft.goal.trim() || undefined,
            relationshipStage: quickStage,
            imageDataUrls:
              coachDraft.images.length > 0 ? coachDraft.images : undefined,
          }
        : {
            mode: "sandbox" as const,
            draftMessage: sandboxDraft.draft.trim(),
            inputContext: sandboxDraft.background.trim(),
            userGoal: sandboxDraft.worry.trim() || undefined,
            relationshipStage: quickStage,
            imageDataUrls:
              sandboxDraft.images.length > 0 ? sandboxDraft.images : undefined,
          };

    try {
      const res = await apiFetch("/api/quick-cue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 428) {
        setCompactInputOpen(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.quickCue) {
        throw new Error(data?.error || "这次没连上，再试一次吧");
      }
      const nextResult = data.quickCue as QuickCueResultData;
      setQuickResult(nextResult);
      if (nextResult.outputJson.mode === "coach") {
        const localId = makeQuickCueLocalId();
        setQuickCueVersions([
          {
            localId,
            parentLocalId: null,
            version: 1,
            instruction: null,
            outputJson: nextResult.outputJson,
            createdAt: nextResult.meta.generatedAt || Date.now(),
          },
        ]);
        setActiveQuickCueLocalId(localId);
      } else {
        setQuickCueVersions([]);
        setActiveQuickCueLocalId(null);
      }
      if (modeAtSubmit === "coach") {
        setCoachDraft((prev) => ({ ...prev, images: [] }));
      } else {
        setSandboxDraft((prev) => ({ ...prev, images: [] }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "这次没连上，再试一次吧");
      setCompactInputOpen(true);
    } finally {
      setRunning(false);
    }
  };

  const handleRunContactSim = async () => {
    if (!contact || running || !canSubmit) return;
    if (!deepseekConfigured) {
      openQuickKeyModal();
      return;
    }

    setRunning(true);
    setError("");
    setFeedbackError("");
    setRefineError(null);
    cancelRefine();
    setCompactInputOpen(false);

    const modeAtSubmit = contactMode;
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
            imageDataUrls:
              coachDraft.images.length > 0 ? coachDraft.images : undefined,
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
      if (res.status === 428) {
        setCompactInputOpen(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.simulation) {
        throw new Error(data?.error || "这次没连上，再试一次吧");
      }

      const created: SimulationRecord = data.simulation;
      setPendingSim(created);
      setActiveSimId(created.id);
      setContactMode(created.mode);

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

      await onRefresh?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "这次没连上，再试一次吧");
      setCompactInputOpen(true);
    } finally {
      setRunning(false);
    }
  };

  const handleSubmit = () => {
    if (isQuickCue) {
      void handleRunQuickCue();
    } else {
      void handleRunContactSim();
    }
  };

  const handleRefineContactCoach = async (instruction: string) => {
    if (!contact || !activeSim || activeSim.mode !== "coach" || refining || running) {
      return;
    }
    if (!deepseekConfigured) {
      openQuickKeyModal();
      return;
    }
    const maxVersion = activeCoachThread.reduce(
      (max, item) => Math.max(max, getSimulationVersion(item)),
      1
    );
    if (maxVersion >= SIMULATE_LIMITS.maxRefinementVersion) {
      setRefineError("本轮微调已达 10 版上限，可点击右上角「带去问问 SeeCue」继续深聊");
      return;
    }

    const seq = ++refineSeqRef.current;
    const controller = new AbortController();
    refineAbortRef.current = controller;
    setRefining(true);
    setRefiningInstruction(instruction);
    setRefineError(null);

    try {
      const res = await apiFetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: contact.id,
          mode: "coach",
          refinement: {
            parentSimulationId: activeSim.id,
            instruction,
          },
        }),
        signal: controller.signal,
      });
      if (refineSeqRef.current !== seq) return;
      if (res.status === 428) {
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.simulation) {
        throw new Error(data?.error || "这次没改成功，再试一次吧");
      }
      const created: SimulationRecord = data.simulation;
      setPendingSim(created);
      setActiveSimId(created.id);
      setRefineSuccessSeq((n) => n + 1);
      scrollToCueHeader();
      await onRefresh?.();
    } catch (e) {
      if (refineSeqRef.current !== seq) return;
      if (e instanceof Error && e.name === "AbortError") {
        return;
      }
      setRefineError(e instanceof Error ? e.message : "这次没改成功，再试一次吧");
    } finally {
      if (refineSeqRef.current === seq) {
        refineAbortRef.current = null;
        setRefining(false);
        setRefiningInstruction(null);
      }
    }
  };

  const handleRefineQuickCueCoach = async (instruction: string) => {
    if (
      !isQuickCue ||
      !quickResult ||
      quickResult.outputJson.mode !== "coach" ||
      !displayedQuickCoachOutput ||
      refining ||
      running
    ) {
      return;
    }
    if (!deepseekConfigured) {
      openQuickKeyModal();
      return;
    }
    const maxVersion = quickCueVersions.reduce(
      (max, item) => Math.max(max, item.version),
      1
    );
    if (maxVersion >= SIMULATE_LIMITS.maxRefinementVersion) {
      setRefineError("本轮微调已达 10 版上限，可点击右上角「带去问问 SeeCue」继续深聊");
      return;
    }

    const currentEntry = activeQuickCueEntry;
    const byId = new Map(quickCueVersions.map((v) => [v.localId, v]));
    const ancestorChain: QuickCueVersionEntry[] = [];
    let cursor = currentEntry;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor.localId)) {
      visited.add(cursor.localId);
      ancestorChain.push(cursor);
      cursor = cursor.parentLocalId ? byId.get(cursor.parentLocalId) ?? null : null;
    }
    ancestorChain.reverse();

    const priorTurns = ancestorChain
      .filter((v) => v.version >= 2 && Boolean(v.instruction))
      .slice(-SIMULATE_LIMITS.maxQuickCueHistoryTurns)
      .map((v) => ({
        version: v.version,
        instruction: v.instruction!,
        summary: v.outputJson.refinementSummary,
      }));

    const seq = ++refineSeqRef.current;
    const controller = new AbortController();
    refineAbortRef.current = controller;
    setRefining(true);
    setRefiningInstruction(instruction);
    setRefineError(null);

    try {
      const res = await apiFetch("/api/quick-cue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "coach",
          inputContext: quickResult.resolvedInputContext,
          userGoal: quickResult.userGoal || undefined,
          relationshipStage: quickResult.stageSnapshot,
          refinement: {
            instruction,
            previousOutput: displayedQuickCoachOutput,
            priorTurns,
          },
        }),
        signal: controller.signal,
      });
      if (refineSeqRef.current !== seq) return;
      if (res.status === 428) {
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.quickCue?.outputJson) {
        throw new Error(data?.error || "这次没改成功，再试一次吧");
      }
      const nextQuick = data.quickCue as QuickCueResultData;
      if (nextQuick.outputJson.mode !== "coach") {
        throw new Error("返回结果格式异常");
      }
      const rootLocalId = quickCueVersions[0]?.localId ?? "root";
      const parentLocalId = currentEntry?.localId ?? rootLocalId;
      const nextVersion = maxVersion + 1;
      const localId = makeQuickCueLocalId();
      const entryOutput: CoachSimulationOutput = {
        ...nextQuick.outputJson,
        mode: "coach",
        refinement: {
          rootSimulationId: rootLocalId,
          parentSimulationId: parentLocalId,
          instruction,
          version: nextVersion,
        },
      };
      const entry: QuickCueVersionEntry = {
        localId,
        parentLocalId,
        version: nextVersion,
        instruction,
        outputJson: entryOutput,
        createdAt: nextQuick.meta.generatedAt || Date.now(),
      };
      setQuickCueVersions((prev) => [...prev, entry]);
      setActiveQuickCueLocalId(localId);
      setQuickResult({
        ...quickResult,
        outputJson: entryOutput,
        meta: nextQuick.meta,
      });
      setRefineSuccessSeq((n) => n + 1);
      scrollToCueHeader();
    } catch (e) {
      if (refineSeqRef.current !== seq) return;
      if (e instanceof Error && e.name === "AbortError") {
        return;
      }
      setRefineError(e instanceof Error ? e.message : "这次没改成功，再试一次吧");
    } finally {
      if (refineSeqRef.current === seq) {
        refineAbortRef.current = null;
        setRefining(false);
        setRefiningInstruction(null);
      }
    }
  };

  const handleHandoffToAgent = () => {
    if (isQuickCue) {
      if (!quickResult || !displayedQuickCoachOutput) return;
      const clampedContext =
        quickResult.resolvedInputContext.length > 4000
          ? quickResult.resolvedInputContext.slice(0, 4000)
          : quickResult.resolvedInputContext;
      const draft: AgentCoachHandoffDraft = {
        source: "quick_cue_coach",
        stageSnapshot: quickResult.stageSnapshot,
        inputContext: clampedContext,
        userGoal: quickResult.userGoal ?? null,
        versionNumber: activeQuickCueEntry?.version ?? 1,
        refinementInstruction: activeQuickCueEntry?.instruction ?? null,
        output: displayedQuickCoachOutput,
      };
      navigateApp({ view: "agent", agentCoachHandoff: draft });
      return;
    }

    if (!contact || !activeSim || activeSim.outputJson.mode !== "coach") return;
    const clampedContext =
      activeSim.inputContext.length > 4000
        ? activeSim.inputContext.slice(0, 4000)
        : activeSim.inputContext;
    const draft: AgentCoachHandoffDraft = {
      source: "contact_coach",
      contactId: contact.id,
      contactNickname: contact.nickname,
      simulationId: activeSim.id,
      stageSnapshot: activeSim.stageSnapshot as RelationshipStage,
      inputContext: clampedContext,
      userGoal: activeSim.userGoal ?? null,
      versionNumber: getSimulationVersion(activeSim),
      refinementInstruction: activeSim.outputJson.refinement?.instruction ?? null,
      output: activeSim.outputJson,
    };
    navigateApp({ view: "agent", agentCoachHandoff: draft });
  };

  const handleResetQuickCue = () => {
    cancelRefine();
    setRefineError(null);
    setQuickResult(null);
    setQuickCueVersions([]);
    setActiveQuickCueLocalId(null);
    setError("");
    setCompactInputOpen(false);
    setHeroInputFocused(false);
    setCoachDraft({ context: "", goal: "", images: [] });
    setSandboxDraft({ draft: "", background: "", worry: "", images: [] });
  };

  const handleTestCoachOption = (option: CoachStrategyOption) => {
    if (isQuickCue) {
      if (!quickResult) return;
      setSandboxDraft({
        draft: clampString(option.messages.join("\n"), SIMULATE_LIMITS.draftMessage),
        background: clampString(
          quickResult.resolvedInputContext,
          SIMULATE_LIMITS.inputContext
        ),
        worry: clampString(quickResult.userGoal ?? "", SIMULATE_LIMITS.userGoal),
        images: [],
        originLabel: option.riskLabel,
      });
      setQuickMode("sandbox");
      setCompactInputOpen(true);
      setError("");
      focusSandboxDraft();
      return;
    }

    if (!activeSim) return;
    setSandboxDraft({
      draft: clampString(option.messages.join("\n"), SIMULATE_LIMITS.draftMessage),
      background: clampString(activeSim.inputContext, SIMULATE_LIMITS.inputContext),
      worry: clampString(activeSim.userGoal ?? "", SIMULATE_LIMITS.userGoal),
      images: [],
      originSimId: activeSim.id,
      originLabel: option.riskLabel,
    });
    setActiveSimId(null);
    setContactMode("sandbox");
    setCompactInputOpen(true);
    setError("");
    setFeedbackError("");
    focusSandboxDraft();
  };

  const handleRetestRewrite = (messages: string[]) => {
    const rawSource = isQuickCue
      ? quickResult?.resolvedInputContext ?? ""
      : activeSim?.inputContext ?? "";
    const parsed = rawSource ? parseSandboxInputContext(rawSource) : null;
    const goalSource = isQuickCue
      ? quickResult?.userGoal ?? ""
      : activeSim?.userGoal ?? "";

    setSandboxDraft((prev) => ({
      ...prev,
      draft: clampString(messages.join("\n"), SIMULATE_LIMITS.draftMessage),
      background: parsed
        ? clampString(parsed.chatContext, SIMULATE_LIMITS.inputContext)
        : prev.background,
      worry: clampString(goalSource, SIMULATE_LIMITS.userGoal),
      images: [],
      originSimId: undefined,
      originLabel: undefined,
    }));

    if (isQuickCue) {
      setQuickMode("sandbox");
    } else {
      setActiveSimId(null);
      setContactMode("sandbox");
    }
    setCompactInputOpen(true);
    setError("");
    setFeedbackError("");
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
      setContactMode("coach");
    } else if (sim.mode === "sandbox") {
      const parsed = parseSandboxInputContext(sim.inputContext);
      setSandboxDraft({
        draft: clampString(parsed.draftMessage, SIMULATE_LIMITS.draftMessage),
        background: clampString(parsed.chatContext, SIMULATE_LIMITS.inputContext),
        worry: clampString(sim.userGoal ?? "", SIMULATE_LIMITS.userGoal),
        images: [],
        originSimId: undefined,
        originLabel: undefined,
      });
      setContactMode("sandbox");
      focusSandboxDraft();
    } else {
      setPostmortemDraft({
        context: clampString(sim.inputContext, SIMULATE_LIMITS.inputContext),
        focus: clampString(sim.userGoal ?? "", SIMULATE_LIMITS.userGoal),
        images: [],
      });
      setContactMode("postmortem");
    }
    setCompactInputOpen(true);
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
        throw new Error(data?.error || "反馈没存上");
      }
      setPendingSim((prev) =>
        prev && prev.id === sim.id ? { ...prev, userFeedback: value } : prev
      );
      await onRefresh?.();
    } catch (e) {
      setFeedbackError(e instanceof Error ? e.message : "反馈没存上");
    } finally {
      setSavingFeedback(false);
    }
  };

  const hasResult = isQuickCue ? Boolean(quickResult) : Boolean(activeSim);
  const hasContextHistory = traitsCount > 0 || lessons.length > 0 || factsCount > 0;
  const recentShortcuts = contacts.slice(0, 3);
  const shouldCollapseCompact = hasResult && !running && !compactInputOpen;

  // Notify AppShell when Quick Cue composer OR coach refine input is focused/expanded so mobile/iOS bars hide cleanly
  const quickComposerActive =
    refineInputFocused ||
    (isQuickCue &&
      (quickResult ? compactInputOpen || running : heroInputFocused || running));
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (quickComposerActive === wasComposerFocusedRef.current) return;
    wasComposerFocusedRef.current = quickComposerActive;
    window.dispatchEvent(
      new CustomEvent<{ focused: boolean; source: "agent" | "cue" }>(
        "seecue:composer-focus",
        {
          detail: { focused: quickComposerActive, source: "cue" },
        }
      )
    );
  }, [quickComposerActive]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    return () => {
      wasComposerFocusedRef.current = false;
      window.dispatchEvent(
        new CustomEvent<{ focused: boolean; source: "agent" | "cue" }>(
          "seecue:composer-focus",
          {
            detail: { focused: false, source: "cue" },
          }
        )
      );
    };
  }, []);

  const contextPill = !isQuickCue && (
    <button
      type="button"
      onClick={() => onOpenRelationDrawer?.("profile")}
      className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-xs text-fg-muted transition-colors hover:bg-hover-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
    >
      <Sparkles className="size-3.5 shrink-0 text-accent-fg" strokeWidth={1.75} aria-hidden="true" />
      {hasContextHistory ? (
        <span className="truncate tabular-nums">
          带上了 {traitsCount} 条印象 · {lessons.length} 条经验 · {factsCount} 件小事
        </span>
      ) : (
        <span className="truncate">还没记 TA 的习惯 · 点此记几条</span>
      )}
    </button>
  );

  // ============================================
  // Render: Quick Cue Empty Hero State
  // ============================================
  if (isQuickCue && !quickResult && !running) {
    const heroHasImages =
      quickMode === "coach"
        ? coachDraft.images.length > 0
        : sandboxDraft.images.length > 0;
    const heroHasText =
      quickMode === "coach"
        ? Boolean(coachDraft.context.trim() || coachDraft.goal.trim())
        : Boolean(
            sandboxDraft.draft.trim() ||
              sandboxDraft.background.trim() ||
              sandboxDraft.worry.trim()
          );
    const heroCatMood =
      heroDragging || heroHasImages || (heroSubmitHover && canSubmit)
        ? "thinking"
        : "peek";

    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 md:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[13px] font-medium text-fg">召唤军师</span>
          </div>
          <SegmentedControl
            ariaLabel="选择方式"
            size="sm"
            value={quickMode}
            onChange={(next) => {
              cancelRefine();
              setRefineError(null);
              setQuickMode(next);
              setQuickCueVersions([]);
              setActiveQuickCueLocalId(null);
              setError("");
            }}
            items={QUICK_MODE_ITEMS}
          />
        </header>

        <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 pt-8 pb-[calc(2rem+var(--nm-native-bottom-inset))] sm:px-6">
          <div className="my-auto flex w-full max-w-[640px] flex-col items-center pb-[6vh]">
            <h1 className="text-center text-[22px] font-medium tracking-tight text-fg sm:text-[24px]">
              {quickMode === "coach"
                ? "发来什么了？贴给我看看"
                : "准备发什么？发前先看看反应"}
            </h1>

            {!deepseekConfigured && (
              <button
                type="button"
                onClick={() => openQuickKeyModal()}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-warning-border bg-warning-bg px-3 py-1 text-xs text-warning-fg transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                <KeyRound className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>还没连上 AI · 填写 API Key 就能用</span>
                <ArrowRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}

            <div className="group/composer mt-2 flex w-full flex-col items-center">
              <SeeCueCatPeek
                mood={heroCatMood}
                lookingDown={heroInputFocused || heroHasText}
                className="relative z-10 -mb-[14px] select-none"
              />
              <CueInputPane
                idPrefix="hero"
                variant="hero"
                mode={quickMode}
                isQuickCue
                stage={quickStage}
                onStageChange={setQuickStage}
                coachDraft={coachDraft}
                sandboxDraft={sandboxDraft}
                postmortemDraft={postmortemDraft}
                onCoachDraftChange={setCoachDraft}
                onSandboxDraftChange={setSandboxDraft}
                onPostmortemDraftChange={setPostmortemDraft}
                sandboxDraftRef={sandboxDraftRef}
                visionConfigured={visionConfigured}
                deepseekConfigured={deepseekConfigured}
                running={running}
                canSubmit={canSubmit}
                error={error}
                submitLabel={submitLabel}
                onSubmit={handleSubmit}
                onDraggingChange={setHeroDragging}
                onSubmitHoverChange={setHeroSubmitHover}
                onInputFocusChange={setHeroInputFocused}
              />
            </div>

            {/* 1-Line Lightweight Shortcuts */}
            <div className="mt-5 flex w-full flex-wrap items-center justify-center gap-2 text-xs text-fg-subtle">
              {recentShortcuts.length > 0 ? (
                <>
                  <span>或直接帮 TA 回：</span>
                  {recentShortcuts.map((c) => {
                    const pending = (c.pendingProposalsCount || 0) > 0;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSelectContact?.(c.id)}
                        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-xs text-fg-secondary transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                      >
                        <span
                          className={cn(
                            "flex size-4 items-center justify-center rounded-full text-[10px] font-medium",
                            getContactAvatarTone(c.id)
                          )}
                          aria-hidden="true"
                        >
                          {getContactInitial(c.nickname)}
                        </span>
                        <span className="max-w-[96px] truncate">{c.nickname}</span>
                        {pending && (
                          <span
                            className="size-1.5 rounded-full bg-warning-fg"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </>
              ) : (
                <>
                  <span>试试这样贴：</span>
                  {QUICK_CUE_EXAMPLE_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => {
                        setQuickMode("coach");
                        setCoachDraft((prev) => ({ ...prev, context: chip.text }));
                      }}
                      className="rounded-full border border-line bg-surface px-3 py-1 text-xs text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                    >
                      {chip.label}
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================
  // Render: Unified Stage (Quick Cue Result OR Contact Mode)
  // ============================================
  const renderInputPane = (idPrefix: string) => (
    <CueInputPane
      idPrefix={idPrefix}
      variant="sidebar"
      mode={activeMode}
      isQuickCue={isQuickCue}
      stage={isQuickCue ? quickStage : contact?.relationshipStage}
      onStageChange={isQuickCue ? setQuickStage : undefined}
      coachDraft={coachDraft}
      sandboxDraft={sandboxDraft}
      postmortemDraft={postmortemDraft}
      onCoachDraftChange={setCoachDraft}
      onSandboxDraftChange={setSandboxDraft}
      onPostmortemDraftChange={setPostmortemDraft}
      sandboxDraftRef={sandboxDraftRef}
      visionConfigured={visionConfigured}
      deepseekConfigured={deepseekConfigured}
      running={running}
      canSubmit={canSubmit}
      error={error}
      submitLabel={submitLabel}
      onSubmit={handleSubmit}
      contextPill={contextPill}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      {/* Top Bar */}
      {isQuickCue ? (
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 md:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[13px] font-medium text-fg">召唤军师</span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <SegmentedControl
              ariaLabel="选择方式"
              size="sm"
              value={quickMode}
              onChange={(next) => {
                if (next === quickMode) return;
                cancelRefine();
                setRefineError(null);
                setQuickMode(next);
                if (quickResult && quickResult.mode !== next) {
                  setQuickResult(null);
                }
                setQuickCueVersions([]);
                setActiveQuickCueLocalId(null);
                setError("");
              }}
              items={QUICK_MODE_ITEMS}
              disabled={running}
            />
            <Button
              variant="ghost"
              size="sm"
              icon={Plus}
              disabled={running}
              onClick={handleResetQuickCue}
            >
              <span className="hidden sm:inline">新一句</span>
            </Button>
          </div>
        </header>
      ) : (
        <>
          <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-3.5 md:px-5">
            <div className="flex min-w-0 items-center gap-1.5 md:gap-2">
              {onBackToOverview ? (
                <button
                  type="button"
                  onClick={onBackToOverview}
                  className="-ml-1.5 inline-flex h-8 min-w-0 items-center gap-0.5 rounded-lg px-1.5 text-[14px] font-medium text-fg transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                >
                  <ChevronLeft
                    className="size-4 shrink-0 text-fg-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="max-w-[140px] truncate sm:max-w-[180px]">
                    {contact.nickname}
                  </span>
                </button>
              ) : (
                <>
                  {onBackToContacts && (
                    <IconButton
                      icon={ChevronLeft}
                      label="返回联系人列表"
                      size="sm"
                      className="-ml-1 md:hidden"
                      onClick={onBackToContacts}
                    />
                  )}
                  <h1 className="truncate text-[15px] font-medium text-fg">
                    {contact.nickname}
                  </h1>
                </>
              )}
              {onUpdateStage && (
                <div className="relative inline-flex shrink-0 items-center">
                  <select
                    aria-label="现在什么关系"
                    value={contact.relationshipStage}
                    onChange={(e) =>
                      void onUpdateStage(e.target.value as RelationshipStage)
                    }
                    className="h-7 cursor-pointer appearance-none rounded-lg bg-transparent pl-1.5 pr-5 text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                  >
                    {RELATIONSHIP_STAGES.map((s) => (
                      <option key={s.value} value={s.value} className="bg-surface text-fg">
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-1 size-3 text-fg-subtle"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </div>
              )}
            </div>

            <SegmentedControl
              ariaLabel="选择模式"
              size="sm"
              value={contactMode}
              onChange={(next) => {
                cancelRefine();
                setRefineError(null);
                setContactMode(next);
                setActiveSimId(null);
                setCompactInputOpen(true);
                setError("");
                setFeedbackError("");
              }}
              items={CONTACT_MODE_ITEMS}
              disabled={running}
              className="hidden lg:inline-flex"
            />

            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="subtle"
                size="sm"
                icon={UserRound}
                title={isMobile ? "TA 的档案" : "TA 的档案 (Ctrl/⌘ + ])"}
                onClick={() => onOpenRelationDrawer?.("profile")}
                className="h-7 px-2.5 text-xs"
              >
                <span className="hidden sm:inline">TA 的档案</span>
                {proposalsCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-warning-bg px-1.5 py-px text-[11px] font-medium tabular-nums text-warning-fg">
                    <span
                      className="size-1.5 rounded-full bg-warning-fg"
                      aria-hidden="true"
                    />
                    {proposalsCount}
                  </span>
                )}
              </Button>

              <ActionMenu
                label="更多操作"
                items={[
                  {
                    key: "history",
                    label: "查看军师记录",
                    icon: History,
                    onSelect: () => onOpenRelationDrawer?.("history"),
                  },
                  ...(onBackToContacts
                    ? [
                        {
                          key: "switch",
                          label: "切换联系人",
                          icon: Users,
                          className: "md:hidden",
                          onSelect: onBackToContacts,
                        },
                      ]
                    : []),
                  ...(onDeleteContact
                    ? [
                        {
                          key: "delete",
                          label: "删除联系人",
                          icon: Trash2,
                          tone: "danger" as const,
                          separatorBefore: true,
                          onSelect: onDeleteContact,
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          </header>

          {/* Compact Mode Switcher for Tablet & Mobile */}
          <div className="flex h-10 shrink-0 items-center border-b border-line px-3.5 lg:hidden">
            <SegmentedControl
              ariaLabel="选择模式"
              size="sm"
              value={contactMode}
              onChange={(next) => {
                cancelRefine();
                setRefineError(null);
                setContactMode(next);
                setActiveSimId(null);
                setCompactInputOpen(true);
                setError("");
                setFeedbackError("");
              }}
              items={CONTACT_MODE_ITEMS}
              disabled={running}
              className="w-full [&>button]:flex-1 [&>button]:justify-center"
            />
          </div>
        </>
      )}

      {/* Tablet / Narrow Desktop Collapsible Input Bar */}
      <div className="hidden shrink-0 border-b border-line bg-surface/60 md:block xl:hidden">
        {shouldCollapseCompact ? (
          <button
            type="button"
            onClick={() => setCompactInputOpen(true)}
            className="flex h-10 w-full items-center justify-between px-4 text-xs text-fg-muted transition-colors hover:bg-hover-subtle hover:text-fg"
          >
            <span className="truncate">
              {activeMode === "coach"
                ? "TA 又回了 · 贴新消息或改原话"
                : "点此修改刚才的话或再贴一段截图"}
            </span>
            <ChevronDown className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <div className="flex max-h-[42vh] flex-col overflow-hidden">
            {hasResult && !running && (
              <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-1.5">
                <span className="text-xs text-fg-subtle">修改或继续贴</span>
                <button
                  type="button"
                  onClick={() => setCompactInputOpen(false)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs text-fg-muted hover:bg-hover hover:text-fg"
                >
                  收起
                  <ChevronUp className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            )}
            <div className="flex min-h-0 flex-auto flex-col overflow-hidden">
              {renderInputPane("md")}
            </div>
          </div>
        )}
      </div>

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop XL+ Left Input Pane */}
        <section
          aria-label="输入内容"
          className="hidden w-[360px] shrink-0 flex-col overflow-hidden border-r border-line bg-canvas xl:flex"
        >
          {renderInputPane("xl")}
        </section>

        {/* Right / Full-Width Result Canvas */}
        <section aria-label="军师建议" className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {running ? (
            <CueWaveLoader stages={loadingStages} />
          ) : isQuickCue && quickResult ? (
            <>
              <div
                ref={resultScrollRef}
                className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8"
              >
                <div className="mx-auto max-w-[700px] space-y-7">
                  {quickResult.outputJson.mode === "coach" && displayedQuickCoachOutput ? (() => {
                    const currentIdx = activeQuickCueEntry
                      ? quickCueVersions.findIndex((v) => v.localId === activeQuickCueEntry.localId)
                      : -1;
                    const versionTotal = quickCueVersions.length;
                    const versionProps: CoachVersionProps | undefined =
                      versionTotal > 1 && currentIdx >= 0 && activeQuickCueEntry
                        ? {
                            index: currentIdx + 1,
                            total: versionTotal,
                            summary: formatVersionSummary({
                              version: activeQuickCueEntry.version,
                              summary: activeQuickCueEntry.outputJson.refinementSummary,
                              instruction: activeQuickCueEntry.instruction,
                            }),
                            fullInstruction: activeQuickCueEntry.instruction ?? undefined,
                            onPrev: () => {
                              const prevEntry = quickCueVersions[currentIdx - 1];
                              if (prevEntry) {
                                setActiveQuickCueLocalId(prevEntry.localId);
                                setRefineError(null);
                              }
                            },
                            onNext: () => {
                              const nextEntry = quickCueVersions[currentIdx + 1];
                              if (nextEntry) {
                                setActiveQuickCueLocalId(nextEntry.localId);
                                setRefineError(null);
                              }
                            },
                          }
                        : undefined;
                    const maxVer = quickCueVersions.reduce(
                      (m, v) => Math.max(m, v.version),
                      1
                    );
                    return (
                      <CoachResult
                        output={displayedQuickCoachOutput}
                        copiedKey={copiedKey}
                        onCopy={handleCopy}
                        onTestDraft={handleTestCoachOption}
                        version={versionProps}
                        refining={refining}
                        footer={
                          <CoachRefineBar
                            refining={refining}
                            refiningInstruction={refiningInstruction}
                            refineSuccessSeq={refineSuccessSeq}
                            error={refineError}
                            reachedLimit={maxVer >= SIMULATE_LIMITS.maxRefinementVersion}
                            disabled={running}
                            onRefine={(inst) => void handleRefineQuickCueCoach(inst)}
                            onCancelRefine={cancelRefine}
                            onHandoffToAgent={handleHandoffToAgent}
                            onFocusChange={setRefineInputFocused}
                          />
                        }
                      />
                    );
                  })() : quickResult.outputJson.mode === "sandbox" ? (
                    <SandboxResult
                      output={quickResult.outputJson}
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                      onRetestRewrite={handleRetestRewrite}
                    />
                  ) : quickResult.outputJson.mode === "postmortem" ? (
                    <div className="space-y-6">
                      <section className="space-y-2 border-b border-line pb-5">
                        <h3 className="text-xs font-medium text-fg-subtle">复盘总评</h3>
                        <p className="text-[14px] leading-relaxed text-fg">
                          {quickResult.outputJson.overallVerdict}
                        </p>
                        {quickResult.outputJson.moodTrajectory && (
                          <p className="text-[13px] leading-relaxed text-fg-secondary">
                            {quickResult.outputJson.moodTrajectory}
                          </p>
                        )}
                      </section>
                      {quickResult.outputJson.turningPoints.length > 0 && (
                        <section className="space-y-4">
                          <h3 className="text-xs font-medium text-fg-subtle">关键转折</h3>
                          <div className="space-y-4 divide-y divide-line">
                            {quickResult.outputJson.turningPoints.map((tp, idx) => (
                              <div key={idx} className="space-y-2 pt-4 first:pt-0">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-fg-secondary">
                                    {tp.speaker === "self" ? "我说的" : "TA 说的"}
                                  </span>
                                  <span className="text-fg-muted">“{tp.quote}”</span>
                                </div>
                                <p className="text-[13px] leading-relaxed text-fg-secondary">
                                  {tp.analysis}
                                </p>
                                {tp.betterAlternative && tp.betterAlternative.length > 0 && (
                                  <div className="space-y-1.5 rounded-xl border border-line bg-surface/60 px-3 py-2.5">
                                    <div className="text-[11px] font-medium text-fg-subtle">
                                      可以这样回
                                    </div>
                                    <ul className="space-y-1 text-[13px] text-fg">
                                      {tp.betterAlternative.map((line, lIdx) => (
                                        <li key={lIdx}>{line}</li>
                                      ))}
                                    </ul>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() =>
                                        void handleCopy(
                                          `quick-pm-${idx}`,
                                          tp.betterAlternative ?? []
                                        )
                                      }
                                    >
                                      {copiedKey === `quick-pm-${idx}` ? "已复制" : "复制"}
                                    </Button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </section>
                      )}
                      {quickResult.outputJson.nextStepAdvice && (
                        <section className="space-y-1.5 border-t border-line pt-4">
                          <h3 className="text-xs font-medium text-fg-subtle">下次怎么聊</h3>
                          <p className="text-[13px] leading-relaxed text-fg-secondary">
                            {quickResult.outputJson.nextStepAdvice}
                          </p>
                        </section>
                      )}
                    </div>
                  ) : null}

                  {/* Quick Cue Attribution Bar */}
                  <div className="space-y-2.5 border-t border-line pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
                      <p className="text-[13px] text-fg-secondary">
                        要把这次记到某位 TA 名下吗？下次建议会更懂你们
                      </p>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {contacts.length > 0 && (
                          <Button
                            variant="subtle"
                            size="sm"
                            icon={BookmarkPlus}
                            onClick={() => {
                              setSaveModalTab("existing");
                              setSaveModalOpen(true);
                            }}
                          >
                            归给已有联系人
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={Plus}
                          onClick={() => {
                            setSaveModalTab("new");
                            setSaveModalOpen(true);
                          }}
                        >
                          新建 TA 并保存
                        </Button>
                      </div>
                    </div>

                    {!quickResult.meta.selfStyleApplied && onOpenSelf && (
                      <button
                        type="button"
                        onClick={onOpenSelf}
                        className="block px-1 text-left text-xs text-fg-subtle transition-colors hover:text-accent-fg"
                      >
                        未设置个人风格 · 去「我的说话风格」校准专属口吻
                      </button>
                    )}
                  </div>

                  <div className="mt-6 border-t border-line pt-3">
                    <AiDisclaimer variant="default" />
                  </div>
                </div>
              </div>
            </>
          ) : !isQuickCue && activeSim ? (
            <>
              {/* Contact Result Meta Header */}
              <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line px-5">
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
                  <span className="text-fg-subtle" aria-hidden="true">
                    ·
                  </span>
                  <AiDisclaimer variant="inline" className="text-xs" />
                  {activeOriginSim && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSimId(activeOriginSim.id);
                        setContactMode("coach");
                        setCompactInputOpen(false);
                      }}
                      className="truncate rounded-md px-1.5 py-0.5 text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg"
                    >
                      来自「帮我回」{" "}
                      <span className="tabular-nums">
                        {formatShortTime(activeOriginSim.createdAt)}
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={Plus}
                    disabled={running}
                    onClick={() => {
                      cancelRefine();
                      setRefineError(null);
                      setActiveSimId(null);
                      setCompactInputOpen(true);
                      setError("");
                      setFeedbackError("");
                    }}
                  >
                    新一次
                  </Button>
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
                      {
                        key: "history",
                        label: "全部军师记录",
                        icon: History,
                        onSelect: () => onOpenRelationDrawer?.("history"),
                      },
                    ]}
                  />
                </div>
              </div>

              {/* Result Scroll Area */}
              <div
                ref={resultScrollRef}
                className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8"
              >
                <div className="mx-auto max-w-[700px]">
                  {activeSim.outputJson.mode === "coach" && (() => {
                    const currentIdx = activeCoachThread.findIndex(
                      (s) => s.id === activeSim.id
                    );
                    const total = activeCoachThread.length;
                    const currentVersion = getSimulationVersion(activeSim);
                    const versionProps: CoachVersionProps | undefined =
                      total > 1 && currentIdx >= 0
                        ? {
                            index: currentIdx + 1,
                            total,
                            summary: formatVersionSummary({
                              version: currentVersion,
                              summary: activeSim.outputJson.refinementSummary,
                              instruction: activeSim.outputJson.refinement?.instruction,
                            }),
                            fullInstruction:
                              activeSim.outputJson.refinement?.instruction ?? undefined,
                            onPrev: () => {
                              const prevSim = activeCoachThread[currentIdx - 1];
                              if (prevSim) {
                                setActiveSimId(prevSim.id);
                                setRefineError(null);
                              }
                            },
                            onNext: () => {
                              const nextSim = activeCoachThread[currentIdx + 1];
                              if (nextSim) {
                                setActiveSimId(nextSim.id);
                                setRefineError(null);
                              }
                            },
                          }
                        : undefined;
                    const maxVer = activeCoachThread.reduce(
                      (m, s) => Math.max(m, getSimulationVersion(s)),
                      1
                    );
                    return (
                      <CoachResult
                        output={activeSim.outputJson}
                        copiedKey={copiedKey}
                        onCopy={handleCopy}
                        onTestDraft={handleTestCoachOption}
                        version={versionProps}
                        refining={refining}
                        footer={
                          <CoachRefineBar
                            targetLabel={contact?.nickname}
                            refining={refining}
                            refiningInstruction={refiningInstruction}
                            refineSuccessSeq={refineSuccessSeq}
                            error={refineError}
                            reachedLimit={maxVer >= SIMULATE_LIMITS.maxRefinementVersion}
                            disabled={running}
                            onRefine={(inst) => void handleRefineContactCoach(inst)}
                            onCancelRefine={cancelRefine}
                            onHandoffToAgent={handleHandoffToAgent}
                            onFocusChange={setRefineInputFocused}
                          />
                        }
                      />
                    );
                  })()}
                  {activeSim.outputJson.mode === "sandbox" && (
                    <SandboxResult
                      output={activeSim.outputJson}
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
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
                      onCopy={handleCopy}
                      onRefresh={onRefresh ?? (async () => {})}
                    />
                  )}
                  <div className="mt-6 border-t border-line pt-3">
                    <AiDisclaimer variant="default" />
                  </div>
                </div>
              </div>

              {/* Feedback Strip */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-canvas px-5 py-2.5">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="shrink-0 text-fg-subtle">
                    {FEEDBACK_PREFIX_BY_MODE[activeSim.mode]}
                  </span>
                  {feedbackError && (
                    <span className="flex items-center gap-1 truncate text-danger-fg">
                      <AlertCircle className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      {feedbackError}
                    </span>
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
                          "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
                          selected
                            ? "border border-line-strong bg-elevated font-medium text-fg"
                            : "border border-transparent text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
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
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-6 text-center md:py-12">
              <div className="flex flex-col items-center gap-2.5">
                <Sparkles
                  className="size-5 text-fg-subtle"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-fg-secondary">
                  {activeMode === "coach"
                    ? "贴一句 TA 刚发的话"
                    : activeMode === "sandbox"
                      ? "把打算发的话先贴过来"
                      : "导入一段对话，找清情绪转折"}
                </p>
                <p className="max-w-xs text-xs leading-relaxed text-fg-subtle">
                  {activeMode === "coach"
                    ? "我会结合 TA 的印象和你的口吻，拟 3 句顺口的回法"
                    : activeMode === "sandbox"
                      ? "发之前先看看 TA 可能的反应，避开生硬说法"
                      : "找出聊冷或聊顺的关键几句，顺手记住经验"}
                </p>
              </div>

              {!isQuickCue && latestModeSim && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSimId(latestModeSim.id);
                    setCompactInputOpen(false);
                    setFeedbackError("");
                  }}
                  className="mt-6 inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface/60 px-3 py-1.5 text-xs text-fg-muted transition-colors hover:border-line-strong hover:bg-hover-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                >
                  <History className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate">
                    查看上次「{MODE_LABEL[contactMode]}」记录（
                    <span className="tabular-nums">
                      {formatRelativeTime(latestModeSim.createdAt)}
                    </span>
                    {" · "}
                    {(() => {
                      const raw = getSimulationSummary(latestModeSim);
                      const chars = Array.from(raw);
                      return chars.length > 15
                        ? `${chars.slice(0, 15).join("")}…`
                        : raw;
                    })()}
                    ）
                  </span>
                  <ArrowRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Mobile Bottom Single-Hand Input Dock */}
      {!(refineInputFocused && shouldCollapseCompact) && (
      <div
        className={cn(
          "shrink-0 border-t border-line bg-surface md:hidden",
          shouldCollapseCompact &&
            (isQuickCue
              ? "pb-[max(env(safe-area-inset-bottom),var(--nm-native-bottom-inset))]"
              : "pb-[env(safe-area-inset-bottom)]")
        )}
      >
        {shouldCollapseCompact ? (
          <button
            type="button"
            onClick={() => setCompactInputOpen(true)}
            className="flex h-12 w-full items-center justify-between px-4 text-[13px] text-fg-secondary active:bg-hover"
          >
            <span className="truncate">
              {activeMode === "coach"
                ? "TA 又回了 · 贴进来接着聊"
                : activeMode === "sandbox"
                  ? "换个草稿再看看"
                  : "再贴一段复盘"}
            </span>
            <ChevronUp className="size-4 shrink-0 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <div className="flex max-h-[58dvh] flex-col overflow-hidden bg-canvas">
            {hasResult && !running && (
              <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-1.5">
                <span className="text-xs text-fg-subtle">
                  {activeMode === "coach"
                    ? "贴 TA 的新消息"
                    : activeMode === "sandbox"
                      ? "改改草稿再看看"
                      : "贴一段对话复盘"}
                </span>
                <button
                  type="button"
                  onClick={() => setCompactInputOpen(false)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs text-fg-muted active:bg-hover"
                >
                  收起
                  <ChevronDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            )}
            <div className="flex min-h-0 flex-auto flex-col overflow-hidden">
              {renderInputPane("sm")}
            </div>
          </div>
        )}
      </div>
      )}

      {/* Save Quick Cue Modal */}
      {isQuickCue && (
        <SaveQuickCueModal
          open={saveModalOpen}
          onClose={() => setSaveModalOpen(false)}
          contacts={contacts}
          quickCue={quickResult}
          refinementChain={
            quickResult?.mode === "coach" && quickCueVersions.length > 0
              ? quickCueVersions.map<SaveQuickCueChainItemPayload>((v) => ({
                  localId: v.localId,
                  parentLocalId: v.parentLocalId,
                  version: v.version,
                  instruction: v.instruction,
                  outputJson: v.outputJson,
                  createdAt: v.createdAt,
                }))
              : undefined
          }
          activeLocalId={activeQuickCueLocalId}
          initialTab={saveModalTab}
          onSaved={async (res) => {
            setQuickResult(null);
            setQuickCueVersions([]);
            setActiveQuickCueLocalId(null);
            await onQuickCueSaved?.(res);
          }}
        />
      )}
    </div>
  );
}
