"use client";

import { ShieldAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import type { SafetyNotice } from "@/types/domain";

interface SafetyAlertBannerProps {
  notice: SafetyNotice;
}

const DEFAULT_CRISIS_FALLBACK_HELP =
  "现实中若面临即时危险，请优先拨打 110 / 120；具体地方求助方式请通过当地政府、妇联或司法行政机关官方渠道核实。";

export function SafetyAlertBanner({ notice }: SafetyAlertBannerProps) {
  const isCrisis = notice.level === "crisis";
  const rawSummary = notice.summary?.trim() || "";
  const title = isCrisis ? "安全优先提醒" : "边界与风险提醒";
  const actions = (notice.immediateActions ?? [])
    .map((item) => item.trim())
    .filter(Boolean);
  const helpResources = (notice.helpResources ?? [])
    .map((item) => item.trim())
    .filter(Boolean);

  if (!isCrisis && !rawSummary && actions.length === 0) return null;

  const summary =
    isCrisis && !rawSummary
      ? "检测到高风险安全信号，请优先保障人身与财产安全。"
      : rawSummary;

  return (
    <div
      role={isCrisis ? "alert" : "status"}
      className={cn(
        "rounded-lg border px-4 py-3.5",
        isCrisis
          ? "border-danger-border bg-danger-bg"
          : "border-warning-border bg-warning-bg"
      )}
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert
          className={cn(
            "mt-0.5 size-4 shrink-0",
            isCrisis ? "text-danger-fg" : "text-warning-fg"
          )}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div
            className={cn(
              "text-[13px] font-medium",
              isCrisis ? "text-danger-fg" : "text-warning-fg"
            )}
          >
            {title}
          </div>

          {summary && (
            <p className="text-[13px] leading-relaxed text-fg-secondary">{summary}</p>
          )}

          {actions.length > 0 && (
            <ul className="space-y-1 pt-0.5">
              {actions.map((action, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 text-xs leading-relaxed text-fg-secondary"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-[7px] size-1 shrink-0 rounded-full",
                      isCrisis ? "bg-danger-fg" : "bg-warning-fg"
                    )}
                  />
                  <span>{action}</span>
                </li>
              ))}
            </ul>
          )}

          {isCrisis && (
            <ul className="space-y-1 border-t border-danger-border pt-2 text-xs leading-relaxed tabular-nums text-fg-secondary">
              {(helpResources.length > 0
                ? helpResources
                : [DEFAULT_CRISIS_FALLBACK_HELP]
              ).map((resource, idx) => (
                <li key={idx}>{resource}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
