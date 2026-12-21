"use client";

import { useEffect, useState } from "react";
import {
  Sparkles,
  Save,
  Plus,
  Trash2,
  ShieldBan,
  MessageSquareQuote,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import type { SelfProfileRecord, StyleSampleRecord } from "@/types/domain";

const SCENARIO_OPTIONS = ["破冰", "调侃", "拉扯", "拒绝", "日常", "职场"];

export function SelfProfileView() {
  const [profile, setProfile] = useState<SelfProfileRecord | null>(null);
  const [samples, setSamples] = useState<StyleSampleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedTip, setSavedTip] = useState("");
  const [error, setError] = useState("");

  // Distill helper state
  const [rawChats, setRawChats] = useState("");
  const [distilling, setDistilling] = useState(false);
  const [suggestedSamples, setSuggestedSamples] = useState<
    Array<{
      scenarioTag: string;
      contextPrompt: string;
      myActualReply: string;
      whyItWorks: string;
    }>
  >([]);

  // Editable text fields for arrays
  const [catchphrasesInput, setCatchphrasesInput] = useState("");
  const [antiPatternsInput, setAntiPatternsInput] = useState("");

  // New sample form
  const [newSample, setNewSample] = useState({
    scenarioTag: "调侃",
    contextPrompt: "",
    myActualReply: "",
    whyItWorks: "",
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/self-profile");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "加载失败");
      setProfile(data.profile);
      setSamples(data.samples || []);
      setCatchphrasesInput((data.profile.surfaceStyle.catchphrases || []).join("，"));
      setAntiPatternsInput((data.profile.antiPatterns || []).join("\n"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载自我档案失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveProfile = async () => {
    if (!profile) return;
    setSaving(true);
    setError("");
    setSavedTip("");
    try {
      const catchphrases = catchphrasesInput
        .split(/[,，、\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const antiPatterns = antiPatternsInput
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        ...profile,
        surfaceStyle: {
          ...profile.surfaceStyle,
          catchphrases,
        },
        antiPatterns,
      };
      const res = await fetch("/api/self-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "保存失败");
      setProfile(data.profile);
      setSavedTip("已保存到本地数据库");
      setTimeout(() => setSavedTip(""), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleDistill = async () => {
    if (!rawChats.trim() || !profile) return;
    setDistilling(true);
    setError("");
    try {
      const res = await fetch("/api/self-profile/distill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawChatText: rawChats }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "风格蒸馏失败");

      const d = data.distilled;
      setProfile({
        ...profile,
        surfaceStyle: d.surfaceStyle,
        corePersona: d.corePersona,
        antiPatterns: d.antiPatterns,
      });
      setCatchphrasesInput((d.surfaceStyle.catchphrases || []).join("，"));
      setAntiPatternsInput((d.antiPatterns || []).join("\n"));
      setSuggestedSamples(d.suggestedSamples || []);
      setSavedTip("已由 DeepSeek 蒸馏填充到下方表单，请微调后点“保存档案”");
    } catch (e) {
      setError(e instanceof Error ? e.message : "风格蒸馏失败");
    } finally {
      setDistilling(false);
    }
  };

  const handleAddSample = async (sampleInput = newSample) => {
    if (!sampleInput.contextPrompt.trim() || !sampleInput.myActualReply.trim()) return;
    setError("");
    try {
      const res = await fetch("/api/self-profile/samples", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sampleInput),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "新增失败");
      setSamples((prev) => [data.sample, ...prev]);
      if (sampleInput === newSample) {
        setNewSample({
          scenarioTag: "调侃",
          contextPrompt: "",
          myActualReply: "",
          whyItWorks: "",
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "新增切片失败");
    }
  };

  const handleDeleteSample = async (id: string) => {
    try {
      await fetch(`/api/self-profile/samples?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setSamples((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // ignore
    }
  };

  if (loading || !profile) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-zinc-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        加载自我表达体系...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            模块一 · 自我体系（Self-Profile）
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            锚定你的真实表达习惯与绝对油腻雷区，确保“替身嘴”生成的每条台词都不 OOC、不带 AI 味。
          </p>
        </div>
        <div className="flex items-center gap-3">
          {savedTip && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savedTip}
            </span>
          )}
          <button
            onClick={handleSaveProfile}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-400 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            保存档案
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* AI Distillation Box */}
      <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.06] p-5">
        <div className="flex items-center gap-2 text-sm font-medium text-indigo-200">
          <Sparkles className="h-4 w-4 text-indigo-400" />
          <span>从历史聊天记录一键蒸馏风格（可选）</span>
        </div>
        <p className="mt-1 text-xs text-zinc-400">
          粘贴几段你和朋友/暧昧对象的真实聊天记录（建议标出“我:”），DeepSeek 会自动提炼句长、口癖、幽默方式与高光切片填入下方。
        </p>
        <textarea
          value={rawChats}
          onChange={(e) => setRawChats(e.target.value)}
          rows={4}
          placeholder={`示例：\n朋友：周末干嘛去\n我：大概率在家当咸鱼\n我：除非有人请喝冰美式\n朋友：你可真好打发\n我：那叫情绪价值门槛低`}
          className="mt-3 w-full rounded-xl border border-white/10 bg-[#0b0d12]/80 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 focus:border-indigo-400/60 focus:outline-none"
        />
        <div className="mt-3 flex justify-end">
          <button
            onClick={handleDistill}
            disabled={distilling || rawChats.trim().length < 20}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-3.5 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/30 disabled:opacity-40"
          >
            {distilling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {distilling ? "DeepSeek 蒸馏中..." : "AI 蒸馏自我风格"}
          </button>
        </div>

        {suggestedSamples.length > 0 && (
          <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
            <div className="text-xs font-medium text-indigo-300">
              AI 从文本中挑出的高光 Few-shot 候选（点击即可加入下方语料库）：
            </div>
            {suggestedSamples.map((s, idx) => (
              <div
                key={idx}
                className="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-[#12151e] p-3 text-xs"
              >
                <div className="space-y-1">
                  <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[11px] text-indigo-300">
                    {s.scenarioTag}
                  </span>
                  <div className="text-zinc-400">对方/背景：{s.contextPrompt}</div>
                  <div className="text-zinc-100">我：{s.myActualReply}</div>
                  <div className="text-zinc-500">要点：{s.whyItWorks}</div>
                </div>
                <button
                  onClick={async () => {
                    await handleAddSample(s);
                    setSuggestedSamples((prev) => prev.filter((_, i) => i !== idx));
                  }}
                  className="shrink-0 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/30"
                >
                  + 收入语料库
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Structured Persona Editor */}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
          <h2 className="text-sm font-semibold text-white">表层语言习惯（Surface Style）</h2>

          <div>
            <label className="text-xs text-zinc-400">句长偏好</label>
            <input
              value={profile.surfaceStyle.sentenceLength}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  surfaceStyle: { ...profile.surfaceStyle, sentenceLength: e.target.value },
                })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">分条发送习惯（极其影响拟真度）</label>
            <input
              value={profile.surfaceStyle.chunkingHabit}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  surfaceStyle: { ...profile.surfaceStyle, chunkingHabit: e.target.value },
                })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">标点与换行习惯</label>
            <input
              value={profile.surfaceStyle.punctuationHabit}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  surfaceStyle: { ...profile.surfaceStyle, punctuationHabit: e.target.value },
                })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">常用口癖 / 语气词（逗号分隔）</label>
            <input
              value={catchphrasesInput}
              onChange={(e) => setCatchphrasesInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">表情包 / Emoji 倾向</label>
            <input
              value={profile.surfaceStyle.emojiHabit}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  surfaceStyle: { ...profile.surfaceStyle, emojiHabit: e.target.value },
                })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
          <h2 className="text-sm font-semibold text-white">底色特征 & 油腻雷区（Core & Anti-Patterns）</h2>

          <div>
            <label className="text-xs text-zinc-400">幽默类型</label>
            <input
              value={profile.corePersona.humorStyle}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  corePersona: { ...profile.corePersona, humorStyle: e.target.value },
                })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">表达边界</label>
            <input
              value={profile.corePersona.expressionBoundary}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  corePersona: { ...profile.corePersona, expressionBoundary: e.target.value },
                })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400">整体社交气质</label>
            <input
              value={profile.corePersona.socialVibe}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  corePersona: { ...profile.corePersona, socialVibe: e.target.value },
                })
              }
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-rose-300">
              <ShieldBan className="h-3.5 w-3.5" />
              绝对禁止 / 油腻雷区（每行一条，强制注入替身嘴约束）
            </label>
            <textarea
              rows={5}
              value={antiPatternsInput}
              onChange={(e) => setAntiPatternsInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-rose-500/20 bg-[#0b0d12] px-3 py-2 text-sm text-zinc-100 focus:border-rose-400/50 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Few-Shot Style Samples */}
      <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
        <div className="flex items-center gap-2">
          <MessageSquareQuote className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">
            高光历史对话切片（Few-Shot 语感锚点，当前 {samples.length} 条）
          </h2>
        </div>

        <div className="grid gap-3 rounded-xl border border-white/10 bg-[#0b0d12] p-4 md:grid-cols-12">
          <div className="md:col-span-2">
            <label className="text-[11px] text-zinc-400">场景标签</label>
            <select
              value={newSample.scenarioTag}
              onChange={(e) => setNewSample({ ...newSample, scenarioTag: e.target.value })}
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#12151e] px-2.5 py-2 text-xs text-zinc-100"
            >
              {SCENARIO_OPTIONS.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="text-[11px] text-zinc-400">对方说了什么 / 情境</label>
            <input
              value={newSample.contextPrompt}
              onChange={(e) => setNewSample({ ...newSample, contextPrompt: e.target.value })}
              placeholder="例如：对方说“你看起来挺高冷的”"
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#12151e] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="md:col-span-4">
            <label className="text-[11px] text-zinc-400">我当时真实发的话</label>
            <input
              value={newSample.myActualReply}
              onChange={(e) => setNewSample({ ...newSample, myActualReply: e.target.value })}
              placeholder="例如：主要是怕一开口就暴露抽象本质"
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#12151e] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              onClick={() => handleAddSample(newSample)}
              disabled={!newSample.contextPrompt.trim() || !newSample.myActualReply.trim()}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              添加切片
            </button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {samples.length === 0 ? (
            <div className="col-span-2 rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
              还没有添加真实对话切片。录入 5~10 条你最满意的日常回复后，AI 的拟真度会有质的飞跃。
            </div>
          ) : (
            samples.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0b0d12]/70 p-3.5 text-xs"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                      {s.scenarioTag}
                    </span>
                    <button
                      onClick={() => handleDeleteSample(s.id)}
                      className="text-zinc-500 hover:text-rose-400"
                      title="删除切片"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="text-zinc-400">对方：{s.contextPrompt}</div>
                  <div className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-zinc-100">
                    我：{s.myActualReply}
                  </div>
                  {s.whyItWorks && <div className="text-[11px] text-zinc-500">{s.whyItWorks}</div>}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
