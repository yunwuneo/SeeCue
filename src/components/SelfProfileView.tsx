"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Sparkles,
  Save,
  Plus,
  Trash2,
  ShieldBan,
  MessageSquareQuote,
  CheckCircle2,
  Loader2,
  Link2,
  Undo2,
} from "lucide-react";
import { APP_SETTINGS_UPDATED_EVENT } from "@/lib/settings-nav";
import type {
  AppSettingsSnapshot,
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

const SCENARIO_OPTIONS = ["破冰", "调侃", "拉扯", "拒绝", "日常", "职场"];
const INTAKE_MODE_STORAGE_KEY = "newmeet.self.intakeMode";
const RUNNING_JOB_STATUSES = new Set([
  "launching",
  "navigating",
  "waiting_for_user",
  "collecting",
]);

type IntakeMode = "chat" | "social";
type FieldOrigin = "social" | "manual" | "distill";

const EMPTY_LIFE_PROFILE: SelfLifeProfile = {
  interests: [],
  lifestyle: "",
  appearanceAndStyle: "",
  publicExpressionStyle: "",
  publicImpression: "",
  valueHighlights: [],
  selfBioSummary: "",
};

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

interface SelfProfileViewProps {
  deepDivePolicy?: SocialMediaAnalysisSettings | null;
  visionConfigured?: boolean;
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
    };
  }, []);

  // Restore saved intake mode
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(INTAKE_MODE_STORAGE_KEY);
      if (saved === "chat" || saved === "social") {
        setIntakeMode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleIntakeModeChange = (mode: IntakeMode) => {
    setIntakeMode(mode);
    try {
      window.localStorage.setItem(INTAKE_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // Load app settings fallback & listen for updates
  const fetchLocalAppSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/app", { cache: "no-store" });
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
      const res = await fetch("/api/self-profile", { cache: "no-store" });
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

      // Automatically surface most recent pending fusion draft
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
      setError(e instanceof Error ? e.message : "加载自我档案失败");
    } finally {
      setLoading(false);
    }
  }, []);

  // Refresh snapshots without clobbering user's unsaved profile draft
  const refreshSnapshotsOnly = useCallback(async () => {
    try {
      const res = await fetch("/api/self-profile", { cache: "no-store" });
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

  useEffect(() => {
    void loadData();
  }, [loadData]);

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
    setBrowserChecking(true);
    setBrowserStatusError(null);
    try {
      const res = await fetch(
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
  }, []);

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
      if (data.browser) setBrowser(data.browser);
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

  const hasAnyActiveJob = Boolean(
    (activeGlobalJob && RUNNING_JOB_STATUSES.has(activeGlobalJob.status)) ||
      (busyOtherContact && RUNNING_JOB_STATUSES.has(busyOtherContact.status))
  );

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
      const res = await fetch("/api/self-profile", {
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

      setSavedTip("已保存到本地数据库");
      setTimeout(() => {
        if (mountedRef.current) setSavedTip("");
      }, 2500);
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
      const res = await fetch("/api/self-profile/distill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawChatText: rawChats }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "风格蒸馏失败");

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
      for (const k of [
        "surfaceStyle.sentenceLength",
        "surfaceStyle.chunkingHabit",
        "surfaceStyle.punctuationHabit",
        "surfaceStyle.catchphrases",
        "surfaceStyle.emojiHabit",
        "corePersona.humorStyle",
        "corePersona.expressionBoundary",
        "corePersona.socialVibe",
        "antiPatterns",
      ]) {
        nextDirty.add(k);
        nextOrigin[k] = "distill";
      }
      setDirtyFields(nextDirty);
      setFieldOrigin(nextOrigin);
      setUndoFusionState(null);
      setSavedTip("已由 DeepSeek 蒸馏填充到下方表单，请微调后点“保存档案”");
    } catch (e) {
      setError(e instanceof Error ? e.message : "风格蒸馏失败");
    } finally {
      setDistilling(false);
    }
  };

  const handleAddSample = async (sampleInput = newSample) => {
    if (!sampleInput.contextPrompt.trim() || !sampleInput.myActualReply.trim())
      return;
    setError("");
    try {
      const res = await fetch("/api/self-profile/samples", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sampleInput),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "新增失败");
      setSamples((prev) => [data.sample, ...prev]);
      if (sampleInput === newSample) {
        setNewSample({
          scenarioTag: "调侃",
          contextPrompt: "",
          myActualReply: "",
          whyItWorks: "",
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "新增切片失败");
    }
  };

  const handleDeleteSample = async (id: string) => {
    try {
      await fetch(`/api/self-profile/samples?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setSamples((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // ignore
    }
  };

  const scrollToFusionReview = useCallback(() => {
    window.setTimeout(() => {
      document
        .getElementById("self-fusion-review")
        ?.scrollIntoView({ behavior: getScrollBehavior(), block: "start" });
    }, 60);
  }, []);

  const handleSelfFusionReady = useCallback(
    (snapshot: SocialSnapshotRecord, draft: SelfSocialFusionDraft) => {
      setCollapsedFusionBar(null);
      setActiveFusion({ snapshot, draft });
      scrollToFusionReview();
    },
    [scrollToFusionReview]
  );

  const handleOpenSelfFusionFromHistory = useCallback(
    (snapshot: SocialSnapshotRecord) => {
      const draft = snapshot.summary?.selfFusion;
      if (!draft) return;
      setCollapsedFusionBar(null);
      setActiveFusion({ snapshot, draft });
      scrollToFusionReview();
    },
    [scrollToFusionReview]
  );

  const patchSnapshotFusionStatus = async (
    snapshotId: string,
    fusionStatus: "pending" | "merged" | "dismissed",
    mergedCount?: number
  ) => {
    try {
      const res = await fetch(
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

  const handleApplyFusion = (selections: AppliedFusionSelection[]) => {
    if (!profile || !activeFusion || selections.length === 0 || applyingFusion) return;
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

      // Delay PATCH merged until user explicitly clicks "保存档案"
      setPendingMergedSnapshot({
        snapshotId: snapshot.id,
        mergedCount: selections.length,
      });

      setActiveFusion(null);
      setCollapsedFusionBar({
        snapshot,
        draft,
        mergedCount: selections.length,
      });
      setSavedTip(`已合入 ${selections.length} 项到草稿，请核对后点击「保存档案」`);

      if (touchedFieldIds[0]) {
        window.setTimeout(() => {
          document
            .getElementById(touchedFieldIds[0])
            ?.scrollIntoView({ behavior: getScrollBehavior(), block: "center" });
        }, 100);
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

    setSavedTip("已撤销本次社媒合入");
    setTimeout(() => {
      if (mountedRef.current) setSavedTip("");
    }, 2500);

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
    if (pendingMergedSnapshot?.snapshotId === snapId) {
      setPendingMergedSnapshot(null);
      setCollapsedFusionBar(null);
    }
    await patchSnapshotFusionStatus(snapId, "dismissed");
  };

  const handleViewSnapshot = (snapshot: SocialSnapshotRecord) => {
    handleIntakeModeChange("social");
    reqNonceRef.current += 1;
    setExternalPreviewReq({ snapshot, nonce: reqNonceRef.current });
  };

  const handleRebuildSnapshot = (
    snapshot: SocialSnapshotRecord,
    replaceExisting: boolean
  ) => {
    handleIntakeModeChange("social");
    reqNonceRef.current += 1;
    setExternalRebuildReq({
      snapshot,
      replaceExisting,
      nonce: reqNonceRef.current,
    });
  };

  const handleRecollectUrl = (url: string) => {
    handleIntakeModeChange("social");
    reqNonceRef.current += 1;
    setExternalFillUrlReq({ url, nonce: reqNonceRef.current });
  };

  const isSocialDirty = (key: string) =>
    dirtyFields.has(key) && fieldOrigin[key] === "social";

  const coreFieldClass = (key: string) =>
    isSocialDirty(key)
      ? "border-sky-400/45 bg-sky-500/[0.06] focus:border-sky-400/70"
      : "border-white/10 bg-[#0b0d12] focus:border-indigo-400/50";

  if (loading || !profile) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-zinc-400">
        <Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />
        加载自我表达体系...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            模块一 · 自我体系（Self-Profile）
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            锚定你的真实表达习惯、公开社交展示面与绝对油腻雷区，确保“替身嘴”生成的每条台词都不 OOC、不带 AI 味。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {dirtyFields.size > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/12 px-2.5 py-1 text-[11px] font-medium text-sky-200">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
              {dirtyFields.size} 项待保存
            </span>
          )}
          {savedTip && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savedTip}
            </span>
          )}
          <button
            onClick={handleSaveProfile}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-400 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            保存档案
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Unified Intake Card: Chat Distillation | Social Collection */}
      <div className="space-y-4 rounded-2xl border border-indigo-500/25 bg-[#12151e] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              个人画像采集与蒸馏
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {intakeMode === "chat"
                ? "粘贴几段你和朋友/暧昧对象的真实聊天记录（建议标出“我:”），DeepSeek 会自动提炼句长、口癖、幽默方式与高光切片。"
                : "采集你自己的抖音/小红书/微博公开主页（含选择性视觉深挖），生成非破坏式画像融合建议供你逐项审阅。"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="自我画像录入方式"
              className="inline-flex items-center rounded-xl border border-white/10 bg-[#0b0d12] p-0.5 text-xs"
            >
              <button
                id="self-intake-tab-chat"
                type="button"
                role="tab"
                aria-selected={intakeMode === "chat"}
                aria-controls="self-intake-panel-chat"
                onClick={() => handleIntakeModeChange("chat")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  intakeMode === "chat"
                    ? "bg-indigo-500/25 text-indigo-100 ring-1 ring-indigo-400/35"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Sparkles className="h-3 w-3" />
                聊天记录蒸馏
              </button>
              <button
                id="self-intake-tab-social"
                type="button"
                role="tab"
                aria-selected={intakeMode === "social"}
                aria-controls="self-intake-panel-social"
                onClick={() => handleIntakeModeChange("social")}
                className={`relative inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  intakeMode === "social"
                    ? "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/35"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Link2 className="h-3 w-3" />
                社交媒体采集
                {collectorJobStatus && (
                  <>
                    <span className="sr-only">
                      {collectorJobStatus === "waiting_for_user"
                        ? "（采集任务等待你操作）"
                        : "（正在后台采集中）"}
                    </span>
                    <span
                      aria-hidden="true"
                      className="relative ml-0.5 flex h-2 w-2 shrink-0"
                      title={
                        collectorJobStatus === "waiting_for_user"
                          ? "采集任务等待你操作"
                          : "正在后台采集中"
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
                  </>
                )}
              </button>
            </div>

            {intakeMode === "social" && (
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
              />
            )}
          </div>
        </div>

        {/* Social Collector (kept mounted via hidden so active jobs keep polling) */}
        <div
          id="self-intake-panel-social"
          role="tabpanel"
          aria-labelledby="self-intake-tab-social"
          className={intakeMode === "social" ? "block" : "hidden"}
        >
          <SocialCollectorPanel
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
            onStatusSync={handleStatusSync}
            onRefreshBrowser={handleRefreshBrowser}
            onCloseBrowser={handleCloseBrowser}
            onSwitchToManual={() => handleIntakeModeChange("chat")}
            onSelectContact={onSelectContact}
            onRefreshBundle={refreshSnapshotsOnly}
            onSelfFusionReady={handleSelfFusionReady}
            onScrollToHypotheses={scrollToFusionReview}
            onPreviewOpenChange={setIsPreviewOpen}
            onJobStatusChange={setCollectorJobStatus}
            externalPreviewRequest={externalPreviewReq}
            externalRebuildRequest={externalRebuildReq}
            externalFillUrlRequest={externalFillUrlReq}
            onRebuildingChange={setRebuildingSnapshotId}
          />
        </div>

        {/* Chat Distillation Panel */}
        {intakeMode === "chat" && (
          <div
            id="self-intake-panel-chat"
            role="tabpanel"
            aria-labelledby="self-intake-tab-chat"
            className="space-y-3 motion-safe:animate-fade-up"
          >
            <textarea
              value={rawChats}
              onChange={(e) => setRawChats(e.target.value)}
              rows={4}
              placeholder={`示例：\n朋友：周末干嘛去\n我：大概率在家当咸鱼\n我：除非有人请喝冰美式\n朋友：你可真好打发\n我：那叫情绪价值门槛低`}
              className="w-full rounded-xl border border-white/10 bg-[#0b0d12]/80 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 focus:border-indigo-400/60 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                onClick={handleDistill}
                disabled={distilling || rawChats.trim().length < 20}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-3.5 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/30 disabled:opacity-40"
              >
                {distilling ? (
                  <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {distilling ? "DeepSeek 蒸馏中..." : "AI 蒸馏自我风格"}
              </button>
            </div>

            {suggestedSamples.length > 0 && (
              <div className="space-y-2 border-t border-white/10 pt-4">
                <div className="text-xs font-medium text-indigo-300">
                  AI 从文本中挑出的高光 Few-shot 候选（点击即可加入下方语料库）：
                </div>
                {suggestedSamples.map((s, idx) => (
                  <div
                    key={idx}
                    className="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-[#0b0d12]/70 p-3 text-xs"
                  >
                    <div className="space-y-1">
                      <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[11px] text-indigo-300">
                        {s.scenarioTag}
                      </span>
                      <div className="text-zinc-400">
                        对方/背景：{s.contextPrompt}
                      </div>
                      <div className="text-zinc-100">我：{s.myActualReply}</div>
                      <div className="text-zinc-500">要点：{s.whyItWorks}</div>
                    </div>
                    <button
                      onClick={async () => {
                        await handleAddSample(s);
                        setSuggestedSamples((prev) =>
                          prev.filter((_, i) => i !== idx)
                        );
                      }}
                      className="shrink-0 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/30"
                    >
                      + 收入语料库
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Snapshot History (self mode) */}
        <SocialSnapshotHistory
          contactId="self"
          ownerType="self"
          snapshots={socialSnapshots}
          isPreviewOpen={isPreviewOpen && intakeMode === "social"}
          onViewSnapshot={handleViewSnapshot}
          onRebuildSnapshot={handleRebuildSnapshot}
          onRecollectUrl={handleRecollectUrl}
          onOpenSelfFusion={handleOpenSelfFusionFromHistory}
          rebuildingSnapshotId={rebuildingSnapshotId}
        />
      </div>

      {/* Fusion Review Panel or Collapsed Summary Bar */}
      {activeFusion ? (
        <SelfFusionReviewPanel
          snapshot={activeFusion.snapshot}
          draft={activeFusion.draft}
          applying={applyingFusion}
          onApply={handleApplyFusion}
          onDismiss={handleDismissFusion}
          onClose={() => {
            setActiveFusion(null);
            setSavedTip("已暂存待审阅，稍后可在历史采集记录中继续处理");
            setTimeout(() => {
              if (mountedRef.current) setSavedTip("");
            }, 3000);
          }}
        />
      ) : (
        collapsedFusionBar && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-4 py-2.5 text-xs text-emerald-200 motion-safe:animate-fade-up">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                已合入 {collapsedFusionBar.mergedCount} 项到草稿（记得点击右上角「保存档案」写入）
              </span>
            </div>
            <div className="flex items-center gap-2">
              {undoFusionState &&
                undoFusionState.snapshotId === collapsedFusionBar.snapshot.id && (
                  <button
                    type="button"
                    onClick={handleUndoFusion}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-zinc-100 transition hover:bg-white/[0.12]"
                  >
                    <Undo2 className="h-3 w-3" />
                    撤销合入
                  </button>
                )}
              <button
                type="button"
                onClick={() => {
                  setActiveFusion({
                    snapshot: collapsedFusionBar.snapshot,
                    draft: collapsedFusionBar.draft,
                  });
                  setCollapsedFusionBar(null);
                  scrollToFusionReview();
                }}
                className="rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-100 transition hover:bg-emerald-500/25"
              >
                重新审阅
              </button>
            </div>
          </div>
        )
      )}

      {/* Structured Persona Editor */}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
          <h2 className="text-sm font-semibold text-white">
            表层语言习惯（Surface Style）
          </h2>

          <div>
            <label className="text-xs text-zinc-400">句长偏好</label>
            <input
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
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">
              分条发送习惯（极其影响拟真度）
            </label>
            <input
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
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">标点与换行习惯</label>
            <input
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
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">
              常用口癖 / 语气词（逗号分隔）
            </label>
            <input
              value={catchphrasesInput}
              onChange={(e) => {
                setCatchphrasesInput(e.target.value);
                markFieldDirty("surfaceStyle.catchphrases");
              }}
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">表情包 / Emoji 倾向</label>
            <input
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
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
          <h2 className="text-sm font-semibold text-white">
            底色特征 & 油腻雷区（Core & Anti-Patterns）
          </h2>

          <div id="self-field-corePersona.humorStyle" className="scroll-mt-8">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-zinc-400">幽默类型</label>
              {isSocialDirty("corePersona.humorStyle") && (
                <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                  来自社媒 · 未保存
                </span>
              )}
            </div>
            <input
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
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm text-zinc-100 focus:outline-none ${coreFieldClass(
                "corePersona.humorStyle"
              )}`}
            />
          </div>

          <div
            id="self-field-corePersona.expressionBoundary"
            className="scroll-mt-8"
          >
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-zinc-400">表达边界</label>
              {isSocialDirty("corePersona.expressionBoundary") && (
                <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                  来自社媒 · 未保存
                </span>
              )}
            </div>
            <input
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
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm text-zinc-100 focus:outline-none ${coreFieldClass(
                "corePersona.expressionBoundary"
              )}`}
            />
          </div>

          <div id="self-field-corePersona.socialVibe" className="scroll-mt-8">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-zinc-400">整体社交气质</label>
              {isSocialDirty("corePersona.socialVibe") && (
                <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                  来自社媒 · 未保存
                </span>
              )}
            </div>
            <textarea
              rows={2}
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
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm text-zinc-100 focus:outline-none ${coreFieldClass(
                "corePersona.socialVibe"
              )}`}
            />
          </div>

          <div id="self-field-antiPatterns" className="scroll-mt-8">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-rose-300">
                <ShieldBan className="h-3.5 w-3.5" />
                绝对禁止 / 油腻雷区（每行一条，强制注入替身嘴约束）
              </label>
              {isSocialDirty("antiPatterns") && (
                <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                  来自社媒 · 未保存
                </span>
              )}
            </div>
            <textarea
              rows={5}
              value={antiPatternsInput}
              onChange={(e) => {
                setAntiPatternsInput(e.target.value);
                markFieldDirty("antiPatterns");
              }}
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm text-zinc-100 focus:outline-none ${
                isSocialDirty("antiPatterns")
                  ? "border-sky-400/45 bg-sky-500/[0.06] focus:border-sky-400/70"
                  : "border-rose-500/20 bg-[#0b0d12] focus:border-rose-400/50"
              }`}
            />
          </div>
        </div>
      </div>

      {/* Social Presence Card */}
      <SelfSocialPresenceCard
        lifeProfile={ensureLifeProfile(profile.lifeProfile)}
        dirtyFields={dirtyFields}
        fieldOrigin={fieldOrigin}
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

      {/* Few-Shot Style Samples */}
      <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
        <div className="flex items-center gap-2">
          <MessageSquareQuote className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">
            高光历史对话切片（Few-Shot 语感锚点，当前 {samples.length} 条）
          </h2>
        </div>

        <div className="grid gap-3 rounded-xl border border-white/10 bg-[#0b0d12] p-4 md:grid-cols-12">
          <div className="md:col-span-2">
            <label className="text-[11px] text-zinc-400">场景标签</label>
            <select
              value={newSample.scenarioTag}
              onChange={(e) =>
                setNewSample({ ...newSample, scenarioTag: e.target.value })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#12151e] px-2.5 py-2 text-xs text-zinc-100"
            >
              {SCENARIO_OPTIONS.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="text-[11px] text-zinc-400">
              对方说了什么 / 情境
            </label>
            <input
              value={newSample.contextPrompt}
              onChange={(e) =>
                setNewSample({ ...newSample, contextPrompt: e.target.value })
              }
              placeholder="例如：对方说“你看起来挺高冷的”"
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#12151e] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="md:col-span-4">
            <label className="text-[11px] text-zinc-400">
              我当时真实发的话
            </label>
            <input
              value={newSample.myActualReply}
              onChange={(e) =>
                setNewSample({ ...newSample, myActualReply: e.target.value })
              }
              placeholder="例如：主要是怕一开口就暴露抽象本质"
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#12151e] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              onClick={() => handleAddSample(newSample)}
              disabled={
                !newSample.contextPrompt.trim() ||
                !newSample.myActualReply.trim()
              }
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              添加切片
            </button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {samples.length === 0 ? (
            <div className="col-span-2 rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
              还没有添加真实对话切片。录入 5~10 条你最满意的日常回复后，AI 的拟真度会有质的飞跃。
            </div>
          ) : (
            samples.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0b0d12]/70 p-3.5 text-xs"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                      {s.scenarioTag}
                    </span>
                    <button
                      onClick={() => handleDeleteSample(s.id)}
                      className="text-zinc-500 hover:text-rose-400"
                      title="删除切片"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="text-zinc-400">对方：{s.contextPrompt}</div>
                  <div className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-zinc-100">
                    我：{s.myActualReply}
                  </div>
                  {s.whyItWorks && (
                    <div className="text-[11px] text-zinc-500">
                      {s.whyItWorks}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
