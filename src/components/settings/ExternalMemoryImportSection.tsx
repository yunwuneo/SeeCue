"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Import,
  Loader2,
  Sparkles,
} from "lucide-react";
import { Button, Modal } from "@/components/ui";
import {
  AI_MEMORY_EXPORT_PROMPT,
  type AIMemoryApplyResult,
  type AIMemoryContact,
  type AIMemoryParseResult,
  type AIMemorySelfAvailability,
} from "@/lib/ai-memory-import";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { RELATIONSHIP_STAGES, TRAIT_CATEGORIES } from "@/types/domain";

export interface ExternalMemoryImportSectionProps {
  draftText?: string;
  onDraftTextChange?: (next: string) => void;
  onJumpToAi?: () => void;
  onImported?: (result: AIMemoryApplyResult) => Promise<void> | void;
  onToast?: (message: string) => void;
}

type SelfModuleKey = keyof AIMemorySelfAvailability;

const SELF_MODULES: Array<{ key: SelfModuleKey; label: string }> = [
  { key: "surfaceStyle", label: "表达习惯" },
  { key: "corePersona", label: "核心人格" },
  { key: "antiPatterns", label: "绝对雷区" },
  { key: "lifeProfile", label: "生活画像" },
  { key: "styleSamples", label: "示例语料" },
];

const STAGE_LABEL_MAP = new Map<string, string>(
  RELATIONSHIP_STAGES.map((s) => [s.value, s.label])
);

const TRAIT_LABEL_MAP = new Map<string, string>(
  TRAIT_CATEGORIES.map((c) => [c.value, c.label])
);

const FACT_CATEGORY_LABELS: Record<string, string> = {
  preference: "偏好",
  event: "经历",
  schedule: "日程",
  person: "人物",
  taboo: "雷区",
};

const CREATE_TARGET_VALUE = "__create__";

function getPlainImportError(code?: string, fallback?: string): string {
  switch (code) {
    case "input_too_long":
      return "粘贴的内容太长了，请删减无关聊天后再试。";
    case "empty_memory_content":
      return "这段内容里没有找到可导入的个人风格或联系人信息，可以补充后再试。";
    case "ai_fallback_requires_key":
      return "没有识别到标准格式。填写 API Key 后，可以请本机 AI 帮你自动整理；也可以重新复制提示词让对方按要求回复。";
    case "ai_fallback_failed":
      return "自动整理没有成功，请检查网络或 API Key，或重新复制提示词让对方按要求回复。";
    case "target_contact_not_found":
      return "要合并的联系人不存在或已被删除，请返回重新解析后再选。";
    case "maintenance_busy":
    case "backup_busy":
    case "reset_busy":
      return "正在处理备份或数据维护任务，请稍候再试。";
    case "nothing_selected":
      return "请至少勾选一项要导入的内容。";
    case "privacy_policy_required":
    case "ai_consent_required":
      return "需要先完成隐私或 AI 连接授权，才能请本机 AI 帮你自动整理。";
    default:
      if (fallback && !/json|schema|prompt|token|fallback|llm|parse|merge|zod/i.test(fallback)) {
        return fallback;
      }
      return "没能读取这段内容，请确认粘贴完整后再试。";
  }
}

function formatApplySummary(result: AIMemoryApplyResult): string {
  const parts: string[] = [];
  if (result.selfUpdated) {
    if (result.selfFieldsFilled > 0 && result.styleSamplesAdded > 0) {
      parts.push(`自我画像 +${result.selfFieldsFilled} 项、语料 +${result.styleSamplesAdded} 条`);
    } else if (result.styleSamplesAdded > 0) {
      parts.push(`示例语料 +${result.styleSamplesAdded} 条`);
    } else if (result.selfFieldsFilled > 0) {
      parts.push(`自我画像补充 ${result.selfFieldsFilled} 项`);
    } else {
      parts.push("已检查自我画像");
    }
  }
  const contactParts: string[] = [];
  if (result.contactsCreated > 0) contactParts.push(`新建 ${result.contactsCreated} 位`);
  if (result.contactsMerged > 0) contactParts.push(`合并 ${result.contactsMerged} 位`);
  if (contactParts.length > 0) {
    parts.push(`联系人${contactParts.join("、")}`);
  }
  const childCount = result.traitsAdded + result.factsAdded + result.lessonsAdded;
  if (childCount > 0) {
    parts.push(`新增 ${childCount} 条记忆`);
  }
  if (parts.length === 0) {
    return result.duplicatesSkipped > 0
      ? `内容都已存在，跳过 ${result.duplicatesSkipped} 条重复`
      : "已完成检查，没有需要新增的内容";
  }
  return `已导入：${parts.join(" · ")}`;
}

