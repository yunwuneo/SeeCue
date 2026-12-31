"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  MessageSquareQuote,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { useMediaAssetUrls } from "@/components/MediaAssetImage";
import { IS_PUBLIC_WEB_BUILD, isPublicWebRuntime } from "@/lib/api-client";
import { resolveAgentLinkTarget } from "./shared";
import { cn } from "@/lib/cn";
import { dedupeActionLinks } from "@/lib/agent/links";
import type {
  AgentActionLinkTarget,
  AgentArtifact,
  AgentConfirmResult,
  AgentMessageView,
} from "@/lib/agent/types";
import type {
  ContactRecord,
  RuntimePlatform,
} from "@/types/domain";
import { Button, IconButton, Modal } from "@/components/ui";
import { AgentMarkdown } from "./AgentMarkdown";
import { ToolTrace } from "./ToolTrace";
import { SmartActionLinks } from "./SmartActionLinks";
import { CoachArtifact, type CoachArtifactData } from "./artifacts/CoachArtifact";
import { SandboxArtifact } from "./artifacts/SandboxArtifact";
import { PostmortemArtifact } from "./artifacts/PostmortemArtifact";
import { SocialCollectArtifact } from "./artifacts/SocialCollectArtifact";
import { SocialAnalysisArtifact } from "./artifacts/SocialAnalysisArtifact";
import { ConfirmationArtifact } from "./artifacts/ConfirmationArtifact";
import { MutationStripList } from "./artifacts/MutationStrip";

export type UiAgentMessageView = AgentMessageView & {
  localPreviewUrls?: string[];
};

export interface AgentMessageListProps {
  conversationId: string | null;
  messages: UiAgentMessageView[];
  contacts: ContactRecord[];
  runtimePlatform: RuntimePlatform;
  streamingMessageId: string | null;
  liveStatusLabel: string | null;
  liveStep: number;
  onNavigate: (target: AgentActionLinkTarget) => void;
  onRegenerate: () => void;
  onRetryMessage: (userMessage: UiAgentMessageView) => void;
  onEditResend: (userMessage: UiAgentMessageView) => void;
  onConfirmationResolved: (result: AgentConfirmResult) => void;
  onConfirmationExpired?: (expiresAt: number) => void;
  onSaveQuickCue: (artifact: CoachArtifactData) => void;
  onLessonSaved: (messageId: string, contactId: string, contactNickname: string) => void;
  onRetrySocialUrl?: (url: string) => void;
  onSwitchToImageUpload?: () => void;
}

function CopyIconButton({
  text,
  label,
}: {
  text: string;
  label: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1600);
    } catch {
      // ignore
    }
  };

  return (
    <IconButton
      icon={copied ? Check : Copy}
      label={copied ? "已复制" : label}
      size="sm"
      className={cn(copied && "text-success-fg hover:text-success-fg")}
      onClick={() => void handleCopy()}
    />
  );
}

