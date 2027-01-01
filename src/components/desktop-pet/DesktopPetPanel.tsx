"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  Globe,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  MessageSquareText,
  Minus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { rawApiFetch } from "@/lib/api-client";
import {
  fetchComplianceStatus,
  postComplianceAction,
} from "@/lib/compliance-client";
import {
  listenPetEvent,
  PET_EVENTS,
  petBroadcastSync,
  petClearCapture,
  petGetState,
  petHidePanel,
  petOpenConsentWindow,
  petOpenMainWindow,
  petReadClipboardImage,
  petResizePanel,
  petSetOrbMood,
  petSetOutsideDismiss,
  petSetPanelFocusable,
  petSummonCapture,
  petTakeCapturedImageDataUrl,
  type DesktopPetMainHandoff,
  type PetCaptureErrorPayload,
  type PetCapturePayload,
  type PetCaptureSource,
  type PetConsentRevokedPayload,
  type PetPanelHiddenPayload,
  type PetSyncPayload,
} from "@/lib/desktop-pet-bridge";
import { SeeCueCatHead, SeeCueDots } from "@/components/SeeCueCat";
import {
  getContactAvatarTone,
  getContactInitial,
} from "@/components/workbench/types";
import type {
  AiConsentEndpointInfo,
  ComplianceStatusSummary,
  ContactRecord,
  QuickCueResultData,
  SaveQuickCueResponse,
  SimulationMode,
  SimulationRecord,
} from "@/types/domain";
import { DesktopPetResultView } from "./DesktopPetResultView";

type PanelPhase =
  | "capturing"
  | "awaitingMode"
  | "analyzing"
  | "ready"
  | "permissionRequired"
  | "error";

type PanelErrorKind =
  | "permissionRequired"
  | "captureFailed"
  | "aiNotConfigured"
  | "analysisFailed";

type PanelSubview = "contactPicker" | "archivePicker" | null;

interface CaptureMeta {
  captureId: string;
  source: PetCaptureSource;
  frontmostApp: string | null;
}

interface CachedAnalysisResult {
  cacheKey?: string;
  mode: SimulationMode;
  contactId: string | null;
  contactNickname: string | null;
  quickCue?: QuickCueResultData;
  simulation?: SimulationRecord;
  detectedDraft?: string | null;
  savedContactName?: string | null;
}

interface PendingAiConsent {
  mode: SimulationMode;
  draftOverride: string;
  requiredVersion: number;
  missingOrigins: string[];
  endpoints: AiConsentEndpointInfo[];
  hasImage: boolean;
}

const MODE_META: Record<
  SimulationMode,
  { label: string; shortLabel: string; loadingText: string }
> = {
  coach: {
    label: "帮我回",
    shortLabel: "帮我回",
    loadingText: "正在整理回复",
  },
  sandbox: {
    label: "发前看看",
    shortLabel: "发前看看",
    loadingText: "正在检查草稿",
  },
  postmortem: {
    label: "事后复盘",
    shortLabel: "事后复盘",
    loadingText: "正在回看对话",
  },
};

const ALL_MODES: readonly SimulationMode[] = ["coach", "sandbox", "postmortem"];

function buildCacheKey(
  contactId: string | null,
  mode: SimulationMode,
  draftText: string
): string {
  return `${contactId ?? "__quick__"}::${mode}::${draftText.trim()}`;
}

function formatEndpointHost(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin.replace(/^https?:\/\//i, "");
  }
}

