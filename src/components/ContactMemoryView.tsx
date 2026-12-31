"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Trash2, Upload, X } from "lucide-react";
import { apiFetch, isMobileLocalRuntime } from "@/lib/api-client";
import { NAVIGATE_EVENT } from "@/lib/app-nav";
import { extractImagesFromClipboard } from "@/lib/image-paste";
import { OPEN_SETTINGS_EVENT } from "@/lib/settings-nav";
import { ImageDropStrip } from "./ImageDropStrip";
import {
  ActionMenu,
  Button,
  Drawer,
  IconButton,
  SegmentedControl,
} from "./ui";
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
  isVisible?: boolean;
  onRefresh: () => Promise<void>;
  onOpenProposals?: () => void;
  openChatImportSignal?: number;
}

interface ParsedDraftMessage {
  sender: "self" | "target" | "system";
  msgType: "text" | "sticker" | "image_desc" | "quote";
  content: string;
  quotedContent?: string | null;
  sentAtLabel?: string | null;
}

type MemoryTab = "lessons" | "facts" | "sessions";
type LessonFilter = "all" | "negative" | "positive";

const FACT_CATEGORY_LABELS: Record<MemoryFactRecord["category"], string> = {
  preference: "喜好",
  event: "经历",
  schedule: "日程",
  person: "身边的人",
  taboo: "忌讳",
};

const SESSION_SOURCE_LABELS: Record<ChatSessionRecord["source"], string> = {
  screenshot: "截图",
  text_paste: "粘贴文本",
  csv: "表格文件",
};

function formatShortDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  if (d.getFullYear() !== now.getFullYear()) {
    return `${d.getFullYear()}/${mm}/${dd}`;
  }
  return `${mm}/${dd}`;
}