function summarizeSelfModule(
  key: SelfModuleKey,
  parseResult: AIMemoryParseResult
): string {
  const sp = parseResult.payload.selfProfile;
  switch (key) {
    case "surfaceStyle": {
      const bits: string[] = [];
      if (sp.surfaceStyle.sentenceLength) bits.push("句长习惯");
      if (sp.surfaceStyle.punctuationHabit) bits.push("标点习惯");
      if (sp.surfaceStyle.chunkingHabit) bits.push("分条习惯");
      if (sp.surfaceStyle.emojiHabit) bits.push("表情习惯");
      if (sp.surfaceStyle.catchphrases.length > 0) {
        bits.push(`${sp.surfaceStyle.catchphrases.length} 个口癖`);
      }
      return bits.join(" · ");
    }
    case "corePersona": {
      const bits: string[] = [];
      if (sp.corePersona.humorStyle) bits.push("幽默方式");
      if (sp.corePersona.expressionBoundary) bits.push("聊天边界");
      if (sp.corePersona.socialVibe) bits.push("社交气质");
      return bits.join(" · ");
    }
    case "antiPatterns":
      return `${sp.antiPatterns.length} 条`;
    case "lifeProfile": {
      const bits: string[] = [];
      if (sp.lifeProfile.interests.length > 0) {
        bits.push(`${sp.lifeProfile.interests.length} 个兴趣`);
      }
      if (sp.lifeProfile.valueHighlights.length > 0) {
        bits.push(`${sp.lifeProfile.valueHighlights.length} 条亮点`);
      }
      const scalars = [
        sp.lifeProfile.lifestyle,
        sp.lifeProfile.appearanceAndStyle,
        sp.lifeProfile.publicExpressionStyle,
        sp.lifeProfile.publicImpression,
        sp.lifeProfile.selfBioSummary,
      ].filter(Boolean).length;
      if (scalars > 0) bits.push(`${scalars} 项描述`);
      return bits.join(" · ");
    }
    case "styleSamples":
      return `${sp.styleSamples.length} 条`;
  }
}