export function DesktopPetPanel() {
  const [phase, setPhase] = useState<PanelPhase>("awaitingMode");
  const [captureMeta, setCaptureMeta] = useState<CaptureMeta | null>(null);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);

  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);

  const [subview, setSubview] = useState<PanelSubview>(null);
  const [contactSearch, setContactSearch] = useState("");
  const [archiveContactId, setArchiveContactId] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const [draftExpanded, setDraftExpanded] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [sandboxDraftMissingHint, setSandboxDraftMissingHint] = useState(false);
  const parsedTranscriptCacheRef = useRef<Map<string, string>>(new Map());

  const [analyzingMode, setAnalyzingMode] = useState<SimulationMode>("coach");
  const [analyzingStageText, setAnalyzingStageText] = useState("准备分析");

  const [activeResult, setActiveResult] = useState<CachedAnalysisResult | null>(
    null
  );
  const resultCacheRef = useRef<Map<string, CachedAnalysisResult>>(new Map());
  const [modeMenuOpen, setModeMenuOpen] = useState(false);

  const [errorKind, setErrorKind] = useState<PanelErrorKind>("captureFailed");
  const [errorMessage, setErrorMessage] = useState("");
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);

  const [pendingAiConsent, setPendingAiConsent] =
    useState<PendingAiConsent | null>(null);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [needsPrivacyPolicyInPanel, setNeedsPrivacyPolicyInPanel] =
    useState(false);

  const activeAbortRef = useRef<AbortController | null>(null);
  const analysisSeqRef = useRef(0);
  const panelOpenRef = useRef(false);
  const draftInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastRetryModeRef = useRef<SimulationMode>("coach");
  const captureMetaRef = useRef<CaptureMeta | null>(captureMeta);
  captureMetaRef.current = captureMeta;
  const activeResultRef = useRef<CachedAnalysisResult | null>(activeResult);
  activeResultRef.current = activeResult;
  const phaseRef = useRef<PanelPhase>(phase);
  phaseRef.current = phase;

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedContactId) ?? null,
    [contacts, selectedContactId]
  );

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.nickname.toLowerCase().includes(q));
  }, [contacts, contactSearch]);

  const fetchContacts = useCallback(async () => {
    try {
      const res = await rawApiFetch("/api/contacts", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json().catch(() => null)) as {
        contacts?: ContactRecord[];
      } | null;
      if (!Array.isArray(body?.contacts)) return;
      const list = body.contacts;
      const validIds = new Set(list.map((c) => c.id));
      setContacts(list);
      setSelectedContactId((prev) => (prev && !validIds.has(prev) ? null : prev));
      setArchiveContactId((prev) =>
        prev && !validIds.has(prev) ? (list[0]?.id ?? null) : prev
      );

      // Clean cached results pointing to deleted contacts
      for (const [k, entry] of resultCacheRef.current.entries()) {
        if (entry.contactId && !validIds.has(entry.contactId)) {
          if (entry.quickCue) {
            resultCacheRef.current.set(k, {
              ...entry,
              contactId: null,
              contactNickname: null,
              savedContactName: null,
              simulation: undefined,
            });
          } else {
            resultCacheRef.current.delete(k);
          }
        }
      }

      const currResult = activeResultRef.current;
      if (currResult?.contactId && !validIds.has(currResult.contactId)) {
        if (currResult.quickCue) {
          setActiveResult({
            ...currResult,
            contactId: null,
            contactNickname: null,
            savedContactName: null,
            simulation: undefined,
          });
        } else {
          setActiveResult(null);
          if (phaseRef.current === "ready") {
            setPhase(captureMetaRef.current ? "awaitingMode" : "error");
            void petSetOrbMood(captureMetaRef.current ? "observing" : "idle", false);
          }
        }
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  // Compute dynamic panel content height matching ui-spec.md §2.1
  const targetContentHeight = useMemo(() => {
    if (subview === "contactPicker") return 360;
    if (subview === "archivePicker") return 440;
    if (pendingAiConsent || needsPrivacyPolicyInPanel) return 352;
    if (phase === "capturing" || phase === "analyzing") return 232;
    if (phase === "permissionRequired" || phase === "error") return 244;
    if (phase === "ready") return 468;
    const hasPrivacyBar = captureMeta?.source === "screen";
    if (draftExpanded) {
      return (hasPrivacyBar ? 284 : 256) + (sandboxDraftMissingHint ? 22 : 0);
    }
    return hasPrivacyBar ? 240 : 212;
  }, [
    subview,
    pendingAiConsent,
    needsPrivacyPolicyInPanel,
    phase,
    captureMeta?.source,
    draftExpanded,
    sandboxDraftMissingHint,
  ]);

  useEffect(() => {
    void petResizePanel(targetContentHeight);
  }, [targetContentHeight]);

  // Ensure transparent window flag stays set
  useEffect(() => {
    document.documentElement.dataset.transparentWindow = "true";
  }, []);

  // Control outside click dismissal: ONLY active in clean awaitingMode
  const allowsOutsideDismiss =
    phase === "awaitingMode" &&
    !draftExpanded &&
    !subview &&
    !pendingAiConsent &&
    !needsPrivacyPolicyInPanel &&
    !modeMenuOpen;

  useEffect(() => {
    void petSetOutsideDismiss(allowsOutsideDismiss);
  }, [allowsOutsideDismiss]);

  // Manage panel focusable state automatically
  useEffect(() => {
    const wantsFocus =
      draftExpanded ||
      (subview !== null && contacts.length > 6) ||
      Boolean(pendingAiConsent);
    if (!wantsFocus) {
      void petSetPanelFocusable(false);
    }
  }, [draftExpanded, subview, contacts.length, pendingAiConsent]);

  const abortActiveAnalysis = useCallback(() => {
    analysisSeqRef.current += 1;
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
  }, []);

  const resetForNewCapture = useCallback(
    (payload: PetCapturePayload) => {
      abortActiveAnalysis();
      setCaptureMeta({
        captureId: payload.captureId,
        source: payload.source === "clipboard" ? "clipboard" : "screen",
        frontmostApp:
          payload.source === "screen" && payload.frontmostApp?.trim()
            ? payload.frontmostApp.trim()
            : null,
      });
      setCaptureNotice(null);
      setPasteFeedback(null);
      setDraftExpanded(false);
      setDraftText("");
      setSandboxDraftMissingHint(false);
      parsedTranscriptCacheRef.current.clear();
      resultCacheRef.current.clear();
      setActiveResult(null);
      setSubview(null);
      setModeMenuOpen(false);
      setArchiveError(null);
      setPendingAiConsent(null);
      setConsentError(null);
      setNeedsPrivacyPolicyInPanel(false);
      setPhase("awaitingMode");
      void petSetOrbMood("observing", false);
    },
    [abortActiveAnalysis]
  );

  // Initial state & event subscriptions
  useEffect(() => {
    let active = true;
    void fetchContacts();

    void petGetState().then((snap) => {
      if (!active || !snap) return;
      panelOpenRef.current = snap.panelOpen;
      if (snap.hasCapture && snap.captureId && snap.captureSource) {
        setCaptureMeta({
          captureId: snap.captureId,
          source: snap.captureSource === "clipboard" ? "clipboard" : "screen",
          frontmostApp:
            snap.captureSource === "screen" && snap.frontmostApp?.trim()
              ? snap.frontmostApp.trim()
              : null,
        });
        setPhase((prev) =>
          prev === "ready" || prev === "analyzing" ? prev : "awaitingMode"
        );
      }
    });

    const unlisteners: Array<() => void> = [];
    const registerUnlisten = (fn: () => void) => {
      if (!active) {
        fn();
        return;
      }
      unlisteners.push(fn);
    };

    const resetAndHidePanel = () => {
      abortActiveAnalysis();
      setCaptureMeta(null);
      setActiveResult(null);
      resultCacheRef.current.clear();
      parsedTranscriptCacheRef.current.clear();
      setDraftExpanded(false);
      setDraftText("");
      setSandboxDraftMissingHint(false);
      setSubview(null);
      setPendingAiConsent(null);
      setNeedsPrivacyPolicyInPanel(false);
      setPhase("awaitingMode");
      void petSetOrbMood("idle", false);
      void petHidePanel();
    };

    void listenPetEvent<PetCapturePayload>(PET_EVENTS.captured, (payload) => {
      if (!active || !payload?.captureId) return;
      panelOpenRef.current = true;
      void fetchContacts();
      // Zero preview policy: PetCapturePayload carries no image data.
      resetForNewCapture(payload);
    }).then(registerUnlisten);

    void listenPetEvent<{ panelOpen?: boolean }>(
      PET_EVENTS.stateChanged,
      (snap) => {
        if (!active || !snap) return;
        panelOpenRef.current = Boolean(snap.panelOpen);
      }
    ).then(registerUnlisten);

    void listenPetEvent<PetPanelHiddenPayload>(
      PET_EVENTS.panelHidden,
      (payload) => {
        if (!active) return;
        panelOpenRef.current = false;
        setModeMenuOpen(false);
        void petSetPanelFocusable(false);
        if (payload?.clearedCapture) {
          abortActiveAnalysis();
          setCaptureMeta(null);
          setActiveResult(null);
          resultCacheRef.current.clear();
          parsedTranscriptCacheRef.current.clear();
          setDraftExpanded(false);
          setDraftText("");
          setSandboxDraftMissingHint(false);
          setSubview(null);
          setPendingAiConsent(null);
          setNeedsPrivacyPolicyInPanel(false);
          setPhase("awaitingMode");
          void petSetOrbMood("idle", false);
        }
      }
    ).then(registerUnlisten);

    void listenPetEvent<PetConsentRevokedPayload>(
      PET_EVENTS.consentRevoked,
      (payload) => {
        if (!active) return;
        const reason = payload?.reason ?? "";
        const clearAll =
          reason === "privacy_locked" ||
          reason === "privacy_policy_revoked" ||
          reason === "privacy_policy_declined";
        const isScreenCapture = captureMetaRef.current?.source === "screen";
        if (clearAll || isScreenCapture) {
          resetAndHidePanel();
        }
      }
    ).then(registerUnlisten);

    void listenPetEvent<PetCaptureErrorPayload>(
      PET_EVENTS.captureError,
      (payload) => {
        if (!active) return;
        const message = payload?.message || "没能截取当前屏幕";
        if (captureMetaRef.current) {
          setCaptureNotice("重截失败，已保留上一张截图");
          setPhase("awaitingMode");
          void petSetOrbMood("observing", false);
        } else {
          setErrorKind("captureFailed");
          setErrorMessage(message);
          setPhase("error");
          void petSetOrbMood("alert", false);
        }
      }
    ).then(registerUnlisten);

    void listenPetEvent<Record<string, never>>(
      PET_EVENTS.outsideClick,
      () => {
        if (!active) return;
        if (allowsOutsideDismissRef.current) {
          void petHidePanel();
        }
      }
    ).then(registerUnlisten);

    void listenPetEvent<PetSyncPayload>(PET_EVENTS.sync, (msg) => {
      if (!active || !msg) return;
      if (msg.kind === "contacts_changed") {
        void fetchContacts();
      } else if (msg.kind === "compliance_changed") {
        void fetchComplianceStatus()
          .then((status) => {
            if (!active) return;
            if (!status.privacyPolicyAccepted) {
              resetAndHidePanel();
              return;
            }
            if (status.aiConsentState !== "granted" && activeAbortRef.current) {
              abortActiveAnalysis();
              setPhase("awaitingMode");
              void petSetOrbMood(
                captureMetaRef.current ? "observing" : "idle",
                false
              );
            }
          })
          .catch(() => {});
      }
    }).then(registerUnlisten);

    return () => {
      active = false;
      abortActiveAnalysis();
      for (const fn of unlisteners) fn();
    };
  }, [fetchContacts, resetForNewCapture, abortActiveAnalysis]);

  const allowsOutsideDismissRef = useRef(allowsOutsideDismiss);
  allowsOutsideDismissRef.current = allowsOutsideDismiss;

  const handleClosePanel = useCallback(async () => {
    setModeMenuOpen(false);
    void petSetPanelFocusable(false);
    if (phase === "analyzing") {
      // Serialize mood/background flag BEFORE hiding so Rust won't clear capture slot
      await petSetOrbMood("thinking", true);
      await petHidePanel();
      return;
    }
    abortActiveAnalysis();
    await petClearCapture();
    setCaptureMeta(null);
    setActiveResult(null);
    resultCacheRef.current.clear();
    parsedTranscriptCacheRef.current.clear();
    setDraftExpanded(false);
    setDraftText("");
    setSandboxDraftMissingHint(false);
    setSubview(null);
    setPendingAiConsent(null);
    setNeedsPrivacyPolicyInPanel(false);
    await petSetOrbMood("idle", false);
    await petHidePanel();
  }, [phase, abortActiveAnalysis]);

  const handlePasteClipboard = useCallback(async () => {
    setPasteFeedback(null);
    try {
      const payload = await petReadClipboardImage();
      if (!payload) {
        setPasteFeedback("剪贴板里没有可用的截图。");
        return;
      }
      resetForNewCapture(payload);
    } catch {
      setPasteFeedback("剪贴板里没有可用的截图。");
    }
  }, [resetForNewCapture]);

  const handleRecapture = useCallback(async () => {
    setCaptureNotice(null);
    setPasteFeedback(null);
    setPhase("capturing");
    void petSetOrbMood("observing", false);
    try {
      const payload = await petSummonCapture();
      if (payload) {
        resetForNewCapture(payload);
      } else if (captureMetaRef.current) {
        setPhase("awaitingMode");
      } else {
        setPhase("permissionRequired");
        setErrorKind("permissionRequired");
        setErrorMessage("");
        void petSetOrbMood("alert", false);
      }
    } catch (err) {
      if (captureMetaRef.current) {
        setCaptureNotice("重截失败，已保留上一张截图");
        setPhase("awaitingMode");
        void petSetOrbMood("observing", false);
      } else {
        setErrorKind("captureFailed");
        setErrorMessage(
          err instanceof Error ? err.message : "没能截取当前屏幕"
        );
        setPhase("error");
        void petSetOrbMood("alert", false);
      }
    }
  }, [resetForNewCapture]);

  const executeAnalysis = useCallback(
    async (
      mode: SimulationMode,
      options?: { draftOverride?: string; skipConsentCheck?: boolean }
    ) => {
      const meta = captureMetaRef.current;
      const effectiveDraft = (options?.draftOverride ?? draftText).trim();
      const cacheKey = buildCacheKey(selectedContactId, mode, effectiveDraft);

      // Instant hit from in-memory cache
      const cached = resultCacheRef.current.get(cacheKey);
      if (cached) {
        setModeMenuOpen(false);
        setActiveResult(cached);
        setPhase("ready");
        const isHighRisk =
          cached.mode === "sandbox" &&
          (cached.quickCue?.outputJson.mode === "sandbox"
            ? cached.quickCue.outputJson.draftDiagnosis.overallRisk === "high"
            : cached.simulation?.outputJson.mode === "sandbox"
              ? cached.simulation.outputJson.draftDiagnosis.overallRisk === "high"
              : false);
        void petSetOrbMood(isHighRisk ? "alert" : "observing", false);
        return;
      }

      const transcriptKey = selectedContactId ?? "__quick__";
      const cachedTranscript = parsedTranscriptCacheRef.current.get(transcriptKey);
      const useTextOnlyFromMissingDraft =
        mode === "sandbox" && Boolean(cachedTranscript && effectiveDraft);

      if (!meta && !useTextOnlyFromMissingDraft) {
        setErrorKind("captureFailed");
        setErrorMessage("当前没有可用的截图，请重新截屏或粘贴");
        setPhase("error");
        void petSetOrbMood("alert", false);
        return;
      }

      lastRetryModeRef.current = mode;
      setModeMenuOpen(false);
      setPendingAiConsent(null);
      setNeedsPrivacyPolicyInPanel(false);
      setConsentError(null);
      setSandboxDraftMissingHint(false);
      void petSetPanelFocusable(false);

      // Check AI compliance BEFORE asking Rust for full-resolution image data URL
      if (!options?.skipConsentCheck) {
        try {
          const compliance: ComplianceStatusSummary =
            await fetchComplianceStatus();
          if (!compliance.privacyPolicyAccepted) {
            setNeedsPrivacyPolicyInPanel(true);
            void petSetOrbMood("alert", false);
            return;
          }
          if (compliance.aiConsentState !== "granted") {
            const missingSet = new Set(compliance.missingOrigins ?? []);
            const targetEndpoints = (compliance.configuredEndpoints ?? []).filter(
              (ep) => missingSet.size === 0 || missingSet.has(ep.origin)
            );
            setPendingAiConsent({
              mode,
              draftOverride: effectiveDraft,
              requiredVersion: compliance.requiredVersions.aiConsent,
              missingOrigins: compliance.missingOrigins ?? [],
              endpoints:
                targetEndpoints.length > 0
                  ? targetEndpoints
                  : compliance.configuredEndpoints ?? [],
              hasImage: !useTextOnlyFromMissingDraft,
            });
            void petSetOrbMood("alert", false);
            return;
          }
        } catch (err) {
          setErrorKind("analysisFailed");
          setErrorMessage(
            err instanceof Error ? err.message : "暂时无法核验隐私授权状态"
          );
          setPhase("error");
          void petSetOrbMood("alert", false);
          return;
        }
      }

      abortActiveAnalysis();
      const seq = analysisSeqRef.current;
      const controller = new AbortController();
      activeAbortRef.current = controller;

      setAnalyzingMode(mode);
      setAnalyzingStageText(
        useTextOnlyFromMissingDraft ? MODE_META[mode].loadingText : "正在读截图"
      );
      setPhase("analyzing");
      void petSetOrbMood("thinking", !panelOpenRef.current);

      let imageDataUrl: string | null = null;
      if (!useTextOnlyFromMissingDraft && meta) {
        try {
          imageDataUrl = await petTakeCapturedImageDataUrl(meta.captureId);
        } catch (err) {
          if (analysisSeqRef.current !== seq) return;
          setErrorKind("captureFailed");
          setErrorMessage(
            err instanceof Error ? err.message : "截图已失效，请重新截屏"
          );
          setPhase("error");
          void petSetOrbMood("alert", false);
          return;
        }
        if (analysisSeqRef.current !== seq) {
          imageDataUrl = null;
          return;
        }
        if (!imageDataUrl) {
          setErrorKind("captureFailed");
          setErrorMessage("截图暂不可用，请重新截屏或粘贴");
          setPhase("error");
          void petSetOrbMood("alert", false);
          return;
        }
      }

      setAnalyzingStageText(MODE_META[mode].loadingText);

      try {
        const isContactMode = Boolean(selectedContactId);
        const endpoint = isContactMode ? "/api/simulate" : "/api/quick-cue";
        const body: Record<string, unknown> = isContactMode
          ? {
              contactId: selectedContactId,
              mode,
              ...(mode === "sandbox" && effectiveDraft
                ? { draftMessage: effectiveDraft }
                : {}),
              ...(useTextOnlyFromMissingDraft && cachedTranscript
                ? { inputContext: cachedTranscript }
                : { inputContext: "" }),
              ...(imageDataUrl ? { imageDataUrls: [imageDataUrl] } : {}),
            }
          : {
              mode,
              ...(mode === "sandbox" && effectiveDraft
                ? { draftMessage: effectiveDraft }
                : {}),
              ...(useTextOnlyFromMissingDraft && cachedTranscript
                ? { parsedTranscript: cachedTranscript }
                : { inputContext: "" }),
              ...(imageDataUrl ? { imageDataUrls: [imageDataUrl] } : {}),
            };

        // Release local reference before awaiting HTTP round-trip
        imageDataUrl = null;

        const res = await rawApiFetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (analysisSeqRef.current !== seq) return;

        const data = (await res.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;

        if (res.status === 428) {
          if (data?.code === "privacy_policy_required") {
            setNeedsPrivacyPolicyInPanel(true);
            setPhase("awaitingMode");
            void petSetOrbMood("alert", false);
            return;
          }
          setPendingAiConsent({
            mode,
            draftOverride: effectiveDraft,
            requiredVersion: Number(data?.requiredVersion ?? 1),
            missingOrigins: Array.isArray(data?.missingOrigins)
              ? (data.missingOrigins as string[])
              : [],
            endpoints: Array.isArray(data?.endpoints)
              ? (data.endpoints as AiConsentEndpointInfo[])
              : [],
            hasImage: !useTextOnlyFromMissingDraft,
          });
          setPhase("awaitingMode");
          void petSetOrbMood("alert", false);
          return;
        }

        if (res.status === 422 && data?.code === "SANDBOX_DRAFT_MISSING") {
          const transcript =
            typeof data.parsedTranscript === "string"
              ? data.parsedTranscript
              : "";
          if (transcript) {
            parsedTranscriptCacheRef.current.set(transcriptKey, transcript);
          }
          setDraftExpanded(true);
          setSandboxDraftMissingHint(true);
          setPhase("awaitingMode");
          void petSetOrbMood("observing", false);
          void petSetPanelFocusable(true);
          window.requestAnimationFrame(() => {
            draftInputRef.current?.focus();
          });
          return;
        }

        if (!res.ok) {
          const errMsg =
            typeof data?.error === "string" && data.error.trim()
              ? data.error
              : "这次没分析成功";
          if (
            res.status === 400 &&
            (errMsg.includes("API Key") || errMsg.includes("未配置"))
          ) {
            setErrorKind("aiNotConfigured");
            setErrorMessage("");
          } else {
            setErrorKind("analysisFailed");
            setErrorMessage(errMsg);
          }
          setPhase("error");
          void petSetOrbMood("alert", false);
          return;
        }

        let nextResult: CachedAnalysisResult;
        if (isContactMode && data.simulation) {
          const sim = data.simulation as SimulationRecord;
          const detected =
            typeof data.detectedDraft === "string" ? data.detectedDraft : null;
          nextResult = {
            cacheKey,
            mode,
            contactId: selectedContactId,
            contactNickname: selectedContact?.nickname ?? null,
            simulation: sim,
            detectedDraft: detected,
            savedContactName: selectedContact?.nickname ?? null,
          };
          void petBroadcastSync("contacts_changed");
        } else if (data.quickCue) {
          const qc = data.quickCue as QuickCueResultData;
          nextResult = {
            cacheKey,
            mode,
            contactId: null,
            contactNickname: null,
            quickCue: qc,
            detectedDraft: qc.detectedDraft ?? null,
            savedContactName: null,
          };
        } else {
          throw new Error("返回结果格式异常，请重试");
        }

        resultCacheRef.current.set(cacheKey, nextResult);
        setActiveResult(nextResult);
        setDraftExpanded(false);
        setSandboxDraftMissingHint(false);
        setPhase("ready");

        const outputJson =
          nextResult.quickCue?.outputJson ?? nextResult.simulation?.outputJson;
        const isHighRisk =
          outputJson?.mode === "sandbox" &&
          outputJson.draftDiagnosis.overallRisk === "high";
        void petSetOrbMood(isHighRisk ? "alert" : "observing", false);
      } catch (err) {
        if (analysisSeqRef.current !== seq) return;
        if (err instanceof DOMException && err.name === "AbortError") {
          setPhase("awaitingMode");
          void petSetOrbMood("observing", false);
          return;
        }
        setErrorKind("analysisFailed");
        setErrorMessage(
          err instanceof Error ? err.message : "连接 AI 服务时出错，请重试"
        );
        setPhase("error");
        void petSetOrbMood("alert", false);
      } finally {
        if (analysisSeqRef.current === seq) {
          activeAbortRef.current = null;
        }
      }
    },
    [
      draftText,
      selectedContactId,
      selectedContact?.nickname,
      abortActiveAnalysis,
    ]
  );

  const handleApproveAiConsent = async () => {
    if (!pendingAiConsent || consentSubmitting) return;
    setConsentSubmitting(true);
    setConsentError(null);
    const origins = Array.from(
      new Set([
        ...pendingAiConsent.endpoints.map((ep) => ep.origin),
        ...pendingAiConsent.missingOrigins,
      ])
    );
    try {
      await postComplianceAction({
        action: "grant_ai_consent",
        version: pendingAiConsent.requiredVersion,
        origins,
      });
      await petBroadcastSync("compliance_changed");
      const { mode, draftOverride } = pendingAiConsent;
      setPendingAiConsent(null);
      await executeAnalysis(mode, {
        draftOverride,
        skipConsentCheck: true,
      });
    } catch (err) {
      setConsentError(
        err instanceof Error ? err.message : "保存授权失败，请重试"
      );
    } finally {
      setConsentSubmitting(false);
    }
  };

  const handleCancelAnalysis = () => {
    abortActiveAnalysis();
    setPhase("awaitingMode");
    void petSetOrbMood("observing", false);
  };

  const handleOpenDraft = () => {
    setDraftExpanded(true);
    setSandboxDraftMissingHint(false);
    void petSetPanelFocusable(true);
    window.requestAnimationFrame(() => {
      draftInputRef.current?.focus();
    });
  };

  const handleCloseDraft = () => {
    setDraftExpanded(false);
    setSandboxDraftMissingHint(false);
    void petSetPanelFocusable(false);
  };

  const handleOpenArchivePicker = () => {
    setArchiveError(null);
    setContactSearch("");
    setArchiveContactId(contacts[0]?.id ?? null);
    setSubview("archivePicker");
    if (contacts.length > 6) {
      void petSetPanelFocusable(true);
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  };

  const handleConfirmArchive = async () => {
    if (!activeResult?.quickCue || !archiveContactId || archiving) return;
    setArchiving(true);
    setArchiveError(null);
    try {
      const qc = activeResult.quickCue;
      const res = await rawApiFetch("/api/quick-cue/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: { kind: "existing", contactId: archiveContactId },
          mode: qc.mode,
          stageSnapshot: qc.stageSnapshot,
          userGoal: qc.userGoal,
          inputContext: qc.resolvedInputContext,
          outputJson: qc.outputJson,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<SaveQuickCueResponse> & {
        error?: string;
      };
      if (!res.ok || !body.contact || !body.simulation) {
        throw new Error(body.error || "保存失败，请稍后重试");
      }
      const savedName = body.contact.nickname;
      const updated: CachedAnalysisResult = {
        ...activeResult,
        savedContactName: savedName,
        contactId: body.contact.id,
        contactNickname: savedName,
        simulation: body.simulation,
      };
      if (activeResult.cacheKey) {
        resultCacheRef.current.set(activeResult.cacheKey, updated);
      } else {
        for (const [k, entry] of resultCacheRef.current.entries()) {
          if (entry.quickCue && entry.quickCue === qc) {
            resultCacheRef.current.set(k, updated);
          }
        }
      }
      setActiveResult(updated);
      setSubview(null);
      void petSetPanelFocusable(false);
      void petBroadcastSync("contacts_changed");
    } catch (err) {
      setArchiveError(
        err instanceof Error ? err.message : "保存失败，请稍后重试"
      );
    } finally {
      setArchiving(false);
    }
  };

  const handleOpenInMain = async () => {
    if (!activeResult) return;
    let handoff: DesktopPetMainHandoff;
    if (activeResult.simulation && activeResult.contactId) {
      handoff = {
        type: "open_contact_simulation",
        contactId: activeResult.contactId,
        simulationId: activeResult.simulation.id,
        mode: activeResult.mode,
      };
    } else if (activeResult.quickCue) {
      handoff = {
        type: "open_quick_cue_result",
        result: activeResult.quickCue,
      };
    } else {
      handoff = { type: "open_settings_privacy" };
    }
    await petOpenMainWindow(handoff);
    await petClearCapture();
    setCaptureMeta(null);
    setActiveResult(null);
    resultCacheRef.current.clear();
    void petSetOrbMood("idle", false);
    await petHidePanel();
  };

  // Global keyboard handler: Esc layered dismiss + Ctrl+V clipboard image fallback
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (modeMenuOpen) {
          setModeMenuOpen(false);
          return;
        }
        if (subview) {
          setSubview(null);
          void petSetPanelFocusable(false);
          return;
        }
        if (pendingAiConsent || needsPrivacyPolicyInPanel) {
          setPendingAiConsent(null);
          setNeedsPrivacyPolicyInPanel(false);
          void petSetOrbMood(captureMetaRef.current ? "observing" : "idle", false);
          return;
        }
        if (draftExpanded) {
          handleCloseDraft();
          return;
        }
        void handleClosePanel();
        return;
      }

      const isPasteCombo = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v";
      const inEditable =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement;
      if (
        isPasteCombo &&
        !inEditable &&
        (phase === "awaitingMode" ||
          phase === "permissionRequired" ||
          phase === "error")
      ) {
        e.preventDefault();
        void handlePasteClipboard();
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const inEditable =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement;
      const items = e.clipboardData?.items;
      const hasImage = items
        ? Array.from(items).some((it) => it.type.startsWith("image/"))
        : false;
      if (
        (hasImage || !inEditable) &&
        (phase === "awaitingMode" ||
          phase === "permissionRequired" ||
          phase === "error")
      ) {
        if (hasImage) {
          e.preventDefault();
          void handlePasteClipboard();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [
    modeMenuOpen,
    subview,
    pendingAiConsent,
    needsPrivacyPolicyInPanel,
    draftExpanded,
    phase,
    handleClosePanel,
    handlePasteClipboard,
  ]);

  const activeOutput =
    activeResult?.quickCue?.outputJson ?? activeResult?.simulation?.outputJson;
  const isHighRiskResult =
    phase === "ready" &&
    activeOutput?.mode === "sandbox" &&
    activeOutput.draftDiagnosis.overallRisk === "high";

  const showPrivacyBar =
    phase === "awaitingMode" &&
    !subview &&
    !pendingAiConsent &&
    !needsPrivacyPolicyInPanel &&
    captureMeta?.source === "screen";

  const headerTargetLabel = activeResult?.savedContactName
    ? activeResult.savedContactName
    : selectedContact?.nickname ?? "不绑定具体联系人";

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-transparent p-[12px]">
      <div
        className="flex h-full w-[396px] max-w-full flex-col overflow-hidden rounded-[20px] border border-line-strong bg-[#FAF8F5]/[0.98] text-fg shadow-[0_8px_24px_rgb(28_22_18/0.14),inset_0_1px_0_rgb(255_255_255/0.85)] dark:bg-[#161412]/[0.98] dark:shadow-[0_10px_28px_rgb(0_0_0/0.46),inset_0_1px_0_rgb(250_245_238/0.10)]"
        role="dialog"
        aria-label="SeeCue 桌宠浮层"
      >
        {/* Header */}
        <div
          className={cn(
            "flex shrink-0 items-center justify-between gap-2 px-4",
            phase === "ready" || subview
              ? "h-[52px] border-b border-line bg-surface/65"
              : "h-[48px]"
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {subview === "contactPicker" ? (
              <span className="truncate text-[14px] font-semibold text-fg">
                这次分析谁？
              </span>
            ) : subview === "archivePicker" ? (
              <span className="truncate text-[14px] font-semibold text-fg">
                存给哪位联系人？
              </span>
            ) : pendingAiConsent ? (
              <span className="truncate text-[13.5px] font-semibold text-fg">
                确认发送至 AI 服务
              </span>
            ) : needsPrivacyPolicyInPanel ? (
              <span className="truncate text-[13.5px] font-semibold text-fg">
                需要同意隐私政策
              </span>
            ) : phase === "awaitingMode" ? (
              <button
                type="button"
                onClick={() => {
                  setContactSearch("");
                  setSubview("contactPicker");
                  if (contacts.length > 6) {
                    void petSetPanelFocusable(true);
                    window.requestAnimationFrame(() =>
                      searchInputRef.current?.focus()
                    );
                  }
                }}
                className="inline-flex h-[30px] max-w-full items-center gap-1.5 rounded-full border border-line bg-surface pl-[5px] pr-2.5 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                {selectedContact ? (
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold",
                      getContactAvatarTone(selectedContact.id)
                    )}
                    aria-hidden="true"
                  >
                    {getContactInitial(selectedContact.nickname)}
                  </span>
                ) : (
                  <span
                    className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-fg"
                    aria-hidden="true"
                  >
                    <Sparkles className="size-[11px]" strokeWidth={1.75} />
                  </span>
                )}
                <span className="max-w-[210px] truncate text-[13px] font-semibold text-fg">
                  {selectedContact?.nickname ?? "不绑定具体联系人"}
                </span>
                <ChevronDown
                  className="size-2.5 shrink-0 text-fg-muted"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </button>
            ) : phase === "analyzing" || phase === "ready" ? (
              <div className="flex min-w-0 items-center gap-1.5">
                {isHighRiskResult && (
                  <SeeCueCatHead mood="alert" size={22} minimal />
                )}
                <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[12px] font-semibold text-accent-fg">
                  {MODE_META[
                    phase === "analyzing"
                      ? analyzingMode
                      : activeResult?.mode ?? "coach"
                  ].label}
                </span>
                <span className="truncate text-[13px] font-medium text-fg-secondary">
                  {headerTargetLabel}
                </span>
              </div>
            ) : phase === "capturing" ? (
              <div className="flex items-center gap-1.5">
                <SeeCueCatHead mood="observe" size={22} minimal />
                <span className="text-[13px] font-semibold text-fg">SeeCue</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <SeeCueCatHead mood="alert" size={22} minimal />
                <span className="text-[13px] font-semibold text-fg">SeeCue</span>
              </div>
            )}
          </div>

          <button
            type="button"
              onClick={
                subview
                  ? () => {
                      setSubview(null);
                      void petSetPanelFocusable(false);
                    }
                  : () => void handleClosePanel()
              }
            title={phase === "analyzing" ? "收起浮层（后台继续分析）" : undefined}
            aria-label={
              phase === "analyzing"
                ? "收起浮层（后台继续分析）"
                : phase === "ready"
                  ? "结束本次查看"
                  : "收起桌宠浮层"
            }
            className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-surface/70 text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          >
            {phase === "analyzing" && !subview ? (
              <Minus className="size-3" strokeWidth={2} aria-hidden="true" />
            ) : (
              <X className="size-[11px]" strokeWidth={2} aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Body */}
        {subview === "contactPicker" ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2.5">
              {contacts.length > 6 && (
                <input
                  ref={searchInputRef}
                  type="text"
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  onFocus={() => void petSetPanelFocusable(true)}
                  onBlur={() => void petSetPanelFocusable(false)}
                  placeholder="搜索联系人"
                  className="mb-2 h-8 w-full shrink-0 rounded-[9px] border border-line-strong bg-elevated px-2.5 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent-border focus:outline-none"
                />
              )}
              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedContactId(null);
                    setSubview(null);
                    void petSetPanelFocusable(false);
                  }}
                  className={cn(
                    "flex min-h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left transition-colors",
                    selectedContactId === null
                      ? "bg-accent-soft/65 text-fg"
                      : "hover:bg-hover-subtle text-fg-secondary"
                  )}
                >
                  <span
                    className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-fg"
                    aria-hidden="true"
                  >
                    <Sparkles className="size-3" strokeWidth={1.75} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                    不绑定具体联系人
                  </span>
                  {selectedContactId === null && (
                    <CheckCircle2
                      className="size-4 shrink-0 text-accent"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  )}
                </button>
                {filteredContacts.map((c) => {
                  const selected = selectedContactId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedContactId(c.id);
                        setSubview(null);
                        void petSetPanelFocusable(false);
                      }}
                      className={cn(
                        "flex min-h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left transition-colors",
                        selected
                          ? "bg-accent-soft/65 text-fg"
                          : "hover:bg-hover-subtle text-fg-secondary"
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                          getContactAvatarTone(c.id)
                        )}
                        aria-hidden="true"
                      >
                        {getContactInitial(c.nickname)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                        {c.nickname}
                      </span>
                      {selected && (
                        <CheckCircle2
                          className="size-4 shrink-0 text-accent"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex h-[50px] shrink-0 items-center justify-end border-t border-line px-4">
              <button
                type="button"
                onClick={() => {
                  setSubview(null);
                  void petSetPanelFocusable(false);
                }}
                className="inline-flex h-[30px] items-center rounded-full border border-line bg-surface px-3 text-[12px] font-medium text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg"
              >
                返回
              </button>
            </div>
          </>
        ) : subview === "archivePicker" ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2.5">
              {contacts.length > 6 && (
                <input
                  ref={searchInputRef}
                  type="text"
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  onFocus={() => void petSetPanelFocusable(true)}
                  onBlur={() => void petSetPanelFocusable(false)}
                  placeholder="搜索联系人"
                  className="mb-2 h-8 w-full shrink-0 rounded-[9px] border border-line-strong bg-elevated px-2.5 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent-border focus:outline-none"
                />
              )}
              {archiveError && (
                <div className="mb-2 rounded-lg bg-danger-bg px-2.5 py-1.5 text-[11.5px] text-danger-fg">
                  {archiveError}
                </div>
              )}
              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
                {contacts.length === 0 ? (
                  <p className="py-10 text-center text-[12px] text-fg-muted">
                    暂无联系人
                  </p>
                ) : filteredContacts.length === 0 ? (
                  <p className="py-10 text-center text-[12px] text-fg-muted">
                    没找到匹配的联系人
                  </p>
                ) : (
                  filteredContacts.map((c) => {
                    const selected = archiveContactId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setArchiveContactId(c.id)}
                        className={cn(
                          "flex min-h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left transition-colors",
                          selected
                            ? "bg-accent-soft/65 text-fg"
                            : "hover:bg-hover-subtle text-fg-secondary"
                        )}
                      >
                        <span
                          className={cn(
                            "flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                            getContactAvatarTone(c.id)
                          )}
                          aria-hidden="true"
                        >
                          {getContactInitial(c.nickname)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                          {c.nickname}
                        </span>
                        {selected && (
                          <CheckCircle2
                            className="size-4 shrink-0 text-accent"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
            <div className="flex h-[50px] shrink-0 items-center justify-between border-t border-line px-4">
              <button
                type="button"
                disabled={archiving}
                onClick={() => {
                  setSubview(null);
                  void petSetPanelFocusable(false);
                }}
                className="inline-flex h-[30px] items-center rounded-full border border-line bg-surface px-3 text-[12px] font-medium text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50"
              >
                返回
              </button>
              <button
                type="button"
                disabled={!archiveContactId || archiving}
                onClick={() => void handleConfirmArchive()}
                className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
              >
                {archiving && (
                  <Loader2
                    className="size-3 animate-spin"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                )}
                <span>{archiving ? "正在保存" : "确认保存"}</span>
              </button>
            </div>
          </>
        ) : needsPrivacyPolicyInPanel ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col justify-center space-y-2 px-4">
              <p className="text-[14px] font-semibold text-fg">
                请先同意《隐私政策》
              </p>
              <p className="text-[12.5px] leading-relaxed text-fg-secondary">
                发送内容给 AI 前，请先在主窗口阅读并同意《隐私政策》。本次截图暂未发送。
              </p>
            </div>
            <div className="flex h-[50px] shrink-0 items-center justify-between border-t border-line px-4">
              <button
                type="button"
                onClick={() => {
                  setNeedsPrivacyPolicyInPanel(false);
                  void petSetOrbMood(
                    captureMeta ? "observing" : "idle",
                    false
                  );
                }}
                className="inline-flex h-[30px] items-center rounded-full border border-line bg-surface px-3 text-[12px] font-medium text-fg-secondary hover:bg-surface-2 hover:text-fg"
              >
                返回
              </button>
              <button
                type="button"
                onClick={async () => {
                  await petOpenMainWindow({ type: "open_settings_privacy" });
                  setNeedsPrivacyPolicyInPanel(false);
                  await petHidePanel();
                }}
                className="inline-flex h-[30px] items-center rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent hover:bg-accent-strong"
              >
                去主窗口同意
              </button>
            </div>
          </>
        ) : pendingAiConsent ? (
          <>
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-1.5">
              <p className="text-[12px] leading-relaxed text-fg-secondary">
                本次分析将把以下内容直接发送给你配置的 AI 服务，不经过 SeeCue 服务器：
              </p>
              <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {pendingAiConsent.endpoints.map((ep) => (
                  <div
                    key={ep.origin}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[11.5px]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 text-fg">
                      <Globe
                        className="size-3 shrink-0 text-fg-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium">
                        {ep.providerLabel}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10.5px] text-fg-muted">
                      {formatEndpointHost(ep.origin)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-muted">
                <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5">
                  <MessageSquareText className="size-3" strokeWidth={1.75} />
                  对话上下文与草稿
                </span>
                {pendingAiConsent.hasImage && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5">
                    <ImageIcon className="size-3" strokeWidth={1.75} />
                    当前这张截图
                  </span>
                )}
                {selectedContact && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5">
                    <UserRound className="size-3" strokeWidth={1.75} />
                    {selectedContact.nickname} 的档案摘要
                  </span>
                )}
              </div>
              {consentError && (
                <div className="flex items-center gap-1.5 text-[11.5px] text-danger-fg">
                  <AlertCircle className="size-3 shrink-0" strokeWidth={1.75} />
                  <span>{consentError}</span>
                </div>
              )}
            </div>
            <div className="flex h-[50px] shrink-0 items-center justify-between border-t border-line px-4">
              <button
                type="button"
                disabled={consentSubmitting}
                onClick={() => {
                  setPendingAiConsent(null);
                  setConsentError(null);
                  void petSetOrbMood(
                    captureMeta ? "observing" : "idle",
                    false
                  );
                }}
                className="inline-flex h-[30px] items-center rounded-full border border-line bg-surface px-3 text-[12px] font-medium text-fg-secondary hover:bg-surface-2 hover:text-fg disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={consentSubmitting}
                onClick={() => void handleApproveAiConsent()}
                className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50"
              >
                {consentSubmitting && (
                  <Loader2 className="size-3 animate-spin" strokeWidth={2} />
                )}
                <span>知悉并同意发送</span>
              </button>
            </div>
          </>
        ) : phase === "capturing" ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 pb-6">
            <SeeCueCatHead mood="observe" size={42} />
            <p className="text-[13px] font-medium text-fg-secondary">
              正在看当前屏幕…
            </p>
          </div>
        ) : phase === "analyzing" ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 px-4 pb-5">
            <SeeCueCatHead mood="thinking" size={46} animated />
            <SeeCueDots active size="sm" />
            <p className="text-[13px] font-medium text-fg-secondary">
              {analyzingStageText}
            </p>
            <button
              type="button"
              onClick={handleCancelAnalysis}
              className="mt-1 inline-flex h-[26px] items-center rounded-full border border-line bg-surface px-3 text-[11.5px] text-fg-muted transition-colors hover:text-fg"
            >
              先停一下
            </button>
          </div>
        ) : phase === "permissionRequired" || phase === "error" ? (
          <>
            <div className="min-h-0 flex-1 space-y-1.5 px-4 pt-2">
              <h2 className="text-[15px] font-semibold text-fg">
                {errorKind === "permissionRequired"
                  ? "还没开启桌面截屏"
                  : errorKind === "captureFailed"
                    ? "没截到屏幕"
                    : errorKind === "aiNotConfigured"
                      ? "还没连上 AI 服务"
                      : "这次没分析成功"}
              </h2>
              <p className="text-[13px] leading-relaxed text-fg-secondary">
                {errorKind === "permissionRequired"
                  ? "同意《桌面浮窗截屏须知》后，点小猫或按 Alt+Shift+C 就能直接看聊天。现在也可以点击下方「粘贴截图」导入。"
                  : errorKind === "captureFailed"
                    ? `${errorMessage || "没能截取当前画面"}，可以点击下方「粘贴截图」导入。`
                    : errorKind === "aiNotConfigured"
                      ? "请先在设置里填入 API Key 并确认看图能力已就绪。"
                      : errorMessage || "请稍后再试一次。"}
              </p>
              {pasteFeedback && (
                <p className="pt-0.5 text-[11.5px] text-warning-fg">
                  {pasteFeedback}
                </p>
              )}
            </div>
            <div className="flex h-[50px] shrink-0 items-center justify-between gap-2 border-t border-line px-4">
              {errorKind === "permissionRequired" ||
              errorKind === "captureFailed" ? (
                <button
                  type="button"
                  onClick={() => void handlePasteClipboard()}
                  className="inline-flex h-[30px] items-center rounded-full border border-line bg-surface px-3 text-[12px] font-medium text-fg-secondary hover:bg-surface-2 hover:text-fg"
                >
                  粘贴截图
                </button>
              ) : (
                <span />
              )}

              {errorKind === "permissionRequired" ? (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await petOpenConsentWindow(false, true);
                      await petHidePanel();
                    } catch {
                      setErrorKind("captureFailed");
                      setErrorMessage("打开授权窗口失败");
                    }
                  }}
                  className="inline-flex h-[30px] items-center rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent hover:bg-accent-strong"
                >
                  查看须知并开启
                </button>
              ) : errorKind === "captureFailed" ? (
                <button
                  type="button"
                  onClick={() => void handleRecapture()}
                  className="inline-flex h-[30px] items-center rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent hover:bg-accent-strong"
                >
                  重试截屏
                </button>
              ) : errorKind === "aiNotConfigured" ? (
                <button
                  type="button"
                  onClick={async () => {
                    await petOpenMainWindow({ type: "open_settings_ai" });
                    await petHidePanel();
                  }}
                  className="inline-flex h-[30px] items-center rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent hover:bg-accent-strong"
                >
                  打开 AI 设置
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void executeAnalysis(lastRetryModeRef.current)}
                  className="inline-flex h-[30px] items-center rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent hover:bg-accent-strong"
                >
                  重试分析
                </button>
              )}
            </div>
          </>
        ) : phase === "ready" && activeOutput ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              <DesktopPetResultView
                output={activeOutput}
                detectedDraft={activeResult?.detectedDraft}
              />
            </div>

            <div className="relative flex h-[50px] shrink-0 items-center gap-2 border-t border-line px-4">
              {/* Mode switcher upward menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setModeMenuOpen((v) => !v)}
                  className="inline-flex h-[30px] items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[12px] font-medium text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  <span>换个模式</span>
                  <ChevronsUpDown
                    className="size-3 text-fg-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
                {modeMenuOpen && (
                  <div
                    role="menu"
                    className="absolute bottom-[36px] left-0 z-30 min-w-[128px] overflow-hidden rounded-xl border border-line-strong bg-elevated p-1 shadow-[0_8px_24px_rgb(28_22_18/0.16)] dark:shadow-[0_10px_28px_rgb(0_0_0/0.46)]"
                  >
                    {ALL_MODES.map((m) => {
                      const isCurrent = m === activeResult?.mode;
                      return (
                        <button
                          key={m}
                          type="button"
                          role="menuitem"
                          disabled={isCurrent}
                          onClick={() => {
                            setModeMenuOpen(false);
                            void executeAnalysis(m);
                          }}
                          className={cn(
                            "flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-[12.5px] transition-colors",
                            isCurrent
                              ? "cursor-default font-semibold text-fg"
                              : "text-fg-secondary hover:bg-hover hover:text-fg"
                          )}
                        >
                          <span>{MODE_META[m].label}</span>
                          {isCurrent && (
                            <Check
                              className="size-3.5 text-accent"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {activeResult?.savedContactName ? (
                <span
                  title={`已存给${activeResult.savedContactName}`}
                  className="inline-flex max-w-[104px] items-center gap-1 text-[12px] font-medium text-success-fg"
                >
                  <CheckCircle2
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    已存给{activeResult.savedContactName}
                  </span>
                </span>
              ) : activeResult?.quickCue ? (
                <button
                  type="button"
                  onClick={handleOpenArchivePicker}
                  className="inline-flex h-[30px] items-center rounded-full border border-line bg-surface px-2.5 text-[12px] font-medium text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  存给 TA
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => void handleOpenInMain()}
                className="ml-auto inline-flex h-[30px] shrink-0 items-center rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent transition-colors hover:bg-accent-strong"
              >
                在主窗口打开
              </button>
            </div>
          </>
        ) : (
          /* awaitingMode: ZERO screenshot preview, 4 clean blocks */
          <>
            <div className="flex min-h-0 flex-1 flex-col px-4 pt-1.5">
              {/* 1. Status confirm line */}
              <div>
                <div className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-[7px] shrink-0 rounded-full",
                      captureNotice ? "bg-warning-fg" : "bg-success-fg"
                    )}
                  />
                  <span className="shrink-0 text-[13.5px] font-semibold text-fg">
                    {captureMeta?.source === "clipboard"
                      ? "已读取剪贴板截图"
                      : "已截取当前屏幕"}
                  </span>
                  {captureMeta?.source === "screen" &&
                    captureMeta.frontmostApp && (
                      <span className="min-w-0 truncate text-[12.5px] text-fg-muted">
                        · {captureMeta.frontmostApp}
                      </span>
                    )}
                  <button
                    type="button"
                    onClick={() => void handleRecapture()}
                    className="ml-auto inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-surface px-2 text-[11.5px] font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
                  >
                    <RefreshCw
                      className="size-2.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>重截</span>
                  </button>
                </div>
                <p
                  className={cn(
                    "mt-1 text-[12px]",
                    captureNotice ? "text-warning-fg" : "text-fg-muted"
                  )}
                >
                  {captureNotice
                    ? captureNotice
                    : draftExpanded
                      ? "写一句想发的话，留空也会尝试自动读输入框"
                      : "选一种方式，我立刻帮你看"}
                </p>
              </div>

              {/* 2. Three mode buttons OR 3. Collapsible draft area */}
              {!draftExpanded ? (
                <div className="mt-[14px] grid grid-cols-3 gap-2">
                  {/* Primary CTA */}
                  <button
                    type="button"
                    onClick={() => void executeAnalysis("coach")}
                    className="flex flex-col items-start gap-1 rounded-[13px] bg-accent px-[11px] py-[11px] text-left text-on-accent transition-colors hover:bg-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    <MessageSquareText
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="text-[13px] font-semibold leading-tight">
                      帮我回
                    </span>
                    <span className="text-[10.5px] leading-tight text-on-accent/85">
                      给 3 档回复
                    </span>
                  </button>

                  {/* Secondary */}
                  <button
                    type="button"
                    onClick={handleOpenDraft}
                    className="group flex flex-col items-start gap-1 rounded-[13px] border border-line-strong bg-elevated px-[11px] py-[11px] text-left transition-colors hover:border-accent-border hover:bg-surface focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                  >
                    <ShieldCheck
                      className="size-3.5 text-fg-secondary transition-colors group-hover:text-accent-fg"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="text-[13px] font-semibold leading-tight text-fg">
                      发前看看
                    </span>
                    <span className="text-[10.5px] leading-tight text-fg-muted">
                      排雷改写
                    </span>
                  </button>

                  {/* Secondary */}
                  <button
                    type="button"
                    onClick={() => void executeAnalysis("postmortem")}
                    className="group flex flex-col items-start gap-1 rounded-[13px] border border-line-strong bg-elevated px-[11px] py-[11px] text-left transition-colors hover:border-accent-border hover:bg-surface focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                  >
                    <Sparkles
                      className="size-3.5 text-fg-secondary transition-colors group-hover:text-accent-fg"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="text-[13px] font-semibold leading-tight text-fg">
                      事后复盘
                    </span>
                    <span className="text-[10.5px] leading-tight text-fg-muted">
                      拆局转折
                    </span>
                  </button>
                </div>
              ) : (
                <div className="mt-3 space-y-1.5">
                  {sandboxDraftMissingHint && (
                    <div className="flex items-center gap-1 text-[11.5px] text-warning-fg">
                      <Info
                        className="size-[11px] shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>没看清输入框里的草稿。补一句，或重截。</span>
                    </div>
                  )}
                  <input
                    ref={draftInputRef}
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    onFocus={() => void petSetPanelFocusable(true)}
                    onBlur={() => {
                      if (!draftText.trim()) {
                        void petSetPanelFocusable(false);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void executeAnalysis("sandbox", {
                          draftOverride: draftText,
                        });
                      }
                    }}
                    placeholder="写一句打算发的话（留空则自动读聊天输入框）"
                    className="h-9 w-full rounded-[11px] border border-line-strong bg-elevated px-3 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent-border focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Draft action bar */}
            {draftExpanded && (
              <div className="flex h-[50px] shrink-0 items-center justify-between border-t border-line px-4">
                <button
                  type="button"
                  onClick={handleCloseDraft}
                  className="inline-flex h-[30px] items-center rounded-full border border-line bg-surface px-3 text-[12px] font-medium text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  返回
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void executeAnalysis("sandbox", {
                      draftOverride: draftText,
                    })
                  }
                  className="inline-flex h-[30px] items-center rounded-full bg-accent px-3.5 text-[12px] font-semibold text-on-accent transition-colors hover:bg-accent-strong"
                >
                  开始看看
                </button>
              </div>
            )}

            {/* 4. Bottom calm privacy hint bar (only for screen capture) */}
            {showPrivacyBar && (
              <div className="flex h-7 shrink-0 items-center gap-1.5 border-t border-line bg-surface/75 px-4 text-[11px] text-fg-muted">
                <Lock
                  className="size-3 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="truncate">仅暂存内存，点下方模式才发送</span>
                <button
                  type="button"
                  onClick={async () => {
                    await petOpenMainWindow({ type: "open_settings_privacy" });
                    await petHidePanel();
                  }}
                  className="ml-auto shrink-0 font-medium text-accent-fg hover:opacity-80"
                >
                  管理
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
