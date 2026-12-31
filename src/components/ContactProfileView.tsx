"use client";

import { isPublicWebRuntime } from "@/lib/api-client";
import { MediaAssetImage } from "@/components/MediaAssetImage";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Plus, Trash2, Undo2, X } from "lucide-react";
import {
  apiFetch,
  isMobileLocalRuntime,
  isMobilePlatform,
} from "@/lib/api-client";
import { NAVIGATE_EVENT } from "@/lib/app-nav";
import { extractImagesFromClipboard } from "@/lib/image-paste";
import { parseDisplayableEvidence } from "@/lib/evidence-ref";
import { OPEN_SETTINGS_EVENT } from "@/lib/settings-nav";
import { ImageDropStrip } from "./ImageDropStrip";
import {
  ColdStartResultPanel,
  type ColdStartIcebreaker,
} from "./ColdStartResultPanel";
import { SocialCollectorPanel } from "./SocialCollectorPanel";
import { SocialSnapshotHistory } from "./SocialSnapshotHistory";
import {
  BrowserStatusPill,
  EvidenceSourceChip,
  getPlatformDotClass,
  isPersonaSection,
  isPreferenceSection,
  parseEvidenceRef,
} from "./social-ui";
import {
  ActionMenu,
  AiDisclaimer,
  Button,
  Drawer,
  IconButton,
  Modal,
  SegmentedControl,
} from "./ui";
import {
  TRAIT_CATEGORIES,
  type ContactRecord,
  type ContactTraitRecord,
  type ProfileChangeProposalRecord,
  type RuntimePlatform,
  type SocialBrowserRuntimeStatus,
  type SocialBusyJobSummary,
  type SocialCollectJobState,
  type SocialMediaAnalysisSettings,
  type SocialSnapshotRecord,
  type TraitCategory,
} from "@/types/domain";

const MODE_STORAGE_KEY = "newmeet.coldstart.mode";
const RUNNING_JOB_STATUSES = new Set([
  "launching",
  "navigating",
  "waiting_for_user",
  "collecting",
]);

type ColdStartMode = "link" | "manual";
type ProfileStatusTab = "verified" | "hypothesis" | "contradicted";
type HypothesisFilter = "all" | "persona" | "preference";

const STATUS_LABELS: Record<ProfileStatusTab, string> = {
  verified: "已确认",
  hypothesis: "待验证",
  contradicted: "已停用",
};

const CONFIDENCE_LABELS: Record<ContactTraitRecord["confidence"], string> = {
  low: "待验证",
  medium: "较确定",
  high: "很确定",
};

const SOURCE_TYPE_LABELS: Record<ContactTraitRecord["sourceType"], string> = {
  cold_start_social: "来自 TA 的主页",
  real_chat: "聊出来的",
  user_manual: "我记的",
};

const PROPOSAL_ACTION_LABELS: Record<
  ProfileChangeProposalRecord["action"],
  string
> = {
  override: "更新印象",
  verify: "确认印象",
  contradict: "停用旧印象",
  add: "新增印象",
};

function getInitialStatus(list: ContactTraitRecord[]): ProfileStatusTab {
  const hasVerified = list.some((t) => t.status === "verified");
  const hasHypothesis = list.some((t) => t.status === "hypothesis");
  return !hasVerified && hasHypothesis ? "hypothesis" : "verified";
}

function formatShortDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  if (d.getFullYear() !== now.getFullYear()) {
    return `${d.getFullYear()}/${mm}/${dd}`;
  }
  return `${mm}/${dd}`;
}

interface ContactProfileViewProps {
  contact: ContactRecord;
  traits: ContactTraitRecord[];
  proposals: ProfileChangeProposalRecord[];
  socialSnapshots: SocialSnapshotRecord[];
  deepDivePolicy?: SocialMediaAnalysisSettings | null;
  visionConfigured: boolean;
  deepseekConfigured?: boolean;
  debugMode?: boolean;
  runtimePlatform?: RuntimePlatform;
  isVisible?: boolean;
  onRefresh: () => Promise<void>;
  onSelectContact?: (contactId: string) => void;
  onSelectSelf?: () => void;
  openProposalsSignal?: number;
  openSocialCollectorSignal?: number;
}