function renderSelfModulePreview(
  key: SelfModuleKey,
  parseResult: AIMemoryParseResult
): React.ReactNode {
  const sp = parseResult.payload.selfProfile;
  switch (key) {
    case "surfaceStyle": {
      const rows = [
        sp.surfaceStyle.sentenceLength && { label: "句长", value: sp.surfaceStyle.sentenceLength },
        sp.surfaceStyle.punctuationHabit && { label: "标点", value: sp.surfaceStyle.punctuationHabit },
        sp.surfaceStyle.chunkingHabit && { label: "分条", value: sp.surfaceStyle.chunkingHabit },
        sp.surfaceStyle.emojiHabit && { label: "表情", value: sp.surfaceStyle.emojiHabit },
        sp.surfaceStyle.catchphrases.length > 0 && {
          label: "口癖",
          value: sp.surfaceStyle.catchphrases.join("、"),
        },
      ].filter((r): r is { label: string; value: string } => Boolean(r));
      return (
        <dl className="space-y-1 text-[11px] leading-relaxed text-fg-muted">
          {rows.map((r) => (
            <div key={r.label} className="flex gap-2">
              <dt className="w-8 shrink-0 text-fg-subtle">{r.label}</dt>
              <dd className="min-w-0 flex-1 break-words text-fg-secondary">{r.value}</dd>
            </div>
          ))}
        </dl>
      );
    }
    case "corePersona": {
      const rows = [
        sp.corePersona.humorStyle && { label: "幽默", value: sp.corePersona.humorStyle },
        sp.corePersona.expressionBoundary && { label: "边界", value: sp.corePersona.expressionBoundary },
        sp.corePersona.socialVibe && { label: "气质", value: sp.corePersona.socialVibe },
      ].filter((r): r is { label: string; value: string } => Boolean(r));
      return (
        <dl className="space-y-1 text-[11px] leading-relaxed text-fg-muted">
          {rows.map((r) => (
            <div key={r.label} className="flex gap-2">
              <dt className="w-8 shrink-0 text-fg-subtle">{r.label}</dt>
              <dd className="min-w-0 flex-1 break-words text-fg-secondary">{r.value}</dd>
            </div>
          ))}
        </dl>
      );
    }
    case "antiPatterns":
      return (
        <ul className="space-y-1 text-[11px] leading-relaxed text-fg-secondary">
          {sp.antiPatterns.map((item, idx) => (
            <li key={`${item}-${idx}`} className="break-words">
              · {item}
            </li>
          ))}
        </ul>
      );
    case "lifeProfile": {
      const rows = [
        sp.lifeProfile.interests.length > 0 && {
          label: "兴趣",
          value: sp.lifeProfile.interests.join("、"),
        },
        sp.lifeProfile.lifestyle && { label: "日常", value: sp.lifeProfile.lifestyle },
        sp.lifeProfile.appearanceAndStyle && {
          label: "气质",
          value: sp.lifeProfile.appearanceAndStyle,
        },
        sp.lifeProfile.publicExpressionStyle && {
          label: "表达",
          value: sp.lifeProfile.publicExpressionStyle,
        },
        sp.lifeProfile.publicImpression && {
          label: "印象",
          value: sp.lifeProfile.publicImpression,
        },
        sp.lifeProfile.valueHighlights.length > 0 && {
          label: "亮点",
          value: sp.lifeProfile.valueHighlights.join("、"),
        },
        sp.lifeProfile.selfBioSummary && {
          label: "简介",
          value: sp.lifeProfile.selfBioSummary,
        },
      ].filter((r): r is { label: string; value: string } => Boolean(r));
      return (
        <dl className="space-y-1 text-[11px] leading-relaxed text-fg-muted">
          {rows.map((r) => (
            <div key={r.label} className="flex gap-2">
              <dt className="w-8 shrink-0 text-fg-subtle">{r.label}</dt>
              <dd className="min-w-0 flex-1 break-words text-fg-secondary">{r.value}</dd>
            </div>
          ))}
        </dl>
      );
    }
    case "styleSamples":
      return (
        <div className="space-y-2 text-[11px] leading-relaxed">
          {sp.styleSamples.map((s, idx) => (
            <div
              key={`${s.scenarioTag}-${idx}`}
              className="space-y-0.5 rounded-md bg-surface/80 px-2.5 py-2"
            >
              <div className="text-[10px] font-medium text-fg-subtle">
                {s.scenarioTag}
              </div>
              <div className="break-words text-fg-muted">对方：{s.contextPrompt}</div>
              <div className="break-words text-fg-secondary">我：{s.myActualReply}</div>
              {s.whyItWorks && (
                <div className="break-words text-fg-subtle">要点：{s.whyItWorks}</div>
              )}
            </div>
          ))}
        </div>
      );
  }
}

function formatContactCounts(contact: AIMemoryContact): string {
  const parts = [
    `${contact.traits.length} 条画像`,
    `${contact.memoryFacts.length} 条记忆`,
  ];
  if (contact.episodicLessons.length > 0) {
    parts.push(`${contact.episodicLessons.length} 条经验`);
  }
  return parts.join(" · ");
}

