"use client";

import { useEffect, useState } from "react";
import { AlertCircle, ChevronDown, ImagePlus, Send, Sparkles } from "lucide-react";
import { isMobileLocalRuntime } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { extractImagesFromClipboard, fileToDataUrl, RASTER_IMAGE_ACCEPT } from "@/lib/image-paste";
import { SIMULATE_LIMITS } from "@/lib/simulation-utils";
import { RELATIONSHIP_STAGES, type RelationshipStage, type SimulationMode } from "@/types/domain";
import { Button } from "@/components/ui";
import { ImageDropStrip } from "@/components/ImageDropStrip";
import {
  POSTMORTEM_FOCUS_CHIPS,
  type CoachDraft,
  type PostmortemDraft,
  type SandboxDraft,
} from "@/components/workbench/types";

export interface CueInputPaneProps {
  mode: SimulationMode;
  isQuickCue: boolean;
  stage?: RelationshipStage;
  onStageChange?: (stage: RelationshipStage) => void;
  coachDraft: CoachDraft;
  sandboxDraft: SandboxDraft;
  postmortemDraft: PostmortemDraft;
  onCoachDraftChange: React.Dispatch<React.SetStateAction<CoachDraft>>;
  onSandboxDraftChange: React.Dispatch<React.SetStateAction<SandboxDraft>>;
  onPostmortemDraftChange: React.Dispatch<React.SetStateAction<PostmortemDraft>>;
  sandboxDraftRef?: React.RefObject<HTMLTextAreaElement | null>;
  visionConfigured: boolean;
  deepseekConfigured: boolean;
  running: boolean;
  canSubmit: boolean;
  error: string;
  submitLabel: string;
  onSubmit: () => void;
  contextPill?: React.ReactNode;
  variant?: "hero" | "sidebar";
  idPrefix?: string;
  onDraggingChange?: (dragging: boolean) => void;
  onSubmitHoverChange?: (hovering: boolean) => void;
  onInputFocusChange?: (focused: boolean) => void;
}

