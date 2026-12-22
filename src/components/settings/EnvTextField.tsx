"use client";

import { RotateCcw } from "lucide-react";
import type {
  EnvPlainFieldState,
  EnvPlainKey,
  EnvValueSource,
} from "@/types/domain";

export interface EnvFieldPreset {
  value: string;
  label?: string;
  note?: string;
}

interface EnvTextFieldProps {
  label: string;
  envKey: EnvPlainKey;
  state: EnvPlainFieldState;
  draftValue: string | null | undefined;
  onChange: (next: string | null | undefined) => void;
  placeholder?: string;
  helperText?: string;
  mono?: boolean;
  disabled?: boolean;
  badge?: { text: string; tone: "amber" | "emerald" | "zinc" };
  presets?: EnvFieldPreset[];
  fullWidth?: boolean;
}

const PROCESS_TITLE =
  "当前由终端环境变量注入，写入 .env.local 会立即生效，但重启时若终端仍导出该变量将再次覆盖";

function getSourceLabel(source: EnvValueSource): string {
  switch (source) {
    case "env.local":
      return ".env.local";
    case "env":
      return ".env";
    case "process":
      return "终端环境变量";
    default:
      return "";
  }
}

export function EnvTextField({
  label,
  envKey,
  state,
  draftValue,
  onChange,
  placeholder,
  helperText,
  mono = false,
  disabled = false,
  badge,
  presets,
  fullWidth = false,
}: EnvTextFieldProps) {
  const isDirty = draftValue !== undefined;
  const displayedValue =
    draftValue === null
      ? ""
      : draftValue !== undefined
        ? draftValue
        : state.value;

  const effectiveForPreset = displayedValue.trim() || state.defaultValue;
  const inputId = `env-plain-${envKey}`;

  const isPendingReset = draftValue === null;
  const canResetToDefault =
    !disabled &&
    !isPendingReset &&
    (isDirty ||
      (state.value !== "" && state.value !== state.defaultValue) ||
      (state.source !== "default" && state.value !== ""));

  const handleInputChange = (raw: string) => {
    if (raw === "") {
      onChange(state.value === "" ? undefined : null);
      return;
    }
    if (raw === state.value) {
      onChange(undefined);
      return;
    }
    onChange(raw);
  };

  const handleReset = () => {
    if (state.value === "" && state.source === "default") {
      onChange(undefined);
      return;
    }
    if (draftValue === null) {
      onChange(undefined);
      return;
    }
    onChange(null);
  };

  const handlePresetClick = (value: string) => {
    if (disabled) return;
    if (value === state.value) {
      onChange(undefined);
    } else {
      onChange(value);
    }
  };

  const badgeClass =
    badge?.tone === "amber"
      ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
      : badge?.tone === "emerald"
        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
        : "border-line bg-white/[0.04] text-zinc-400";

  return (
    <div className={`space-y-1.5 ${fullWidth ? "md:col-span-2" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-medium text-zinc-200"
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
          {badge && (
            <span
              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${badgeClass}`}
            >
              {badge.text}
            </span>
          )}
        </label>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {isPendingReset && (
            <>
              <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                保存后恢复默认
              </span>
              {!disabled && (
                <button
                  type="button"
                  onClick={handleReset}
                  aria-label={`撤销 ${label} 恢复默认`}
                  className="inline-flex items-center gap-1 rounded-md border border-line bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-zinc-200 transition-colors hover:border-line-strong hover:bg-white/[0.08] hover:text-white"
                >
                  <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.75} />
                  撤销恢复默认
                </button>
              )}
            </>
          )}
          {state.source !== "default" && (
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] ${
                state.source === "process"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                  : "border-line bg-white/[0.03] text-zinc-400"
              }`}
              title={state.source === "process" ? PROCESS_TITLE : undefined}
            >
              {getSourceLabel(state.source)}
            </span>
          )}
        </div>
      </div>

      <div className="relative">
        <input
          id={inputId}
          type="text"
          value={displayedValue}
          onChange={(e) => handleInputChange(e.target.value)}
          disabled={disabled}
          spellCheck={false}
          placeholder={placeholder ?? state.defaultValue}
          className={`w-full rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-accent/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 ${
            mono ? "font-mono text-xs" : ""
          } ${canResetToDefault ? "pr-9" : ""}`}
        />
        {canResetToDefault && (
          <button
            type="button"
            onClick={handleReset}
            title={state.defaultValue ? `恢复默认（${state.defaultValue}）` : "清空并恢复默认"}
            aria-label={`恢复 ${label} 默认值`}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {presets && presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {presets.map((preset) => {
            const active = effectiveForPreset === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => handlePresetClick(preset.value)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  active
                    ? "border-accent/45 bg-accent/15 text-accent-strong"
                    : "border-line bg-white/[0.03] text-zinc-400 hover:border-line-strong hover:text-zinc-200"
                }`}
              >
                <span>{preset.label ?? preset.value}</span>
                {preset.note && (
                  <span className="font-sans text-[10px] opacity-75">
                    · {preset.note}
                  </span>
                )}
              </button>
            );
          })}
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
