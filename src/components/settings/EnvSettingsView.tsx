"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  AppWindow,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Eye,
  Globe,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { SettingsSectionId } from "@/lib/settings-nav";
import type {
  EnvConnectionTestResponse,
  EnvConnectionTestTargetResult,
  EnvPlainKey,
  EnvSecretFieldUpdate,
  EnvSecretKey,
  EnvSettingsResponse,
  EnvSettingsUpdatePayload,
} from "@/types/domain";
import { ConnectionTestCard } from "./ConnectionTestCard";
import { EnvTextField } from "./EnvTextField";
import { SecretField } from "./SecretField";
import { SettingsSection } from "./SettingsSection";
import { SocialDeepDiveSection } from "./SocialDeepDiveSection";

interface EnvSettingsViewProps {
  focusSection: SettingsSectionId | null;
  onFocusHandled?: () => void;
  onSaved: () => Promise<void> | void;
  onDirtyChange?: (dirty: boolean) => void;
  onBack?: () => void;
}

const SECTION_PLAIN_KEYS: Record<SettingsSectionId, EnvPlainKey[]> = {
  deepseek: [
    "DEEPSEEK_BASE_URL",
    "DEEPSEEK_CHAT_MODEL",
    "DEEPSEEK_REASONER_MODEL",
    "DEEPSEEK_VISION_MODEL",
  ],
  vision: ["VISION_BASE_URL", "VISION_MODEL"],
  browser: ["SOCIAL_BROWSER_EXECUTABLE_PATH", "SOCIAL_BROWSER_DATA_DIR"],
  social: [],
  storage: ["DATABASE_PATH", "UPLOAD_DIR"],
};

const INITIAL_SECRET_DRAFTS: Record<EnvSecretKey, EnvSecretFieldUpdate> = {
  DEEPSEEK_API_KEY: { mode: "keep" },
  VISION_API_KEY: { mode: "keep" },
};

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

function shortenPathForDisplay(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.length <= 54) return trimmed;
  const sep = trimmed.includes("\\") ? "\\" : "/";
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 3) return trimmed;
  return `${parts[0]}${sep}…${sep}${parts.slice(-2).join(sep)}`;
}

function getPreferredScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined") return "auto";
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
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

function hasSectionNonDefaultValues(
  section: SettingsSectionId,
  data: EnvSettingsResponse,
  plainDrafts: Partial<Record<EnvPlainKey, string | null>>
): boolean {
  return SECTION_PLAIN_KEYS[section].some((key) => {
    const draft = plainDrafts[key];
    if (draft === null) return false;
    const field = data.values[key];
    if (draft !== undefined) {
      return draft.trim() !== "" && draft.trim() !== field.defaultValue;
    }
    return field.value !== "" && field.value !== field.defaultValue;
  });
}

