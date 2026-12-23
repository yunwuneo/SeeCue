"use client";

import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";

interface NumberStepperProps {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  onStepCommit?: (next: number) => void;
  onBlurCommit?: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  unit?: string;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function NumberStepper({
  id,
  value,
  min,
  max,
  step = 1,
  onChange,
  onStepCommit,
  onBlurCommit,
  disabled = false,
  ariaLabel = "数值调整",
  unit,
}: NumberStepperProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commitDelta = (delta: number, immediate = true) => {
    if (disabled) return;
    const next = clamp(value + delta, min, max);
    setDraft(String(next));
    if (next !== value) {
      if (immediate && onStepCommit) {
        onStepCommit(next);
      } else {
        onChange(next);
      }
    }
  };

  const handleInputChange = (raw: string) => {
    setDraft(raw);
    if (raw.trim() === "") return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const clamped = clamp(parsed, min, max);
    if (clamped !== value) {
      onChange(clamped);
    }
  };

  const handleBlur = () => {
    const parsed = Number(draft);
    const next = Number.isFinite(parsed) && draft.trim() !== "" ? clamp(parsed, min, max) : value;
    setDraft(String(next));
    if (next !== value) {
      onChange(next);
    }
    onBlurCommit?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === "ArrowUp") {
      e.preventDefault();
      commitDelta(e.shiftKey ? 5 : step, !e.repeat);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      commitDelta(e.shiftKey ? -5 : -step, !e.repeat);
    }
  };

  const atMin = value <= min;
  const atMax = value >= max;

  return (
    <div className="inline-flex items-center gap-1.5">
      <div className="inline-flex items-center overflow-hidden rounded-md border border-line-strong bg-surface-2">
        <button
          type="button"
          onClick={() => commitDelta(-step, true)}
          disabled={disabled || atMin}
          aria-label={`${ariaLabel}减 ${step}`}
          className="flex h-8 w-8 items-center justify-center border-r border-line text-fg-secondary transition-colors hover:bg-hover hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <input
          id={id}
          type="text"
          role="spinbutton"
          inputMode="numeric"
          pattern="[0-9]*"
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          disabled={disabled}
          value={draft}
          onChange={(e) => handleInputChange(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          className="h-8 w-12 bg-transparent text-center text-xs max-md:text-base font-semibold tabular-nums text-fg focus:bg-hover-subtle focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="button"
          onClick={() => commitDelta(step, true)}
          disabled={disabled || atMax}
          aria-label={`${ariaLabel}加 ${step}`}
          className="flex h-8 w-8 items-center justify-center border-l border-line text-fg-secondary transition-colors hover:bg-hover hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>
      {unit && <span className="text-[11px] text-fg-subtle">{unit}</span>}
    </div>
  );
}
