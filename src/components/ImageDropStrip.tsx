"use client";

import { ImagePlus, X, AlertTriangle } from "lucide-react";
import { fileToDataUrl } from "@/lib/image-paste";
import { openSettings } from "@/lib/settings-nav";

interface ImageDropStripProps {
  images: string[];
  onChange: (next: string[]) => void;
  visionConfigured: boolean;
  deepseekConfigured?: boolean;
  maxImages?: number;
  hintText?: string;
}

export function ImageDropStrip({
  images,
  onChange,
  visionConfigured,
  deepseekConfigured = false,
  maxImages = 4,
  hintText = "支持在上方输入框直接 Ctrl/⌘ + V 粘贴截图，或点此选择图片",
}: ImageDropStripProps) {
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, maxImages - images.length);
    if (files.length === 0) return;
    const urls = await Promise.all(files.map(fileToDataUrl));
    onChange([...images, ...urls].slice(0, maxImages));
    e.target.value = "";
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 transition hover:border-indigo-400/40 hover:bg-white/[0.06]">
          <ImagePlus className="h-3.5 w-3.5 text-indigo-400" />
          <span>添加截图 ({images.length}/{maxImages})</span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFileChange}
            disabled={images.length >= maxImages}
          />
        </label>
        <span className="text-[11px] text-zinc-500">{hintText}</span>
      </div>

      {!visionConfigured && images.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>当前未配置可用的多模态视觉接口，截图解析不可用。</span>
          </div>
          <button
            type="button"
            onClick={() => openSettings(deepseekConfigured ? "vision" : "deepseek")}
            className="shrink-0 font-medium text-amber-100 underline-offset-2 transition hover:text-white hover:underline"
          >
            去设置 →
          </button>
        </div>
      )}

      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((src, idx) => (
            <div
              key={idx}
              className="group relative h-20 w-20 overflow-hidden rounded-lg border border-white/15 bg-black/40"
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
                className="absolute right-1 top-1 rounded-full bg-black/75 p-0.5 text-zinc-200 opacity-80 transition hover:bg-rose-500 hover:opacity-100"
                title="移除截图"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
