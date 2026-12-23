"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  Database,
  Loader2,
  RefreshCw,
  ScanEye,
  Undo2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { APP_SETTINGS_UPDATED_EVENT } from "@/lib/settings-nav";
import type {
  AppSettingsSnapshot,
  SocialMediaAnalysisSettings,
} from "@/types/domain";
import { NumberStepper } from "./NumberStepper";
import { SettingsSection } from "./SettingsSection";
import { Switch } from "./Switch";

const MAX_TOTAL_ASSETS = 24;

const FALLBACK_DEFAULTS: SocialMediaAnalysisSettings = {
  enabled: true,
  maxItemsPerSnapshot: 4,
  maxImagesPerItem: 2,
  enableVideoFrameCapture: true,
  maxFramesPerVideo: 3,
  useAiSelection: true,
};

const TIER_PRESETS: Array<{ label: string; value: number }> = [
  { label: "轻量 2", value: 2 },
  { label: "均衡 4", value: 4 },
  { label: "深度 8", value: 8 },
];

type SaveState = "idle" | "saving" | "saved" | "error";

interface SocialDeepDiveSectionProps {
  variant?: "accordion" | "panel";
  expanded?: boolean;
  onToggle?: () => void;
  highlighted?: boolean;
  sectionRef?: React.Ref<HTMLElement>;
  onJumpToVision: () => void;
  envSaveVersion?: number;
}

function areSettingsEqual(
  a: SocialMediaAnalysisSettings,
  b: SocialMediaAnalysisSettings
): boolean {
  return (
    a.enabled === b.enabled &&
    a.maxItemsPerSnapshot === b.maxItemsPerSnapshot &&
    a.maxImagesPerItem === b.maxImagesPerItem &&
    a.enableVideoFrameCapture === b.enableVideoFrameCapture &&
    a.maxFramesPerVideo === b.maxFramesPerVideo &&
    a.useAiSelection === b.useAiSelection
  );
}

function formatSummarySubtitle(s: SocialMediaAnalysisSettings): string {
  if (!s.enabled) return "已关闭读懂作品配图（仅看文字与主页资料）";
  if (s.maxItemsPerSnapshot <= 0) return "每次最多看 0 条作品 · 等效关闭";
  const videoPart = s.enableVideoFrameCapture
    ? `视频最多 ${s.maxFramesPerVideo} 帧`
    : "视频仅抓封面";
  return `每次最多看 ${s.maxItemsPerSnapshot} 条作品 · 图文最多 ${s.maxImagesPerItem} 张 · ${videoPart}${
    s.useAiSelection ? " · 自动挑选" : " · 按热度顺序"
  }`;
}

