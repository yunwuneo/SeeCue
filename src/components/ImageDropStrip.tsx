"use client";

import { ImagePlus, X, AlertTriangle } from "lucide-react";
import { fileToDataUrl } from "@/lib/image-paste";
import { openQuickKeyModal, openSettings } from "@/lib/settings-nav";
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
}

export function ImageDropStrip({
  images,
  onChange,
  visionConfigured,
  deepseekConfigured = false,
  maxImages = 4,
  hintText = "支持在上方输入框直接 Ctrl/⌘ + V 粘贴截图，或点此选择图片",
  variant = "default",
}: ImageDropStripProps) {
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, maxImages - images.length);
    if (files.length === 0) return;
    const urls = await Promise.all(files.map(fileToDataUrl));
    onChange([...images, ...urls].slice(0, maxImages));
    e.target.value = "";
  };

  const isCompact = variant === "compact";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          title={isCompact ? "也可以在输入框里直接粘贴" : undefined}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-md text-xs transition-colors focus-within:ring-1 focus-within:ring-accent/60",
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
            {isCompact ? `截图 ${images.length}/${maxImages}` : `添加截图 (${images.length}/${maxImages})`}
          </span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={handleFileChange}
            disabled={images.length >= maxImages}
          />
        </label>
        {!isCompact && <span className="text-[11px] text-fg-subtle">{hintText}</span>}
      </div>

      {!visionConfigured && images.length > 0 && (
        isCompact ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-warning-border bg-warning-bg px-2.5 py-1.5 text-xs text-warning-fg">
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              <AlertTriangle className="size-3.5 shrink-0 text-warning-fg" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">
                {!deepseekConfigured
                  ? "还没填写 AI 钥匙，填好后即可读截图"
                  : "看图功能未配置，截图暂时读不了"}
              </span>
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs text-warning-fg hover:bg-warning-bg hover:text-fg"
              onClick={() =>
                !deepseekConfigured
                  ? openQuickKeyModal({ reason: "填好 AI 钥匙后即可识别聊天截图" })
                  : openSettings("ai")
              }
            >
              {!deepseekConfigured ? "去填写" : "去设置"}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-fg">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning-fg" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {!deepseekConfigured
                  ? "还没填写 AI 钥匙，填好后即可读截图。"
                  : "当前未配置看图功能，截图暂时读不了。"}
              </span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs text-warning-fg hover:bg-warning-bg hover:text-fg"
              onClick={() =>
                !deepseekConfigured
                  ? openQuickKeyModal({ reason: "填好 AI 钥匙后即可识别聊天截图" })
                  : openSettings("ai")
              }
            >
              {!deepseekConfigured ? "去填写" : "去设置"}
            </Button>
          </div>
        )
      )}

      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((src, idx) => (
            <div
              key={idx}
              className={cn(
                "group relative overflow-hidden rounded-md border border-line bg-surface-2",
                isCompact ? "size-14" : "size-20"
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt={`截图 ${idx + 1}`}
                className="nm-sensitive-media h-full w-full object-cover"
              />
              <button
                type="button"
                onClick={() => onChange(images.filter((_, i) => i !== idx))}
                aria-label="移除该截图"
                className="absolute right-1 top-1 rounded-full bg-black/75 p-0.5 text-white opacity-80 transition-colors hover:bg-danger-fg hover:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                title="移除截图"
              >
                <X className="size-3" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
