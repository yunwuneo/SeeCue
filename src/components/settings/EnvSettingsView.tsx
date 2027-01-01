"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArchiveRestore,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  RefreshCw,
  Save,
  Sparkles,
  SunMoon,
  X,
  type LucideIcon,
} from "lucide-react";
import { SeeCueCatHead } from "@/components/SeeCueCat";
import {
  APP_BUILD,
  APP_VERSION,
  formatVersionClipboard,
  formatVersionCompact,
} from "@/lib/app-version";
import { apiFetch, getClientRuntimePlatform, isMobilePlatform, isPublicWebRuntime, IS_PUBLIC_WEB_BUILD } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { PublicWebMigrationLinks } from "@/components/PublicWebMigrationLinks";
import { openExternalUrl } from "@/lib/external-url";
import type { ThemeMode } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";
import {
  APP_SETTINGS_UPDATED_EVENT,
  normalizeSettingsSectionId,
  type SettingsSectionId,
} from "@/lib/settings-nav";
import type { AboutTabKey } from "@/lib/app-nav";
import {
  COMPLIANCE_UPDATED_EVENT,
  fetchComplianceStatus,
  postComplianceAction,
  requestPrivacyPolicySingleFlight,
} from "@/lib/compliance-client";
import {
  DEFAULT_PET_STATE,
  isWindowsDesktopShell,
  listenPetEvent,
  PET_EVENTS,
  petBroadcastSync,
  petGetState,
  petRevokeDesktopCapture,
  petSetVisible,
  type PetStateSnapshot,
} from "@/lib/desktop-pet-bridge";
import { DesktopCaptureConsentModal } from "@/components/desktop-pet/DesktopCaptureConsentModal";
import { Button, ConfirmModal, SegmentedControl, type TabItem } from "@/components/ui";
import type {
  AppSettingsSnapshot,
  ComplianceStatusSummary,
  EnvConnectionTestResponse,
  EnvConnectionTestTargetResult,
  EnvPlainKey,
  EnvSecretFieldUpdate,
  EnvSecretKey,
  EnvSettingsResponse,
  EnvSettingsUpdatePayload,
  RuntimePlatform,
} from "@/types/domain";
import { BackupMigrationSection } from "./BackupMigrationSection";
import { ConnectionTestCard } from "./ConnectionTestCard";
import { EnvTextField } from "./EnvTextField";
import { ExternalMemoryImportSection } from "./ExternalMemoryImportSection";
import { ResetLocalDataModal } from "./ResetLocalDataModal";
import { SecretField } from "./SecretField";
import { SocialDeepDiveSection } from "./SocialDeepDiveSection";
import { SocialPlatformLoginSection } from "./SocialPlatformLoginSection";
import { Switch } from "./Switch";

const DEEPSEEK_KEY_URL = "https://platform.deepseek.com/api_keys";
const DEEPSEEK_DEFAULT_URL = "https://api.deepseek.com";
const CHROME_DOWNLOAD_URL = "https://www.google.com/chrome/";
const EDGE_DOWNLOAD_URL = "https://www.microsoft.com/edge";

type AiProviderPreset = "deepseek" | "custom";

export interface EnvSettingsViewProps {
  focusSection: SettingsSectionId | null;
  onFocusHandled?: () => void;
  onSaved: () => Promise<void> | void;
  onDirtyChange?: (dirty: boolean) => void;
  onBack?: () => void;
  runtimePlatform?: RuntimePlatform;
  debugMode?: boolean;
  lastBackupExportAt?: string | null;
  onAppSettingsChanged?: (next: AppSettingsSnapshot) => void;
  onBackupChanged?: (kind: "export" | "import") => Promise<void> | void;
  onLocalDataReset?: (info: {
    clearApiKeys: boolean;
    clearSocialSessions: boolean;
    warnings: string[];
  }) => Promise<void> | void;
  onOpenGuide?: () => void;
  onOpenAbout?: (tab?: AboutTabKey) => void;
  onReplayTour?: () => void;
  onMobileDetailChange?: (inDetail: boolean) => void;
  mobilePopSignal?: number;
}

const SECTION_PLAIN_KEYS: Record<SettingsSectionId, EnvPlainKey[]> = {
  ai: [
    "DEEPSEEK_BASE_URL",
    "DEEPSEEK_CHAT_MODEL",
    "DEEPSEEK_REASONER_MODEL",
    "DEEPSEEK_VISION_MODEL",
    "VISION_BASE_URL",
    "VISION_MODEL",
  ],
  collector: IS_PUBLIC_WEB_BUILD ? [] : ["SOCIAL_BROWSER_EXECUTABLE_PATH", "SOCIAL_BROWSER_DATA_DIR"],
  data: [],
  advanced: IS_PUBLIC_WEB_BUILD ? [] : ["DATABASE_PATH", "UPLOAD_DIR"],
};

const INITIAL_SECRET_DRAFTS: Record<EnvSecretKey, EnvSecretFieldUpdate> = {
  DEEPSEEK_API_KEY: { mode: "keep" },
  VISION_API_KEY: { mode: "keep" },
};

const PROVIDER_ITEMS: Array<TabItem<AiProviderPreset>> = [
  { value: "deepseek", label: "DeepSeek（推荐）" },
  { value: "custom", label: "其他服务" },
];

const THEME_ITEMS: Array<TabItem<ThemeMode>> = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

const MOBILE_THEME_ITEMS: Array<TabItem<ThemeMode>> = [
  { value: "system", label: "系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

type IconTileTone = "accent" | "success" | "info" | "sand" | "warning";

const CARD_CLASS =
  "rounded-xl border border-line bg-elevated shadow-[0_1px_2px_rgb(42_35_28/0.03)] dark:shadow-none";

const SECTION_LABEL_CLASS = "px-1 text-[11px] font-medium text-fg-subtle";

const TILE_TONE_CLASSES: Record<IconTileTone, string> = {
  accent: "bg-accent-soft text-accent",
  success: "bg-success-bg text-success-fg",
  info: "bg-info-bg text-info-fg",
  sand: "bg-sand-bg text-sand-fg",
  warning: "bg-warning-bg text-warning-fg",
};

function IconTile({
  icon: Icon,
  tone,
  className,
}: {
  icon: LucideIcon;
  tone: IconTileTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-md",
        TILE_TONE_CLASSES[tone],
        className
      )}
      aria-hidden="true"
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
    </span>
  );
}

function tryGetOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function isSameOrigin(urlA: string, urlB: string): boolean {
  const originA = tryGetOrigin(urlA);
  const originB = tryGetOrigin(urlB);
  if (!originA || !originB) return false;
  return originA === originB;
}

function isOfficialDeepSeekUrl(rawUrl: string): boolean {
  const origin = tryGetOrigin(rawUrl);
  return !origin || origin === "https://api.deepseek.com";
}

function shortenPathForDisplay(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.length <= 48) return trimmed;
  const sep = trimmed.includes("\\") ? "\\" : "/";
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 3) return trimmed;
  return `${parts[0]}${sep}…${sep}${parts.slice(-2).join(sep)}`;
}

function getEffectiveDraftPlainValue(
  key: EnvPlainKey,
  data: EnvSettingsResponse,
  drafts: Partial<Record<EnvPlainKey, string | null>>
): string {
  const draft = drafts[key];
  const field = data.values[key];
  if (draft === null) return field?.defaultValue ?? "";
  if (draft !== undefined) return draft.trim() || field?.defaultValue || "";
  return field?.effectiveValue ?? "";
}

