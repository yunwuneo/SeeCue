"use client";

import { IS_PUBLIC_WEB_BUILD, isPublicWebRuntime } from "@/lib/api-client";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  RotateCcw,
} from "lucide-react";
import type {
  EnvSecretFieldState,
  EnvSecretFieldUpdate,
  EnvSecretKey,
  EnvValueSource,
} from "@/types/domain";

interface SecretFieldProps {
  label: string;
  envKey: EnvSecretKey;
  state: EnvSecretFieldState;
  draft: EnvSecretFieldUpdate;
  onChange: (next: EnvSecretFieldUpdate) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  resetNonce?: number;
  focusNonce?: number;
  helperText?: string;
  placeholder?: string;
  originChangedWarning?: boolean;
  plainCopy?: boolean;
}

const PROCESS_TITLE =
  "当前由外部启动参数提供，保存后会立即生效，但重新打开时若外部仍传入该值将再次覆盖";

function getSourceBadgeText(source: EnvValueSource, plainCopy = false): string {
  if (plainCopy) {
    return "已保存";
  }
  switch (source) {
    case "env.local":
      return "已保存";
    case "env":
      return "已保存";
    case "process":
      return "外部配置";
    default:
      return "已保存";
  }
}

export function SecretField({
  label,
  envKey,
  state,
  draft,
  onChange,
  disabled = false,
  autoFocus = false,
  resetNonce = 0,
  focusNonce = 0,
  helperText,
  placeholder = "输入 API Key",
  originChangedWarning = false,
  plainCopy = false,
}: SecretFieldProps) {
  const [editing, setEditing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevResetNonceRef = useRef(resetNonce);
  const prevFocusNonceRef = useRef(focusNonce);
  const prevConfiguredRef = useRef(state.configured);

  const isDirty = draft.mode !== "keep";
  const inputValue = draft.mode === "set" ? draft.value : "";
  const isPlaceholderInput = inputValue.startsWith("sk-your-");

  // Exit local editing mode when resetNonce increments (save/discard),
  // when configured state flips, or when draft is cleared externally.
  useEffect(() => {
    const resetTriggered = resetNonce !== prevResetNonceRef.current;
    const configuredChanged = state.configured !== prevConfiguredRef.current;
    prevResetNonceRef.current = resetNonce;
    prevConfiguredRef.current = state.configured;

    if (resetTriggered || configuredChanged) {
      setEditing(false);
      setRevealed(false);
      return;
    }

    if (!state.configured && editing) {
      setEditing(false);
    }
    if (draft.mode === "clear" && editing) {
      setEditing(false);
    }
  }, [resetNonce, state.configured, draft.mode, editing]);

  // Reset reveal toggle when leaving edit mode or completing save
  useEffect(() => {
    if (state.configured && !editing && draft.mode === "keep") {
      setRevealed(false);
    }
  }, [state.configured, editing, draft.mode]);

  // Support imperative focus on deep-link navigation
  useEffect(() => {
    if (autoFocus && !disabled && (!state.configured || editing || draft.mode === "set")) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus({ preventScroll: true });
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [autoFocus, disabled, state.configured, editing, draft.mode]);

  // Support imperative focus requested after save error (e.g. Base URL origin mismatch)
  useEffect(() => {
    if (focusNonce === prevFocusNonceRef.current) return;
    prevFocusNonceRef.current = focusNonce;
    if (focusNonce <= 0 || disabled) return;

    if (state.configured && draft.mode !== "set") {
      setRevealed(false);
      setEditing(true);
    }
    const timer = window.setTimeout(() => {
      document
        .getElementById(`env-secret-wrapper-${envKey}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      inputRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusNonce, disabled, state.configured, draft.mode, envKey]);

  const handleInputChange = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onChange({ mode: "keep" });
    } else {
      onChange({ mode: "set", value: trimmed });
    }
  };

  const handleStartEdit = () => {
    setRevealed(false);
    setEditing(true);
    window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
  };

  const handleCancelEdit = () => {
    setEditing(false);
    setRevealed(false);
    onChange({ mode: "keep" });
  };

  const isStateD = state.configured && draft.mode === "clear";
  const isStateC = state.configured && (editing || draft.mode === "set");
  const isStateB = state.configured && draft.mode === "keep" && !editing;
  // State A is !state.configured

  const inputId = `env-secret-${envKey}`;

  return (
    <div id={`env-secret-wrapper-${envKey}`} className="scroll-mt-24 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={isStateB || isStateD ? undefined : inputId}
          className="flex items-center gap-2 text-[13px] font-medium text-fg"
        >
          {isDirty && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
              title="有未保存修改"
            />
          )}
          <span>{label}</span>
          {!plainCopy && (
            <code className="rounded bg-hover-subtle px-1.5 py-0.5 font-mono text-[10px] font-normal text-fg-subtle">
              {envKey}
            </code>
          )}
        </label>

        {!state.configured && (
          <span
            className="inline-flex items-center gap-1 rounded-md border border-warning-border bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning-fg"
            title={!IS_PUBLIC_WEB_BUILD && !isPublicWebRuntime() && state.source === "process" ? PROCESS_TITLE : undefined}
          >
            {state.isPlaceholder ? "示例占位值" : "未填写"}
          </span>
        )}
      </div>

      {/* State A: Unconfigured */}
      {!state.configured && (
        <div className="relative">
          <input
            ref={inputRef}
            id={inputId}
            type={revealed ? "text" : "password"}
            value={inputValue}
            onChange={(e) => handleInputChange(e.target.value)}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            placeholder={placeholder}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 pr-9 font-mono text-[12px] max-md:text-[13px] text-fg placeholder:font-sans placeholder:text-[12px] placeholder:text-fg-subtle transition-colors focus:border-accent/60 focus:bg-elevated focus:outline-none disabled:cursor-not-allowed disabled:opacity-55"
          />
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            disabled={disabled}
            aria-label={revealed ? "隐藏输入内容" : "显示输入内容"}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-fg-subtle transition-colors hover:bg-hover hover:text-fg-secondary disabled:opacity-40"
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />}
          </button>
        </div>
      )}

      {/* State B: Configured (masked read-only) */}
      {isStateB && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success-border bg-success-bg px-3 py-2 font-mono text-[11px] text-fg-secondary">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <CheckCircle2 className="size-3.5 shrink-0 text-success-fg" strokeWidth={1.75} />
            <span className="truncate tabular-nums">{state.maskedValue || "••••••••"}</span>
            {!IS_PUBLIC_WEB_BUILD && !isPublicWebRuntime() && (
              <span
                className={`rounded-full border px-1.5 py-0.5 font-sans text-[10px] font-medium leading-none ${
                  state.source === "process"
                    ? "border-warning-border bg-warning-bg text-warning-fg"
                    : "border-success-border bg-success-bg text-success-fg"
                }`}
                title={state.source === "process" ? PROCESS_TITLE : undefined}
              >
                {getSourceBadgeText(state.source, plainCopy)}
              </span>
            )}
          </div>

          {!disabled && (
            <div className="flex shrink-0 items-center gap-1 font-sans text-[11px]">
              <button
                type="button"
                onClick={handleStartEdit}
                aria-label={`修改 ${label}`}
                className="rounded-md px-2 py-1 font-medium text-accent-fg transition-colors hover:bg-accent/10"
              >
                修改
              </button>
              <button
                type="button"
                onClick={() => onChange({ mode: "clear" })}
                aria-label={`清除 ${label}`}
                className="rounded-md px-2 py-1 text-fg-muted transition hover:bg-danger-bg hover:text-danger-fg"
              >
                清除
              </button>
            </div>
          )}
        </div>
      )}

      {/* State C: Editing existing configured secret */}
      {isStateC && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                ref={inputRef}
                id={inputId}
                type={revealed ? "text" : "password"}
                value={inputValue}
                onChange={(e) => handleInputChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    handleCancelEdit();
                  }
                }}
                disabled={disabled}
                autoComplete="off"
                spellCheck={false}
                placeholder={plainCopy ? "输入新的 API Key，留空保留原值" : "输入新的 API Key，留空保留原值"}
                className="w-full rounded-lg border border-accent/50 bg-surface px-3 py-2 pr-9 font-mono text-[12px] max-md:text-[13px] text-fg placeholder:font-sans placeholder:text-[12px] placeholder:text-fg-subtle transition-colors focus:border-accent focus:bg-elevated focus:outline-none disabled:cursor-not-allowed disabled:opacity-55"
              />
              <button
                type="button"
                onClick={() => setRevealed((v) => !v)}
                disabled={disabled}
                aria-label={revealed ? "隐藏新输入内容" : "显示新输入内容"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-fg-subtle transition-colors hover:bg-hover hover:text-fg-secondary disabled:opacity-40"
              >
                {revealed ? <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleCancelEdit}
              className="shrink-0 rounded-lg border border-line px-3 py-2 text-[12px] text-fg-muted transition-colors hover:border-line-strong hover:bg-hover-subtle hover:text-fg-secondary"
            >
              取消
            </button>
          </div>
          <div className="text-[11px] text-fg-subtle">
            当前：<code className="font-mono text-fg-muted">{state.maskedValue || "••••••••"}</code>
          </div>
        </div>
      )}

      {/* State D: Pending clear */}
      {isStateD && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 font-mono text-[11px] text-fg-muted">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate tabular-nums line-through">{state.maskedValue || "••••••••"}</span>
            <span className="rounded-full border border-danger-border bg-danger-bg px-1.5 py-0.5 font-sans text-[10px] font-medium leading-none text-danger-fg">
              保存后清除
            </span>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange({ mode: "keep" })}
              className="inline-flex shrink-0 items-center gap-1 font-sans text-[11px] font-medium text-fg-secondary transition hover:text-fg"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              撤销
            </button>
          )}
        </div>
      )}

      {/* Placeholder warning */}
      {isPlaceholderInput && (
        <div className="flex items-center gap-1.5 text-[11px] text-warning-fg">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning-fg" strokeWidth={1.75} />
          <span>这是示例占位值，请填入真实 API Key</span>
        </div>
      )}

      {/* Base URL origin change security warning */}
      {originChangedWarning && state.configured && draft.mode === "keep" && (
        <div className="flex items-start gap-1.5 rounded-md border border-warning-border bg-warning-bg px-2.5 py-1.5 text-[11px] text-warning-fg">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-fg" strokeWidth={1.75} />
          <span className="break-words [overflow-wrap:anywhere]">
            {isStateC
              ? plainCopy
                ? "已修改服务地址，请重新填写 API Key，或点击取消后清除。"
                : "已修改服务地址（Base URL），请在此填写新的 API Key，或点取消后清除。"
              : plainCopy
                ? "服务地址已变更。为保护你的 API Key 安全，请点「修改」重新填写或点「清除」后再保存。"
                : "服务地址（Base URL）已变更。为防止 API Key 发到其他服务器，请点「修改」重新填写或点「清除」后再保存。"}
          </span>
        </div>
      )}

      {helperText && (
        <p className="break-words text-[11px] leading-relaxed text-fg-muted [overflow-wrap:anywhere]">
          {helperText}
        </p>
      )}
    </div>
  );
}
