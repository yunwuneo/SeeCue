"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  ShieldCheck,
  HelpCircle,
  GitCompare,
  Check,
  X,
  Plus,
  Trash2,
  Loader2,
  Link2,
  PenLine,
  Undo2,
} from "lucide-react";
import { extractImagesFromClipboard } from "@/lib/image-paste";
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
  getScrollBehavior,
  isPersonaSection,
  isPreferenceSection,
  parseEvidenceRef,
} from "./social-ui";
import {
  TRAIT_CATEGORIES,
  type ContactRecord,
  type ContactTraitRecord,
  type ProfileChangeProposalRecord,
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
type HypothesisFilter = "all" | "persona" | "preference";

interface ContactProfileViewProps {
  contact: ContactRecord;
  traits: ContactTraitRecord[];
  proposals: ProfileChangeProposalRecord[];
  socialSnapshots: SocialSnapshotRecord[];
  deepDivePolicy?: SocialMediaAnalysisSettings | null;
  visionConfigured: boolean;
  deepseekConfigured?: boolean;
  onRefresh: () => Promise<void>;
  onSelectContact?: (contactId: string) => void;
  onSelectSelf?: () => void;
}

export function ContactProfileView({
  contact,
  traits,
  proposals,
  socialSnapshots,
  deepDivePolicy = null,
  visionConfigured,
  deepseekConfigured,
  onRefresh,
  onSelectContact,
  onSelectSelf,
}: ContactProfileViewProps) {
  const [coldStartMode, setColdStartMode] = useState<ColdStartMode>("link");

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
  const [browserChecking, setBrowserChecking] = useState(true);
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

  // Nickname undo toast (rendered at this layer so switching modes never hides it)
  const [nicknameToast, setNicknameToast] = useState<{
    message: string;
    contactId: string;
    previousNickname?: string;
    appliedNickname?: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  // Snapshot history -> Collector panel bridge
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

  // Hypothesis highlight & filter
  const [highlightTraitIds, setHighlightTraitIds] = useState<Set<string>>(
    () => new Set()
  );
  const [hypothesisFilter, setHypothesisFilter] =
    useState<HypothesisFilter>("all");
  const hypothesisRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const lastBuiltTraitIdsRef = useRef<string[]>([]);
  const reqNonceRef = useRef(0);

  // Manual trait form
  const [manualTrait, setManualTrait] = useState({
    category: "interest" as TraitCategory,
    traitKey: "",
    traitValue: "",
  });

  // Restore saved cold-start input mode
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === "manual" || saved === "link") {
        setColdStartMode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleModeChange = (mode: ColdStartMode) => {
    setColdStartMode(mode);
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // Reset per-contact UI ephemeral state
  useEffect(() => {
    setHypothesisFilter("all");
    setHighlightTraitIds(new Set());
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
        const res = await fetch(`/api/contacts/${toast.contactId}`, {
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
    setBrowserChecking(true);
    setBrowserStatusError(null);
    try {
      const res = await fetch(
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
  }, [contact.id]);

  const handleCloseBrowser = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    setClosingBrowser(true);
    try {
      const res = await fetch("/api/social-collect/browser/close", {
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
  }, []);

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
    if (lastBuiltTraitIdsRef.current.length > 0) {
      triggerHighlight(lastBuiltTraitIdsRef.current);
    }
    hypothesisRef.current?.scrollIntoView({
      behavior: getScrollBehavior(),
      block: "start",
    });
  }, [triggerHighlight]);

  const handleBuildSuccess = useCallback(
    (createdTraitIds: string[]) => {
      lastBuiltTraitIdsRef.current = createdTraitIds;
      triggerHighlight(createdTraitIds);
    },
    [triggerHighlight]
  );

  const verifiedTraits = traits.filter((t) => t.status === "verified");
  const hypothesisTraits = traits.filter((t) => t.status === "hypothesis");
  const contradictedTraits = traits.filter((t) => t.status === "contradicted");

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

  const hasAnyActiveJob = Boolean(
    (activeGlobalJob && RUNNING_JOB_STATUSES.has(activeGlobalJob.status)) ||
      (busyOtherContact && RUNNING_JOB_STATUSES.has(busyOtherContact.status))
  );

  const handleColdStart = async () => {
    if (!coldText.trim() && coldImages.length === 0) return;
    setColdRunning(true);
    setError("");
    try {
      const res = await fetch(`/api/contacts/${contact.id}/cold-start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: coldText.trim() || undefined,
          imageDataUrls: coldImages.length > 0 ? coldImages : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "冷启动提取失败");
      setColdResult({
        personaCautionNote: data.personaCautionNote,
        suggestedIcebreakers: data.suggestedIcebreakers || [],
      });
      setColdText("");
      setColdImages([]);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "冷启动提取失败");
    } finally {
      setColdRunning(false);
    }
  };

  const handleResolveProposal = async (
    proposalId: string,
    decision: "accepted" | "rejected"
  ) => {
    try {
      await fetch(`/api/contacts/${contact.id}/proposals`, {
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
    await fetch(`/api/contacts/${contact.id}/traits`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ traitId, status, confidence }),
    });
    await onRefresh();
  };

  const handleDeleteTrait = async (traitId: string) => {
    await fetch(
      `/api/contacts/${contact.id}/traits?traitId=${encodeURIComponent(traitId)}`,
      {
        method: "DELETE",
      }
    );
    await onRefresh();
  };

  const handleAddManualTrait = async () => {
    if (!manualTrait.traitKey.trim() || !manualTrait.traitValue.trim()) return;
    await fetch(`/api/contacts/${contact.id}/traits`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...manualTrait,
        sourceType: "user_manual",
        confidence: "high",
        status: "verified",
      }),
    });
    setManualTrait({ category: "interest", traitKey: "", traitValue: "" });
    await onRefresh();
  };

  const handleViewSnapshot = (snapshot: SocialSnapshotRecord) => {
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

  return (
    <div className="space-y-6">
      {/* Pending Diff Proposals (Human-in-the-loop) */}
      {proposals.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <GitCompare className="h-4 w-4 text-amber-400" />
            待确认画像修正提案（{proposals.length} 条来自真实聊天的动态校准）
          </div>
          <div className="space-y-2.5">
            {proposals.map((p) => {
              const targetTrait = traits.find((t) => t.id === p.targetTraitId);
              const actionBadge =
                p.action === "override"
                  ? "推翻冷启动假设"
                  : p.action === "verify"
                    ? "印证升级为实证"
                    : p.action === "contradict"
                      ? "证伪旧特征"
                      : "新增真实特征";
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-white/10 bg-[#12151e] p-4 text-xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 font-medium text-amber-300">
                        {actionBadge}
                      </span>
                      <span className="font-semibold text-white">
                        {p.proposedPayload.traitKey}
                      </span>
                    </div>
                    {targetTrait && (
                      <div className="text-zinc-500 line-through">
                        旧假设：{targetTrait.traitValue}
                      </div>
                    )}
                    <div className="text-emerald-200">
                      新描述：{p.proposedPayload.traitValue}
                    </div>
                    <div className="text-zinc-400">归因依据：{p.reasoning}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      onClick={() => handleResolveProposal(p.id, "accepted")}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500"
                    >
                      <Check className="h-3.5 w-3.5" />
                      采纳更新
                    </button>
                    <button
                      onClick={() => handleResolveProposal(p.id, "rejected")}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-zinc-400 hover:text-zinc-200"
                    >
                      <X className="h-3.5 w-3.5" />
                      忽略
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Cold-Start Intake Card */}
      <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-amber-400" />
              模块二 · 社交媒体冷启动建档
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {coldStartMode === "link"
                ? "粘贴抖音/小红书/微博主页链接或分享口令，自动拉起本机内建浏览器读取并生成「低置信度 / 待验证假设」。"
                : "粘贴对方的朋友圈文案、抖音/微博/小红书简介或直接 Cmd+V 贴截图。提取条目将自动标记为「低置信度 / 待验证假设」。"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Mode Toggle */}
            <div
              role="tablist"
              aria-label="冷启动录入方式"
              className="inline-flex items-center rounded-xl border border-white/10 bg-[#0b0d12] p-0.5 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={coldStartMode === "link"}
                onClick={() => handleModeChange("link")}
                className={`relative inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  coldStartMode === "link"
                    ? "bg-indigo-500/25 text-indigo-100 ring-1 ring-indigo-400/35"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Link2 className="h-3 w-3" />
                主页链接采集
                {collectorJobStatus && (
                  <span
                    className="relative ml-0.5 flex h-2 w-2 shrink-0"
                    title={
                      collectorJobStatus === "waiting_for_user"
                        ? "采集任务等待你操作"
                        : "正在后台采集中"
                    }
                    aria-label={
                      collectorJobStatus === "waiting_for_user"
                        ? "等待你操作"
                        : "采集中"
                    }
                  >
                    {collectorJobStatus === "waiting_for_user" && (
                      <span className="absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75 motion-safe:animate-ping" />
                    )}
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        collectorJobStatus === "waiting_for_user"
                          ? "bg-amber-400"
                          : "bg-indigo-400"
                      }`}
                    />
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={coldStartMode === "manual"}
                onClick={() => handleModeChange("manual")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  coldStartMode === "manual"
                    ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/35"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <PenLine className="h-3 w-3" />
                文案 / 截图
              </button>
            </div>

            <BrowserStatusPill
              browser={browser}
              checking={browserChecking}
              statusError={browserStatusError}
              busyOtherJob={busyOtherContact}
              hasActiveJob={hasAnyActiveJob}
              closingBrowser={closingBrowser}
              onRefreshBrowser={handleRefreshBrowser}
              onCloseBrowser={handleCloseBrowser}
              onSelectContact={onSelectContact}
              onSelectSelf={onSelectSelf}
            />
          </div>
        </div>

        {/* Link Collector Panel (kept mounted via hidden so active jobs keep polling) */}
        <div className={coldStartMode === "link" ? "block" : "hidden"}>
          <SocialCollectorPanel
            owner={{ type: "contact", contact }}
            snapshots={socialSnapshots}
            browser={browser}
            browserChecking={browserChecking}
            browserStatusError={browserStatusError}
            busyOtherContact={busyOtherContact}
            deepDivePolicy={deepDivePolicy}
            visionConfigured={visionConfigured}
            onStatusSync={handleStatusSync}
            onRefreshBrowser={handleRefreshBrowser}
            onCloseBrowser={handleCloseBrowser}
            onSwitchToManual={() => handleModeChange("manual")}
            onSelectContact={onSelectContact}
            onSelectSelf={onSelectSelf}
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
        </div>

        {/* Manual Text / Screenshot Intake */}
        {coldStartMode === "manual" && (
          <div className="space-y-3 motion-safe:animate-fade-up">
            <textarea
              rows={3}
              value={coldText}
              onChange={(e) => setColdText(e.target.value)}
              onPaste={async (e) => {
                const pasted = await extractImagesFromClipboard(e);
                if (pasted.length > 0) {
                  e.preventDefault();
                  setColdImages((prev) => [...prev, ...pasted].slice(0, 6));
                }
              }}
              placeholder="例如：朋友圈最近发了三次胶片摄影、一次手冲咖啡店打卡，个性签名是“间歇性社恐”，常点赞独立音乐和猫猫视频..."
              className="w-full rounded-xl border border-white/10 bg-[#0b0d12] px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-400/50 focus:outline-none"
            />

            <ImageDropStrip
              images={coldImages}
              onChange={setColdImages}
              visionConfigured={visionConfigured}
              deepseekConfigured={deepseekConfigured}
              maxImages={6}
            />

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="flex justify-end">
              <button
                onClick={handleColdStart}
                disabled={
                  coldRunning || (!coldText.trim() && coldImages.length === 0)
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-4 py-2 text-xs font-medium text-amber-200 ring-1 ring-amber-400/40 transition hover:bg-amber-500/30 disabled:opacity-40"
              >
                {coldRunning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {coldRunning ? "分析展示面中..." : "提取冷启动假设与破冰切入点"}
              </button>
            </div>

            {coldResult &&
              (coldResult.personaCautionNote ||
                coldResult.suggestedIcebreakers.length > 0) && (
                <ColdStartResultPanel
                  personaCautionNote={coldResult.personaCautionNote}
                  suggestedIcebreakers={coldResult.suggestedIcebreakers}
                  className="border-t border-white/10 pt-4"
                />
              )}
          </div>
        )}

        {/* Snapshot History Panel */}
        <SocialSnapshotHistory
          contactId={contact.id}
          snapshots={socialSnapshots}
          isPreviewOpen={isPreviewOpen && coldStartMode === "link"}
          onViewSnapshot={handleViewSnapshot}
          onRebuildSnapshot={handleRebuildSnapshot}
          onRecollectUrl={handleRecollectUrl}
          rebuildingSnapshotId={rebuildingSnapshotId}
        />
      </div>

      {/* Layered Traits Display: Verified vs Low-Confidence Hypothesis */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Verified Column */}
        <div className="space-y-3 rounded-2xl border border-emerald-500/20 bg-[#12151e] p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              已验证实证画像（{verifiedTraits.length}）
            </h3>
            <span className="text-[11px] text-zinc-500">
              来自真实聊天或手动确认
            </span>
          </div>

          {verifiedTraits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
              暂无已验证特征。导入真实聊天或点击右侧假设的「确认实证」即可沉淀。
            </div>
          ) : (
            <div className="space-y-2.5">
              {verifiedTraits.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-emerald-500/20 bg-[#0b0d12]/80 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        {TRAIT_CATEGORIES.find((c) => c.value === t.category)
                          ?.label || t.category}
                      </span>
                      <span className="font-semibold text-white">
                        {t.traitKey}
                      </span>
                      {t.supersedesTraitId && (
                        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-300">
                          已覆写冷启动
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => handleDeleteTrait(t.id)}
                      className="text-zinc-500 hover:text-rose-400"
                      aria-label="删除该条目"
                      title="删除该条目"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-zinc-200">
                    {t.traitValue}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Quick Manual Add */}
          <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
            <div className="text-[11px] font-medium text-zinc-400">
              手动补充实证画像
            </div>
            <div className="grid grid-cols-12 gap-2">
              <select
                value={manualTrait.category}
                onChange={(e) =>
                  setManualTrait({
                    ...manualTrait,
                    category: e.target.value as TraitCategory,
                  })
                }
                className="col-span-4 rounded-lg border border-white/10 bg-[#0b0d12] px-2 py-1.5 text-xs text-zinc-200"
              >
                {TRAIT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                value={manualTrait.traitKey}
                onChange={(e) =>
                  setManualTrait({ ...manualTrait, traitKey: e.target.value })
                }
                placeholder="维度名"
                className="col-span-8 rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200"
              />
              <input
                value={manualTrait.traitValue}
                onChange={(e) =>
                  setManualTrait({ ...manualTrait, traitValue: e.target.value })
                }
                placeholder="具体特征描述..."
                className="col-span-9 rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200"
              />
              <button
                onClick={handleAddManualTrait}
                disabled={
                  !manualTrait.traitKey.trim() || !manualTrait.traitValue.trim()
                }
                className="col-span-3 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> 添加
              </button>
            </div>
          </div>
        </div>

        {/* Low-Confidence Hypothesis Column */}
        <div
          ref={hypothesisRef}
          className="scroll-mt-4 space-y-3 rounded-2xl border border-amber-500/20 bg-[#12151e] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-300">
              <HelpCircle className="h-4 w-4" />
              冷启动待验证假设（{hypothesisTraits.length}）
            </h3>

            {hasSocialEvidence ? (
              <div
                role="group"
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#0b0d12] p-0.5 text-[10px]"
                aria-label="筛选假设来源"
              >
                {(
                  [
                    { key: "all", label: "全部" },
                    { key: "persona", label: "展示面" },
                    { key: "preference", label: "偏好" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={hypothesisFilter === item.key}
                    onClick={() => setHypothesisFilter(item.key)}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      hypothesisFilter === item.key
                        ? item.key === "preference"
                          ? "bg-indigo-500/25 text-indigo-200"
                          : "bg-white/10 text-white"
                        : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-[11px] text-amber-400/70">
                低置信度 · 仅作破冰试探
              </span>
            )}
          </div>

          {hypothesisTraits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
              暂无待验证假设。可通过上方“冷启动建档”快速分析对方社媒主页。
            </div>
          ) : filteredHypothesisTraits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
              当前筛选条件下暂无假设条目。
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredHypothesisTraits.map((t) => {
                const highlighted = highlightTraitIds.has(t.id);
                return (
                  <div
                    key={t.id}
                    className={`rounded-xl border p-3.5 text-xs transition-all duration-700 ${
                      highlighted
                        ? "border-amber-400/60 bg-amber-500/[0.08] ring-1 ring-amber-400/50"
                        : "border-amber-500/20 bg-[#0b0d12]/80"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {highlighted && (
                          <span className="rounded bg-amber-400/25 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-400/40">
                            新
                          </span>
                        )}
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                          {TRAIT_CATEGORIES.find((c) => c.value === t.category)
                            ?.label || t.category}
                        </span>
                        <span className="font-semibold text-white">
                          {t.traitKey}
                        </span>
                        <EvidenceSourceChip evidenceRef={t.evidenceRef} />
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          onClick={() =>
                            handleTraitStatus(t.id, "verified", "medium")
                          }
                          className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/30"
                          title="在真实聊天中已确认属实"
                        >
                          确认实证
                        </button>
                        <button
                          onClick={() =>
                            handleTraitStatus(t.id, "contradicted")
                          }
                          className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/30"
                          title="与真人反差较大，标为证伪"
                        >
                          证伪
                        </button>
                        <button
                          onClick={() => handleDeleteTrait(t.id)}
                          className="text-zinc-500 hover:text-rose-400"
                          aria-label="删除该条目"
                          title="删除该条目"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-zinc-300">
                      {t.traitValue}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {contradictedTraits.length > 0 && (
            <div className="border-t border-white/10 pt-3">
              <div className="mb-2 text-[11px] text-zinc-500">
                已被真实互动推翻的旧印象（{contradictedTraits.length}）
              </div>
              <div className="space-y-1.5">
                {contradictedTraits.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-lg bg-white/[0.02] px-3 py-1.5 text-[11px] text-zinc-500 line-through"
                  >
                    <span>
                      {t.traitKey}：{t.traitValue}
                    </span>
                    <button
                      onClick={() => handleDeleteTrait(t.id)}
                      className="text-zinc-600 hover:text-rose-400"
                      aria-label="删除该条目"
                      title="删除该条目"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 5-second Undo Toast for nickname update (outside hidden link container) */}
      {nicknameToast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2.5 rounded-xl border border-white/15 bg-[#181c28] px-4 py-2.5 text-xs text-zinc-100 shadow-2xl shadow-black/60 motion-safe:animate-fade-up sm:flex-nowrap sm:gap-3"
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
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/[0.08] px-2 py-0.5 font-medium text-indigo-300 transition hover:bg-white/[0.15] hover:text-indigo-200"
            >
              <Undo2 className="h-3 w-3" />
              撤销
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (toastTimerRef.current) {
                window.clearTimeout(toastTimerRef.current);
                toastTimerRef.current = null;
              }
              setNicknameToast(null);
            }}
            className="shrink-0 text-zinc-500 hover:text-zinc-200"
            aria-label="关闭提示"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