function ImageStrip({
  imageUrls,
  onOpenLightbox,
}: {
  imageUrls: string[];
  onOpenLightbox: (index: number) => void;
}) {
  if (imageUrls.length === 0) return null;
  const visible = imageUrls.slice(0, 4);
  const extraCount = imageUrls.length - visible.length;

  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {visible.map((src, idx) => {
        const isLastWithExtra = idx === visible.length - 1 && extraCount > 0;
        return (
          <button
            key={`${idx}-${src.slice(-24)}`}
            type="button"
            onClick={() => onOpenLightbox(idx)}
            className="relative overflow-hidden rounded-xl border border-line transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`聊天截图 ${idx + 1}`}
              className="size-20 object-cover sm:size-24"
            />
            {isLastWithExtra && (
              <span className="absolute inset-0 flex items-center justify-center bg-scrim text-xs font-medium tabular-nums text-on-accent dark:text-fg">
                +{extraCount}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function UserMessageRow({
  message,
  contacts,
  onEditResend,
  onNavigate,
  onOpenLightbox,
}: {
  message: UiAgentMessageView;
  contacts: ContactRecord[];
  onEditResend: (msg: UiAgentMessageView) => void;
  onNavigate: (target: AgentActionLinkTarget) => void;
  onOpenLightbox: (imageUrls: string[], index: number) => void;
}) {
  const [handoffOpen, setHandoffOpen] = useState(false);

  const persistedUrls = useMediaAssetUrls((message.attachments || []).map((a) => a.assetId).filter(Boolean));
  const imageUrls = persistedUrls.length ? persistedUrls : (message.localPreviewUrls || []).filter(Boolean);

  const handoffArtifact = useMemo(() => {
    return (message.artifacts || []).find(
      (a): a is Extract<AgentArtifact, { kind: "coach_handoff" }> =>
        a.kind === "coach_handoff"
    );
  }, [message.artifacts]);
  const handoffLink = handoffArtifact?.link;
  const handoffTarget = handoffLink
    ? resolveAgentLinkTarget(handoffLink.target, contacts, handoffLink.href)
    : null;

  return (
    <div className="group/user flex flex-col items-end gap-1.5 motion-safe:animate-fade-up">
      {handoffArtifact && (() => {
        const sourceLabel =
          handoffArtifact.source === "contact_coach"
            ? handoffArtifact.contactNickname || "联系人"
            : "召唤军师";
        const versionTag =
          handoffArtifact.versionNumber && handoffArtifact.versionNumber > 1
            ? ` · 第 ${handoffArtifact.versionNumber} 版`
            : "";
        return (
          <div className="w-full max-w-[85%] max-md:max-w-[88%]">
            <button
              type="button"
              onClick={() => setHandoffOpen((prev) => !prev)}
              className="ml-auto flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            >
              <MessageSquareQuote
                className="size-3 shrink-0 text-accent-fg"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="truncate">
                引用了「帮我回」· {sourceLabel}
                {versionTag}
              </span>
              <ChevronDown
                className={cn(
                  "size-3 shrink-0 transition-transform",
                  handoffOpen && "rotate-180"
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
            {handoffOpen && (
              <div className="mt-1.5 space-y-2 rounded-xl border border-line bg-surface/70 px-3 py-2.5 text-left text-xs leading-relaxed text-fg-muted">
                {handoffArtifact.inputContext && (
                  <p className="whitespace-pre-wrap break-words">
                    <span className="text-fg-subtle">原话：</span>
                    {handoffArtifact.inputContext}
                  </p>
                )}
                {Array.isArray(handoffArtifact.output?.options) &&
                  handoffArtifact.output.options.length > 0 && (
                    <div className="space-y-1">
                      {handoffArtifact.output.options.map((opt, idx) => (
                        <div key={idx}>
                          <span className="text-fg-subtle">
                            {idx + 1}. {opt?.riskLabel || "方案"}：
                          </span>
                          <span className="text-fg-secondary">
                            {Array.isArray(opt?.messages)
                              ? opt.messages.join(" / ")
                              : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                {handoffLink && handoffTarget && (
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => onNavigate(handoffTarget)}
                      className="text-xs text-accent-fg underline-offset-2 hover:underline"
                    >
                      {handoffLink.label}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}
      {imageUrls.length > 0 && (
        <ImageStrip
          imageUrls={imageUrls}
          onOpenLightbox={(idx) => onOpenLightbox(imageUrls, idx)}
        />
      )}
      {message.content && (
        <div className="flex max-w-full items-start justify-end gap-1.5">
          <div className="mt-1 flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity max-md:text-fg-subtle md:opacity-0 md:focus-within:opacity-100 md:group-hover/user:opacity-100">
            <CopyIconButton text={message.content} label="复制" />
            <IconButton
              icon={Pencil}
              label="编辑并重发"
              size="sm"
              onClick={() => onEditResend(message)}
            />
          </div>
          <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-surface px-4 py-2.5 text-[14px] leading-[1.65] text-fg max-md:max-w-[88%] dark:bg-surface-2">
            {message.content}
          </div>
        </div>
      )}
    </div>
  );
}

function AssistantMessageRow({
  conversationId,
  message,
  previousUserMessage,
  isLastAssistant,
  isActivelyStreaming,
  liveStatusLabel,
  liveStep,
  contacts,
  runtimePlatform,
  onNavigate,
  onRegenerate,
  onRetryMessage,
  onConfirmationResolved,
  onConfirmationExpired,
  onSaveQuickCue,
  onLessonSaved,
  onRetrySocialUrl,
  onSwitchToImageUpload,
}: {
  conversationId: string | null;
  message: UiAgentMessageView;
  previousUserMessage: UiAgentMessageView | null;
  isLastAssistant: boolean;
  isActivelyStreaming: boolean;
  liveStatusLabel: string | null;
  liveStep: number;
  contacts: ContactRecord[];
  runtimePlatform: RuntimePlatform;
  onNavigate: (target: AgentActionLinkTarget) => void;
  onRegenerate: () => void;
  onRetryMessage: (userMessage: UiAgentMessageView) => void;
  onConfirmationResolved: (result: AgentConfirmResult) => void;
  onConfirmationExpired?: (expiresAt: number) => void;
  onSaveQuickCue: (artifact: CoachArtifactData) => void;
  onLessonSaved: (messageId: string, contactId: string, contactNickname: string) => void;
  onRetrySocialUrl?: (url: string) => void;
  onSwitchToImageUpload?: () => void;
}) {
  const isOrphanedStreaming =
    message.status === "streaming" && !isActivelyStreaming;

  const { cardArtifacts, mutationArtifacts } = useMemo(() => {
    const cards: AgentArtifact[] = [];
    const mutations: Extract<AgentArtifact, { kind: "mutation" }>[] = [];
    for (const art of message.artifacts || []) {
      if (art.kind === "mutation") {
        mutations.push(art);
      } else {
        cards.push(art);
      }
    }
    return { cardArtifacts: cards, mutationArtifacts: mutations };
  }, [message.artifacts]);

  const dedupedLinks = useMemo(() => {
    return dedupeActionLinks(message.links || [], message.artifacts || [], undefined, 3);
  }, [message.links, message.artifacts]);

  const hasContent = Boolean(message.content && message.content.trim());
  const showFooterActions =
    !isActivelyStreaming &&
    (hasContent || isLastAssistant) &&
    message.status !== "error";

  return (
    <div className="group/msg flex flex-col gap-3 motion-safe:animate-fade-up">
      <ToolTrace
        traces={message.toolCalls || []}
        liveStatusLabel={isActivelyStreaming ? liveStatusLabel : null}
        liveStep={isActivelyStreaming ? liveStep : undefined}
        streaming={isActivelyStreaming}
      />

      {(hasContent || (isActivelyStreaming && message.toolCalls.length === 0 && !liveStatusLabel)) && (
        <AgentMarkdown
          content={message.content}
          contacts={contacts}
          onNavigate={onNavigate}
          streaming={isActivelyStreaming}
        />
      )}

      {cardArtifacts.length > 0 && (
        <div className="flex flex-col gap-3">
          {cardArtifacts.map((artifact) => {
            switch (artifact.kind) {
              case "coach_result":
                return (
                  <CoachArtifact
                    key={artifact.id}
                    artifact={artifact}
                    contacts={contacts}
                    onNavigate={onNavigate}
                    onSaveQuickCue={onSaveQuickCue}
                  />
                );
              case "sandbox_result":
                return (
                  <SandboxArtifact
                    key={artifact.id}
                    artifact={artifact}
                    contacts={contacts}
                    onNavigate={onNavigate}
                  />
                );
              case "postmortem_result":
                return (
                  <PostmortemArtifact
                    key={artifact.id}
                    artifact={artifact}
                    contacts={contacts}
                    onNavigate={onNavigate}
                    onLessonSaved={(contactId, contactNickname) =>
                      onLessonSaved(message.id, contactId, contactNickname)
                    }
                  />
                );
              case "social_collect_job":
                if (IS_PUBLIC_WEB_BUILD || isPublicWebRuntime()) {
                  return (
                    <div key={artifact.id} className="border-y border-line px-2 py-2 text-xs text-fg-muted">
                      历史主页读取任务 · 可在档案中查看已保存的主页记录
                    </div>
                  );
                }
                return (
                  <SocialCollectArtifact
                    key={artifact.id}
                    artifact={artifact}
                    contacts={contacts}
                    runtimePlatform={runtimePlatform}
                    onNavigate={onNavigate}
                    onRetryUrl={onRetrySocialUrl}
                    onSwitchToImageUpload={onSwitchToImageUpload}
                  />
                );
              case "social_analysis_result":
                return (
                  <SocialAnalysisArtifact
                    key={artifact.id}
                    artifact={artifact}
                    contacts={contacts}
                    onNavigate={onNavigate}
                  />
                );
              case "confirmation":
                return conversationId ? (
                  <ConfirmationArtifact
                    key={artifact.id}
                    conversationId={conversationId}
                    messageId={message.id}
                    artifact={artifact}
                    onNavigate={onNavigate}
                    onResolved={onConfirmationResolved}
                    onExpired={onConfirmationExpired}
                  />
                ) : null;
              default:
                return null;
            }
          })}
        </div>
      )}

      {mutationArtifacts.length > 0 && (
        <MutationStripList
          items={mutationArtifacts}
          contacts={contacts}
          onNavigate={onNavigate}
        />
      )}

      {dedupedLinks.length > 0 && (
        <SmartActionLinks
          links={dedupedLinks}
          contacts={contacts}
          onNavigate={onNavigate}
        />
      )}

      {message.status === "aborted" && (
        <p className="text-xs text-fg-subtle">已停止</p>
      )}

      {isOrphanedStreaming && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          <span>上次生成已中断</span>
          {isLastAssistant && previousUserMessage && (
            <Button
              variant="ghost"
              size="sm"
              icon={RotateCcw}
              onClick={() => onRetryMessage(previousUserMessage)}
              className="h-7 px-2 text-xs"
            >
              重试
            </Button>
          )}
        </div>
      )}

      {message.status === "error" && (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-danger-fg">
          <AlertCircle
            className="size-4 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{message.errorMessage || "这次没连上，再试一次吧"}</span>
          {previousUserMessage && (
            <Button
              variant="ghost"
              size="sm"
              icon={RotateCcw}
              onClick={() => onRetryMessage(previousUserMessage)}
              className="h-7 px-2 text-xs"
            >
              重试
            </Button>
          )}
        </div>
      )}

      {showFooterActions && (
        <div className="-ml-1 mt-0.5 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/msg:opacity-100 max-md:text-fg-subtle max-md:opacity-100">
          {hasContent && <CopyIconButton text={message.content} label="复制正文" />}
          {isLastAssistant && previousUserMessage && (
            <IconButton
              icon={RotateCcw}
              label="重新生成"
              size="sm"
              onClick={onRegenerate}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function AgentMessageList({
  conversationId,
  messages,
  contacts,
  runtimePlatform,
  streamingMessageId,
  liveStatusLabel,
  liveStep,
  onNavigate,
  onRegenerate,
  onRetryMessage,
  onEditResend,
  onConfirmationResolved,
  onConfirmationExpired,
  onSaveQuickCue,
  onLessonSaved,
  onRetrySocialUrl,
  onSwitchToImageUpload,
}: AgentMessageListProps) {
  const [lightbox, setLightbox] = useState<{
    imageUrls: string[];
    index: number;
  } | null>(null);

  useEffect(() => {
    if (!lightbox || lightbox.imageUrls.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setLightbox((prev) =>
          prev && prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev
        );
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setLightbox((prev) =>
          prev && prev.index < prev.imageUrls.length - 1
            ? { ...prev, index: prev.index + 1 }
            : prev
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "assistant") return messages[i].id;
    }
    return null;
  }, [messages]);

  return (
    <>
      <div role="log" aria-live="polite" className="flex flex-col gap-8">
        {messages.map((msg, idx) => {
          if (msg.role === "user") {
            return (
              <UserMessageRow
                key={msg.id}
                message={msg}
                contacts={contacts}
                onEditResend={onEditResend}
                onNavigate={onNavigate}
                onOpenLightbox={(imageUrls, index) =>
                  setLightbox({ imageUrls, index })
                }
              />
            );
          }

          let previousUserMessage: UiAgentMessageView | null = null;
          for (let j = idx - 1; j >= 0; j -= 1) {
            if (messages[j].role === "user") {
              previousUserMessage = messages[j];
              break;
            }
          }

          return (
            <AssistantMessageRow
              key={msg.id}
              conversationId={conversationId}
              message={msg}
              previousUserMessage={previousUserMessage}
              isLastAssistant={msg.id === lastAssistantId}
              isActivelyStreaming={msg.id === streamingMessageId}
              liveStatusLabel={liveStatusLabel}
              liveStep={liveStep}
              contacts={contacts}
              runtimePlatform={runtimePlatform}
              onNavigate={onNavigate}
              onRegenerate={onRegenerate}
              onRetryMessage={onRetryMessage}
              onConfirmationResolved={onConfirmationResolved}
              onConfirmationExpired={onConfirmationExpired}
              onSaveQuickCue={onSaveQuickCue}
              onLessonSaved={onLessonSaved}
              onRetrySocialUrl={onRetrySocialUrl}
              onSwitchToImageUpload={onSwitchToImageUpload}
            />
          );
        })}
      </div>

      <Modal
        open={Boolean(lightbox)}
        onClose={() => setLightbox(null)}
        title={
          lightbox
            ? `查看截图（${lightbox.index + 1} / ${lightbox.imageUrls.length}）`
            : "查看截图"
        }
        size="lg"
        footer={
          lightbox && lightbox.imageUrls.length > 1 ? (
            <div className="flex w-full items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                icon={ChevronLeft}
                disabled={lightbox.index <= 0}
                onClick={() =>
                  setLightbox((prev) =>
                    prev && prev.index > 0
                      ? { ...prev, index: prev.index - 1 }
                      : prev
                  )
                }
              >
                上一张
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={lightbox.index >= lightbox.imageUrls.length - 1}
                onClick={() =>
                  setLightbox((prev) =>
                    prev && prev.index < prev.imageUrls.length - 1
                      ? { ...prev, index: prev.index + 1 }
                      : prev
                  )
                }
              >
                下一张
                <ChevronRight
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Button>
            </div>
          ) : undefined
        }
      >
        {lightbox && (
          <div className="flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightbox.imageUrls[lightbox.index]}
              alt={`截图 ${lightbox.index + 1}`}
              className="max-h-[70dvh] w-auto max-w-full rounded-xl object-contain"
            />
          </div>
        )}
      </Modal>
    </>
  );
}
