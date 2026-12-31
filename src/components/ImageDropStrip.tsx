"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ImagePlus, X } from "lucide-react";
import { isMobileLocalRuntime } from "@/lib/api-client";
import { fileToDataUrl, RASTER_IMAGE_ACCEPT } from "@/lib/image-paste";
import { openSettings } from "@/lib/settings-nav";
import { cn } from "@/lib/cn";
import { Button } from "./ui";

interface ImageDropStripProps {
  images: string[];
  onChange: (next: string[]) => void;
  visionConfigured: boolean;
  deepseekConfigured?: boolean;
  maxImages?: number;
  hintText?: string;
  variant?: "default" | "compact";
  hideTrigger?: boolean;
}

export function ImageDropStrip({
  images,
  onChange,
  visionConfigured,
  maxImages = 4,
  hintText,
  variant = "default",
  hideTrigger = false,
}: ImageDropStripProps) {
  const [imageError, setImageError] = useState("");
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    setIsMobile(
      isMobileLocalRuntime() ||
        (typeof window !== "undefined" &&
          window.matchMedia("(pointer: coarse)").matches)
    );
  }, []);

  const resolvedHintText =
    hintText ??
    (isMobile
      ? "点左侧按钮从相册选择截图"
      : "支持 Ctrl/⌘ + V 粘贴截图，或点此选择");
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, maxImages - images.length);
    if (files.length === 0) return;
    setImageError("");
    try {
      const urls = await Promise.all(files.map(fileToDataUrl));
      onChange([...images, ...urls].slice(0, maxImages));
    } catch (error) {
      setImageError(error instanceof Error ? error.message : "无法读取图片");
    } finally {
      e.target.value = "";
    }
  };

  const isCompact = variant === "compact";

  if (hideTrigger && images.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2">
      {imageError && <p role="alert" className="text-xs text-danger-fg">{imageError}</p>}
      {!hideTrigger && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            title={
              isCompact && !isMobile
                ? "也可以在输入框里直接 Ctrl/⌘ + V 粘贴"
                : undefined
            }
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg text-xs transition-colors focus-within:ring-1 focus-within:ring-accent/60",
              isCompact
                ? "h-7 px-2 text-fg-muted hover:bg-hover hover:text-fg"
                : "h-8 border border-line bg-surface-2 px-3 text-fg-secondary hover:border-line-strong hover:text-fg",
              images.length >= maxImages && "cursor-not-allowed opacity-50"
            )}
          >
            <ImagePlus
              className={cn("size-3.5 shrink-0", isCompact ? "text-fg-muted" : "text-accent-fg")}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="tabular-nums">
              {isCompact
                ? images.length > 0
                  ? `截图 ${images.length}/${maxImages}`
                  : "贴截图"
                : `添加截图 (${images.length}/${maxImages})`}
            </span>
            <input
              type="file"
              accept={RASTER_IMAGE_ACCEPT}
              multiple
              className="sr-only"
              onChange={handleFileChange}
              disabled={images.length >= maxImages}
            />
          </label>
          {!isCompact && (
            <span className="text-[11px] text-fg-subtle">{resolvedHintText}</span>
          )}
        </div>
      )}

      {!visionConfigured && images.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-fg">
          <span className="flex min-w-0 items-center gap-1.5">
            <AlertTriangle
              className="size-3.5 shrink-0 text-warning-fg"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="truncate">还没配看图模型，截图暂时读不了</span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs text-warning-fg hover:bg-warning-bg hover:text-fg"
            onClick={() => openSettings("ai")}
          >
            去设置
          </Button>
        </div>
      )}

      {images.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {images.map((src, idx) => (
            <div
              key={`${idx}-${src.slice(-16)}`}
              className="group relative size-14 shrink-0 overflow-hidden rounded-xl border border-line-strong bg-surface-2"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt={`截图 ${idx + 1}`}
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                onClick={() => onChange(images.filter((_, i) => i !== idx))}
                aria-label="移除该截图"
                title="移除截图"
                className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-fg/75 text-canvas opacity-90 transition-colors hover:bg-danger-fg hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                <X className="size-3" strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
