"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  ShieldCheck,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { openExternalUrl } from "@/lib/external-url";
import { openSettings } from "@/lib/settings-nav";
import { Button, Modal, SegmentedControl, type TabItem } from "@/components/ui";
import type {
  EnvConnectionTestErrorCode,
  EnvConnectionTestResponse,
  EnvSettingsUpdatePayload,
} from "@/types/domain";
import { getPlainConnectionError } from "./ai-error-copy";
import {
  COMPATIBLE_PROVIDER_PRESETS,
  DEEPSEEK_DEFAULT_URL,
  DEEPSEEK_KEY_URL,
  findPresetByBaseUrl,
  resolveProviderTopUpUrl,
} from "./provider-presets";

export interface QuickKeyModalProps {
  open: boolean;
  reason?: string;
  onClose: () => void;
  onConnected: (message: string) => Promise<void> | void;
}

type QuickProviderTab = "deepseek" | "custom";

const PROVIDER_TABS: Array<TabItem<QuickProviderTab>> = [
  { value: "deepseek", label: "DeepSeek（推荐）" },
  { value: "custom", label: "其他服务" },
];

export function QuickKeyModal({
  open,
  reason,
  onClose,
  onConnected,
}: QuickKeyModalProps) {
  const [provider, setProvider] = useState<QuickProviderTab>("deepseek");
  const [value, setValue] = useState("");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [guideExpanded, setGuideExpanded] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [savingLater, setSavingLater] = useState(false);
  const [verifiedDone, setVerifiedDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<EnvConnectionTestErrorCode | null>(
    null
  );
  const [canSaveLater, setCanSaveLater] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setProvider("deepseek");
      setValue("");
      setCustomBaseUrl("");
      setCustomModel("");
      setRevealed(false);
      setGuideExpanded(false);
      setSubmitting(false);
      setSavingLater(false);
      setVerifiedDone(false);
      setError(null);
      setErrorCode(null);
      setCanSaveLater(false);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const isBusy = submitting || savingLater || verifiedDone;
  const trimmedKey = value.trim();
  const trimmedBaseUrl = customBaseUrl.trim();
  const trimmedModel = customModel.trim();
  const canSubmit =
    Boolean(trimmedKey) &&
    (provider === "deepseek" || Boolean(trimmedBaseUrl)) &&
    !isBusy;

  const activePreset =
    provider === "custom" ? findPresetByBaseUrl(trimmedBaseUrl) : undefined;
  const topUpUrl =
    provider === "custom"
      ? resolveProviderTopUpUrl(trimmedBaseUrl)
      : resolveProviderTopUpUrl(DEEPSEEK_DEFAULT_URL);

  const buildSavePayload = (): EnvSettingsUpdatePayload => {
    if (provider === "custom") {
      return {
        secrets: {
          DEEPSEEK_API_KEY: { mode: "set", value: trimmedKey },
        },
        values: {
          DEEPSEEK_BASE_URL: trimmedBaseUrl,
          ...(trimmedModel ? { DEEPSEEK_CHAT_MODEL: trimmedModel } : {}),
        },
      };
    }
    return {
      secrets: {
        DEEPSEEK_API_KEY: { mode: "set", value: trimmedKey },
      },
      values: {
        DEEPSEEK_BASE_URL: null,
        DEEPSEEK_CHAT_MODEL: null,
      },
    };
  };

  const persistKeyAndFinish = async (toastMsg: string) => {
    const saveRes = await apiFetch("/api/settings/env", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildSavePayload()),
    });
    const saveBody = await saveRes.json().catch(() => ({}));
    if (!saveRes.ok) {
      throw new Error(saveBody.error || "保存失败，稍后再试");
    }
    await onConnected(toastMsg);
    onClose();
  };

  const handleSaveWithoutTest = async () => {
    if (!canSubmit) return;
    setSavingLater(true);
    setError(null);
    setErrorCode(null);
    try {
      await persistKeyAndFinish("已保存，稍后可在设置里测试连接");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，稍后再试");
    } finally {
      setSavingLater(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    setErrorCode(null);
    setCanSaveLater(false);

    try {
      // Step 1: Test BEFORE saving — overrides stay in memory only
      const testRes = await apiFetch("/api/settings/env/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: "deepseek",
          verifyQuota: true,
          overrides: {
            deepseek: {
              apiKey: trimmedKey,
              ...(provider === "custom"
                ? {
                    baseUrl: trimmedBaseUrl,
                    ...(trimmedModel ? { model: trimmedModel } : {}),
                  }
                : { baseUrl: DEEPSEEK_DEFAULT_URL, model: "deepseek-chat" }),
            },
          },
        }),
      });

      const testBody = (await testRes.json().catch(() => ({}))) as
        | EnvConnectionTestResponse
        | { error?: string };

      if (!testRes.ok) {
        if (testRes.status === 429) {
          setError("点得太快了，请稍后再试");
          setErrorCode("rate_limited");
        } else {
          setError(
            (testBody as { error?: string }).error ||
              "暂时无法验证连接，请检查网络后再试"
          );
          setErrorCode("network_error");
        }
        setCanSaveLater(true);
        return;
      }

      const dsResult = (testBody as EnvConnectionTestResponse).deepseek;
      if (!dsResult || !dsResult.ok) {
        const code = dsResult?.errorCode ?? "network_error";
        setErrorCode(code);
        setError(
          dsResult
            ? getPlainConnectionError(dsResult)
            : "连不上服务，请检查网络后再试"
        );
        if (
          code === "timeout" ||
          code === "network_error" ||
          code === "upstream_error" ||
          code === "rate_limited"
        ) {
          setCanSaveLater(true);
        }
        return;
      }

      // Step 2: Verification passed -> persist to local config
      const saveRes = await apiFetch("/api/settings/env", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildSavePayload()),
      });
      const saveBody = await saveRes.json().catch(() => ({}));
      if (!saveRes.ok) {
        setError(saveBody.error || "保存失败，稍后再试");
        return;
      }

      setSubmitting(false);
      setVerifiedDone(true);
      void Promise.resolve(onConnected("已验证并保存，可以开始了")).catch(() => {});
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
      }, 600);
    } catch (err) {
      setErrorCode("network_error");
      setError(
        err instanceof Error && err.message
          ? err.message
          : "连不上服务，请检查网络后再试"
      );
      setCanSaveLater(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      onBeforeClose={() => !isBusy}
      initialFocusRef={inputRef}
      title="填写 AI 钥匙"
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isBusy}>
            取消
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={!canSubmit && !verifiedDone}
            onClick={() => void handleSubmit()}
          >
            {verifiedDone
              ? "已验证并保存"
              : submitting
                ? "正在验证…"
                : "验证并保存"}
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {reason && (
          <div className="flex items-start gap-2 rounded-md border border-line bg-surface-2/80 px-3 py-2 text-xs text-fg-secondary">
            <Info
              className="mt-0.5 size-3.5 shrink-0 text-accent-fg"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="leading-relaxed">{reason}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl<QuickProviderTab>
            ariaLabel="选择 AI 服务"
            size="sm"
            value={provider}
            onChange={(next) => {
              setProvider(next);
              setError(null);
              setErrorCode(null);
              setCanSaveLater(false);
            }}
            items={PROVIDER_TABS}
            disabled={isBusy}
          />

          {provider === "deepseek" && (
            <div className="flex items-center gap-3 text-[11px]">
              <button
                type="button"
                onClick={() => setGuideExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-fg-muted transition-colors hover:text-fg"
              >
                <span>3 步获取指引</span>
                {guideExpanded ? (
                  <ChevronUp className="size-3" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <ChevronDown className="size-3" strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
              <a
                href={DEEPSEEK_KEY_URL}
                onClick={(e) => {
                  e.preventDefault();
                  void openExternalUrl(DEEPSEEK_KEY_URL);
                }}
                className="inline-flex items-center gap-1 text-accent-fg transition-opacity hover:opacity-80"
              >
                <span>打开平台</span>
                <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          )}
        </div>

        {/* Collapsible 3-step DeepSeek guide */}
        {provider === "deepseek" && guideExpanded && (
          <div className="grid gap-2.5 rounded-lg border border-line bg-surface-2/40 p-3 sm:grid-cols-3">
            <div className="space-y-1.5 rounded-md border border-line bg-canvas p-2.5">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong text-[10px] font-medium tabular-nums text-fg-secondary">
                  1
                </span>
                <span className="text-xs font-medium text-fg">登录并充值余额</span>
              </div>
              <p className="text-[11px] leading-relaxed text-fg-muted">
                打开 DeepSeek 开放平台充值少量余额（注意：API 余额与免费网页/App 不通用）。
              </p>
            </div>

            <div className="space-y-1.5 rounded-md border border-line bg-canvas p-2.5">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong text-[10px] font-medium tabular-nums text-fg-secondary">
                  2
                </span>
                <span className="text-xs font-medium text-fg">新建钥匙（API Key）</span>
              </div>
              <p className="text-[11px] leading-relaxed text-fg-muted">
                在 API keys 页面点创建，命名随意，立刻复制弹窗里的整串字符。
              </p>
            </div>

            <div className="space-y-1.5 rounded-md border border-line bg-canvas p-2.5">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong text-[10px] font-medium tabular-nums text-fg-secondary">
                  3
                </span>
                <span className="text-xs font-medium text-fg">粘贴到这里</span>
              </div>
              <p className="font-mono text-[11px] text-fg-secondary">
                sk-•••••••• → 粘贴到下方
              </p>
              <p className="text-[11px] text-fg-subtle">
                系统会先帮你检查钥匙与余额是否可用。
              </p>
            </div>
          </div>
        )}

        {/* Custom provider preset chips */}
        {provider === "custom" && (
          <div className="space-y-2">
            <div className="text-[11px] text-fg-subtle">快速选择常用服务</div>
            <div className="flex flex-wrap gap-1.5">
              {COMPATIBLE_PROVIDER_PRESETS.map((preset) => {
                const selected = activePreset?.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setCustomBaseUrl(preset.baseUrl);
                      setCustomModel(preset.model);
                      setError(null);
                      setErrorCode(null);
                      setCanSaveLater(false);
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
        )}

        {/* API Key input */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor="quick-ai-key" className="font-medium text-fg-secondary">
              AI 钥匙
            </label>
            {provider === "custom" && activePreset && (
              <a
                href={activePreset.keyUrl}
                onClick={(e) => {
                  e.preventDefault();
                  void openExternalUrl(activePreset.keyUrl);
                }}
                className="inline-flex items-center gap-1 text-[11px] text-accent-fg transition-opacity hover:opacity-80"
              >
                <span>去 {activePreset.label} 获取</span>
                <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
              </a>
            )}
          </div>

          <div className="relative">
            <input
              ref={inputRef}
              id="quick-ai-key"
              type={revealed ? "text" : "password"}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (error) {
                  setError(null);
                  setErrorCode(null);
                  setCanSaveLater(false);
                }
              }}
              disabled={isBusy}
              autoComplete="off"
              spellCheck={false}
              placeholder="粘贴 sk- 开头的 AI 钥匙"
              className="h-10 w-full rounded-md border border-line bg-surface-2 px-3 pr-10 font-mono text-sm max-md:text-base text-fg placeholder:font-sans placeholder:text-fg-subtle transition-colors focus:border-accent/60 focus:outline-none disabled:opacity-55"
            />
            <button
              type="button"
              onClick={() => setRevealed((v) => !v)}
              disabled={isBusy}
              aria-label={revealed ? "隐藏输入内容" : "显示输入内容"}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-fg-subtle transition-colors hover:bg-hover hover:text-fg-secondary"
            >
              {revealed ? (
                <EyeOff className="size-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Eye className="size-4" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>

          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-fg-subtle">
            <ShieldCheck
              className="mt-0.5 size-3.5 shrink-0 text-success-fg"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>仅存本机，请求由你的设备直连所选 AI 服务，不经过第三方中转。</span>
          </p>
        </div>

        {/* Custom provider base URL + model */}
        {provider === "custom" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="quick-ai-base-url"
                className="text-xs font-medium text-fg-secondary"
              >
                服务地址
              </label>
              <input
                id="quick-ai-base-url"
                type="url"
                value={customBaseUrl}
                onChange={(e) => {
                  setCustomBaseUrl(e.target.value);
                  if (error) {
                    setError(null);
                    setErrorCode(null);
                    setCanSaveLater(false);
                  }
                }}
                disabled={isBusy}
                autoComplete="off"
                spellCheck={false}
                placeholder="https://api.example.com/v1"
                className="h-9 w-full rounded-md border border-line bg-surface-2 px-3 font-mono text-xs max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none disabled:opacity-55"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="quick-ai-model"
                className="text-xs font-medium text-fg-secondary"
              >
                模型名称
              </label>
              <input
                id="quick-ai-model"
                type="text"
                value={customModel}
                onChange={(e) => {
                  setCustomModel(e.target.value);
                  if (error) {
                    setError(null);
                    setErrorCode(null);
                    setCanSaveLater(false);
                  }
                }}
                disabled={isBusy}
                autoComplete="off"
                spellCheck={false}
                placeholder="例如 deepseek-chat"
                className="h-9 w-full rounded-md border border-line bg-surface-2 px-3 font-mono text-xs max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none disabled:opacity-55"
              />
            </div>
          </div>
        )}

        {/* Verification success notice */}
        {verifiedDone && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-md border border-success-border bg-success-bg px-3 py-2 text-xs text-success-fg"
          >
            <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>已验证并保存</span>
          </div>
        )}

        {/* Error banner with contextual actions */}
        {error && !verifiedDone && (
          <div
            role="alert"
            className="space-y-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger-fg"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className="mt-0.5 size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="break-words [overflow-wrap:anywhere]">{error}</span>
            </div>

            {errorCode === "insufficient_balance" && (
              <div className="pl-5">
                <a
                  href={topUpUrl}
                  onClick={(e) => {
                    e.preventDefault();
                    void openExternalUrl(topUpUrl);
                  }}
                  className="inline-flex items-center gap-1 font-medium text-danger-fg underline underline-offset-2 transition-opacity hover:opacity-80"
                >
                  <span>去充值余额</span>
                  <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
                </a>
              </div>
            )}

            {canSaveLater && (
              <div className="pl-5">
                <button
                  type="button"
                  disabled={savingLater}
                  onClick={() => void handleSaveWithoutTest()}
                  className="text-[11px] text-fg-secondary underline underline-offset-2 transition-colors hover:text-fg disabled:opacity-50"
                >
                  {savingLater ? "正在保存…" : "先保存，稍后再测"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Bottom link to full AI settings */}
        <div className="flex items-center justify-between pt-0.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              onClose();
              openSettings("ai");
            }}
            className="text-xs text-fg-muted underline-offset-2 transition-colors hover:text-fg hover:underline disabled:opacity-50"
          >
            完整模型与看图设置
          </button>
          {provider === "deepseek" && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setProvider("custom");
                setError(null);
                setErrorCode(null);
                setCanSaveLater(false);
              }}
              className="text-xs text-fg-muted underline-offset-2 transition-colors hover:text-fg hover:underline disabled:opacity-50"
            >
              使用其他 AI 服务
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
