"use client";

import { useState } from "react";
import {
  Compass,
  FlaskConical,
  Eye,
  Send,
  Copy,
  Check,
  AlertTriangle,
  Sparkles,
  Loader2,
  ThumbsUp,
  ThumbsDown,
  Flame,
  History,
} from "lucide-react";
import { extractImagesFromClipboard } from "@/lib/image-paste";
import { ImageDropStrip } from "./ImageDropStrip";
import type {
  CoachSimulationOutput,
  ContactRecord,
  PostmortemSimulationOutput,
  SandboxSimulationOutput,
  SimulationFeedback,
  SimulationMode,
  SimulationRecord,
} from "@/types/domain";

interface SimulationWorkbenchProps {
  contact: ContactRecord;
  simulations: SimulationRecord[];
  visionConfigured: boolean;
  deepseekConfigured?: boolean;
  onRefresh: () => Promise<void>;
}

const MODE_META: Array<{
  mode: SimulationMode;
  label: string;
  sub: string;
  placeholder: string;
  goalPlaceholder: string;
  icon: typeof Compass;
}> = [
  {
    mode: "coach",
    label: "实战参谋（目标导向）",
    sub: "局势与潜台词 → 3档策略 → 替身嘴拟真分条台词",
    placeholder: "粘贴对方刚发来的消息或最近几轮聊天（支持直接 Cmd+V 粘贴微信截图）...",
    goalPlaceholder: "可选目标：如“轻松接话并顺手试探周末是否有空”、“体面结束话题”",
    icon: Compass,
  },
  {
    mode: "sandbox",
    label: "沙盘排雷（发前测试）",
    sub: "模拟对方 3 种情绪基线下的可能反应，提前排雷",
    placeholder: "输入你打算发出去的一句草稿消息（可附带前一句背景）...",
    goalPlaceholder: "可选背景：如“担心这句话显得太刻意/暴露需求感”",
    icon: FlaskConical,
  },
  {
    mode: "postmortem",
    label: "上帝视角复盘",
    sub: "导入聊崩/卡壳记录，精准定位情绪拐点与替代回复",
    placeholder: "粘贴刚才聊崩、突然冷场或感觉怪怪的那段完整对话...",
    goalPlaceholder: "可选关注点：如“想知道是从哪一句开始对方回复变敷衍的”",
    icon: Eye,
  },
];

const FEEDBACK_TAGS: Array<{ value: SimulationFeedback; label: string; tone: string }> = [
  { value: "adopted", label: "已采纳", tone: "text-indigo-300 border-indigo-400/40 bg-indigo-500/15" },
  { value: "worked", label: "对方反应很好", tone: "text-emerald-300 border-emerald-400/40 bg-emerald-500/15" },
  { value: "ooc", label: "不像我 / OOC", tone: "text-amber-300 border-amber-400/40 bg-amber-500/15" },
  { value: "too_cringey", label: "有点油腻", tone: "text-rose-300 border-rose-400/40 bg-rose-500/15" },
  { value: "backfired", label: "发完聊凉了", tone: "text-rose-300 border-rose-400/40 bg-rose-500/15" },
];

