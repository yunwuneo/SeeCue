"use client";

import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { SelfLifeProfile } from "@/types/domain";
import { Button } from "./ui";

export interface SelfSocialPresenceCardProps {
  lifeProfile: SelfLifeProfile;
  onChange: (
    field: keyof Omit<SelfLifeProfile, "sourceSummary">,
    value: string | string[]
  ) => void;
  dirtyFields: Set<string>;
  fieldOrigin: Record<string, "social" | "manual" | "distill">;
  variant?: "card" | "bare";
  highlightedFieldId?: string | null;
}

function isLifeProfileEmpty(lp: SelfLifeProfile): boolean {
  return (
    lp.interests.length === 0 &&
    lp.valueHighlights.length === 0 &&
    !lp.lifestyle.trim() &&
    !lp.appearanceAndStyle.trim() &&
    !lp.publicExpressionStyle.trim() &&
    !lp.publicImpression.trim() &&
    !lp.selfBioSummary.trim()
  );
}

function SocialDirtyMarker() {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-accent-fg">
      <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
      来自社媒 · 未保存
    </span>
  );
}

function ChipEditor({
  id,
  label,
  values,
  maxItems,
  placeholder,
  fromSocialDirty,
  highlighted,
  variant,
  onChange,
}: {
  id: string;
  label: string;
  values: string[];
  maxItems: number;
  placeholder: string;
  fromSocialDirty: boolean;
  highlighted: boolean;
  variant: "card" | "bare";
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const addTokens = (raw: string) => {
    const tokens = raw
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    const seen = new Set(values);
    const next = [...values];
    for (const token of tokens) {
      if (next.length >= maxItems) break;
      if (!seen.has(token)) {
        seen.add(token);
        next.push(token);
      }
    }
    if (next.length !== values.length) {
      onChange(next);
    }
    setDraft("");
  };

  const dedupedValues = Array.from(new Set(values));

  const content = (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {dedupedValues.map((chip) => (
          <span
            key={chip}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-xs text-fg-secondary"
          >
            <span>{chip}</span>
            <button
              type="button"
              onClick={() => onChange(dedupedValues.filter((v) => v !== chip))}
              aria-label={`移除 ${chip}`}
              className="text-fg-subtle transition-colors hover:text-danger-fg"
            >
              <X className="size-3" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </span>
        ))}

        {dedupedValues.length < maxItems && (
          <div className="flex min-w-[140px] flex-1 items-center gap-1">
            <input
              id={`${id}-input`}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter" || e.key === "," || e.key === "，") {
                  e.preventDefault();
                  addTokens(draft);
                } else if (
                  e.key === "Backspace" &&
                  !draft &&
                  dedupedValues.length > 0
                ) {
                  onChange(dedupedValues.slice(0, -1));
                }
              }}
              onBlur={() => {
                if (draft.trim()) addTokens(draft);
              }}
              placeholder={placeholder}
              className="w-full rounded-md bg-transparent py-1 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:outline-none"
            />
            {draft.trim() && (
              <button
                type="button"
                onClick={() => addTokens(draft)}
                aria-label="添加标签"
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-line bg-surface-2 text-fg-secondary transition-colors hover:border-line-strong hover:text-fg"
              >
                <Plus className="size-3" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] tabular-nums text-fg-subtle">
          {dedupedValues.length}/{maxItems}
        </span>
        {fromSocialDirty && <SocialDirtyMarker />}
      </div>
    </>
  );

  if (variant === "bare") {
    return (
      <div
        id={id}
        className={cn(
          "scroll-mt-8 border-b border-line py-3.5 transition-colors sm:grid sm:grid-cols-[112px_1fr] sm:items-start sm:gap-3",
          highlighted && "-mx-2 rounded-md bg-accent/[0.06] px-2 ring-1 ring-inset ring-accent/35"
        )}
      >
        <label
          htmlFor={`${id}-input`}
          className="mb-1.5 block text-xs text-fg-muted sm:mb-0 sm:pt-1"
        >
          {label}
        </label>
        <div
          className={cn(
            "min-w-0 rounded-md border px-2.5 py-1.5 transition-colors",
            fromSocialDirty
              ? "border-accent/45 bg-accent/[0.04]"
              : "border-line bg-surface-2/60"
          )}
        >
          {content}
        </div>
      </div>
    );
  }

  return (
    <div
      id={id}
      className={cn(
        "scroll-mt-8 rounded-md border p-3 transition-colors",
        fromSocialDirty
          ? "border-accent/45 bg-accent/[0.04]"
          : "border-line bg-surface-2/50",
        highlighted && "ring-1 ring-inset ring-accent/45"
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <label htmlFor={`${id}-input`} className="text-xs text-fg-secondary">
          {label}
        </label>
      </div>
      {content}
    </div>
  );
}

export function SelfSocialPresenceCard({
  lifeProfile,
  onChange,
  dirtyFields,
  fieldOrigin,
  variant = "card",
  highlightedFieldId = null,
}: SelfSocialPresenceCardProps) {
  const empty = isLifeProfileEmpty(lifeProfile);
  const [manualOpen, setManualOpen] = useState(() => !empty);
  useEffect(() => {
    if (!empty) setManualOpen(true);
  }, [empty]);
  const isExpanded = !empty || manualOpen;

  const lastMergedDateLabel = lifeProfile.sourceSummary?.lastMergedAt
    ? new Date(lifeProfile.sourceSummary.lastMergedAt).toISOString().slice(0, 10)
    : null;

  const isSocialDirty = (key: string) =>
    dirtyFields.has(key) && fieldOrigin[key] === "social";

  const isHighlighted = (id: string) => highlightedFieldId === id;

  const inputClass = (key: string) =>
    cn(
      "w-full rounded-md border px-3 py-1.5 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle transition-colors focus:outline-none",
      isSocialDirty(key)
        ? "border-accent/45 bg-accent/[0.04] focus:border-accent/70"
        : "border-line bg-surface-2/60 focus:border-accent/60"
    );

  const rowClass = (id: string) =>
    cn(
      "scroll-mt-8 transition-colors",
      variant === "bare" &&
        "border-b border-line py-3.5 sm:grid sm:grid-cols-[112px_1fr] sm:items-start sm:gap-3",
      isHighlighted(id) &&
        "-mx-2 rounded-md bg-accent/[0.06] px-2 ring-1 ring-inset ring-accent/35"
    );

  const wrapperClass =
    variant === "card"
      ? "space-y-4 rounded-lg border border-line bg-surface p-5"
      : "space-y-2";

  return (
    <div className={wrapperClass}>
      <div
        className={cn(
          "flex flex-wrap items-baseline justify-between gap-2",
          variant === "bare" ? "border-b border-line pb-3" : ""
        )}
      >
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-fg">公开形象</h2>
          <p className="mt-0.5 text-xs text-fg-subtle">
            用于寻找共鸣话题与第一印象判断，不改写私聊口语。
          </p>
        </div>
        {lastMergedDateLabel && (
          <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
            最近融合 {lastMergedDateLabel}
          </span>
        )}
      </div>

      {!isExpanded ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 py-4 text-xs text-fg-muted",
            variant === "card"
              ? "rounded-md border border-dashed border-line-strong bg-surface-2/40 px-4"
              : "border-b border-line"
          )}
        >
          <span>还没有公开形象信息，可从「导入素材」采集社媒生成，或手动填写。</span>
          <Button variant="subtle" size="sm" onClick={() => setManualOpen(true)}>
            手动填写
          </Button>
        </div>
      ) : (
        <div className={variant === "bare" ? "" : "space-y-4"}>
          {/* Self Bio Summary */}
          <div
            id="self-field-lifeProfile.selfBioSummary"
            className={rowClass("self-field-lifeProfile.selfBioSummary")}
          >
            <label
              htmlFor="self-input-lifeProfile.selfBioSummary"
              className={cn(
                "block text-xs text-fg-muted",
                variant === "bare" ? "mb-1.5 sm:mb-0 sm:pt-2" : "mb-1"
              )}
            >
              自我定位
            </label>
            <div className="min-w-0">
              <input
                id="self-input-lifeProfile.selfBioSummary"
                type="text"
                maxLength={120}
                value={lifeProfile.selfBioSummary}
                onChange={(e) => onChange("selfBioSummary", e.target.value)}
                placeholder="例如：外表松弛、骨子里较真的夜间摄影与咖啡爱好者"
                className={inputClass("lifeProfile.selfBioSummary")}
              />
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-[11px] tabular-nums text-fg-subtle">
                  {lifeProfile.selfBioSummary.length}/120
                </span>
                {isSocialDirty("lifeProfile.selfBioSummary") && (
                  <SocialDirtyMarker />
                )}
              </div>
            </div>
          </div>

          {/* Chip Editors */}
          <div className={variant === "bare" ? "" : "grid gap-4 md:grid-cols-2"}>
            <ChipEditor
              id="self-field-lifeProfile.interests"
              label="兴趣与日常"
              values={lifeProfile.interests}
              maxItems={12}
              placeholder="输入后回车或逗号添加…"
              fromSocialDirty={isSocialDirty("lifeProfile.interests")}
              highlighted={isHighlighted("self-field-lifeProfile.interests")}
              variant={variant}
              onChange={(next) => onChange("interests", next)}
            />
            <ChipEditor
              id="self-field-lifeProfile.valueHighlights"
              label="审美与价值观"
              values={lifeProfile.valueHighlights}
              maxItems={8}
              placeholder="例如：松弛感、长期主义…"
              fromSocialDirty={isSocialDirty("lifeProfile.valueHighlights")}
              highlighted={isHighlighted("self-field-lifeProfile.valueHighlights")}
              variant={variant}
              onChange={(next) => onChange("valueHighlights", next)}
            />
          </div>

          {/* Textarea fields */}
          <div className={variant === "bare" ? "" : "grid gap-4 md:grid-cols-2"}>
            <div
              id="self-field-lifeProfile.appearanceAndStyle"
              className={rowClass("self-field-lifeProfile.appearanceAndStyle")}
            >
              <label
                htmlFor="self-input-lifeProfile.appearanceAndStyle"
                className={cn(
                  "block text-xs text-fg-muted",
                  variant === "bare" ? "mb-1.5 sm:mb-0 sm:pt-2" : "mb-1"
                )}
              >
                外在穿搭
              </label>
              <div className="min-w-0">
                <textarea
                  id="self-input-lifeProfile.appearanceAndStyle"
                  rows={2}
                  maxLength={200}
                  value={lifeProfile.appearanceAndStyle}
                  onChange={(e) => onChange("appearanceAndStyle", e.target.value)}
                  placeholder="例如：偏简约 Clean Fit，多低饱和色调，镜头感自然"
                  className={inputClass("lifeProfile.appearanceAndStyle")}
                />
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] tabular-nums text-fg-subtle">
                    {lifeProfile.appearanceAndStyle.length}/200
                  </span>
                  {isSocialDirty("lifeProfile.appearanceAndStyle") && (
                    <SocialDirtyMarker />
                  )}
                </div>
              </div>
            </div>

            <div
              id="self-field-lifeProfile.lifestyle"
              className={rowClass("self-field-lifeProfile.lifestyle")}
            >
              <label
                htmlFor="self-input-lifeProfile.lifestyle"
                className={cn(
                  "block text-xs text-fg-muted",
                  variant === "bare" ? "mb-1.5 sm:mb-0 sm:pt-2" : "mb-1"
                )}
              >
                生活节奏
              </label>
              <div className="min-w-0">
                <textarea
                  id="self-input-lifeProfile.lifestyle"
                  rows={2}
                  maxLength={200}
                  value={lifeProfile.lifestyle}
                  onChange={(e) => onChange("lifestyle", e.target.value)}
                  placeholder="例如：工作日规律健身，周末喜欢探索城市小店与短途自驾"
                  className={inputClass("lifeProfile.lifestyle")}
                />
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] tabular-nums text-fg-subtle">
                    {lifeProfile.lifestyle.length}/200
                  </span>
                  {isSocialDirty("lifeProfile.lifestyle") && (
                    <SocialDirtyMarker />
                  )}
                </div>
              </div>
            </div>

            <div
              id="self-field-lifeProfile.publicExpressionStyle"
              className={rowClass("self-field-lifeProfile.publicExpressionStyle")}
            >
              <label
                htmlFor="self-input-lifeProfile.publicExpressionStyle"
                className={cn(
                  "block text-xs text-fg-muted",
                  variant === "bare" ? "mb-1.5 sm:mb-0 sm:pt-2" : "mb-1"
                )}
              >
                公开表达
              </label>
              <div className="min-w-0">
                <textarea
                  id="self-input-lifeProfile.publicExpressionStyle"
                  rows={2}
                  maxLength={160}
                  value={lifeProfile.publicExpressionStyle}
                  onChange={(e) =>
                    onChange("publicExpressionStyle", e.target.value)
                  }
                  placeholder="例如：文案简短克制，偏好留白与冷幽默，很少情绪宣泄"
                  className={inputClass("lifeProfile.publicExpressionStyle")}
                />
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] tabular-nums text-fg-subtle">
                    {lifeProfile.publicExpressionStyle.length}/160
                  </span>
                  {isSocialDirty("lifeProfile.publicExpressionStyle") && (
                    <SocialDirtyMarker />
                  )}
                </div>
              </div>
            </div>

            <div
              id="self-field-lifeProfile.publicImpression"
              className={rowClass("self-field-lifeProfile.publicImpression")}
            >
              <label
                htmlFor="self-input-lifeProfile.publicImpression"
                className={cn(
                  "block text-xs text-fg-muted",
                  variant === "bare" ? "mb-1.5 sm:mb-0 sm:pt-2" : "mb-1"
                )}
              >
                第一印象
              </label>
              <div className="min-w-0">
                <textarea
                  id="self-input-lifeProfile.publicImpression"
                  rows={2}
                  maxLength={200}
                  value={lifeProfile.publicImpression}
                  onChange={(e) => onChange("publicImpression", e.target.value)}
                  placeholder="例如：初看有点高冷距离感，互动后其实很好聊"
                  className={inputClass("lifeProfile.publicImpression")}
                />
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] tabular-nums text-fg-subtle">
                    {lifeProfile.publicImpression.length}/200
                  </span>
                  {isSocialDirty("lifeProfile.publicImpression") && (
                    <SocialDirtyMarker />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