export function ContactMemoryView({
  contact,
  sessions,
  facts,
  lessons,
  visionConfigured,
  deepseekConfigured,
  isVisible = true,
  onRefresh,
  onOpenProposals,
  openChatImportSignal,
}: ContactMemoryViewProps) {
  const [activeTab, setActiveTab] = useState<MemoryTab>("lessons");
  const [lessonFilter, setLessonFilter] = useState<LessonFilter>("all");
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    setIsMobile(
      isMobileLocalRuntime() ||
        (typeof window !== "undefined" &&
          window.matchMedia("(pointer: coarse)").matches)
    );
  }, []);

  // Detail drawers (store IDs so data stays fresh across refreshes)
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [selectedFactId, setSelectedFactId] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  // Import chat drawer state
  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const prevChatImportSignalRef = useRef(openChatImportSignal ?? 0);

  // Open import chat drawer when signal increments
  useEffect(() => {
    const next = openChatImportSignal ?? 0;
    if (next > 0 && next !== prevChatImportSignalRef.current) {
      setActiveTab("sessions");
      setError("");
      setImportDrawerOpen(true);
    }
    prevChatImportSignalRef.current = next;
  }, [openChatImportSignal]);

  const closeAllOverlays = useCallback(() => {
    setImportDrawerOpen(false);
    setSelectedLessonId(null);
    setSelectedFactId(null);
    setSelectedSessionId(null);
  }, []);

  useEffect(() => {
    if (!isVisible) {
      closeAllOverlays();
    }
  }, [isVisible, closeAllOverlays]);

  useEffect(() => {
    const handleClose = () => closeAllOverlays();
    window.addEventListener(OPEN_SETTINGS_EVENT, handleClose);
    window.addEventListener(NAVIGATE_EVENT, handleClose);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, handleClose);
      window.removeEventListener(NAVIGATE_EVENT, handleClose);
    };
  }, [closeAllOverlays]);
  const [rawText, setRawText] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [runExtraction, setRunExtraction] = useState(true);
  const [error, setError] = useState("");

  // Step 2 review draft state
  const [draftTitle, setDraftTitle] = useState("");
  const [draftSource, setDraftSource] = useState<"screenshot" | "text_paste">(
    "text_paste"
  );
  const [draftMessages, setDraftMessages] = useState<ParsedDraftMessage[]>([]);

  // Dismissible archive notice line
  const [archiveNotice, setArchiveNotice] = useState<{
    summary: string;
    proposalsCount: number;
  } | null>(null);

  const negativeLessons = useMemo(
    () => lessons.filter((l) => l.polarity === "negative"),
    [lessons]
  );
  const positiveLessons = useMemo(
    () => lessons.filter((l) => l.polarity === "positive"),
    [lessons]
  );
  const visibleLessons = useMemo(() => {
    if (lessonFilter === "negative") return negativeLessons;
    if (lessonFilter === "positive") return positiveLessons;
    return lessons;
  }, [lessonFilter, lessons, negativeLessons, positiveLessons]);

  const selectedLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) ?? null,
    [lessons, selectedLessonId]
  );
  const selectedFact = useMemo(
    () => facts.find((f) => f.id === selectedFactId) ?? null,
    [facts, selectedFactId]
  );
  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId]
  );

  const handleOpenImport = () => {
    setError("");
    setImportDrawerOpen(true);
  };

  const handleParse = async () => {
    if (!rawText.trim() && images.length === 0) return;
    setParsing(true);
    setError("");
    try {
      const res = await apiFetch("/api/ingest/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: contact.id,
          rawText: rawText.trim() || undefined,
          imageDataUrls: images.length > 0 ? images : undefined,
        }),
      });
      if (res.status === 428) {
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "解析失败");
      setDraftTitle(data.inferredTitle || "新聊天记录");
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
        sender:
          m.sender === "self"
            ? "target"
            : m.sender === "target"
              ? "self"
              : "system",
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
      const res = await apiFetch("/api/ingest/commit", {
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
      if (res.status === 428) {
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "保存失败");

      if (data.extraction) {
        const factsCount = data.extraction.facts?.length ?? 0;
        const lessonsCount = data.extraction.lessons?.length ?? 0;
        const proposalsCount = data.extraction.proposals?.length ?? 0;
        const proposalPart =
          proposalsCount > 0 ? `，${proposalsCount} 处印象变化` : "";
        setArchiveNotice({
          summary: `已存下 ${data.messagesCount} 条，记下 ${factsCount} 件小事、${lessonsCount} 条经验${proposalPart}`,
          proposalsCount,
        });
      } else if (data.extractionError) {
        setArchiveNotice({
          summary: `已存下 ${data.messagesCount} 条，小事提取没成功：${data.extractionError}`,
          proposalsCount: 0,
        });
      } else {
        setArchiveNotice({
          summary: `已存下 ${data.messagesCount} 条`,
          proposalsCount: 0,
        });
      }

      setDraftMessages([]);
      setDraftTitle("");
      setRawText("");
      setImages([]);
      setImportDrawerOpen(false);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setCommitting(false);
    }
  };

  const handleDeleteMemory = async (
    type: "fact" | "lesson",
    itemId: string
  ) => {
    try {
      const res = await apiFetch(
        `/api/contacts/${contact.id}/memory?type=${type}&itemId=${encodeURIComponent(itemId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) return;
      if (type === "lesson" && selectedLessonId === itemId) {
        setSelectedLessonId(null);
      }
      if (type === "fact" && selectedFactId === itemId) {
        setSelectedFactId(null);
      }
      await onRefresh();
    } catch {
      // ignore transient network error
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      {/* Top Toolbar */}
      <div className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-1.5 md:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SegmentedControl<MemoryTab>
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel="记忆与经验分类"
            items={[
              { value: "lessons", label: "避坑与有效经验", count: lessons.length },
              { value: "facts", label: "记住的小事", count: facts.length },
              { value: "sessions", label: "聊过的记录", count: sessions.length },
            ]}
          />
          {activeTab === "lessons" && (
            <SegmentedControl<LessonFilter>
              size="sm"
              value={lessonFilter}
              onChange={setLessonFilter}
              ariaLabel="筛选经验类型"
              items={[
                { value: "all", label: "全部" },
                { value: "negative", label: "避坑", count: negativeLessons.length },
                { value: "positive", label: "有效", count: positiveLessons.length },
              ]}
            />
          )}
        </div>

        <Button variant="primary" icon={Upload} onClick={handleOpenImport}>
          导入聊天
        </Button>
      </div>

      {/* Dismissible Archive Notice Line */}
      {archiveNotice && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2 text-xs text-fg-muted md:px-5"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="size-1.5 shrink-0 rounded-full bg-success-fg"
              aria-hidden="true"
            />
            <span className="truncate tabular-nums">{archiveNotice.summary}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {archiveNotice.proposalsCount > 0 && onOpenProposals && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  closeAllOverlays();
                  onOpenProposals();
                }}
              >
                去确认
              </Button>
            )}
            <IconButton
              icon={X}
              label="关闭提示"
              size="sm"
              onClick={() => setArchiveNotice(null)}
            />
          </div>
        </div>
      )}

      {/* Main Scrollable List */}
      <div className="min-h-0 flex-1 overflow-y-auto max-md:pb-safe">
        {activeTab === "lessons" &&
          (visibleLessons.length === 0 ? (
            <div className="px-5 py-14 text-center text-xs leading-relaxed text-fg-subtle">
              {lessons.length === 0
                ? "聊过的经验和记住的小事会收在这里，以后每次问军师都会自动带上"
                : "当前筛选下还没有这类经验"}
            </div>
          ) : (
            <div className="divide-y divide-line">
              {visibleLessons.map((l) => (
                <div
                  key={l.id}
                  className="group flex items-center gap-2 px-4 py-1.5 transition-colors hover:bg-hover-subtle md:px-5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedLessonId(l.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 rounded-sm"
                  >
                    <span
                      className={`size-1.5 shrink-0 rounded-full ${
                        l.polarity === "negative"
                          ? "bg-danger-fg"
                          : "bg-success-fg"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-fg">
                      {l.actionableRule}
                    </span>
                    <span className="shrink-0 rounded bg-hover px-1.5 py-0.5 text-[11px] text-fg-muted">
                      {l.scenarioTag}
                    </span>
                  </button>
                  <ActionMenu
                    label="经验操作"
                    items={[
                      {
                        key: "delete",
                        label: "删除",
                        icon: Trash2,
                        tone: "danger",
                        onSelect: () => handleDeleteMemory("lesson", l.id),
                      },
                    ]}
                  />
                </div>
              ))}
            </div>
          ))}

        {activeTab === "facts" &&
          (facts.length === 0 ? (
            <div className="px-5 py-14 text-center text-xs leading-relaxed text-fg-subtle">
              聊过的经验和记住的小事会收在这里，以后每次问军师都会自动带上
            </div>
          ) : (
            <div className="divide-y divide-line">
              {facts.map((f) => (
                <div
                  key={f.id}
                  className="group flex items-center gap-2 px-4 py-1.5 transition-colors hover:bg-hover-subtle md:px-5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedFactId(f.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 rounded-sm"
                  >
                    <span className="shrink-0 rounded bg-hover px-1.5 py-0.5 text-[11px] text-fg-muted">
                      {FACT_CATEGORY_LABELS[f.category] || f.category}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-fg">
                      {f.factText}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-fg-subtle">
                      {f.importance}/5
                    </span>
                  </button>
                  <ActionMenu
                    label="小事操作"
                    items={[
                      {
                        key: "delete",
                        label: "删除",
                        icon: Trash2,
                        tone: "danger",
                        onSelect: () => handleDeleteMemory("fact", f.id),
                      },
                    ]}
                  />
                </div>
              ))}
            </div>
          ))}

        {activeTab === "sessions" &&
          (sessions.length === 0 ? (
            <div className="px-5 py-14 text-center text-xs leading-relaxed text-fg-subtle">
              聊过的经验和记住的小事会收在这里，以后每次问军师都会自动带上
            </div>
          ) : (
            <div className="divide-y divide-line">
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSessionId(s.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-hover-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/60 md:px-5"
                >
                  <span className="min-w-0 flex-1 truncate text-[13px] text-fg">
                    {s.title || "未命名聊天"}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-fg-subtle">
                    {s.messageCount || 0} 条
                  </span>
                  <span className="w-12 shrink-0 text-right text-xs tabular-nums text-fg-subtle">
                    {formatShortDate(s.occurredAt || s.createdAt)}
                  </span>
                </button>
              ))}
            </div>
          ))}
      </div>

      {/* Lesson Detail Drawer */}
      <Drawer
        open={Boolean(selectedLesson)}
        onClose={() => setSelectedLessonId(null)}
        width="md"
        title={selectedLesson?.polarity === "negative" ? "避坑经验" : "有效经验"}
        footer={
          selectedLesson && (
            <Button
              variant="ghost"
              size="sm"
              icon={Trash2}
              className="text-danger-fg hover:bg-danger-bg hover:text-danger-fg"
              onClick={() => handleDeleteMemory("lesson", selectedLesson.id)}
            >
              删除
            </Button>
          )
        }
      >
        {selectedLesson && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-fg-muted">
              <span
                className={`inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                  selectedLesson.polarity === "negative"
                    ? "bg-danger-bg text-danger-fg"
                    : "bg-success-bg text-success-fg"
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    selectedLesson.polarity === "negative"
                      ? "bg-danger-fg"
                      : "bg-success-fg"
                  }`}
                  aria-hidden="true"
                />
                {selectedLesson.polarity === "negative" ? "避坑" : "有效"}
              </span>
              <span className="rounded bg-hover px-1.5 py-0.5 text-[11px] text-fg-secondary">
                {selectedLesson.scenarioTag}
              </span>
              <span className="tabular-nums text-fg-subtle">
                验证 {selectedLesson.evidenceCount} 次
              </span>
              <span className="tabular-nums text-fg-subtle">
                {formatShortDate(selectedLesson.createdAt)}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-fg-subtle">下次可以这样做</div>
              <p className="text-sm leading-relaxed text-fg">
                {selectedLesson.actionableRule}
              </p>
            </div>

            <div className="space-y-1.5 border-t border-line pt-4">
              <div className="text-[11px] text-fg-subtle">触发行为</div>
              <p className="text-[13px] leading-relaxed text-fg-secondary">
                {selectedLesson.triggerAction}
              </p>
            </div>

            <div className="space-y-1.5 border-t border-line pt-4">
              <div className="text-[11px] text-fg-subtle">对方反应</div>
              <p className="text-[13px] leading-relaxed text-fg-secondary">
                {selectedLesson.targetReaction}
              </p>
            </div>
          </div>
        )}
      </Drawer>

      {/* Fact Detail Drawer */}
      <Drawer
        open={Boolean(selectedFact)}
        onClose={() => setSelectedFactId(null)}
        width="sm"
        title="记住的小事"
        footer={
          selectedFact && (
            <Button
              variant="ghost"
              size="sm"
              icon={Trash2}
              className="text-danger-fg hover:bg-danger-bg hover:text-danger-fg"
              onClick={() => handleDeleteMemory("fact", selectedFact.id)}
            >
              删除
            </Button>
          )
        }
      >
        {selectedFact && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-hover px-1.5 py-0.5 text-[11px] text-fg-secondary">
                {FACT_CATEGORY_LABELS[selectedFact.category] ||
                  selectedFact.category}
              </span>
              <span className="tabular-nums text-fg-muted">
                重要度 {selectedFact.importance}/5
              </span>
              <span className="tabular-nums text-fg-subtle">
                {formatShortDate(selectedFact.createdAt)}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-fg">
              {selectedFact.factText}
            </p>
          </div>
        )}
      </Drawer>

      {/* Session Detail Drawer */}
      <Drawer
        open={Boolean(selectedSession)}
        onClose={() => setSelectedSessionId(null)}
        width="md"
        title={selectedSession?.title || "未命名聊天"}
      >
        {selectedSession && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-fg-muted">
              <span className="tabular-nums">
                {selectedSession.messageCount || 0} 条消息
              </span>
              <span className="text-fg-subtle">·</span>
              <span className="tabular-nums">
                {formatShortDate(
                  selectedSession.occurredAt || selectedSession.createdAt
                )}
              </span>
              <span className="text-fg-subtle">·</span>
              <span>
                {SESSION_SOURCE_LABELS[selectedSession.source] ||
                  selectedSession.source}
              </span>
            </div>

            {selectedSession.summary ? (
              <div className="space-y-1.5 border-t border-line pt-4">
                <div className="text-[11px] text-fg-subtle">对话摘要</div>
                <p className="text-[13px] leading-relaxed text-fg-secondary">
                  {selectedSession.summary}
                </p>
              </div>
            ) : (
              <div className="border-t border-line pt-4 text-xs text-fg-subtle">
                暂无摘要
              </div>
            )}

            {selectedSession.moodArc && (
              <div className="space-y-1.5 border-t border-line pt-4">
                <div className="text-[11px] text-fg-subtle">情绪走势</div>
                <p className="text-[13px] leading-relaxed text-accent-fg">
                  {selectedSession.moodArc}
                </p>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Import Chat Drawer */}
      <Drawer
        open={importDrawerOpen}
        onClose={() => setImportDrawerOpen(false)}
        width="lg"
        mobile="fullscreen"
        title="导入聊过的记录"
        footer={
          draftMessages.length === 0 ? (
            <Button
              variant="primary"
              loading={parsing}
              disabled={!rawText.trim() && images.length === 0}
              onClick={handleParse}
            >
              {parsing ? "读取中" : "识别对话"}
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                disabled={committing}
                onClick={() => setDraftMessages([])}
              >
                重来
              </Button>
              <Button
                variant="primary"
                loading={committing}
                onClick={handleCommit}
              >
                {committing ? "保存中" : "确认存下"}
              </Button>
            </>
          )
        }
      >
        {draftMessages.length === 0 ? (
          <div className="space-y-3">
            <textarea
              rows={8}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              onPaste={async (e) => {
                const hasImage = Array.from(e.clipboardData?.items ?? []).some(
                  (item) => item.type.startsWith("image/")
                );
                if (hasImage) {
                  e.preventDefault();
                }
                try {
                  const pasted = await extractImagesFromClipboard(e);
                  if (pasted.length > 0) {
                    setImages((prev) => [...prev, ...pasted].slice(0, 6));
                  }
                } catch (error) {
                  setError(error instanceof Error ? error.message : "无法读取图片");
                }
              }}
              placeholder={
                isMobile
                  ? `粘贴刚聊完的记录，或点下方添加聊天截图：\n${contact.nickname}: 今天加班到九点，好想吃寿喜锅\n我: 辛苦了\n${contact.nickname}: 周六下午有空可以早点去`
                  : `粘贴刚聊完的记录，或直接 Ctrl/⌘ + V 粘贴聊天截图：\n${contact.nickname}: 今天加班到九点，好想吃寿喜锅\n我: 辛苦了\n${contact.nickname}: 周六下午有空可以早点去`
              }
              className="w-full rounded-md border border-line bg-canvas px-3 py-2.5 text-[13px] max-md:text-base leading-relaxed text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
            <ImageDropStrip
              variant="compact"
              images={images}
              onChange={setImages}
              visionConfigured={visionConfigured}
              deepseekConfigured={deepseekConfigured}
              maxImages={6}
            />
            {error && (
              <div
                role="alert"
                className="rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
              >
                {error}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                aria-label="对话标题"
                placeholder="对话标题"
                className="h-8 max-md:h-10 min-w-0 flex-1 rounded-md border border-line bg-canvas px-2.5 text-[13px] max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
              />
              <Button
                variant="ghost"
                size="sm"
                icon={ArrowLeftRight}
                onClick={handleSwapAllSpeakers}
              >
                互换双方
              </Button>
            </div>

            <div className="max-h-[420px] space-y-2 overflow-y-auto rounded-lg border border-line bg-canvas p-3">
              {draftMessages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex items-center ${
                    m.sender === "self"
                      ? "justify-end"
                      : m.sender === "target"
                        ? "justify-start"
                        : "justify-center"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleOneSpeaker(idx)}
                    title="点击切换说话人"
                    className={`max-w-[82%] rounded-lg px-3 py-2 text-left text-xs leading-relaxed transition-colors ${
                      m.sender === "self"
                        ? "border border-accent/25 bg-accent/[0.08] text-fg"
                        : m.sender === "target"
                          ? "border border-line bg-surface-2 text-fg"
                          : "bg-hover-subtle text-fg-muted"
                    }`}
                  >
                    <div className="mb-0.5 text-[10px] text-fg-subtle">
                      {m.sender === "self"
                        ? "我"
                        : m.sender === "target"
                          ? contact.nickname
                          : "系统"}
                    </div>
                    {m.content}
                  </button>
                </div>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg-secondary">
              <input
                type="checkbox"
                checked={runExtraction}
                onChange={(e) => setRunExtraction(e.target.checked)}
                className="rounded border-line-strong bg-canvas accent-accent"
              />
              顺便记下小事和经验
            </label>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
              >
                {error}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
