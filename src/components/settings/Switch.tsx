"use client";

import { useId } from "react";

interface SwitchProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
  ariaLabel?: string;
  className?: string;
}

export function Switch({
  id,
  checked,
  onChange,
  disabled = false,
  label,
  description,
  ariaLabel,
  className = "",
}: SwitchProps) {
  const autoId = useId();
  const descId = description ? `${id ?? autoId}-desc` : undefined;

  const handleToggle = () => {
    if (disabled) return;
    onChange(!checked);
  };

  const button = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={!label ? ariaLabel : undefined}
      aria-describedby={descId}
      disabled={disabled}
      onClick={handleToggle}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-45 motion-safe:transition-colors ${
        checked
          ? "border-accent/60 bg-accent"
          : "border-line-strong bg-hover-strong"
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full motion-safe:transition-transform ${
          checked ? "translate-x-[18px] bg-on-accent" : "translate-x-[3px] bg-fg-subtle"
        }`}
      />
    </button>
  );

  if (!label && !description) {
    return button;
  }

  return (
    <div className="flex items-start justify-between gap-4">
      <label
        htmlFor={id}
        className={`min-w-0 flex-1 select-none ${
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
        }`}
      >
        {label && (
          <div className="text-[13px] font-medium text-fg">{label}</div>
        )}
        {description && (
          <div
            id={descId}
            className="mt-0.5 text-[11px] leading-relaxed text-fg-muted"
          >
            {description}
          </div>
        )}
      </label>
      <div className="pt-0.5">{button}</div>
    </div>
  );
}