export function ExternalMemoryImportSection({
  draftText: controlledDraftText,
  onDraftTextChange,
  onJumpToAi,
  onImported,
  onToast,
}: ExternalMemoryImportSectionProps) {
  const [internalDraft, setInternalDraft] = useState("");
  const rawText = controlledDraftText ?? internalDraft;
  const setRawText = useCallback(
    (next: string) => {
      if (onDraftTextChange) {
        onDraftTextChange(next);
      } else {
        setInternalDraft(next);
      }
    },
    [onDraftTextChange]
  );

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"input" | "preview">("input");

  // Copy prompt feedback
  const [copied, setCopied] = useState(false);
  const [copyFailedHint, setCopyFailedHint] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  // Parse state
  const [parsing, setParsing] = useState(false);
  const [showSlowParseHint, setShowSlowParseHint] = useState(false);
  const slowTimerRef = useRef<number | null>(null);
  const [parseError, setParseError] = useState<{
    message: string;
    code?: string;
  } | null>(null);
  const [parseResult, setParseResult] = useState<AIMemoryParseResult | null>(null);

  // Preview selection state
  const [selfSelected, setSelfSelected] = useState<Record<SelfModuleKey, boolean>>({
    surfaceStyle: false,
    corePersona: false,
    antiPatterns: false,
    lifeProfile: false,
    styleSamples: false,
  });
  const [expandedSelf, setExpandedSelf] = useState<Record<string, boolean>>({});
  const [contactChecked, setContactChecked] = useState<Record<number, boolean>>({});
  const [contactTargets, setContactTargets] = useState<Record<number, string>>({});
  const [expandedContacts, setExpandedContacts] = useState<Record<number, boolean>>({});

  // Apply state
  const [importing, setImporting] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (slowTimerRef.current !== null) window.clearTimeout(slowTimerRef.current);
    };
  }, []);

  const handleCopyPrompt = useCallback(async () => {
    setCopyFailedHint(false);
    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(AI_MEMORY_EXPORT_PROMPT);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok && typeof document !== "undefined") {
      try {
        const ta = document.createElement("textarea");
        ta.value = AI_MEMORY_EXPORT_PROMPT;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch {
        ok = false;
      }
    }
    if (!mountedRef.current) return;
    if (!ok) {
      setPromptExpanded(true);
      setCopyFailedHint(true);
      return;
    }
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setCopied(false);
      copyTimerRef.current = null;
    }, 2200);
  }, []);

  const initializeSelectionsFromResult = useCallback((result: AIMemoryParseResult) => {
    setSelfSelected({
      surfaceStyle: result.selfAvailability.surfaceStyle,
      corePersona: result.selfAvailability.corePersona,
      antiPatterns: result.selfAvailability.antiPatterns,
      lifeProfile: result.selfAvailability.lifeProfile,
      styleSamples: result.selfAvailability.styleSamples,
    });
    setExpandedSelf({});
    const nextChecked: Record<number, boolean> = {};
    const nextTargets: Record<number, string> = {};
    result.payload.contacts.forEach((_, idx) => {
      nextChecked[idx] = true;
      const match = result.contactMatches.find((m) => m.index === idx);
      nextTargets[idx] =
        match?.suggestedTarget.mode === "merge"
          ? match.suggestedTarget.contactId
          : CREATE_TARGET_VALUE;
    });
    setContactChecked(nextChecked);
    setContactTargets(nextTargets);
    setExpandedContacts({});
  }, []);

  const handleOpenModal = () => {
    setParseError(null);
    setApplyError(null);
    setCopyFailedHint(false);
    setStep("input");
    setOpen(true);
  };

  const handleCloseModal = () => {
    if (parsing || importing) return;
    setOpen(false);
  };

  const handleStartParse = async () => {
    if (parsing || !rawText.trim()) return;
    setParsing(true);
    setParseError(null);
    setApplyError(null);
    setShowSlowParseHint(false);
    if (slowTimerRef.current !== null) window.clearTimeout(slowTimerRef.current);
    slowTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setShowSlowParseHint(true);
    }, 800);

    try {
      const res = await apiFetch("/api/ai-memory-import/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText, allowAiFallback: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (!res.ok) {
        setParseError({
          code: typeof body.code === "string" ? body.code : undefined,
          message: getPlainImportError(body.code, body.error),
        });
        return;
      }
      const parsed = body as AIMemoryParseResult;
      setParseResult(parsed);
      initializeSelectionsFromResult(parsed);
      setStep("preview");
    } catch {
      if (!mountedRef.current) return;
      setParseError({
        message: "解析时遇到问题，请检查网络或稍后再试。",
      });
    } finally {
      if (slowTimerRef.current !== null) {
        window.clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
      if (mountedRef.current) {
        setParsing(false);
        setShowSlowParseHint(false);
      }
    }
  };

  const availableSelfModules = useMemo(() => {
    if (!parseResult) return [];
    return SELF_MODULES.filter((m) => parseResult.selfAvailability[m.key]);
  }, [parseResult]);

  const selectedSelfCount = useMemo(
    () => availableSelfModules.filter((m) => selfSelected[m.key]).length,
    [availableSelfModules, selfSelected]
  );

  const totalContacts = parseResult?.payload.contacts.length ?? 0;

  const selectedContactsCount = useMemo(() => {
    if (!parseResult) return 0;
    return parseResult.payload.contacts.reduce(
      (acc, _, idx) => acc + (contactChecked[idx] ? 1 : 0),
      0
    );
  }, [parseResult, contactChecked]);

  const totalSelectedCount = selectedSelfCount + selectedContactsCount;
  const allContactsChecked =
    totalContacts > 0 && selectedContactsCount === totalContacts;

  const handleToggleAllContacts = () => {
    if (!parseResult) return;
    const nextValue = !allContactsChecked;
    const next: Record<number, boolean> = {};
    parseResult.payload.contacts.forEach((_, idx) => {
      next[idx] = nextValue;
    });
    setContactChecked(next);
  };

  const handleConfirmImport = async () => {
    if (!parseResult || importing || totalSelectedCount === 0) return;
    setImporting(true);
    setApplyError(null);
    try {
      const contactSelections = parseResult.payload.contacts
        .map((_, index) => {
          if (!contactChecked[index]) return null;
          const target = contactTargets[index] ?? CREATE_TARGET_VALUE;
          if (target === CREATE_TARGET_VALUE) {
            return { index, mode: "create" as const };
          }
          return { index, mode: "merge" as const, targetContactId: target };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      const res = await apiFetch("/api/ai-memory-import/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payload: parseResult.payload,
          selfSelection: {
            surfaceStyle: Boolean(selfSelected.surfaceStyle && parseResult.selfAvailability.surfaceStyle),
            corePersona: Boolean(selfSelected.corePersona && parseResult.selfAvailability.corePersona),
            antiPatterns: Boolean(selfSelected.antiPatterns && parseResult.selfAvailability.antiPatterns),
            lifeProfile: Boolean(selfSelected.lifeProfile && parseResult.selfAvailability.lifeProfile),
            styleSamples: Boolean(selfSelected.styleSamples && parseResult.selfAvailability.styleSamples),
          },
          contactSelections,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (!res.ok) {
        setApplyError(getPlainImportError(body.code, body.error));
        return;
      }
      const applied = body as AIMemoryApplyResult;
      const summary = formatApplySummary(applied);
      setLastSummary(summary);
      setOpen(false);
      setParseResult(null);
      setStep("input");
      setRawText("");
      await onImported?.(applied);
      onToast?.(summary);
    } catch {
      if (!mountedRef.current) return;
      setApplyError("导入没成功，当前数据未受影响，请稍后再试。");
    } finally {
      if (mountedRef.current) setImporting(false);
    }
  };

  const activeStepNumber = step === "preview" ? 3 : rawText.trim() ? 2 : 1;

  return (
    <div className="space-y-1.5">
      <div className="px-1 text-[11px] font-medium text-fg-subtle">
        其他 AI 记忆
      </div>
      <div className="overflow-hidden rounded-xl border border-line bg-elevated shadow-[0_1px_2px_rgb(42_35_28/0.03)] dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-[13px] font-medium text-fg">
              从其他 AI 导入记忆
            </div>
            <p className="text-[11px] leading-relaxed text-fg-muted">
              把 ChatGPT、Claude、Gemini、豆包等对你的了解迁入 SeeCue
            </p>
            {lastSummary && (
              <p className="inline-flex items-center gap-1.5 pt-0.5 text-[11px] tabular-nums text-success-fg">
                <CheckCircle2
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{lastSummary}</span>
              </p>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            icon={Import}
            onClick={handleOpenModal}
            className="border border-line-strong bg-surface text-fg hover:bg-surface-2"
          >
            开始导入
          </Button>
        </div>
      </div>

      <Modal
        open={open}
        onClose={handleCloseModal}
        onBeforeClose={() => !parsing && !importing}
        title="从其他 AI 导入记忆"
        panelClassName="max-w-[560px] max-md:max-h-[90dvh]"
        footer={
          step === "input" ? (
            <>
              <Button
                variant="ghost"
                disabled={parsing}
                onClick={handleCloseModal}
              >
                取消
              </Button>
              <Button
                variant="primary"
                loading={parsing}
                disabled={parsing || !rawText.trim()}
                onClick={() => void handleStartParse()}
              >
                {parsing ? "正在解析…" : "开始解析"}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                disabled={importing}
                onClick={() => {
                  setApplyError(null);
                  setStep("input");
                }}
              >
                返回重贴
              </Button>
              <Button
                variant="primary"
                loading={importing}
                disabled={importing || totalSelectedCount === 0}
                onClick={() => void handleConfirmImport()}
                className="tabular-nums"
              >
                {importing
                  ? "正在导入…"
                  : `确认导入（已选 ${totalSelectedCount} 项）`}
              </Button>
            </>
          )
        }
      >
        <div className="space-y-4">
          {/* 3-step indicator */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            {[
              { num: 1, label: "复制提示词" },
              { num: 2, label: "粘贴回复" },
              { num: 3, label: "确认导入" },
            ].map((item, idx) => {
              const active =
                step === "preview" ? item.num === 3 : item.num === activeStepNumber;
              const completed =
                step === "preview" ? item.num < 3 : item.num < activeStepNumber;
              return (
                <div key={item.num} className="inline-flex items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 tabular-nums transition-colors",
                      active
                        ? "bg-accent-soft font-medium text-accent"
                        : completed
                          ? "text-fg-secondary"
                          : "text-fg-subtle"
                    )}
                  >
                    <span>{item.num}</span>
                    <span>{item.label}</span>
                  </span>
                  {idx < 2 && (
                    <span className="text-line-strong" aria-hidden="true">
                      ·
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {step === "input" ? (
            <div className="space-y-4">
              {/* Step 1: Copy prompt */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <h3 className="text-[13px] font-medium text-fg">
                      1. 复制提示词发给其他 AI
                    </h3>
                    <p className="text-[11px] leading-relaxed text-fg-muted">
                      发给常聊的 ChatGPT、Claude、Gemini、豆包等，让它整理出日常社交习惯和联系人记忆。
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={copied ? Check : Copy}
                    onClick={() => void handleCopyPrompt()}
                    className="shrink-0 border border-line-strong bg-surface text-fg hover:bg-surface-2"
                  >
                    {copied ? "已复制" : "复制提示词"}
                  </Button>
                </div>

                {copyFailedHint && (
                  <p className="text-[11px] text-warning-fg">
                    无法自动复制到剪贴板，请在下方展开全文后手动全选复制。
                  </p>
                )}

                <details
                  open={promptExpanded}
                  onToggle={(e) =>
                    setPromptExpanded((e.currentTarget as HTMLDetailsElement).open)
                  }
                  className="rounded-lg border border-line bg-surface/60"
                >
                  <summary className="cursor-pointer select-none px-3 py-2 text-[11px] font-medium text-fg-secondary hover:text-fg">
                    查看提示词全文
                  </summary>
                  <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words border-t border-line px-3 py-2.5 font-sans text-[11px] leading-relaxed text-fg-muted">
                    {AI_MEMORY_EXPORT_PROMPT}
                  </pre>
                </details>
              </div>

              <div className="border-t border-line" />

              {/* Step 2: Paste response */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="external-ai-memory-textarea"
                    className="text-[13px] font-medium text-fg"
                  >
                    2. 粘贴对方整理后的回复
                  </label>
                  {rawText.length > 0 && !parsing && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText("");
                        setParseError(null);
                      }}
                      className="text-[11px] text-fg-muted transition-colors hover:text-fg"
                    >
                      清空
                    </button>
                  )}
                </div>

                <textarea
                  id="external-ai-memory-textarea"
                  value={rawText}
                  disabled={parsing}
                  onChange={(e) => {
                    setRawText(e.target.value);
                    if (parseError) setParseError(null);
                  }}
                  placeholder="把对方的完整回复直接粘贴到这里就行，前后带有客套话也没关系。"
                  rows={7}
                  className="w-full resize-y rounded-lg border border-line-strong bg-canvas px-3 py-2.5 text-xs leading-relaxed text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none disabled:opacity-60"
                />

                {parsing && showSlowParseHint && (
                  <div className="flex items-center gap-2 rounded-md border border-line bg-surface/70 px-3 py-2 text-[11px] text-fg-secondary">
                    <Loader2
                      className="size-3.5 shrink-0 text-accent motion-safe:animate-spin"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>未检测到标准格式，正在请本机 AI 帮你自动整理…</span>
                  </div>
                )}

                {parseError &&
                  (parseError.code === "ai_fallback_requires_key" ? (
                    <div
                      role="alert"
                      className="space-y-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2.5 text-[11px] leading-relaxed text-warning-fg"
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle
                          className="mt-0.5 size-3.5 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{parseError.message}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pl-5">
                        {onJumpToAi && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onJumpToAi();
                            }}
                            className="rounded-md border border-warning-border bg-canvas px-2.5 py-1 text-[11px] font-medium text-fg transition-colors hover:bg-surface"
                          >
                            去填写 API Key
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyPrompt()}
                          className="text-[11px] font-medium underline underline-offset-2 hover:opacity-80"
                        >
                          {copied ? "已复制提示词" : "重新复制提示词"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-[11px] leading-relaxed text-danger-fg"
                    >
                      <AlertCircle
                        className="mt-0.5 size-3.5 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>{parseError.message}</span>
                    </div>
                  ))}
              </div>
            </div>
          ) : (
            parseResult && (
              <div className="space-y-4">
                {/* Source pill & guarantee */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                        parseResult.source === "direct_json"
                          ? "border-success-border bg-success-bg text-success-fg"
                          : "border-info-border bg-info-bg text-info-fg"
                      )}
                    >
                      {parseResult.source === "direct_json" ? (
                        <CheckCircle2 className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <Sparkles className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>
                        {parseResult.source === "direct_json"
                          ? "本地直接解析，未消耗 AI 额度"
                          : "已由本机 AI 自动整理"}
                      </span>
                    </span>
                    {parseResult.payload.sourceAi && (
                      <span className="text-[11px] text-fg-subtle">
                        来源：{parseResult.payload.sourceAi}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed text-fg-muted">
                    仅补充空白项并追加新条目，不会覆盖你已有的设置。
                  </p>
                  {(parseResult.truncated || parseResult.warnings.length > 0) && (
                    <div className="space-y-0.5 text-[11px] text-warning-fg">
                      {parseResult.warnings.map((w, idx) => (
                        <p key={`${w}-${idx}`}>· {w}</p>
                      ))}
                    </div>
                  )}
                </div>

                {/* Self Profile Section */}
                {availableSelfModules.length > 0 && (
                  <section className="space-y-1.5">
                    <h3 className="px-0.5 text-xs font-medium text-fg">
                      我的表达与画像
                    </h3>
                    <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface/40">
                      {availableSelfModules.map((mod) => {
                        const checked = selfSelected[mod.key];
                        const isExpanded = Boolean(expandedSelf[mod.key]);
                        return (
                          <div
                            key={mod.key}
                            className={cn(
                              "px-3 py-2.5 transition-opacity",
                              !checked && "opacity-50"
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={importing}
                                  onChange={(e) =>
                                    setSelfSelected((prev) => ({
                                      ...prev,
                                      [mod.key]: e.target.checked,
                                    }))
                                  }
                                  className="size-4 shrink-0 cursor-pointer rounded border-line-strong bg-canvas accent-accent"
                                />
                                <span className="truncate text-xs font-medium text-fg">
                                  {mod.label}
                                </span>
                                <span className="truncate text-[11px] tabular-nums text-fg-muted">
                                  {summarizeSelfModule(mod.key, parseResult)}
                                </span>
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSelf((prev) => ({
                                    ...prev,
                                    [mod.key]: !prev[mod.key],
                                  }))
                                }
                                className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-fg-muted transition-colors hover:text-fg"
                              >
                                <span>{isExpanded ? "收起" : "预览"}</span>
                                {isExpanded ? (
                                  <ChevronDown className="size-3" strokeWidth={1.75} aria-hidden="true" />
                                ) : (
                                  <ChevronRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                                )}
                              </button>
                            </div>
                            {isExpanded && (
                              <div className="mt-2 border-t border-line pt-2 pl-6">
                                {renderSelfModulePreview(mod.key, parseResult)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Contacts Section */}
                {totalContacts > 0 && (
                  <section className="space-y-1.5">
                    <div className="flex items-center justify-between px-0.5">
                      <h3 className="text-xs font-medium tabular-nums text-fg">
                        联系人（共 {totalContacts} 位）
                      </h3>
                      {totalContacts >= 3 && (
                        <button
                          type="button"
                          disabled={importing}
                          onClick={handleToggleAllContacts}
                          className="text-[11px] text-accent transition-opacity hover:opacity-80 disabled:opacity-50"
                        >
                          {allContactsChecked ? "全不选" : "全选"}
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface/40">
                      {parseResult.payload.contacts.map((contact, idx) => {
                        const checked = Boolean(contactChecked[idx]);
                        const targetValue = contactTargets[idx] ?? CREATE_TARGET_VALUE;
                        const isExpanded = Boolean(expandedContacts[idx]);
                        const stageLabel =
                          STAGE_LABEL_MAP.get(contact.relationshipStage) ?? "刚认识";
                        const hasExisting = parseResult.existingContacts.length > 0;
                        const detailCount =
                          (contact.currentGoal ? 1 : 0) +
                          (contact.summaryNote ? 1 : 0) +
                          contact.traits.length +
                          contact.memoryFacts.length +
                          contact.episodicLessons.length;

                        return (
                          <div
                            key={`${contact.nickname}-${idx}`}
                            className={cn(
                              "px-3 py-2.5 transition-opacity",
                              !checked && "opacity-50"
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={importing}
                                  onChange={(e) =>
                                    setContactChecked((prev) => ({
                                      ...prev,
                                      [idx]: e.target.checked,
                                    }))
                                  }
                                  className="size-4 shrink-0 cursor-pointer rounded border-line-strong bg-canvas accent-accent"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-xs font-medium text-fg">
                                      {contact.nickname}
                                    </span>
                                    <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-muted">
                                      {stageLabel}
                                    </span>
                                  </div>
                                  <p className="pt-0.5 text-[11px] tabular-nums text-fg-muted">
                                    {formatContactCounts(contact)}
                                  </p>
                                </div>
                              </label>

                              <div className="flex shrink-0 items-center gap-2 pl-6 sm:pl-0">
                                {hasExisting ? (
                                  <select
                                    aria-label={`选择 ${contact.nickname} 的导入方式`}
                                    value={targetValue}
                                    disabled={importing || !checked}
                                    onChange={(e) =>
                                      setContactTargets((prev) => ({
                                        ...prev,
                                        [idx]: e.target.value,
                                      }))
                                    }
                                    className="max-w-[180px] rounded-md border border-line-strong bg-canvas px-2 py-1 text-[11px] text-fg focus:border-accent focus:outline-none disabled:opacity-60"
                                  >
                                    <option value={CREATE_TARGET_VALUE}>
                                      新建为新联系人
                                    </option>
                                    {parseResult.existingContacts.map((existing) => (
                                      <option key={existing.id} value={existing.id}>
                                        将合并到已有联系人：{existing.nickname}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] text-fg-muted">
                                    将新建
                                  </span>
                                )}

                                {detailCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedContacts((prev) => ({
                                        ...prev,
                                        [idx]: !prev[idx],
                                      }))
                                    }
                                    className="inline-flex items-center gap-0.5 text-[11px] text-fg-muted transition-colors hover:text-fg"
                                  >
                                    <span>{isExpanded ? "收起" : "明细"}</span>
                                    {isExpanded ? (
                                      <ChevronDown className="size-3" strokeWidth={1.75} aria-hidden="true" />
                                    ) : (
                                      <ChevronRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>

                            {isExpanded && (
                              <div className="mt-2 space-y-2 border-t border-line pt-2 pl-6 text-[11px] leading-relaxed">
                                {contact.currentGoal && (
                                  <p className="text-fg-muted">
                                    <span className="text-fg-subtle">目标：</span>
                                    <span className="text-fg-secondary">{contact.currentGoal}</span>
                                  </p>
                                )}
                                {contact.summaryNote && (
                                  <p className="text-fg-muted">
                                    <span className="text-fg-subtle">备注：</span>
                                    <span className="text-fg-secondary">{contact.summaryNote}</span>
                                  </p>
                                )}
                                {contact.traits.length > 0 && (
                                  <div className="space-y-1">
                                    <div className="font-medium text-fg-subtle">画像</div>
                                    <ul className="space-y-0.5 text-fg-secondary">
                                      {contact.traits.map((t, tIdx) => (
                                        <li key={`${t.traitKey}-${tIdx}`} className="break-words">
                                          · [{TRAIT_LABEL_MAP.get(t.category) ?? "特点"}]{" "}
                                          {t.traitKey}：{t.traitValue}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {contact.memoryFacts.length > 0 && (
                                  <div className="space-y-1">
                                    <div className="font-medium text-fg-subtle">记忆</div>
                                    <ul className="space-y-0.5 text-fg-secondary">
                                      {contact.memoryFacts.map((f, fIdx) => (
                                        <li key={`${f.factText}-${fIdx}`} className="break-words">
                                          · [{FACT_CATEGORY_LABELS[f.category] ?? "经历"}]{" "}
                                          {f.factText}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {contact.episodicLessons.length > 0 && (
                                  <div className="space-y-1">
                                    <div className="font-medium text-fg-subtle">相处经验</div>
                                    <ul className="space-y-0.5 text-fg-secondary">
                                      {contact.episodicLessons.map((l, lIdx) => (
                                        <li key={`${l.actionableRule}-${lIdx}`} className="break-words">
                                          · [{l.polarity === "negative" ? "避坑" : "有效"}]{" "}
                                          {l.actionableRule}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {applyError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-[11px] leading-relaxed text-danger-fg"
                  >
                    <AlertCircle
                      className="mt-0.5 size-3.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{applyError}</span>
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </Modal>
    </div>
  );
}
