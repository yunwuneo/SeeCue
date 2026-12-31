"use client";

import { isPublicWebRuntime } from "@/lib/api-client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  Save,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { apiFetch, isMobilePlatform } from "@/lib/api-client";
import {
  NAVIGATE_EVENT,
  SELF_PROFILE_UPDATED_EVENT,
} from "@/lib/app-nav";
import { cn } from "@/lib/cn";
import {
  APP_SETTINGS_UPDATED_EVENT,
  OPEN_SETTINGS_EVENT,
} from "@/lib/settings-nav";
import type {
  AppSettingsSnapshot,
  RuntimePlatform,
  SelfLifeProfile,
  SelfProfileRecord,
  SelfSocialFusionDraft,
  SocialBrowserRuntimeStatus,
  SocialBusyJobSummary,
  SocialCollectJobState,
  SocialMediaAnalysisSettings,
  SocialSnapshotRecord,
  StyleSampleRecord,
} from "@/types/domain";
import {
  SelfFusionReviewPanel,
  type AppliedFusionSelection,
} from "./SelfFusionReviewPanel";
import { SelfSocialPresenceCard } from "./SelfSocialPresenceCard";
import { SocialCollectorPanel } from "./SocialCollectorPanel";
import { SocialSnapshotHistory } from "./SocialSnapshotHistory";
import { BrowserStatusPill, getScrollBehavior } from "./social-ui";
import {
  ActionMenu,
  Button,
  Drawer,
  Modal,
  SegmentedControl,
  UnderlineTabs,
} from "./ui";

const SCENARIO_OPTIONS = ["破冰", "调侃", "拉扯", "拒绝", "日常", "职场"];
const INTAKE_MODE_STORAGE_KEY = "newmeet.self.intakeMode";
const RUNNING_JOB_STATUSES = new Set([
  "launching",
  "navigating",
  "waiting_for_user",
  "collecting",
]);

type IntakeMode = "chat" | "social";
type ProfileTab = "style" | "anti" | "presence" | "samples";
type FieldOrigin = "social" | "manual" | "distill";

const STYLE_KEYS = [
  "surfaceStyle.sentenceLength",
  "surfaceStyle.chunkingHabit",
  "surfaceStyle.punctuationHabit",
  "surfaceStyle.catchphrases",
  "surfaceStyle.emojiHabit",
  "corePersona.humorStyle",
  "corePersona.expressionBoundary",
  "corePersona.socialVibe",
];

function ensureLifeProfile(lp?: Partial<SelfLifeProfile> | null): SelfLifeProfile {
  return {
    interests: Array.isArray(lp?.interests) ? lp.interests : [],
    lifestyle: typeof lp?.lifestyle === "string" ? lp.lifestyle : "",
    appearanceAndStyle:
      typeof lp?.appearanceAndStyle === "string" ? lp.appearanceAndStyle : "",
    publicExpressionStyle:
      typeof lp?.publicExpressionStyle === "string"
        ? lp.publicExpressionStyle
        : "",
    publicImpression:
      typeof lp?.publicImpression === "string" ? lp.publicImpression : "",
    valueHighlights: Array.isArray(lp?.valueHighlights) ? lp.valueHighlights : [],
    selfBioSummary:
      typeof lp?.selfBioSummary === "string" ? lp.selfBioSummary : "",
    ...(lp?.sourceSummary ? { sourceSummary: lp.sourceSummary } : {}),
  };
}

function mergeScalarText(current: string, incoming: string, maxLen: number): string {
  const c = current.trim();
  const s = incoming.trim();
  if (!c) return s.slice(0, maxLen);
  if (!s) return c.slice(0, maxLen);
  if (c.includes(s)) return c.slice(0, maxLen);
  if (s.includes(c)) return s.slice(0, maxLen);
  const sep = /[。！？!?；;]$/.test(c) ? " " : "；";
  return `${c}${sep}${s}`.slice(0, maxLen);
}

