"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Loader2, X } from "lucide-react";
import { apiFetch, isPublicWebRuntime, rawApiFetch, resolveMediaAssetUrl } from "@/lib/api-client";
import {
  requestAiConsentSingleFlight,
  requestPrivacyPolicySingleFlight,
} from "@/lib/compliance-client";
import {
  notifyAgentDataInvalidated,
  type NavigateDetail,
} from "@/lib/app-nav";
import { openQuickKeyModal } from "@/lib/settings-nav";
import type {
  AgentActionLinkTarget,
  AgentCoachHandoffDraft,
  AgentConfirmResult,
  AgentMessageView,
  AgentStreamEvent,
} from "@/lib/agent/types";
import type {
  AgentConversationRecord,
  AgentConversationSummary,
  ContactRecord,
  QuickCueResultData,
  RuntimePlatform,
  SaveQuickCueResponse,
} from "@/types/domain";
import { hasOpenOverlay } from "@/components/ui/overlay-stack";
import { SaveQuickCueModal } from "@/components/cue/SaveQuickCueModal";
import {
  getContactAvatarTone,
  getContactInitial,
} from "@/components/workbench/types";
import { AgentHeader } from "./AgentHeader";
import { AgentEmptyState } from "./AgentEmptyState";
import { AgentMessageList, type UiAgentMessageView } from "./AgentMessageList";
import { AgentComposer } from "./AgentComposer";
import { ConversationsDrawer } from "./ConversationsDrawer";
import type { CoachArtifactData } from "./artifacts/CoachArtifact";
import { resolveContact } from "./shared";

export interface AgentStageProps {
  contacts: ContactRecord[];
  contactsLoaded?: boolean;
  deepseekConfigured: boolean;
  visionConfigured: boolean;
  healthLoaded: boolean;
  runtimePlatform: RuntimePlatform;
  isVisible: boolean;
  backupGeneration?: number;
  requestedConversationId?: string | null;
  requestedConversationSignal?: number;
  focusContactId?: string | null;
  focusContactSignal?: number;
  coachHandoff?: AgentCoachHandoffDraft | null;
  coachHandoffSignal?: number;
  onNavigate: (detail: NavigateDetail) => void;
  onQuickCueSaved?: (res: SaveQuickCueResponse) => Promise<void> | void;
}

const NEAR_BOTTOM_THRESHOLD_PX = 80;

function makeTempId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function removeTempPair(
  list: UiAgentMessageView[],
  tempUserId?: string
): UiAgentMessageView[] {
  if (!tempUserId || !tempUserId.startsWith("tmp_")) return list;
  const idx = list.findIndex((m) => m.id === tempUserId);
  if (idx === -1) return list;
  const next = list[idx + 1];
  const removeCount =
    next && next.role === "assistant" && next.id.startsWith("tmp_") ? 2 : 1;
  return [...list.slice(0, idx), ...list.slice(idx + removeCount)];
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("图片读取失败"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("图片读取失败"));
    reader.readAsDataURL(blob);
  });
}

async function fetchAttachmentDataUrls(
  attachments: AgentMessageView["attachments"]
): Promise<{ urls: string[]; failedCount: number }> {
  const urls: string[] = [];
  let failedCount = 0;
  for (const att of attachments || []) {
    if (!att.assetId) continue;
    try {
      const res = isPublicWebRuntime()
        ? await rawApiFetch(`/api/media-assets/${encodeURIComponent(att.assetId)}`)
        : await fetch(resolveMediaAssetUrl(att.assetId));
      if (!res.ok) {
        failedCount += 1;
        continue;
      }
      const blob = await res.blob();
      const dataUrl = await blobToDataUrl(blob);
      urls.push(dataUrl);
    } catch {
      failedCount += 1;
    }
  }
  return { urls, failedCount };
}