export function ContactProfileView({
  contact,
  traits,
  proposals,
  socialSnapshots,
  deepDivePolicy = null,
  visionConfigured,
  deepseekConfigured,
  debugMode = false,
  runtimePlatform,
  isVisible = true,
  onRefresh,
  onSelectContact,
  onSelectSelf,
  openProposalsSignal,
  openSocialCollectorSignal,
}: ContactProfileViewProps) {
  const [activeStatus, setActiveStatus] = useState<ProfileStatusTab>(() =>
    getInitialStatus(traits)
  );
  const [hypothesisFilter, setHypothesisFilter] =
    useState<HypothesisFilter>("all");
  const [isMobileClient, setIsMobileClient] = useState(false);

  useEffect(() => {
    setIsMobileClient(
      isMobileLocalRuntime() ||
        (typeof window !== "undefined" &&
          window.matchMedia("(pointer: coarse)").matches)
    );
  }, []);

  const isMobile = isMobilePlatform(runtimePlatform) || isMobileClient;

  // Overlays
  const [intakeDrawerOpen, setIntakeDrawerOpen] = useState(false);
  const [proposalsDrawerOpen, setProposalsDrawerOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedTraitId, setSelectedTraitId] = useState<string | null>(null);
  const [evidenceSnippetExpanded, setEvidenceSnippetExpanded] = useState(false);
  const [brokenEvidenceAssets, setBrokenEvidenceAssets] = useState<Set<string>>(
    () => new Set()
  );
  const [previewEvidenceAssetId, setPreviewEvidenceAssetId] = useState<
    string | null
  >(null);

  useEffect(() => {
    setEvidenceSnippetExpanded(false);
    setBrokenEvidenceAssets(new Set());
    setPreviewEvidenceAssetId(null);
  }, [selectedTraitId]);

  const closeAllOverlays = useCallback(() => {
    setIntakeDrawerOpen(false);
    setProposalsDrawerOpen(false);
    setAddModalOpen(false);
    setSelectedTraitId(null);
    setPreviewEvidenceAssetId(null);
  }, []);

  useEffect(() => {
    if (!isVisible) {
      closeAllOverlays();
    }
  }, [isVisible, closeAllOverlays]);

  useEffect(() => {
    const handleClose = () => closeAllOverlays();
    window.addEventListener(OPEN_SETTINGS_EVENT, handleClose);
    window.addEventListener(NAVIGATE_EVENT, handleClose);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, handleClose);
      window.removeEventListener(NAVIGATE_EVENT, handleClose);
    };
  }, [closeAllOverlays]);

  const handleNavigateContact = useCallback(
    (contactId: string) => {
      closeAllOverlays();
      onSelectContact?.(contactId);
    },
    [closeAllOverlays, onSelectContact]
  );

  const handleNavigateSelf = useCallback(() => {
    closeAllOverlays();
    onSelectSelf?.();
  }, [closeAllOverlays, onSelectSelf]);

  const publicWeb = isPublicWebRuntime();
  const [coldStartMode, setColdStartMode] = useState<ColdStartMode>(() => publicWeb ? "manual" : "link");

  // Manual cold-start state (preserved across mode toggles)
  const [coldText, setColdText] = useState("");
  const [coldImages, setColdImages] = useState<string[]>([]);
  const [coldRunning, setColdRunning] = useState(false);
  const [coldResult, setColdResult] = useState<{
    personaCautionNote: string;
    suggestedIcebreakers: ColdStartIcebreaker[];
  } | null>(null);
  const [error, setError] = useState("");

  // Shared browser & global job status for BrowserStatusPill
  const [browser, setBrowser] = useState<SocialBrowserRuntimeStatus | null>(
    null
  );
  const [browserChecking, setBrowserChecking] = useState(() => !isPublicWebRuntime());
  const [browserStatusError, setBrowserStatusError] = useState<string | null>(
    null
  );
  const [closingBrowser, setClosingBrowser] = useState(false);
  const [activeGlobalJob, setActiveGlobalJob] =
    useState<SocialCollectJobState | null>(null);
  const [busyOtherContact, setBusyOtherContact] =
    useState<SocialBusyJobSummary | null>(null);
  const [collectorJobStatus, setCollectorJobStatus] = useState<
    null | "collecting" | "waiting_for_user"
  >(null);

  // Nickname undo toast (rendered at top layer)
  const [nicknameToast, setNicknameToast] = useState<{
    message: string;
    contactId: string;
    previousNickname?: string;
    appliedNickname?: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  // Snapshot history bridge into Collector panel
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [rebuildingSnapshotId, setRebuildingSnapshotId] = useState<
    string | null
  >(null);
  const [externalPreviewReq, setExternalPreviewReq] = useState<{
    snapshot: SocialSnapshotRecord;
    nonce: number;
  } | null>(null);
  const [externalRebuildReq, setExternalRebuildReq] = useState<{
    snapshot: SocialSnapshotRecord;
    replaceExisting: boolean;
    nonce: number;
  } | null>(null);
  const [externalFillUrlReq, setExternalFillUrlReq] = useState<{
    url: string;
    nonce: number;
  } | null>(null);

  // Highlight newly created traits
  const [highlightTraitIds, setHighlightTraitIds] = useState<Set<string>>(
    () => new Set()
  );
  const highlightTimerRef = useRef<number | null>(null);
  const lastBuiltTraitIdsRef = useRef<string[]>([]);
  const reqNonceRef = useRef(0);
  const traitsRef = useRef(traits);
  traitsRef.current = traits;
  const prevProposalsSignalRef = useRef(openProposalsSignal ?? 0);
  const prevSocialCollectorSignalRef = useRef(openSocialCollectorSignal ?? 0);

  // Manual trait modal form
  const [manualTrait, setManualTrait] = useState({
    category: "interest" as TraitCategory,
    traitKey: "",
    traitValue: "",
  });
  const [addingTrait, setAddingTrait] = useState(false);

  // Restore saved cold-start input mode
  useEffect(() => {
    if (publicWeb) return;
    try {
      const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === "manual" || saved === "link") {
        setColdStartMode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [publicWeb]);

  // Open proposals drawer when signal increments
  useEffect(() => {
    const next = openProposalsSignal ?? 0;
    if (next > 0 && next !== prevProposalsSignalRef.current) {
      setProposalsDrawerOpen(true);
    }
    prevProposalsSignalRef.current = next;
  }, [openProposalsSignal]);

  // Open social collector intake drawer when signal increments
  useEffect(() => {
    const next = openSocialCollectorSignal ?? 0;
    if (next > 0 && next !== prevSocialCollectorSignalRef.current) {
      setColdStartMode(publicWeb ? "manual" : "link");
      setIntakeDrawerOpen(true);
    }
    prevSocialCollectorSignalRef.current = next;
  }, [openSocialCollectorSignal, publicWeb]);

  const handleModeChange = (mode: ColdStartMode) => {
    setColdStartMode(mode);
    if (publicWeb) return;
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // Reset per-contact UI ephemeral state
  useEffect(() => {
    setActiveStatus(getInitialStatus(traitsRef.current));
    setHypothesisFilter("all");
    setHighlightTraitIds(new Set());
    setSelectedTraitId(null);
    setIntakeDrawerOpen(false);
    setProposalsDrawerOpen(false);
    setAddModalOpen(false);
    setColdResult(null);
    setError("");
    lastBuiltTraitIdsRef.current = [];
    setCollectorJobStatus(null);
    setNicknameToast(null);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, [contact.id]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showNicknameToast = useCallback(
    (payload: {
      message: string;
      contactId: string;
      previousNickname?: string;
      appliedNickname?: string;
    }) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      setNicknameToast(payload);
      toastTimerRef.current = window.setTimeout(() => {
        setNicknameToast(null);
        toastTimerRef.current = null;
      }, 5000);
    },
    []
  );

  const handleUndoNickname = useCallback(
    async (toast: {
      contactId: string;
      previousNickname: string;
      appliedNickname?: string;
    }) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      setNicknameToast(null);
      try {
        const res = await apiFetch(`/api/contacts/${toast.contactId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nickname: toast.previousNickname }),
        });
        if (res.ok && mountedRef.current) {
          await onRefresh();
          showNicknameToast({
            message: `已恢复为「${toast.previousNickname}」`,
            contactId: toast.contactId,
          });
        } else if (!res.ok && mountedRef.current) {
          showNicknameToast({
            message: "恢复联系人名称失败，请稍后重试",
            contactId: toast.contactId,
          });
        }
      } catch {
        if (mountedRef.current) {
          showNicknameToast({
            message: "恢复联系人名称失败，请稍后重试",
            contactId: toast.contactId,
          });
        }
      }
    },
    [onRefresh, showNicknameToast]
  );

  const handleStatusSync = useCallback(
    (payload: {
      browser?: SocialBrowserRuntimeStatus | null;
      activeJob?: SocialCollectJobState | null;
      busyWithOtherContact?: SocialBusyJobSummary | null;
      browserStatusError?: string | null;
      browserChecking?: boolean;
    }) => {
      if (payload.browser !== undefined) setBrowser(payload.browser);
      if (payload.activeJob !== undefined) setActiveGlobalJob(payload.activeJob);
      if (payload.busyWithOtherContact !== undefined) {
        setBusyOtherContact(payload.busyWithOtherContact);
      }
      if (payload.browserStatusError !== undefined) {
        setBrowserStatusError(payload.browserStatusError);
      }
      if (payload.browserChecking !== undefined) {
        setBrowserChecking(payload.browserChecking);
      }
    },
    []
  );

  const handleRefreshBrowser = useCallback(async () => {
    if (publicWeb) return;
    setBrowserChecking(true);
    setBrowserStatusError(null);
    try {
      const res = await apiFetch(
        `/api/social-collect/status?contactId=${encodeURIComponent(contact.id)}`
      );
      if (!res.ok) {
        if (mountedRef.current) {
          setBrowserStatusError("浏览器状态获取失败");
        }
        return;
      }
      const data = await res.json();
      if (!mountedRef.current) return;
      setBrowser(data.browser ?? null);
      setActiveGlobalJob(data.activeJob || null);
      setBusyOtherContact(data.busyWithOtherContact || null);
      setBrowserStatusError(null);
    } catch {
      if (mountedRef.current) {
        setBrowserStatusError("浏览器状态获取失败");
      }
    } finally {
      if (mountedRef.current) {
        setBrowserChecking(false);
      }
    }
  }, [contact.id, publicWeb]);

  const handleCloseBrowser = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (publicWeb) return { ok: false, error: "公开网页体验版不支持控制外部浏览器" };
    setClosingBrowser(true);
    try {
      const res = await apiFetch("/api/social-collect/browser/close", {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          error: data.error || "关闭内建浏览器失败，请稍后重试",
        };
      }
      if (data.browser) {
        setBrowser(data.browser);
      }
      if (!data.closed && data.browser?.windowOpen) {
        return {
          ok: false,
          error: "内建浏览器窗口未能关闭，请手动关闭后再试",
        };
      }
      setActiveGlobalJob(null);
      setBusyOtherContact(null);
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "网络错误，关闭内建浏览器失败",
      };
    } finally {
      setClosingBrowser(false);
    }
  }, [publicWeb]);

  const triggerHighlight = useCallback((ids: string[]) => {
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHypothesisFilter("all");
    setHighlightTraitIds(new Set(ids));
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightTraitIds(new Set());
      highlightTimerRef.current = null;
    }, 4000);
  }, []);

  const scrollToHypotheses = useCallback(() => {
    setIntakeDrawerOpen(false);
    setActiveStatus("hypothesis");
    setHypothesisFilter("all");
    if (lastBuiltTraitIdsRef.current.length > 0) {
      triggerHighlight(lastBuiltTraitIdsRef.current);
    }
  }, [triggerHighlight]);

  const handleBuildSuccess = useCallback(
    (createdTraitIds: string[]) => {
      lastBuiltTraitIdsRef.current = createdTraitIds;
      setActiveStatus("hypothesis");
      triggerHighlight(createdTraitIds);
    },
    [triggerHighlight]
  );

  const verifiedTraits = useMemo(
    () => traits.filter((t) => t.status === "verified"),
    [traits]
  );
  const hypothesisTraits = useMemo(
    () => traits.filter((t) => t.status === "hypothesis"),
    [traits]
  );
  const contradictedTraits = useMemo(
    () => traits.filter((t) => t.status === "contradicted"),
    [traits]
  );

  const hasSocialEvidence = useMemo(
    () =>
      hypothesisTraits.some((t) => {
        const ref = parseEvidenceRef(t.evidenceRef);
        return Boolean(ref && (ref.platform || ref.sourceSection));
      }),
    [hypothesisTraits]
  );

  const filteredHypothesisTraits = useMemo(() => {
    if (hypothesisFilter === "all") return hypothesisTraits;
    return hypothesisTraits.filter((t) => {
      const ref = parseEvidenceRef(t.evidenceRef);
      if (!ref) return false;
      if (hypothesisFilter === "preference") {
        return isPreferenceSection(ref.sourceSection);
      }
      return isPersonaSection(ref.sourceSection);
    });
  }, [hypothesisTraits, hypothesisFilter]);

  const displayedTraits =
    activeStatus === "verified"
      ? verifiedTraits
      : activeStatus === "hypothesis"
        ? filteredHypothesisTraits
        : contradictedTraits;

  const selectedTrait = useMemo(
    () => traits.find((t) => t.id === selectedTraitId) ?? null,
    [traits, selectedTraitId]
  );

  const hasAnyActiveJob = Boolean(
    (activeGlobalJob && RUNNING_JOB_STATUSES.has(activeGlobalJob.status)) ||
      (busyOtherContact && RUNNING_JOB_STATUSES.has(busyOtherContact.status))
  );
  const showBrowserPill =
    !publicWeb &&
    !isMobilePlatform(runtimePlatform) &&
    (debugMode || Boolean(browser && !browser.available) || Boolean(busyOtherContact));

  const handleColdStart = async () => {
    if (!coldText.trim() && coldImages.length === 0) return;
    setColdRunning(true);
    setError("");
    try {
      const res = await apiFetch(`/api/contacts/${contact.id}/cold-start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: coldText.trim() || undefined,
          imageDataUrls: coldImages.length > 0 ? coldImages : undefined,
        }),
      });
      if (res.status === 428) {
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "分析失败");
      setColdResult({
        personaCautionNote: data.personaCautionNote,
        suggestedIcebreakers: data.suggestedIcebreakers || [],
      });
      setColdText("");
      setColdImages([]);
      setActiveStatus("hypothesis");
      const createdIds = Array.isArray(data.traits)
        ? data.traits
            .map((t: { id?: unknown }) => (typeof t?.id === "string" ? t.id : null))
            .filter((id: string | null): id is string => Boolean(id))
        : [];
      if (createdIds.length > 0) {
        triggerHighlight(createdIds);
      }
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "分析失败");
    } finally {
      setColdRunning(false);
    }
  };

  const handleResolveProposal = async (
    proposalId: string,
    decision: "accepted" | "rejected"
  ) => {
    try {
      await apiFetch(`/api/contacts/${contact.id}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposalId, decision }),
      });
      await onRefresh();
    } catch {
      // ignore
    }
  };

  const handleTraitStatus = async (
    traitId: string,
    status: "verified" | "contradicted",
    confidence: "medium" | "high" = "medium"
  ) => {
    try {
      const res = await apiFetch(`/api/contacts/${contact.id}/traits`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ traitId, status, confidence }),
      });
      if (!res.ok) return;
      await onRefresh();
    } catch {
      // ignore
    }
  };

  const handleDeleteTrait = async (traitId: string) => {
    try {
      const res = await apiFetch(
        `/api/contacts/${contact.id}/traits?traitId=${encodeURIComponent(traitId)}`,
        {
          method: "DELETE",
        }
      );
      if (!res.ok) return;
      if (selectedTraitId === traitId) {
        setSelectedTraitId(null);
      }
      await onRefresh();
    } catch {
      // ignore
    }
  };

  const handleAddManualTrait = async () => {
    if (!manualTrait.traitKey.trim() || !manualTrait.traitValue.trim()) return;
    setAddingTrait(true);
    try {
      const res = await apiFetch(`/api/contacts/${contact.id}/traits`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...manualTrait,
          sourceType: "user_manual",
          confidence: "high",
          status: "verified",
        }),
      });
      if (!res.ok) return;
      setManualTrait({ category: "interest", traitKey: "", traitValue: "" });
      setAddModalOpen(false);
      setActiveStatus("verified");
      await onRefresh();
    } finally {
      setAddingTrait(false);
    }
  };

  const handleViewSnapshot = (snapshot: SocialSnapshotRecord) => {
    setSelectedTraitId(null);
    setIntakeDrawerOpen(true);
    handleModeChange("link");
    reqNonceRef.current += 1;
    setExternalPreviewReq({ snapshot, nonce: reqNonceRef.current });
  };

  const handleRebuildSnapshot = (
    snapshot: SocialSnapshotRecord,
    replaceExisting: boolean
  ) => {
    handleModeChange("link");
    reqNonceRef.current += 1;
    setExternalRebuildReq({
      snapshot,
      replaceExisting,
      nonce: reqNonceRef.current,
    });
  };

  const handleRecollectUrl = (url: string) => {
    handleModeChange("link");
    reqNonceRef.current += 1;
    setExternalFillUrlReq({ url, nonce: reqNonceRef.current });
  };

  const selectedEvidence = selectedTrait
    ? parseDisplayableEvidence(selectedTrait.evidenceRef)
    : null;
  const linkedSnapshotId = selectedEvidence?.snapshotId;
  const linkedSnapshot = linkedSnapshotId
    ? socialSnapshots.find((s) => s.id === linkedSnapshotId) ?? null
    : null;
  const visibleEvidenceAssetIds = useMemo(() => {
    if (!selectedEvidence) return [];
    return selectedEvidence.assetIds.filter((id) => !brokenEvidenceAssets.has(id));
  }, [selectedEvidence, brokenEvidenceAssets]);
  const effectiveEvidenceSourceLabel =
    selectedEvidence?.sourceLabel ||
    (visibleEvidenceAssetIds.length > 0 ? "截图资料" : undefined);
  const showEvidenceSection = Boolean(
    selectedEvidence &&
      (selectedEvidence.sourceLabel ||
        selectedEvidence.snippet ||
        visibleEvidenceAssetIds.length > 0 ||
        linkedSnapshot)
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      {/* Top Toolbar */}
      <div className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-1.5 md:px-5">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 overflow-x-auto">
          <SegmentedControl<ProfileStatusTab>
            value={activeStatus}
            onChange={setActiveStatus}
            ariaLabel="印象状态"
            items={[
              {
                value: "verified",
                label: "已确认",
                count: verifiedTraits.length,
              },
              {
                value: "hypothesis",
                label: "待验证",
                count: hypothesisTraits.length,
              },
              {
                value: "contradicted",
                label: "已停用",
                count: contradictedTraits.length,
              },
            ]}
          />
          {activeStatus === "hypothesis" && hasSocialEvidence && (
            <SegmentedControl<HypothesisFilter>
              size="sm"
              value={hypothesisFilter}
              onChange={setHypothesisFilter}
              ariaLabel="筛选来源"
              items={[
                { value: "all", label: "全部" },
                { value: "persona", label: "发布内容" },
                { value: "preference", label: "兴趣偏好" },
              ]}
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {proposals.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setProposalsDrawerOpen(true)}
            >
              <span
                className="size-1.5 shrink-0 rounded-full bg-warning-fg"
                aria-hidden="true"
              />
              <span className="tabular-nums">
                {proposals.length} 条新印象变化
              </span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            icon={Plus}
            onClick={() => setAddModalOpen(true)}
          >
            添加印象
          </Button>
          <Button
            variant={collectorJobStatus === "waiting_for_user" ? "ghost" : "primary"}
            onClick={() => setIntakeDrawerOpen(true)}
          >
            <span>{publicWeb ? "整理 TA 的印象" : "读 TA 主页"}</span>
            {collectorJobStatus && (
              <span
                className="relative flex size-1.5 shrink-0"
                aria-label={
                  collectorJobStatus === "waiting_for_user"
                    ? "等待你操作"
                    : "读取中"
                }
              >
                {collectorJobStatus === "waiting_for_user" && (
                  <span className="absolute inline-flex h-full w-full rounded-full bg-warning-fg opacity-75 motion-safe:animate-ping" />
                )}
                <span
                  className={`relative inline-flex size-1.5 rounded-full ${
                    collectorJobStatus === "waiting_for_user"
                      ? "bg-warning-fg"
                      : "bg-on-accent/80"
                  }`}
                />
              </span>
            )}
          </Button>
        </div>
      </div>

      {/* Newly Built Highlight Hint Line */}
      {highlightTraitIds.size > 0 && (
        <div
          role="status"
          className="flex shrink-0 items-center gap-2 border-b border-line px-4 py-2 text-xs text-fg-muted md:px-5"
        >
          <span
            className="size-1.5 shrink-0 rounded-full bg-accent"
            aria-hidden="true"
          />
          <span className="tabular-nums">
            刚读出 {highlightTraitIds.size} 条待验证的猜想
          </span>
        </div>
      )}

      {/* Main Scrollable Trait List */}
      <div className="min-h-0 flex-1 overflow-y-auto max-md:pb-safe">
        {displayedTraits.length === 0 ? (
          <div className="px-5 py-14 text-center text-xs leading-relaxed text-fg-subtle">
            {traits.length === 0
              ? "还没记过 TA 的习惯。可以直接读 TA 主页，或手动记几条小事"
              : activeStatus === "verified"
                ? "还没有已确认的印象"
                : activeStatus === "hypothesis"
                  ? hypothesisTraits.length === 0
                    ? "还没有待验证的猜想"
                    : "当前筛选下没有待验证的猜想"
                  : "还没有已停用的印象"}
          </div>
        ) : (
          <div
            className={
              activeStatus === "hypothesis"
                ? "space-y-1.5 px-4 py-3 md:px-5"
                : "divide-y divide-line"
            }
          >
            {displayedTraits.map((t) => {
              const highlighted = highlightTraitIds.has(t.id);
              const categoryLabel =
                TRAIT_CATEGORIES.find((c) => c.value === t.category)?.label ||
                t.category;
              const parsedRef = parseEvidenceRef(t.evidenceRef);
              const isHypothesis = t.status === "hypothesis";

              return (
                <div
                  key={t.id}
                  className={`group flex items-center gap-2 py-1.5 transition-colors ${
                    isHypothesis
                      ? `rounded-lg border border-dashed border-line-strong px-3 ${
                          highlighted
                            ? "border-accent/45 bg-accent/[0.06]"
                            : "bg-surface/40 hover:bg-hover-subtle"
                        }`
                      : `px-4 md:px-5 ${
                          highlighted
                            ? "bg-accent/[0.06]"
                            : "hover:bg-hover-subtle"
                        }`
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedTraitId(t.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm py-1.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                  >
                    {highlighted && (
                      <span className="shrink-0 rounded bg-accent/[0.16] px-1.5 py-0.5 text-[10px] font-medium text-accent-fg">
                        新
                      </span>
                    )}
                    <span className="shrink-0 rounded bg-hover px-1.5 py-0.5 text-[11px] text-fg-muted">
                      {categoryLabel}
                    </span>
                    <span className="max-w-[45%] shrink-0 truncate text-[13px] font-medium text-fg">
                      {t.traitKey}
                    </span>
                    <span
                      className={`min-w-0 flex-1 truncate text-[13px] ${
                        t.status === "contradicted"
                          ? "text-fg-subtle line-through"
                          : "text-fg-muted"
                      }`}
                    >
                      {t.traitValue}
                    </span>
                    <span className="hidden shrink-0 sm:inline-flex">
                      {parsedRef ? (
                        <EvidenceSourceChip evidenceRef={t.evidenceRef} />
                      ) : (
                        <span className="rounded-md border border-line bg-hover-subtle px-1.5 py-0.5 text-[10px] font-medium text-fg-subtle">
                          {SOURCE_TYPE_LABELS[t.sourceType] || t.sourceType}
                        </span>
                      )}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {t.status === "hypothesis" && (
                      <>
                        <IconButton
                          icon={Check}
                          label="标为已确认"
                          size="sm"
                          onClick={() =>
                            handleTraitStatus(t.id, "verified", "medium")
                          }
                        />
                        <IconButton
                          icon={X}
                          label="标为已停用"
                          size="sm"
                          onClick={() =>
                            handleTraitStatus(t.id, "contradicted")
                          }
                        />
                        <ActionMenu
                          label="更多操作"
                          items={[
                            {
                              key: "delete",
                              label: "删除",
                              icon: Trash2,
                              tone: "danger",
                              onSelect: () => handleDeleteTrait(t.id),
                            },
                          ]}
                        />
                      </>
                    )}
                    {t.status === "verified" && (
                      <ActionMenu
                        label="更多操作"
                        items={[
                          {
                            key: "contradict",
                            label: "标为已停用",
                            icon: X,
                            onSelect: () =>
                              handleTraitStatus(t.id, "contradicted"),
                          },
                          {
                            key: "delete",
                            label: "删除",
                            icon: Trash2,
                            tone: "danger",
                            separatorBefore: true,
                            onSelect: () => handleDeleteTrait(t.id),
                          },
                        ]}
                      />
                    )}
                    {t.status === "contradicted" && (
                      <ActionMenu
                        label="更多操作"
                        items={[
                          {
                            key: "verify",
                            label: "重新确认",
                            icon: Check,
                            onSelect: () =>
                              handleTraitStatus(t.id, "verified", "medium"),
                          },
                          {
                            key: "delete",
                            label: "删除",
                            icon: Trash2,
                            tone: "danger",
                            separatorBefore: true,
                            onSelect: () => handleDeleteTrait(t.id),
                          },
                        ]}
                      />
                    )}
                  </div>
                </div>
              );
            })}
            {activeStatus === "hypothesis" &&
              displayedTraits.some((t) => t.sourceType === "cold_start_social") && (
                <AiDisclaimer variant="profile" className="px-1 pt-2" />
              )}
          </div>
        )}
      </div>

      {/* Trait Detail Drawer */}
      <Drawer
        open={Boolean(selectedTrait)}
        onClose={() => setSelectedTraitId(null)}
        width="md"
        mobile="sheet"
        title={selectedTrait?.traitKey || "印象详情"}
        footer={
          selectedTrait && (
            <>
              <Button
                variant="ghost"
                size="sm"
                icon={Trash2}
                className="mr-auto text-danger-fg hover:bg-danger-bg hover:text-danger-fg"
                onClick={() => handleDeleteTrait(selectedTrait.id)}
              >
                删除
              </Button>
              {selectedTrait.status === "hypothesis" && (
                <>
                  <Button
                    variant="subtle"
                    size="sm"
                    icon={X}
                    onClick={() =>
                      handleTraitStatus(selectedTrait.id, "contradicted")
                    }
                  >
                    停用
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    icon={Check}
                    onClick={() =>
                      handleTraitStatus(selectedTrait.id, "verified", "medium")
                    }
                  >
                    标为已确认
                  </Button>
                </>
              )}
              {selectedTrait.status === "verified" && (
                <Button
                  variant="subtle"
                  size="sm"
                  icon={X}
                  onClick={() =>
                    handleTraitStatus(selectedTrait.id, "contradicted")
                  }
                >
                  标为已停用
                </Button>
              )}
              {selectedTrait.status === "contradicted" && (
                <Button
                  variant="subtle"
                  size="sm"
                  icon={Check}
                  onClick={() =>
                    handleTraitStatus(selectedTrait.id, "verified", "medium")
                  }
                >
                  重新确认
                </Button>
              )}
            </>
          )
        }
      >
        {selectedTrait && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-hover px-1.5 py-0.5 text-[11px] text-fg-secondary">
                {TRAIT_CATEGORIES.find((c) => c.value === selectedTrait.category)
                  ?.label || selectedTrait.category}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                  selectedTrait.status === "verified"
                    ? "bg-success-bg text-success-fg"
                    : selectedTrait.status === "contradicted"
                      ? "bg-danger-bg text-danger-fg"
                      : "bg-warning-bg text-warning-fg"
                }`}
              >
                {STATUS_LABELS[selectedTrait.status as ProfileStatusTab] ||
                  selectedTrait.status}
              </span>
              <span className="text-[11px] text-fg-muted">
                {CONFIDENCE_LABELS[selectedTrait.confidence] ||
                  selectedTrait.confidence}
              </span>
              {selectedTrait.supersedesTraitId && (
                <span className="rounded bg-accent/[0.12] px-1.5 py-0.5 text-[10px] font-medium text-accent-fg">
                  已更新旧印象
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-fg-subtle">描述</div>
              <p
                className={`text-sm leading-relaxed ${
                  selectedTrait.status === "contradicted"
                    ? "text-fg-subtle line-through"
                    : "text-fg"
                }`}
              >
                {selectedTrait.traitValue}
              </p>
            </div>

            {showEvidenceSection && selectedEvidence && (
              <div className="space-y-3 border-t border-line pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-fg-subtle">来源依据</span>
                  {linkedSnapshot && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleViewSnapshot(linkedSnapshot)}
                    >
                      查看整理记录
                    </Button>
                  )}
                </div>

                {effectiveEvidenceSourceLabel && (
                  <div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        selectedEvidence.sourceSection === "recommends"
                          ? "border-accent/35 bg-accent-soft text-accent-fg"
                          : "border-line bg-hover-subtle text-fg-secondary"
                      }`}
                    >
                      {selectedEvidence.platform && (
                        <span
                          className={`inline-block size-1.5 shrink-0 rounded-full ${getPlatformDotClass(selectedEvidence.platform)}`}
                          aria-hidden="true"
                        />
                      )}
                      <span>{effectiveEvidenceSourceLabel}</span>
                    </span>
                  </div>
                )}

                {selectedEvidence.snippet && (
                  <div className="space-y-1.5 border-l-2 border-line-strong pl-3">
                    <p
                      className={`text-[13px] leading-relaxed text-fg-secondary ${
                        evidenceSnippetExpanded ? "" : "line-clamp-4"
                      }`}
                    >
                      {selectedEvidence.snippet}
                    </p>
                    {(selectedEvidence.snippet.length > 100 ||
                      selectedEvidence.snippet.split("\n").length > 4) && (
                      <button
                        type="button"
                        onClick={() =>
                          setEvidenceSnippetExpanded((prev) => !prev)
                        }
                        className="text-[11px] text-fg-muted transition-colors hover:text-fg"
                      >
                        {evidenceSnippetExpanded ? "收起" : "展开全文"}
                      </button>
                    )}
                  </div>
                )}

                {visibleEvidenceAssetIds.length > 0 && (
                  <div className="flex items-center gap-2">
                    {visibleEvidenceAssetIds.slice(0, 4).map((assetId, idx) => {
                      const extraCount =
                        idx === 3 && visibleEvidenceAssetIds.length > 4
                          ? visibleEvidenceAssetIds.length - 4
                          : 0;
                      return (
                        <button
                          key={assetId}
                          type="button"
                          onClick={() => setPreviewEvidenceAssetId(assetId)}
                          className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-line bg-canvas transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                          aria-label="查看关联图片"
                        >
                          <MediaAssetImage
                            assetId={assetId}
                            alt="关联图片"
                            onError={() =>
                              setBrokenEvidenceAssets((prev) => {
                                const next = new Set(prev);
                                next.add(assetId);
                                return next;
                              })
                            }
                            className="h-full w-full object-cover"
                          />
                          {extraCount > 0 && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-medium tabular-nums text-white">
                              +{extraCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-line pt-3 text-[11px] tabular-nums text-fg-subtle">
              更新于 {formatShortDate(selectedTrait.updatedAt)}
            </div>
          </div>
        )}
      </Drawer>

      {/* Intake Drawer (kept mounted so active collection keeps polling) */}
      <Drawer
        open={intakeDrawerOpen}
        onClose={() => setIntakeDrawerOpen(false)}
        width="xl"
        mobile="fullscreen"
        keepMounted
        title={publicWeb ? "整理 TA 的印象或记几条" : "读 TA 主页或记几条"}
        headerActions={
          !publicWeb && showBrowserPill ? (
            <BrowserStatusPill
              browser={browser}
              checking={browserChecking}
              statusError={browserStatusError}
              busyOtherJob={busyOtherContact}
              hasActiveJob={hasAnyActiveJob}
              closingBrowser={closingBrowser}
              onRefreshBrowser={handleRefreshBrowser}
              onCloseBrowser={handleCloseBrowser}
              onSelectContact={onSelectContact ? handleNavigateContact : undefined}
              onSelectSelf={onSelectSelf ? handleNavigateSelf : undefined}
            />
          ) : undefined
        }
        footer={
          coldStartMode === "manual" ? (
            <Button
              variant="primary"
              loading={coldRunning}
              disabled={!coldText.trim() && coldImages.length === 0}
              onClick={handleColdStart}
            >
              {coldRunning ? "分析中" : "分析资料"}
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <SegmentedControl<ColdStartMode>
              size="sm"
              value={coldStartMode}
              onChange={handleModeChange}
              ariaLabel="添加方式"
              items={[
                {
                  value: "link",
                  label: publicWeb ? "主页记录" : "主页链接",
                  dot: collectorJobStatus
                    ? collectorJobStatus === "waiting_for_user"
                      ? "amber"
                      : "accent"
                    : undefined,
                },
                {
                  value: "manual",
                  label: "文案或截图",
                },
              ]}
            />
          </div>

          {/* Link Collector Panel (stays mounted via hidden so active jobs keep polling) */}
          <div
            className={coldStartMode === "link" ? "block space-y-5" : "hidden"}
          >
            <SocialCollectorPanel
              isVisible={isVisible && intakeDrawerOpen}
              owner={{ type: "contact", contact }}
              snapshots={socialSnapshots}
              browser={browser}
              browserChecking={browserChecking}
              browserStatusError={browserStatusError}
              busyOtherContact={busyOtherContact}
              deepDivePolicy={deepDivePolicy}
              visionConfigured={visionConfigured}
              debugMode={debugMode}
              runtimePlatform={runtimePlatform}
              onStatusSync={handleStatusSync}
              onRefreshBrowser={handleRefreshBrowser}
              onCloseBrowser={handleCloseBrowser}
              onSwitchToManual={() => handleModeChange("manual")}
              onSelectContact={onSelectContact ? handleNavigateContact : undefined}
              onSelectSelf={onSelectSelf ? handleNavigateSelf : undefined}
              onRefreshBundle={onRefresh}
              onBuildSuccess={handleBuildSuccess}
              onScrollToHypotheses={scrollToHypotheses}
              onPreviewOpenChange={setIsPreviewOpen}
              onJobStatusChange={setCollectorJobStatus}
              onShowNicknameToast={showNicknameToast}
              externalPreviewRequest={externalPreviewReq}
              externalRebuildRequest={externalRebuildReq}
              externalFillUrlRequest={externalFillUrlReq}
              onRebuildingChange={setRebuildingSnapshotId}
            />

            {coldResult &&
              (coldResult.personaCautionNote ||
                coldResult.suggestedIcebreakers.length > 0) && (
                <ColdStartResultPanel
                  personaCautionNote={coldResult.personaCautionNote}
                  suggestedIcebreakers={coldResult.suggestedIcebreakers}
                  compact
                  className="border-t border-line pt-4"
                />
              )}

            <SocialSnapshotHistory
              contactId={contact.id}
              snapshots={socialSnapshots}
              isPreviewOpen={
                isPreviewOpen && coldStartMode === "link" && intakeDrawerOpen
              }
              onViewSnapshot={handleViewSnapshot}
              onRebuildSnapshot={handleRebuildSnapshot}
              onRecollectUrl={publicWeb ? undefined : handleRecollectUrl}
              rebuildingSnapshotId={rebuildingSnapshotId}
            />
          </div>

          {/* Manual Text / Screenshot Intake */}
          {coldStartMode === "manual" && (
            <div className="space-y-3 motion-safe:animate-fade-up">
              <textarea
                rows={6}
                value={coldText}
                onChange={(e) => setColdText(e.target.value)}
                onPaste={async (e) => {
                  const hasImage = Array.from(e.clipboardData?.items ?? []).some(
                    (item) => item.type.startsWith("image/")
                  );
                  if (hasImage) {
                    e.preventDefault();
                  }
                  try {
                    const pasted = await extractImagesFromClipboard(e);
                    if (pasted.length > 0) {
                      setColdImages((prev) => [...prev, ...pasted].slice(0, 6));
                    }
                  } catch (error) {
                    setError(error instanceof Error ? error.message : "无法读取图片");
                  }
                }}
                placeholder={
                  isMobile
                    ? "粘贴朋友圈文案、主页简介，或点下方添加截图"
                    : "粘贴朋友圈文案、主页简介，或直接 Ctrl/⌘ + V 贴截图"
                }
                className="w-full rounded-md border border-line bg-canvas px-3 py-2.5 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
              />

              <ImageDropStrip
                variant="compact"
                images={coldImages}
                onChange={setColdImages}
                visionConfigured={visionConfigured}
                deepseekConfigured={deepseekConfigured}
                maxImages={6}
              />

              {error && (
                <div
                  role="alert"
                  className="rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
                >
                  {error}
                </div>
              )}

              {coldResult &&
                (coldResult.personaCautionNote ||
                  coldResult.suggestedIcebreakers.length > 0) && (
                  <ColdStartResultPanel
                    personaCautionNote={coldResult.personaCautionNote}
                    suggestedIcebreakers={coldResult.suggestedIcebreakers}
                    compact
                    className="border-t border-line pt-4"
                  />
                )}
            </div>
          )}
        </div>
      </Drawer>

      {/* Pending Change Proposals Drawer */}
      <Drawer
        open={proposalsDrawerOpen}
        onClose={() => setProposalsDrawerOpen(false)}
        width="md"
        mobile="sheet"
        title="新印象变化"
      >
        {proposals.length === 0 ? (
          <div className="py-12 text-center text-xs text-fg-subtle">
            暂时没有新印象变化
          </div>
        ) : (
          <div className="-mx-4 -my-4 divide-y divide-line">
            {proposals.map((p) => {
              const targetTrait = traits.find((t) => t.id === p.targetTraitId);
              const actionLabel =
                PROPOSAL_ACTION_LABELS[p.action] || p.action;
              return (
                <div key={p.id} className="space-y-2.5 px-4 py-4 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning-fg">
                      {actionLabel}
                    </span>
                    <span className="text-[13px] font-medium text-fg">
                      {p.proposedPayload.traitKey}
                    </span>
                  </div>
                  {targetTrait && (
                    <div className="text-fg-subtle line-through">
                      {targetTrait.traitValue}
                    </div>
                  )}
                  <div className="text-[13px] leading-relaxed text-fg">
                    {p.proposedPayload.traitValue}
                  </div>
                  {p.reasoning && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-fg-muted">
                      {p.reasoning}
                    </p>
                  )}
                  <div className="flex items-center gap-2 pt-0.5">
                    <Button
                      variant="subtle"
                      size="sm"
                      icon={Check}
                      onClick={() => handleResolveProposal(p.id, "accepted")}
                    >
                      采纳
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleResolveProposal(p.id, "rejected")}
                    >
                      忽略
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Drawer>

      {/* Add Manual Trait Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        size="sm"
        title="添加印象"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddModalOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={addingTrait}
              disabled={
                !manualTrait.traitKey.trim() || !manualTrait.traitValue.trim()
              }
              onClick={handleAddManualTrait}
            >
              添加
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="space-y-1.5">
            <label
              htmlFor="manual-trait-category"
              className="block text-[11px] text-fg-muted"
            >
              类别
            </label>
            <select
              id="manual-trait-category"
              value={manualTrait.category}
              onChange={(e) =>
                setManualTrait({
                  ...manualTrait,
                  category: e.target.value as TraitCategory,
                })
              }
              className="h-8 max-md:h-10 w-full rounded-md border border-line bg-canvas px-2.5 text-[13px] max-md:text-base text-fg focus:border-accent/60 focus:outline-none"
            >
              {TRAIT_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="manual-trait-key"
              className="block text-[11px] text-fg-muted"
            >
              维度
            </label>
            <input
              id="manual-trait-key"
              value={manualTrait.traitKey}
              onChange={(e) =>
                setManualTrait({ ...manualTrait, traitKey: e.target.value })
              }
              placeholder="例如：作息节奏、饮食偏好"
              className="h-8 max-md:h-10 w-full rounded-md border border-line bg-canvas px-2.5 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="manual-trait-value"
              className="block text-[11px] text-fg-muted"
            >
              描述
            </label>
            <textarea
              id="manual-trait-value"
              rows={3}
              value={manualTrait.traitValue}
              onChange={(e) =>
                setManualTrait({ ...manualTrait, traitValue: e.target.value })
              }
              placeholder="写下你了解到的 TA 的小习惯"
              className="w-full rounded-md border border-line bg-canvas px-2.5 py-2 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(previewEvidenceAssetId)}
        onClose={() => setPreviewEvidenceAssetId(null)}
        title="来源图片预览"
        size="lg"
      >
        {previewEvidenceAssetId && (
          <div className="flex max-h-[75vh] items-center justify-center overflow-hidden rounded-lg border border-line bg-canvas p-2">
            <MediaAssetImage
              assetId={previewEvidenceAssetId}
              alt="来源图片大图"
              className="max-h-[70vh] w-auto max-w-full rounded object-contain"
            />
          </div>
        )}
      </Modal>

      {/* 5-second Undo Toast for nickname update */}
      {nicknameToast && (
        <div
          role="status"
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] right-4 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-md border border-line-strong bg-surface px-3.5 py-2.5 text-xs text-fg motion-safe:animate-fade-up md:bottom-5 md:right-5"
        >
          <span className="min-w-0 break-words">{nicknameToast.message}</span>
          {nicknameToast.previousNickname && (
            <button
              type="button"
              onClick={() =>
                handleUndoNickname({
                  contactId: nicknameToast.contactId,
                  previousNickname: nicknameToast.previousNickname!,
                  appliedNickname: nicknameToast.appliedNickname,
                })
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-hover px-2 py-0.5 font-medium text-accent-fg transition-colors hover:bg-hover-strong hover:text-accent-fg"
            >
              <Undo2 className="size-3" strokeWidth={1.75} aria-hidden="true" />
              撤销
            </button>
          )}
          <IconButton
            icon={X}
            label="关闭提示"
            size="sm"
            onClick={() => {
              if (toastTimerRef.current) {
                window.clearTimeout(toastTimerRef.current);
                toastTimerRef.current = null;
              }
              setNicknameToast(null);
            }}
          />
        </div>
      )}
    </div>
  );
}
