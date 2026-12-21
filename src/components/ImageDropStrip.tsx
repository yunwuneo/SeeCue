"use client";

import { ImagePlus, X, AlertTriangle } from "lucide-react";
import { fileToDataUrl } from "@/lib/image-paste";

interface ImageDropStripProps {
  images: string[];
  onChange: (next: string[]) => void;
  visionConfigured: boolean;
  maxImages?: number;
  hintText?: string;
}

export function ImageDropStrip({
  images,
  onChange,
  visionConfigured,
  maxImages = 4,
  hintText = "支持在上方输入框直接 Cmd+V 粘贴截图，或点此选择图片",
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
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            当前未配置 <code>DEEPSEEK_API_KEY</code>（默认使用 <code>deepseek-flash</code> 原生多模态解析截图）。
            请先在 <code>.env.local</code> 中填入你的 DeepSeek API Key 并重启服务。
          </span>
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
