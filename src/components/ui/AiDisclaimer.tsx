"use client";

import { Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";

export type AiDisclaimerVariant = "default" | "profile" | "inline";

export interface AiDisclaimerProps {
  variant?: AiDisclaimerVariant;
  className?: string;
}

export function AiDisclaimer({
  variant = "default",
  className,
}: AiDisclaimerProps) {
  if (variant === "inline") {
    return (
      <span className={cn("shrink-0 text-fg-subtle", className)}>AI 生成</span>
    );
  }

  const copy =
    variant === "profile"
      ? "以上内容由 AI 结合公开信息整理，仅供参考，请结合真实相处核对"
      : "内容由 AI 生成，仅供参考，不构成心理、医疗或法律建议";

  return (
    <p
      className={cn(
        "flex items-center gap-1.5 text-[11px] leading-snug text-fg-subtle",
        className
      )}
    >
      <Sparkles className="size-3 shrink-0 opacity-75" strokeWidth={1.75} aria-hidden="true" />
      <span>{copy}</span>
    </p>
  );
}