export function EnvSettingsView({
  focusSection,
  onFocusHandled,
  onSaved,
  onDirtyChange,
  onBack,
}: EnvSettingsViewProps) {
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

  const [expandedSections, setExpandedSections] = useState<
    Record<SettingsSectionId, boolean>
  >({
    deepseek: true,
    vision: false,
    browser: false,
    social: false,
    storage: false,
  });
  const initializedExpandRef = useRef(false);

  const [highlightedSection, setHighlightedSection] =
    useState<SettingsSectionId | null>(null);
  const [autoFocusDeepseekKey, setAutoFocusDeepseekKey] = useState(false);
  const [resetNonce, setResetNonce] = useState(0);
  const [focusKeyRequest, setFocusKeyRequest] = useState<{
    key: EnvSecretKey;
    nonce: number;
  }>({ key: "DEEPSEEK_API_KEY", nonce: 0 });

  const [nonLoopbackDismissed, setNonLoopbackDismissed] = useState(false);
  const [envSaveVersion, setEnvSaveVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveSuccessVisible, setSaveSuccessVisible] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [closingBrowser, setClosingBrowser] = useState(false);
  const [browserCloseError, setBrowserCloseError] = useState<string | null>(null);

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

  const sectionRefs = useRef<Record<SettingsSectionId, HTMLElement | null>>({
    deepseek: null,
    vision: null,
    browser: null,
    social: null,
    storage: null,
  });
  const restartBannerRef = useRef<HTMLDivElement | null>(null);
  const saveSuccessTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (saveSuccessTimerRef.current) {
        window.clearTimeout(saveSuccessTimerRef.current);
      }
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const applyInitialExpansion = useCallback((next: EnvSettingsResponse) => {
    if (initializedExpandRef.current) return;
    initializedExpandRef.current = true;
    const anyVisionConfigured =
      next.secrets.VISION_API_KEY.configured ||
      Boolean(next.values.VISION_BASE_URL.value) ||
      Boolean(next.values.VISION_MODEL.value);
    setExpandedSections({
      deepseek: true,
      vision: anyVisionConfigured,
      browser: !next.browserStatus.available,
      social: false,
      storage: false,
    });
  }, []);

  const fetchSettings = useCallback(
    async (options?: { signal?: AbortSignal; silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const res = await fetch("/api/settings/env", {
          cache: "no-store",
          signal: options?.signal,
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.error || "读取环境设置失败");
        }
        if (options?.signal?.aborted || !mountedRef.current) return;
        const payload = body as EnvSettingsResponse;
        setData(payload);
        applyInitialExpansion(payload);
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
          setLoadError(err instanceof Error ? err.message : "读取环境设置失败");
        }
      } finally {
        if (!options?.signal?.aborted && mountedRef.current && !options?.silent) {
          setLoading(false);
        }
      }
    },
    [applyInitialExpansion]
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchSettings({ signal: controller.signal });
    return () => controller.abort();
  }, [fetchSettings]);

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

    const deepseekDirty =
      secretDrafts.DEEPSEEK_API_KEY.mode !== "keep" ||
      SECTION_PLAIN_KEYS.deepseek.some((k) => dirtyPlainKeys.has(k));

    const visionOwnDirty =
      secretDrafts.VISION_API_KEY.mode !== "keep" ||
      SECTION_PLAIN_KEYS.vision.some((k) => dirtyPlainKeys.has(k));

    const dbPathDirty = dirtyPlainKeys.has("DATABASE_PATH");

    const sectionDirtyCounts: Record<SettingsSectionId, number> = {
      deepseek:
        (secretDrafts.DEEPSEEK_API_KEY.mode !== "keep" ? 1 : 0) +
        SECTION_PLAIN_KEYS.deepseek.filter((k) => dirtyPlainKeys.has(k)).length,
      vision:
        (secretDrafts.VISION_API_KEY.mode !== "keep" ? 1 : 0) +
        SECTION_PLAIN_KEYS.vision.filter((k) => dirtyPlainKeys.has(k)).length,
      browser: SECTION_PLAIN_KEYS.browser.filter((k) => dirtyPlainKeys.has(k)).length,
      social: 0,
      storage: SECTION_PLAIN_KEYS.storage.filter((k) => dirtyPlainKeys.has(k)).length,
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

  // Warn before page reload/close when there are unsaved changes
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

  const runConnectionTest = useCallback(
    async (target: "deepseek" | "vision") => {
      setTestingTarget(target);
      setTestRateLimitErrors((prev) => ({ ...prev, [target]: null }));
      try {
        const res = await fetch("/api/settings/env/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target }),
        });
        const body = await res.json().catch(() => ({}));
        if (!mountedRef.current) return;
        if (res.status === 429) {
          setTestRateLimitErrors((prev) => ({
            ...prev,
            [target]: body.error || "连接测试请求过于频繁，请稍候再试。",
          }));
          return;
        }
        if (!res.ok) {
          setTestRateLimitErrors((prev) => ({
            ...prev,
            [target]: body.error || "连接测试失败，请稍后重试。",
          }));
          return;
        }
        const typed = body as EnvConnectionTestResponse;
        const targetResult = typed[target] ?? null;
        setTestResults((prev) => ({
          ...prev,
          [target]: targetResult,
        }));
      } catch {
        if (!mountedRef.current) return;
        setTestRateLimitErrors((prev) => ({
          ...prev,
          [target]: "网络请求异常，未能完成连接测试。",
        }));
      } finally {
        if (mountedRef.current) {
          setTestingTarget((curr) => (curr === target ? null : curr));
        }
      }
    },
    []
  );

  const jumpToSection = useCallback((section: SettingsSectionId) => {
    setExpandedSections((prev) => ({ ...prev, [section]: true }));
    setHighlightedSection(section);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setHighlightedSection(null);
      }
    }, 1500);
    window.setTimeout(() => {
      const sectionEl = sectionRefs.current[section];
      if (!sectionEl) return;
      sectionEl.scrollIntoView({
        behavior: getPreferredScrollBehavior(),
        block: "start",
      });
      sectionEl
        .querySelector<HTMLButtonElement>("h2 button")
        ?.focus({ preventScroll: true });
    }, 50);
  }, []);

  // Deep-link focus handling
  useEffect(() => {
    if (!focusSection || !data) return;

    jumpToSection(focusSection);

    if (
      focusSection === "deepseek" &&
      !data.secrets.DEEPSEEK_API_KEY.configured &&
      data.editable
    ) {
      setAutoFocusDeepseekKey(true);
    }

    onFocusHandled?.();
  }, [focusSection, data, onFocusHandled, jumpToSection]);

  // Clear one-shot autoFocus flag after first trigger
  useEffect(() => {
    if (!autoFocusDeepseekKey) return;
    const t = window.setTimeout(() => setAutoFocusDeepseekKey(false), 300);
    return () => window.clearTimeout(t);
  }, [autoFocusDeepseekKey]);

  const handleSave = useCallback(async () => {
    if (!data || !data.editable || !dirtyStats.dirty || saving) return;

    setSaving(true);
    setSaveError(null);
    setSaveSuccessVisible(false);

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
    if (Object.keys(valuesPayload).length > 0) {
      payload.values = valuesPayload;
    }

    try {
      const res = await fetch("/api/settings/env", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = typeof body.code === "string" ? body.code : "";
        if (code === "api_key_required_on_base_url_change") {
          const msg = String(body.error || "");
          const isVision = msg.includes("VISION_BASE_URL");
          const targetSection: SettingsSectionId = isVision ? "vision" : "deepseek";
          const targetSecretKey: EnvSecretKey = isVision
            ? "VISION_API_KEY"
            : "DEEPSEEK_API_KEY";
          setExpandedSections((prev) => ({ ...prev, [targetSection]: true }));
          setFocusKeyRequest((prev) => ({
            key: targetSecretKey,
            nonce: prev.nonce + 1,
          }));
          window.setTimeout(() => {
            const el = document.getElementById(
              `env-secret-wrapper-${targetSecretKey}`
            );
            el?.scrollIntoView({
              behavior: getPreferredScrollBehavior(),
              block: "center",
            });
          }, 60);
          setSaveError(
            msg ||
              "修改 Base URL 的域名或端口时，请同时重新输入或清除对应的 API Key。"
          );
        } else {
          setSaveError(body.error || "保存环境设置失败");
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

      setSaveSuccessVisible(true);
      setEnvSaveVersion((v) => v + 1);
      if (saveSuccessTimerRef.current) {
        window.clearTimeout(saveSuccessTimerRef.current);
      }
      saveSuccessTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setSaveSuccessVisible(false);
        }
      }, 2500);

      await onSaved();

      // Auto connection test when DEEPSEEK_API_KEY is newly configured or rotated
      if (
        updated.secrets.DEEPSEEK_API_KEY.configured &&
        (!prevDsConfigured || deepseekKeyChanged)
      ) {
        void runConnectionTest("deepseek");
      }
    } catch {
      if (mountedRef.current) {
        setSaveError("网络请求失败，未能保存环境设置。");
      }
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }, [data, dirtyStats.dirty, saving, secretDrafts, plainDrafts, onSaved, runConnectionTest]);

  // Ctrl/Cmd + S shortcut (always prevent browser Save Page dialog while editable)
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

  const handleResetSection = (section: SettingsSectionId) => {
    setPlainDrafts((prev) => {
      const next = { ...prev };
      for (const key of SECTION_PLAIN_KEYS[section]) {
        const field = data?.values[key];
        if (!field) continue;
        if (field.value === "" && field.source === "default") {
          delete next[key];
        } else {
          next[key] = null;
        }
      }
      return next;
    });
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
      const res = await fetch("/api/social-collect/browser/close", {
        method: "POST",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBrowserCloseError(body.error || "关闭内建浏览器失败，请稍后重试。");
        return;
      }
      await fetchSettings({ silent: true });
    } catch {
      if (mountedRef.current) {
        setBrowserCloseError("网络请求失败，无法关闭内建浏览器。");
      }
    } finally {
      if (mountedRef.current) {
        setClosingBrowser(false);
      }
    }
  };

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-4xl space-y-5 pb-28">
        <div className="space-y-2">
          <div className="h-7 w-48 rounded-lg bg-white/[0.06] motion-safe:animate-pulse" />
          <div className="h-4 w-72 rounded-md bg-white/[0.04] motion-safe:animate-pulse" />
        </div>
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-24 rounded-2xl border border-white/10 bg-[#12151e] motion-safe:animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <div className="mx-auto max-w-4xl py-16">
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-6 py-10 text-center">
          <AlertCircle className="h-7 w-7 text-rose-400" />
          <div className="text-sm font-medium text-rose-100">{loadError}</div>
          <button
            type="button"
            onClick={() => void fetchSettings()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/25"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试加载
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const readOnly = !data.editable;

  const deepseekSubtitle = data.secrets.DEEPSEEK_API_KEY.configured
    ? `${data.values.DEEPSEEK_CHAT_MODEL.effectiveValue} · ${data.values.DEEPSEEK_REASONER_MODEL.effectiveValue}`
    : "尚未配置 DEEPSEEK_API_KEY，推演与画像生成暂不可用";

  const visionAnyConfigured =
    data.secrets.VISION_API_KEY.configured ||
    Boolean(data.values.VISION_BASE_URL.value) ||
    Boolean(data.values.VISION_MODEL.value);

  const visionSubtitle = visionAnyConfigured
    ? `${data.aiStatus.visionModel} · ${data.aiStatus.visionBaseUrl}`
    : `默认复用 DeepSeek · ${data.values.DEEPSEEK_VISION_MODEL.effectiveValue}`;

  const browserBadge = data.browserStatus.windowOpen ? (
    <span className="rounded-md border border-indigo-400/30 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200">
      浏览器窗口运行中
    </span>
  ) : data.browserStatus.available ? (
    <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
      已探测 · {data.browserStatus.browserName || "Chromium"}
    </span>
  ) : (
    <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
      未找到可用浏览器
    </span>
  );

  const browserSubtitle = data.browserStatus.available
    ? shortenPathForDisplay(
        data.browserStatus.executablePath || data.browserStatus.dataDir
      )
    : data.browserStatus.hint || "请安装 Chrome / Edge 或手动指定路径";

  const storageSubtitle = `${data.values.DATABASE_PATH.effectiveValue} · ${data.values.UPLOAD_DIR.effectiveValue}`;

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-28">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="mb-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 -ml-2 text-xs text-zinc-400 transition hover:bg-white/[0.05] hover:text-zinc-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回上一页
            </button>
          )}
          <h1 className="text-xl font-semibold tracking-tight text-white">
            环境与模型设置
          </h1>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-emerald-400/90">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="break-words [overflow-wrap:anywhere]">
              环境密钥写入 <code className="font-mono">.env.local</code>（已
              gitignore）· 应用偏好保存在本地数据库
            </span>
          </div>
        </div>
      </div>

      {/* Status & Safety Banners */}
      {!data.editable && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>
            当前服务已通过 <code className="font-mono">NEWMEET_WEB_ENV_EDIT=false</code>{" "}
            锁定网页端修改，以下配置为只读。
          </span>
        </div>
      )}

      {!data.accessContext.isLoopbackHost && !nonLoopbackDismissed && (
        <div className="flex items-start justify-between gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-4 py-3 text-xs text-amber-200">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              当前正通过非本机地址访问 NewMeet。本项目无内置登录鉴权，局域网/公网监听建议配合鉴权反代或设置{" "}
              <code className="font-mono">NEWMEET_WEB_ENV_EDIT=false</code>。
            </span>
          </div>
          <button
            type="button"
            onClick={() => setNonLoopbackDismissed(true)}
            aria-label="关闭提醒"
            className="shrink-0 rounded p-0.5 text-amber-300/80 transition hover:bg-amber-500/20 hover:text-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {data.requiresRestart && (
        <div
          ref={restartBannerRef}
          className="scroll-mt-6 flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/[0.09] px-4 py-3 text-xs text-amber-100"
        >
          <RotateCw className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="min-w-0 space-y-1">
            <div className="font-medium">部分配置需要重启服务后生效</div>
            {data.restartReasons.length > 0 && (
              <ul className="list-inside list-disc space-y-0.5 break-words text-amber-200/90 [overflow-wrap:anywhere]">
                {data.restartReasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {data.requiresBrowserRestart && (
        <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/[0.09] px-4 py-3 text-xs text-amber-100">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <AppWindow className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="min-w-0 space-y-1">
                <div className="font-medium">内建浏览器需关闭重开后应用新配置</div>
                {data.browserRestartReasons.length > 0 && (
                  <ul className="list-inside list-disc space-y-0.5 break-words text-amber-200/90 [overflow-wrap:anywhere]">
                    {data.browserRestartReasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={closingBrowser}
              onClick={() => void handleCloseBrowser()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1.5 text-[11px] font-medium text-amber-100 transition hover:bg-amber-500/30 disabled:opacity-50"
            >
              {closingBrowser && (
                <Loader2 className="h-3 w-3 motion-safe:animate-spin" />
              )}
              关闭内建浏览器
            </button>
          </div>
          {browserCloseError && (
            <div className="break-words pl-6 text-[11px] text-rose-300 [overflow-wrap:anywhere]">
              {browserCloseError}
            </div>
          )}
        </div>
      )}

      {data.warnings.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-white/15 bg-white/[0.03] px-4 py-3 text-xs text-zinc-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <ul className="min-w-0 list-inside list-disc space-y-1 break-words [overflow-wrap:anywhere]">
            {data.warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span className="break-words [overflow-wrap:anywhere]">{saveError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            aria-label="关闭错误提示"
            className="shrink-0 rounded p-0.5 text-rose-300/80 transition hover:bg-rose-500/20 hover:text-rose-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <fieldset disabled={saving} className="min-w-0 space-y-5">
      {/* Group 1: DeepSeek Core Models */}
      <SettingsSection
        id="deepseek"
        sectionRef={(el) => {
          sectionRefs.current.deepseek = el;
        }}
        icon={<Cpu className="h-4 w-4 text-indigo-400" />}
        title="DeepSeek 核心模型"
        subtitle={deepseekSubtitle}
        dirtyCount={dirtyStats.sectionDirtyCounts.deepseek}
        badge={
          data.secrets.DEEPSEEK_API_KEY.configured ? (
            <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
              已就绪
            </span>
          ) : (
            <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
              待配置
            </span>
          )
        }
        expanded={expandedSections.deepseek}
        onToggle={() =>
          setExpandedSections((prev) => ({ ...prev, deepseek: !prev.deepseek }))
        }
        highlighted={highlightedSection === "deepseek"}
        canResetSection={
          !readOnly && hasSectionNonDefaultValues("deepseek", data, plainDrafts)
        }
        onResetSection={() => handleResetSection("deepseek")}
      >
        <SecretField
          label="API Key"
          envKey="DEEPSEEK_API_KEY"
          state={data.secrets.DEEPSEEK_API_KEY}
          draft={secretDrafts.DEEPSEEK_API_KEY}
          onChange={(next) =>
            setSecretDrafts((prev) => ({ ...prev, DEEPSEEK_API_KEY: next }))
          }
          disabled={readOnly}
          autoFocus={autoFocusDeepseekKey}
          resetNonce={resetNonce}
          focusNonce={
            focusKeyRequest.key === "DEEPSEEK_API_KEY" ? focusKeyRequest.nonce : 0
          }
          placeholder="sk-..."
          originChangedWarning={originWarnings.deepseek}
          helperText={`默认驱动所有文字推演与原生多模态截图解析（${data.values.DEEPSEEK_VISION_MODEL.effectiveValue}）。保存后立即生效，无需重启。`}
        />

        <ConnectionTestCard
          target="deepseek"
          configured={data.secrets.DEEPSEEK_API_KEY.configured}
          hasUnsavedChanges={dirtyStats.deepseekDirty}
          baseUrl={data.values.DEEPSEEK_BASE_URL.effectiveValue}
          testing={testingTarget === "deepseek"}
          otherTesting={testingTarget !== null && testingTarget !== "deepseek"}
          result={testResults.deepseek}
          rateLimitError={testRateLimitErrors.deepseek}
          onTest={() => void runConnectionTest("deepseek")}
        />

        <div className="grid gap-4 md:grid-cols-2">
          <EnvTextField
            label="日常对话模型"
            envKey="DEEPSEEK_CHAT_MODEL"
            state={data.values.DEEPSEEK_CHAT_MODEL}
            draftValue={plainDrafts.DEEPSEEK_CHAT_MODEL}
            onChange={(next) => handleSetPlainDraft("DEEPSEEK_CHAT_MODEL", next)}
            mono
            disabled={readOnly}
            presets={[{ value: "deepseek-chat" }]}
          />

          <EnvTextField
            label="深度推演模型"
            envKey="DEEPSEEK_REASONER_MODEL"
            state={data.values.DEEPSEEK_REASONER_MODEL}
            draftValue={plainDrafts.DEEPSEEK_REASONER_MODEL}
            onChange={(next) =>
              handleSetPlainDraft("DEEPSEEK_REASONER_MODEL", next)
            }
            mono
            disabled={readOnly}
            presets={[
              { value: "deepseek-chat", note: "快" },
              { value: "deepseek-reasoner", note: "深度" },
            ]}
          />

          <EnvTextField
            label="默认多模态看图模型"
            envKey="DEEPSEEK_VISION_MODEL"
            state={data.values.DEEPSEEK_VISION_MODEL}
            draftValue={plainDrafts.DEEPSEEK_VISION_MODEL}
            onChange={(next) =>
              handleSetPlainDraft("DEEPSEEK_VISION_MODEL", next)
            }
            mono
            disabled={readOnly}
            presets={[{ value: "deepseek-flash" }]}
          />

          <EnvTextField
            label="DeepSeek 接口地址"
            envKey="DEEPSEEK_BASE_URL"
            state={data.values.DEEPSEEK_BASE_URL}
            draftValue={plainDrafts.DEEPSEEK_BASE_URL}
            onChange={(next) => handleSetPlainDraft("DEEPSEEK_BASE_URL", next)}
            placeholder="https://api.deepseek.com"
            mono
            disabled={readOnly}
            fullWidth
            helperText="默认为官方接口 https://api.deepseek.com。修改为不同域名/端口时需同时重新填写或清除 API Key。"
          />
        </div>
      </SettingsSection>

      {/* Group 2: Custom Vision Override */}
      <SettingsSection
        id="vision"
        sectionRef={(el) => {
          sectionRefs.current.vision = el;
        }}
        icon={<Eye className="h-4 w-4 text-emerald-400" />}
        title="自定义视觉接口覆盖"
        subtitle={visionSubtitle}
        dirtyCount={dirtyStats.sectionDirtyCounts.vision}
        badge={
          visionAnyConfigured ? (
            <span className="rounded-md border border-indigo-400/30 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200">
              已覆盖
            </span>
          ) : (
            <span className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-zinc-400">
              默认复用
            </span>
          )
        }
        expanded={expandedSections.vision}
        onToggle={() =>
          setExpandedSections((prev) => ({ ...prev, vision: !prev.vision }))
        }
        highlighted={highlightedSection === "vision"}
        canResetSection={
          !readOnly && hasSectionNonDefaultValues("vision", data, plainDrafts)
        }
        onResetSection={() => handleResetSection("vision")}
      >
        <div className="break-words rounded-xl border border-white/[0.08] bg-[#0b0d12]/70 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-400 [overflow-wrap:anywhere]">
          默认使用 DeepSeek Key +{" "}
          <code className="font-mono text-zinc-300">{data.aiStatus.visionModel}</code>
          ；仅需切换其他 OpenAI 兼容视觉模型时填写（若修改了不同源的{" "}
          <code className="font-mono text-zinc-300">VISION_BASE_URL</code>，需同时填写{" "}
          <code className="font-mono text-zinc-300">VISION_API_KEY</code>）。
        </div>

        <SecretField
          label="视觉模型 API Key"
          envKey="VISION_API_KEY"
          state={data.secrets.VISION_API_KEY}
          draft={secretDrafts.VISION_API_KEY}
          onChange={(next) =>
            setSecretDrafts((prev) => ({ ...prev, VISION_API_KEY: next }))
          }
          disabled={readOnly}
          resetNonce={resetNonce}
          focusNonce={
            focusKeyRequest.key === "VISION_API_KEY" ? focusKeyRequest.nonce : 0
          }
          placeholder="留空则同源时复用 DEEPSEEK_API_KEY"
          originChangedWarning={originWarnings.vision}
        />

        <div className="grid gap-4 md:grid-cols-2">
          <EnvTextField
            label="视觉模型接口地址"
            envKey="VISION_BASE_URL"
            state={data.values.VISION_BASE_URL}
            draftValue={plainDrafts.VISION_BASE_URL}
            onChange={(next) => handleSetPlainDraft("VISION_BASE_URL", next)}
            placeholder={data.aiStatus.deepseekBaseUrl}
            mono
            disabled={readOnly}
          />

          <EnvTextField
            label="视觉模型名称"
            envKey="VISION_MODEL"
            state={data.values.VISION_MODEL}
            draftValue={plainDrafts.VISION_MODEL}
            onChange={(next) => handleSetPlainDraft("VISION_MODEL", next)}
            placeholder={data.values.DEEPSEEK_VISION_MODEL.effectiveValue}
            mono
            disabled={readOnly}
          />
        </div>

        <ConnectionTestCard
          target="vision"
          configured={data.aiStatus.visionConfigured}
          hasUnsavedChanges={
            dirtyStats.visionOwnDirty || visionAffectedByDeepseekDirty
          }
          baseUrl={data.aiStatus.visionBaseUrl}
          testing={testingTarget === "vision"}
          otherTesting={testingTarget !== null && testingTarget !== "vision"}
          result={testResults.vision}
          rateLimitError={testRateLimitErrors.vision}
          onTest={() => void runConnectionTest("vision")}
        />
      </SettingsSection>

      {/* Group 3: Built-in Browser Collector */}
      <SettingsSection
        id="browser"
        sectionRef={(el) => {
          sectionRefs.current.browser = el;
        }}
        icon={<Globe className="h-4 w-4 text-amber-400" />}
        title="内建浏览器采集"
        subtitle={browserSubtitle}
        dirtyCount={dirtyStats.sectionDirtyCounts.browser}
        badge={browserBadge}
        expanded={expandedSections.browser}
        onToggle={() =>
          setExpandedSections((prev) => ({ ...prev, browser: !prev.browser }))
        }
        highlighted={highlightedSection === "browser"}
        canResetSection={
          !readOnly && hasSectionNonDefaultValues("browser", data, plainDrafts)
        }
        onResetSection={() => handleResetSection("browser")}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0b0d12]/70 px-3.5 py-2.5 text-xs">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-zinc-200">
              <span className="font-medium">
                {data.browserStatus.available
                  ? `已检测到 ${data.browserStatus.browserName || "Chromium 浏览器"}`
                  : "暂未检测到可用浏览器"}
              </span>
              {data.browserStatus.windowOpen && (
                <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-200">
                  窗口运行中
                </span>
              )}
            </div>
            {data.browserStatus.executablePath && (
              <div
                className="break-words font-mono text-[11px] text-zinc-400 [overflow-wrap:anywhere]"
                title={data.browserStatus.executablePath}
              >
                可执行文件：{shortenPathForDisplay(data.browserStatus.executablePath)}
              </div>
            )}
            <div
              className="break-words font-mono text-[11px] text-zinc-400 [overflow-wrap:anywhere]"
              title={data.resolvedPaths.socialBrowserDataDir}
            >
              数据目录：{shortenPathForDisplay(data.resolvedPaths.socialBrowserDataDir)}
            </div>
          </div>

          <button
            type="button"
            disabled={refreshingBrowser}
            onClick={() => void handleRefreshBrowser()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/[0.06] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                refreshingBrowser ? "motion-safe:animate-spin" : ""
              }`}
            />
            重新检测
          </button>
        </div>

        <div className="space-y-4">
          <EnvTextField
            label="浏览器可执行文件路径"
            envKey="SOCIAL_BROWSER_EXECUTABLE_PATH"
            state={data.values.SOCIAL_BROWSER_EXECUTABLE_PATH}
            draftValue={plainDrafts.SOCIAL_BROWSER_EXECUTABLE_PATH}
            onChange={(next) =>
              handleSetPlainDraft("SOCIAL_BROWSER_EXECUTABLE_PATH", next)
            }
            placeholder="留空自动探测系统 Chrome / Edge"
            mono
            disabled={readOnly}
            helperText="Windows 示例：C:\Program Files\Google\Chrome\Application\chrome.exe。安全白名单仅允许常见 Chromium 系可执行文件（chrome.exe、msedge.exe、chromium.exe、brave.exe、vivaldi.exe、opera.exe 等）。"
          />

          <EnvTextField
            label="内建浏览器独立数据目录"
            envKey="SOCIAL_BROWSER_DATA_DIR"
            state={data.values.SOCIAL_BROWSER_DATA_DIR}
            draftValue={plainDrafts.SOCIAL_BROWSER_DATA_DIR}
            onChange={(next) =>
              handleSetPlainDraft("SOCIAL_BROWSER_DATA_DIR", next)
            }
            placeholder="./data/social-browser"
            mono
            disabled={readOnly}
            helperText="用于保存社媒平台登录态与缓存，与日常浏览器完全隔离；安全限制仅允许位于 ./data/ 子目录内且不得与上传目录重合。"
          />
        </div>
      </SettingsSection>
      </fieldset>

      {/* Group 4: Social Deep-Dive Preferences (SQLite-backed, independent from .env.local save bar & editable lock) */}
      <SocialDeepDiveSection
        sectionRef={(el) => {
          sectionRefs.current.social = el;
        }}
        expanded={expandedSections.social}
        onToggle={() =>
          setExpandedSections((prev) => ({ ...prev, social: !prev.social }))
        }
        highlighted={highlightedSection === "social"}
        onJumpToVision={() => jumpToSection("vision")}
        envSaveVersion={envSaveVersion}
      />

      <fieldset disabled={saving} className="min-w-0 space-y-5">
      {/* Group 5: Local Storage Paths */}
      <SettingsSection
        id="storage"
        sectionRef={(el) => {
          sectionRefs.current.storage = el;
        }}
        icon={<HardDrive className="h-4 w-4 text-zinc-300" />}
        title="本地存储路径"
        subtitle={storageSubtitle}
        dirtyCount={dirtyStats.sectionDirtyCounts.storage}
        expanded={expandedSections.storage}
        onToggle={() =>
          setExpandedSections((prev) => ({ ...prev, storage: !prev.storage }))
        }
        highlighted={highlightedSection === "storage"}
        canResetSection={
          !readOnly && hasSectionNonDefaultValues("storage", data, plainDrafts)
        }
        onResetSection={() => handleResetSection("storage")}
      >
        <div className="space-y-4">
          <EnvTextField
            label="SQLite 数据库文件路径"
            envKey="DATABASE_PATH"
            state={data.values.DATABASE_PATH}
            draftValue={plainDrafts.DATABASE_PATH}
            onChange={(next) => handleSetPlainDraft("DATABASE_PATH", next)}
            placeholder="./data/social-crm.db"
            mono
            disabled={readOnly}
            badge={{ text: "需重启生效", tone: "amber" }}
            helperText={`修改不会迁移现有数据，新路径会创建一个空库；安全限制仅允许位于 ./data/ 内。${
              data.resolvedPaths.activeDatabasePath
                ? `当前实际运行路径：${data.resolvedPaths.activeDatabasePath}`
                : ""
            }`}
          />

          <EnvTextField
            label="截图与附件上传目录"
            envKey="UPLOAD_DIR"
            state={data.values.UPLOAD_DIR}
            draftValue={plainDrafts.UPLOAD_DIR}
            onChange={(next) => handleSetPlainDraft("UPLOAD_DIR", next)}
            placeholder="./data/uploads"
            mono
            disabled={readOnly}
            badge={{ text: "即时生效", tone: "emerald" }}
            helperText="仅对后续新上传生效，位于 ./data/ 内。"
          />
        </div>
      </SettingsSection>
      </fieldset>

      {/* Sticky Bottom Save Bar */}
      {data.editable && (dirtyStats.dirty || saveSuccessVisible || Boolean(saveError)) && (
        saveSuccessVisible && !dirtyStats.dirty ? (
          <div
            role="status"
            aria-live="polite"
            className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-[#0f1c18]/95 px-4 py-3 text-xs text-emerald-200 shadow-2xl shadow-black/60 backdrop-blur-md motion-safe:animate-fade-up"
          >
            <div className="flex flex-wrap items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span className="font-medium">
                已写入 <code className="font-mono">.env.local</code>
              </span>
              {data.requiresRestart && (
                <span className="text-amber-300">· 部分配置需重启服务后生效</span>
              )}
            </div>
            {data.requiresRestart && (
              <button
                type="button"
                onClick={() =>
                  restartBannerRef.current?.scrollIntoView({
                    behavior: getPreferredScrollBehavior(),
                    block: "start",
                  })
                }
                className="shrink-0 font-medium text-amber-200 underline-offset-2 transition hover:text-amber-100 hover:underline"
              >
                查看顶部详情
              </button>
            )}
          </div>
        ) : (
          <div className="sticky bottom-4 z-10 space-y-2 rounded-2xl border border-indigo-400/35 bg-[#12151e]/95 px-4 py-3 shadow-2xl shadow-black/60 backdrop-blur-md motion-safe:animate-fade-up">
            {saveError && (
              <div
                role="alert"
                className="flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span className="break-words [overflow-wrap:anywhere]">
                  {saveError}
                </span>
              </div>
            )}

            {hasOriginWarning && !saveError && (
              <div className="flex items-start gap-1.5 text-[11px] text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="break-words [overflow-wrap:anywhere]">
                  修改 Base URL 需同时重填或清除对应 API Key
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-200">
                <span className="h-2 w-2 rounded-full bg-indigo-400" />
                <span>{dirtyStats.count} 项未保存修改</span>
                {dirtyStats.dbPathDirty && (
                  <span className="text-amber-300">· 含需重启项</span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDiscard}
                  className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
                >
                  放弃修改
                </button>
                <button
                  type="button"
                  disabled={saving || !dirtyStats.dirty}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-400 disabled:opacity-50"
                  title="保存设置（Ctrl/⌘ + S）"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {saving ? "保存中…" : "保存设置"}
                </button>
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}
