"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronRight,
  CircleCheck,
  CircleX,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { AgentToolTraceItem } from "@/lib/agent/types";
import { SeeCueCatHead } from "@/components/SeeCueCat";
import { formatDurationSec } from "./shared";

const TOOL_LABELS: Record<string, { running: string; done: string }> = {
  get_workspace_overview: { running: "正在查看工作台概览", done: "已读取工作台概览" },
  list_contacts: { running: "正在查找联系人", done: "已读取联系人列表" },
  get_contact_detail: { running: "正在翻阅联系人档案", done: "已读取联系人档案" },
  search_contact_memory: { running: "正在检索历史记忆", done: "已完成记忆检索" },
  get_self_profile: { running: "正在查看你的说话风格", done: "已读取你的说话风格" },
  get_system_status: { running: "正在检查运行状态", done: "已检查运行状态" },
  inspect_attached_images: { running: "正在识读截图内容", done: "已识读截图内容" },
  run_reply_coach: { running: "正在想怎么回", done: "已想好回复建议" },
  run_draft_sandbox: { running: "正在帮你发前看看", done: "已看完这句的反应" },
  run_chat_postmortem: { running: "正在做聊后复盘", done: "已生成聊后复盘报告" },
  archive_and_extract_chat: { running: "正在整理聊天记录", done: "已整理聊天记录" },
  cold_start_contact_from_input: { running: "正在整理 TA 的初步印象", done: "已整理出初步印象" },
  inspect_social_url: { running: "正在识别社媒链接", done: "已完成链接识别" },
  start_social_collect: { running: "正在准备读主页", done: "已开始读主页" },
  get_social_collect_status: { running: "正在查询读取进度", done: "已获取读取进度" },
  analyze_social_snapshot: { running: "正在分析主页内容", done: "已完成主页分析" },
  create_contact: { running: "正在创建联系人", done: "已创建联系人" },
  update_contact: { running: "正在更新联系人信息", done: "已更新联系人信息" },
  request_delete_contact: { running: "正在统计删除影响", done: "已生成删除确认" },
  add_contact_trait: { running: "正在记录印象条目", done: "已添加印象条目" },
  update_contact_trait: { running: "正在更新印象条目", done: "已更新印象条目" },
  delete_contact_trait: { running: "正在删除印象条目", done: "已删除印象条目" },
  resolve_profile_proposal: { running: "正在处理印象变化", done: "已处理印象变化" },
  add_memory_fact: { running: "正在记下这件事", done: "已记下这件事" },
  delete_memory_fact: { running: "正在删除这条记忆", done: "已删除这条记忆" },
  add_episodic_lesson: { running: "正在记下这条经验", done: "已记下这条经验" },
  delete_episodic_lesson: { running: "正在删除这条经验", done: "已删除这条经验" },
  record_simulation_feedback: { running: "正在记下这次反馈", done: "已记下这次反馈" },
  update_self_profile: { running: "正在更新你的说话风格", done: "已更新你的说话风格" },
  add_style_sample: { running: "正在保存风格示例", done: "已添加风格示例" },
  delete_style_sample: { running: "正在删除风格示例", done: "已删除风格示例" },
  distill_self_style_from_chats: { running: "正在从聊天中提炼你的风格", done: "已生成风格覆盖确认" },
  update_app_preferences: { running: "正在更新应用偏好", done: "已更新应用偏好" },
};

function sanitizeTraceDetail(detail?: string | null): string | null {
  if (!detail) return null;
  const trimmed = detail.replace(/^\uFEFF+/, "").trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("{") ||
    trimmed.startsWith("[") ||
    /"(?:code|error|message|issues|path|zod)"\s*:/.test(trimmed)
  ) {
    return "处理未完成，请重试";
  }
  return trimmed;
}

function getRunningLabel(item: AgentToolTraceItem): string {
  return item.displayLabel || TOOL_LABELS[item.toolName]?.running || "正在处理…";
}

function getDoneLabel(item: AgentToolTraceItem): string {
  return item.doneLabel || TOOL_LABELS[item.toolName]?.done || "已处理";
}

export interface ToolTraceProps {
  traces: AgentToolTraceItem[];
  liveStatusLabel?: string | null;
  liveStep?: number;
  streaming?: boolean;
}