export function CueInputPane({
  mode,
  isQuickCue,
  stage = "initial",
  onStageChange,
  coachDraft,
  sandboxDraft,
  postmortemDraft,
  onCoachDraftChange,
  onSandboxDraftChange,
  onPostmortemDraftChange,
  sandboxDraftRef,
  visionConfigured,
  deepseekConfigured,
  running,
  canSubmit,
  error,
  submitLabel,
  onSubmit,
  contextPill,
  variant = "sidebar",
  idPrefix = "cue",
  onDraggingChange,
  onSubmitHoverChange,
  onInputFocusChange,
}: CueInputPaneProps) {
  const [dragging, setDraggingState] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    setIsMobile(
      isMobileLocalRuntime() ||
        (typeof window !== "undefined" &&
          window.matchMedia("(pointer: coarse)").matches)
    );
  }, []);
  const setDragging = (next: boolean) => {
    setDraggingState((prev) => {
      if (prev !== next) {
        onDraggingChange?.(next);
      }
      return next;
    });
  };
  const [goalExpanded, setGoalExpanded] = useState(() =>
    Boolean(coachDraft.goal.trim() || sandboxDraft.worry.trim())
  );
  const [bgExpanded, setBgExpanded] = useState(() =>
    Boolean(sandboxDraft.background.trim() || sandboxDraft.images.length > 0)
  );

  const isHero = variant === "hero";
  const currentImages =
    mode === "coach"
      ? coachDraft.images
      : mode === "sandbox"
        ? sandboxDraft.images
        : postmortemDraft.images;

  const setCurrentImages = (next: string[]) => {
    if (mode === "coach") {
      onCoachDraftChange((prev) => ({ ...prev, images: next }));
    } else if (mode === "sandbox") {
      onSandboxDraftChange((prev) => ({ ...prev, images: next }));
    } else {
      onPostmortemDraftChange((prev) => ({ ...prev, images: next }));
    }
  };

  const appendImages = (urls: string[]) => {
    if (urls.length === 0) return;
    if (mode === "coach") {
      onCoachDraftChange((prev) => ({
        ...prev,
        images: [...prev.images, ...urls].slice(0, 4),
      }));
    } else if (mode === "sandbox") {
      onSandboxDraftChange((prev) => ({
        ...prev,
        images: [...prev.images, ...urls].slice(0, 4),
      }));
      setBgExpanded(true);
    } else {
      onPostmortemDraftChange((prev) => ({
        ...prev,
        images: [...prev.images, ...urls].slice(0, 4),
      }));
    }
  };

  const [imageError, setImageError] = useState("");

  const handlePaste = async (e: React.ClipboardEvent) => {
    const hasImage = Array.from(e.clipboardData?.items ?? []).some((item) =>
      item.type.startsWith("image/")
    );
    if (hasImage) {
      e.preventDefault();
    }
    try {
      const pasted = await extractImagesFromClipboard(e);
      if (pasted.length === 0) return;
      appendImages(pasted);
      setImageError("");
    } catch (error) {
      setImageError(error instanceof Error ? error.message : "无法读取图片");
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files || []).filter((f) =>
      f.type.startsWith("image/")
    );
    if (files.length === 0) return;
    await appendFiles(files.slice(0, 4));
  };

  const appendFiles = async (files: File[]) => {
    try {
      appendImages(await Promise.all(files.map(fileToDataUrl)));
      setImageError("");
    } catch (error) {
      setImageError(error instanceof Error ? error.message : "无法读取图片");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };

  const showGoalField =
    !isHero ||
    goalExpanded ||
    (mode === "coach" ? Boolean(coachDraft.goal) : Boolean(sandboxDraft.worry));

  const showSandboxBg =
    !isHero ||
    bgExpanded ||
    Boolean(sandboxDraft.background) ||
    sandboxDraft.images.length > 0;

  return (
    <div
      data-tour={isQuickCue ? "cue-composer" : undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => void handleDrop(e)}
      onPaste={(e) => void handlePaste(e)}
      className={cn(
        "flex flex-col transition-colors",
        isHero
          ? "w-full max-w-[640px] rounded-2xl border border-line-strong bg-elevated p-4 shadow-[0_2px_12px_rgb(28_22_18/0.04)] focus-within:border-accent/55"
          : "min-h-0 flex-auto overflow-hidden",
        dragging && "border-accent ring-2 ring-accent/20"
      )}
    >
      <div
        className={cn(
          "space-y-3.5",
          !isHero && "min-h-0 flex-auto overflow-y-auto px-4 py-4"
        )}
      >
        {mode === "coach" && (
          <>
            <textarea
              id={`${idPrefix}-coach-input`}
              rows={isHero ? 4 : 7}
              maxLength={SIMULATE_LIMITS.inputContext}
              value={coachDraft.context}
              onChange={(e) =>
                onCoachDraftChange((prev) => ({ ...prev, context: e.target.value }))
              }
              onFocus={() => onInputFocusChange?.(true)}
              onBlur={() => onInputFocusChange?.(false)}
              onKeyDown={handleKeyDown}
              placeholder={
                isMobile
                  ? "把 TA 刚发的话贴过来，或点左下角「贴截图」"
                  : "把 TA 刚发的话贴过来，也可以直接 Ctrl/⌘+V 贴截图"
              }
              className={cn(
                "w-full resize-none bg-transparent text-[14px] max-md:text-base leading-[1.6] text-fg placeholder:text-fg-subtle focus:outline-none",
                !isHero &&
                  "rounded-xl border border-line bg-elevated/70 px-3 py-2.5 text-[13px] transition-colors focus:border-accent/50"
              )}
            />

            {currentImages.length > 0 && (
              <ImageDropStrip
                variant="compact"
                hideTrigger
                images={coachDraft.images}
                onChange={setCurrentImages}
                visionConfigured={visionConfigured}
                deepseekConfigured={deepseekConfigured}
              />
            )}

            {showGoalField && (
              <div className="space-y-1">
                {!isHero && (
                  <label
                    htmlFor={`${idPrefix}-coach-goal`}
                    className="flex items-center gap-1.5 text-xs font-medium text-fg-subtle"
                  >
                    <span>补充想法</span>
                    <span className="font-normal">选填</span>
                  </label>
                )}
                <input
                  id={`${idPrefix}-coach-goal`}
                  type="text"
                  maxLength={SIMULATE_LIMITS.userGoal}
                  value={coachDraft.goal}
                  onChange={(e) =>
                    onCoachDraftChange((prev) => ({ ...prev, goal: e.target.value }))
                  }
                  onKeyDown={handleKeyDown}
                  placeholder="补充想法（选填）：比如想自然约周末、别太热情"
                  className={cn(
                    "w-full rounded-xl border border-line bg-surface/50 px-3 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/50 focus:outline-none",
                    isHero ? "h-8 max-md:h-10" : "h-9 max-md:h-10"
                  )}
                />
              </div>
            )}
          </>
        )}

        {mode === "sandbox" && (
          <>
            {sandboxDraft.originLabel && (
              <p className="flex items-center gap-1.5 text-xs text-accent-fg">
                <Sparkles className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>已带入「{sandboxDraft.originLabel}」草稿，改改就能再看</span>
              </p>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-fg-subtle">
                <span>我打算发这句</span>
              </div>
              <div className="ml-auto w-full rounded-2xl rounded-br-[4px] border border-line-strong bg-bubble-cue-bg px-3.5 py-2.5 transition-colors focus-within:border-accent/60">
                <textarea
                  ref={sandboxDraftRef}
                  id={`${idPrefix}-sandbox-draft`}
                  data-sandbox-draft="true"
                  rows={isHero ? 3 : 3}
                  maxLength={SIMULATE_LIMITS.draftMessage}
                  value={sandboxDraft.draft}
                  onChange={(e) =>
                    onSandboxDraftChange((prev) => ({
                      ...prev,
                      draft: e.target.value,
                      originSimId: undefined,
                      originLabel: undefined,
                    }))
                  }
                  onFocus={() => onInputFocusChange?.(true)}
                  onBlur={() => onInputFocusChange?.(false)}
                  onKeyDown={handleKeyDown}
                  placeholder="把打算发的话贴在这里，多条可以换行"
                  className="w-full resize-none border-0 bg-transparent text-[14px] max-md:text-base leading-[1.6] text-fg placeholder:text-fg-subtle focus:outline-none"
                />
              </div>
            </div>

            {showSandboxBg && (
              <div className={cn("space-y-1.5", !isHero && "border-t border-line pt-3.5")}>
                {!isHero && (
                  <label
                    htmlFor={`${idPrefix}-sandbox-bg`}
                    className="flex items-center gap-1.5 text-xs font-medium text-fg-subtle"
                  >
                    <span>刚才聊了什么</span>
                    <span className="font-normal">选填</span>
                  </label>
                )}
                <textarea
                  id={`${idPrefix}-sandbox-bg`}
                  rows={isHero ? 2 : 4}
                  maxLength={SIMULATE_LIMITS.inputContext}
                  value={sandboxDraft.background}
                  onChange={(e) =>
                    onSandboxDraftChange((prev) => ({ ...prev, background: e.target.value }))
                  }
                  onFocus={() => onInputFocusChange?.(true)}
                  onBlur={() => onInputFocusChange?.(false)}
                  onKeyDown={handleKeyDown}
                  placeholder="刚才聊了什么（选填，也可贴截图），判断会更准"
                  className="w-full resize-none rounded-xl border border-line bg-surface/50 px-3 py-2 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle focus:border-accent/50 focus:outline-none"
                />
                {sandboxDraft.images.length > 0 && (
                  <ImageDropStrip
                    variant="compact"
                    hideTrigger
                    images={sandboxDraft.images}
                    onChange={setCurrentImages}
                    visionConfigured={visionConfigured}
                    deepseekConfigured={deepseekConfigured}
                  />
                )}
              </div>
            )}

            {showGoalField && (
              <div className="space-y-1">
                {!isHero && (
                  <label
                    htmlFor={`${idPrefix}-sandbox-worry`}
                    className="flex items-center gap-1.5 text-xs font-medium text-fg-subtle"
                  >
                    <span>有点担心什么</span>
                    <span className="font-normal">选填</span>
                  </label>
                )}
                <input
                  id={`${idPrefix}-sandbox-worry`}
                  type="text"
                  maxLength={SIMULATE_LIMITS.userGoal}
                  value={sandboxDraft.worry}
                  onChange={(e) =>
                    onSandboxDraftChange((prev) => ({ ...prev, worry: e.target.value }))
                  }
                  onKeyDown={handleKeyDown}
                  placeholder="有点担心什么（选填）：比如会不会太刻意"
                  className={cn(
                    "w-full rounded-xl border border-line bg-surface/50 px-3 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/50 focus:outline-none",
                    isHero ? "h-8 max-md:h-10" : "h-9 max-md:h-10"
                  )}
                />
              </div>
            )}
          </>
        )}

        {mode === "postmortem" && (
          <>
            <textarea
              id={`${idPrefix}-pm-input`}
              rows={8}
              maxLength={SIMULATE_LIMITS.inputContext}
              value={postmortemDraft.context}
              onChange={(e) =>
                onPostmortemDraftChange((prev) => ({ ...prev, context: e.target.value }))
              }
              onFocus={() => onInputFocusChange?.(true)}
              onBlur={() => onInputFocusChange?.(false)}
              onKeyDown={handleKeyDown}
              placeholder="贴一段聊冷、卡住或聊得很顺的对话，也支持直接贴截图"
              className="w-full resize-none rounded-xl border border-line bg-elevated/70 px-3 py-2.5 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle transition-colors focus:border-accent/50 focus:outline-none"
            />

            {postmortemDraft.images.length > 0 && (
              <ImageDropStrip
                variant="compact"
                hideTrigger
                images={postmortemDraft.images}
                onChange={setCurrentImages}
                visionConfigured={visionConfigured}
                deepseekConfigured={deepseekConfigured}
              />
            )}

            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-fg-subtle">
                <span>想弄清什么</span>
                <span className="font-normal">选填</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {POSTMORTEM_FOCUS_CHIPS.map((chip) => {
                  const active = postmortemDraft.focus.trim() === chip;
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() =>
                        onPostmortemDraftChange((prev) => ({
                          ...prev,
                          focus: prev.focus.trim() === chip ? "" : chip,
                        }))
                      }
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                        active
                          ? "border-accent-border bg-accent-soft text-accent-fg"
                          : "border-line text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
                      )}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
              <input
                id={`${idPrefix}-pm-focus`}
                type="text"
                maxLength={SIMULATE_LIMITS.userGoal}
                value={postmortemDraft.focus}
                onChange={(e) =>
                  onPostmortemDraftChange((prev) => ({ ...prev, focus: e.target.value }))
                }
                onKeyDown={handleKeyDown}
                placeholder="也可以自己写一句想看的点"
                className="h-9 max-md:h-10 w-full rounded-xl border border-line bg-surface/50 px-3 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/50 focus:outline-none"
              />
            </div>
          </>
        )}
      </div>

      {/* Action Bar */}
      <div
        className={cn(
          "flex shrink-0 flex-col gap-2",
          isHero
            ? "mt-3 border-t border-line pt-3"
            : "border-t border-line bg-canvas px-4 py-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        )}
      >
        {error && (
          <div className="flex items-start gap-1.5 text-xs text-danger-fg">
            <AlertCircle
              className="mt-0.5 size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="line-clamp-2">{error}</span>
          </div>
        )}

        {!isHero && contextPill}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <label
              title={isMobile ? undefined : "也可以直接 Ctrl/⌘ + V 粘贴截图"}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg focus-within:ring-1 focus-within:ring-accent/60",
                currentImages.length >= 4 && "cursor-not-allowed opacity-50"
              )}
            >
              <ImagePlus className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="tabular-nums">
                {currentImages.length > 0 ? `截图 ${currentImages.length}/4` : "贴截图"}
              </span>
              <input
                type="file"
                accept={RASTER_IMAGE_ACCEPT}
                multiple
                className="sr-only"
                disabled={currentImages.length >= 4}
                onChange={async (e) => {
                  const files = Array.from(e.target.files || []).slice(
                    0,
                    Math.max(0, 4 - currentImages.length)
                  );
                  if (files.length === 0) return;
                  e.target.value = "";
                  await appendFiles(files);
                }}
              />
            </label>

            {imageError && <p role="alert" className="text-xs text-danger-fg">{imageError}</p>}

            {isQuickCue && onStageChange && (
              <div className="relative inline-flex items-center">
                <select
                  aria-label="现在什么关系"
                  value={stage}
                  onChange={(e) => onStageChange(e.target.value as RelationshipStage)}
                  className="h-7 cursor-pointer appearance-none rounded-lg bg-transparent pl-2 pr-5 text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                >
                  {RELATIONSHIP_STAGES.map((s) => (
                    <option key={s.value} value={s.value} className="bg-surface text-fg">
                      {s.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-1 size-3 text-fg-subtle"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>
            )}

            {isHero && mode === "sandbox" && !showSandboxBg && (
              <button
                type="button"
                onClick={() => setBgExpanded(true)}
                className="h-7 rounded-lg px-2 text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg"
              >
                + 补聊过的话
              </button>
            )}

            {isHero && mode !== "postmortem" && !showGoalField && (
              <button
                type="button"
                onClick={() => setGoalExpanded(true)}
                className="h-7 rounded-lg px-2 text-xs text-fg-muted transition-colors hover:bg-hover hover:text-fg"
              >
                + 补充想法
              </button>
            )}
          </div>

          <Button
            variant="primary"
            icon={Send}
            loading={running}
            disabled={!canSubmit || running}
            title={isMobile ? undefined : "Ctrl/⌘ + Enter"}
            onClick={onSubmit}
            onMouseEnter={() => onSubmitHoverChange?.(true)}
            onMouseLeave={() => onSubmitHoverChange?.(false)}
            onFocus={() => onSubmitHoverChange?.(true)}
            onBlur={() => onSubmitHoverChange?.(false)}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
