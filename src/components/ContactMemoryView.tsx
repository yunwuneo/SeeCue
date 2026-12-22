"use client";

import { useState } from "react";
import {
  Upload,
  ArrowLeftRight,
  CheckCircle2,
  BookOpen,
  ShieldAlert,
  Sparkles,
  Trash2,
  Loader2,
  MessageSquareText,
} from "lucide-react";
import { extractImagesFromClipboard } from "@/lib/image-paste";
import { ImageDropStrip } from "./ImageDropStrip";
import type {
  ChatSessionRecord,
  ContactRecord,
  EpisodicLessonRecord,
  MemoryFactRecord,
} from "@/types/domain";

interface ContactMemoryViewProps {
  contact: ContactRecord;
  sessions: ChatSessionRecord[];
  facts: MemoryFactRecord[];
  lessons: EpisodicLessonRecord[];
  visionConfigured: boolean;
  deepseekConfigured?: boolean;
  onRefresh: () => Promise<void>;
}

interface ParsedDraftMessage {
  sender: "self" | "target" | "system";
  msgType: "text" | "sticker" | "image_desc" | "quote";
  content: string;
  quotedContent?: string | null;
  sentAtLabel?: string | null;
}

export function ContactMemoryView({
  contact,
  sessions,
  facts,
  lessons,
  visionConfigured,
  deepseekConfigured,
  onRefresh,
}: ContactMemoryViewProps) {
  const [rawText, setRawText] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [runExtraction, setRunExtraction] = useState(true);
  const [error, setError] = useState("");
  const [successBanner, setSuccessBanner] = useState("");

  // 3-second review preview state
  const [draftTitle, setDraftTitle] = useState("");
  const [draftSource, setDraftSource] = useState<"screenshot" | "text_paste">("text_paste");
  const [draftMessages, setDraftMessages] = useState<ParsedDraftMessage[]>([]);

  const negativeLessons = lessons.filter((l) => l.polarity === "negative");
  const positiveLessons = lessons.filter((l) => l.polarity === "positive");

  const handleParse = async () => {
    if (!rawText.trim() && images.length === 0) return;
    setParsing(true);
    setError("");
    setSuccessBanner("");
    try {
      const res = await fetch("/api/ingest/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: contact.id,
          rawText: rawText.trim() || undefined,
          imageDataUrls: images.length > 0 ? images : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "解析失败");
      setDraftTitle(data.inferredTitle || "新聊天归档");
      setDraftSource(data.source || "text_paste");
      setDraftMessages(data.messages || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "解析失败");
    } finally {
      setParsing(false);
    }
  };

  const handleSwapAllSpeakers = () => {
    setDraftMessages((prev) =>
      prev.map((m) => ({
        ...m,
        sender: m.sender === "self" ? "target" : m.sender === "target" ? "self" : "system",
      }))
    );
  };

  const handleToggleOneSpeaker = (index: number) => {
    setDraftMessages((prev) =>
      prev.map((m, i) =>
        i === index
          ? { ...m, sender: m.sender === "self" ? "target" : "self" }
          : m
      )
    );
  };

  const handleCommit = async () => {
    if (draftMessages.length === 0) return;
    setCommitting(true);
    setError("");
    try {
      const res = await fetch("/api/ingest/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: contact.id,
          source: draftSource,
          title: draftTitle,
          messages: draftMessages,
          runExtraction,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "归档失败");

      if (data.extraction) {
        setSuccessBanner(
          `已归档 ${data.messagesCount} 条对话，并自动沉淀：${data.extraction.facts.length} 条事实记忆、${data.extraction.lessons.length} 条实战复盘规则、${data.extraction.proposals.length} 条画像校准提案（可去“对方画像”页确认）。`
        );
      } else if (data.extractionError) {
        setSuccessBanner(`对话已安全归档，但自动记忆抽取失败：${data.extractionError}`);
      } else {
        setSuccessBanner(`已安全归档 ${data.messagesCount} 条对话。`);
      }

      setDraftMessages([]);
      setDraftTitle("");
      setRawText("");
      setImages([]);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "归档失败");
    } finally {
      setCommitting(false);
    }
  };

  const handleDeleteMemory = async (type: "fact" | "lesson", itemId: string) => {
    await fetch(
      `/api/contacts/${contact.id}/memory?type=${type}&itemId=${encodeURIComponent(itemId)}`,
      { method: "DELETE" }
    );
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      {/* Chat Ingest & 3-Sec Review Card */}
      <div className="space-y-4 rounded-2xl border border-white/10 bg-[#12151e] p-5">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Upload className="h-4 w-4 text-indigo-400" />
            模块四 · 导入真实聊天记录 & 触发记忆闭环
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            粘贴一段刚聊完的记录（或 Cmd+V 贴连续微信截图）→ 3 秒确认左右角色 → 自动完成「事实记忆 + 正负反馈归因 + 画像对账提案」三联沉淀。
          </p>
        </div>

        {draftMessages.length === 0 ? (
          <>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              onPaste={async (e) => {
                const pasted = await extractImagesFromClipboard(e);
                if (pasted.length > 0) {
                  e.preventDefault();
                  setImages((prev) => [...prev, ...pasted].slice(0, 6));
                }
              }}
              placeholder={`粘贴聊天记录示例：\n${contact.nickname}: 今天加班到九点，好想吃寿喜锅\n我: 辛苦打工人\n我: 你家附近那家寿喜锅周末排队吗\n${contact.nickname}: 哈哈超级排队！不过我周六下午有空可以早点去`}
              className="w-full rounded-xl border border-white/10 bg-[#0b0d12] px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-400/50 focus:outline-none"
            />
            <ImageDropStrip
              images={images}
              onChange={setImages}
              visionConfigured={visionConfigured}
              deepseekConfigured={deepseekConfigured}
              maxImages={6}
            />
            <div className="flex justify-end">
              <button
                onClick={handleParse}
                disabled={parsing || (!rawText.trim() && images.length === 0)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-40"
              >
                {parsing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {parsing ? "AI 结构化解析中..." : "第一步：解析对话并预览"}
              </button>
            </div>
          </>
        ) : (
          /* Step 2: 3-Second Quick Review */
          <div className="space-y-3 rounded-xl border border-indigo-500/30 bg-[#0b0d12] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="rounded-lg border border-white/10 bg-[#12151e] px-3 py-1.5 text-sm font-medium text-white focus:border-indigo-400/50 focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={handleSwapAllSpeakers}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  一键互换双方角色
                </button>
                <button
                  onClick={() => setDraftMessages([])}
                  className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
                >
                  取消重来
                </button>
              </div>
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl bg-[#12151e] p-3">
              {draftMessages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex items-center gap-2 ${
                    m.sender === "self" ? "justify-end" : "justify-start"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleOneSpeaker(idx)}
                    title="点击切换该条消息说话人"
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-left text-xs transition ${
                      m.sender === "self"
                        ? "rounded-tr-sm bg-emerald-600/25 text-emerald-50 ring-1 ring-emerald-500/30"
                        : m.sender === "target"
                          ? "rounded-tl-sm bg-white/10 text-zinc-100"
                          : "mx-auto bg-white/5 text-zinc-400"
                    }`}
                  >
                    <div className="mb-0.5 text-[10px] opacity-60">
                      {m.sender === "self" ? "我（右侧）" : m.sender === "target" ? `${contact.nickname}（左侧）` : "系统"}
                    </div>
                    {m.content}
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={runExtraction}
                  onChange={(e) => setRunExtraction(e.target.checked)}
                  className="rounded border-white/20 bg-black"
                />
                归档后立即执行 DeepSeek 三联记忆抽取（事实 / 实战复盘 / 画像修正提案）
              </label>
              <button
                onClick={handleCommit}
                disabled={committing}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                {committing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {committing ? "落库与记忆抽取中..." : "第二步：确认无误，归档沉淀"}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}
        {successBanner && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            {successBanner}
          </div>
        )}
      </div>

      {/* Playbook (Episodic Memory: Positive vs Negative) */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-rose-500/20 bg-[#12151e] p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-rose-300">
            <ShieldAlert className="h-4 w-4" />
            红灯避雷库 · 踩雷复盘（{negativeLessons.length}）
          </h3>
          {negativeLessons.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
              暂无踩雷记录。每次导入真实聊天后，AI 会自动归因导致对方变冷的雷区并高优注入参谋脑。
            </div>
          ) : (
            <div className="space-y-2.5">
              {negativeLessons.map((l) => (
                <div
                  key={l.id}
                  className="space-y-1.5 rounded-xl border border-rose-500/20 bg-[#0b0d12]/80 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                      {l.scenarioTag} · 避坑
                    </span>
                    <button
                      onClick={() => handleDeleteMemory("lesson", l.id)}
                      className="text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="font-medium text-rose-100">{l.actionableRule}</div>
                  <div className="text-[11px] text-zinc-400">
                    触发：{l.triggerAction} → 反应：{l.targetReaction}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-emerald-500/20 bg-[#12151e] p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
            <Sparkles className="h-4 w-4" />
            绿灯策略库 · 有效实战经验（{positiveLessons.length}）
          </h3>
          {positiveLessons.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
              暂无有效策略沉淀。导入顺畅的聊天后，AI 会提炼让对方积极展开的话题与节奏。
            </div>
          ) : (
            <div className="space-y-2.5">
              {positiveLessons.map((l) => (
                <div
                  key={l.id}
                  className="space-y-1.5 rounded-xl border border-emerald-500/20 bg-[#0b0d12]/80 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      {l.scenarioTag} · 有效
                    </span>
                    <button
                      onClick={() => handleDeleteMemory("lesson", l.id)}
                      className="text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="font-medium text-emerald-100">{l.actionableRule}</div>
                  <div className="text-[11px] text-zinc-400">
                    触发：{l.triggerAction} → 反应：{l.targetReaction}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Facts & Archived Sessions */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-white/10 bg-[#12151e] p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <BookOpen className="h-4 w-4 text-indigo-400" />
            客观事实记忆库（{facts.length}）
          </h3>
          {facts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
              暂无事实记忆。
            </div>
          ) : (
            <div className="space-y-2">
              {facts.map((f) => (
                <div
                  key={f.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-white/5 bg-[#0b0d12]/70 px-3 py-2.5 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-300">
                        {f.category}
                      </span>
                      <span className="text-[10px] text-amber-400">
                        {"★".repeat(f.importance)}
                      </span>
                    </div>
                    <p className="text-zinc-200">{f.factText}</p>
                  </div>
                  <button
                    onClick={() => handleDeleteMemory("fact", f.id)}
                    className="text-zinc-600 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-white/10 bg-[#12151e] p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageSquareText className="h-4 w-4 text-zinc-400" />
            已归档聊天会话（{sessions.length}）
          </h3>
          {sessions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
              暂无归档会话。
            </div>
          ) : (
            <div className="space-y-2">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="space-y-1 rounded-xl border border-white/5 bg-[#0b0d12]/70 p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-white">{s.title || "未命名对话"}</span>
                    <span className="text-[10px] text-zinc-500">{s.messageCount || 0} 条</span>
                  </div>
                  {s.summary && <p className="text-zinc-300">{s.summary}</p>}
                  {s.moodArc && <p className="text-[11px] text-indigo-300/80">走势：{s.moodArc}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