export function SocialDeepDiveSection({
  variant = "accordion",
  expanded = true,
  onToggle,
  highlighted = false,
  sectionRef,
  onJumpToVision,
  envSaveVersion = 0,
}: SocialDeepDiveSectionProps) {
  const [snapshot, setSnapshot] = useState<AppSettingsSnapshot | null>(null);
  const [settings, setSettings] =
    useState<SocialMediaAnalysisSettings>(FALLBACK_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingRetryPatch, setPendingRetryPatch] =
    useState<SocialMediaAnalysisSettings | null>(null);

  const [undoToast, setUndoToast] = useState<{
    previous: SocialMediaAnalysisSettings;
  } | null>(null);

  const latestSettingsRef =
    useRef<SocialMediaAnalysisSettings>(FALLBACK_DEFAULTS);
  const lastCommittedRef =
    useRef<SocialMediaAnalysisSettings>(FALLBACK_DEFAULTS);
  const pendingDebounceRef = useRef<{
    next: SocialMediaAnalysisSettings;
    rollback: SocialMediaAnalysisSettings;
  } | null>(null);
  const writeQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const inFlightWritesRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);
  const savedTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const toastPausedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const prevEnvSaveVersionRef = useRef(envSaveVersion);

  useEffect(() => {
    latestSettingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);

      const pending = pendingDebounceRef.current;
      if (pending) {
        pendingDebounceRef.current = null;
        void apiFetch("/api/settings/app", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ socialMediaAnalysis: pending.next }),
          keepalive: true,
        }).catch(() => {
          // ignore unload flush failure
        });
      }
    };
  }, []);

  const scheduleUndoDismiss = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (toastPausedRef.current) return;
    undoTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current && !toastPausedRef.current) {
        setUndoToast(null);
      }
    }, 5000);
  }, []);

  const fetchAppSettings = useCallback(
    async (options?: { signal?: AbortSignal; silent?: boolean }) => {
      const signal = options?.signal;
      if (!options?.silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const res = await apiFetch("/api/settings/app", {
          cache: "no-store",
          signal,
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.error || "读取应用偏好失败");
        }
        if (signal?.aborted || !mountedRef.current) return;
        const typed = body as AppSettingsSnapshot;
        setSnapshot(typed);
        // Do not clobber local edits when refreshing vision metadata silently during editing
        if (
          !options?.silent ||
          (!pendingDebounceRef.current && inFlightWritesRef.current === 0)
        ) {
          setSettings(typed.socialMediaAnalysis);
          latestSettingsRef.current = typed.socialMediaAnalysis;
          lastCommittedRef.current = typed.socialMediaAnalysis;
        }
      } catch (err) {
        if (
          signal?.aborted ||
          (err instanceof DOMException && err.name === "AbortError") ||
          !mountedRef.current
        ) {
          return;
        }
        if (!options?.silent) {
          setLoadError(err instanceof Error ? err.message : "读取应用偏好失败");
        }
      } finally {
        if (!signal?.aborted && mountedRef.current && !options?.silent) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchAppSettings({ signal: controller.signal });
    return () => controller.abort();
  }, [fetchAppSettings]);

  // Refresh vision availability & model name whenever .env.local is saved
  useEffect(() => {
    if (envSaveVersion === prevEnvSaveVersionRef.current) return;
    prevEnvSaveVersionRef.current = envSaveVersion;
    const controller = new AbortController();
    void fetchAppSettings({ signal: controller.signal, silent: true });
    return () => controller.abort();
  }, [envSaveVersion, fetchAppSettings]);

  const persistSettings = useCallback(
    (next: SocialMediaAnalysisSettings): Promise<boolean> => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      pendingDebounceRef.current = null;

      const seq = ++requestSeqRef.current;
      inFlightWritesRef.current += 1;
      setSaveState("saving");
      setSaveError(null);
      setPendingRetryPatch(null);

      const task = writeQueueRef.current
        .catch(() => {
          // keep queue alive across prior failures
        })
        .then(async (): Promise<boolean> => {
          try {
            const res = await apiFetch("/api/settings/app", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ socialMediaAnalysis: next }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
              throw new Error(body.error || "保存应用偏好失败");
            }
            const updated = body as AppSettingsSnapshot;
            lastCommittedRef.current = updated.socialMediaAnalysis;
            if (!mountedRef.current) return true;

            setSnapshot(updated);
            window.dispatchEvent(new Event(APP_SETTINGS_UPDATED_EVENT));
            if (seq === requestSeqRef.current && !pendingDebounceRef.current) {
              setSettings(updated.socialMediaAnalysis);
              latestSettingsRef.current = updated.socialMediaAnalysis;
              setSaveState("saved");
              if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
              savedTimerRef.current = window.setTimeout(() => {
                if (mountedRef.current) setSaveState("idle");
              }, 2400);
            }
            return true;
          } catch (err) {
            if (!mountedRef.current) return false;
            if (seq === requestSeqRef.current && !pendingDebounceRef.current) {
              const fallback = lastCommittedRef.current;
              setSettings(fallback);
              latestSettingsRef.current = fallback;
              setSaveState("error");
              setSaveError(err instanceof Error ? err.message : "保存失败");
              setPendingRetryPatch(next);
            }
            return false;
          } finally {
            inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
          }
        });

      writeQueueRef.current = task;
      return task;
    },
    []
  );

  const commitImmediate = useCallback(
    (updater: (prev: SocialMediaAnalysisSettings) => SocialMediaAnalysisSettings) => {
      const next = updater(latestSettingsRef.current);
      latestSettingsRef.current = next;
      setSettings(next);
      void persistSettings(next);
    },
    [persistSettings]
  );

  const commitDebounced = useCallback(
    (updater: (prev: SocialMediaAnalysisSettings) => SocialMediaAnalysisSettings) => {
      const rollback = lastCommittedRef.current;
      const next = updater(latestSettingsRef.current);
      latestSettingsRef.current = next;
      setSettings(next);
      setSaveState("saving");
      setSaveError(null);
      pendingDebounceRef.current = { next, rollback };
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        const pending = pendingDebounceRef.current;
        debounceTimerRef.current = null;
        if (!pending) return;
        pendingDebounceRef.current = null;
        void persistSettings(pending.next);
      }, 600);
    },
    [persistSettings]
  );

  const flushPendingDebounce = useCallback(() => {
    const pending = pendingDebounceRef.current;
    if (!pending) return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingDebounceRef.current = null;
    void persistSettings(pending.next);
  }, [persistSettings]);

  const defaults = snapshot?.defaults ?? FALLBACK_DEFAULTS;
  const aiVisionAvailable = Boolean(snapshot?.aiVisionAvailable);

  const canResetSection = useMemo(
    () => Boolean(snapshot && !areSettingsEqual(settings, defaults)),
    [snapshot, settings, defaults]
  );

  const handleResetSection = () => {
    const previous = { ...lastCommittedRef.current };
    latestSettingsRef.current = defaults;
    setSettings(defaults);
    void persistSettings(defaults).then((ok) => {
      if (!mountedRef.current || !ok) return;
      toastPausedRef.current = false;
      setUndoToast({ previous });
      scheduleUndoDismiss();
    });
  };

  const handleUndoReset = () => {
    if (!undoToast) return;
    const prev = undoToast.previous;
    toastPausedRef.current = false;
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoToast(null);
    latestSettingsRef.current = prev;
    setSettings(prev);
    void persistSettings(prev);
  };

  const isPresetMatch = TIER_PRESETS.some(
    (p) => p.value === settings.maxItemsPerSnapshot
  );
  const subFieldsDisabled =
    !settings.enabled || settings.maxItemsPerSnapshot <= 0;

  // Dynamic estimate numbers
  const estimate = useMemo(() => {
    if (subFieldsDisabled) {
      return {
        maxAssets: 0,
        maxVisionCalls: 0,
        timeRange: "0 秒（不看配图）",
      };
    }
    const perItemCap = settings.enableVideoFrameCapture
      ? Math.max(settings.maxImagesPerItem, settings.maxFramesPerVideo)
      : settings.maxImagesPerItem;
    const maxAssets = Math.min(
      MAX_TOTAL_ASSETS,
      settings.maxItemsPerSnapshot * perItemCap
    );
    const minSec = Math.max(3, settings.maxItemsPerSnapshot * 3);
    const rawMaxSec = Math.max(
      minSec + 4,
      settings.maxItemsPerSnapshot *
        (settings.enableVideoFrameCapture ? 10 : 6) +
        (settings.useAiSelection ? 4 : 0)
    );
    const maxSec = Math.min(60, rawMaxSec);
    const cappedMinSec = Math.min(minSec, maxSec);
    return {
      maxAssets,
      maxVisionCalls: settings.maxItemsPerSnapshot,
      timeRange:
        cappedMinSec === maxSec
          ? `约 ${maxSec} 秒（封顶）`
          : `约 ${cappedMinSec}–${maxSec} 秒`,
    };
  }, [settings, subFieldsDisabled]);

  const badges = (
    <>
      <span className="rounded-md border border-success-border bg-success-bg px-1.5 py-0.5 text-[10px] font-medium text-success-fg">
        即时生效
      </span>
      {snapshot && !aiVisionAvailable && (
        <span className="rounded-md border border-warning-border bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning-fg">
          看图功能未就绪
        </span>
      )}
    </>
  );

  return (
    <>
      <SettingsSection
        id="collector"
        variant={variant}
        sectionRef={sectionRef}
        icon={<ScanEye className="h-4 w-4 text-accent-fg" strokeWidth={1.75} />}
        title="读懂作品配图"
        subtitle={
          loading && !snapshot
            ? "读取本地偏好…"
            : formatSummarySubtitle(settings)
        }
        badge={badges}
        expanded={expanded}
        onToggle={onToggle}
        highlighted={highlighted}
        canResetSection={canResetSection}
        onResetSection={handleResetSection}
      >
        {loading && !snapshot ? (
          <div className="flex items-center gap-2 py-4 text-xs text-fg-muted">
            <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" strokeWidth={1.75} />
            正在读取应用偏好…
          </div>
        ) : loadError && !snapshot ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-bg px-3.5 py-2.5 text-xs text-danger-fg">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-danger-fg" strokeWidth={1.75} />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void fetchAppSettings()}
              className="inline-flex items-center gap-1 rounded-md border border-danger-border bg-danger-bg px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-85"
            >
              <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
              重试
            </button>
          </div>
        ) : (
          <div className="divide-y divide-line border-b border-line">
            {/* Storage note bar + live save status */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 text-[11px]">
              <div className="flex min-w-0 items-center gap-2 text-fg-muted">
                <Database className="h-3.5 w-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} />
                <span>保存在本机，修改后立即生效</span>
              </div>
              <div className="shrink-0">
                {saveState === "saving" ? (
                  <span className="inline-flex items-center gap-1 text-accent-fg">
                    <Loader2 className="h-3 w-3 motion-safe:animate-spin" strokeWidth={1.75} />
                    保存中…
                  </span>
                ) : saveState === "saved" ? (
                  <span className="inline-flex items-center gap-1 text-success-fg">
                    <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                    已自动保存
                  </span>
                ) : saveState === "error" ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (pendingRetryPatch) {
                        void persistSettings(pendingRetryPatch);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-danger-border bg-danger-bg px-2 py-0.5 font-medium text-danger-fg transition-opacity hover:opacity-85"
                    title={saveError || "保存失败"}
                  >
                    <AlertCircle className="h-3 w-3" strokeWidth={1.75} />
                    保存失败 · 重试
                  </button>
                ) : (
                  <span className="text-fg-subtle">即时生效</span>
                )}
              </div>
            </div>

            {saveState === "error" && saveError && (
              <div
                role="alert"
                className="py-2.5 text-[11px] text-danger-fg"
              >
                {saveError}（已恢复上次保存的值）
              </div>
            )}

            {/* 1. Master switch */}
            <div className="py-4">
              <Switch
                id="social-deepdive-enabled"
                checked={settings.enabled}
                onChange={(next) =>
                  commitImmediate((prev) => ({ ...prev, enabled: next }))
                }
                label="自动读懂作品配图"
                description="读 TA 主页时自动挑几条有代表性的作品，看懂里面的配图和视频画面。"
              />
            </div>

            {/* 2. maxItemsPerSnapshot */}
            <div
              className={`space-y-2.5 py-4 transition-opacity ${
                !settings.enabled ? "opacity-45" : ""
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label
                    htmlFor="social-deepdive-max-items"
                    className="text-xs font-medium text-fg"
                  >
                    每次最多看几条作品
                  </label>
                  <div className="mt-0.5 text-[11px] text-fg-muted">
                    每次最多挑多少条作品看配图（0–10）
                  </div>
                </div>
                <NumberStepper
                  id="social-deepdive-max-items"
                  value={settings.maxItemsPerSnapshot}
                  min={0}
                  max={10}
                  ariaLabel="每次最多看几条作品"
                  unit="条"
                  onChange={(next) =>
                    commitDebounced((prev) => ({
                      ...prev,
                      maxItemsPerSnapshot: next,
                    }))
                  }
                  onStepCommit={(next) =>
                    commitImmediate((prev) => ({
                      ...prev,
                      maxItemsPerSnapshot: next,
                    }))
                  }
                  onBlurCommit={flushPendingDebounce}
                  disabled={!settings.enabled}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {TIER_PRESETS.map((preset) => {
                  const active =
                    settings.maxItemsPerSnapshot === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      disabled={!settings.enabled}
                      aria-pressed={active}
                      onClick={() =>
                        commitImmediate((prev) => ({
                          ...prev,
                          maxItemsPerSnapshot: preset.value,
                        }))
                      }
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors disabled:cursor-not-allowed ${
                        active
                          ? "border-accent/45 bg-accent/15 text-accent-fg"
                          : "border-line bg-hover-subtle text-fg-muted hover:border-line-strong hover:text-fg-secondary"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                {!isPresetMatch && (
                  <span
                    aria-live="polite"
                    className="ml-1 inline-flex items-center gap-1 rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-medium tabular-nums text-accent-fg"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
                    当前自定义：{settings.maxItemsPerSnapshot} 条
                  </span>
                )}
              </div>

              {settings.enabled && settings.maxItemsPerSnapshot === 0 && (
                <p className="text-[11px] text-warning-fg/90">
                  设为 0 条，相当于关闭看图
                </p>
              )}
              {settings.enabled && settings.maxItemsPerSnapshot >= 8 && (
                <p className="flex items-center gap-1.5 text-[11px] text-warning-fg/90">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  深度档位会明显增加耗时和看图次数
                </p>
              )}
            </div>

            {/* 3-5. Linked sub-settings */}
            <fieldset
              disabled={subFieldsDisabled}
              className="divide-y divide-line transition-opacity disabled:opacity-45"
            >
              {/* 3. maxImagesPerItem */}
              <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div>
                  <div className="text-xs font-medium text-fg">
                    单条图文最多看几张
                  </div>
                  <div className="mt-0.5 text-[11px] text-fg-muted">
                    多图内容每条最多保存前几张图片
                  </div>
                </div>
                <div
                  role="group"
                  aria-label="单条图文最多看几张"
                  className="inline-flex overflow-hidden rounded-md border border-line-strong bg-surface-2"
                >
                  {[1, 2, 3, 4].map((num) => {
                    const active = settings.maxImagesPerItem === num;
                    return (
                      <button
                        key={num}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          commitImmediate((prev) => ({
                            ...prev,
                            maxImagesPerItem: num,
                          }))
                        }
                        className={`h-8 w-9 border-r border-line text-xs font-medium tabular-nums transition-colors last:border-r-0 ${
                          active
                            ? "bg-accent/20 text-accent-fg"
                            : "text-fg-muted hover:bg-hover hover:text-fg-secondary"
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Video frame capture */}
              <div className="space-y-3 py-4">
                <Switch
                  id="social-deepdive-video"
                  checked={settings.enableVideoFrameCapture}
                  disabled={subFieldsDisabled}
                  onChange={(next) =>
                    commitImmediate((prev) => ({
                      ...prev,
                      enableVideoFrameCapture: next,
                    }))
                  }
                  label="视频作品截取画面"
                  description="开启后抽取多张视频画面，避免只看封面漏掉穿搭与场景线索。"
                />
                {settings.enableVideoFrameCapture && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-fg-muted">
                      每条视频最多截几张
                    </span>
                    <div
                      role="group"
                      aria-label="每条视频最多截几张"
                      className="inline-flex overflow-hidden rounded-md border border-line-strong bg-surface-2"
                    >
                      {[1, 2, 3, 4].map((num) => {
                        const active = settings.maxFramesPerVideo === num;
                        return (
                          <button
                            key={num}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              commitImmediate((prev) => ({
                                ...prev,
                                maxFramesPerVideo: num,
                              }))
                            }
                            className={`h-7 w-9 border-r border-line text-xs font-medium tabular-nums transition-colors last:border-r-0 ${
                              active
                                ? "bg-accent/20 text-accent-fg"
                                : "text-fg-muted hover:bg-hover hover:text-fg-secondary"
                            }`}
                          >
                            {num}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 5. AI rerank */}
              <div className="py-4">
                <Switch
                  id="social-deepdive-ai-select"
                  checked={settings.useAiSelection}
                  disabled={subFieldsDisabled}
                  onChange={(next) =>
                    commitImmediate((prev) => ({
                      ...prev,
                      useAiSelection: next,
                    }))
                  }
                  label="自动挑很能反映 TA 的作品"
                  description="开启后会自动挑信息量高、文案较短的作品；关闭则按置顶与热度顺序挑选。"
                />
              </div>
            </fieldset>

            {/* Bottom estimation summary */}
            <div className="space-y-2.5 py-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <div className="text-[10px] text-fg-muted">单次画面总数上限</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
                    {estimate.maxAssets} 张
                    <span className="ml-1 text-[10px] font-normal text-fg-subtle">
                      （最多 24）
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-fg-muted">看图调用上限</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
                    ≤ {estimate.maxVisionCalls} 次
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-fg-muted">预估额外耗时</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
                    {estimate.timeRange}
                  </div>
                  <div className="mt-0.5 text-[10px] text-fg-subtle">
                    读主页阶段耗时，整理印象时另算
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 text-[11px]">
                {aiVisionAvailable ? (
                  <span className="inline-flex items-center gap-1.5 text-success-fg">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    看图功能已就绪
                  </span>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-warning-fg">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning-fg" strokeWidth={1.75} />
                      看图功能未就绪：仍会保存画面，整理印象时先按文字分析。
                    </span>
                    <button
                      type="button"
                      onClick={onJumpToVision}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-warning-border bg-warning-bg px-2.5 py-1 font-medium text-warning-fg transition-opacity hover:opacity-85"
                    >
                      去检查 AI 设置
                      <ArrowUp className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </SettingsSection>

      {undoToast && (
        <div
          role="status"
          onMouseEnter={() => {
            toastPausedRef.current = true;
            if (undoTimerRef.current) {
              window.clearTimeout(undoTimerRef.current);
              undoTimerRef.current = null;
            }
          }}
          onMouseLeave={() => {
            toastPausedRef.current = false;
            scheduleUndoDismiss();
          }}
          onFocus={() => {
            toastPausedRef.current = true;
            if (undoTimerRef.current) {
              window.clearTimeout(undoTimerRef.current);
              undoTimerRef.current = null;
            }
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              toastPausedRef.current = false;
              scheduleUndoDismiss();
            }
          }}
          className="fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-lg border border-line-strong bg-surface-2 px-4 py-2.5 text-xs text-fg motion-safe:animate-fade-up"
        >
          <span>已将读懂作品配图设置恢复为默认值</span>
          <button
            type="button"
            onClick={handleUndoReset}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-hover-strong px-2 py-0.5 font-medium text-accent-fg transition-opacity hover:opacity-85"
          >
            <Undo2 className="h-3 w-3" strokeWidth={1.75} />
            撤销
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            aria-label="关闭提示"
            className="text-fg-subtle hover:text-fg-secondary"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}
    </>
  );
}
