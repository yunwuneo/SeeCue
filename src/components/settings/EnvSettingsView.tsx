"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArchiveRestore,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  FolderOpen,
  Globe,
  KeyRound,
  Lock,
  RefreshCw,
  Save,
  Shield,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { APP_VERSION } from "@/content/about-privacy";
import { apiFetch, getClientRuntimePlatform } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { openExternalUrl } from "@/lib/external-url";
import type { ThemeMode } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";
import {
  APP_SETTINGS_UPDATED_EVENT,
  normalizeSettingsSectionId,
  type SettingsSectionId,
} from "@/lib/settings-nav";
import { Button, SegmentedControl, type TabItem } from "@/components/ui";
import type {
  AppSettingsSnapshot,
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
import {
  COMPATIBLE_PROVIDER_PRESETS,
  DEEPSEEK_DEFAULT_URL,
  DEEPSEEK_KEY_URL,
  findPresetByBaseUrl,
} from "./provider-presets";
import { SecretField } from "./SecretField";
import { SocialDeepDiveSection } from "./SocialDeepDiveSection";
import { Switch } from "./Switch";
import {
  PinSetupModal,
  type PinSetupMode,
} from "@/components/security/PinSetupModal";
import {
  type AutoLockPolicy,
  type PrivacyLockPublicState,
} from "@/lib/privacy-lock";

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
  onBackupChanged?: () => Promise<void> | void;
  onWorkspaceReset?: () => Promise<void> | void;
  privacyBlur?: boolean;
  onTogglePrivacyBlur?: (next: boolean) => void;
  lockState?: PrivacyLockPublicState | null;
  onLockStateChange?: (next: PrivacyLockPublicState) => void;
  onLockNow?: () => void;
  onOpenGuide?: () => void;
  onOpenAbout?: () => void;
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
  collector: ["SOCIAL_BROWSER_EXECUTABLE_PATH", "SOCIAL_BROWSER_DATA_DIR"],
  data: [],
  advanced: ["DATABASE_PATH", "UPLOAD_DIR"],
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

const AUTO_LOCK_ITEMS: Array<TabItem<AutoLockPolicy>> = [
  { value: "immediate", label: "立即" },
  { value: "60s", label: "1 分钟" },
  { value: "300s", label: "5 分钟" },
  { value: "never", label: "从不" },
];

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
  if (draft === null) return data.values[key].defaultValue;
  if (draft !== undefined) return draft.trim() || data.values[key].defaultValue;
  return data.values[key].effectiveValue;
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
  onWorkspaceReset,
  privacyBlur = false,
  onTogglePrivacyBlur,
  lockState,
  onLockStateChange,
  onLockNow,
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
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<PinSetupMode>("enable");
  const [updatingLock, setUpdatingLock] = useState(false);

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
  const lastPassedDsFingerprintRef = useRef<string | null>(null);
  const saveToastTimerRef = useRef<number | null>(null);
  const inlineToastTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const effectivePlatform: RuntimePlatform =
    propRuntimePlatform ?? data?.runtime?.platform ?? getClientRuntimePlatform();
  const isAndroid = effectivePlatform === "android";
  const isWeb = effectivePlatform === "web";
  const isDesktopTauri =
    effectivePlatform === "desktop" &&
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window;

  const effectiveDebugMode =
    propDebugMode !== undefined ? propDebugMode : localDebugMode;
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
    };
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
          setProviderPreset(isOfficialDeepSeekUrl(dsUrl) ? "deepseek" : "custom");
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
      onAppSettingsChanged?.(snap);
    } catch {
      // ignore transient error
    }
  }, [onAppSettingsChanged]);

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

    const dbPathDirty = dirtyPlainKeys.has("DATABASE_PATH");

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

  const buildTargetFingerprint = useCallback(
    (target: "deepseek" | "vision") => {
      if (!data) return null;
      if (target === "deepseek") {
        const dsKey =
          secretDrafts.DEEPSEEK_API_KEY.mode === "set"
            ? secretDrafts.DEEPSEEK_API_KEY.value.trim()
            : secretDrafts.DEEPSEEK_API_KEY.mode === "clear"
              ? "__CLEARED__"
              : "__SAVED__";
        const dsBase = getEffectiveDraftPlainValue(
          "DEEPSEEK_BASE_URL",
          data,
          plainDrafts
        );
        const dsModel = getEffectiveDraftPlainValue(
          "DEEPSEEK_CHAT_MODEL",
          data,
          plainDrafts
        );
        return JSON.stringify({ target, dsKey, dsBase, dsModel });
      }
      const vKey =
        secretDrafts.VISION_API_KEY.mode === "set"
          ? secretDrafts.VISION_API_KEY.value.trim()
          : secretDrafts.VISION_API_KEY.mode === "clear"
            ? "__CLEARED__"
            : "__SAVED__";
      const vBase =
        plainDrafts.VISION_BASE_URL !== undefined
          ? plainDrafts.VISION_BASE_URL || ""
          : data.values.VISION_BASE_URL.value;
      const vModel = getEffectiveDraftPlainValue(
        "VISION_MODEL",
        data,
        plainDrafts
      );
      return JSON.stringify({ target, vKey, vBase, vModel });
    },
    [data, plainDrafts, secretDrafts]
  );

  const runConnectionTest = useCallback(
    async (
      target: "deepseek" | "vision",
      options?: { useSavedOnly?: boolean }
    ) => {
      setTestingTarget(target);
      setTestRateLimitErrors((prev) => ({ ...prev, [target]: null }));
      const useDraftOverrides = !options?.useSavedOnly && Boolean(data);
      const fingerprintAtStart = useDraftOverrides
        ? buildTargetFingerprint(target)
        : null;

      try {
        const overrides: {
          deepseek?: { apiKey?: string; baseUrl?: string; model?: string };
          vision?: { apiKey?: string; baseUrl?: string; model?: string };
        } = {};

        if (useDraftOverrides && data) {
          const dsOv: { apiKey?: string; baseUrl?: string; model?: string } = {};
          if (secretDrafts.DEEPSEEK_API_KEY.mode === "set") {
            dsOv.apiKey = secretDrafts.DEEPSEEK_API_KEY.value.trim();
          }
          if (plainDrafts.DEEPSEEK_BASE_URL !== undefined) {
            dsOv.baseUrl =
              plainDrafts.DEEPSEEK_BASE_URL === null
                ? data.values.DEEPSEEK_BASE_URL.defaultValue
                : plainDrafts.DEEPSEEK_BASE_URL.trim() ||
                  data.values.DEEPSEEK_BASE_URL.defaultValue;
          }
          if (plainDrafts.DEEPSEEK_CHAT_MODEL !== undefined) {
            dsOv.model =
              plainDrafts.DEEPSEEK_CHAT_MODEL === null
                ? data.values.DEEPSEEK_CHAT_MODEL.defaultValue
                : plainDrafts.DEEPSEEK_CHAT_MODEL.trim() ||
                  data.values.DEEPSEEK_CHAT_MODEL.defaultValue;
          }
          if (Object.keys(dsOv).length > 0) {
            overrides.deepseek = dsOv;
          }

          if (target === "vision") {
            const vOv: { apiKey?: string; baseUrl?: string; model?: string } = {};
            if (secretDrafts.VISION_API_KEY.mode === "set") {
              vOv.apiKey = secretDrafts.VISION_API_KEY.value.trim();
            }
            if (plainDrafts.VISION_BASE_URL !== undefined) {
              vOv.baseUrl = plainDrafts.VISION_BASE_URL?.trim() || "";
            }
            if (plainDrafts.VISION_MODEL !== undefined) {
              vOv.model = plainDrafts.VISION_MODEL?.trim() || "";
            }
            if (Object.keys(vOv).length > 0) {
              overrides.vision = vOv;
            }
          }
        }

        const res = await apiFetch("/api/settings/env/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            target,
            ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
          }),
        });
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
        const targetRes = typed[target] ?? null;
        if (target === "deepseek") {
          lastPassedDsFingerprintRef.current =
            targetRes?.ok && fingerprintAtStart ? fingerprintAtStart : null;
        }
        setTestResults((prev) => ({
          ...prev,
          [target]: targetRes,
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
    [buildTargetFingerprint, data, plainDrafts, secretDrafts]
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

  const handleSave = useCallback(async () => {
    if (!data || !data.editable || !dirtyStats.dirty || saving) return;

    setSaving(true);
    setSaveError(null);
    setSaveToastText(null);

    const prevDsConfigured = data.secrets.DEEPSEEK_API_KEY.configured;
    const deepseekKeyChanged = secretDrafts.DEEPSEEK_API_KEY.mode === "set";
    const savingDsFingerprint = buildTargetFingerprint("deepseek");
    const justPassedThisDraft = Boolean(
      savingDsFingerprint &&
        lastPassedDsFingerprintRef.current === savingDsFingerprint
    );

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
          const isVision = msg.includes("看图") || msg.includes("VISION_BASE_URL");
          const targetSecretKey: EnvSecretKey = isVision
            ? "VISION_API_KEY"
            : "DEEPSEEK_API_KEY";
          setActiveSection("ai");
          setMobileDetailOpen(true);
          setFocusKeyRequest((prev) => ({
            key: targetSecretKey,
            nonce: prev.nonce + 1,
          }));
          setSaveError("修改服务地址后，请重新填写或清除对应的 AI 钥匙");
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
      if (!justPassedThisDraft) {
        setTestResults({ deepseek: null, vision: null });
      } else {
        setTestResults((prev) => ({ ...prev, vision: null }));
      }
      setTestRateLimitErrors({ deepseek: null, vision: null });
      lastPassedDsFingerprintRef.current = null;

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
        (!prevDsConfigured || deepseekKeyChanged) &&
        !justPassedThisDraft
      ) {
        void runConnectionTest("deepseek", { useSavedOnly: true });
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
    buildTargetFingerprint,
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
      if (!isOfficialDeepSeekUrl(current)) {
        handleSetPlainDraft("DEEPSEEK_BASE_URL", null);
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
    if (!isDesktopTauri) return false;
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
    if (!isDesktopTauri || !data?.dataRootDir) return;
    try {
      await invokeDesktop("desktop_open_data_dir");
    } catch {
      showInlineToast("未能打开文件夹");
    }
  };

  const handleRestartDesktopApp = async () => {
    try {
      await invokeDesktop("desktop_restart_app");
    } catch {
      showInlineToast("未能重启应用，请手动关闭后重开");
    }
  };

  const navItems: Array<{
    id: SettingsSectionId;
    label: string;
    Icon: typeof Sparkles;
    statusText: string;
    warning?: boolean;
  }> = data
    ? [
        {
          id: "ai",
          label: "AI 服务配置",
          Icon: Sparkles,
          statusText: data.secrets.DEEPSEEK_API_KEY.configured
            ? isOfficialDeepSeekUrl(data.values.DEEPSEEK_BASE_URL.effectiveValue)
              ? "已连接 · DeepSeek"
              : "已连接 · 自定义服务"
            : "还没填写 AI 钥匙",
          warning: !data.secrets.DEEPSEEK_API_KEY.configured,
        },
        {
          id: "collector",
          label: isAndroid ? "社媒采集与网页" : "社媒采集与浏览器",
          Icon: Globe,
          statusText: isAndroid
            ? "使用系统内置网页"
            : data.browserStatus.available
              ? `已找到 ${data.browserStatus.browserName || "浏览器"}`
              : "没找到 Chrome 或 Edge",
          warning: !isAndroid && !data.browserStatus.available,
        },
        {
          id: "data",
          label: "数据与安全",
          Icon: ArchiveRestore,
          statusText: lockState?.enabled
            ? "应用锁已开启"
            : effectiveLastBackupExportAt
              ? `上次导出 ${effectiveLastBackupExportAt.slice(0, 10)}`
              : "隐私、备份与数据管理",
        },
        {
          id: "advanced",
          label: "高级 / 调试",
          Icon: SlidersHorizontal,
          statusText: effectiveDebugMode ? "调试模式已开启" : `v${APP_VERSION}`,
        },
      ]
    : [];

  const activeNavMeta = navItems.find((n) => n.id === activeSection) ?? navItems[0];

  const desktopTopBar = (
    <header className="hidden h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-6 md:flex">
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
        <h1 className="truncate text-base font-medium text-fg">设置</h1>
      </div>
      <span className="text-xs text-fg-subtle">所有数据只保存在这台设备上</span>
    </header>
  );

  const mobileTopBar = (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 md:hidden">
      {mobileDetailOpen ? (
        <button
          type="button"
          onClick={() => setMobileDetailOpen(false)}
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 rounded-md px-1.5 text-sm font-medium text-fg transition-colors hover:bg-hover"
        >
          <ChevronLeft className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">{activeNavMeta?.label || "设置"}</span>
        </button>
      ) : (
        <h1 className="truncate text-base font-medium text-fg">设置</h1>
      )}
      {!mobileDetailOpen && (
        <span className="text-[11px] text-fg-subtle">仅存本机</span>
      )}
    </header>
  );

  if (loading && !data) {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
        {desktopTopBar}
        {mobileTopBar}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="hidden w-52 shrink-0 space-y-1 border-r border-line bg-surface/40 p-2 md:block">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-8 rounded-md bg-hover-subtle motion-safe:animate-pulse"
              />
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-8">
            <div className="max-w-2xl space-y-4">
              <div className="h-6 w-40 rounded-md bg-hover motion-safe:animate-pulse" />
              <div className="h-24 rounded-md border border-line bg-surface motion-safe:animate-pulse" />
              <div className="h-24 rounded-md border border-line bg-surface motion-safe:animate-pulse" />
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
          <div className="flex w-full max-w-md flex-col items-center gap-3 rounded-md border border-line bg-surface px-6 py-8 text-center">
            <AlertCircle className="h-5 w-5 text-danger-fg" strokeWidth={1.75} />
            <div className="text-sm font-medium text-fg">{loadError}</div>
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
  const dsCanTest =
    secretDrafts.DEEPSEEK_API_KEY.mode === "set"
      ? Boolean(secretDrafts.DEEPSEEK_API_KEY.value.trim())
      : secretDrafts.DEEPSEEK_API_KEY.mode === "clear"
        ? false
        : dsConfigured && !originWarnings.deepseek;

  const visionCanTest =
    secretDrafts.VISION_API_KEY.mode === "set"
      ? Boolean(secretDrafts.VISION_API_KEY.value.trim())
      : secretDrafts.VISION_API_KEY.mode === "clear"
        ? false
        : (data.aiStatus.visionConfigured || dsCanTest) &&
          !originWarnings.vision;

  const effectiveDsBaseDraft = getEffectiveDraftPlainValue(
    "DEEPSEEK_BASE_URL",
    data,
    plainDrafts
  );
  const activeCustomPreset = findPresetByBaseUrl(effectiveDsBaseDraft);

  const showSaveBar =
    data.editable &&
    activeSection !== "data" &&
    (dirtyStats.dirty || Boolean(saveToastText) || Boolean(saveError));

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      {desktopTopBar}
      {mobileTopBar}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Left Nav */}
        <nav
          aria-label="设置分区"
          className="hidden w-52 shrink-0 flex-col space-y-0.5 border-r border-line bg-surface/40 p-2 md:flex"
        >
          {navItems.map(({ id, label, Icon, warning }) => {
            const active = activeSection === id;
            const dirtyCount = dirtyStats.sectionDirtyCounts[id];
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setActiveSection(id)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                  active
                    ? "bg-hover font-medium text-fg"
                    : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon
                    className={cn(
                      "size-4 shrink-0",
                      active ? "text-fg-secondary" : "text-fg-subtle"
                    )}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                  {warning && (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-warning-fg"
                      aria-hidden="true"
                    />
                  )}
                </span>
                {dirtyCount > 0 && (
                  <span className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-accent-fg">
                    {dirtyCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Mobile Settings Root List */}
        {!mobileDetailOpen && (
          <div className="min-h-0 flex-1 overflow-y-auto md:hidden">
            <div className="divide-y divide-line border-b border-line">
              {navItems.map(({ id, label, Icon, statusText, warning }) => {
                const dirtyCount = dirtyStats.sectionDirtyCounts[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveSection(id);
                      setMobileDetailOpen(true);
                    }}
                    className="flex h-14 w-full items-center justify-between gap-3 px-4 text-left transition-colors hover:bg-hover-subtle active:bg-hover"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Icon
                        className="size-4 shrink-0 text-fg-subtle"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-fg">
                            {label}
                          </span>
                          {warning && (
                            <span
                              className="size-1.5 shrink-0 rounded-full bg-warning-fg"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <div className="truncate text-xs tabular-nums text-fg-subtle">
                          {statusText}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {dirtyCount > 0 && (
                        <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-accent-fg">
                          {dirtyCount}
                        </span>
                      )}
                      <ChevronRight
                        className="size-4 text-fg-subtle"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 border-y border-line px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="text-[13px] text-fg-secondary">外观主题</span>
                <SegmentedControl<ThemeMode>
                  ariaLabel="外观主题"
                  size="sm"
                  value={themeMode}
                  onChange={setTheme}
                  items={THEME_ITEMS}
                />
              </div>
            </div>

            {(onOpenGuide || onOpenAbout || onReplayTour) && (
              <div className="mt-6 divide-y divide-line border-y border-line">
                {onOpenGuide && (
                  <button
                    type="button"
                    onClick={onOpenGuide}
                    className="flex h-12 w-full items-center justify-between gap-3 px-4 text-left text-[13px] text-fg-secondary transition-colors hover:bg-hover-subtle"
                  >
                    <span className="flex items-center gap-3">
                      <BookOpen className="size-4 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
                      <span>使用文档</span>
                    </span>
                    <ChevronRight className="size-4 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
                {onOpenAbout && (
                  <button
                    type="button"
                    onClick={onOpenAbout}
                    className="flex h-12 w-full items-center justify-between gap-3 px-4 text-left text-[13px] text-fg-secondary transition-colors hover:bg-hover-subtle"
                  >
                    <span className="flex items-center gap-3">
                      <Shield className="size-4 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
                      <span>关于与隐私</span>
                    </span>
                    <ChevronRight className="size-4 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
                {onReplayTour && (
                  <button
                    type="button"
                    onClick={onReplayTour}
                    className="flex h-12 w-full items-center justify-between gap-3 px-4 text-left text-[13px] text-fg-secondary transition-colors hover:bg-hover-subtle"
                  >
                    <span className="flex items-center gap-3">
                      <Compass className="size-4 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
                      <span>重看新手引导</span>
                    </span>
                    <ChevronRight className="size-4 text-fg-subtle" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Right / Detail Content Area */}
        <div
          ref={contentScrollRef}
          className={cn(
            "min-h-0 flex-1 overflow-y-auto px-4 py-5 md:block md:px-8",
            mobileDetailOpen
              ? showSaveBar
                ? "block"
                : "block max-md:pb-safe"
              : "hidden"
          )}
        >
          <div className="max-w-2xl space-y-6">
            {/* Inline feedback / restart notice */}
            {inlineToast && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-2 text-xs text-fg-secondary"
              >
                <CheckCircle2 className="size-3.5 shrink-0 text-success-fg" strokeWidth={1.75} aria-hidden="true" />
                <span>{inlineToast}</span>
              </div>
            )}

            {data.requiresRestart && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-fg">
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

            {data.requiresBrowserRestart && !isAndroid && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-fg">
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
                className="flex items-start justify-between gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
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
            <fieldset disabled={saving} className={activeSection === "ai" ? "min-w-0 space-y-5" : "hidden"}>
              <div className="space-y-1 border-b border-line pb-3">
                <h2 className="hidden text-sm font-medium text-fg md:block">
                  AI 服务配置
                </h2>
                <div className="flex items-center gap-2 text-xs text-fg-secondary">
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
                      : "还没填写 AI 钥匙"}
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                <SegmentedControl<AiProviderPreset>
                  ariaLabel="选择 AI 服务"
                  value={providerPreset}
                  onChange={handleProviderPresetChange}
                  items={PROVIDER_ITEMS}
                  disabled={readOnly}
                />

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-fg-subtle">
                      一把钥匙即可完成文字分析和看懂截图
                    </span>
                    <a
                      href={DEEPSEEK_KEY_URL}
                      onClick={(e) => {
                        e.preventDefault();
                        void openExternalUrl(DEEPSEEK_KEY_URL);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] text-accent-fg transition-opacity hover:opacity-80"
                    >
                      <span>去哪里获取？</span>
                      <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
                    </a>
                  </div>

                  <SecretField
                    label="AI 钥匙"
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
                    originChangedWarning={originWarnings.deepseek}
                    plainCopy
                  />

                  <ConnectionTestCard
                    target="deepseek"
                    configured={dsConfigured}
                    canTestOverride={dsCanTest}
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
                </div>

                {providerPreset === "custom" && (
                  <div className="space-y-4 border-t border-line pt-4">
                    <div className="space-y-2">
                      <div className="text-[11px] text-fg-subtle">快速选择常用服务</div>
                      <div className="flex flex-wrap gap-1.5">
                        {COMPATIBLE_PROVIDER_PRESETS.map((preset) => {
                          const selected = activeCustomPreset?.id === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              disabled={readOnly}
                              onClick={() => {
                                handleSetPlainDraft(
                                  "DEEPSEEK_BASE_URL",
                                  preset.baseUrl
                                );
                                handleSetPlainDraft(
                                  "DEEPSEEK_CHAT_MODEL",
                                  preset.model
                                );
                              }}
                              className={cn(
                                "rounded-md border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:opacity-50",
                                selected
                                  ? "border-accent/60 bg-accent/10 font-medium text-fg"
                                  : "border-line bg-surface-2/50 text-fg-muted hover:bg-hover hover:text-fg"
                              )}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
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
                      <EnvTextField
                        label="模型名称"
                        envKey="DEEPSEEK_CHAT_MODEL"
                        state={data.values.DEEPSEEK_CHAT_MODEL}
                        draftValue={plainDrafts.DEEPSEEK_CHAT_MODEL}
                        onChange={(next) =>
                          handleSetPlainDraft("DEEPSEEK_CHAT_MODEL", next)
                        }
                        mono
                        disabled={readOnly}
                        hideEnvKey
                      />
                    </div>
                  </div>
                )}

                {/* Collapsed More Options */}
                <details className="border-t border-line pt-3">
                  <summary className="cursor-pointer select-none text-xs font-medium text-fg-muted hover:text-fg">
                    更多选项
                  </summary>
                  <div className="mt-4 space-y-5">
                    <div className="grid gap-4 md:grid-cols-2">
                      {providerPreset === "deepseek" && (
                        <EnvTextField
                          label="日常对话模型"
                          envKey="DEEPSEEK_CHAT_MODEL"
                          state={data.values.DEEPSEEK_CHAT_MODEL}
                          draftValue={plainDrafts.DEEPSEEK_CHAT_MODEL}
                          onChange={(next) =>
                            handleSetPlainDraft("DEEPSEEK_CHAT_MODEL", next)
                          }
                          mono
                          disabled={readOnly}
                          hideEnvKey
                          presets={[{ value: "deepseek-chat" }]}
                        />
                      )}
                      <EnvTextField
                        label="深度分析模型"
                        envKey="DEEPSEEK_REASONER_MODEL"
                        state={data.values.DEEPSEEK_REASONER_MODEL}
                        draftValue={plainDrafts.DEEPSEEK_REASONER_MODEL}
                        onChange={(next) =>
                          handleSetPlainDraft("DEEPSEEK_REASONER_MODEL", next)
                        }
                        mono
                        disabled={readOnly}
                        hideEnvKey
                        presets={[
                          { value: "deepseek-chat", note: "快" },
                          { value: "deepseek-reasoner", note: "深度" },
                        ]}
                      />
                      <EnvTextField
                        label="默认看图模型"
                        envKey="DEEPSEEK_VISION_MODEL"
                        state={data.values.DEEPSEEK_VISION_MODEL}
                        draftValue={plainDrafts.DEEPSEEK_VISION_MODEL}
                        onChange={(next) =>
                          handleSetPlainDraft("DEEPSEEK_VISION_MODEL", next)
                        }
                        mono
                        disabled={readOnly}
                        hideEnvKey
                        presets={[{ value: "deepseek-flash" }]}
                      />
                      {providerPreset === "deepseek" && (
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
                      )}
                    </div>

                    <div className="space-y-4 border-t border-line pt-4">
                      <div className="space-y-0.5">
                        <h3 className="text-xs font-medium text-fg-secondary">
                          单独的看图服务
                        </h3>
                        <p className="text-[11px] text-fg-subtle">
                          默认共用上面的服务。想换别的看图服务时再填写。
                        </p>
                      </div>

                      <SecretField
                        label="看图服务钥匙"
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
                        placeholder="留空则共用上面的钥匙"
                        originChangedWarning={originWarnings.vision}
                        plainCopy
                      />

                      <div className="grid gap-4 md:grid-cols-2">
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
                          label="看图模型名称"
                          envKey="VISION_MODEL"
                          state={data.values.VISION_MODEL}
                          draftValue={plainDrafts.VISION_MODEL}
                          onChange={(next) =>
                            handleSetPlainDraft("VISION_MODEL", next)
                          }
                          placeholder={
                            data.values.DEEPSEEK_VISION_MODEL.effectiveValue
                          }
                          mono
                          disabled={readOnly}
                          hideEnvKey
                        />
                      </div>

                      <ConnectionTestCard
                        target="vision"
                        configured={data.aiStatus.visionConfigured}
                        canTestOverride={visionCanTest}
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
                    </div>
                  </div>
                </details>
              </div>
            </fieldset>

            {/* Section 2: 社媒采集与浏览器 */}
            <div className={activeSection === "collector" ? "min-w-0 space-y-6" : "hidden"}>
              <div className="space-y-3 border-b border-line pb-5">
                <h2 className="hidden text-sm font-medium text-fg md:block">
                  {isAndroid ? "社媒采集与网页" : "社媒采集与浏览器"}
                </h2>

                {isAndroid ? (
                  <div className="flex items-center gap-2 text-xs text-fg-secondary">
                    <span className="size-1.5 shrink-0 rounded-full bg-success-fg" aria-hidden="true" />
                    <span>
                      使用系统内置网页
                      {effectiveDebugMode && data.browserStatus.webviewVersion ? (
                        <span className="ml-1.5 tabular-nums text-fg-subtle">
                          · WebView {data.browserStatus.webviewVersion}
                        </span>
                      ) : effectiveDebugMode && data.browserStatus.browserName ? (
                        <span className="ml-1.5 tabular-nums text-fg-subtle">
                          · {data.browserStatus.browserName}
                        </span>
                      ) : null}
                    </span>
                  </div>
                ) : data.browserStatus.available ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-fg-secondary">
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
                    <div className="flex items-start gap-2 text-xs">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                      <div className="space-y-0.5">
                        <div className="font-medium text-fg">
                          没找到 Chrome 或 Edge
                        </div>
                        <p className="text-fg-muted">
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
                        className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs text-accent-fg transition-colors hover:bg-hover"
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
                        className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs text-accent-fg transition-colors hover:bg-hover"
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

              <SocialDeepDiveSection
                variant="panel"
                onJumpToVision={() => jumpToSection("ai")}
                envSaveVersion={envSaveVersion}
              />
            </div>

            {/* Section 3: 数据与安全 */}
            <div className={activeSection === "data" ? "min-w-0 space-y-6" : "hidden"}>
              <h2 className="hidden text-sm font-medium text-fg md:block">
                数据与安全
              </h2>

              {/* Privacy & App Lock */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-fg-secondary">隐私与锁屏</div>
                <div className="divide-y divide-line border-y border-line">
                  <div className="py-4">
                    <Switch
                      id="settings-privacy-blur"
                      checked={privacyBlur}
                      onChange={(next) => onTogglePrivacyBlur?.(next)}
                      label="防窥模糊"
                      description={
                        isAndroid
                          ? "遮罩联系人与敏感文字，轻点临时清晰"
                          : "遮罩联系人与敏感文字，悬停时临时清晰（Alt + P）"
                      }
                    />
                  </div>

                  <div className="space-y-3 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[13px] font-medium text-fg">
                          应用锁
                        </div>
                        <p className="text-xs text-fg-muted">
                          {lockState?.enabled
                            ? "已开启 4–6 位数字密码锁"
                            : "打开或切回前台时要求输入数字密码"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {lockState?.enabled ? (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={KeyRound}
                              onClick={() => {
                                setPinModalMode("change");
                                setPinModalOpen(true);
                              }}
                            >
                              改密
                            </Button>
                            {onLockNow && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={Lock}
                                onClick={onLockNow}
                              >
                                立即锁定
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setPinModalMode("disable");
                                setPinModalOpen(true);
                              }}
                            >
                              关闭
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={Lock}
                            onClick={() => {
                              setPinModalMode("enable");
                              setPinModalOpen(true);
                            }}
                          >
                            开启
                          </Button>
                        )}
                      </div>
                    </div>

                    {lockState?.enabled && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <span className="text-xs text-fg-muted">切后台自动锁定</span>
                        <SegmentedControl<AutoLockPolicy>
                          ariaLabel="切后台自动锁定"
                          size="sm"
                          value={lockState.autoLockPolicy}
                          items={AUTO_LOCK_ITEMS}
                          onChange={(nextPolicy) => {
                            if (updatingLock) return;
                            setUpdatingLock(true);
                            void (async () => {
                              try {
                                const res = await apiFetch("/api/settings/lock", {
                                  method: "PUT",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ autoLockPolicy: nextPolicy }),
                                });
                                if (res.ok) {
                                  const updated = (await res.json()) as PrivacyLockPublicState;
                                  onLockStateChange?.(updated);
                                } else {
                                  showInlineToast("保存失败，稍后再试");
                                }
                              } catch {
                                showInlineToast("保存失败，稍后再试");
                              } finally {
                                setUpdatingLock(false);
                              }
                            })();
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {isAndroid && (
                    <div className="py-4">
                      <Switch
                        id="settings-android-privacy-screen"
                        checked={lockState?.privacyScreenEnabled !== false}
                        disabled={updatingLock}
                        onChange={(next) => {
                          if (updatingLock) return;
                          setUpdatingLock(true);
                          void (async () => {
                            try {
                              const res = await apiFetch("/api/settings/lock", {
                                method: "PUT",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ privacyScreenEnabled: next }),
                              });
                              if (res.ok) {
                                const updated = (await res.json()) as PrivacyLockPublicState;
                                onLockStateChange?.(updated);
                              } else {
                                showInlineToast("保存失败，稍后再试");
                              }
                            } catch {
                              showInlineToast("保存失败，稍后再试");
                            } finally {
                              setUpdatingLock(false);
                            }
                          })();
                        }}
                        label="防截屏与录屏"
                        description="在系统切换器与截图中隐藏界面内容"
                      />
                    </div>
                  )}
                </div>
              </div>

              <BackupMigrationSection
                lastBackupExportAt={effectiveLastBackupExportAt}
                runtimePlatform={effectivePlatform}
                canClearApiKeys={data.editable}
                onBackupChanged={async () => {
                  await fetchAppSettings();
                  await onBackupChanged?.();
                }}
                onWorkspaceReset={onWorkspaceReset}
                onToast={showInlineToast}
              />

              <PinSetupModal
                open={pinModalOpen}
                mode={pinModalMode}
                onClose={() => setPinModalOpen(false)}
                onUpdated={(next) => {
                  onLockStateChange?.(next);
                  showInlineToast(
                    pinModalMode === "disable"
                      ? "已关闭应用锁"
                      : pinModalMode === "change"
                        ? "已修改解锁密码"
                        : "已开启应用锁"
                  );
                }}
              />
            </div>

            {/* Section 4: 高级 / 调试 */}
            <div className={activeSection === "advanced" ? "min-w-0 space-y-6" : "hidden"}>
              <h2 className="hidden border-b border-line pb-3 text-sm font-medium text-fg md:block">
                高级 / 调试
              </h2>

              <div className="divide-y divide-line border-b border-line">
                {/* Theme Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-fg">外观主题</div>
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

                {/* Debug Mode Switch */}
                <div className="py-5">
                  <Switch
                    id="settings-debug-mode"
                    checked={effectiveDebugMode}
                    disabled={savingDebugMode}
                    onChange={(next) => void handleToggleDebugMode(next)}
                    label="调试模式"
                    description="显示采集运行记录，并可打开可见窗口排查问题"
                  />
                </div>

                {/* Local Data Folder */}
                <div className="flex flex-wrap items-center justify-between gap-3 py-5">
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-medium text-fg">
                      本地数据文件夹
                    </div>
                    {isAndroid ? (
                      <p className="text-xs text-fg-muted">应用私有存储</p>
                    ) : (
                      <>
                        <p className="break-words font-mono text-[11px] text-fg-muted [overflow-wrap:anywhere]">
                          {shortenPathForDisplay(
                            data.dataRootDir || data.resolvedPaths.uploadDir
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
                    >
                      打开文件夹
                    </Button>
                  )}
                </div>

                {/* Manual browser executable path (Desktop/Web only) */}
                {!isAndroid && (
                  <fieldset disabled={saving} className="min-w-0 py-5">
                    <details>
                      <summary className="cursor-pointer select-none text-xs font-medium text-fg-muted hover:text-fg">
                        手动指定浏览器
                      </summary>
                      <div className="mt-4 space-y-4">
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

                {/* Developer Options (Web-only) */}
                {isWeb && (
                  <fieldset disabled={saving} className="min-w-0 py-5">
                    <details>
                      <summary className="cursor-pointer select-none text-xs font-medium text-fg-muted hover:text-fg">
                        开发者选项
                      </summary>
                      <div className="mt-4 space-y-4">
                        {!data.editable && (
                          <div className="rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-fg">
                            已锁定只读模式（<code className="font-mono">NEWMEET_WEB_ENV_EDIT=false</code>），请手动编辑 <code className="font-mono">.env.local</code>。
                          </div>
                        )}
                        {!data.accessContext.isLoopbackHost && !nonLoopbackDismissed && (
                          <div className="flex items-center justify-between gap-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-fg">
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
                          当前 Web 模式配置写入本机 <code className="font-mono">.env.local</code>。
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
                            data.resolvedPaths.activeDatabasePath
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
              </div>

              <div className="pt-1 text-xs tabular-nums text-fg-subtle">
                NewMeet v{APP_VERSION}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fixed Bottom Save Bar */}
      {showSaveBar &&
        (saveToastText && !dirtyStats.dirty ? (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "flex shrink-0 items-center gap-2 border-t border-line bg-surface px-5 py-3 text-xs text-success-fg",
              mobileDetailOpen && "max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            )}
          >
            <CheckCircle2 className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="font-medium">{saveToastText}</span>
          </div>
        ) : (
          <div
            className={cn(
              "flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3",
              mobileDetailOpen && "max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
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
                  · 改服务地址需重填或清除 AI 钥匙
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
