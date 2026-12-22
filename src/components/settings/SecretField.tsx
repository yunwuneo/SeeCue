"use client";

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
}

const PROCESS_TITLE =
  "当前由终端环境变量注入，写入 .env.local 会立即生效，但重启时若终端仍导出该变量将再次覆盖";

function getSourceBadgeText(source: EnvValueSource): string {
  switch (source) {
    case "env.local":
      return "已配置 · .env.local";
    case "env":
      return "已配置 · .env";
    case "process":
      return "终端环境变量";
    default:
      return "已配置";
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
      inputRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusNonce, disabled, state.configured, draft.mode]);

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
          className="flex items-center gap-2 text-xs font-medium text-zinc-200"
        >
          {isDirty && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
              title="有未保存修改"
            />
          )}
          <span>{label}</span>
          <code className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] font-normal text-zinc-500">
            {envKey}
          </code>
        </label>

        {!state.configured && (
          <span
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
            title={state.source === "process" ? PROCESS_TITLE : undefined}
          >
            {state.isPlaceholder ? "示例占位值" : "未配置"}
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
            className="w-full rounded-md border border-line bg-surface-2 px-3 py-2 pr-9 font-mono text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-accent/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-55"
          />
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            disabled={disabled}
            aria-label={revealed ? "隐藏输入内容" : "显示输入内容"}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-40"
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />}
          </button>
        </div>
      )}

      {/* State B: Configured (masked read-only) */}
      {isStateB && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/[0.04] px-3 py-2 font-mono text-sm text-zinc-300">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" strokeWidth={1.75} />
            <span className="truncate">{state.maskedValue || "••••••••"}</span>
            <span
              className={`rounded-md border px-1.5 py-0.5 font-sans text-[10px] font-medium ${
                state.source === "process"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                  : "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
              }`}
              title={state.source === "process" ? PROCESS_TITLE : undefined}
            >
              {getSourceBadgeText(state.source)}
            </span>
          </div>

          {!disabled && (
            <div className="flex shrink-0 items-center gap-1.5 font-sans text-xs">
              <button
                type="button"
                onClick={handleStartEdit}
                aria-label={`修改 ${label}`}
                className="rounded-md px-2 py-1 font-medium text-accent transition-colors hover:bg-accent/10 hover:text-accent-strong"
              >
                修改
              </button>
              <button
                type="button"
                onClick={() => onChange({ mode: "clear" })}
                aria-label={`清除 ${label}`}
                className="rounded-md px-2 py-1 text-zinc-400 transition hover:bg-rose-500/10 hover:text-rose-300"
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
                placeholder="输入新 Key，留空则保留原值"
                className="w-full rounded-md border border-accent/50 bg-surface-2 px-3 py-2 pr-9 font-mono text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-55"
              />
              <button
                type="button"
                onClick={() => setRevealed((v) => !v)}
                disabled={disabled}
                aria-label={revealed ? "隐藏新输入内容" : "显示新输入内容"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-40"
              >
                {revealed ? <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleCancelEdit}
              className="shrink-0 rounded-md border border-line px-3 py-2 text-xs text-zinc-400 transition-colors hover:border-line-strong hover:bg-white/[0.04] hover:text-zinc-200"
            >
              取消
            </button>
          </div>
          <div className="text-[11px] text-zinc-500">
            当前：<code className="font-mono text-zinc-400">{state.maskedValue || "••••••••"}</code>
          </div>
        </div>
      )}

      {/* State D: Pending clear */}
      {isStateD && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-500/30 bg-rose-500/[0.06] px-3 py-2 font-mono text-sm text-zinc-400">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate line-through">{state.maskedValue || "••••••••"}</span>
            <span className="rounded-md border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 font-sans text-[10px] font-medium text-rose-300">
              保存后清除
            </span>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange({ mode: "keep" })}
              className="inline-flex shrink-0 items-center gap-1 font-sans text-xs font-medium text-zinc-200 transition hover:text-white"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              撤销
            </button>
          )}
        </div>
      )}

      {/* Placeholder warning */}
      {isPlaceholderInput && (
        <div className="flex items-center gap-1.5 text-[11px] text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" strokeWidth={1.75} />
          <span>这是示例占位值，请填入真实 Key</span>
        </div>
      )}

      {/* Base URL origin change security warning */}
      {originChangedWarning && state.configured && draft.mode === "keep" && (
        <div className="flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/[0.08] px-2.5 py-1.5 text-[11px] text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" strokeWidth={1.75} />
          <span className="break-words [overflow-wrap:anywhere]">
            {isStateC
              ? "已修改 Base URL，请在此输入新 API Key，或点击取消后选择清除。"
              : "检测到对应 Base URL 的域名或端口已变更。为防止密钥泄露到其他服务器，请点击「修改」重新输入或「清除」该 Key 后再保存。"}
          </span>
        </div>
      )}

      {helperText && (
        <p className="break-words text-[11px] leading-relaxed text-zinc-400 [overflow-wrap:anywhere]">
          {helperText}
        </p>
      )}
    </div>
  );
}
