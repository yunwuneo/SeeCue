"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ImagePlus,
  MessageSquareQuote,
  Square,
  X,
} from "lucide-react";
import type { AgentCoachHandoffDraft } from "@/lib/agent/types";
import { cn } from "@/lib/cn";
import { extractImagesFromClipboard, fileToDataUrl, RASTER_IMAGE_ACCEPT } from "@/lib/image-paste";
import { openSettings } from "@/lib/settings-nav";
import { AiDisclaimer, IconButton } from "@/components/ui";

export const AGENT_MAX_IMAGES = 4;

export interface AgentComposerProps {
  value: string;
  onChange: (value: string) => void;
  images: string[];
  onImagesChange: (images: string[]) => void;
  streaming: boolean;
  hasPendingConfirmation: boolean;
  deepseekConfigured: boolean;
  visionConfigured: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  isVisible?: boolean;
  openImagePickerRef?: React.MutableRefObject<(() => void) | null>;
  coachHandoff?: AgentCoachHandoffDraft | null;
  onDismissCoachHandoff?: () => void;
  onFocusChange: (focused: boolean) => void;
  onSend: () => void;
  onStop: () => void;
}

export function AgentComposer({
  value,
  onChange,
  images,
  onImagesChange,
  streaming,
  hasPendingConfirmation,
  deepseekConfigured,
  visionConfigured,
  textareaRef,
  isVisible = true,
  openImagePickerRef,
  coachHandoff = null,
  onDismissCoachHandoff,
  onFocusChange,
  onSend,
  onStop,
}: AgentComposerProps) {
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [isCoarsePointer, setIsCoarsePointer] = useState(false);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const [handoffExpanded, setHandoffExpanded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const limitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(pointer: coarse)");
    const sync = () => setIsCoarsePointer(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    return () => {
      if (limitTimerRef.current !== null) {
        window.clearTimeout(limitTimerRef.current);
      }
    };
  }, []);

  // Auto-resize textarea height cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxHeight =
      typeof window !== "undefined" && window.innerWidth < 768 ? 132 : 200;
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), maxHeight);
    el.style.height = `${nextHeight}px`;
  }, [value, textareaRef]);

  useEffect(() => {
    if (!openImagePickerRef) return;
    openImagePickerRef.current = () => fileInputRef.current?.click();
    return () => {
      openImagePickerRef.current = null;
    };
  }, [openImagePickerRef]);

  // Notify native iOS 26 shell when composer is active so floating tab bar hides cleanly
  const composerActive = isVisible && focused;
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent<{ focused: boolean; source: "agent" | "cue" }>(
        "seecue:composer-focus",
        {
          detail: { focused: composerActive, source: "agent" },
        }
      )
    );
  }, [composerActive]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    return () => {
      window.dispatchEvent(
        new CustomEvent<{ focused: boolean; source: "agent" | "cue" }>(
          "seecue:composer-focus",
          {
            detail: { focused: false, source: "agent" },
          }
        )
      );
    };
  }, []);

  const showLimitNotice = useCallback((msg: string) => {
    setLimitNotice(msg);
    if (limitTimerRef.current !== null) {
      window.clearTimeout(limitTimerRef.current);
    }
    limitTimerRef.current = window.setTimeout(() => {
      setLimitNotice(null);
      limitTimerRef.current = null;
    }, 2400);
  }, []);

  const appendImages = useCallback(
    (incoming: string[]) => {
      if (incoming.length === 0) return;
      const room = AGENT_MAX_IMAGES - images.length;
      if (room <= 0) {
        showLimitNotice(`最多附 ${AGENT_MAX_IMAGES} 张截图`);
        return;
      }
      if (incoming.length > room) {
        showLimitNotice(`最多附 ${AGENT_MAX_IMAGES} 张截图，已保留前 ${AGENT_MAX_IMAGES} 张`);
      }
      onImagesChange([...images, ...incoming.slice(0, room)]);
    },
    [images, onImagesChange, showLimitNotice]
  );

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    try {
      appendImages(await extractImagesFromClipboard(e));
    } catch (error) {
      showLimitNotice(error instanceof Error ? error.message : "无法读取图片");
    }
  };

  const appendFiles = async (files: File[]) => {
    try {
      appendImages(await Promise.all(files.map(fileToDataUrl)));
    } catch (error) {
      showLimitNotice(error instanceof Error ? error.message : "无法读取图片");
    }
  };

  const handlePickFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) =>
      f.type.startsWith("image/")
    );
    e.target.value = "";
    if (files.length === 0) return;
    await appendFiles(files);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files || []).filter((f) =>
      f.type.startsWith("image/")
    );
    if (files.length === 0) return;
    await appendFiles(files);
  };

  const blockedByVision = !visionConfigured && images.length > 0;
  const canSend =
    !hasPendingConfirmation &&
    !blockedByVision &&
    (Boolean(value.trim()) || images.length > 0 || !deepseekConfigured);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey && !isCoarsePointer) {
      e.preventDefault();
      if (streaming) return;
      if (canSend) {
        onSend();
      }
    }
  };

  const placeholder = hasPendingConfirmation
    ? "先处理上面的确认"
    : "问点什么，或粘贴截图…";

  return (
    <div className="shrink-0 bg-canvas px-3 pb-[calc(0.75rem+var(--nm-native-bottom-inset))] pt-2 sm:px-6 md:pb-4">
      <div className="mx-auto w-full max-w-[740px]">
        <div
          data-tour="agent-composer"
          data-dragging={dragging ? "true" : undefined}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDragging(true);
            }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => void handleDrop(e)}
          className={cn(
            "group/composer rounded-[20px] border border-line-strong bg-elevated transition-colors focus-within:border-accent/45",
            "data-[dragging=true]:border-dashed data-[dragging=true]:border-accent/60 data-[dragging=true]:bg-accent-soft"
          )}
        >
          {coachHandoff && (() => {
            const sourceLabel =
              coachHandoff.source === "contact_coach"
                ? coachHandoff.contactNickname || "联系人"
                : "召唤军师";
            const versionTag =
              coachHandoff.versionNumber && coachHandoff.versionNumber > 1
                ? ` · 第 ${coachHandoff.versionNumber} 版`
                : "";
            const previewRaw = (coachHandoff.inputContext || "")
              .replace(/\s+/g, " ")
              .trim();
            const preview =
              previewRaw.length > 36
                ? `${previewRaw.slice(0, 36)}…`
                : previewRaw ||
                  coachHandoff.output?.situationAnalysis?.surfaceMeaning ||
                  "";

            return (
              <div className="border-b border-line px-3 py-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHandoffExpanded((prev) => !prev)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs text-fg-secondary transition-colors hover:text-fg focus-visible:outline-none"
                  >
                    <MessageSquareQuote
                      className="size-3.5 shrink-0 text-accent-fg"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="shrink-0 font-medium text-fg">
                      来自帮我回 · {sourceLabel}
                      {versionTag}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-fg-subtle">
                      {preview}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 shrink-0 text-fg-subtle transition-transform",
                        handoffExpanded && "rotate-180"
                      )}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                  {onDismissCoachHandoff && (
                    <button
                      type="button"
                      aria-label="移除带入的回复"
                      onClick={() => {
                        setHandoffExpanded(false);
                        onDismissCoachHandoff();
                      }}
                      className="shrink-0 rounded-full p-1 text-fg-subtle transition-colors hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                    >
                      <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  )}
                </div>
                {handoffExpanded && (
                  <div className="mt-2 space-y-2 border-t border-line pt-2 text-xs leading-relaxed text-fg-muted">
                    {coachHandoff.inputContext && (
                      <p className="line-clamp-3 whitespace-pre-wrap break-words">
                        <span className="text-fg-subtle">原话：</span>
                        {coachHandoff.inputContext}
                      </p>
                    )}
                    {Array.isArray(coachHandoff.output?.options) &&
                      coachHandoff.output.options.length > 0 && (
                        <div className="space-y-1">
                          {coachHandoff.output.options.map((opt, idx) => (
                            <div key={idx} className="truncate">
                              <span className="text-fg-subtle">
                                {idx + 1}. {opt?.riskLabel || "方案"}：
                              </span>
                              <span className="text-fg-secondary">
                                {Array.isArray(opt?.messages)
                                  ? opt.messages.join(" / ")
                                  : ""}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                )}
              </div>
            );
          })()}

          {images.length > 0 && (
            <div className="space-y-1.5 px-3 pt-3">
              <div className="flex gap-2 overflow-x-auto pb-0.5">
                {images.map((src, idx) => (
                  <div key={`${idx}-${src.slice(-16)}`} className="relative shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={src}
                      alt={`附件截图 ${idx + 1}`}
                      className="size-14 rounded-lg border border-line object-cover"
                    />
                    <button
                      type="button"
                      aria-label={`移除第 ${idx + 1} 张截图`}
                      onClick={() =>
                        onImagesChange(images.filter((_, i) => i !== idx))
                      }
                      className="absolute -right-1.5 -top-1.5 inline-flex size-5 items-center justify-center rounded-full border border-line bg-elevated text-fg-muted transition-colors hover:text-fg max-md:after:absolute max-md:after:-inset-2"
                    >
                      <X className="size-3" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              {!visionConfigured && (
                <p className="flex flex-wrap items-center gap-1 px-1 text-[11px] text-warning-fg">
                  <span>截图识别还没配置，附带截图暂时无法发送</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => openSettings("ai")}
                    className="inline-flex items-center gap-0.5 rounded-sm underline decoration-warning-border underline-offset-2 hover:brightness-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                  >
                    <span>去设置</span>
                    <ArrowRight
                      className="size-3 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                </p>
              )}
            </div>
          )}

          {limitNotice && (
            <p className="px-4 pt-2 text-[11px] text-warning-fg">{limitNotice}</p>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            enterKeyHint={isCoarsePointer ? "enter" : "send"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onPaste={(e) => void handlePaste(e)}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              setFocused(true);
              onFocusChange(true);
            }}
            onBlur={() => {
              setFocused(false);
              onFocusChange(false);
            }}
            placeholder={placeholder}
            className="block max-h-[200px] min-h-[44px] w-full resize-none overflow-y-auto bg-transparent px-4 pb-1 pt-3 text-[15px] leading-[1.6] text-fg placeholder:text-fg-subtle focus:outline-none max-md:max-h-[132px]"
          />

          <div className="flex items-center justify-between px-2 pb-2">
            <div className="flex items-center gap-0.5">
              <input
                ref={fileInputRef}
                type="file"
                accept={RASTER_IMAGE_ACCEPT}
                multiple
                className="hidden"
                onChange={(e) => void handlePickFiles(e)}
              />
              <IconButton
                icon={ImagePlus}
                label={
                  images.length >= AGENT_MAX_IMAGES
                    ? `最多附 ${AGENT_MAX_IMAGES} 张截图`
                    : "添加截图"
                }
                size="sm"
                disabled={images.length >= AGENT_MAX_IMAGES}
                onClick={() => fileInputRef.current?.click()}
              />
            </div>

            {streaming ? (
              <button
                type="button"
                aria-label="停止生成"
                title="停止生成（Esc）"
                onClick={onStop}
                className="inline-flex size-8 items-center justify-center rounded-full border border-line-strong bg-surface-2 text-fg transition-colors hover:bg-hover-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 max-md:size-9"
              >
                <Square
                  className="size-3 fill-current"
                  strokeWidth={0}
                  aria-hidden="true"
                />
              </button>
            ) : (
              <button
                type="button"
                aria-label="发送"
                title={
                  hasPendingConfirmation
                    ? "先处理上面的确认"
                    : blockedByVision
                      ? "截图识别还没配置，移除截图或去设置后再发"
                      : isCoarsePointer
                        ? "发送"
                        : "Enter 发送 · Shift+Enter 换行"
                }
                disabled={!canSend}
                onClick={onSend}
                className={cn(
                  "inline-flex size-8 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 max-md:size-9",
                  hasPendingConfirmation
                    ? "cursor-not-allowed bg-surface-2 text-fg-subtle"
                    : "bg-accent text-on-accent hover:bg-accent-strong disabled:cursor-not-allowed disabled:bg-accent/40 dark:disabled:bg-accent/22 dark:disabled:text-fg-muted"
                )}
              >
                <ArrowUp className="size-4" strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <AiDisclaimer variant="default" className="mt-2 justify-center" />
      </div>
    </div>
  );
}
