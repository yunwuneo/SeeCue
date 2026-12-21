"use client";

import { useState } from "react";
import {
  Sparkles,
  ShieldCheck,
  HelpCircle,
  GitCompare,
  Check,
  X,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { extractImagesFromClipboard } from "@/lib/image-paste";
import { ImageDropStrip } from "./ImageDropStrip";
import {
  TRAIT_CATEGORIES,
  type ContactRecord,
  type ContactTraitRecord,
  type ProfileChangeProposalRecord,
  type TraitCategory,
} from "@/types/domain";

interface ContactProfileViewProps {
  contact: ContactRecord;
  traits: ContactTraitRecord[];
  proposals: ProfileChangeProposalRecord[];
  visionConfigured: boolean;
  onRefresh: () => Promise<void>;
}

export function ContactProfileView({
  contact,
  traits,
  proposals,
  visionConfigured,
  onRefresh,
}: ContactProfileViewProps) {
  const [coldText, setColdText] = useState("");
  const [coldImages, setColdImages] = useState<string[]>([]);
  const [coldRunning, setColdRunning] = useState(false);
  const [coldResult, setColdResult] = useState<{
    personaCautionNote: string;
    suggestedIcebreakers: Array<{ angle: string; openerIdea: string; whyLowRisk: string }>;
  } | null>(null);
  const [error, setError] = useState("");

  // Manual trait form
  const [manualTrait, setManualTrait] = useState({
    category: "interest" as TraitCategory,
    traitKey: "",
    traitValue: "",
  });

  const verifiedTraits = traits.filter((t) => t.status === "verified");
  const hypothesisTraits = traits.filter((t) => t.status === "hypothesis");
  const contradictedTraits = traits.filter((t) => t.status === "contradicted");

  const handleColdStart = async () => {
    if (!coldText.trim() && coldImages.length === 0) return;
    setColdRunning(true);
    setError("");
    try {
      const res = await fetch(`/api/contacts/${contact.id}/cold-start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: coldText.trim() || undefined,
          imageDataUrls: coldImages.length > 0 ? coldImages : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "冷启动提取失败");
      setColdResult({
        personaCautionNote: data.personaCautionNote,
        suggestedIcebreakers: data.suggestedIcebreakers || [],
      });
      setColdText("");
      setColdImages([]);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "冷启动提取失败");
    } finally {
      setColdRunning(false);
    }
  };

  const handleResolveProposal = async (
    proposalId: string,
    decision: "accepted" | "rejected"
  ) => {
    try {
      await fetch(`/api/contacts/${contact.id}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposalId, decision }),
      });
      await onRefresh();
    } catch {
      // ignore
    }
  };

  const handleTraitStatus = async (
    traitId: string,
    status: "verified" | "contradicted",
    confidence: "medium" | "high" = "medium"
  ) => {
    await fetch(`/api/contacts/${contact.id}/traits`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ traitId, status, confidence }),
    });
    await onRefresh();
  };

  const handleDeleteTrait = async (traitId: string) => {
    await fetch(`/api/contacts/${contact.id}/traits?traitId=${encodeURIComponent(traitId)}`, {
      method: "DELETE",
    });
    await onRefresh();
  };

  const handleAddManualTrait = async () => {
    if (!manualTrait.traitKey.trim() || !manualTrait.traitValue.trim()) return;
    await fetch(`/api/contacts/${contact.id}/traits`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...manualTrait,
        sourceType: "user_manual",
        confidence: "high",
        status: "verified",
      }),
    });
    setManualTrait({ category: "interest", traitKey: "", traitValue: "" });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      {/* Pending Diff Proposals (Human-in-the-loop) */}
      {proposals.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <GitCompare className="h-4 w-4 text-amber-400" />
            待确认画像修正提案（{proposals.length} 条来自真实聊天的动态校准）
          </div>
          <div className="space-y-2.5">
            {proposals.map((p) => {
              const targetTrait = traits.find((t) => t.id === p.targetTraitId);
              const actionBadge =
                p.action === "override"
                  ? "推翻冷启动假设"
                  : p.action === "verify"
                    ? "印证升级为实证"
                    : p.action === "contradict"
                      ? "证伪旧特征"
                      : "新增真实特征";
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-white/10 bg-[#12151e] p-4 text-xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 font-medium text-amber-300">
                        {actionBadge}
                      </span>
                      <span className="font-semibold text-white">
                        {p.proposedPayload.traitKey}
                      </span>
                    </div>
                    {targetTrait && (
                      <div className="text-zinc-500 line-through">
                        旧假设：{targetTrait.traitValue}
                      </div>
                    )}
                    <div className="text-emerald-200">
                      新描述：{p.proposedPayload.traitValue}
                    </div>
                    <div className="text-zinc-400">归因依据：{p.reasoning}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      onClick={() => handleResolveProposal(p.id, "accepted")}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500"
                    >
                      <Check className="h-3.5 w-3.5" />
                      采纳更新
                    </button>
                    <button
                      onClick={() => handleResolveProposal(p.id, "rejected")}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-zinc-400 hover:text-zinc-200"
                    >
                      <X className="h-3.5 w-3.5" />
                      忽略
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Cold-Start Intake Card */}
      <div className="space-y-3 rounded-2xl border border-white/10 bg-[#12151e] p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-amber-400" />
              模块二 · 社交媒体冷启动建档
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              粘贴对方的朋友圈文案、抖音/微博/小红书简介或直接 Cmd+V 贴截图。提取条目将自动标记为「低置信度 / 待验证假设」。
            </p>
          </div>
        </div>

        <textarea
          rows={3}
          value={coldText}
          onChange={(e) => setColdText(e.target.value)}
          onPaste={async (e) => {
            const pasted = await extractImagesFromClipboard(e);
            if (pasted.length > 0) {
              e.preventDefault();
              setColdImages((prev) => [...prev, ...pasted].slice(0, 6));
            }
          }}
          placeholder="例如：朋友圈最近发了三次胶片摄影、一次手冲咖啡店打卡，个性签名是“间歇性社恐”，常点赞独立音乐和猫猫视频..."
          className="w-full rounded-xl border border-white/10 bg-[#0b0d12] px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-400/50 focus:outline-none"
        />

        <ImageDropStrip
          images={coldImages}
          onChange={setColdImages}
          visionConfigured={visionConfigured}
          maxImages={6}
        />

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="flex justify-end">
          <button
            onClick={handleColdStart}
            disabled={coldRunning || (!coldText.trim() && coldImages.length === 0)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-4 py-2 text-xs font-medium text-amber-200 ring-1 ring-amber-400/40 transition hover:bg-amber-500/30 disabled:opacity-40"
          >
            {coldRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {coldRunning ? "分析展示面中..." : "提取冷启动假设与破冰切入点"}
          </button>
        </div>

        {coldResult && (
          <div className="space-y-3 border-t border-white/10 pt-4 text-xs">
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <div className="font-semibold">精装人设偏差提醒</div>
                <p className="mt-0.5 text-amber-100/90">{coldResult.personaCautionNote}</p>
              </div>
            </div>
            <div className="grid gap-2.5 md:grid-cols-3">
              {coldResult.suggestedIcebreakers.map((ib, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-white/10 bg-[#0b0d12] p-3 space-y-1"
                >
                  <div className="font-semibold text-indigo-300">破冰角度：{ib.angle}</div>
                  <div className="text-zinc-100">{ib.openerIdea}</div>
                  <div className="text-[11px] text-zinc-500">低风险原因：{ib.whyLowRisk}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Layered Traits Display: Verified vs Low-Confidence Hypothesis */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Verified Column */}
        <div className="space-y-3 rounded-2xl border border-emerald-500/20 bg-[#12151e] p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              已验证实证画像（{verifiedTraits.length}）
            </h3>
            <span className="text-[11px] text-zinc-500">来自真实聊天或手动确认</span>
          </div>

          {verifiedTraits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
              暂无已验证特征。导入真实聊天或点击右侧假设的「确认实证」即可沉淀。
            </div>
          ) : (
            <div className="space-y-2.5">
              {verifiedTraits.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-emerald-500/20 bg-[#0b0d12]/80 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        {TRAIT_CATEGORIES.find((c) => c.value === t.category)?.label || t.category}
                      </span>
                      <span className="font-semibold text-white">{t.traitKey}</span>
                      {t.supersedesTraitId && (
                        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-300">
                          已覆写冷启动
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => handleDeleteTrait(t.id)}
                      className="text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-zinc-200">{t.traitValue}</p>
                </div>
              ))}
            </div>
          )}

          {/* Quick Manual Add */}
          <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
            <div className="text-[11px] font-medium text-zinc-400">手动补充实证画像</div>
            <div className="grid grid-cols-12 gap-2">
              <select
                value={manualTrait.category}
                onChange={(e) =>
                  setManualTrait({ ...manualTrait, category: e.target.value as TraitCategory })
                }
                className="col-span-4 rounded-lg border border-white/10 bg-[#0b0d12] px-2 py-1.5 text-xs text-zinc-200"
              >
                {TRAIT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                value={manualTrait.traitKey}
                onChange={(e) => setManualTrait({ ...manualTrait, traitKey: e.target.value })}
                placeholder="维度名"
                className="col-span-8 rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200"
              />
              <input
                value={manualTrait.traitValue}
                onChange={(e) => setManualTrait({ ...manualTrait, traitValue: e.target.value })}
                placeholder="具体特征描述..."
                className="col-span-9 rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200"
              />
              <button
                onClick={handleAddManualTrait}
                disabled={!manualTrait.traitKey.trim() || !manualTrait.traitValue.trim()}
                className="col-span-3 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> 添加
              </button>
            </div>
          </div>
        </div>

        {/* Low-Confidence Hypothesis Column */}
        <div className="space-y-3 rounded-2xl border border-amber-500/20 bg-[#12151e] p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-300">
              <HelpCircle className="h-4 w-4" />
              冷启动待验证假设（{hypothesisTraits.length}）
            </h3>
            <span className="text-[11px] text-amber-400/70">低置信度 · 仅作破冰试探</span>
          </div>

          {hypothesisTraits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-zinc-500">
              暂无待验证假设。可通过上方“冷启动建档”快速分析对方社媒主页。
            </div>
          ) : (
            <div className="space-y-2.5">
              {hypothesisTraits.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-amber-500/20 bg-[#0b0d12]/80 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                        {TRAIT_CATEGORIES.find((c) => c.value === t.category)?.label || t.category}
                      </span>
                      <span className="font-semibold text-white">{t.traitKey}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleTraitStatus(t.id, "verified", "medium")}
                        className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/30"
                        title="在真实聊天中已确认属实"
                      >
                        确认实证
                      </button>
                      <button
                        onClick={() => handleTraitStatus(t.id, "contradicted")}
                        className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/30"
                        title="与真人反差较大，标为证伪"
                      >
                        证伪
                      </button>
                      <button
                        onClick={() => handleDeleteTrait(t.id)}
                        className="text-zinc-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-zinc-300">{t.traitValue}</p>
                </div>
              ))}
            </div>
          )}

          {contradictedTraits.length > 0 && (
            <div className="border-t border-white/10 pt-3">
              <div className="mb-2 text-[11px] text-zinc-500">
                已被真实互动推翻的旧印象（{contradictedTraits.length}）
              </div>
              <div className="space-y-1.5">
                {contradictedTraits.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-lg bg-white/[0.02] px-3 py-1.5 text-[11px] text-zinc-500 line-through"
                  >
                    <span>
                      {t.traitKey}：{t.traitValue}
                    </span>
                    <button
                      onClick={() => handleDeleteTrait(t.id)}
                      className="text-zinc-600 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