export function EnvSettingsView({
  focusSection,
  onFocusHandled,
  onSaved,
  onDirtyChange,
  onBack,
  runtimePlatform: propRuntimePlatform,
  debugMode: propDebugMode,
  lastBackupExportAt: propLastBackupExportAt,
  onAppSettingsChanged,
  onBackupChanged,
  onLocalDataReset,
  onOpenGuide,
  onOpenAbout,
  onReplayTour,
  onMobileDetailChange,
  mobilePopSignal,
}: EnvSettingsViewProps) {
  const { mode: themeMode, setTheme } = useTheme();
  const [data, setData] = useState<EnvSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshingBrowser, setRefreshingBrowser] = useState(false);

  const [secretDrafts, setSecretDrafts] = useState<
    Record<EnvSecretKey, EnvSecretFieldUpdate>
  >(INITIAL_SECRET_DRAFTS);
  const [plainDrafts, setPlainDrafts] = useState<
    Partial<Record<EnvPlainKey, string | null>>
  >({});

  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    focusSection ? normalizeSettingsSectionId(focusSection) : "ai"
  );
  // Mobile list -> detail state
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(
    Boolean(focusSection)
  );
  const prevMobilePopRef = useRef(mobilePopSignal ?? 0);

  const [providerPreset, setProviderPreset] =
    useState<AiProviderPreset>("deepseek");
  const providerInitializedRef = useRef(false);

  const [autoFocusDeepseekKey, setAutoFocusDeepseekKey] = useState(false);
  const [resetNonce, setResetNonce] = useState(0);
  const [focusKeyRequest, setFocusKeyRequest] = useState<{
    key: EnvSecretKey;
    nonce: number;
  }>({ key: "DEEPSEEK_API_KEY", nonce: 0 });

  const [nonLoopbackDismissed, setNonLoopbackDismissed] = useState(false);
  const [advancedModelsOpen, setAdvancedModelsOpen] = useState(false);
  const [visionDetailsOpen, setVisionDetailsOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const visionDetailsInitializedRef = useRef(false);
  const [envSaveVersion, setEnvSaveVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveToastText, setSaveToastText] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [closingBrowser, setClosingBrowser] = useState(false);
  const [browserCloseError, setBrowserCloseError] = useState<string | null>(
    null
  );

  // App settings local mirror (for debugMode & lastBackupExportAt)
  const [localDebugMode, setLocalDebugMode] = useState<boolean>(
    Boolean(propDebugMode)
  );
  const [savingDebugMode, setSavingDebugMode] = useState(false);
  const [localLastBackupExportAt, setLocalLastBackupExportAt] = useState<
    string | null
  >(propLastBackupExportAt ?? null);
  const [inlineToast, setInlineToast] = useState<string | null>(null);
  const [externalMemoryDraft, setExternalMemoryDraft] = useState("");
  const [versionCopied, setVersionCopied] = useState(false);
  const [compliance, setCompliance] = useState<ComplianceStatusSummary | null>(
    null
  );
  const [revokingAiConsent, setRevokingAiConsent] = useState(false);
  const [revokePolicyConfirmOpen, setRevokePolicyConfirmOpen] = useState(false);
  const [revokingPolicy, setRevokingPolicy] = useState(false);
  const [revokingDesktopCapture, setRevokingDesktopCapture] = useState(false);
  const [desktopConsentModalOpen, setDesktopConsentModalOpen] = useState(false);
  const [petState, setPetState] = useState<PetStateSnapshot>(DEFAULT_PET_STATE);
  const [togglingPet, setTogglingPet] = useState(false);

  // Connection test states
  const [testingTarget, setTestingTarget] = useState<
    "deepseek" | "vision" | null
  >(null);
  const [testResults, setTestResults] = useState<{
    deepseek: EnvConnectionTestTargetResult | null;
    vision: EnvConnectionTestTargetResult | null;
  }>({
    deepseek: null,
    vision: null,
  });
  const [testRateLimitErrors, setTestRateLimitErrors] = useState<{
    deepseek: string | null;
    vision: string | null;
  }>({
    deepseek: null,
    vision: null,
  });

  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const saveToastTimerRef = useRef<number | null>(null);
  const inlineToastTimerRef = useRef<number | null>(null);
  const copyVersionTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const effectivePlatform: RuntimePlatform =
    propRuntimePlatform ?? data?.runtime?.platform ?? getClientRuntimePlatform();
  const isMobile = isMobilePlatform(effectivePlatform);
  const publicWeb = isPublicWebRuntime();
  const isDesktopTauri =
    !IS_PUBLIC_WEB_BUILD &&
    !publicWeb &&
    effectivePlatform === "desktop" &&
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window;
  const isWindowsPetShell =
    !IS_PUBLIC_WEB_BUILD && !publicWeb && isWindowsDesktopShell();

  const effectiveDebugMode =
    !IS_PUBLIC_WEB_BUILD && !publicWeb && (propDebugMode ?? localDebugMode);
  const effectiveLastBackupExportAt =
    propLastBackupExportAt !== undefined
      ? propLastBackupExportAt
      : localLastBackupExportAt;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (saveToastTimerRef.current) {
        window.clearTimeout(saveToastTimerRef.current);
      }
      if (inlineToastTimerRef.current) {
        window.clearTimeout(inlineToastTimerRef.current);
      }
      if (copyVersionTimerRef.current !== null) {
        window.clearTimeout(copyVersionTimerRef.current);
      }
    };
  }, []);

  const handleCopyVersion = useCallback(async () => {
    const text = formatVersionClipboard();
    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok && typeof document !== "undefined") {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        ok = document.execCommand("copy");
        textarea.remove();
      } catch {
        ok = false;
      }
    }
    if (!ok || !mountedRef.current) return;
    setVersionCopied(true);
    if (copyVersionTimerRef.current !== null) {
      window.clearTimeout(copyVersionTimerRef.current);
    }
    copyVersionTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setVersionCopied(false);
      }
      copyVersionTimerRef.current = null;
    }, 1800);
  }, []);

  useEffect(() => {
    if (propDebugMode !== undefined) setLocalDebugMode(propDebugMode);
  }, [propDebugMode]);

  useEffect(() => {
    if (propLastBackupExportAt !== undefined) {
      setLocalLastBackupExportAt(propLastBackupExportAt);
    }
  }, [propLastBackupExportAt]);

  useEffect(() => {
    onMobileDetailChange?.(mobileDetailOpen);
  }, [mobileDetailOpen, onMobileDetailChange]);

  useEffect(() => {
    const next = mobilePopSignal ?? 0;
    if (next > 0 && next !== prevMobilePopRef.current) {
      setMobileDetailOpen(false);
    }
    prevMobilePopRef.current = next;
  }, [mobilePopSignal]);

  const showInlineToast = useCallback((msg: string) => {
    setInlineToast(msg);
    if (inlineToastTimerRef.current) {
      window.clearTimeout(inlineToastTimerRef.current);
    }
    inlineToastTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setInlineToast(null);
    }, 2800);
  }, []);

  const fetchSettings = useCallback(
    async (options?: { signal?: AbortSignal; silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const res = await apiFetch("/api/settings/env", {
          cache: "no-store",
          signal: options?.signal,
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.error || "读取设置失败，稍后再试");
        }
        if (options?.signal?.aborted || !mountedRef.current) return;
        const payload = body as EnvSettingsResponse;
        setData(payload);
        if (!providerInitializedRef.current) {
          providerInitializedRef.current = true;
          const dsUrl = payload.values.DEEPSEEK_BASE_URL.effectiveValue;
          let presetHint: string | null = null;
          try {
            presetHint = sessionStorage.getItem("newmeet.settings.aiPresetHint");
            if (presetHint) {
              sessionStorage.removeItem("newmeet.settings.aiPresetHint");
            }
          } catch {
            presetHint = null;
          }
          if (presetHint === "custom") {
            setProviderPreset("custom");
          } else {
            const isOfficial = isOfficialDeepSeekUrl(dsUrl);
            setProviderPreset(isOfficial ? "deepseek" : "custom");
            const rawBase = payload.values.DEEPSEEK_BASE_URL.value
              .trim()
              .replace(/\/+$/, "");
            if (
              isOfficial &&
              rawBase &&
              rawBase.toLowerCase() !== DEEPSEEK_DEFAULT_URL
            ) {
              setAdvancedModelsOpen(true);
            }
          }
        }
        if (!visionDetailsInitializedRef.current) {
          visionDetailsInitializedRef.current = true;
          const hasCustomVision =
            payload.secrets.VISION_API_KEY.configured ||
            Boolean(payload.values.VISION_BASE_URL.value) ||
            Boolean(payload.values.VISION_MODEL.value);
          if (hasCustomVision) {
            setVisionDetailsOpen(true);
          }
        }
        setLoadError(null);
      } catch (err) {
        if (
          options?.signal?.aborted ||
          (err instanceof DOMException && err.name === "AbortError") ||
          !mountedRef.current
        ) {
          return;
        }
        if (!options?.silent) {
          setLoadError(
            err instanceof Error ? err.message : "读取设置失败，稍后再试"
          );
        }
      } finally {
        if (
          !options?.signal?.aborted &&
          mountedRef.current &&
          !options?.silent
        ) {
          setLoading(false);
        }
      }
    },
    []
  );

  const fetchAppSettings = useCallback(async () => {
    try {
      const res = await apiFetch("/api/settings/app", { cache: "no-store" });
      if (!res.ok) return;
      const snap = (await res.json()) as AppSettingsSnapshot;
      if (!mountedRef.current) return;
      setLocalDebugMode(Boolean(snap.debugMode));
      setLocalLastBackupExportAt(snap.lastBackupExportAt ?? null);
      if (snap.compliance) {
        setCompliance(snap.compliance);
      }
      onAppSettingsChanged?.(snap);
    } catch {
      // ignore transient error
    }
  }, [onAppSettingsChanged]);

  useEffect(() => {
    const onComplianceUpdated = (ev: Event) => {
      const custom = ev as CustomEvent<ComplianceStatusSummary>;
      if (custom.detail) {
        setCompliance(custom.detail);
      }
    };
    window.addEventListener(COMPLIANCE_UPDATED_EVENT, onComplianceUpdated);
    return () => {
      window.removeEventListener(COMPLIANCE_UPDATED_EVENT, onComplianceUpdated);
    };
  }, []);

  const formatConsentDate = (ts: number | string | null | undefined): string => {
    if (!ts) return "";
    try {
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return typeof ts === "string" ? ts.slice(0, 10) : "";
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    } catch {
      return "";
    }
  };

  // Sync Windows desktop pet state & visibility
  useEffect(() => {
    if (!isWindowsPetShell) return;
    let active = true;
    void petGetState().then((snap) => {
      if (active && snap) setPetState(snap);
    });
    let unlisten: (() => void) | null = null;
    void listenPetEvent<PetStateSnapshot>(PET_EVENTS.stateChanged, (snap) => {
      if (active && snap) setPetState(snap);
    }).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [isWindowsPetShell]);

  const handleTogglePetVisible = async (nextVisible: boolean) => {
    if (!isWindowsPetShell || togglingPet) return;
    setTogglingPet(true);
    try {
      const updated = await petSetVisible(nextVisible);
      if (!mountedRef.current) return;
      if (updated) {
        setPetState(updated);
      } else {
        setPetState((prev) => ({ ...prev, visible: nextVisible }));
      }
      showInlineToast(
        nextVisible ? "已显示桌面黑猫桌宠" : "已隐藏桌面黑猫桌宠"
      );
    } catch {
      if (mountedRef.current) {
        showInlineToast("切换桌宠显示状态失败，请稍后再试");
      }
    } finally {
      if (mountedRef.current) setTogglingPet(false);
    }
  };

  const handleRevokeDesktopCapture = async () => {
    if (revokingDesktopCapture) return;
    setRevokingDesktopCapture(true);
    try {
      const updated = await postComplianceAction({
        action: "revoke_desktop_capture",
      });
      await petRevokeDesktopCapture(false, "user_revoked");
      await petBroadcastSync("compliance_changed");
      if (!mountedRef.current) return;
      setCompliance(updated);
      showInlineToast("已撤回桌面截屏授权，下次召唤前会重新请你确认");
    } catch (err) {
      if (mountedRef.current) {
        showInlineToast(
          err instanceof Error ? err.message : "撤回授权失败，稍后再试"
        );
      }
    } finally {
      if (mountedRef.current) setRevokingDesktopCapture(false);
    }
  };

  const formatOriginHost = (origin: string): string => {
    try {
      return new URL(origin).host;
    } catch {
      return origin.replace(/^https?:\/\//i, "");
    }
  };

  const handleRevokeAiConsent = async () => {
    if (revokingAiConsent) return;
    setRevokingAiConsent(true);
    try {
      const updated = await postComplianceAction({ action: "revoke_ai_consent" });
      if (isWindowsPetShell) {
        await petBroadcastSync("compliance_changed");
      }
      if (!mountedRef.current) return;
      setCompliance(updated);
      showInlineToast("已撤回 AI 发送授权，下次使用 AI 前会重新请你确认");
    } catch (err) {
      if (mountedRef.current) {
        showInlineToast(
          err instanceof Error ? err.message : "撤回授权失败，稍后再试"
        );
      }
    } finally {
      if (mountedRef.current) setRevokingAiConsent(false);
    }
  };

  const handleConfirmRevokePolicy = async () => {
    if (revokingPolicy) return;
    setRevokingPolicy(true);
    try {
      const updated = await postComplianceAction({
        action: "revoke_privacy_policy",
      });
      if (isWindowsPetShell) {
        await petRevokeDesktopCapture(true, "privacy_policy_revoked");
        await petBroadcastSync("compliance_changed");
      }
      if (!mountedRef.current) return;
      setCompliance(updated);
      setRevokePolicyConfirmOpen(false);
      showInlineToast("已撤回隐私政策同意，当前已切换为仅离线浏览模式");
    } catch (err) {
      if (mountedRef.current) {
        showInlineToast(
          err instanceof Error ? err.message : "操作失败，稍后再试"
        );
      }
    } finally {
      if (mountedRef.current) setRevokingPolicy(false);
    }
  };

  const handleOpenPrivacyConfirm = async () => {
    try {
      const status = compliance ?? (await fetchComplianceStatus());
      await requestPrivacyPolicySingleFlight({
        code: "privacy_policy_required",
        error: "请先阅读并同意隐私政策后再继续。",
        requiredVersion: status.requiredVersions.privacyPolicy,
      });
    } catch {
      showInlineToast("打开确认框失败，稍后再试");
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void fetchSettings({ signal: controller.signal });
    void fetchAppSettings();
    return () => controller.abort();
  }, [fetchSettings, fetchAppSettings]);

  // Dirty tracking
  const dirtyStats = useMemo(() => {
    let count = 0;
    const dirtyPlainKeys = new Set<EnvPlainKey>();

    if (secretDrafts.DEEPSEEK_API_KEY.mode !== "keep") count += 1;
    if (secretDrafts.VISION_API_KEY.mode !== "keep") count += 1;

    for (const [k, v] of Object.entries(plainDrafts) as Array<
      [EnvPlainKey, string | null | undefined]
    >) {
      if (v !== undefined) {
        count += 1;
        dirtyPlainKeys.add(k);
      }
    }

    const aiKeys: EnvPlainKey[] = [
      "DEEPSEEK_BASE_URL",
      "DEEPSEEK_CHAT_MODEL",
      "DEEPSEEK_REASONER_MODEL",
      "DEEPSEEK_VISION_MODEL",
    ];
    const visionKeys: EnvPlainKey[] = ["VISION_BASE_URL", "VISION_MODEL"];

    const deepseekDirty =
      secretDrafts.DEEPSEEK_API_KEY.mode !== "keep" ||
      aiKeys.some((k) => dirtyPlainKeys.has(k));

    const visionOwnDirty =
      secretDrafts.VISION_API_KEY.mode !== "keep" ||
      visionKeys.some((k) => dirtyPlainKeys.has(k));

    const dbPathDirty = !IS_PUBLIC_WEB_BUILD && dirtyPlainKeys.has("DATABASE_PATH");

    const sectionDirtyCounts: Record<SettingsSectionId, number> = {
      ai:
        (secretDrafts.DEEPSEEK_API_KEY.mode !== "keep" ? 1 : 0) +
        (secretDrafts.VISION_API_KEY.mode !== "keep" ? 1 : 0) +
        SECTION_PLAIN_KEYS.ai.filter((k) => dirtyPlainKeys.has(k)).length,
      collector: SECTION_PLAIN_KEYS.collector.filter((k) =>
        dirtyPlainKeys.has(k)
      ).length,
      data: 0,
      advanced: SECTION_PLAIN_KEYS.advanced.filter((k) =>
        dirtyPlainKeys.has(k)
      ).length,
    };

    return {
      count,
      dirty: count > 0,
      dirtyPlainKeys,
      deepseekDirty,
      visionOwnDirty,
      dbPathDirty,
      sectionDirtyCounts,
    };
  }, [secretDrafts, plainDrafts]);

  useEffect(() => {
    onDirtyChange?.(dirtyStats.dirty);
  }, [dirtyStats.dirty, onDirtyChange]);

  // Warn before reload/close when there are unsaved changes
  useEffect(() => {
    if (!dirtyStats.dirty || !data?.editable) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirtyStats.dirty, data?.editable]);

  // Cross-field origin change warnings
  const originWarnings = useMemo(() => {
    if (!data) {
      return { deepseek: false, vision: false };
    }
    const currentDsBase = data.values.DEEPSEEK_BASE_URL.effectiveValue;
    const nextDsBase = getEffectiveDraftPlainValue(
      "DEEPSEEK_BASE_URL",
      data,
      plainDrafts
    );
    const deepseek =
      !isSameOrigin(currentDsBase, nextDsBase) &&
      data.secrets.DEEPSEEK_API_KEY.configured &&
      secretDrafts.DEEPSEEK_API_KEY.mode === "keep";

    const currentVisionBase =
      data.values.VISION_BASE_URL.value || currentDsBase;
    const nextVisionBaseRaw = plainDrafts.VISION_BASE_URL;
    const nextVisionBase =
      nextVisionBaseRaw === null
        ? nextDsBase
        : nextVisionBaseRaw !== undefined
          ? nextVisionBaseRaw.trim() || nextDsBase
          : data.values.VISION_BASE_URL.value || nextDsBase;
    const vision =
      !isSameOrigin(currentVisionBase, nextVisionBase) &&
      data.secrets.VISION_API_KEY.configured &&
      secretDrafts.VISION_API_KEY.mode === "keep";

    return { deepseek, vision };
  }, [data, plainDrafts, secretDrafts]);

  const visionAffectedByDeepseekDirty = useMemo(() => {
    if (!data) return false;
    if (
      !data.secrets.VISION_API_KEY.configured &&
      isSameOrigin(data.aiStatus.visionBaseUrl, data.aiStatus.deepseekBaseUrl)
    ) {
      return dirtyStats.deepseekDirty;
    }
    const inheritsBaseUrl =
      !data.values.VISION_BASE_URL.value &&
      dirtyStats.dirtyPlainKeys.has("DEEPSEEK_BASE_URL");
    const inheritsModel =
      !data.values.VISION_MODEL.value &&
      dirtyStats.dirtyPlainKeys.has("DEEPSEEK_VISION_MODEL");
    return inheritsBaseUrl || inheritsModel;
  }, [data, dirtyStats]);

  const hasOriginWarning = originWarnings.deepseek || originWarnings.vision;

  useEffect(() => {
    if (originWarnings.vision) {
      setVisionDetailsOpen(true);
    }
  }, [originWarnings.vision]);

  useEffect(() => {
    if (focusKeyRequest.nonce > 0 && focusKeyRequest.key === "VISION_API_KEY") {
      setVisionDetailsOpen(true);
    }
  }, [focusKeyRequest]);

  const runConnectionTest = useCallback(
    async (target: "deepseek" | "vision") => {
      setTestingTarget(target);
      setTestRateLimitErrors((prev) => ({ ...prev, [target]: null }));
      try {
        const res = await apiFetch("/api/settings/env/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target }),
        });
        if (res.status === 428) {
          return;
        }
        const body = await res.json().catch(() => ({}));
        if (!mountedRef.current) return;
        if (res.status === 429) {
          setTestRateLimitErrors((prev) => ({
            ...prev,
            [target]: "点得太快了，稍后再试",
          }));
          return;
        }
        if (!res.ok) {
          setTestRateLimitErrors((prev) => ({
            ...prev,
            [target]: "连不上服务，检查网络后再试",
          }));
          return;
        }
        const typed = body as EnvConnectionTestResponse;
        setTestResults((prev) => ({
          ...prev,
          [target]: typed[target] ?? null,
        }));
      } catch {
        if (!mountedRef.current) return;
        setTestRateLimitErrors((prev) => ({
          ...prev,
          [target]: "连不上服务，检查网络后再试",
        }));
      } finally {
        if (mountedRef.current) {
          setTestingTarget((curr) => (curr === target ? null : curr));
        }
      }
    },
    []
  );

  const jumpToSection = useCallback((rawSection: string) => {
    const normalized = normalizeSettingsSectionId(rawSection);
    setActiveSection(normalized);
    setMobileDetailOpen(true);
    window.setTimeout(() => {
      contentScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
    }, 10);
  }, []);

  // Deep-link focus handling
  useEffect(() => {
    if (!focusSection || !data) return;
    const normalized = normalizeSettingsSectionId(focusSection);
    jumpToSection(normalized);

    if (
      normalized === "ai" &&
      !data.secrets.DEEPSEEK_API_KEY.configured &&
      data.editable
    ) {
      setAutoFocusDeepseekKey(true);
    }

    onFocusHandled?.();
  }, [focusSection, data, onFocusHandled, jumpToSection]);

  useEffect(() => {
    if (!autoFocusDeepseekKey) return;
    const t = window.setTimeout(() => setAutoFocusDeepseekKey(false), 300);
    return () => window.clearTimeout(t);
  }, [autoFocusDeepseekKey]);

  const clearPublicApiKeys = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const response = await apiFetch("/api/settings/env", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secrets: { DEEPSEEK_API_KEY: { mode: "clear" }, VISION_API_KEY: { mode: "clear" } },
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "清除 API Key 失败");
      setData(body);
      setSecretDrafts(INITIAL_SECRET_DRAFTS);
      setResetNonce((value) => value + 1);
      setTestResults({ deepseek: null, vision: null });
      setTestRateLimitErrors({ deepseek: null, vision: null });
      setEnvSaveVersion((value) => value + 1);
      showInlineToast("已清除浏览器保存的 API Key");
      await onSaved();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "清除 API Key 失败");
    } finally {
      setSaving(false);
    }
  };

  const handleSave = useCallback(async () => {
    if (!data || !data.editable || !dirtyStats.dirty || saving) return;

    setSaving(true);
    setSaveError(null);
    setSaveToastText(null);

    const prevDsConfigured = data.secrets.DEEPSEEK_API_KEY.configured;
    const deepseekKeyChanged = secretDrafts.DEEPSEEK_API_KEY.mode === "set";

    const payload: EnvSettingsUpdatePayload = {};
    const secretsPayload: Partial<Record<EnvSecretKey, EnvSecretFieldUpdate>> =
      {};
    if (secretDrafts.DEEPSEEK_API_KEY.mode !== "keep") {
      secretsPayload.DEEPSEEK_API_KEY = secretDrafts.DEEPSEEK_API_KEY;
    }
    if (secretDrafts.VISION_API_KEY.mode !== "keep") {
      secretsPayload.VISION_API_KEY = secretDrafts.VISION_API_KEY;
    }
    if (Object.keys(secretsPayload).length > 0) {
      payload.secrets = secretsPayload;
    }

    const valuesPayload: Partial<Record<EnvPlainKey, string | null>> = {};
    for (const [key, val] of Object.entries(plainDrafts) as Array<
      [EnvPlainKey, string | null | undefined]
    >) {
      if (val !== undefined) {
        valuesPayload[key] = val;
      }
    }
    if (
      valuesPayload.DEEPSEEK_CHAT_MODEL !== undefined &&
      valuesPayload.DEEPSEEK_REASONER_MODEL === undefined &&
      data.values.DEEPSEEK_REASONER_MODEL.value !== ""
    ) {
      valuesPayload.DEEPSEEK_REASONER_MODEL = null;
    }
    if (Object.keys(valuesPayload).length > 0) {
      payload.values = valuesPayload;
    }

    try {
      const res = await apiFetch("/api/settings/env", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = typeof body.code === "string" ? body.code : "";
        if (code === "api_key_required_on_base_url_change") {
          const msg = String(body.error || "");
          const isVision = msg.includes("VISION_BASE_URL") || msg.includes("看图");
          const targetSecretKey: EnvSecretKey = isVision
            ? "VISION_API_KEY"
            : "DEEPSEEK_API_KEY";
          setActiveSection("ai");
          setMobileDetailOpen(true);
          setFocusKeyRequest((prev) => ({
            key: targetSecretKey,
            nonce: prev.nonce + 1,
          }));
          setSaveError("修改服务地址后，请重新填写或清除对应的 API Key");
        } else {
          setSaveError(body.error || "保存失败，稍后再试");
        }
        return;
      }

      const updated = body as EnvSettingsResponse;
      if (!mountedRef.current) return;

      setData(updated);
      setSecretDrafts(INITIAL_SECRET_DRAFTS);
      setPlainDrafts({});
      setResetNonce((n) => n + 1);
      setTestResults({ deepseek: null, vision: null });
      setTestRateLimitErrors({ deepseek: null, vision: null });

      const toastMsg = updated.requiresRestart
        ? "已保存，重新打开应用后生效"
        : "已保存，立即生效";
      setSaveToastText(toastMsg);
      setEnvSaveVersion((v) => v + 1);
      if (saveToastTimerRef.current) {
        window.clearTimeout(saveToastTimerRef.current);
      }
      saveToastTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setSaveToastText(null);
        }
      }, 2800);

      await onSaved();

      if (
        updated.secrets.DEEPSEEK_API_KEY.configured &&
        (!prevDsConfigured || deepseekKeyChanged)
      ) {
        void runConnectionTest("deepseek");
      }
    } catch {
      if (mountedRef.current) {
        setSaveError("保存失败，检查网络后再试");
      }
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }, [
    data,
    dirtyStats.dirty,
    saving,
    secretDrafts,
    plainDrafts,
    onSaved,
    runConnectionTest,
  ]);

  // Ctrl/Cmd + S shortcut
  useEffect(() => {
    if (!data?.editable) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirtyStats.dirty && !saving) {
          void handleSave();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [data?.editable, dirtyStats.dirty, saving, handleSave]);

  const handleDiscard = () => {
    setSecretDrafts(INITIAL_SECRET_DRAFTS);
    setPlainDrafts({});
    if (data) {
      setProviderPreset(
        isOfficialDeepSeekUrl(data.values.DEEPSEEK_BASE_URL.effectiveValue)
          ? "deepseek"
          : "custom"
      );
    }
    setSaveError(null);
    setResetNonce((n) => n + 1);
  };

  const handleSetPlainDraft = (
    key: EnvPlainKey,
    next: string | null | undefined
  ) => {
    setPlainDrafts((prev) => {
      const copy = { ...prev };
      if (next === undefined) {
        delete copy[key];
      } else {
        copy[key] = next;
      }
      return copy;
    });
  };

  const handleProviderPresetChange = (next: AiProviderPreset) => {
    setProviderPreset(next);
    if (!data) return;
    if (next === "deepseek") {
      const current = data.values.DEEPSEEK_BASE_URL.effectiveValue;
      if (isOfficialDeepSeekUrl(current)) {
        handleSetPlainDraft("DEEPSEEK_BASE_URL", undefined);
      } else {
        handleSetPlainDraft("DEEPSEEK_BASE_URL", null);
      }
      if (data.values.DEEPSEEK_REASONER_MODEL.value !== "") {
        handleSetPlainDraft("DEEPSEEK_REASONER_MODEL", null);
      }
    }
  };

  const handleToggleDebugMode = async (next: boolean) => {
    const prev = effectiveDebugMode;
    setLocalDebugMode(next);
    setSavingDebugMode(true);
    try {
      const res = await apiFetch("/api/settings/app", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ debugMode: next }),
      });
      if (!res.ok) {
        throw new Error("save_failed");
      }
      const updated = (await res.json()) as AppSettingsSnapshot;
      if (!mountedRef.current) return;
      setLocalDebugMode(Boolean(updated.debugMode));
      onAppSettingsChanged?.(updated);
      window.dispatchEvent(new Event(APP_SETTINGS_UPDATED_EVENT));
      showInlineToast(next ? "已开启调试模式" : "已关闭调试模式");
    } catch {
      if (mountedRef.current) {
        setLocalDebugMode(prev);
        showInlineToast("保存失败，稍后再试");
      }
    } finally {
      if (mountedRef.current) {
        setSavingDebugMode(false);
      }
    }
  };

  const handleRefreshBrowser = async () => {
    setRefreshingBrowser(true);
    setBrowserCloseError(null);
    try {
      await fetchSettings({ silent: true });
    } finally {
      if (mountedRef.current) {
        setRefreshingBrowser(false);
      }
    }
  };

  const handleCloseBrowser = async () => {
    setClosingBrowser(true);
    setBrowserCloseError(null);
    try {
      const res = await apiFetch("/api/social-collect/browser/close", {
        method: "POST",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBrowserCloseError(body.error || "没能关闭浏览器，稍后再试");
        return;
      }
      await fetchSettings({ silent: true });
    } catch {
      if (mountedRef.current) {
        setBrowserCloseError("没能关闭浏览器，稍后再试");
      }
    } finally {
      if (mountedRef.current) {
        setClosingBrowser(false);
      }
    }
  };

  const invokeDesktop = async (cmd: string) => {
    if (IS_PUBLIC_WEB_BUILD || !isDesktopTauri) return false;
    const tauriInternals = (
      window as Window & {
        __TAURI_INTERNALS__?: {
          invoke?: (c: string, args?: Record<string, unknown>) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    if (typeof tauriInternals?.invoke === "function") {
      await tauriInternals.invoke(cmd);
      return true;
    }
    return false;
  };

  const handleOpenDataFolder = async () => {
    if (IS_PUBLIC_WEB_BUILD || !isDesktopTauri || !data?.dataRootDir) return;
    try {
      await invokeDesktop("desktop_open_data_dir");
    } catch {
      showInlineToast("未能打开文件夹");
    }
  };

  const handleRestartDesktopApp = async () => {
    if (IS_PUBLIC_WEB_BUILD) return;
    try {
      await invokeDesktop("desktop_restart_app");
    } catch {
      showInlineToast("未能重启应用，请手动关闭后重开");
    }
  };

  const navItems: Array<{
    id: SettingsSectionId;
    label: string;
    Icon: LucideIcon;
    tone: IconTileTone;
    statusText: string;
    compactStatus: string;
    pillTone: "success" | "warning" | "neutral";
    warning?: boolean;
  }> = data
    ? [
        {
          id: "ai",
          label: "AI 连接",
          Icon: Sparkles,
          tone: "accent",
          statusText: data.secrets.DEEPSEEK_API_KEY.configured
            ? isOfficialDeepSeekUrl(data.values.DEEPSEEK_BASE_URL.effectiveValue)
              ? "已连接 · DeepSeek"
              : "已连接 · 自定义服务"
            : "未填写 API Key",
          compactStatus: data.secrets.DEEPSEEK_API_KEY.configured
            ? isOfficialDeepSeekUrl(data.values.DEEPSEEK_BASE_URL.effectiveValue)
              ? "DeepSeek"
              : "自定义"
            : "未填写",
          pillTone: data.secrets.DEEPSEEK_API_KEY.configured
            ? "success"
            : "warning",
          warning: !data.secrets.DEEPSEEK_API_KEY.configured,
        },
        {
          id: "collector",
          label: "读 TA 主页",
          Icon: Globe,
          tone: "success",
          statusText: publicWeb ? "支持截图和文字" : isMobile
            ? "内置浏览组件"
            : data.browserStatus.available
              ? `已找到 ${data.browserStatus.browserName || "浏览器"}`
              : "没找到 Chrome 或 Edge",
          compactStatus: publicWeb ? "截图和文字" : isMobile
            ? "内置组件"
            : data.browserStatus.available
              ? data.browserStatus.browserName || "已就绪"
              : "未检测到",
          pillTone:
            publicWeb ? "neutral" : isMobile || data.browserStatus.available ? "success" : "warning",
          warning: !publicWeb && !isMobile && !data.browserStatus.available,
        },
        {
          id: "data",
          label: "数据与备份",
          Icon: ArchiveRestore,
          tone: "info",
          statusText: effectiveLastBackupExportAt
            ? `上次导出 ${effectiveLastBackupExportAt.slice(0, 10)}`
            : "离线备份",
          compactStatus: effectiveLastBackupExportAt
            ? `上次 ${effectiveLastBackupExportAt.slice(0, 10)}`
            : "离线备份",
          pillTone: "neutral",
        },
        {
          id: "advanced",
          label: "存储与更多",
          Icon: FolderOpen,
          tone: "sand",
          statusText: effectiveDebugMode
            ? `调试模式 · ${formatVersionCompact()}`
            : formatVersionCompact(),
          compactStatus: effectiveDebugMode
            ? "调试模式"
            : formatVersionCompact(),
          pillTone: effectiveDebugMode ? "warning" : "neutral",
        },
      ]
    : [];

  const activeNavMeta = navItems.find((n) => n.id === activeSection) ?? navItems[0];
  const aiNav = navItems.find((n) => n.id === "ai");
  const collectorNav = navItems.find((n) => n.id === "collector");
  const dataNav = navItems.find((n) => n.id === "data");
  const advancedNav = navItems.find((n) => n.id === "advanced");

  const renderDesktopSectionHeader = (item: (typeof navItems)[number] | undefined) => {
    if (!item) return null;
    const pillClass =
      item.pillTone === "success"
        ? "border-success-border bg-success-bg text-success-fg"
        : item.pillTone === "warning"
          ? "border-warning-border bg-warning-bg text-warning-fg"
          : "border-line bg-elevated text-fg-muted";
    const dotClass =
      item.pillTone === "success"
        ? "bg-success-fg"
        : item.pillTone === "warning"
          ? "bg-warning-fg"
          : "";
    return (
      <div className="hidden items-center justify-between gap-3 md:flex">
        <div className="flex min-w-0 items-center gap-2.5">
          <IconTile icon={item.Icon} tone={item.tone} />
          <h2 className="truncate text-[15px] font-semibold text-fg">
            {item.label}
          </h2>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums",
            pillClass
          )}
        >
          {dotClass && (
            <span
              className={cn("size-1.5 shrink-0 rounded-full", dotClass)}
              aria-hidden="true"
            />
          )}
          <span>{item.statusText}</span>
        </span>
      </div>
    );
  };

  const renderVersionButton = (compact = false) => (
    <button
      type="button"
      onClick={() => void handleCopyVersion()}
      aria-label={
        versionCopied
          ? "已复制版本信息"
          : APP_BUILD
            ? `SeeCue 版本 ${APP_VERSION}，第 ${APP_BUILD} 次构建，点击复制版本信息`
            : `SeeCue 版本 ${APP_VERSION}，点击复制版本信息`
      }
      title={versionCopied ? "已复制版本信息" : "点击复制版本信息"}
      className={cn(
        "group inline-flex items-center gap-1.5 rounded-md px-2 py-1 tabular-nums transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
        compact ? "text-[10.5px]" : "text-[11px]"
      )}
    >
      {versionCopied ? (
        <>
          <Check
            className="size-3 shrink-0 text-success-fg"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="text-success-fg">已复制</span>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-1">
            <span className="text-fg-subtle">SeeCue</span>
            <span className="font-medium text-fg-muted">v{APP_VERSION}</span>
            {!compact && APP_BUILD && (
              <>
                <span className="text-fg-subtle/60" aria-hidden="true">
                  ·
                </span>
                <span className="text-fg-subtle">Build {APP_BUILD}</span>
              </>
            )}
          </span>
          <Copy
            className="size-2.5 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </>
      )}
    </button>
  );

  const desktopTopBar = (
    <header className="hidden h-12 shrink-0 items-center justify-between gap-3 border-b border-line bg-canvas px-6 md:flex">
      <div className="flex min-w-0 items-center gap-2">
        {onBack && (
          <Button
            variant="ghost"
            size="sm"
            icon={ArrowLeft}
            onClick={onBack}
            className="-ml-1.5"
          >
            返回
          </Button>
        )}
        <h1 className="truncate text-sm font-semibold text-fg">设置</h1>
      </div>
      <span className="text-[11px] text-fg-subtle">所有数据只保存在这台设备上</span>
    </header>
  );

  const mobileTopBar = (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line bg-canvas px-3.5 md:hidden">
      {mobileDetailOpen ? (
        <button
          type="button"
          onClick={() => setMobileDetailOpen(false)}
          className="-ml-1.5 inline-flex min-h-10 items-center gap-1 rounded-lg px-1.5 text-[13px] font-medium text-fg transition-colors hover:bg-hover"
        >
          <ChevronLeft className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">{activeNavMeta?.label || "设置"}</span>
        </button>
      ) : (
        <h1 className="truncate text-sm font-semibold text-fg">设置</h1>
      )}
      {!mobileDetailOpen && (
        <span className="text-[11px] text-fg-subtle">{publicWeb ? "仅存此浏览器" : "仅存本机"}</span>
      )}
    </header>
  );

  if (loading && !data) {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
        {desktopTopBar}
        {mobileTopBar}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="hidden w-52 shrink-0 space-y-1.5 border-r border-line bg-surface/60 p-2.5 md:block">
            <div className="mb-2 h-11 rounded-lg bg-hover-subtle motion-safe:animate-pulse" />
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-9 rounded-lg bg-hover-subtle motion-safe:animate-pulse"
              />
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4 md:px-7 md:py-5">
            <div className="max-w-2xl space-y-3.5">
              <div className="h-14 rounded-xl border border-line bg-elevated motion-safe:animate-pulse" />
              <div className="h-28 rounded-xl border border-line bg-elevated motion-safe:animate-pulse" />
              <div className="h-28 rounded-xl border border-line bg-elevated motion-safe:animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
        {desktopTopBar}
        {mobileTopBar}
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <div className={cn(CARD_CLASS, "flex w-full max-w-md flex-col items-center gap-3 px-6 py-8 text-center")}>
            <AlertCircle className="size-5 text-danger-fg" strokeWidth={1.75} />
            <div className="text-[13px] font-medium text-fg">{loadError}</div>
            <Button
              variant="subtle"
              size="sm"
              icon={RefreshCw}
              onClick={() => void fetchSettings()}
            >
              重试
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const readOnly = !data.editable;
  const dsConfigured = data.secrets.DEEPSEEK_API_KEY.configured;
  const dsIsOfficial = isOfficialDeepSeekUrl(
    data.values.DEEPSEEK_BASE_URL.effectiveValue
  );
  const identitySummary = `${dsConfigured
    ? dsIsOfficial ? "DeepSeek 已连接" : "自定义服务"
    : "尚未填写 API Key"} · ${publicWeb ? "仅存此浏览器" : "仅存本机"}`;
  const storageUsage = data.storage?.usageBytes;
  const storageQuota = data.storage?.quotaBytes;
  const formatStorage = (bytes: number | undefined) =>
    bytes === undefined ? "暂不可用" : `${(bytes / (1024 * 1024)).toLocaleString("zh-CN", {
      maximumFractionDigits: 1,
    })} MB`;
  const hasCustomVisionOverride =
    data.secrets.VISION_API_KEY.configured ||
    Boolean(data.values.VISION_BASE_URL.value) ||
    Boolean(data.values.VISION_MODEL.value);
  const effectiveDraftVisionModel = (() => {
    const visionModelDraft = plainDrafts.VISION_MODEL;
    const nextVisionModel =
      visionModelDraft === null
        ? ""
        : visionModelDraft !== undefined
          ? visionModelDraft.trim()
          : data.values.VISION_MODEL.value;
    if (nextVisionModel) return nextVisionModel;
    const dsVisionDraft = plainDrafts.DEEPSEEK_VISION_MODEL;
    const nextDsVisionModel =
      dsVisionDraft === null
        ? ""
        : dsVisionDraft !== undefined
          ? dsVisionDraft.trim()
          : data.values.DEEPSEEK_VISION_MODEL.value;
    if (nextDsVisionModel) return nextDsVisionModel;
    return getEffectiveDraftPlainValue("DEEPSEEK_CHAT_MODEL", data, plainDrafts);
  })();
  const showSaveBar =
    data.editable &&
    (dirtyStats.dirty ||
      (activeSection !== "data" &&
        (Boolean(saveToastText) || Boolean(saveError))));

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      {desktopTopBar}
      {mobileTopBar}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Left Nav */}
        <nav
          aria-label="设置分区"
          className="hidden w-52 shrink-0 flex-col border-r border-line bg-surface/60 p-2.5 md:flex"
        >
          {/* Compact SeeCue identity header */}
          <div className="mb-2 border-b border-line pb-2.5">
            {onOpenAbout ? (
              <button
                type="button"
                onClick={() => onOpenAbout("about")}
                className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface">
                  <SeeCueCatHead mood="observe" size={20} minimal />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold leading-tight text-fg">
                      SeeCue
                    </span>
                    <span className="rounded-full border border-accent-border bg-accent-soft px-1.5 py-0.5 text-[9.5px] font-medium leading-none tabular-nums text-accent-fg">
                      v{APP_VERSION}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[10.5px] text-fg-subtle">
                    关于与隐私
                  </span>
                </span>
              </button>
            ) : (
              <div className="flex items-center gap-2 px-1.5 py-1.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface">
                  <SeeCueCatHead mood="observe" size={20} minimal />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold leading-tight text-fg">
                      SeeCue
                    </span>
                    <span className="rounded-full border border-accent-border bg-accent-soft px-1.5 py-0.5 text-[9.5px] font-medium leading-none tabular-nums text-accent-fg">
                      v{APP_VERSION}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[10.5px] text-fg-subtle">
                    {publicWeb ? "仅保存在此浏览器" : "仅保存在本机"}
                  </span>
                </span>
              </div>
            )}
          </div>

          <div className="space-y-1">
            {navItems.map(({ id, label, Icon, tone, warning }) => {
              const active = activeSection === id;
              const dirtyCount = dirtyStats.sectionDirtyCounts[id];
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setActiveSection(id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                    active
                      ? "bg-elevated font-medium text-fg shadow-[inset_0_0_0_1px_var(--nm-line)]"
                      : "text-fg-muted hover:bg-hover-subtle hover:text-fg"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <IconTile icon={Icon} tone={tone} />
                    <span className="truncate">{label}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {dirtyCount > 0 ? (
                      <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium leading-none tabular-nums text-accent-fg">
                        {dirtyCount}
                      </span>
                    ) : warning ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-warning-fg"
                        aria-hidden="true"
                      />
                    ) : id === "ai" && dsConfigured ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-success-fg"
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-auto space-y-1 border-t border-line px-1 pt-2">
            {(onOpenGuide || onReplayTour) && (
              <div className="flex items-center justify-between gap-2 px-1 py-0.5 text-[11px]">
                {onOpenGuide ? (
                  <button
                    type="button"
                    onClick={onOpenGuide}
                    className="text-fg-subtle transition-colors hover:text-fg"
                  >
                    使用文档
                  </button>
                ) : (
                  <span />
                )}
                {onReplayTour && (
                  <button
                    type="button"
                    onClick={onReplayTour}
                    className="text-accent-fg transition-opacity hover:opacity-80"
                  >
                    重看引导
                  </button>
                )}
              </div>
            )}
            <div className="-ml-1">{renderVersionButton(true)}</div>
          </div>
        </nav>

        {/* Mobile Settings Root List (Plan B · 暖韵轻卡) */}
        {!mobileDetailOpen && (
          <div className="min-h-0 flex-1 overflow-y-auto bg-canvas px-3.5 pt-3 pb-[calc(1rem+var(--nm-native-bottom-inset))] md:hidden">
            <div className="space-y-3">
              {/* 1. Identity Card */}
              {onOpenAbout ? (
                <button
                  type="button"
                  onClick={() => onOpenAbout("about")}
                  className={cn(
                    CARD_CLASS,
                    "flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-hover-subtle active:bg-hover"
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface">
                    <SeeCueCatHead mood="observe" size={25} minimal />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13.5px] font-semibold leading-tight text-fg">
                        SeeCue
                      </span>
                      <span className="rounded-full border border-accent-border bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium leading-none tabular-nums text-accent-fg">
                        v{APP_VERSION}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-fg-subtle">
                      {identitySummary}
                    </div>
                  </div>
                  <ChevronRight
                    className="size-3.5 shrink-0 text-fg-subtle/70"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              ) : (
                <div className={cn(CARD_CLASS, "flex items-center gap-2.5 px-3 py-2.5")}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface">
                    <SeeCueCatHead mood="observe" size={25} minimal />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13.5px] font-semibold leading-tight text-fg">
                        SeeCue
                      </span>
                      <span className="rounded-full border border-accent-border bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium leading-none tabular-nums text-accent-fg">
                        v{APP_VERSION}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-fg-subtle">
                      {identitySummary}
                    </div>
                  </div>
                </div>
              )}

              {/* 2. Highlighted standalone Data & Backup card */}
              {dataNav && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection("data");
                    setMobileDetailOpen(true);
                  }}
                  className={cn(
                    CARD_CLASS,
                    "flex min-h-11 w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-hover-subtle active:bg-hover"
                  )}
                >
                  <IconTile icon={ArchiveRestore} tone="info" />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">
                    {dataNav.label}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                    {dataNav.compactStatus}
                  </span>
                  <ChevronRight
                    className="size-3.5 shrink-0 text-fg-subtle/70"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              )}

              {/* 3. Core Features Group */}
              <div className="space-y-1.5">
                <div className={SECTION_LABEL_CLASS}>核心功能</div>
                <div className={cn(CARD_CLASS, "divide-y divide-line overflow-hidden")}>
                  {[aiNav, collectorNav, advancedNav].map((item) => {
                    if (!item) return null;
                    const dirtyCount = dirtyStats.sectionDirtyCounts[item.id];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveSection(item.id);
                          setMobileDetailOpen(true);
                        }}
                        className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-hover-subtle active:bg-hover"
                      >
                        <IconTile icon={item.Icon} tone={item.tone} />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">
                          {item.label}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {item.id === "ai" ? (
                            <span
                              className={cn(
                                "size-1.5 shrink-0 rounded-full",
                                dsConfigured ? "bg-success-fg" : "bg-warning-fg"
                              )}
                              aria-hidden="true"
                            />
                          ) : item.warning ? (
                            <span
                              className="size-1.5 shrink-0 rounded-full bg-warning-fg"
                              aria-hidden="true"
                            />
                          ) : null}
                          <span className="text-[11px] tabular-nums text-fg-subtle">
                            {item.compactStatus}
                          </span>
                          {dirtyCount > 0 && (
                            <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium leading-none tabular-nums text-accent-fg">
                              {dirtyCount}
                            </span>
                          )}
                          <ChevronRight
                            className="size-3.5 shrink-0 text-fg-subtle/70"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Appearance & Help Group */}
              <div className="space-y-1.5">
                <div className={SECTION_LABEL_CLASS}>外观与帮助</div>
                <div className={cn(CARD_CLASS, "divide-y divide-line overflow-hidden")}>
                  <div className="flex min-h-11 items-center justify-between gap-2 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <IconTile icon={SunMoon} tone="warning" />
                      <span className="truncate text-[13px] font-medium text-fg">
                        外观主题
                      </span>
                    </span>
                    <SegmentedControl<ThemeMode>
                      ariaLabel="外观主题"
                      size="sm"
                      value={themeMode}
                      onChange={setTheme}
                      items={MOBILE_THEME_ITEMS}
                      className="shrink-0"
                    />
                  </div>
                  {onOpenGuide && (
                    <button
                      type="button"
                      onClick={onOpenGuide}
                      className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-hover-subtle active:bg-hover"
                    >
                      <IconTile icon={BookOpen} tone="info" />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">
                        使用文档
                      </span>
                      <ChevronRight
                        className="size-3.5 shrink-0 text-fg-subtle/70"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                  {onReplayTour && (
                    <button
                      type="button"
                      onClick={onReplayTour}
                      className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-hover-subtle active:bg-hover"
                    >
                      <IconTile icon={Compass} tone="accent" />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">
                        重看新手引导
                      </span>
                      <ChevronRight
                        className="size-3.5 shrink-0 text-fg-subtle/70"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </div>
              </div>

              {/* 5. Footer version button */}
              <div className="flex justify-center pt-1">
                {renderVersionButton(true)}
              </div>
            </div>
          </div>
        )}

        {/* Right / Detail Content Area */}
        <div
          ref={contentScrollRef}
          className={cn(
            "min-h-0 flex-1 overflow-y-auto px-3.5 py-4 md:block md:px-7 md:py-5",
            mobileDetailOpen ? "block" : "hidden",
            mobileDetailOpen &&
              !showSaveBar &&
              "max-md:pb-[calc(1.25rem+max(env(safe-area-inset-bottom),var(--nm-native-bottom-inset)))]"
          )}
        >
          <div className="max-w-2xl space-y-4 md:space-y-5">
            {/* Inline feedback / restart notice */}
            {inlineToast && (
              <div
                role="status"
                aria-live="polite"
                className={cn(CARD_CLASS, "flex items-center gap-2 px-3 py-2 text-[11px] text-fg-secondary")}
              >
                <CheckCircle2 className="size-3.5 shrink-0 text-success-fg" strokeWidth={1.75} aria-hidden="true" />
                <span>{inlineToast}</span>
              </div>
            )}

            {!IS_PUBLIC_WEB_BUILD && !publicWeb && data.requiresRestart && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-bg px-3.5 py-2.5 text-[11px] text-warning-fg">
                <span className="flex items-center gap-2">
                  <span className="size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                  <span>部分修改会在重新打开应用后生效</span>
                </span>
                {isDesktopTauri && (
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => void handleRestartDesktopApp()}
                  >
                    立即重新打开
                  </Button>
                )}
              </div>
            )}

            {!IS_PUBLIC_WEB_BUILD && !publicWeb && data.requiresBrowserRestart && !isMobile && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-bg px-3.5 py-2.5 text-[11px] text-warning-fg">
                <span className="flex items-center gap-2">
                  <span className="size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                  <span>浏览器设置已更新，关闭重开后生效</span>
                </span>
                <Button
                  variant="subtle"
                  size="sm"
                  loading={closingBrowser}
                  onClick={() => void handleCloseBrowser()}
                >
                  关闭浏览器
                </Button>
                {browserCloseError && (
                  <p className="w-full text-[11px] text-danger-fg">{browserCloseError}</p>
                )}
              </div>
            )}

            {saveError && (
              <div
                role="alert"
                className="flex items-start justify-between gap-2 rounded-xl border border-danger-border bg-danger-bg px-3.5 py-2.5 text-[11px] text-danger-fg"
              >
                <span className="flex min-w-0 items-start gap-2">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="break-words [overflow-wrap:anywhere]">{saveError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSaveError(null)}
                  aria-label="关闭错误提示"
                  className="shrink-0 rounded p-0.5 hover:bg-danger-bg"
                >
                  <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Section 1: AI 服务配置 */}
            <fieldset disabled={saving} className={activeSection === "ai" ? "min-w-0 space-y-4" : "hidden"}>
              {renderDesktopSectionHeader(aiNav)}
              {publicWeb && (
                <div className="space-y-2 border-b border-line px-1 pb-3 text-xs leading-relaxed text-fg-muted">
                  <p>API Key 只保存在此浏览器。测试和使用 AI 时，浏览器会直接连接你设置的 AI 服务，请求不经过 SeeCue 的网站服务器。</p>
                  {(data.secrets.DEEPSEEK_API_KEY.configured || data.secrets.VISION_API_KEY.configured) && (
                    <Button type="button" variant="ghost" size="sm" disabled={saving || Boolean(testingTarget)} onClick={() => void clearPublicApiKeys()}>
                      清除已保存的 API Key
                    </Button>
                  )}
                </div>
              )}

              {/* Mobile status pill */}
              <div className="flex items-center gap-2 px-1 text-[11px] text-fg-subtle md:hidden">
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    dsConfigured ? "bg-success-fg" : "bg-warning-fg"
                  )}
                  aria-hidden="true"
                />
                <span>
                  {dsConfigured
                    ? `已连接 · ${dsIsOfficial ? "DeepSeek" : "自定义服务"}`
                    : "未填写 API Key"}
                </span>
              </div>

              {/* Card 1: Primary Service */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[11px] font-medium text-fg-subtle">
                    主服务
                  </span>
                  {providerPreset === "deepseek" && (
                    <a
                      href={DEEPSEEK_KEY_URL}
                      onClick={(e) => {
                        e.preventDefault();
                        void openExternalUrl(DEEPSEEK_KEY_URL);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] text-accent-fg transition-opacity hover:opacity-80"
                    >
                      <span>获取 API Key</span>
                      <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
                    </a>
                  )}
                </div>

                <div className={cn(CARD_CLASS, "divide-y divide-line overflow-hidden")}>
                  {/* Preset row */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
                    <span className="text-[13px] font-medium text-fg">服务商</span>
                    <SegmentedControl<AiProviderPreset>
                      ariaLabel="选择 AI 服务"
                      size="sm"
                      value={providerPreset}
                      onChange={handleProviderPresetChange}
                      items={PROVIDER_ITEMS}
                      disabled={readOnly}
                    />
                  </div>

                  {/* Custom provider base URL & model */}
                  {providerPreset === "custom" && (
                    <div className="grid gap-3.5 px-3.5 py-3 md:grid-cols-2">
                      <EnvTextField
                        label="服务地址"
                        envKey="DEEPSEEK_BASE_URL"
                        state={data.values.DEEPSEEK_BASE_URL}
                        draftValue={plainDrafts.DEEPSEEK_BASE_URL}
                        onChange={(next) =>
                          handleSetPlainDraft("DEEPSEEK_BASE_URL", next)
                        }
                        placeholder="https://api.openai.com/v1"
                        mono
                        disabled={readOnly}
                        hideEnvKey
                      />
                      <EnvTextField
                        label="模型"
                        envKey="DEEPSEEK_CHAT_MODEL"
                        state={data.values.DEEPSEEK_CHAT_MODEL}
                        draftValue={plainDrafts.DEEPSEEK_CHAT_MODEL}
                        onChange={(next) =>
                          handleSetPlainDraft("DEEPSEEK_CHAT_MODEL", next)
                        }
                        placeholder="gpt-4o-mini"
                        mono
                        disabled={readOnly}
                        hideEnvKey
                      />
                    </div>
                  )}

                  {/* Primary API key row */}
                  <div className="space-y-1.5 px-3.5 py-3">
                    <SecretField
                      label="API Key"
                      envKey="DEEPSEEK_API_KEY"
                      state={data.secrets.DEEPSEEK_API_KEY}
                      draft={secretDrafts.DEEPSEEK_API_KEY}
                      onChange={(next) =>
                        setSecretDrafts((prev) => ({
                          ...prev,
                          DEEPSEEK_API_KEY: next,
                        }))
                      }
                      disabled={readOnly}
                      autoFocus={autoFocusDeepseekKey}
                      resetNonce={resetNonce}
                      focusNonce={
                        focusKeyRequest.key === "DEEPSEEK_API_KEY"
                          ? focusKeyRequest.nonce
                          : 0
                      }
                      placeholder="sk-..."
                      helperText={
                        publicWeb
                          ? "首次分析前会请你确认向 AI 服务发送哪些内容。"
                          : providerPreset === "deepseek"
                            ? "默认使用 deepseek-flash，API Key 仅存本机；首次使用 AI 前会请你单独确认发送内容。"
                          : "API Key 仅存本机；自定义第三方接口会单独提示你确认隐私与合规要求。"
                      }
                      originChangedWarning={originWarnings.deepseek}
                      plainCopy
                    />
                  </div>

                  {/* Collapsible Model & Endpoint inside Primary Service (DeepSeek preset only) */}
                  {providerPreset === "deepseek" && (
                    <details
                      open={advancedModelsOpen}
                      onToggle={(e) => setAdvancedModelsOpen(e.currentTarget.open)}
                      className="group"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-[12px] font-medium text-fg-secondary select-none transition-colors hover:bg-hover-subtle [&::-webkit-details-marker]:hidden">
                        <span>模型与服务地址</span>
                        <span className="flex items-center gap-2">
                          <span className="hidden font-mono text-[10.5px] text-fg-subtle sm:inline">
                            {getEffectiveDraftPlainValue(
                              "DEEPSEEK_CHAT_MODEL",
                              data,
                              plainDrafts
                            ) || "deepseek-flash"}
                            {(() => {
                              const draftBase = getEffectiveDraftPlainValue(
                                "DEEPSEEK_BASE_URL",
                                data,
                                plainDrafts
                              )
                                .trim()
                                .replace(/\/+$/, "");
                              return draftBase &&
                                draftBase.toLowerCase() !== DEEPSEEK_DEFAULT_URL
                                ? " · 自定义地址"
                                : "";
                            })()}
                          </span>
                          <ChevronDown
                            className="size-3.5 shrink-0 text-fg-subtle transition-transform group-open:rotate-180"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </span>
                      </summary>
                      <div className="space-y-3.5 border-t border-line px-3.5 py-3">
                        {isOfficialDeepSeekUrl(
                          data.values.DEEPSEEK_BASE_URL.effectiveValue
                        ) &&
                          (data.values.DEEPSEEK_CHAT_MODEL.value === "deepseek-chat" ||
                            data.values.DEEPSEEK_CHAT_MODEL.value ===
                              "deepseek-reasoner") &&
                          plainDrafts.DEEPSEEK_CHAT_MODEL === undefined && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-[11px] text-warning-fg">
                              <span>
                                当前配置仍指定旧模型{" "}
                                <code className="font-mono">
                                  {data.values.DEEPSEEK_CHAT_MODEL.value}
                                </code>
                                ，建议切换至默认{" "}
                                <code className="font-mono">deepseek-flash</code>。
                              </span>
                              {!readOnly && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleSetPlainDraft("DEEPSEEK_CHAT_MODEL", null);
                                    if (
                                      data.values.DEEPSEEK_REASONER_MODEL.value !== ""
                                    ) {
                                      handleSetPlainDraft(
                                        "DEEPSEEK_REASONER_MODEL",
                                        null
                                      );
                                    }
                                  }}
                                  className="shrink-0 font-medium underline underline-offset-2 transition-opacity hover:opacity-80"
                                >
                                  切回默认
                                </button>
                              )}
                            </div>
                          )}
                        <div className="grid gap-3.5 md:grid-cols-2">
                          <EnvTextField
                            label="模型"
                            envKey="DEEPSEEK_CHAT_MODEL"
                            state={data.values.DEEPSEEK_CHAT_MODEL}
                            draftValue={plainDrafts.DEEPSEEK_CHAT_MODEL}
                            onChange={(next) =>
                              handleSetPlainDraft("DEEPSEEK_CHAT_MODEL", next)
                            }
                            placeholder="deepseek-flash"
                            mono
                            disabled={readOnly}
                            hideEnvKey
                            presets={[
                              { value: "deepseek-flash", note: "默认" },
                              { value: "deepseek-v4-pro" },
                            ]}
                          />
                          <EnvTextField
                            label="服务地址"
                            envKey="DEEPSEEK_BASE_URL"
                            state={data.values.DEEPSEEK_BASE_URL}
                            draftValue={plainDrafts.DEEPSEEK_BASE_URL}
                            onChange={(next) =>
                              handleSetPlainDraft("DEEPSEEK_BASE_URL", next)
                            }
                            placeholder={DEEPSEEK_DEFAULT_URL}
                            mono
                            disabled={readOnly}
                            hideEnvKey
                          />
                        </div>
                      </div>
                    </details>
                  )}

                  {/* Connection test footer strip */}
                  <div className="space-y-1.5 bg-hover-subtle/50 px-3.5 py-2.5">
                    <ConnectionTestCard
                      target="deepseek"
                      configured={dsConfigured}
                      hasUnsavedChanges={dirtyStats.deepseekDirty}
                      testing={testingTarget === "deepseek"}
                      otherTesting={
                        testingTarget !== null && testingTarget !== "deepseek"
                      }
                      result={testResults.deepseek}
                      rateLimitError={testRateLimitErrors.deepseek}
                      onTest={() => void runConnectionTest("deepseek")}
                      plainCopy
                    />
                    <p className="text-[11px] text-fg-subtle">
                      测试连接仅做最小连通性探测，不包含联系人、聊天记录或截图。
                    </p>
                  </div>
                </div>
              </div>

              {/* Card 2: Vision Capability */}
              <div className="space-y-1.5">
                <div className={SECTION_LABEL_CLASS}>看图能力</div>
                <div className={cn(CARD_CLASS, "divide-y divide-line overflow-hidden")}>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-fg">
                          {hasCustomVisionOverride ? "已配置独立看图服务" : "默认复用主服务"}
                        </span>
                        <span
                          className={cn(
                            "rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none",
                            data.aiStatus.visionConfigured
                              ? "border-success-border bg-success-bg text-success-fg"
                              : "border-warning-border bg-warning-bg text-warning-fg"
                          )}
                        >
                          {data.aiStatus.visionConfigured ? "已就绪" : "未就绪"}
                        </span>
                      </div>
                      <p className="text-[11px] text-fg-muted">
                        当前模型：<span className="font-mono text-fg-secondary">{effectiveDraftVisionModel}</span>
                      </p>
                    </div>
                  </div>

                  <details
                    open={visionDetailsOpen}
                    onToggle={(e) => setVisionDetailsOpen(e.currentTarget.open)}
                    className="group"
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-[12px] font-medium text-fg-secondary select-none transition-colors hover:bg-hover-subtle [&::-webkit-details-marker]:hidden">
                      <span>独立看图服务（可选）</span>
                      <ChevronDown
                        className="size-3.5 shrink-0 text-fg-subtle transition-transform group-open:rotate-180"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </summary>
                    <div className="space-y-3.5 border-t border-line px-3.5 py-3">
                      <p className="text-[11px] text-fg-subtle">
                        独立看图服务地址与主服务不同时，需单独填写 API Key；更换新地址后会重新请你确认发送范围。
                      </p>
                      <SecretField
                        label="看图 API Key"
                        envKey="VISION_API_KEY"
                        state={data.secrets.VISION_API_KEY}
                        draft={secretDrafts.VISION_API_KEY}
                        onChange={(next) =>
                          setSecretDrafts((prev) => ({
                            ...prev,
                            VISION_API_KEY: next,
                          }))
                        }
                        disabled={readOnly}
                        resetNonce={resetNonce}
                        focusNonce={
                          focusKeyRequest.key === "VISION_API_KEY"
                            ? focusKeyRequest.nonce
                            : 0
                        }
                        placeholder="留空则复用主服务"
                        originChangedWarning={originWarnings.vision}
                        plainCopy
                      />
                      <div className="grid gap-3.5 md:grid-cols-2">
                        <EnvTextField
                          label="看图服务地址"
                          envKey="VISION_BASE_URL"
                          state={data.values.VISION_BASE_URL}
                          draftValue={plainDrafts.VISION_BASE_URL}
                          onChange={(next) =>
                            handleSetPlainDraft("VISION_BASE_URL", next)
                          }
                          placeholder={data.aiStatus.deepseekBaseUrl}
                          mono
                          disabled={readOnly}
                          hideEnvKey
                        />
                        <EnvTextField
                          label="看图模型"
                          envKey="VISION_MODEL"
                          state={data.values.VISION_MODEL}
                          draftValue={plainDrafts.VISION_MODEL}
                          onChange={(next) =>
                            handleSetPlainDraft("VISION_MODEL", next)
                          }
                          placeholder={
                            data.values.DEEPSEEK_VISION_MODEL.value ||
                            data.values.DEEPSEEK_CHAT_MODEL.effectiveValue
                          }
                          mono
                          disabled={readOnly}
                          hideEnvKey
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 border-t border-line bg-hover-subtle/50 px-3.5 py-2.5">
                      <ConnectionTestCard
                        target="vision"
                        configured={data.aiStatus.visionConfigured}
                        hasUnsavedChanges={
                          dirtyStats.visionOwnDirty ||
                          visionAffectedByDeepseekDirty
                        }
                        testing={testingTarget === "vision"}
                        otherTesting={
                          testingTarget !== null && testingTarget !== "vision"
                        }
                        result={testResults.vision}
                        rateLimitError={testRateLimitErrors.vision}
                        onTest={() => void runConnectionTest("vision")}
                        plainCopy
                      />
                      <p className="text-[11px] text-fg-subtle">
                        测试看图连接仅做最小连通性探测，不含任何真实截图或聊天内容。
                      </p>
                    </div>
                  </details>
                </div>
              </div>

              {/* Authorization status 1-line link */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-fg-subtle">
                <span>
                  {compliance?.authorizedEndpoints?.length
                    ? `已授权发送至：${compliance.authorizedEndpoints
                        .map((ep) => formatOriginHost(ep.origin))
                        .join("、")}`
                    : "尚未授权向 AI 服务发送内容，首次使用时将弹窗确认"}
                </span>
                <button
                  type="button"
                  onClick={() => jumpToSection("advanced")}
                  className="shrink-0 font-medium text-accent-fg transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                >
                  管理授权 →
                </button>
              </div>
            </fieldset>

            {/* Section 2: 社媒采集与浏览器 */}
            {publicWeb && activeSection === "collector" && (
              <section className="min-w-0 space-y-3">
                {renderDesktopSectionHeader(collectorNav)}
                <p className="max-w-lg text-xs leading-relaxed text-fg-muted">
                  受浏览器安全限制，公开网页体验版无法自动读取其他网站的主页。可以粘贴主页截图或文字来整理档案。想通过链接自动读取，可以使用 App 或自部署网页版。
                </p>
                <PublicWebMigrationLinks />
              </section>
            )}
            {!IS_PUBLIC_WEB_BUILD && !publicWeb && <div className={activeSection === "collector" ? "min-w-0 space-y-4" : "hidden"}>
              {renderDesktopSectionHeader(collectorNav)}

              {!isMobile && (
                <div className="space-y-1.5">
                  <div className={SECTION_LABEL_CLASS}>采集环境</div>
                  <div className={cn(CARD_CLASS, "px-3.5 py-3")}>
                    {data.browserStatus.available ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[13px] text-fg">
                          <span className="size-1.5 shrink-0 rounded-full bg-success-fg" aria-hidden="true" />
                          <span>已找到 {data.browserStatus.browserName || "浏览器"}</span>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={RefreshCw}
                          loading={refreshingBrowser}
                          onClick={() => void handleRefreshBrowser()}
                        >
                          重新检测
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-2">
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                          <div className="space-y-0.5">
                            <div className="text-[13px] font-medium text-fg">
                              没找到 Chrome 或 Edge
                            </div>
                            <p className="text-[11px] text-fg-muted">
                              安装其中一个后点「重新检测」即可
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pl-3.5">
                          <a
                            href={CHROME_DOWNLOAD_URL}
                            onClick={(e) => {
                              e.preventDefault();
                              void openExternalUrl(CHROME_DOWNLOAD_URL);
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-accent-fg transition-colors hover:bg-hover"
                          >
                            下载 Chrome
                            <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
                          </a>
                          <a
                            href={EDGE_DOWNLOAD_URL}
                            onClick={(e) => {
                              e.preventDefault();
                              void openExternalUrl(EDGE_DOWNLOAD_URL);
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-accent-fg transition-colors hover:bg-hover"
                          >
                            下载 Edge
                            <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
                          </a>
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={RefreshCw}
                            loading={refreshingBrowser}
                            onClick={() => void handleRefreshBrowser()}
                          >
                            重新检测
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <SocialPlatformLoginSection
                runtimePlatform={effectivePlatform}
                browserAvailable={data.browserStatus.available}
                isVisible={activeSection === "collector"}
                onToast={showInlineToast}
              />

              <SocialDeepDiveSection
                variant="panel"
                onJumpToVision={() => jumpToSection("ai")}
                envSaveVersion={envSaveVersion}
              />
            </div>}

            {/* Section 3: 数据备份与迁移 */}
            <div className={activeSection === "data" ? "min-w-0 space-y-4" : "hidden"}>
              {renderDesktopSectionHeader(dataNav)}
              <BackupMigrationSection
                lastBackupExportAt={effectiveLastBackupExportAt}
                runtimePlatform={effectivePlatform}
                onBackupChanged={async (kind) => {
                  await fetchAppSettings();
                  await onBackupChanged?.(kind);
                }}
                onToast={showInlineToast}
              />
              <ExternalMemoryImportSection
                draftText={externalMemoryDraft}
                onDraftTextChange={setExternalMemoryDraft}
                onJumpToAi={() => jumpToSection("ai")}
                onImported={async () => {
                  await fetchAppSettings();
                  await onBackupChanged?.("import");
                }}
                onToast={showInlineToast}
              />
            </div>

            {/* Section 4: 高级 / 调试 */}
            <div className={activeSection === "advanced" ? "min-w-0 space-y-4" : "hidden"}>
              {renderDesktopSectionHeader(advancedNav)}

              {publicWeb ? (
                <section className="space-y-2 border-b border-line px-1 pb-4">
                  <h3 className="text-[13px] font-medium text-fg">浏览器本地存储</h3>
                  <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs tabular-nums text-fg-secondary">
                    <div className="flex gap-2"><dt>已用</dt><dd>{formatStorage(storageUsage)}</dd></div>
                    <div className="flex gap-2">
                      <dt>剩余</dt>
                      <dd>{formatStorage(storageUsage === undefined || storageQuota === undefined
                        ? undefined : Math.max(0, storageQuota - storageUsage))}</dd>
                    </div>
                  </dl>
                  <p className="text-xs leading-relaxed text-fg-muted">
                    用量和剩余空间为浏览器估算。清除本站数据会删除记录和 API Key，建议先导出备份。
                  </p>
                </section>
              ) : !IS_PUBLIC_WEB_BUILD && (
                <div className="space-y-1.5">
                  <div className={SECTION_LABEL_CLASS}>本机存储</div>
                  <div className={cn(CARD_CLASS, "flex flex-wrap items-center justify-between gap-3 px-3.5 py-3")}>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[13px] font-medium text-fg">
                        本地数据文件夹
                      </div>
                      {isMobile ? (
                        <p className="text-[11px] text-fg-muted">应用私有存储</p>
                      ) : (
                        <>
                          <p className="inline-block max-w-full break-all rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-fg-secondary">
                            {shortenPathForDisplay(
                              data.dataRootDir || data.resolvedPaths?.uploadDir || ""
                            )}
                          </p>
                          <p className="text-[11px] text-fg-subtle">
                            导入前自动备份 · 保留最近 3 份
                          </p>
                        </>
                      )}
                    </div>
                    {isDesktopTauri && data.dataRootDir && (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={FolderOpen}
                        onClick={() => void handleOpenDataFolder()}
                        className="border border-line-strong bg-surface text-fg hover:bg-surface-2"
                      >
                        打开文件夹
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Card 2: Privacy & Authorization */}
              <div className="space-y-1.5">
                <div className={SECTION_LABEL_CLASS}>隐私与授权</div>
                <div className={cn(CARD_CLASS, "divide-y divide-line overflow-hidden")}>
                  {!compliance?.privacyPolicyAccepted ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[13px] font-medium text-fg">
                          尚未同意《隐私政策》
                        </div>
                        <p className="text-[11px] text-fg-muted">
                          当前为仅离线浏览模式，同意后可正常使用记录与 AI 功能
                        </p>
                      </div>
                      <Button
                        variant="subtle"
                        size="sm"
                        onClick={() => void handleOpenPrivacyConfirm()}
                      >
                        去确认
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2.5 px-3.5 py-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-[13px] font-medium text-fg">
                              AI 内容发送授权
                            </div>
                            <p className="text-[11px] tabular-nums text-fg-muted">
                              {compliance.authorizedEndpoints.length > 0
                                ? `已授权 ${compliance.authorizedEndpoints.length} 个服务地址`
                                : "尚未授权，首次使用 AI 前会请你单独确认"}
                            </p>
                          </div>
                          {compliance.authorizedEndpoints.length > 0 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              loading={revokingAiConsent}
                              onClick={() => void handleRevokeAiConsent()}
                              className="border border-line-strong bg-surface text-fg hover:bg-surface-2"
                            >
                              撤回 AI 授权
                            </Button>
                          )}
                        </div>

                        {compliance.authorizedEndpoints.length > 0 && (
                          <ul className="divide-y divide-line rounded-lg border border-line bg-surface/60">
                            {compliance.authorizedEndpoints.map((ep) => (
                              <li
                                key={ep.origin}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
                              >
                                <span className="min-w-0 break-all text-fg-secondary">
                                  <span className="font-medium text-fg">
                                    {ep.providerLabel}
                                  </span>
                                  <span className="mx-1.5 text-fg-subtle">·</span>
                                  <span className="font-mono">
                                    {formatOriginHost(ep.origin)}
                                  </span>
                                </span>
                                <span className="shrink-0 tabular-nums text-fg-subtle">
                                  {ep.consentedAt
                                    ? `授权于 ${formatConsentDate(ep.consentedAt)}`
                                    : "已授权"}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-fg-subtle">
                          <span className="tabular-nums">
                            隐私政策已同意
                            {compliance.consent.privacyPolicyAcceptedAt
                              ? ` · ${formatConsentDate(
                                  compliance.consent.privacyPolicyAcceptedAt
                                )}`
                              : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() => setRevokePolicyConfirmOpen(true)}
                            className="text-fg-muted underline-offset-2 transition-colors hover:text-danger-fg hover:underline"
                          >
                            撤回隐私政策同意
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {isWindowsPetShell && (
                    <div className="space-y-1.5 px-3.5 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-fg">
                            桌面浮窗截屏授权
                          </span>
                          {compliance?.desktopCaptureConsented ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-success-border bg-success-bg px-2 py-0.5 text-[10.5px] font-medium text-success-fg">
                              <span
                                className="size-1.5 rounded-full bg-success-fg"
                                aria-hidden="true"
                              />
                              已授权
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-fg-muted">
                              未授权
                            </span>
                          )}
                        </div>
                        {compliance?.desktopCaptureConsented && (
                          <Button
                            variant="ghost"
                            size="sm"
                            loading={revokingDesktopCapture}
                            onClick={() => void handleRevokeDesktopCapture()}
                            className="border border-line-strong bg-surface text-fg hover:border-warning-border hover:bg-warning-bg hover:text-warning-fg"
                          >
                            撤回截屏授权
                          </Button>
                        )}
                      </div>
                      <p className="text-[11px] tabular-nums text-fg-muted">
                        {compliance?.desktopCaptureConsented
                          ? `授权于 ${formatConsentDate(compliance.consent.desktopCaptureConsentedAt) || "当前设备"} · 仅主动触发时截取并暂存内存`
                          : "下次召唤桌面浮窗截屏前，会先向你展示隐私须知并需勾选确认"}
                      </p>
                    </div>
                  )}

                  {(onOpenAbout || isWindowsPetShell) && (
                    <div className="divide-y divide-line">
                      {isWindowsPetShell && (
                        <button
                          type="button"
                          onClick={() => setDesktopConsentModalOpen(true)}
                          className="flex min-h-10 w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] text-fg-secondary transition-colors hover:bg-hover-subtle hover:text-fg"
                        >
                          <span>查看桌面截屏须知</span>
                          <ChevronRight
                            className="size-3.5 shrink-0 text-fg-subtle"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      )}
                      {onOpenAbout &&
                        (
                          [
                            { tab: "privacy", label: "隐私政策" },
                            { tab: "terms", label: "用户须知与数据清单" },
                          ] as Array<{ tab: AboutTabKey; label: string }>
                        ).map((row) => (
                          <button
                            key={row.label}
                            type="button"
                            onClick={() => onOpenAbout(row.tab)}
                            className="flex min-h-10 w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] text-fg-secondary transition-colors hover:bg-hover-subtle hover:text-fg"
                          >
                            <span>{row.label}</span>
                            <ChevronRight
                              className="size-3.5 shrink-0 text-fg-subtle"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Card 3: Appearance & Debug */}
              <div className={cn("space-y-1.5", publicWeb && "max-md:hidden")}>
                <div className={SECTION_LABEL_CLASS}>
                  <span className="hidden md:inline">{publicWeb ? "外观" : "外观与调试"}</span>
                  <span className="md:hidden">调试</span>
                </div>
                <div className={cn(CARD_CLASS, "divide-y divide-line overflow-hidden")}>
                  <div className="hidden flex-wrap items-center justify-between gap-3 px-3.5 py-3 md:flex">
                    <div className="space-y-0.5">
                      <div className="text-[13px] font-medium text-fg">外观主题</div>
                      <p className="text-[11px] text-fg-muted">仅保存在当前设备</p>
                    </div>
                    <SegmentedControl<ThemeMode>
                      ariaLabel="外观主题"
                      size="sm"
                      value={themeMode}
                      onChange={setTheme}
                      items={THEME_ITEMS}
                    />
                  </div>
                  {isWindowsPetShell && (
                    <div className="px-3.5 py-3">
                      <div className="flex items-start justify-between gap-4">
                        <label
                          htmlFor="settings-desktop-pet-visible"
                          className={cn(
                            "min-w-0 flex-1 select-none",
                            togglingPet ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                          )}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-medium text-fg">
                              显示桌面黑猫桌宠
                            </span>
                            {petState.hotkeyRegistered ? (
                              <span className="inline-flex items-center gap-0.5 rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[10.5px] leading-none text-fg-muted">
                                Alt+Shift+C
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-md border border-warning-border bg-warning-bg px-1.5 py-0.5 text-[10.5px] leading-none text-warning-fg">
                                快捷键 Alt+Shift+C 已被占用
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] leading-relaxed text-fg-muted">
                            悬浮在桌面角落，点击或按 Alt+Shift+C 随时截屏召唤
                          </div>
                        </label>
                        <div className="pt-0.5">
                          <Switch
                            id="settings-desktop-pet-visible"
                            checked={petState.visible}
                            disabled={togglingPet}
                            ariaLabel="显示桌面黑猫桌宠"
                            onChange={(next) => void handleTogglePetVisible(next)}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                  {!IS_PUBLIC_WEB_BUILD && !publicWeb && <div className="px-3.5 py-3">
                    <Switch
                      id="settings-debug-mode"
                      checked={effectiveDebugMode}
                      disabled={savingDebugMode}
                      onChange={(next) => void handleToggleDebugMode(next)}
                      label="调试模式"
                      description="显示读主页运行记录，并可打开可见窗口排查问题"
                    />
                  </div>}
                </div>
              </div>

              {/* Card 3: Manual browser executable path (Desktop/Web only) */}
              {!IS_PUBLIC_WEB_BUILD && !isMobile && !publicWeb && data.values.SOCIAL_BROWSER_EXECUTABLE_PATH && data.values.SOCIAL_BROWSER_DATA_DIR && (
                <fieldset disabled={saving} className="min-w-0">
                  <details className={cn(CARD_CLASS, "group overflow-hidden")}>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-[13px] font-medium text-fg-secondary select-none transition-colors hover:bg-hover-subtle [&::-webkit-details-marker]:hidden">
                      <span>高级选项（手动指定浏览器）</span>
                      <ChevronDown
                        className="size-3.5 shrink-0 text-fg-subtle transition-transform group-open:rotate-180"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </summary>
                    <div className="space-y-3.5 border-t border-line px-3.5 py-3">
                      <EnvTextField
                        label="浏览器程序位置"
                        envKey="SOCIAL_BROWSER_EXECUTABLE_PATH"
                        state={data.values.SOCIAL_BROWSER_EXECUTABLE_PATH}
                        draftValue={plainDrafts.SOCIAL_BROWSER_EXECUTABLE_PATH}
                        onChange={(next) =>
                          handleSetPlainDraft(
                            "SOCIAL_BROWSER_EXECUTABLE_PATH",
                            next
                          )
                        }
                        placeholder="留空自动寻找 Chrome 或 Edge"
                        mono
                        disabled={readOnly}
                        hideEnvKey
                      />
                      <EnvTextField
                        label="登录信息保存目录"
                        envKey="SOCIAL_BROWSER_DATA_DIR"
                        state={data.values.SOCIAL_BROWSER_DATA_DIR}
                        draftValue={plainDrafts.SOCIAL_BROWSER_DATA_DIR}
                        onChange={(next) =>
                          handleSetPlainDraft("SOCIAL_BROWSER_DATA_DIR", next)
                        }
                        placeholder="./data/social-browser"
                        mono
                        disabled={readOnly}
                        hideEnvKey
                      />
                    </div>
                  </details>
                </fieldset>
              )}

              {/* Card 4: Developer Options (Web-only) */}
              {!IS_PUBLIC_WEB_BUILD && !publicWeb && effectivePlatform === "web" && data.values.DATABASE_PATH && data.values.UPLOAD_DIR && (
                <fieldset disabled={saving} className="min-w-0">
                  <details className={cn(CARD_CLASS, "group overflow-hidden")}>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-[13px] font-medium text-fg-secondary select-none transition-colors hover:bg-hover-subtle [&::-webkit-details-marker]:hidden">
                      <span>开发者选项</span>
                      <ChevronDown
                        className="size-3.5 shrink-0 text-fg-subtle transition-transform group-open:rotate-180"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </summary>
                    <div className="space-y-3.5 border-t border-line px-3.5 py-3">
                      {!data.editable && (
                        <div className="rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-[11px] text-warning-fg">
                          当前运行模式为只读配置，请在本地配置文件中修改。
                        </div>
                      )}
                      {!data.accessContext.isLoopbackHost && !nonLoopbackDismissed && (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-[11px] text-warning-fg">
                          <span className="truncate">
                            当前为非本机访问，建议配合鉴权反代或设为只读
                          </span>
                          <button
                            type="button"
                            onClick={() => setNonLoopbackDismissed(true)}
                            aria-label="关闭提醒"
                            className="shrink-0 rounded p-0.5 hover:bg-warning-bg"
                          >
                            <X className="size-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      )}
                      <p className="text-[11px] text-fg-subtle">
                        当前网页模式配置保存在本机配置文件（.env.local）中。
                      </p>
                      <EnvTextField
                        label="数据库文件路径"
                        envKey="DATABASE_PATH"
                        state={data.values.DATABASE_PATH}
                        draftValue={plainDrafts.DATABASE_PATH}
                        onChange={(next) =>
                          handleSetPlainDraft("DATABASE_PATH", next)
                        }
                        placeholder="./data/social-crm.db"
                        mono
                        disabled={readOnly}
                        badge={{ text: "需重启生效", tone: "amber" }}
                        helperText={
                          data.resolvedPaths?.activeDatabasePath
                            ? `当前路径：${data.resolvedPaths.activeDatabasePath}`
                            : undefined
                        }
                      />
                      <EnvTextField
                        label="图片上传目录"
                        envKey="UPLOAD_DIR"
                        state={data.values.UPLOAD_DIR}
                        draftValue={plainDrafts.UPLOAD_DIR}
                        onChange={(next) =>
                          handleSetPlainDraft("UPLOAD_DIR", next)
                        }
                        placeholder="./data/uploads"
                        mono
                        disabled={readOnly}
                        badge={{ text: "即时生效", tone: "emerald" }}
                      />
                    </div>
                  </details>
                </fieldset>
              )}

              {/* Danger Zone: Reset local data */}
              <div className="space-y-1.5">
                <div className={SECTION_LABEL_CLASS}>危险操作</div>
                <div className={cn(CARD_CLASS, "flex flex-wrap items-center justify-between gap-3 px-3.5 py-3")}>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[13px] font-medium text-fg">
                      {publicWeb ? "清除本浏览器所有数据" : "清除本地所有数据"}
                    </div>
                    <p className="text-[11px] text-fg-muted">
                      {publicWeb ? "永久删除此浏览器里的联系人、对话和图片" : "永久删除这台设备上的全部联系人、对话与本地记录"}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setResetModalOpen(true)}
                    className="shrink-0 border border-danger-border bg-transparent text-danger-fg hover:bg-danger-bg hover:text-danger-fg"
                  >
                    清除数据…
                  </Button>
                </div>
              </div>

              <div className="px-1 pt-0.5">{renderVersionButton(false)}</div>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={revokePolicyConfirmOpen}
        onCancel={() => {
          if (!revokingPolicy) setRevokePolicyConfirmOpen(false);
        }}
        onConfirm={() => void handleConfirmRevokePolicy()}
        title="撤回隐私政策同意？"
        description="撤回后将退回仅离线浏览模式，并同步撤回 AI 发送授权；你保存在这台设备上的原有数据不会被删除。"
        confirmLabel="撤回并离线浏览"
        tone="danger"
      />

      <DesktopCaptureConsentModal
        open={desktopConsentModalOpen}
        readOnly
        onClose={() => setDesktopConsentModalOpen(false)}
      />

      <ResetLocalDataModal
        open={resetModalOpen}
        envEditable={data.editable}
        onClose={() => setResetModalOpen(false)}
        onResetComplete={async (info) => {
          setSecretDrafts(INITIAL_SECRET_DRAFTS);
          setPlainDrafts({});
          setResetNonce((n) => n + 1);
          setSaveError(null);
          setSaveToastText(null);
          setTestResults({ deepseek: null, vision: null });
          setTestRateLimitErrors({ deepseek: null, vision: null });
          if (onLocalDataReset) {
            await onLocalDataReset(info);
          } else {
            await fetchSettings({ silent: true });
            await fetchAppSettings();
            await onSaved();
            showInlineToast(
              info.clearApiKeys
                ? "已清除本地数据与 API Key"
                : "已清除本地所有数据"
            );
          }
        }}
      />

      {/* Fixed Bottom Save Bar */}
      {showSaveBar &&
        (saveToastText && !dirtyStats.dirty ? (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "flex shrink-0 items-center gap-2 border-t border-line bg-surface px-5 py-3 text-xs text-success-fg",
              mobileDetailOpen &&
                "max-md:pb-[max(0.75rem,max(env(safe-area-inset-bottom),var(--nm-native-bottom-inset)))]"
            )}
          >
            <CheckCircle2 className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="font-medium">{saveToastText}</span>
          </div>
        ) : (
          <div
            className={cn(
              "flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3",
              mobileDetailOpen &&
                "max-md:pb-[max(0.75rem,max(env(safe-area-inset-bottom),var(--nm-native-bottom-inset)))]"
            )}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-fg-secondary">
              <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
              <span>
                <span className="tabular-nums">{dirtyStats.count}</span> 项未保存
              </span>
              {dirtyStats.dbPathDirty && (
                <span className="text-warning-fg">· 需重新打开应用生效</span>
              )}
              {hasOriginWarning && (
                <span className="text-warning-fg">
                  · 改服务地址需重填或清除 API Key
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={handleDiscard}
              >
                放弃
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={Save}
                loading={saving}
                disabled={!dirtyStats.dirty}
                onClick={() => void handleSave()}
              >
                {saving ? "保存中…" : "保存"}
              </Button>
            </div>
          </div>
        ))}
    </div>
  );
}