export function ToolTrace({
  traces,
  liveStatusLabel,
  liveStep,
  streaming = false,
}: ToolTraceProps) {
  const [open, setOpen] = useState(false);

  const activeTrace = useMemo(() => {
    for (let i = traces.length - 1; i >= 0; i -= 1) {
      if (traces[i].status === "running") return traces[i];
    }
    return null;
  }, [traces]);

  const completedTraces = useMemo(
    () => traces.filter((t) => t.status !== "running"),
    [traces]
  );

  const errorCount = useMemo(
    () => completedTraces.filter((t) => t.status === "error").length,
    [completedTraces]
  );

  const summary = useMemo(() => {
    if (errorCount > 0) {
      return `有 ${errorCount} 步没成功`;
    }
    const labels = completedTraces
      .map((t) => getDoneLabel(t))
      .filter(Boolean);
    const unique: string[] = [];
    for (const l of labels) {
      if (!unique.includes(l)) unique.push(l);
      if (unique.length >= 2) break;
    }
    return unique.join(" · ") || "已完成处理";
  }, [completedTraces, errorCount]);

  if (traces.length === 0 && !liveStatusLabel) {
    return null;
  }

  const runningText =
    activeTrace
      ? getRunningLabel(activeTrace)
      : streaming && liveStatusLabel
        ? liveStatusLabel
        : null;

  const showStepNumber =
    (activeTrace?.step ?? liveStep ?? traces.length) > 1;
  const displayStep = activeTrace?.step ?? liveStep ?? traces.length;

  return (
    <div className="space-y-1">
      {completedTraces.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
            className="-ml-2 inline-flex h-7 max-w-full items-center gap-1.5 rounded-lg px-2 text-xs text-fg-subtle transition-colors hover:bg-hover-subtle hover:text-fg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          >
            {errorCount > 0 ? (
              <AlertCircle
                className="size-3.5 shrink-0 text-warning-fg"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <Check
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            <span className="truncate">{summary}</span>
            <span className="shrink-0 tabular-nums">
              · {completedTraces.length} 步
            </span>
            <ChevronRight
              className={cn(
                "size-3.5 shrink-0 transition-transform duration-200",
                open && "rotate-90"
              )}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>

          <div
            className={cn(
              "grid transition-[grid-template-rows] duration-200 ease-out",
              open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            )}
          >
            <div className="overflow-hidden">
              <ol className="relative ml-[7px] mt-1 space-y-2.5 border-l border-line pb-1 pl-4">
                {traces.map((s) => (
                  <li key={s.callId} className="relative">
                    {s.status === "ok" ? (
                      <CircleCheck
                        className="absolute -left-[23px] top-0.5 size-3.5 rounded-full bg-canvas text-success-fg"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : s.status === "error" ? (
                      <CircleX
                        className="absolute -left-[23px] top-0.5 size-3.5 rounded-full bg-canvas text-danger-fg"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <Loader2
                        className="absolute -left-[23px] top-0.5 size-3.5 rounded-full bg-canvas text-fg-muted motion-safe:animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <div className="flex items-baseline gap-2">
                      <span className="text-[13px] text-fg-secondary">
                        {s.status === "running"
                          ? getRunningLabel(s)
                          : getDoneLabel(s)}
                      </span>
                      {s.durationMs != null && (
                        <span className="ml-auto shrink-0 text-[11px] tabular-nums text-fg-subtle">
                          {formatDurationSec(s.durationMs)}
                        </span>
                      )}
                    </div>
                    {(() => {
                      const safeDetail = sanitizeTraceDetail(s.detail);
                      if (!safeDetail) return null;
                      return (
                        <p
                          className={cn(
                            "mt-0.5 line-clamp-2 text-xs",
                            s.status === "error"
                              ? "text-danger-fg"
                              : "text-fg-subtle"
                          )}
                        >
                          {safeDetail}
                        </p>
                      );
                    })()}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}

      {runningText && (
        <div
          role="status"
          aria-live="polite"
          className="flex h-7 items-center gap-2 text-[13px] text-fg-muted"
        >
          <SeeCueCatHead mood="thinking" size={18} minimal animated />
          <span
            key={activeTrace?.callId ?? runningText}
            className="truncate motion-safe:animate-fade-up"
          >
            {runningText}
          </span>
          {showStepNumber && (
            <span className="ml-auto shrink-0 text-[11px] tabular-nums text-fg-subtle">
              第 {displayStep} 步
            </span>
          )}
        </div>
      )}
    </div>
  );
}
