"use client";

import { useEffect, useState } from "react";
import { Compass, Plus, Shirt, X } from "lucide-react";
import type { SelfLifeProfile } from "@/types/domain";

interface SelfSocialPresenceCardProps {
  lifeProfile: SelfLifeProfile;
  onChange: (
    field: keyof Omit<SelfLifeProfile, "sourceSummary">,
    value: string | string[]
  ) => void;
  dirtyFields: Set<string>;
  fieldOrigin: Record<string, "social" | "manual" | "distill">;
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

function ChipEditor({
  id,
  label,
  values,
  maxItems,
  placeholder,
  fromSocialDirty,
  onChange,
}: {
  id: string;
  label: string;
  values: string[];
  maxItems: number;
  placeholder: string;
  fromSocialDirty: boolean;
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

  return (
    <div
      id={id}
      className={`scroll-mt-8 rounded-xl border p-3 transition ${
        fromSocialDirty
          ? "border-sky-400/45 bg-sky-500/[0.06]"
          : "border-white/[0.08] bg-[#0b0d12]/60"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`${id}-input`} className="text-xs text-zinc-300">
          {label}
          <span className="ml-1.5 text-[10px] tabular-nums text-zinc-500">
            {dedupedValues.length}/{maxItems}
          </span>
        </label>
        {fromSocialDirty && (
          <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
            来自社媒 · 未保存
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {dedupedValues.map((chip) => (
          <span
            key={chip}
            className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[11px] text-zinc-100"
          >
            <span>{chip}</span>
            <button
              type="button"
              onClick={() => onChange(dedupedValues.filter((v) => v !== chip))}
              aria-label={`移除 ${chip}`}
              className="text-zinc-400 transition hover:text-rose-300"
            >
              <X className="h-2.5 w-2.5" />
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
              className="w-full bg-transparent py-0.5 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none"
            />
            {draft.trim() && (
              <button
                type="button"
                onClick={() => addTokens(draft)}
                aria-label="添加标签"
                className="rounded bg-white/[0.08] p-0.5 text-zinc-300 hover:bg-white/[0.15]"
              >
                <Plus className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function SelfSocialPresenceCard({
  lifeProfile,
  onChange,
  dirtyFields,
  fieldOrigin,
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

  const fieldRingClass = (key: string) =>
    isSocialDirty(key)
      ? "border-sky-400/45 bg-sky-500/[0.06] focus:border-sky-400/70"
      : "border-white/10 bg-[#0b0d12] focus:border-sky-400/50";

  return (
    <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Compass className="h-4 w-4 text-sky-400" />
            社交展示面与生活特质（Social Presence）
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            这是你在公开主页上呈现的一面，用于推演参谋脑寻找共鸣话题与判断对方对你的第一印象，不会改写你的私聊口语语气。
          </p>
        </div>
        {lastMergedDateLabel && (
          <span className="shrink-0 rounded-md border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[10px] tabular-nums text-sky-200">
            最近融合于 {lastMergedDateLabel}
          </span>
        )}
      </div>

      {!isExpanded ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-white/12 bg-[#0b0d12]/50 px-4 py-3 text-xs text-zinc-400">
          <span>
            还没有展示面信息。可在上方『社交媒体采集』自动生成，或手动补充。
          </span>
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="shrink-0 rounded-lg border border-sky-400/35 bg-sky-500/12 px-3 py-1 text-[11px] font-medium text-sky-200 transition hover:bg-sky-500/22"
          >
            手动填写
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Self Bio Summary */}
          <div id="self-field-lifeProfile.selfBioSummary" className="scroll-mt-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="self-input-lifeProfile.selfBioSummary"
                className="text-xs text-zinc-400"
              >
                一句话立体自我定位
              </label>
              <div className="flex items-center gap-2">
                {isSocialDirty("lifeProfile.selfBioSummary") && (
                  <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                    来自社媒 · 未保存
                  </span>
                )}
                <span className="text-[10px] tabular-nums text-zinc-500">
                  {lifeProfile.selfBioSummary.length}/120
                </span>
              </div>
            </div>
            <input
              id="self-input-lifeProfile.selfBioSummary"
              type="text"
              maxLength={120}
              value={lifeProfile.selfBioSummary}
              onChange={(e) => onChange("selfBioSummary", e.target.value)}
              placeholder="例如：外表松弛感强、骨子里有点较真的夜间摄影与咖啡爱好者"
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none ${fieldRingClass(
                "lifeProfile.selfBioSummary"
              )}`}
            />
          </div>

          {/* Chip Editors */}
          <div className="grid gap-4 md:grid-cols-2">
            <ChipEditor
              id="self-field-lifeProfile.interests"
              label="兴趣与生活方式标签"
              values={lifeProfile.interests}
              maxItems={12}
              placeholder="输入后回车或逗号添加…"
              fromSocialDirty={isSocialDirty("lifeProfile.interests")}
              onChange={(next) => onChange("interests", next)}
            />
            <ChipEditor
              id="self-field-lifeProfile.valueHighlights"
              label="审美与价值观关键词"
              values={lifeProfile.valueHighlights}
              maxItems={8}
              placeholder="例如：松弛感、长期主义…"
              fromSocialDirty={isSocialDirty("lifeProfile.valueHighlights")}
              onChange={(next) => onChange("valueHighlights", next)}
            />
          </div>

          {/* Textarea grid */}
          <div className="grid gap-4 md:grid-cols-2">
            <div
              id="self-field-lifeProfile.appearanceAndStyle"
              className="scroll-mt-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="self-input-lifeProfile.appearanceAndStyle"
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400"
                >
                  <Shirt className="h-3.5 w-3.5 text-violet-300" />
                  外在形象与穿搭气质
                </label>
                <div className="flex items-center gap-2">
                  {isSocialDirty("lifeProfile.appearanceAndStyle") && (
                    <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                      来自社媒 · 未保存
                    </span>
                  )}
                  <span className="text-[10px] tabular-nums text-zinc-500">
                    {lifeProfile.appearanceAndStyle.length}/200
                  </span>
                </div>
              </div>
              <textarea
                id="self-input-lifeProfile.appearanceAndStyle"
                rows={3}
                maxLength={200}
                value={lifeProfile.appearanceAndStyle}
                onChange={(e) => onChange("appearanceAndStyle", e.target.value)}
                placeholder="例如：偏简约 Clean Fit 穿搭，多黑白灰低饱和色调，镜头感自然"
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 focus:outline-none ${fieldRingClass(
                  "lifeProfile.appearanceAndStyle"
                )}`}
              />
            </div>

            <div id="self-field-lifeProfile.lifestyle" className="scroll-mt-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="self-input-lifeProfile.lifestyle"
                  className="text-xs text-zinc-400"
                >
                  日常生活方式与节奏
                </label>
                <div className="flex items-center gap-2">
                  {isSocialDirty("lifeProfile.lifestyle") && (
                    <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                      来自社媒 · 未保存
                    </span>
                  )}
                  <span className="text-[10px] tabular-nums text-zinc-500">
                    {lifeProfile.lifestyle.length}/200
                  </span>
                </div>
              </div>
              <textarea
                id="self-input-lifeProfile.lifestyle"
                rows={3}
                maxLength={200}
                value={lifeProfile.lifestyle}
                onChange={(e) => onChange("lifestyle", e.target.value)}
                placeholder="例如：工作日规律健身，周末喜欢探索城市小店与短途自驾"
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 focus:outline-none ${fieldRingClass(
                  "lifeProfile.lifestyle"
                )}`}
              />
            </div>

            <div
              id="self-field-lifeProfile.publicExpressionStyle"
              className="scroll-mt-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="self-input-lifeProfile.publicExpressionStyle"
                  className="text-xs text-zinc-400"
                >
                  公开社媒表达特点
                </label>
                <div className="flex items-center gap-2">
                  {isSocialDirty("lifeProfile.publicExpressionStyle") && (
                    <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                      来自社媒 · 未保存
                    </span>
                  )}
                  <span className="text-[10px] tabular-nums text-zinc-500">
                    {lifeProfile.publicExpressionStyle.length}/160
                  </span>
                </div>
              </div>
              <textarea
                id="self-input-lifeProfile.publicExpressionStyle"
                rows={3}
                maxLength={160}
                value={lifeProfile.publicExpressionStyle}
                onChange={(e) =>
                  onChange("publicExpressionStyle", e.target.value)
                }
                placeholder="例如：文案简短克制，偏好留白与冷幽默，很少发长篇情绪宣泄"
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 focus:outline-none ${fieldRingClass(
                  "lifeProfile.publicExpressionStyle"
                )}`}
              />
            </div>

            <div
              id="self-field-lifeProfile.publicImpression"
              className="scroll-mt-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="self-input-lifeProfile.publicImpression"
                  className="text-xs text-zinc-400"
                >
                  主页第一印象 / 反差感
                </label>
                <div className="flex items-center gap-2">
                  {isSocialDirty("lifeProfile.publicImpression") && (
                    <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                      来自社媒 · 未保存
                    </span>
                  )}
                  <span className="text-[10px] tabular-nums text-zinc-500">
                    {lifeProfile.publicImpression.length}/200
                  </span>
                </div>
              </div>
              <textarea
                id="self-input-lifeProfile.publicImpression"
                rows={3}
                maxLength={200}
                value={lifeProfile.publicImpression}
                onChange={(e) => onChange("publicImpression", e.target.value)}
                placeholder="例如：初看有点高冷有距离感，但互动后反差感很强、其实挺好聊"
                className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 focus:outline-none ${fieldRingClass(
                  "lifeProfile.publicImpression"
                )}`}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