function mergeUniqueStrings(
  existing: string[],
  added: string[],
  maxItems: number
): string[] {
  const seen = new Set(existing.map((s) => s.trim()).filter(Boolean));
  const out = [...existing.map((s) => s.trim()).filter(Boolean)];
  for (const raw of added) {
    const t = raw.trim();
    if (!t || seen.has(t)) continue;
    if (out.length >= maxItems) break;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function SocialDirtyMarker() {
  return (
    <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-accent-fg">
      <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
      读自我的主页 · 未保存
    </span>
  );
}

interface SelfProfileViewProps {
  deepDivePolicy?: SocialMediaAnalysisSettings | null;
  visionConfigured?: boolean;
  debugMode?: boolean;
  runtimePlatform?: RuntimePlatform;
  isVisible?: boolean;
  backupGeneration?: number;
  onSelectContact?: (contactId: string) => void;
}

interface UndoFusionState {
  snapshotId: string;
  previousProfile: SelfProfileRecord;
  previousCatchphrasesInput: string;
  previousAntiPatternsInput: string;
  previousDirtyFields: string[];
  previousFieldOrigin: Record<string, FieldOrigin>;
  mergedCount: number;
}

export function SelfProfileView({
  deepDivePolicy: propDeepDivePolicy,
  visionConfigured: propVisionConfigured,
  debugMode: propDebugMode,
  runtimePlatform,
  isVisible = true,
  backupGeneration = 0,
  onSelectContact,
}: SelfProfileViewProps) {
  const [profile, setProfile] = useState<SelfProfileRecord | null>(null);
  const [samples, setSamples] = useState<StyleSampleRecord[]>([]);
  const [socialSnapshots, setSocialSnapshots] = useState<SocialSnapshotRecord[]>(
    []
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedTip, setSavedTip] = useState("");
  const [error, setError] = useState("");

  // Active tab & overlays
  const [activeTab, setActiveTab] = useState<ProfileTab>("style");
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [fusionDrawerOpen, setFusionDrawerOpen] = useState(false);
  const [addSampleOpen, setAddSampleOpen] = useState(false);
  const [addingSample, setAddingSample] = useState(false);
  const [selectedSample, setSelectedSample] = useState<StyleSampleRecord | null>(
    null
  );

  const closeAllOverlays = useCallback(() => {
    setIntakeOpen(false);
    setFusionDrawerOpen(false);
    setAddSampleOpen(false);
    setSelectedSample(null);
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
  const [highlightedFieldId, setHighlightedFieldId] = useState<string | null>(
    null
  );
  const highlightTimerRef = useRef<number | null>(null);
  const savedTipTimerRef = useRef<number | null>(null);

  // Local fallback app settings when rendered without AppShell props
  const [localPolicy, setLocalPolicy] =
    useState<SocialMediaAnalysisSettings | null>(null);
  const [localVisionConfigured, setLocalVisionConfigured] = useState(false);
  const effectivePolicy = propDeepDivePolicy ?? localPolicy;
  const effectiveVisionConfigured =
    propVisionConfigured ?? localVisionConfigured;

  // Dirty tracking & field origins
  const [dirtyFields, setDirtyFields] = useState<Set<string>>(() => new Set());
  const [fieldOrigin, setFieldOrigin] = useState<Record<string, FieldOrigin>>({});

  // Intake mode
  const publicWeb = isPublicWebRuntime();
  const [intakeMode, setIntakeMode] = useState<IntakeMode>("chat");

  // Distill helper state
  const [rawChats, setRawChats] = useState("");
  const [distilling, setDistilling] = useState(false);
  const [suggestedSamples, setSuggestedSamples] = useState<
    Array<{
      scenarioTag: string;
      contextPrompt: string;
      myActualReply: string;
      whyItWorks: string;
    }>
  >([]);

  // Editable text fields for arrays
  const [catchphrasesInput, setCatchphrasesInput] = useState("");
  const [antiPatternsInput, setAntiPatternsInput] = useState("");

  // New sample form
  const [newSample, setNewSample] = useState({
    scenarioTag: "调侃",
    contextPrompt: "",
    myActualReply: "",
    whyItWorks: "",
  });

  // Social collector runtime state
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

  // Snapshot history to Collector panel bridge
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
  const reqNonceRef = useRef(0);

  // Fusion review & undo state
  const [activeFusion, setActiveFusion] = useState<{
    snapshot: SocialSnapshotRecord;
    draft: SelfSocialFusionDraft;
  } | null>(null);
  const [collapsedFusionBar, setCollapsedFusionBar] = useState<{
    snapshot: SocialSnapshotRecord;
    draft: SelfSocialFusionDraft;
    mergedCount: number;
  } | null>(null);
  const [undoFusionState, setUndoFusionState] =
    useState<UndoFusionState | null>(null);
  const [pendingMergedSnapshot, setPendingMergedSnapshot] = useState<{
    snapshotId: string;
    mergedCount: number;
  } | null>(null);
  const [applyingFusion, setApplyingFusion] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      if (savedTipTimerRef.current !== null) {
        window.clearTimeout(savedTipTimerRef.current);
      }
    };
  }, []);

  const flashSavedTip = useCallback((text: string, durationMs = 2800) => {
    if (savedTipTimerRef.current !== null) {
      window.clearTimeout(savedTipTimerRef.current);
      savedTipTimerRef.current = null;
    }
    setSavedTip(text);
    if (durationMs > 0) {
      savedTipTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setSavedTip("");
        savedTipTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  // Restore saved intake mode
  useEffect(() => {
    if (publicWeb) return;
    try {
      const saved = window.localStorage.getItem(INTAKE_MODE_STORAGE_KEY);
      if (saved === "chat" || saved === "social") {
        setIntakeMode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [publicWeb]);

  const handleIntakeModeChange = (mode: IntakeMode) => {
    setIntakeMode(mode);
    if (publicWeb) return;
    try {
      window.localStorage.setItem(INTAKE_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // Load app settings fallback & listen for updates
  const fetchLocalAppSettings = useCallback(async () => {
    try {
      const res = await apiFetch("/api/settings/app", { cache: "no-store" });
      if (!res.ok) return;
      const appData = (await res.json()) as AppSettingsSnapshot;
      if (!mountedRef.current) return;
      setLocalPolicy(appData.socialMediaAnalysis);
      setLocalVisionConfigured(appData.aiVisionAvailable);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (propDeepDivePolicy === undefined || propVisionConfigured === undefined) {
      void fetchLocalAppSettings();
    }
    const onUpdated = () => {
      void fetchLocalAppSettings();
    };
    window.addEventListener(APP_SETTINGS_UPDATED_EVENT, onUpdated);
    return () =>
      window.removeEventListener(APP_SETTINGS_UPDATED_EVENT, onUpdated);
  }, [propDeepDivePolicy, propVisionConfigured, fetchLocalAppSettings]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/self-profile", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "加载失败");
      const loadedProfile: SelfProfileRecord = {
        ...data.profile,
        lifeProfile: ensureLifeProfile(data.profile?.lifeProfile),
      };
      const snaps: SocialSnapshotRecord[] = Array.isArray(data.socialSnapshots)
        ? data.socialSnapshots
        : [];
      setProfile(loadedProfile);
      setSamples(data.samples || []);
      setSocialSnapshots(snaps);
      setCatchphrasesInput(
        (loadedProfile.surfaceStyle.catchphrases || []).join("，")
      );
      setAntiPatternsInput((loadedProfile.antiPatterns || []).join("\n"));
      setDirtyFields(new Set());
      setFieldOrigin({});

      // Surface most recent pending fusion draft in the conditional hint bar
      const pendingSnap = snaps.find(
        (s) => s.summary?.selfFusion?.status === "pending"
      );
      if (pendingSnap && pendingSnap.summary?.selfFusion) {
        setActiveFusion({
          snapshot: pendingSnap,
          draft: pendingSnap.summary.selfFusion,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载我的说话风格失败");
    } finally {
      setLoading(false);
    }
  }, []);

  // Refresh snapshots without clobbering user's unsaved profile draft
  const refreshSnapshotsOnly = useCallback(async () => {
    try {
      const res = await apiFetch("/api/self-profile", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (!mountedRef.current) return;
      if (Array.isArray(data.socialSnapshots)) {
        setSocialSnapshots(data.socialSnapshots);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const dirtyFieldsRef = useRef<Set<string>>(dirtyFields);
  dirtyFieldsRef.current = dirtyFields;

  const silentRefreshSelf = useCallback(async () => {
    try {
      const res = await apiFetch("/api/self-profile", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (!mountedRef.current) return;
      const snaps: SocialSnapshotRecord[] = Array.isArray(data.socialSnapshots)
        ? data.socialSnapshots
        : [];
      setSocialSnapshots(snaps);
      setSamples(data.samples || []);

      const pendingSnap = snaps.find(
        (s) => s.summary?.selfFusion?.status === "pending"
      );
      if (pendingSnap && pendingSnap.summary?.selfFusion) {
        setActiveFusion({
          snapshot: pendingSnap,
          draft: pendingSnap.summary.selfFusion,
        });
      }

      if (dirtyFieldsRef.current.size === 0 && data.profile) {
        const loadedProfile: SelfProfileRecord = {
          ...data.profile,
          lifeProfile: ensureLifeProfile(data.profile?.lifeProfile),
        };
        setProfile(loadedProfile);
        setCatchphrasesInput(
          (loadedProfile.surfaceStyle.catchphrases || []).join("，")
        );
        setAntiPatternsInput((loadedProfile.antiPatterns || []).join("\n"));
        setFieldOrigin({});
      }
    } catch {
      // ignore transient silent refresh errors
    }
  }, []);

  const prevBackupGenRef = useRef(backupGeneration);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Force full reset and reload after backup restore so keep-alive state never overwrites restored DB
  useEffect(() => {
    if (backupGeneration <= 0 || backupGeneration === prevBackupGenRef.current) {
      return;
    }
    prevBackupGenRef.current = backupGeneration;
    dirtyFieldsRef.current = new Set();
    setDirtyFields(new Set());
    setFieldOrigin({});
    setActiveFusion(null);
    setCollapsedFusionBar(null);
    setUndoFusionState(null);
    setPendingMergedSnapshot(null);
    setSuggestedSamples([]);
    setRawChats("");
    setSavedTip("");
    setError("");
    setExternalPreviewReq(null);
    setExternalRebuildReq(null);
    setExternalFillUrlReq(null);
    setRebuildingSnapshotId(null);
    closeAllOverlays();
    void loadData();
  }, [backupGeneration, closeAllOverlays, loadData]);

  useEffect(() => {
    const handleExternalUpdate = () => {
      void silentRefreshSelf();
    };
    window.addEventListener(SELF_PROFILE_UPDATED_EVENT, handleExternalUpdate);
    return () => {
      window.removeEventListener(
        SELF_PROFILE_UPDATED_EVENT,
        handleExternalUpdate
      );
    };
  }, [silentRefreshSelf]);

  // Warn before reload/close when there are unsaved fields
  useEffect(() => {
    if (dirtyFields.size === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirtyFields.size]);

  const markFieldDirty = useCallback(
    (key: string, origin: FieldOrigin = "manual") => {
      setDirtyFields((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      setFieldOrigin((prev) => ({ ...prev, [key]: origin }));
      if (origin === "manual" || origin === "distill") {
        setUndoFusionState(null);
      }
    },
    []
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
        "/api/social-collect/status?ownerType=self&contactId=default"
      );
      if (!res.ok) {
        if (mountedRef.current) setBrowserStatusError("浏览器状态获取失败");
        return;
      }
      const data = await res.json();
      if (!mountedRef.current) return;
      setBrowser(data.browser ?? null);
      setActiveGlobalJob(data.activeJob || null);
      setBusyOtherContact(data.busyWithOtherContact || null);
      setBrowserStatusError(null);
    } catch {
      if (mountedRef.current) setBrowserStatusError("浏览器状态获取失败");
    } finally {
      if (mountedRef.current) setBrowserChecking(false);
    }
  }, [publicWeb]);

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
          error: data.error || "关闭内置浏览窗口失败，请稍后重试",
        };
      }
      if (data.browser) setBrowser(data.browser);
      if (!data.closed && data.browser?.windowOpen) {
        return {
          ok: false,
          error: "内置浏览窗口未能关闭，请手动关闭后再试",
        };
      }
      setActiveGlobalJob(null);
      setBusyOtherContact(null);
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "网络错误，关闭内置浏览窗口失败",
      };
    } finally {
      setClosingBrowser(false);
    }
  }, [publicWeb]);

  const hasAnyActiveJob = Boolean(
    (activeGlobalJob && RUNNING_JOB_STATUSES.has(activeGlobalJob.status)) ||
      (busyOtherContact && RUNNING_JOB_STATUSES.has(busyOtherContact.status))
  );
  const showBrowserPill =
    !isMobilePlatform(runtimePlatform) &&
    (Boolean(propDebugMode) ||
      Boolean(browser && !browser.available) ||
      Boolean(busyOtherContact));

  const patchSnapshotFusionStatus = async (
    snapshotId: string,
    fusionStatus: "pending" | "merged" | "dismissed",
    mergedCount?: number
  ) => {
    try {
      const res = await apiFetch(
        `/api/self-profile/social-collect/snapshots/${encodeURIComponent(snapshotId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fusionStatus,
            ...(mergedCount !== undefined ? { mergedCount } : {}),
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.snapshot && mountedRef.current) {
          setSocialSnapshots((prev) =>
            prev.map((s) => (s.id === snapshotId ? data.snapshot : s))
          );
          return data.snapshot as SocialSnapshotRecord;
        }
      }
    } catch {
      // non-fatal status patch error
    }
    return null;
  };

  const handleSaveProfile = async () => {
    if (!profile) return;
    setSaving(true);
    setError("");
    setSavedTip("");
    try {
      const catchphrases = catchphrasesInput
        .split(/[,，、\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const antiPatterns = antiPatternsInput
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

      const lp = ensureLifeProfile(profile.lifeProfile);
      const payload = {
        ...profile,
        surfaceStyle: {
          ...profile.surfaceStyle,
          catchphrases,
        },
        antiPatterns,
        lifeProfile: {
          interests: lp.interests.slice(0, 12).map((s) => s.slice(0, 60)),
          lifestyle: lp.lifestyle.slice(0, 200),
          appearanceAndStyle: lp.appearanceAndStyle.slice(0, 200),
          publicExpressionStyle: lp.publicExpressionStyle.slice(0, 160),
          publicImpression: lp.publicImpression.slice(0, 200),
          valueHighlights: lp.valueHighlights
            .slice(0, 8)
            .map((s) => s.slice(0, 80)),
          selfBioSummary: lp.selfBioSummary.slice(0, 120),
          ...(lp.sourceSummary ? { sourceSummary: lp.sourceSummary } : {}),
        },
      };
      const res = await apiFetch("/api/self-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "保存失败");
      const savedProfile: SelfProfileRecord = {
        ...data.profile,
        lifeProfile: ensureLifeProfile(data.profile?.lifeProfile),
      };
      setProfile(savedProfile);
      if (Array.isArray(data.socialSnapshots)) {
        setSocialSnapshots(data.socialSnapshots);
      }
      setDirtyFields(new Set());
      setFieldOrigin({});
      setUndoFusionState(null);

      if (pendingMergedSnapshot) {
        const pending = pendingMergedSnapshot;
        setPendingMergedSnapshot(null);
        setCollapsedFusionBar(null);
        await patchSnapshotFusionStatus(
          pending.snapshotId,
          "merged",
          pending.mergedCount
        );
      }

      flashSavedTip("已保存");
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleDistill = async () => {
    if (!rawChats.trim() || !profile) return;
    setDistilling(true);
    setError("");
    try {
      const res = await apiFetch("/api/self-profile/distill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawChatText: rawChats }),
      });
      if (res.status === 428) {
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "分析失败");

      const d = data.distilled;
      setProfile({
        ...profile,
        surfaceStyle: d.surfaceStyle,
        corePersona: d.corePersona,
        antiPatterns: d.antiPatterns,
      });
      setCatchphrasesInput((d.surfaceStyle.catchphrases || []).join("，"));
      setAntiPatternsInput((d.antiPatterns || []).join("\n"));
      setSuggestedSamples(d.suggestedSamples || []);
      const nextDirty = new Set(dirtyFields);
      const nextOrigin = { ...fieldOrigin };
      for (const k of [...STYLE_KEYS, "antiPatterns"]) {
        nextDirty.add(k);
        nextOrigin[k] = "distill";
      }
      setDirtyFields(nextDirty);
      setFieldOrigin(nextOrigin);
      setUndoFusionState(null);
      flashSavedTip("已填充到草稿，确认后点击「保存」", 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "分析失败");
    } finally {
      setDistilling(false);
    }
  };

  const handleAddSample = async (
    sampleInput = newSample,
    fromModal = false
  ): Promise<boolean> => {
    if (!sampleInput.contextPrompt.trim() || !sampleInput.myActualReply.trim()) {
      return false;
    }
    setError("");
    if (fromModal) setAddingSample(true);
    try {
      const res = await apiFetch("/api/self-profile/samples", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sampleInput),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "新增失败");
      setSamples((prev) => [data.sample, ...prev]);
      if (fromModal) {
        setNewSample({
          scenarioTag: "调侃",
          contextPrompt: "",
          myActualReply: "",
          whyItWorks: "",
        });
        setAddSampleOpen(false);
        flashSavedTip("已添加至我的原话示例");
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "新增失败");
      return false;
    } finally {
      if (fromModal) setAddingSample(false);
    }
  };

  const handleDeleteSample = async (id: string) => {
    try {
      await apiFetch(`/api/self-profile/samples?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setSamples((prev) => prev.filter((s) => s.id !== id));
      setSelectedSample((prev) => (prev?.id === id ? null : prev));
    } catch {
      // ignore
    }
  };

  const jumpToField = useCallback((fieldId: string) => {
    if (fieldId.startsWith("self-field-lifeProfile.")) {
      setActiveTab("presence");
    } else if (fieldId === "self-field-antiPatterns") {
      setActiveTab("anti");
    } else {
      setActiveTab("style");
    }

    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }

    window.setTimeout(() => {
      const el = document.getElementById(fieldId);
      el?.scrollIntoView({ behavior: getScrollBehavior(), block: "center" });
      setHighlightedFieldId(fieldId);
      highlightTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setHighlightedFieldId(null);
        highlightTimerRef.current = null;
      }, 2200);
    }, 100);
  }, []);

  const openFusionDrawer = useCallback(() => {
    setIntakeOpen(false);
    setFusionDrawerOpen(true);
  }, []);

  const handleSelfFusionReady = useCallback(
    (snapshot: SocialSnapshotRecord, draft: SelfSocialFusionDraft) => {
      setCollapsedFusionBar(null);
      setActiveFusion({ snapshot, draft });
      setIntakeOpen(false);
      setFusionDrawerOpen(true);
    },
    []
  );

  const handleOpenSelfFusionFromHistory = useCallback(
    (snapshot: SocialSnapshotRecord) => {
      const draft = snapshot.summary?.selfFusion;
      if (!draft) return;
      setCollapsedFusionBar(null);
      setActiveFusion({ snapshot, draft });
      setIntakeOpen(false);
      setFusionDrawerOpen(true);
    },
    []
  );

  const handleApplyFusion = (selections: AppliedFusionSelection[]) => {
    if (!profile || !activeFusion || selections.length === 0 || applyingFusion) {
      return;
    }
    setApplyingFusion(true);

    try {
      const { snapshot, draft } = activeFusion;

      // Save undo snapshot before mutating local draft
      setUndoFusionState({
        snapshotId: snapshot.id,
        previousProfile: structuredClone(profile),
        previousCatchphrasesInput: catchphrasesInput,
        previousAntiPatternsInput: antiPatternsInput,
        previousDirtyFields: Array.from(dirtyFields),
        previousFieldOrigin: { ...fieldOrigin },
        mergedCount: selections.length,
      });

      const nextLife = ensureLifeProfile(structuredClone(profile.lifeProfile));
      const nextCore = { ...profile.corePersona };
      let nextAntiLines = antiPatternsInput
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

      const nextDirty = new Set(dirtyFields);
      const nextOrigin = { ...fieldOrigin };
      const touchedFieldIds: string[] = [];

      for (const sel of selections) {
        const { item, mode, scalarValue, selectedChips } = sel;
        switch (item.field) {
          case "lifeProfile.interests":
            if (selectedChips?.length) {
              nextLife.interests = mergeUniqueStrings(
                nextLife.interests,
                selectedChips,
                12
              );
              nextDirty.add("lifeProfile.interests");
              nextOrigin["lifeProfile.interests"] = "social";
              touchedFieldIds.push("self-field-lifeProfile.interests");
            }
            break;
          case "lifeProfile.valueHighlights":
            if (selectedChips?.length) {
              nextLife.valueHighlights = mergeUniqueStrings(
                nextLife.valueHighlights,
                selectedChips,
                8
              );
              nextDirty.add("lifeProfile.valueHighlights");
              nextOrigin["lifeProfile.valueHighlights"] = "social";
              touchedFieldIds.push("self-field-lifeProfile.valueHighlights");
            }
            break;
          case "lifeProfile.lifestyle":
            if (scalarValue) {
              nextLife.lifestyle =
                mode === "merge"
                  ? mergeScalarText(nextLife.lifestyle, scalarValue, 200)
                  : scalarValue.slice(0, 200);
              nextDirty.add("lifeProfile.lifestyle");
              nextOrigin["lifeProfile.lifestyle"] = "social";
              touchedFieldIds.push("self-field-lifeProfile.lifestyle");
            }
            break;
          case "lifeProfile.appearanceAndStyle":
            if (scalarValue) {
              nextLife.appearanceAndStyle =
                mode === "merge"
                  ? mergeScalarText(nextLife.appearanceAndStyle, scalarValue, 200)
                  : scalarValue.slice(0, 200);
              nextDirty.add("lifeProfile.appearanceAndStyle");
              nextOrigin["lifeProfile.appearanceAndStyle"] = "social";
              touchedFieldIds.push("self-field-lifeProfile.appearanceAndStyle");
            }
            break;
          case "lifeProfile.publicExpressionStyle":
            if (scalarValue) {
              nextLife.publicExpressionStyle =
                mode === "merge"
                  ? mergeScalarText(
                      nextLife.publicExpressionStyle,
                      scalarValue,
                      160
                    )
                  : scalarValue.slice(0, 160);
              nextDirty.add("lifeProfile.publicExpressionStyle");
              nextOrigin["lifeProfile.publicExpressionStyle"] = "social";
              touchedFieldIds.push(
                "self-field-lifeProfile.publicExpressionStyle"
              );
            }
            break;
          case "lifeProfile.publicImpression":
            if (scalarValue) {
              nextLife.publicImpression =
                mode === "merge"
                  ? mergeScalarText(nextLife.publicImpression, scalarValue, 200)
                  : scalarValue.slice(0, 200);
              nextDirty.add("lifeProfile.publicImpression");
              nextOrigin["lifeProfile.publicImpression"] = "social";
              touchedFieldIds.push("self-field-lifeProfile.publicImpression");
            }
            break;
          case "lifeProfile.selfBioSummary":
            if (scalarValue) {
              nextLife.selfBioSummary =
                mode === "merge"
                  ? mergeScalarText(nextLife.selfBioSummary, scalarValue, 120)
                  : scalarValue.slice(0, 120);
              nextDirty.add("lifeProfile.selfBioSummary");
              nextOrigin["lifeProfile.selfBioSummary"] = "social";
              touchedFieldIds.push("self-field-lifeProfile.selfBioSummary");
            }
            break;
          case "corePersona.humorStyle":
            if (scalarValue) {
              nextCore.humorStyle =
                mode === "merge"
                  ? mergeScalarText(nextCore.humorStyle, scalarValue, 300)
                  : scalarValue.slice(0, 300);
              nextDirty.add("corePersona.humorStyle");
              nextOrigin["corePersona.humorStyle"] = "social";
              touchedFieldIds.push("self-field-corePersona.humorStyle");
            }
            break;
          case "corePersona.expressionBoundary":
            if (scalarValue) {
              nextCore.expressionBoundary =
                mode === "merge"
                  ? mergeScalarText(nextCore.expressionBoundary, scalarValue, 300)
                  : scalarValue.slice(0, 300);
              nextDirty.add("corePersona.expressionBoundary");
              nextOrigin["corePersona.expressionBoundary"] = "social";
              touchedFieldIds.push("self-field-corePersona.expressionBoundary");
            }
            break;
          case "corePersona.socialVibe":
            if (scalarValue) {
              nextCore.socialVibe =
                mode === "merge"
                  ? mergeScalarText(nextCore.socialVibe, scalarValue, 400)
                  : scalarValue.slice(0, 400);
              nextDirty.add("corePersona.socialVibe");
              nextOrigin["corePersona.socialVibe"] = "social";
              touchedFieldIds.push("self-field-corePersona.socialVibe");
            }
            break;
          case "antiPatterns":
            if (selectedChips?.length) {
              nextAntiLines = mergeUniqueStrings(
                nextAntiLines,
                selectedChips,
                50
              );
              nextDirty.add("antiPatterns");
              nextOrigin["antiPatterns"] = "social";
              touchedFieldIds.push("self-field-antiPatterns");
            }
            break;
        }
      }

      const prevMergedIds = nextLife.sourceSummary?.mergedSnapshotIds || [];
      const nextMergedIds = Array.from(
        new Set([...prevMergedIds, snapshot.id])
      ).slice(-50);
      nextLife.sourceSummary = {
        lastMergedAt: Date.now(),
        mergedSnapshotIds: nextMergedIds,
      };

      setProfile({
        ...profile,
        corePersona: nextCore,
        antiPatterns: nextAntiLines,
        lifeProfile: nextLife,
      });
      setAntiPatternsInput(nextAntiLines.join("\n"));
      setDirtyFields(nextDirty);
      setFieldOrigin(nextOrigin);

      // Delay PATCH merged until user explicitly clicks "保存"
      setPendingMergedSnapshot({
        snapshotId: snapshot.id,
        mergedCount: selections.length,
      });

      setActiveFusion(null);
      setFusionDrawerOpen(false);
      setCollapsedFusionBar({
        snapshot,
        draft,
        mergedCount: selections.length,
      });

      if (touchedFieldIds[0]) {
        jumpToField(touchedFieldIds[0]);
      }
    } finally {
      setApplyingFusion(false);
    }
  };

  const handleUndoFusion = async () => {
    if (!undoFusionState) return;
    const u = undoFusionState;
    setProfile(u.previousProfile);
    setCatchphrasesInput(u.previousCatchphrasesInput);
    setAntiPatternsInput(u.previousAntiPatternsInput);
    setDirtyFields(new Set(u.previousDirtyFields));
    setFieldOrigin(u.previousFieldOrigin);
    setUndoFusionState(null);

    const wasDeferredOnly = pendingMergedSnapshot?.snapshotId === u.snapshotId;
    if (wasDeferredOnly) {
      setPendingMergedSnapshot(null);
    }

    flashSavedTip("已撤销本次合并");

    const restoredSnap = wasDeferredOnly
      ? null
      : await patchSnapshotFusionStatus(u.snapshotId, "pending");
    if (collapsedFusionBar && collapsedFusionBar.snapshot.id === u.snapshotId) {
      setActiveFusion({
        snapshot: restoredSnap || collapsedFusionBar.snapshot,
        draft: restoredSnap?.summary?.selfFusion || {
          ...collapsedFusionBar.draft,
          status: "pending",
        },
      });
      setCollapsedFusionBar(null);
    }
  };

  const handleDismissFusion = async () => {
    if (!activeFusion) return;
    const snapId = activeFusion.snapshot.id;
    setActiveFusion(null);
    setFusionDrawerOpen(false);
    if (pendingMergedSnapshot?.snapshotId === snapId) {
      setPendingMergedSnapshot(null);
      setCollapsedFusionBar(null);
    }
    await patchSnapshotFusionStatus(snapId, "dismissed");
  };

  const handleViewSnapshot = (snapshot: SocialSnapshotRecord) => {
    handleIntakeModeChange("social");
    setIntakeOpen(true);
    reqNonceRef.current += 1;
    setExternalPreviewReq({ snapshot, nonce: reqNonceRef.current });
  };

  const handleRebuildSnapshot = (
    snapshot: SocialSnapshotRecord,
    replaceExisting: boolean
  ) => {
    handleIntakeModeChange("social");
    setIntakeOpen(true);
    reqNonceRef.current += 1;
    setExternalRebuildReq({
      snapshot,
      replaceExisting,
      nonce: reqNonceRef.current,
    });
  };

  const handleRecollectUrl = (url: string) => {
    handleIntakeModeChange("social");
    setIntakeOpen(true);
    reqNonceRef.current += 1;
    setExternalFillUrlReq({ url, nonce: reqNonceRef.current });
  };

  const isSocialDirty = (key: string) =>
    dirtyFields.has(key) && fieldOrigin[key] === "social";

  const getTabDot = (tab: ProfileTab): "accent" | "amber" | undefined => {
    const keys =
      tab === "style"
        ? STYLE_KEYS
        : tab === "anti"
          ? ["antiPatterns"]
          : tab === "presence"
            ? Array.from(dirtyFields).filter((k) => k.startsWith("lifeProfile."))
            : [];
    if (keys.some((k) => dirtyFields.has(k) && fieldOrigin[k] === "social")) {
      return "accent";
    }
    if (keys.some((k) => dirtyFields.has(k))) {
      return "amber";
    }
    return undefined;
  };

  const inputClass = (key: string) =>
    cn(
      "w-full rounded-md border px-3 py-1.5 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle transition-colors focus:outline-none",
      isSocialDirty(key)
        ? "border-accent/45 bg-accent/[0.04] focus:border-accent/70"
        : "border-line bg-surface-2/60 focus:border-accent/60"
    );

  const formRowClass = (id: string) =>
    cn(
      "scroll-mt-8 border-b border-line py-3 transition-colors sm:grid sm:grid-cols-[96px_1fr] sm:items-start sm:gap-2",
      highlightedFieldId === id &&
        "-mx-2 rounded-md bg-accent/[0.06] px-2 ring-1 ring-inset ring-accent/35"
    );

  if (loading || !profile) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center bg-canvas text-xs text-fg-subtle">
        <Loader2
          className="mb-2 size-4 motion-safe:animate-spin"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span>加载我的说话风格…</span>
      </div>
    );
  }

  const antiLineCount = antiPatternsInput
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean).length;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      {/* Fixed Header */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-4 md:px-6">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="shrink-0 text-base font-medium text-fg">
            我的说话风格
          </h1>
          <span className="hidden truncate text-xs text-fg-subtle sm:inline">
            AI 照着这里说话
          </span>
          {dirtyFields.size > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-warning-fg">
              <span
                className="size-1.5 rounded-full bg-warning-fg"
                aria-hidden="true"
              />
              未保存
              <span className="tabular-nums text-warning-fg">
                {dirtyFields.size}
              </span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            icon={Upload}
            onClick={() => setIntakeOpen(true)}
            className="relative"
          >
            <span>导入素材</span>
            {collectorJobStatus && (
              <span
                aria-label={
                  collectorJobStatus === "waiting_for_user"
                    ? "读取主页等待你操作"
                    : "正在后台读取主页"
                }
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  collectorJobStatus === "waiting_for_user"
                    ? "bg-warning-fg"
                    : "bg-accent"
                )}
              />
            )}
          </Button>
          <Button
            variant={collectorJobStatus === "waiting_for_user" ? "ghost" : "primary"}
            size="sm"
            icon={Save}
            loading={saving}
            disabled={dirtyFields.size === 0 && !saving}
            onClick={handleSaveProfile}
          >
            保存
          </Button>
        </div>
      </header>

      {/* Conditional single-line notice rows */}
      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-2 text-xs text-danger-fg md:px-6"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="size-1.5 shrink-0 rounded-full bg-danger-fg"
              aria-hidden="true"
            />
            <span className="truncate">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError("")}
            aria-label="关闭错误提示"
            className="shrink-0 text-fg-subtle transition-colors hover:text-fg-secondary"
          >
            <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}

      {activeFusion && !fusionDrawerOpen && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-2 text-xs text-fg-muted md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="size-1.5 shrink-0 rounded-full bg-accent"
              aria-hidden="true"
            />
            <span className="truncate">
              读到{" "}
              <span className="tabular-nums text-fg-secondary">
                {activeFusion.draft.suggestions.length}
              </span>{" "}
              项可合并到我的风格
            </span>
          </div>
          <Button variant="ghost" size="sm" onClick={openFusionDrawer}>
            查看
          </Button>
        </div>
      )}

      {!activeFusion && collapsedFusionBar && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-2 text-xs text-fg-muted md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="size-1.5 shrink-0 rounded-full bg-success-fg"
              aria-hidden="true"
            />
            <span className="truncate">
              已合并到我的风格（
              <span className="tabular-nums text-fg-secondary">
                {collapsedFusionBar.mergedCount}
              </span>{" "}
              项），记得点保存
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {undoFusionState &&
              undoFusionState.snapshotId === collapsedFusionBar.snapshot.id && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Undo2}
                  onClick={handleUndoFusion}
                >
                  撤销
                </Button>
              )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setActiveFusion({
                  snapshot: collapsedFusionBar.snapshot,
                  draft: collapsedFusionBar.draft,
                });
                setCollapsedFusionBar(null);
                setIntakeOpen(false);
                setFusionDrawerOpen(true);
              }}
            >
              重新查看
            </Button>
          </div>
        </div>
      )}

      {savedTip && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-4 py-2 text-xs text-fg-muted md:px-6">
          <span
            className="size-1.5 shrink-0 rounded-full bg-success-fg"
            aria-hidden="true"
          />
          <span>{savedTip}</span>
        </div>
      )}

      {/* Secondary Navigation */}
      <nav className="shrink-0 overflow-x-auto border-b border-line px-4 md:px-6">
        <UnderlineTabs<ProfileTab>
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="我的说话风格分区"
          size="sm"
          items={[
            { value: "style", label: "说话方式", dot: getTabDot("style") },
            { value: "anti", label: "绝对不说的话", dot: getTabDot("anti") },
            { value: "presence", label: "公开形象", dot: getTabDot("presence") },
            { value: "samples", label: "我的原话示例", count: samples.length },
          ]}
        />
      </nav>

      {/* Main Scrollable Content */}
      <main className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-[calc(1.5rem+var(--nm-native-bottom-inset))] md:px-6">
        <div className="max-w-3xl">
          {activeTab === "style" && (
            <div className="space-y-8">
              {/* Group 1: 说话习惯 */}
              <section>
                <h2 className="border-b border-line pb-2 text-xs font-medium text-fg-subtle">
                  说话习惯
                </h2>
                <div>
                  <div
                    id="self-field-surfaceStyle.sentenceLength"
                    className={formRowClass("self-field-surfaceStyle.sentenceLength")}
                  >
                    <label
                      htmlFor="self-input-surfaceStyle.sentenceLength"
                      className="mb-1 block text-xs text-fg-muted sm:mb-0 sm:pt-2"
                    >
                      句长
                    </label>
                    <div className="min-w-0">
                      <input
                        id="self-input-surfaceStyle.sentenceLength"
                        value={profile.surfaceStyle.sentenceLength}
                        onChange={(e) => {
                          setProfile({
                            ...profile,
                            surfaceStyle: {
                              ...profile.surfaceStyle,
                              sentenceLength: e.target.value,
                            },
                          });
                          markFieldDirty("surfaceStyle.sentenceLength");
                        }}
                        placeholder="例如：偏短句，很少写长段落"
                        className={inputClass("surfaceStyle.sentenceLength")}
                      />
                      {isSocialDirty("surfaceStyle.sentenceLength") && (
                        <SocialDirtyMarker />
                      )}
                    </div>
                  </div>

                  <div
                    id="self-field-surfaceStyle.chunkingHabit"
                    className={formRowClass("self-field-surfaceStyle.chunkingHabit")}
                  >
                    <label
                      htmlFor="self-input-surfaceStyle.chunkingHabit"
                      className="mb-1 block text-xs text-fg-muted sm:mb-0 sm:pt-2"
                    >
                      分条习惯
                    </label>
                    <div className="min-w-0">
                      <input
                        id="self-input-surfaceStyle.chunkingHabit"
                        value={profile.surfaceStyle.chunkingHabit}
                        onChange={(e) => {
                          setProfile({
                            ...profile,
                            surfaceStyle: {
                              ...profile.surfaceStyle,
                              chunkingHabit: e.target.value,
                            },
                          });
                          markFieldDirty("surfaceStyle.chunkingHabit");
                        }}
                        placeholder="例如：习惯连发两三条短消息"
                        className={inputClass("surfaceStyle.chunkingHabit")}
                      />
                      {isSocialDirty("surfaceStyle.chunkingHabit") && (
                        <SocialDirtyMarker />
                      )}
                    </div>
                  </div>

                  <div
                    id="self-field-surfaceStyle.punctuationHabit"
                    className={formRowClass(
                      "self-field-surfaceStyle.punctuationHabit"
                    )}
                  >
                    <label
                      htmlFor="self-input-surfaceStyle.punctuationHabit"
                      className="mb-1 block text-xs text-fg-muted sm:mb-0 sm:pt-2"
                    >
                      标点习惯
                    </label>
                    <div className="min-w-0">
                      <input
                        id="self-input-surfaceStyle.punctuationHabit"
                        value={profile.surfaceStyle.punctuationHabit}
                        onChange={(e) => {
                          setProfile({
                            ...profile,
                            surfaceStyle: {
                              ...profile.surfaceStyle,
                              punctuationHabit: e.target.value,
                            },
                          });
                          markFieldDirty("surfaceStyle.punctuationHabit");
                        }}
                        placeholder="例如：几乎不打句号，偶尔用空格断开"
                        className={inputClass("surfaceStyle.punctuationHabit")}
                      />
                      {isSocialDirty("surfaceStyle.punctuationHabit") && (
                        <SocialDirtyMarker />
                      )}
                    </div>
                  </div>

                  <div
                    id="self-field-surfaceStyle.catchphrases"
                    className={formRowClass("self-field-surfaceStyle.catchphrases")}
                  >
                    <label
                      htmlFor="self-input-surfaceStyle.catchphrases"
                      className="mb-1 block text-xs text-fg-muted sm:mb-0 sm:pt-2"
                    >
                      高频口头禅
                    </label>
                    <div className="min-w-0">
                      <input
                        id="self-input-surfaceStyle.catchphrases"
                        value={catchphrasesInput}
                        onChange={(e) => {
                          setCatchphrasesInput(e.target.value);
                          markFieldDirty("surfaceStyle.catchphrases");
                        }}
                        placeholder="用逗号或顿号分隔"
                        className={inputClass("surfaceStyle.catchphrases")}
                      />
                      {isSocialDirty("surfaceStyle.catchphrases") && (
                        <SocialDirtyMarker />
                      )}
                    </div>
                  </div>

                  <div
                    id="self-field-surfaceStyle.emojiHabit"
                    className={formRowClass("self-field-surfaceStyle.emojiHabit")}
                  >
                    <label
                      htmlFor="self-input-surfaceStyle.emojiHabit"
                      className="mb-1 block text-xs text-fg-muted sm:mb-0 sm:pt-2"
                    >
                      表情习惯
                    </label>
                    <div className="min-w-0">
                      <input
                        id="self-input-surfaceStyle.emojiHabit"
                        value={profile.surfaceStyle.emojiHabit}
                        onChange={(e) => {
                          setProfile({
                            ...profile,
                            surfaceStyle: {
                              ...profile.surfaceStyle,
                              emojiHabit: e.target.value,
                            },
                          });
                          markFieldDirty("surfaceStyle.emojiHabit");
                        }}
                        placeholder="例如：极少用表情，偶尔发一个狗头"
                        className={inputClass("surfaceStyle.emojiHabit")}
                      />
                      {isSocialDirty("surfaceStyle.emojiHabit") && (
                        <SocialDirtyMarker />
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {/* Group 2: 性格底色 */}
              <section>
                <h2 className="border-b border-line pb-2 text-xs font-medium text-fg-subtle">
                  性格底色
                </h2>
                <div>
                  <div
                    id="self-field-corePersona.humorStyle"
                    className={formRowClass("self-field-corePersona.humorStyle")}
                  >
                    <label
                      htmlFor="self-input-corePersona.humorStyle"
                      className="mb-1 block text-xs text-fg-muted sm:mb-0 sm:pt-2"
                    >
                      幽默方式
                    </label>
                    <div className="min-w-0">
                      <input
                        id="self-input-corePersona.humorStyle"
                        value={profile.corePersona.humorStyle}
                        onChange={(e) => {
                          setProfile({
                            ...profile,
                            corePersona: {
                              ...profile.corePersona,
                              humorStyle: e.target.value,
                            },
                          });
                          markFieldDirty("corePersona.humorStyle");
                        }}
                        placeholder="例如：冷幽默、轻度自嘲"
                        className={inputClass("corePersona.humorStyle")}
                      />
                      {isSocialDirty("corePersona.humorStyle") && (
                        <SocialDirtyMarker />
                      )}
                    </div>
                  </div>

                  <div
                    id="self-field-corePersona.expressionBoundary"
                    className={formRowClass(
                      "self-field-corePersona.expressionBoundary"
                    )}
                  >
                    <label
                      htmlFor="self-input-corePersona.expressionBoundary"
                      className="mb-1 block text-xs text-fg-muted sm:mb-0 sm:pt-2"
                    >
                      表达边界
                    </label>
                    <div className="min-w-0">
                      <input
                        id="self-input-corePersona.expressionBoundary"
                        value={profile.corePersona.expressionBoundary}
                        onChange={(e) => {
                          setProfile({
                            ...profile,
                            corePersona: {
                              ...profile.corePersona,
                              expressionBoundary: e.target.value,
                            },
                          });
                          markFieldDirty("corePersona.expressionBoundary");
                        }}
                        placeholder="例如：不开低俗玩笑，不过度说教"
                        className={inputClass("corePersona.expressionBoundary")}
                      />
                      {isSocialDirty("corePersona.expressionBoundary") && (
                        <SocialDirtyMarker />
                      )}
                    </div>
                  </div>

                  <div
                    id="self-field-corePersona.socialVibe"
                    className={formRowClass("self-field-corePersona.socialVibe")}
                  >
                    <label
                      htmlFor="self-input-corePersona.socialVibe"
                      className="mb-1 block text-xs text-fg-muted sm:mb-0 sm:pt-2"
                    >
                      整体气质
                    </label>
                    <div className="min-w-0">
                      <textarea
                        id="self-input-corePersona.socialVibe"
                        rows={3}
                        value={profile.corePersona.socialVibe}
                        onChange={(e) => {
                          setProfile({
                            ...profile,
                            corePersona: {
                              ...profile.corePersona,
                              socialVibe: e.target.value,
                            },
                          });
                          markFieldDirty("corePersona.socialVibe");
                        }}
                        placeholder="描述你平时聊天的松弛感、分寸和节奏"
                        className={inputClass("corePersona.socialVibe")}
                      />
                      {isSocialDirty("corePersona.socialVibe") && (
                        <SocialDirtyMarker />
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === "anti" && (
            <section
              id="self-field-antiPatterns"
              className={cn(
                "scroll-mt-8 space-y-3 transition-colors",
                highlightedFieldId === "self-field-antiPatterns" &&
                  "-mx-2 rounded-md bg-accent/[0.06] px-2 py-2 ring-1 ring-inset ring-accent/35"
              )}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <label
                    htmlFor="self-input-antiPatterns"
                    className="text-sm font-medium text-fg"
                  >
                    绝对不说的话
                  </label>
                  <p className="mt-0.5 text-xs text-fg-subtle">
                    每行一条，AI 绝不会这样说
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {isSocialDirty("antiPatterns") && <SocialDirtyMarker />}
                  <span className="text-[11px] tabular-nums text-fg-subtle">
                    {antiLineCount} 条
                  </span>
                </div>
              </div>
              <textarea
                id="self-input-antiPatterns"
                rows={12}
                value={antiPatternsInput}
                onChange={(e) => {
                  setAntiPatternsInput(e.target.value);
                  markFieldDirty("antiPatterns");
                }}
                placeholder={"例如：\n不要用「亲爱的」「宝宝」\n不要发超过三行的鸡汤\n不要过度用感叹号和波浪号"}
                className={inputClass("antiPatterns")}
              />
            </section>
          )}

          {activeTab === "presence" && (
            <SelfSocialPresenceCard
              variant="bare"
              lifeProfile={ensureLifeProfile(profile.lifeProfile)}
              dirtyFields={dirtyFields}
              fieldOrigin={fieldOrigin}
              highlightedFieldId={highlightedFieldId}
              onChange={(field, value) => {
                setProfile((prev) => {
                  if (!prev) return prev;
                  return {
                    ...prev,
                    lifeProfile: {
                      ...ensureLifeProfile(prev.lifeProfile),
                      [field]: value,
                    },
                  };
                });
                markFieldDirty(`lifeProfile.${field}`);
              }}
            />
          )}

          {activeTab === "samples" && (
            <section>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-sm font-medium text-fg">我的原话示例</h2>
                  <span className="text-xs tabular-nums text-fg-subtle">
                    {samples.length}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Plus}
                  onClick={() => setAddSampleOpen(true)}
                >
                  添加
                </Button>
              </div>

              {samples.length === 0 ? (
                <div className="border-t border-line py-12 text-center">
                  <p className="text-xs text-fg-subtle">
                    还没有原话示例。录入几条你满意的回复，AI 会更像你说话。
                  </p>
                  <Button
                    variant="subtle"
                    size="sm"
                    icon={Plus}
                    onClick={() => setAddSampleOpen(true)}
                    className="mt-3"
                  >
                    添加我的原话示例
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-line border-y border-line">
                  {samples.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => setSelectedSample(s)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedSample(s);
                        }
                      }}
                      className="flex cursor-pointer items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] text-fg-secondary">
                            {s.scenarioTag}
                          </span>
                          <span className="truncate text-xs text-fg-muted">
                            对方：{s.contextPrompt}
                          </span>
                        </div>
                        <div className="truncate text-[13px] text-fg">
                          我：{s.myActualReply}
                        </div>
                      </div>
                      <div
                        className="shrink-0"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <ActionMenu
                          label="我的原话示例操作"
                          items={[
                            {
                              key: "delete",
                              label: "删除",
                              icon: Trash2,
                              tone: "danger",
                              onSelect: () => handleDeleteSample(s.id),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </main>

      {/* 「学习我的风格」 Drawer (keepMounted so social polling persists) */}
      <Drawer
        open={intakeOpen}
        onClose={() => setIntakeOpen(false)}
        title="学习我的风格"
        width="xl"
        mobile="fullscreen"
        keepMounted
        headerActions={
          !publicWeb && intakeMode === "social" && showBrowserPill ? (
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
            />
          ) : undefined
        }
        footer={
          intakeMode === "chat" ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setIntakeOpen(false)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={distilling}
                disabled={distilling || rawChats.trim().length < 20}
                onClick={handleDistill}
              >
                {distilling ? "分析中…" : "开始分析"}
              </Button>
            </>
          ) : undefined
        }
      >
        <div className="space-y-4">
          <SegmentedControl<IntakeMode>
            value={intakeMode}
            onChange={handleIntakeModeChange}
            ariaLabel="导入素材方式"
            size="sm"
            items={[
              { value: "chat", label: "聊天记录", icon: MessageSquare },
              {
                value: "social",
                label: "社媒主页",
                icon: Link2,
                dot: collectorJobStatus
                  ? collectorJobStatus === "waiting_for_user"
                    ? "amber"
                    : "accent"
                  : undefined,
              },
            ]}
          />

          {/* Chat Distillation Panel */}
          {intakeMode === "chat" && (
            <div className="space-y-4 motion-safe:animate-fade-up">
              <p className="text-xs text-fg-subtle">
                从聊天里学我的语气：粘贴几段历史聊天（建议标出「我：」），自动学你的说话方式并挑出可收入「我的原话示例」的句子。
              </p>
              <textarea
                value={rawChats}
                onChange={(e) => setRawChats(e.target.value)}
                rows={8}
                placeholder={`示例：\n朋友：周末干嘛去\n我：大概率在家当咸鱼\n我：除非有人请喝冰美式\n朋友：你可真好打发\n我：那叫情绪价值门槛低`}
                className="w-full rounded-md border border-line bg-surface-2/60 px-3 py-2 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
              />

              {suggestedSamples.length > 0 && (
                <div className="border-t border-line pt-4">
                  <div className="mb-2 flex items-baseline gap-2">
                    <h3 className="text-xs font-medium text-fg-secondary">
                      挑出的好句子
                    </h3>
                    <span className="text-[11px] tabular-nums text-fg-subtle">
                      {suggestedSamples.length}
                    </span>
                  </div>
                  <div className="divide-y divide-line border-t border-line">
                    {suggestedSamples.map((s, idx) => (
                      <div
                        key={idx}
                        className="flex items-start justify-between gap-3 py-3 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <span className="inline-block rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] text-fg-secondary">
                            {s.scenarioTag}
                          </span>
                          <div className="text-fg-muted">
                            对方：{s.contextPrompt}
                          </div>
                          <div className="text-fg">我：{s.myActualReply}</div>
                          {s.whyItWorks && (
                            <div className="text-[11px] text-fg-subtle">
                              要点：{s.whyItWorks}
                            </div>
                          )}
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={Plus}
                          onClick={async () => {
                            const ok = await handleAddSample(s, false);
                            if (ok) {
                              setSuggestedSamples((prev) =>
                                prev.filter((_, i) => i !== idx)
                              );
                            }
                          }}
                        >
                          收入原话示例
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Social Collector Panel (kept mounted via hidden so active jobs keep polling) */}
          <div className={intakeMode === "social" ? "space-y-5" : "hidden"}>
            <SocialCollectorPanel
              isVisible={isVisible && intakeOpen}
              owner={{
                type: "self",
                profileId: profile.id,
                displayName: profile.name,
              }}
              snapshots={socialSnapshots}
              browser={browser}
              browserChecking={browserChecking}
              browserStatusError={browserStatusError}
              busyOtherContact={busyOtherContact}
              deepDivePolicy={effectivePolicy}
              visionConfigured={effectiveVisionConfigured}
              debugMode={Boolean(propDebugMode)}
              runtimePlatform={runtimePlatform}
              onStatusSync={handleStatusSync}
              onRefreshBrowser={handleRefreshBrowser}
              onCloseBrowser={handleCloseBrowser}
              onSwitchToManual={() => handleIntakeModeChange("chat")}
              onSelectContact={onSelectContact ? handleNavigateContact : undefined}
              onRefreshBundle={refreshSnapshotsOnly}
              onSelfFusionReady={handleSelfFusionReady}
              onScrollToHypotheses={openFusionDrawer}
              onPreviewOpenChange={setIsPreviewOpen}
              onJobStatusChange={setCollectorJobStatus}
              externalPreviewRequest={externalPreviewReq}
              externalRebuildRequest={externalRebuildReq}
              externalFillUrlRequest={externalFillUrlReq}
              onRebuildingChange={setRebuildingSnapshotId}
            />

            <SocialSnapshotHistory
              contactId="self"
              ownerType="self"
              snapshots={socialSnapshots}
              isPreviewOpen={isPreviewOpen && intakeMode === "social"}
              onViewSnapshot={handleViewSnapshot}
              onRebuildSnapshot={handleRebuildSnapshot}
              onRecollectUrl={publicWeb ? undefined : handleRecollectUrl}
              onOpenSelfFusion={handleOpenSelfFusionFromHistory}
              rebuildingSnapshotId={rebuildingSnapshotId}
            />
          </div>
        </div>
      </Drawer>

      {/* 「合并到我的风格」 Drawer */}
      <Drawer
        open={fusionDrawerOpen && Boolean(activeFusion)}
        onClose={() => {
          setFusionDrawerOpen(false);
          flashSavedTip("已先放着，稍后可点顶部提示继续合并到我的风格");
        }}
        title="合并到我的风格"
        width="xl"
        mobile="fullscreen"
      >
        {activeFusion && (
          <SelfFusionReviewPanel
            snapshot={activeFusion.snapshot}
            draft={activeFusion.draft}
            applying={applyingFusion}
            onApply={handleApplyFusion}
            onDismiss={handleDismissFusion}
            onClose={() => {
              setFusionDrawerOpen(false);
              flashSavedTip("已先放着，稍后可点顶部提示继续合并到我的风格");
            }}
          />
        )}
      </Drawer>

      {/* 我的原话示例详情 Drawer */}
      <Drawer
        open={Boolean(selectedSample)}
        onClose={() => setSelectedSample(null)}
        title="我的原话示例"
        width="md"
        mobile="sheet"
        footer={
          selectedSample ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                icon={Trash2}
                onClick={() => handleDeleteSample(selectedSample.id)}
                className="text-danger-fg hover:bg-danger-bg hover:text-danger-fg"
              >
                删除
              </Button>
              <Button
                variant="subtle"
                size="sm"
                onClick={() => setSelectedSample(null)}
              >
                关闭
              </Button>
            </>
          ) : undefined
        }
      >
        {selectedSample && (
          <div className="space-y-4">
            <div className="border-b border-line pb-3">
              <div className="mb-1 text-[11px] text-fg-subtle">场景</div>
              <span className="inline-block rounded border border-line bg-surface-2 px-2 py-0.5 text-xs text-fg-secondary">
                {selectedSample.scenarioTag}
              </span>
            </div>

            <div className="border-b border-line pb-3">
              <div className="mb-1 text-[11px] text-fg-subtle">
                对方说 / 当时背景
              </div>
              <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-fg-secondary">
                {selectedSample.contextPrompt}
              </p>
            </div>

            <div className="border-b border-line pb-3">
              <div className="mb-1 text-[11px] text-fg-subtle">我的真实回复</div>
              <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-fg">
                {selectedSample.myActualReply}
              </p>
            </div>

            {selectedSample.whyItWorks && (
              <div>
                <div className="mb-1 text-[11px] text-fg-subtle">风格要点</div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-fg-muted">
                  {selectedSample.whyItWorks}
                </p>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* 「添加我的原话示例」 Modal */}
      <Modal
        open={addSampleOpen}
        onClose={() => setAddSampleOpen(false)}
        title="添加我的原话示例"
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAddSampleOpen(false)}
            >
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={addingSample}
              disabled={
                addingSample ||
                !newSample.contextPrompt.trim() ||
                !newSample.myActualReply.trim()
              }
              onClick={() => handleAddSample(newSample, true)}
            >
              添加
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="new-sample-scenario"
              className="mb-1 block text-xs text-fg-muted"
            >
              场景标签
            </label>
            <select
              id="new-sample-scenario"
              value={newSample.scenarioTag}
              onChange={(e) =>
                setNewSample({ ...newSample, scenarioTag: e.target.value })
              }
              className="w-full rounded-md border border-line bg-surface-2 px-3 py-1.5 text-[13px] max-md:text-base text-fg focus:border-accent/60 focus:outline-none"
            >
              {SCENARIO_OPTIONS.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="new-sample-context"
              className="mb-1 block text-xs text-fg-muted"
            >
              对方说 / 当时背景
            </label>
            <textarea
              id="new-sample-context"
              rows={2}
              value={newSample.contextPrompt}
              onChange={(e) =>
                setNewSample({ ...newSample, contextPrompt: e.target.value })
              }
              placeholder="例如：对方说「你看起来挺高冷的」"
              className="w-full rounded-md border border-line bg-surface-2 px-3 py-1.5 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-sample-reply"
              className="mb-1 block text-xs text-fg-muted"
            >
              我的真实回复
            </label>
            <textarea
              id="new-sample-reply"
              rows={3}
              value={newSample.myActualReply}
              onChange={(e) =>
                setNewSample({ ...newSample, myActualReply: e.target.value })
              }
              placeholder="例如：主要是怕一开口就暴露抽象本质"
              className="w-full rounded-md border border-line bg-surface-2 px-3 py-1.5 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-sample-why"
              className="mb-1 block text-xs text-fg-muted"
            >
              为什么这样像我（选填）
            </label>
            <input
              id="new-sample-why"
              value={newSample.whyItWorks}
              onChange={(e) =>
                setNewSample({ ...newSample, whyItWorks: e.target.value })
              }
              placeholder="例如：用轻度自嘲化解距离感"
              className="w-full rounded-md border border-line bg-surface-2 px-3 py-1.5 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