export function SimulationWorkbench({
  contact,
  simulations,
  visionConfigured,
  deepseekConfigured,
  onRefresh,
}: SimulationWorkbenchProps) {
  const [mode, setMode] = useState<SimulationMode>("coach");
  const [userGoal, setUserGoal] = useState("");
  const [inputContext, setInputContext] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [activeSim, setActiveSim] = useState<SimulationRecord | null>(simulations[0] || null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const currentModeMeta = MODE_META.find((m) => m.mode === mode)!;

  const handlePaste = async (e: React.ClipboardEvent) => {
    const pasted = await extractImagesFromClipboard(e);
    if (pasted.length > 0) {
      e.preventDefault();
      setImages((prev) => [...prev, ...pasted].slice(0, 4));
    }
  };

  const handleRun = async () => {
    if (!inputContext.trim() && images.length === 0) return;
    setRunning(true);
    setError("");
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: contact.id,
          mode,
          userGoal: userGoal.trim() || undefined,
          inputContext,
          imageDataUrls: images.length > 0 ? images : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "推演失败");
      setActiveSim(data.simulation);
      setImages([]);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "推演失败");
    } finally {
      setRunning(false);
    }
  };

  const handleCopyMessages = async (key: string, messages: string[]) => {
    await navigator.clipboard.writeText(messages.join("\n"));
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleFeedback = async (simId: string, feedback: SimulationFeedback) => {
    try {
      await fetch("/api/simulate", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ simulationId: simId, userFeedback: feedback }),
      });
      if (activeSim?.id === simId) {
        setActiveSim({ ...activeSim, userFeedback: feedback });
      }
      await onRefresh();
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Mode Switcher */}
      <div className="grid gap-3 md:grid-cols-3">
        {MODE_META.map((m) => {
          const Icon = m.icon;
          const active = mode === m.mode;
          return (
            <button
              key={m.mode}
              onClick={() => setMode(m.mode)}
              className={`rounded-2xl border p-4 text-left transition ${
                active
                  ? "border-indigo-400/60 bg-indigo-500/10 shadow-lg shadow-indigo-950/30"
                  : "border-white/10 bg-[#12151e] hover:border-white/20"
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Icon className={`h-4 w-4 ${active ? "text-indigo-400" : "text-zinc-400"}`} />
                {m.label}
              </div>
              <p className="mt-1 text-xs text-zinc-400">{m.sub}</p>
            </button>
          );
        })}
      </div>

      {/* Input Panel */}
      <div className="space-y-3 rounded-2xl border border-white/10 bg-[#12151e] p-5">
        <input
          value={userGoal}
          onChange={(e) => setUserGoal(e.target.value)}
          placeholder={currentModeMeta.goalPlaceholder}
          className="w-full rounded-xl border border-white/10 bg-[#0b0d12] px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-400/50 focus:outline-none"
        />

        <textarea
          rows={5}
          value={inputContext}
          onChange={(e) => setInputContext(e.target.value)}
          onPaste={handlePaste}
          placeholder={currentModeMeta.placeholder}
          className="w-full rounded-xl border border-white/10 bg-[#0b0d12] px-3.5 py-3 text-sm leading-relaxed text-zinc-100 placeholder-zinc-500 focus:border-indigo-400/50 focus:outline-none"
        />

        <ImageDropStrip
          images={images}
          onChange={setImages}
          visionConfigured={visionConfigured}
          deepseekConfigured={deepseekConfigured}
        />

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <div className="text-xs text-zinc-500">
            自动拼装：自我体系 + 对方分层画像（含低置信度隔离）+ 避坑 Playbook + FTS 事实记忆
          </div>
          <button
            onClick={handleRun}
            disabled={running || (!inputContext.trim() && images.length === 0)}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-400 disabled:opacity-40"
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {mode === "coach" ? "参谋脑 + 替身嘴 推演中..." : "沙盘推演中..."}
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                开始推演
              </>
            )}
          </button>
        </div>
      </div>

      {/* Active Result Viewer */}
      {activeSim && (
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              <span className="text-sm font-semibold text-white">
                {activeSim.mode === "coach"
                  ? "实战参谋输出"
                  : activeSim.mode === "sandbox"
                    ? "发前排雷沙盘结果"
                    : "上帝视角复盘报告"}
              </span>
              {activeSim.retrievedRefs && (
                <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-zinc-400">
                  注入 {activeSim.retrievedRefs.traitIds.length} 画像 ·{" "}
                  {activeSim.retrievedRefs.lessonIds.length} 实战规则 ·{" "}
                  {activeSim.retrievedRefs.factIds.length} 事实 ·{" "}
                  {activeSim.retrievedRefs.sampleIds.length} 语感切片
                </span>
              )}
            </div>
            <span className="text-[11px] text-zinc-500">
              {new Date(activeSim.createdAt).toLocaleString("zh-CN")}
            </span>
          </div>

          {activeSim.outputJson.mode === "coach" && (
            <CoachResultView
              output={activeSim.outputJson}
              copiedKey={copiedKey}
              onCopy={handleCopyMessages}
            />
          )}

          {activeSim.outputJson.mode === "sandbox" && (
            <SandboxResultView
              output={activeSim.outputJson}
              copiedKey={copiedKey}
              onCopy={handleCopyMessages}
            />
          )}

          {activeSim.outputJson.mode === "postmortem" && (
            <PostmortemResultView output={activeSim.outputJson} />
          )}

          {/* Feedback Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
            <span className="text-xs text-zinc-400">这条推演的质量反馈（用于后续校准）：</span>
            <div className="flex flex-wrap gap-1.5">
              {FEEDBACK_TAGS.map((fb) => {
                const selected = activeSim.userFeedback === fb.value;
                return (
                  <button
                    key={fb.value}
                    onClick={() => handleFeedback(activeSim.id, fb.value)}
                    className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                      selected
                        ? fb.tone
                        : "border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/25 hover:text-zinc-200"
                    }`}
                  >
                    {fb.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* History List */}
      {simulations.length > 1 && (
        <div className="rounded-2xl border border-white/10 bg-[#12151e] p-4">
          <div className="mb-3 flex items-center gap-2 text-xs font-medium text-zinc-400">
            <History className="h-3.5 w-3.5" />
            最近推演记录（点击回看）
          </div>
          <div className="space-y-1.5">
            {simulations.map((sim) => (
              <button
                key={sim.id}
                onClick={() => setActiveSim(sim)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                  activeSim?.id === sim.id
                    ? "bg-indigo-500/15 text-indigo-200"
                    : "bg-[#0b0d12]/60 text-zinc-400 hover:bg-white/[0.05]"
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase">
                    {sim.mode}
                  </span>
                  <span className="truncate">{sim.inputContext.slice(0, 60)}</span>
                </div>
                <span className="ml-3 shrink-0 text-[11px] text-zinc-500">
                  {new Date(sim.createdAt).toLocaleTimeString("zh-CN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CoachResultView({
  output,
  copiedKey,
  onCopy,
}: {
  output: CoachSimulationOutput;
  copiedKey: string | null;
  onCopy: (key: string, msgs: string[]) => void;
}) {
  return (
    <div className="space-y-5">
      {/* Situation Analysis */}
      <div className="grid gap-3 rounded-xl border border-white/10 bg-[#0b0d12] p-4 md:grid-cols-2">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            表层意思 & 互动温度
          </div>
          <p className="mt-1 text-sm text-zinc-200">{output.situationAnalysis.surfaceMeaning}</p>
          <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-xs text-indigo-300">
            <Flame className="h-3 w-3" />
            {output.situationAnalysis.emotionalTemperature}
          </span>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            潜台词拆解
          </div>
          <p className="mt-1 text-sm text-zinc-100">{output.situationAnalysis.subtext}</p>
          {output.situationAnalysis.confidenceCaveat && (
            <p className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200">
              置信度提醒：{output.situationAnalysis.confidenceCaveat}
            </p>
          )}
        </div>
      </div>

      {/* Anti-pitfall Alerts */}
      {output.antiPitfallAlerts.length > 0 && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.07] p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            本次避雷清单（来自历史踩雷库与关系边界）
          </div>
          <ul className="mt-2 space-y-1 text-xs text-rose-100/90">
            {output.antiPitfallAlerts.map((a, i) => (
              <li key={i}>• {a}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 3 Risk-Tiered Strategy Cards */}
      <div className="grid gap-4 lg:grid-cols-3">
        {output.options.map((opt, idx) => {
          const badgeStyle =
            opt.riskLevel === "conservative"
              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
              : opt.riskLevel === "balanced"
                ? "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                : "bg-amber-500/15 text-amber-300 border-amber-500/30";
          const copyId = `coach-${idx}`;
          return (
            <div
              key={idx}
              className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0b0d12]/80 p-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${badgeStyle}`}>
                    {opt.riskLabel}
                  </span>
                  <button
                    onClick={() => onCopy(copyId, opt.messages)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[11px] text-zinc-300 hover:border-indigo-400/50 hover:text-white"
                  >
                    {copiedKey === copyId ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        复制台词
                      </>
                    )}
                  </button>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-white">{opt.strategyName}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                    {opt.strategicIntent}
                  </p>
                </div>

                {/* Simulated WeChat Bubbles */}
                <div className="space-y-2 rounded-xl border border-white/5 bg-[#12151e] p-3">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    替身嘴 · 拟真分条发送
                  </div>
                  {opt.messages.map((msg, mIdx) => (
                    <div
                      key={mIdx}
                      className="ml-auto w-fit max-w-[95%] rounded-2xl rounded-tr-sm bg-emerald-600/25 px-3 py-2 text-sm text-emerald-50 ring-1 ring-emerald-500/30"
                    >
                      {msg}
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-3 space-y-1 border-t border-white/10 pt-2.5 text-[11px] text-zinc-500">
                <div>语感校验：{opt.toneNotes}</div>
                <div>避坑核对：{opt.pitfallCheck}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SandboxResultView({
  output,
  copiedKey,
  onCopy,
}: {
  output: SandboxSimulationOutput;
  copiedKey: string | null;
  onCopy: (key: string, msgs: string[]) => void;
}) {
  const riskBadge =
    output.draftDiagnosis.overallRisk === "low"
      ? "bg-emerald-500/20 text-emerald-300"
      : output.draftDiagnosis.overallRisk === "medium"
        ? "bg-amber-500/20 text-amber-300"
        : "bg-rose-500/20 text-rose-300";

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-[#0b0d12] p-4">
        <div className="flex items-center gap-2">
          <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${riskBadge}`}>
            风险评级：{output.draftDiagnosis.overallRisk.toUpperCase()}
          </span>
          <span className="text-xs text-zinc-300">OOC 体检：{output.draftDiagnosis.oocCheck}</span>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="text-xs">
            <div className="flex items-center gap-1 font-medium text-emerald-400">
              <ThumbsUp className="h-3.5 w-3.5" /> 亮点
            </div>
            <ul className="mt-1 space-y-1 text-zinc-300">
              {output.draftDiagnosis.strengths.map((s, i) => (
                <li key={i}>• {s}</li>
              ))}
            </ul>
          </div>
          <div className="text-xs">
            <div className="flex items-center gap-1 font-medium text-rose-400">
              <ThumbsDown className="h-3.5 w-3.5" /> 隐患
            </div>
            <ul className="mt-1 space-y-1 text-zinc-300">
              {output.draftDiagnosis.risks.map((r, i) => (
                <li key={i}>• {r}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {output.branches.map((b, idx) => (
          <div
            key={idx}
            className="space-y-3 rounded-2xl border border-white/10 bg-[#0b0d12]/80 p-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">{b.moodLabel}</span>
              <span className="rounded bg-white/10 px-2 py-0.5 text-[11px] text-zinc-300">
                概率 {b.probability}
              </span>
            </div>
            <div className="space-y-1.5 rounded-xl bg-[#12151e] p-3">
              <div className="text-[10px] text-zinc-500">对方可能回复</div>
              {b.likelyReplies.map((r, i) => (
                <div
                  key={i}
                  className="w-fit rounded-2xl rounded-tl-sm bg-white/10 px-3 py-1.5 text-sm text-zinc-100"
                >
                  {r}
                </div>
              ))}
            </div>
            <div className="text-zinc-300">
              <span className="text-zinc-500">对方 OS：</span>
              {b.innerThought}
            </div>
            <div className="text-amber-300/90">
              <span className="text-zinc-500">风险提醒：</span>
              {b.riskWarning}
            </div>
            <div className="text-emerald-300/90">
              <span className="text-zinc-500">接招建议：</span>
              {b.followUpTip}
            </div>
          </div>
        ))}
      </div>

      {output.saferRewrite && output.saferRewrite.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] p-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-300">推荐的更稳妥改写版</div>
            <div className="flex flex-wrap gap-2">
              {output.saferRewrite.map((line, i) => (
                <span
                  key={i}
                  className="rounded-lg bg-emerald-500/20 px-3 py-1 text-sm text-emerald-50"
                >
                  {line}
                </span>
              ))}
            </div>
          </div>
          <button
            onClick={() => onCopy("safer", output.saferRewrite!)}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 px-3 py-1.5 text-xs text-emerald-200 hover:bg-emerald-500/20"
          >
            {copiedKey === "safer" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            复制改写版
          </button>
        </div>
      )}
    </div>
  );
}

function PostmortemResultView({ output }: { output: PostmortemSimulationOutput }) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-[#0b0d12] p-4 text-sm">
        <div className="font-semibold text-white">核心总评：{output.overallVerdict}</div>
        <div className="mt-1.5 text-xs text-zinc-400">情绪走势：{output.moodTrajectory}</div>
      </div>

      <div className="space-y-3">
        {output.turningPoints.map((tp, idx) => {
          const tagColor =
            tp.impact === "positive"
              ? "bg-emerald-500/20 text-emerald-300"
              : tp.impact === "negative"
                ? "bg-rose-500/20 text-rose-300"
                : "bg-amber-500/20 text-amber-300";
          return (
            <div
              key={idx}
              className="space-y-2 rounded-xl border border-white/10 bg-[#0b0d12]/80 p-4 text-xs"
            >
              <div className="flex items-center gap-2">
                <span className={`rounded px-2 py-0.5 font-medium ${tagColor}`}>
                  {tp.impact === "positive"
                    ? "加分节点"
                    : tp.impact === "negative"
                      ? "失分拐点"
                      : "错失窗口"}
                </span>
                <span className="text-zinc-400">
                  {tp.speaker === "self" ? "我方发言" : "对方发言"}
                </span>
              </div>
              <blockquote className="border-l-2 border-indigo-500/60 pl-3 text-sm text-zinc-100">
                “{tp.quote}”
              </blockquote>
              <p className="text-zinc-300">{tp.analysis}</p>
              {tp.betterAlternative && tp.betterAlternative.length > 0 && (
                <div className="rounded-lg bg-emerald-500/10 p-2.5 text-emerald-200">
                  重来一次的更优回法：{tp.betterAlternative.join(" / ")}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-[#0b0d12] p-4 text-xs">
          <div className="font-semibold text-indigo-300">值得沉淀的复盘结论</div>
          <ul className="mt-2 space-y-1 text-zinc-300">
            {output.extractedTakeaways.map((t, i) => (
              <li key={i}>• {t}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#0b0d12] p-4 text-xs">
          <div className="font-semibold text-emerald-300">下一步修复/破冰建议</div>
          <p className="mt-2 leading-relaxed text-zinc-300">{output.nextStepAdvice}</p>
        </div>
      </div>
    </div>
  );
}
