"use client";

import { IS_PUBLIC_WEB_BUILD, isPublicWebRuntime } from "@/lib/api-client";
import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/cn";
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
  hideEnvKey?: boolean;
}

const PROCESS_TITLE =
  "当前由外部启动参数提供，保存后会立即生效，但重新打开时若外部仍传入该值将再次覆盖";

function getSourceLabel(source: EnvValueSource): string {
  switch (source) {
    case "browser":
      return "浏览器设置";
    case "env.local":
      return "本机设置";
    case "env":
      return "配置文件";
    case "process":
      return "外部配置";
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
  hideEnvKey = false,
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
      ? "border-warning-border bg-warning-bg text-warning-fg"
      : badge?.tone === "emerald"
        ? "border-success-border bg-success-bg text-success-fg"
        : "border-line bg-hover-subtle text-fg-muted";

  return (
    <div className={`space-y-1.5 ${fullWidth ? "md:col-span-2" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] font-medium text-fg"
        >
          {isDirty && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
              title="有未保存修改"
            />
          )}
          <span>{label}</span>
          {!hideEnvKey && (
            <code className="rounded bg-hover-subtle px-1.5 py-0.5 font-mono text-[10px] font-normal text-fg-subtle">
              {envKey}
            </code>
          )}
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
              <span className="rounded-md border border-warning-border bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning-fg">
                保存后恢复默认
              </span>
              {!disabled && (
                <button
                  type="button"
                  onClick={handleReset}
                  aria-label={`撤销 ${label} 恢复默认`}
                  className="inline-flex items-center gap-1 rounded-md border border-line bg-hover-subtle px-2 py-0.5 text-[10px] font-medium text-fg-secondary transition-colors hover:border-line-strong hover:bg-hover-strong hover:text-fg"
                >
                  <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.75} />
                  撤销恢复默认
                </button>
              )}
            </>
          )}
          {!IS_PUBLIC_WEB_BUILD && !isPublicWebRuntime() && state.source !== "default" && (
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] ${
                state.source === "process"
                  ? "border-warning-border bg-warning-bg text-warning-fg"
                  : "border-line bg-hover-subtle text-fg-muted"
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
          className={cn(
            "w-full rounded-lg border border-line bg-surface px-3 py-2 text-fg placeholder:text-fg-subtle transition-colors focus:border-accent/60 focus:bg-elevated focus:outline-none disabled:cursor-not-allowed disabled:opacity-55",
            mono
              ? "font-mono text-[12px] max-md:text-[13px] placeholder:font-sans placeholder:text-[12px]"
              : "text-[13px] max-md:text-[14px]",
            canResetToDefault && "pr-9"
          )}
        />
        {canResetToDefault && (
          <button
            type="button"
            onClick={handleReset}
            title={state.defaultValue ? `恢复默认（${state.defaultValue}）` : "清空并恢复默认"}
            aria-label={`恢复 ${label} 默认值`}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-fg-subtle transition-colors hover:bg-hover hover:text-fg-secondary"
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
                    ? "border-accent/45 bg-accent/15 text-accent-fg"
                    : "border-line bg-hover-subtle text-fg-muted hover:border-line-strong hover:text-fg-secondary"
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
        <p className="break-words text-[11px] leading-relaxed text-fg-muted [overflow-wrap:anywhere]">
          {helperText}
        </p>
      )}
    </div>
  );
}