export function AgentStage({
  contacts,
  contactsLoaded,
  deepseekConfigured,
  visionConfigured,
  healthLoaded,
  runtimePlatform,
  isVisible,
  backupGeneration = 0,
  requestedConversationId = null,
  requestedConversationSignal = 0,
  focusContactId = null,
  focusContactSignal = 0,
  coachHandoff = null,
  coachHandoffSignal = 0,
  onNavigate,
  onQuickCueSaved,
}: AgentStageProps) {
  const [conversations, setConversations] = useState<AgentConversationSummary[]>([]);
  const [activeConversation, setActiveConversation] =
    useState<AgentConversationRecord | null>(null);
  const [messages, setMessages] = useState<UiAgentMessageView[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [input, setInput] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [composerFocused, setComposerFocused] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const [streaming, setStreaming] = useState(false);
  const [streamingConversationId, setStreamingConversationId] = useState<
    string | null
  >(null);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(
    null
  );
  const [liveStatusLabel, setLiveStatusLabel] = useState<string | null>(null);
  const [liveStep, setLiveStep] = useState(1);

  const [confirmClock, setConfirmClock] = useState(() => Date.now());
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [quickCueToSave, setQuickCueToSave] =
    useState<QuickCueResultData | null>(null);
  const [focusedContactId, setFocusedContactId] = useState<string | null>(null);
  const [pendingCoachHandoff, setPendingCoachHandoff] =
    useState<AgentCoachHandoffDraft | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const openImagePickerRef = useRef<(() => void) | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const stickToBottomRef = useRef(true);
  const activeConversationIdRef = useRef<string | null>(null);
  activeConversationIdRef.current = activeConversation?.id ?? null;
  const loadSeqRef = useRef(0);
  const runSeqRef = useRef(0);
  const sendingRunTokenRef = useRef<number | null>(null);
  const prevRequestedSignalRef = useRef(0);
  const prevFocusContactSignalRef = useRef(0);
  const prevCoachHandoffSignalRef = useRef(0);
  const prevBackupGenRef = useRef(backupGeneration);
  const inlineNoticeTimerRef = useRef<number | null>(null);
  const streamingRef = useRef(false);
  streamingRef.current = streaming;

  const showNotice = useCallback((msg: string) => {
    setInlineNotice(msg);
    if (inlineNoticeTimerRef.current !== null) {
      window.clearTimeout(inlineNoticeTimerRef.current);
    }
    inlineNoticeTimerRef.current = window.setTimeout(() => {
      setInlineNotice(null);
      inlineNoticeTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (inlineNoticeTimerRef.current !== null) {
        window.clearTimeout(inlineNoticeTimerRef.current);
      }
    };
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    stickToBottomRef.current = true;
    setIsNearBottom(true);
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance <= NEAR_BOTTOM_THRESHOLD_PX;
    stickToBottomRef.current = near;
    setIsNearBottom(near);
  }, []);

  const fetchConversations = useCallback(async () => {
    try {
      const res = await apiFetch("/api/agent/conversations?limit=80", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        conversations?: AgentConversationSummary[];
      };
      if (Array.isArray(data.conversations)) {
        setConversations(data.conversations);
      }
    } catch {
      // ignore transient list refresh failures
    }
  }, []);

  const loadConversation = useCallback(
    async (conversationId: string) => {
      const seq = ++loadSeqRef.current;
      setLoadingMessages(true);
      try {
        const res = await apiFetch(
          `/api/agent/conversations/${encodeURIComponent(conversationId)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          conversation: AgentConversationRecord;
          messages: AgentMessageView[];
        };
        if (loadSeqRef.current !== seq) return;
        activeConversationIdRef.current = data.conversation.id;
        setActiveConversation(data.conversation);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        window.requestAnimationFrame(() => scrollToBottom("auto"));
      } catch {
        // ignore transient errors
      } finally {
        if (loadSeqRef.current === seq) {
          setLoadingMessages(false);
        }
      }
    },
    [scrollToBottom]
  );

  useEffect(() => {
    void fetchConversations();
  }, [fetchConversations]);

  // Keep-bottom when soft keyboard opens / visualViewport resizes
  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const onResize = () => {
      if (stickToBottomRef.current) {
        scrollToBottom("auto");
      }
    };
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, [scrollToBottom]);

  // Scroll to bottom smoothly as streaming content grows
  useEffect(() => {
    if (stickToBottomRef.current && (streaming || messages.length > 0)) {
      window.requestAnimationFrame(() => {
        if (stickToBottomRef.current) {
          scrollToBottom("auto");
        }
      });
    }
  }, [messages, streaming, liveStatusLabel, scrollToBottom]);

  // Abort any in-flight stream on unmount
  useEffect(() => {
    return () => {
      sendingRunTokenRef.current = null;
      const controller = abortControllerRef.current;
      abortControllerRef.current = null;
      controller?.abort();
    };
  }, []);

  const detachActiveStream = useCallback(() => {
    sendingRunTokenRef.current = null;
    const controller = abortControllerRef.current;
    abortControllerRef.current = null;
    controller?.abort();
    setStreaming(false);
    setStreamingMessageId(null);
    setStreamingConversationId(null);
    setLiveStatusLabel(null);
  }, []);

  const handleStop = useCallback(() => {
    const controller = abortControllerRef.current;
    if (controller) {
      controller.abort();
      return;
    }
    if (sendingRunTokenRef.current !== null) {
      sendingRunTokenRef.current = null;
      loadSeqRef.current += 1;
      setStreaming(false);
      setStreamingMessageId(null);
      setStreamingConversationId(null);
      setLiveStatusLabel(null);
    }
  }, []);

  const handleNewChat = useCallback(() => {
    detachActiveStream();
    loadSeqRef.current += 1;
    activeConversationIdRef.current = null;
    setActiveConversation(null);
    setFocusedContactId(null);
    setPendingCoachHandoff(null);
    setMessages([]);
    setInput("");
    setImages([]);
    setInlineNotice(null);
    stickToBottomRef.current = true;
    setIsNearBottom(true);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [detachActiveStream]);

  const handleSelectConversation = useCallback(
    (id: string) => {
      if (id === activeConversationIdRef.current) return;
      detachActiveStream();
      activeConversationIdRef.current = null;
      setFocusedContactId(null);
      setPendingCoachHandoff(null);
      setInlineNotice(null);
      void loadConversation(id);
    },
    [detachActiveStream, loadConversation]
  );

  // Reset active conversation and refresh list after backup restore
  useEffect(() => {
    if (backupGeneration <= 0 || backupGeneration === prevBackupGenRef.current) {
      return;
    }
    prevBackupGenRef.current = backupGeneration;
    detachActiveStream();
    loadSeqRef.current += 1;
    activeConversationIdRef.current = null;
    setActiveConversation(null);
    setFocusedContactId(null);
    setPendingCoachHandoff(null);
    setMessages([]);
    setInput("");
    setImages([]);
    setInlineNotice(null);
    void fetchConversations();
  }, [backupGeneration, detachActiveStream, fetchConversations]);

  // Clear stale focusedContactId if the contact no longer exists after contacts list loads
  useEffect(() => {
    if (!focusedContactId) return;
    if (contactsLoaded !== undefined ? !contactsLoaded : contacts.length === 0) {
      return;
    }
    if (!contacts.some((c) => c.id === focusedContactId)) {
      setFocusedContactId(null);
    }
  }, [contacts, contactsLoaded, focusedContactId]);

  // External deep-link switching: seecue://agent/{conversationId}
  useEffect(() => {
    if (
      !requestedConversationId ||
      requestedConversationSignal === prevRequestedSignalRef.current
    ) {
      return;
    }
    prevRequestedSignalRef.current = requestedConversationSignal;
    handleSelectConversation(requestedConversationId);
  }, [
    requestedConversationId,
    requestedConversationSignal,
    handleSelectConversation,
  ]);

  // External entry from Contact Overview "问问 SeeCue"
  useEffect(() => {
    if (!focusContactId || focusContactSignal === prevFocusContactSignalRef.current) {
      return;
    }
    prevFocusContactSignalRef.current = focusContactSignal;
    detachActiveStream();
    loadSeqRef.current += 1;
    activeConversationIdRef.current = null;
    setActiveConversation(null);
    setMessages([]);
    setInput("");
    setImages([]);
    setInlineNotice(null);
    setFocusedContactId(focusContactId);
    setPendingCoachHandoff(null);
    stickToBottomRef.current = true;
    setIsNearBottom(true);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [focusContactId, focusContactSignal, detachActiveStream]);

  // External entry from Coach "带去问问 SeeCue 细聊"
  useEffect(() => {
    if (!coachHandoff || coachHandoffSignal === prevCoachHandoffSignalRef.current) {
      return;
    }
    prevCoachHandoffSignalRef.current = coachHandoffSignal;
    detachActiveStream();
    loadSeqRef.current += 1;
    activeConversationIdRef.current = null;
    setActiveConversation(null);
    setMessages([]);
    setInput("");
    setImages([]);
    setInlineNotice(null);
    setFocusedContactId(coachHandoff.contactId ?? null);
    setPendingCoachHandoff(coachHandoff);
    stickToBottomRef.current = true;
    setIsNearBottom(true);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [coachHandoff, coachHandoffSignal, detachActiveStream]);

  const handleRenameConversation = useCallback(
    async (id: string, title: string) => {
      const res = await apiFetch(
        `/api/agent/conversations/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title }),
        }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { conversation: AgentConversationRecord };
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: data.conversation.title } : c))
      );
      setActiveConversation((prev) =>
        prev && prev.id === id ? { ...prev, title: data.conversation.title } : prev
      );
    },
    []
  );

  const handleDeleteConversation = useCallback(
    async (id: string) => {
      const res = await apiFetch(
        `/api/agent/conversations/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) return;
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversationIdRef.current === id) {
        handleNewChat();
      }
    },
    [handleNewChat]
  );

  // Keyboard shortcuts when Agent view is visible
  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        handleNewChat();
        return;
      }
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDrawerOpen((prev) => !prev);
        return;
      }
      if (e.key === "Escape" && streamingRef.current && !hasOpenOverlay()) {
        e.preventDefault();
        handleStop();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isVisible, handleNewChat, handleStop]);

  const sendTurnRef = useRef<
    | ((params: {
        text: string;
        imageDataUrls: string[];
        activeContactId?: string;
        handoffContext?: AgentCoachHandoffDraft | null;
        removeTempUserId?: string;
        onRestoreDraft?: () => void;
        _complianceRetried?: boolean;
      }) => Promise<void>)
    | null
  >(null);

  const sendTurn = useCallback(
    async (params: {
      text: string;
      imageDataUrls: string[];
      activeContactId?: string;
      handoffContext?: AgentCoachHandoffDraft | null;
      removeTempUserId?: string;
      onRestoreDraft?: () => void;
      _complianceRetried?: boolean;
    }): Promise<void> => {
      const trimmed = params.text.trim();
      if (!trimmed && params.imageDataUrls.length === 0) return;

      if (!deepseekConfigured) {
        openQuickKeyModal();
        return;
      }

      if (streamingRef.current || sendingRunTokenRef.current !== null) return;
      const runToken = ++runSeqRef.current;
      sendingRunTokenRef.current = runToken;
      const startLoadSeq = loadSeqRef.current;
      const targetConvIdAtStart = activeConversationIdRef.current;

      let controller: AbortController | null = null;
      let convId = targetConvIdAtStart;
      let createdEmptyConvId: string | null = null;
      let currentConv = activeConversation;
      let currentAssistantId: string | null = null;
      let shouldRetryAfterCompliance = false;
      let complianceErrorEvent: Extract<AgentStreamEvent, { type: "error" }> | null =
        null;

      try {
        // Ensure conversation exists before streaming
        if (!convId) {
          const provisionalTitle = Array.from(trimmed || "图片对话")
            .slice(0, 16)
            .join("");
          const createRes = await apiFetch("/api/agent/conversations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: provisionalTitle,
              lastContactId: params.activeContactId ?? null,
            }),
          });
          if (!createRes.ok) {
            if (sendingRunTokenRef.current === runToken) {
              params.onRestoreDraft?.();
              if (createRes.status !== 428) {
                showNotice("这次没连上，再试一次吧");
              }
            }
            return;
          }
          const createdData = (await createRes.json()) as {
            conversation: AgentConversationRecord;
          };

          // Abort applying this newly created conversation if user switched away during creation
          if (
            sendingRunTokenRef.current !== runToken ||
            loadSeqRef.current !== startLoadSeq ||
            activeConversationIdRef.current !== targetConvIdAtStart
          ) {
            void fetchConversations();
            return;
          }

          convId = createdData.conversation.id;
          createdEmptyConvId = convId;
          currentConv = createdData.conversation;
          activeConversationIdRef.current = convId;
          setActiveConversation(currentConv);
          setConversations((prev) => [
            {
              ...createdData.conversation,
              messageCount: 0,
              lastMessagePreview: trimmed.slice(0, 60) || null,
              lastContactNickname:
                resolveContact(contacts, createdData.conversation.lastContactId)
                  ?.nickname ?? null,
            },
            ...prev,
          ]);
        }

        if (
          sendingRunTokenRef.current !== runToken ||
          loadSeqRef.current !== startLoadSeq ||
          activeConversationIdRef.current !== convId
        ) {
          return;
        }

        const now = Date.now();
        const tempUserId = makeTempId("tmp_u");
        const tempAssistantId = makeTempId("tmp_a");
        currentAssistantId = tempAssistantId;
        let currentUserId = tempUserId;

        const optimisticUser: UiAgentMessageView = {
          id: tempUserId,
          conversationId: convId,
          role: "user",
          content: trimmed,
          status: "completed",
          attachments: [],
          localPreviewUrls:
            params.imageDataUrls.length > 0 ? params.imageDataUrls : undefined,
          toolCalls: [],
          artifacts: params.handoffContext
            ? [
                {
                  kind: "coach_handoff",
                  id: `tmp_hoff_${now}`,
                  ...params.handoffContext,
                },
              ]
            : [],
          links: [],
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        };

        const optimisticAssistant: UiAgentMessageView = {
          id: tempAssistantId,
          conversationId: convId,
          role: "assistant",
          content: "",
          status: "streaming",
          attachments: [],
          toolCalls: [],
          artifacts: [],
          links: [],
          errorMessage: null,
          createdAt: now + 1,
          updatedAt: now + 1,
        };

        setMessages((prev) => [
          ...removeTempPair(prev, params.removeTempUserId),
          optimisticUser,
          optimisticAssistant,
        ]);
        setStreaming(true);
        setStreamingConversationId(convId);
        setStreamingMessageId(tempAssistantId);
        setLiveStatusLabel("正在想一下…");
        setLiveStep(1);
        stickToBottomRef.current = true;
        window.requestAnimationFrame(() => scrollToBottom("auto"));

        controller = new AbortController();
        abortControllerRef.current = controller;

        const isCurrentViewRun = () =>
          activeConversationIdRef.current === convId &&
          abortControllerRef.current === controller;

        const applyEvent = (event: AgentStreamEvent) => {
          switch (event.type) {
            case "run_started": {
              if (!isCurrentViewRun()) return;
              const oldUserId = currentUserId;
              const oldAssistantId = currentAssistantId;
              currentUserId = event.userMessage.id;
              currentAssistantId = event.assistantMessageId;
              setStreamingMessageId(event.assistantMessageId);
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id === oldUserId) return event.userMessage;
                  if (m.id === oldAssistantId) {
                    return { ...m, id: event.assistantMessageId };
                  }
                  return m;
                })
              );
              break;
            }
            case "conversation_updated": {
              // Global list update
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === event.conversationId
                    ? {
                        ...c,
                        ...(event.title ? { title: event.title } : {}),
                        ...(event.lastContactId !== undefined
                          ? {
                              lastContactId: event.lastContactId,
                              lastContactNickname:
                                resolveContact(contacts, event.lastContactId)
                                  ?.nickname ?? null,
                            }
                          : {}),
                        updatedAt: event.updatedAt,
                      }
                    : c
                )
              );
              if (!isCurrentViewRun()) return;
              setActiveConversation((prev) =>
                prev && prev.id === event.conversationId
                  ? {
                      ...prev,
                      ...(event.title ? { title: event.title } : {}),
                      ...(event.lastContactId !== undefined
                        ? { lastContactId: event.lastContactId }
                        : {}),
                      updatedAt: event.updatedAt,
                    }
                  : prev
              );
              break;
            }
            case "status": {
              if (!isCurrentViewRun()) return;
              setLiveStatusLabel(event.label);
              setLiveStep(event.step);
              break;
            }
            case "tool_start": {
              if (!isCurrentViewRun()) return;
              setLiveStatusLabel(event.trace.displayLabel);
              setLiveStep(event.trace.step);
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== currentAssistantId) return m;
                  const exists = m.toolCalls.some(
                    (t) => t.callId === event.trace.callId
                  );
                  const toolCalls = exists
                    ? m.toolCalls.map((t) =>
                        t.callId === event.trace.callId ? event.trace : t
                      )
                    : [...m.toolCalls, event.trace];
                  return { ...m, toolCalls };
                })
              );
              break;
            }
            case "tool_end": {
              if (event.invalidatedScopes?.length) {
                notifyAgentDataInvalidated({
                  scopes: event.invalidatedScopes,
                  affectedContactIds: event.affectedContactIds,
                });
              }
              if (!isCurrentViewRun()) return;
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== currentAssistantId) return m;
                  const exists = m.toolCalls.some(
                    (t) => t.callId === event.trace.callId
                  );
                  const toolCalls = exists
                    ? m.toolCalls.map((t) =>
                        t.callId === event.trace.callId ? event.trace : t
                      )
                    : [...m.toolCalls, event.trace];
                  return { ...m, toolCalls };
                })
              );
              break;
            }
            case "artifact": {
              if (!isCurrentViewRun()) return;
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== currentAssistantId) return m;
                  const exists = m.artifacts.some(
                    (a) => a.id === event.artifact.id
                  );
                  const artifacts = exists
                    ? m.artifacts.map((a) =>
                        a.id === event.artifact.id ? event.artifact : a
                      )
                    : [...m.artifacts, event.artifact];
                  return { ...m, artifacts };
                })
              );
              break;
            }
            case "text_delta": {
              if (!isCurrentViewRun()) return;
              setLiveStatusLabel(null);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === currentAssistantId
                    ? { ...m, content: m.content + event.delta }
                    : m
                )
              );
              break;
            }
            case "done": {
              if (event.invalidatedScopes?.length) {
                notifyAgentDataInvalidated({
                  scopes: event.invalidatedScopes,
                  affectedContactIds: event.affectedContactIds,
                });
              }
              if (!isCurrentViewRun()) return;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === currentAssistantId ? event.message : m
                )
              );
              break;
            }
            case "aborted": {
              if (event.invalidatedScopes?.length) {
                notifyAgentDataInvalidated({
                  scopes: event.invalidatedScopes,
                  affectedContactIds: event.affectedContactIds,
                });
              }
              if (!isCurrentViewRun()) return;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === currentAssistantId ? event.message : m
                )
              );
              break;
            }
            case "error": {
              if (event.invalidatedScopes?.length) {
                notifyAgentDataInvalidated({
                  scopes: event.invalidatedScopes,
                  affectedContactIds: event.affectedContactIds,
                });
              }
              if (
                !event.message &&
                (event.code === "ai_consent_required" ||
                  event.code === "privacy_policy_required")
              ) {
                complianceErrorEvent = event;
                if (isCurrentViewRun()) {
                  setMessages((prev) =>
                    prev.filter(
                      (m) => m.id !== currentUserId && m.id !== currentAssistantId
                    )
                  );
                }
                break;
              }
              if (!isCurrentViewRun()) return;
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== currentAssistantId) return m;
                  if (event.message) return event.message;
                  return {
                    ...m,
                    status: "error",
                    errorMessage: event.error || "这次没连上，再试一次吧",
                    ...(event.actionLink
                      ? { links: [...m.links, event.actionLink] }
                      : {}),
                  };
                })
              );
              break;
            }
            case "ping":
              break;
          }
        };

        const res = await apiFetch(
          `/api/agent/conversations/${encodeURIComponent(convId)}/messages`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              content: trimmed,
              imageDataUrls:
                params.imageDataUrls.length > 0
                  ? params.imageDataUrls
                  : undefined,
              activeContactId:
                params.activeContactId ?? currentConv?.lastContactId ?? undefined,
              ...(params.handoffContext
                ? { handoffContext: params.handoffContext }
                : {}),
            }),
            signal: controller.signal,
          }
        );

        if (res.status === 428) {
          if (isCurrentViewRun()) {
            setMessages((prev) =>
              prev.filter(
                (m) => m.id !== currentUserId && m.id !== currentAssistantId
              )
            );
          }
          if (createdEmptyConvId) {
            const toDelete = createdEmptyConvId;
            createdEmptyConvId = null;
            if (activeConversationIdRef.current === toDelete) {
              activeConversationIdRef.current = null;
              setActiveConversation(null);
            }
            setConversations((prev) => prev.filter((c) => c.id !== toDelete));
            try {
              await apiFetch(
                `/api/agent/conversations/${encodeURIComponent(toDelete)}`,
                { method: "DELETE" }
              );
            } catch {
              // ignore cleanup failure
            }
          }
          params.onRestoreDraft?.();
          return;
        }

        if (!res.ok || !res.body) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data?.error || "这次没连上，再试一次吧");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            try {
              const event = JSON.parse(line) as AgentStreamEvent;
              applyEvent(event);
            } catch {
              // skip malformed chunk line
            }
          }
        }

        if (buffer.trim()) {
          try {
            const event = JSON.parse(buffer.trim()) as AgentStreamEvent;
            applyEvent(event);
          } catch {
            // ignore trailing non-JSON fragment
          }
        }

        if (complianceErrorEvent) {
          const ce: Extract<AgentStreamEvent, { type: "error" }> =
            complianceErrorEvent;
          let approved = false;
          if (ce.code === "privacy_policy_required") {
            approved = await requestPrivacyPolicySingleFlight(
              {
                code: "privacy_policy_required",
                error: ce.error || "请先阅读并同意隐私政策后再继续。",
                requiredVersion:
                  typeof ce.requiredVersion === "number"
                    ? ce.requiredVersion
                    : 1,
              },
              controller.signal
            ).catch(() => false);
          } else if (ce.code === "ai_consent_required") {
            approved = await requestAiConsentSingleFlight(
              {
                code: "ai_consent_required",
                error:
                  ce.error || "请先确认允许将相关内容发送至已配置的 AI 服务处理。",
                reason: ce.reason,
                requiredVersion:
                  typeof ce.requiredVersion === "number"
                    ? ce.requiredVersion
                    : 1,
                missingOrigins: Array.isArray(ce.missingOrigins)
                  ? ce.missingOrigins
                  : [],
                endpoints: Array.isArray(ce.endpoints) ? ce.endpoints : [],
              },
              controller.signal
            ).catch(() => false);
          }
          if (approved && !params._complianceRetried && !controller.signal.aborted) {
            shouldRetryAfterCompliance = true;
          } else if (!approved) {
            params.onRestoreDraft?.();
          }
        }
      } catch (err) {
        if (controller === null) {
          if (sendingRunTokenRef.current === runToken) {
            params.onRestoreDraft?.();
            showNotice(
              err instanceof Error && err.message
                ? err.message
                : "这次没连上，再试一次吧"
            );
          }
        } else if (
          activeConversationIdRef.current === convId &&
          abortControllerRef.current === controller
        ) {
          const isAbort = err instanceof Error && err.name === "AbortError";
          const assistantId = currentAssistantId;
          setMessages((prev) =>
            prev.map((m) => {
              if (assistantId && m.id !== assistantId) return m;
              if (m.status !== "streaming") return m;
              if (isAbort) {
                return { ...m, status: "aborted" };
              }
              return {
                ...m,
                status: "error",
                errorMessage:
                  err instanceof Error && err.message
                    ? err.message
                    : "这次没连上，再试一次吧",
              };
            })
          );
        }
      } finally {
        if (sendingRunTokenRef.current === runToken) {
          sendingRunTokenRef.current = null;
        }
        if (controller !== null && abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setStreaming(false);
          setStreamingMessageId(null);
          setStreamingConversationId(null);
          setLiveStatusLabel(null);
        }
        void fetchConversations();
        if (shouldRetryAfterCompliance) {
          window.setTimeout(() => {
            void sendTurnRef.current?.({ ...params, _complianceRetried: true });
          }, 0);
        }
      }
    },
    [
      activeConversation,
      contacts,
      deepseekConfigured,
      fetchConversations,
      scrollToBottom,
      showNotice,
    ]
  );
  sendTurnRef.current = sendTurn;

  const hasPendingConfirmation = useMemo(() => {
    return messages.some((m) =>
      m.artifacts.some(
        (a) =>
          a.kind === "confirmation" &&
          a.status === "pending" &&
          a.expiresAt > confirmClock
      )
    );
  }, [messages, confirmClock]);

  // Schedule exact expiry clock tick so Composer unlocks immediately when confirmation expires
  useEffect(() => {
    let earliest: number | null = null;
    for (const m of messages) {
      for (const a of m.artifacts) {
        if (
          a.kind === "confirmation" &&
          a.status === "pending" &&
          a.expiresAt > confirmClock
        ) {
          if (earliest === null || a.expiresAt < earliest) {
            earliest = a.expiresAt;
          }
        }
      }
    }
    if (earliest === null) return;
    const targetExpiresAt = earliest;
    const remaining = Math.max(0, targetExpiresAt - Date.now());
    const timer = window.setTimeout(
      () =>
        setConfirmClock((prev) =>
          Math.max(prev, Date.now(), targetExpiresAt)
        ),
      Math.min(remaining + 20, 2_147_483_647)
    );
    return () => window.clearTimeout(timer);
  }, [messages, confirmClock]);

  const boundContact = useMemo(
    () => resolveContact(contacts, activeConversation?.lastContactId),
    [contacts, activeConversation?.lastContactId]
  );
  const focusedContact = useMemo(
    () => resolveContact(contacts, focusedContactId),
    [contacts, focusedContactId]
  );

  const handleSend = useCallback(() => {
    if (!deepseekConfigured) {
      openQuickKeyModal();
      return;
    }
    if (hasPendingConfirmation) return;
    if (streamingRef.current || sendingRunTokenRef.current !== null) return;
    const text = input;
    const attached = images;
    if (!visionConfigured && attached.length > 0) return;
    if (!text.trim() && attached.length === 0) return;
    const nextContactId =
      !activeConversationIdRef.current && focusedContact?.id
        ? focusedContact.id
        : undefined;
    const handoffToSend =
      !activeConversationIdRef.current && pendingCoachHandoff
        ? pendingCoachHandoff
        : null;
    setInput("");
    setImages([]);
    if (nextContactId) {
      setFocusedContactId(null);
    }
    if (handoffToSend) {
      setPendingCoachHandoff(null);
    }
    void sendTurn({
      text,
      imageDataUrls: attached,
      activeContactId: nextContactId,
      handoffContext: handoffToSend,
      onRestoreDraft: () => {
        setInput((prev) => (prev ? prev : text));
        setImages((prev) => (prev.length > 0 ? prev : attached));
        if (nextContactId) {
          setFocusedContactId((prev) => prev ?? nextContactId);
        }
        if (handoffToSend) {
          setPendingCoachHandoff((prev) => prev ?? handoffToSend);
        }
      },
    });
  }, [
    deepseekConfigured,
    focusedContact?.id,
    hasPendingConfirmation,
    images,
    input,
    pendingCoachHandoff,
    sendTurn,
    visionConfigured,
  ]);

  const handleFillPrompt = useCallback(
    (text: string, selection?: { start: number; end: number }) => {
      setInput(text);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        if (selection) {
          el.setSelectionRange(selection.start, selection.end);
        } else {
          const end = text.length;
          el.setSelectionRange(end, end);
        }
      });
    },
    []
  );

  const handleSendPrompt = useCallback(
    (text: string) => {
      if (hasPendingConfirmation) return;
      if (streamingRef.current || sendingRunTokenRef.current !== null) return;
      const nextContactId =
        !activeConversationIdRef.current && focusedContact?.id
          ? focusedContact.id
          : undefined;
      const handoffToSend =
        !activeConversationIdRef.current && pendingCoachHandoff
          ? pendingCoachHandoff
          : null;
      if (nextContactId) {
        setFocusedContactId(null);
      }
      if (handoffToSend) {
        setPendingCoachHandoff(null);
      }
      void sendTurn({
        text,
        imageDataUrls: [],
        activeContactId: nextContactId,
        handoffContext: handoffToSend,
        onRestoreDraft: () => {
          if (nextContactId) {
            setFocusedContactId((prev) => prev ?? nextContactId);
          }
          if (handoffToSend) {
            setPendingCoachHandoff((prev) => prev ?? handoffToSend);
          }
        },
      });
    },
    [focusedContact?.id, hasPendingConfirmation, pendingCoachHandoff, sendTurn]
  );

  const resendFromUserMessage = useCallback(
    async (userMessage: UiAgentMessageView) => {
      if (
        streamingRef.current ||
        sendingRunTokenRef.current !== null ||
        hasPendingConfirmation
      ) {
        return;
      }

      const startLoadSeq = loadSeqRef.current;
      const startConvId = activeConversationIdRef.current;
      let imageDataUrls: string[] = [];

      if (userMessage.attachments && userMessage.attachments.length > 0) {
        const fetched = await fetchAttachmentDataUrls(userMessage.attachments);
        if (
          loadSeqRef.current !== startLoadSeq ||
          activeConversationIdRef.current !== startConvId
        ) {
          return;
        }
        imageDataUrls = fetched.urls;
        if (fetched.failedCount > 0 && imageDataUrls.length === 0) {
          if (!userMessage.content.trim()) {
            showNotice("原截图暂时没法读取，请重新上传后再试");
            return;
          }
          showNotice("原截图暂时没法读取，已先按文字重试");
        } else if (fetched.failedCount > 0) {
          showNotice("有部分截图没能读取，已先带上可读的部分");
        }
      } else if (
        userMessage.localPreviewUrls &&
        userMessage.localPreviewUrls.length > 0
      ) {
        imageDataUrls = userMessage.localPreviewUrls;
      }

      if (!userMessage.content.trim() && imageDataUrls.length === 0) return;

      if (!visionConfigured && imageDataUrls.length > 0) {
        showNotice("截图识别还没配置，暂时无法带图重试");
        return;
      }

      void sendTurn({
        text: userMessage.content,
        imageDataUrls,
        removeTempUserId: userMessage.id.startsWith("tmp_")
          ? userMessage.id
          : undefined,
      });
    },
    [hasPendingConfirmation, sendTurn, showNotice, visionConfigured]
  );

  const handleRegenerate = useCallback(() => {
    if (hasPendingConfirmation) return;
    if (streamingRef.current || sendingRunTokenRef.current !== null) return;
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    void resendFromUserMessage(lastUser);
  }, [hasPendingConfirmation, messages, resendFromUserMessage]);

  const handleRetryMessage = useCallback(
    (userMessage: UiAgentMessageView) => {
      if (hasPendingConfirmation) return;
      if (streamingRef.current || sendingRunTokenRef.current !== null) return;
      void resendFromUserMessage(userMessage);
    },
    [hasPendingConfirmation, resendFromUserMessage]
  );

  const handleEditResend = useCallback((userMessage: UiAgentMessageView) => {
    setInput(userMessage.content);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const end = userMessage.content.length;
      el.setSelectionRange(end, end);
    });
  }, []);

  const handleConfirmationResolved = useCallback((result: AgentConfirmResult) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === result.message.id ? result.message : m))
    );
    setConfirmClock((prev) => Math.max(prev, Date.now()));
  }, []);

  const handleConfirmationExpired = useCallback((expiresAt: number) => {
    setConfirmClock((prev) => Math.max(prev, Date.now(), expiresAt));
  }, []);

  const handleSaveQuickCue = useCallback((artifact: CoachArtifactData) => {
    setQuickCueToSave({
      mode: "coach",
      stageSnapshot: artifact.stageSnapshot,
      userGoal: null,
      resolvedInputContext:
        artifact.inputSummary?.trim() ||
        artifact.output.situationAnalysis.surfaceMeaning ||
        "问问军师记录",
      parsedTranscript: null,
      outputJson: artifact.output,
      meta: {
        usedVision: false,
        selfStyleApplied: true,
        latencyMs: 0,
        generatedAt: Date.now(),
      },
    });
    setSaveModalOpen(true);
  }, []);

  const handleRetrySocialUrl = useCallback((url: string) => {
    setInput(url);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const end = url.length;
      el.setSelectionRange(end, end);
    });
  }, []);

  const handleSwitchToImageUpload = useCallback(() => {
    openImagePickerRef.current?.();
  }, []);

  const handleLessonSaved = useCallback(
    (messageId: string, contactId: string, contactNickname: string) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          const alreadyId = `mut_lesson_${Date.now()}`;
          return {
            ...m,
            artifacts: [
              ...m.artifacts,
              {
                kind: "mutation",
                id: alreadyId,
                mutationType: "lesson_changed",
                summary: `已为「${contactNickname}」记下 1 条经验`,
                count: 1,
                link: {
                  id: `lnk_${alreadyId}`,
                  label: "查看记忆",
                  href: `seecue://contact/${encodeURIComponent(contactId)}/memory`,
                  iconKind: "memory",
                  contactId,
                  contactNickname,
                  target: {
                    view: "contact",
                    contactId,
                    openRelationDrawer: true,
                    relationTab: "memory",
                  },
                },
              },
            ],
          };
        })
      );
    },
    []
  );

  const handleNavigateTarget = useCallback(
    (target: AgentActionLinkTarget) => {
      if (target.view === "agent") {
        if (target.conversationId) {
          handleSelectConversation(target.conversationId);
        }
        return;
      }
      onNavigate(target as NavigateDetail);
    },
    [handleSelectConversation, onNavigate]
  );

  const isEmpty = messages.length === 0 && !loadingMessages;
  const needsKey = healthLoaded && !deepseekConfigured;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas">
      <AgentHeader
        title={activeConversation?.title || null}
        boundContact={boundContact}
        needsKey={needsKey}
        isEmpty={isEmpty && !activeConversation}
        onOpenHistory={() => setDrawerOpen(true)}
        onNewChat={handleNewChat}
        onSelectContact={(contactId) =>
          onNavigate({ view: "contact", contactId })
        }
      />

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
        >
          <div className="mx-auto flex min-h-full w-full max-w-[740px] flex-col px-4 pb-10 pt-6 sm:px-6">
            {loadingMessages ? (
              <div className="my-auto flex items-center justify-center gap-2 text-[13px] text-fg-subtle">
                <Loader2
                  className="size-4 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>加载对话…</span>
              </div>
            ) : isEmpty ? (
              <AgentEmptyState
                contacts={contacts}
                focusContact={focusedContact}
                coachHandoff={pendingCoachHandoff}
                composerFocused={composerFocused}
                onFillPrompt={handleFillPrompt}
                onSendPrompt={handleSendPrompt}
              />
            ) : (
              <AgentMessageList
                conversationId={activeConversation?.id ?? null}
                messages={messages}
                contacts={contacts}
                runtimePlatform={runtimePlatform}
                streamingMessageId={streamingMessageId}
                liveStatusLabel={liveStatusLabel}
                liveStep={liveStep}
                onNavigate={handleNavigateTarget}
                onRegenerate={handleRegenerate}
                onRetryMessage={handleRetryMessage}
                onEditResend={handleEditResend}
                onConfirmationResolved={handleConfirmationResolved}
                onConfirmationExpired={handleConfirmationExpired}
                onSaveQuickCue={handleSaveQuickCue}
                onLessonSaved={handleLessonSaved}
                onRetrySocialUrl={handleRetrySocialUrl}
                onSwitchToImageUpload={handleSwitchToImageUpload}
              />
            )}
          </div>
        </div>

        {!isNearBottom && !isEmpty && (
          <button
            type="button"
            aria-label="回到最新"
            onClick={() => scrollToBottom("smooth")}
            className="absolute bottom-3 left-1/2 inline-flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-line bg-elevated text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          >
            <ArrowDown className="size-4" strokeWidth={1.75} aria-hidden="true" />
            {streaming && (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 size-1.5 rounded-full bg-accent"
              />
            )}
          </button>
        )}
      </div>

      {inlineNotice && (
        <div
          role="status"
          aria-live="polite"
          className="shrink-0 bg-canvas px-4 pt-1 sm:px-6"
        >
          <p className="mx-auto w-full max-w-[740px] px-2 text-xs text-warning-fg">
            {inlineNotice}
          </p>
        </div>
      )}

      {isEmpty && focusedContact && !pendingCoachHandoff && (
        <div className="shrink-0 bg-canvas px-3 pt-1 sm:px-6">
          <div className="mx-auto flex w-full max-w-[740px] items-center px-1">
            <span className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2 text-[11px] text-fg-secondary">
              <span
                className={`flex size-3.5 shrink-0 items-center justify-center rounded-full text-[9px] font-medium ${getContactAvatarTone(focusedContact.id)}`}
                aria-hidden="true"
              >
                {getContactInitial(focusedContact.nickname)}
              </span>
              <span className="truncate">围绕「{focusedContact.nickname}」</span>
              <button
                type="button"
                aria-label="取消围绕此联系人"
                onClick={() => setFocusedContactId(null)}
                className="rounded-full p-0.5 text-fg-subtle transition-colors hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                <X className="size-3" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </span>
          </div>
        </div>
      )}

      <AgentComposer
        value={input}
        onChange={setInput}
        images={images}
        onImagesChange={setImages}
        streaming={streaming}
        hasPendingConfirmation={hasPendingConfirmation}
        deepseekConfigured={deepseekConfigured}
        visionConfigured={visionConfigured}
        textareaRef={textareaRef}
        isVisible={isVisible}
        openImagePickerRef={openImagePickerRef}
        coachHandoff={isEmpty ? pendingCoachHandoff : null}
        onDismissCoachHandoff={() => {
          setPendingCoachHandoff(null);
          setFocusedContactId(null);
        }}
        onFocusChange={setComposerFocused}
        onSend={handleSend}
        onStop={handleStop}
      />

      <ConversationsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        conversations={conversations}
        contacts={contacts}
        activeConversationId={activeConversation?.id ?? null}
        streamingConversationId={streamingConversationId}
        onSelectConversation={handleSelectConversation}
        onNewChat={handleNewChat}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
      />

      <SaveQuickCueModal
        open={saveModalOpen}
        onClose={() => {
          setSaveModalOpen(false);
          setQuickCueToSave(null);
        }}
        contacts={contacts}
        quickCue={quickCueToSave}
        onSaved={async (res) => {
          if (onQuickCueSaved) {
            await onQuickCueSaved(res);
          } else {
            notifyAgentDataInvalidated({
              scopes: ["contacts", "contact_bundle"],
              affectedContactIds: [res.contact.id],
            });
            onNavigate({
              view: "contact",
              contactId: res.contact.id,
              simulationId: res.simulation.id,
            });
          }
        }}
      />
    </div>
  );
}
