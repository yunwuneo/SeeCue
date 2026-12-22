"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  EyeOff,
  FilePlus2,
  Heart,
  Link2,
  Loader2,
  Lock,
  Megaphone,
  MonitorSmartphone,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanEye,
  ShieldAlert,
  ShieldCheck,
  ThumbsUp,
  Trash2,
  Undo2,
  UserCircle2,
  UserSearch,
  X,
  XCircle,
} from "lucide-react";
import {
  parseSocialInput,
  SOCIAL_PLATFORM_META,
  type SocialInputParseResult,
} from "@/lib/social/url-client";
import { openSettings } from "@/lib/settings-nav";
import {
  ALL_SOCIAL_SECTION_KEYS,
  type ContactRecord,
  type SelfSocialFusionDraft,
  type SocialBrowserRuntimeStatus,
  type SocialBusyJobSummary,
  type SocialCollectJobState,
  type SocialCollectWaitReason,
  type SocialMediaAnalysisSettings,
  type SocialPlatform,
  type SocialSectionKey,
  type SocialSectionResult,
  type SocialSnapshotRecord,
} from "@/types/domain";
import {
  ColdStartResultPanel,
  type ColdStartIcebreaker,
} from "./ColdStartResultPanel";
import {
  DeepDiveBadge,
  DeepDivePolicyStrip,
  MediaThumbStrip,
  VisualSummaryBlock,
} from "./social-deepdive-ui";
import {
  CollectorStepper,
  formatDuration,
  formatRelativeTime,
  getScrollBehavior,
  isSafeHttpUrl,
  PlatformBadge,
  SectionStatusBadge,
} from "./social-ui";

const AUTOBUILD_STORAGE_KEY = "newmeet.coldstart.autobuild";
const jobStorageKey = (contactId: string) => `newmeet.collector.job.${contactId}`;

const RUNNING_STATUSES = new Set([
  "launching",
  "navigating",
  "waiting_for_user",
  "collecting",
]);

function getVisibleSectionKeys(
  platform: SocialPlatform | null
): SocialSectionKey[] {
  if (!platform) {
    return ["posts", "likes", "favorites"];
  }
  return ALL_SOCIAL_SECTION_KEYS.filter(
    (key) => !SOCIAL_PLATFORM_META[platform].sections[key].hidden
  );
}

function getSnapshotDefaultIncludes(
  snap: SocialSnapshotRecord
): Record<SocialSectionKey, boolean> {
  const meta = SOCIAL_PLATFORM_META[snap.platform].sections;
  return {
    posts:
      !meta.posts.hidden &&
      Boolean(snap.sections.posts && getSectionDefaultInclude(snap.sections.posts)),
    recommends:
      !meta.recommends.hidden &&
      Boolean(
        snap.sections.recommends &&
          getSectionDefaultInclude(snap.sections.recommends)
      ),
    likes:
      !meta.likes.hidden &&
      Boolean(snap.sections.likes && getSectionDefaultInclude(snap.sections.likes)),
    favorites:
      !meta.favorites.hidden &&
      Boolean(
        snap.sections.favorites &&
          getSectionDefaultInclude(snap.sections.favorites)
      ),
  };
}

function formatSnapshotBrief(snapshot: SocialSnapshotRecord): string {
  const meta = SOCIAL_PLATFORM_META[snapshot.platform];
  const visibleKeys = getVisibleSectionKeys(snapshot.platform);
  const parts: string[] = [];
  for (const key of visibleKeys) {
    const sec = snapshot.sections[key];
    if (!sec) continue;
    if (sec.items.length > 0) {
      parts.push(`${meta.sections[key].label} ${sec.items.length}`);
    } else if (sec.status === "private") {
      parts.push(`${meta.sections[key].label} 未公开`);
    }
  }
  return parts.join(" · ");
}

interface BuiltResultState {
  snapshotId: string;
  createdTraitIds: string[];
  personaCautionNote: string;
  suggestedIcebreakers: ColdStartIcebreaker[];
  selfFusionCount?: number;
}

export type SocialCollectorOwner =
  | { type: "contact"; contact: ContactRecord }
  | { type: "self"; profileId: string; displayName: string };

interface SocialCollectorPanelProps {
  owner: SocialCollectorOwner;
  snapshots: SocialSnapshotRecord[];
  browser: SocialBrowserRuntimeStatus | null;
  browserChecking: boolean;
  browserStatusError?: string | null;
  busyOtherContact: SocialBusyJobSummary | null;
  deepDivePolicy?: SocialMediaAnalysisSettings | null;
  visionConfigured?: boolean;
  onStatusSync: (payload: {
    browser?: SocialBrowserRuntimeStatus | null;
    activeJob?: SocialCollectJobState | null;
    busyWithOtherContact?: SocialBusyJobSummary | null;
    browserStatusError?: string | null;
    browserChecking?: boolean;
  }) => void;
  onRefreshBrowser: () => void;
  onCloseBrowser: () => Promise<{ ok: boolean; error?: string }>;
  onSwitchToManual: () => void;
  onSelectContact?: (contactId: string) => void;
  onSelectSelf?: () => void;
  onRefreshBundle: () => Promise<void>;
  onBuildSuccess?: (createdTraitIds: string[]) => void;
  onSelfFusionReady?: (
    snapshot: SocialSnapshotRecord,
    draft: SelfSocialFusionDraft
  ) => void;
  onScrollToHypotheses?: () => void;
  onPreviewOpenChange?: (open: boolean) => void;
  onJobStatusChange?: (status: null | "collecting" | "waiting_for_user") => void;
  onShowNicknameToast?: (payload: {
    message: string;
    contactId: string;
    previousNickname?: string;
    appliedNickname?: string;
  }) => void;
  externalPreviewRequest?: {
    snapshot: SocialSnapshotRecord;
    nonce: number;
  } | null;
  externalRebuildRequest?: {
    snapshot: SocialSnapshotRecord;
    replaceExisting: boolean;
    nonce: number;
  } | null;
  externalFillUrlRequest?: { url: string; nonce: number } | null;
  onRebuildingChange?: (snapshotId: string | null) => void;
}

function getDefaultSectionsForPlatform(
  platform: SocialPlatform | null,
  isSelf = false
): Record<SocialSectionKey, boolean> {
  if (isSelf) {
    return { posts: true, recommends: false, likes: false, favorites: false };
  }
  if (!platform) {
    return { posts: true, recommends: false, likes: true, favorites: false };
  }
  const s = SOCIAL_PLATFORM_META[platform].sections;
  return {
    posts: s.posts.defaultSelected,
    recommends:
      s.recommends.supported && !s.recommends.hidden
        ? s.recommends.defaultSelected
        : false,
    likes: s.likes.defaultSelected,
    favorites:
      s.favorites.supported && !s.favorites.hidden
        ? s.favorites.defaultSelected
        : false,
  };
}

function normalizeUrlForMixupCheck(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    const keyParams = ["sec_uid", "uid", "user_id", "id"]
      .map((k) => {
        const v = u.searchParams.get(k);
        return v ? `${k}=${v}` : "";
      })
      .filter(Boolean)
      .join("&");
    return `${host}${path}${keyParams ? `?${keyParams}` : ""}`;
  } catch {
    return null;
  }
}

function hasAnyProfileData(snapshot: SocialSnapshotRecord): boolean {
  const p = snapshot.profile;
  return Boolean(
    p.nickname?.trim() ||
      p.handle?.trim() ||
      p.bio?.trim() ||
      p.ipLocation?.trim() ||
      p.verifiedText?.trim() ||
      p.tags.length > 0 ||
      p.stats.length > 0
  );
}

function getSectionDefaultInclude(sec: SocialSectionResult): boolean {
  return (
    sec.items.length > 0 &&
    (sec.status === "collected" || sec.status === "partial")
  );
}

function canToggleSectionInclude(sec: SocialSectionResult): boolean {
  return (
    sec.items.length > 0 &&
    sec.status !== "unsupported" &&
    sec.status !== "private" &&
    sec.status !== "empty" &&
    sec.status !== "skipped" &&
    sec.status !== "failed" &&
    sec.status !== "login_required"
  );
}

function getWaitMeta(reason?: SocialCollectWaitReason): {
  title: string;
  steps: string[];
  Icon: typeof QrCode;
} {
  if (reason === "login") {
    return {
      title: "请在弹出的内建浏览器中登录账号",
      steps: [
        "切换到已弹出的内建浏览器窗口",
        "扫码或使用手机号完成平台登录（登录态仅保存在本机）",
        "看到对方主页内容后，回到这里点击「我已完成，继续采集」",
      ],
      Icon: QrCode,
    };
  }
  if (reason === "captcha") {
    return {
      title: "平台触发了安全验证，需要你手动通过",
      steps: [
        "切换到已弹出的内建浏览器窗口",
        "手动完成滑块 / 图形验证码校验",
        "页面恢复正常后，点击「我已完成，继续采集」",
      ],
      Icon: ShieldAlert,
    };
  }
  if (reason === "single_post") {
    return {
      title: "当前打开的是单条内容页，请点进作者主页",
      steps: [
        "在弹出的内建浏览器窗口中，点击作者头像或昵称",
        "确认页面已跳转到对方的个人主页（可见作品/动态列表）",
        "回到这里点击「我已完成，继续采集」",
      ],
      Icon: UserSearch,
    };
  }
  return {
    title: "内建浏览器需要你的短暂配合",
    steps: [
      "切换到已弹出的内建浏览器窗口查看页面提示",
      "处理弹窗、验证或登录并停留到对方个人主页",
      "完成后点击「我已完成，继续采集」",
    ],
    Icon: MonitorSmartphone,
  };
}

function getErrorMeta(code?: string): {
  title: string;
  canCloseAndRetry: boolean;
  canRetry: boolean;
  canEditUrl: boolean;
} {
  switch (code) {
    case "invalid_url":
      return {
        title: "主页链接无法识别或不受支持",
        canCloseAndRetry: false,
        canRetry: false,
        canEditUrl: true,
      };
    case "profile_locked":
      return {
        title: "内建浏览器登录目录被占用",
        canCloseAndRetry: true,
        canRetry: true,
        canEditUrl: false,
      };
    case "browser_launch_failed":
      return {
        title: "启动内建浏览器失败",
        canCloseAndRetry: true,
        canRetry: true,
        canEditUrl: false,
      };
    case "window_closed":
      return {
        title: "内建浏览器窗口已关闭",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: false,
      };
    case "busy":
      return {
        title: "内建浏览器当前正忙",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: false,
      };
    case "navigation_timeout":
      return {
        title: "页面加载超时",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: true,
      };
    case "browser_unavailable":
      return {
        title: "未检测到可用的本地浏览器",
        canCloseAndRetry: false,
        canRetry: false,
        canEditUrl: false,
      };
    case "disallowed_navigation":
      return {
        title: "检测到跳转到非目标平台域名，已安全中止",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: true,
      };
    case "cancelled":
    case "browser_closed":
      return {
        title: "采集任务已取消",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: true,
      };
    default:
      return {
        title: "采集过程遇到问题",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: true,
      };
  }
}

function getPhaseLabel(phase: SocialCollectJobState["phase"], platform: SocialPlatform): string {
  const meta = SOCIAL_PLATFORM_META[platform];
  switch (phase) {
    case "launching":
      return "正在启动内建浏览器窗口…";
    case "navigating":
      return `正在打开${meta.label}主页…`;
    case "profile":
      return "正在读取主页基础资料…";
    case "posts":
      return `正在读取「${meta.sections.posts.label}」列表…`;
    case "recommends":
      return `正在读取「${meta.sections.recommends.label}」列表…`;
    case "likes":
      return `正在读取「${meta.sections.likes.label}」列表…`;
    case "favorites":
      return `正在读取「${meta.sections.favorites.label}」列表…`;
    case "selecting_media":
      return "正在智能筛选高画像价值 / 低文案作品…";
    case "capturing_media":
      return "正在截取精选作品高清画面 / 视频关键帧…";
    default:
      return "正在采集中…";
  }
}

export function SocialCollectorPanel({
  owner,
  snapshots,
  browser,
  browserChecking,
  browserStatusError,
  busyOtherContact,
  deepDivePolicy = null,
  visionConfigured = false,
  onStatusSync,
  onRefreshBrowser,
  onCloseBrowser,
  onSwitchToManual,
  onSelectContact,
  onSelectSelf,
  onRefreshBundle,
  onBuildSuccess,
  onSelfFusionReady,
  onScrollToHypotheses,
  onPreviewOpenChange,
  onJobStatusChange,
  onShowNicknameToast,
  externalPreviewRequest,
  externalRebuildRequest,
  externalFillUrlRequest,
  onRebuildingChange,
}: SocialCollectorPanelProps) {
  const isSelf = owner.type === "self";
  const ownerKey = isSelf ? "self" : owner.contact.id;
  const ownerId = isSelf ? owner.profileId : owner.contact.id;
  const contactObj = owner.type === "contact" ? owner.contact : null;

  const [inputText, setInputText] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [sections, setSections] = useState<Record<SocialSectionKey, boolean>>(() =>
    isSelf
      ? { posts: true, recommends: false, likes: false, favorites: false }
      : { posts: true, recommends: false, likes: true, favorites: false }
  );
  const [autoBuild, setAutoBuild] = useState(false);

  const [job, setJob] = useState<SocialCollectJobState | null>(null);
  const [starting, setStarting] = useState(false);
  const [actionPending, setActionPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [startError, setStartError] = useState<{
    code?: string;
    message: string;
  } | null>(null);

  // Preview & Build state
  const [previewSnapshot, setPreviewSnapshot] =
    useState<SocialSnapshotRecord | null>(null);
  const [previewExpanded, setPreviewExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<SocialSectionKey>("posts");
  const [onlyDeepDive, setOnlyDeepDive] = useState(false);
  const [includeSections, setIncludeSections] = useState<
    Record<SocialSectionKey, boolean>
  >(() =>
    isSelf
      ? { posts: true, recommends: false, likes: false, favorites: false }
      : { posts: true, recommends: false, likes: true, favorites: false }
  );
  const [excludedItemIds, setExcludedItemIds] = useState<Set<string>>(
    () => new Set()
  );
  const [expandedTabs, setExpandedTabs] = useState<
    Record<SocialSectionKey, boolean>
  >({
    posts: false,
    recommends: false,
    likes: false,
    favorites: false,
  });
  const [bioExpanded, setBioExpanded] = useState(false);
  const [supplementaryNote, setSupplementaryNote] = useState("");
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState("");
  const [buildErrorIsConfig, setBuildErrorIsConfig] = useState(false);
  const [builtResult, setBuiltResult] = useState<BuiltResultState | null>(null);

  // Nickname suggestion
  const [dismissedNicknameSnapIds, setDismissedNicknameSnapIds] = useState<
    Set<string>
  >(() => new Set());
  const [nicknameUpdating, setNicknameUpdating] = useState(false);

  // Local fallback toast only used when parent doesn't supply onShowNicknameToast
  const [localToast, setLocalToast] = useState<{
    message: string;
    contactId: string;
    previousNickname?: string;
    appliedNickname?: string;
  } | null>(null);

  // Timers & cancellation guards
  const [nowTs, setNowTs] = useState(() => Date.now());
  const waitStartedAtRef = useRef<number | null>(null);
  const deepDiveStartedAtRef = useRef<number | null>(null);
  const originalTitleRef = useRef<string | null>(null);
  const lastPlatformRef = useRef<SocialPlatform | null>(null);
  const autoBuiltIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const panelTopRef = useRef<HTMLDivElement | null>(null);
  const activeOwnerKeyRef = useRef<string>(ownerKey);
  activeOwnerKeyRef.current = ownerKey;
  const buildAbortRef = useRef<AbortController | null>(null);

  const loadSnapshotIntoPreview = useCallback(
    (snap: SocialSnapshotRecord, expanded = true) => {
      setPreviewSnapshot(snap);
      setPreviewExpanded(expanded);
      setOnlyDeepDive(false);
      setExcludedItemIds(new Set());
      setExpandedTabs({
        posts: false,
        recommends: false,
        likes: false,
        favorites: false,
      });
      setBioExpanded(false);
      setBuildError("");
      setBuildErrorIsConfig(false);
      setReplaceExisting(snap.status === "built");
      setSupplementaryNote(snap.summary?.supplementaryNote || "");

      const nextIncludes = getSnapshotDefaultIncludes(snap);
      setIncludeSections(nextIncludes);

      const firstWithItems = getVisibleSectionKeys(snap.platform).find(
        (k) => (snap.sections[k]?.items.length ?? 0) > 0
      );
      setActiveTab(firstWithItems || "posts");

      if (snap.summary && !expanded) {
        setBuiltResult({
          snapshotId: snap.id,
          createdTraitIds: snap.summary.createdTraitIds,
          personaCautionNote: snap.summary.personaCautionNote,
          suggestedIcebreakers: snap.summary.suggestedIcebreakers,
          selfFusionCount: snap.summary.selfFusion?.suggestions.length,
        });
      } else if (expanded) {
        setBuiltResult(null);
      }
    },
    []
  );

  // Load persisted auto-build preference
  useEffect(() => {
    try {
      setAutoBuild(window.localStorage.getItem(AUTOBUILD_STORAGE_KEY) === "true");
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleAutoBuild = (next: boolean) => {
    setAutoBuild(next);
    try {
      window.localStorage.setItem(AUTOBUILD_STORAGE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  };

  // Notify parent when preview panel opens/closes
  useEffect(() => {
    onPreviewOpenChange?.(Boolean(previewSnapshot && previewExpanded));
  }, [previewSnapshot, previewExpanded, onPreviewOpenChange]);

  // Show undo toast helper (delegates to parent layer when available so hidden never obscures it)
  const showToast = useCallback(
    (payload: {
      message: string;
      contactId: string;
      previousNickname?: string;
      appliedNickname?: string;
    }) => {
      if (onShowNicknameToast) {
        onShowNicknameToast(payload);
        return;
      }
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      setLocalToast(payload);
      toastTimerRef.current = window.setTimeout(() => {
        setLocalToast(null);
        toastTimerRef.current = null;
      }, 5000);
    },
    [onShowNicknameToast]
  );

  useEffect(() => {
    setLocalToast(null);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      buildAbortRef.current?.abort();
    };
  }, [ownerKey]);

  // Report current contact job status to parent segmented control
  useEffect(() => {
    if (!job || !RUNNING_STATUSES.has(job.status)) {
      onJobStatusChange?.(null);
    } else if (job.status === "waiting_for_user") {
      onJobStatusChange?.("waiting_for_user");
    } else {
      onJobStatusChange?.("collecting");
    }
  }, [job?.status, onJobStatusChange]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => {
      onJobStatusChange?.(null);
    };
  }, [onJobStatusChange]);

  // Parse input text client-side in real time
  const parseResult: SocialInputParseResult | null = useMemo(() => {
    if (!inputText.trim()) return null;
    return parseSocialInput(inputText, selectedIndex);
  }, [inputText, selectedIndex]);

  const detectedPlatform = parseResult?.parsed?.platform ?? null;

  // Apply platform defaults when switching platform
  useEffect(() => {
    if (detectedPlatform && detectedPlatform !== lastPlatformRef.current) {
      lastPlatformRef.current = detectedPlatform;
      setSections(getDefaultSectionsForPlatform(detectedPlatform, isSelf));
    } else if (!detectedPlatform) {
      lastPlatformRef.current = null;
    }
  }, [detectedPlatform, isSelf]);

  // Clamp selectedIndex when candidates shrink
  useEffect(() => {
    if (!parseResult) {
      if (selectedIndex !== 0) setSelectedIndex(0);
      return;
    }
    if (selectedIndex >= parseResult.candidates.length) {
      setSelectedIndex(0);
    }
  }, [parseResult, selectedIndex]);

  // Anti-mixup check against most recent snapshot of the same platform
  const mixupWarning = useMemo(() => {
    const parsed = parseResult?.parsed;
    if (!parsed || parsed.isShortLink) return null;
    const prevSamePlatform = snapshots.find(
      (s) => s.platform === parsed.platform
    );
    if (!prevSamePlatform) return null;
    const nextNorm = normalizeUrlForMixupCheck(parsed.cleanedUrl);
    const prevNorm = normalizeUrlForMixupCheck(
      prevSamePlatform.resolvedUrl || prevSamePlatform.sourceUrl
    );
    if (!nextNorm || !prevNorm || nextNorm === prevNorm) return null;
    const prevName =
      prevSamePlatform.profile.nickname ||
      prevSamePlatform.profile.handle ||
      "上次主页";
    return `该链接与上次采集的同平台主页「${prevName}」不同，请确认没有粘贴错账号。`;
  }, [parseResult, snapshots]);

  // Trigger build API (guarded with AbortController & activeOwnerKeyRef)
  const runBuild = useCallback(
    async (
      targetSnapshot: SocialSnapshotRecord,
      options: {
        include: Record<SocialSectionKey, boolean>;
        excludedIds: string[];
        note: string;
        replace: boolean;
      }
    ) => {
      buildAbortRef.current?.abort();
      const controller = new AbortController();
      buildAbortRef.current = controller;
      const targetOwnerKey = ownerKey;

      setBuilding(true);
      setBuildError("");
      setBuildErrorIsConfig(false);
      onRebuildingChange?.(targetSnapshot.id);
      try {
        const buildUrl = isSelf
          ? "/api/self-profile/social-collect/build"
          : `/api/contacts/${ownerId}/social-collect/build`;
        const bodyPayload = isSelf
          ? {
              snapshotId: targetSnapshot.id,
              includeSections: options.include,
              excludedItemIds: options.excludedIds,
            }
          : {
              snapshotId: targetSnapshot.id,
              includeSections: options.include,
              excludedItemIds: options.excludedIds,
              supplementaryNote: options.note.trim() || undefined,
              replaceExistingForSnapshot: options.replace,
            };

        const res = await fetch(buildUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyPayload),
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted || activeOwnerKeyRef.current !== targetOwnerKey) {
          return;
        }
        if (!res.ok) {
          throw new Error(
            data.error ||
              (isSelf ? "生成画像融合建议失败" : "生成待验证印象失败")
          );
        }
        const updatedSnap: SocialSnapshotRecord =
          data.snapshot || targetSnapshot;

        if (isSelf) {
          const fusionDraft: SelfSocialFusionDraft | undefined =
            data.fusionDraft || updatedSnap.summary?.selfFusion;
          setPreviewSnapshot(updatedSnap);
          setPreviewExpanded(false);
          setBuiltResult({
            snapshotId: updatedSnap.id,
            createdTraitIds: [],
            personaCautionNote: fusionDraft?.personaSummaryNote || "",
            suggestedIcebreakers: [],
            selfFusionCount: fusionDraft?.suggestions.length ?? 0,
          });
          await onRefreshBundle();
          if (controller.signal.aborted || activeOwnerKeyRef.current !== targetOwnerKey) {
            return;
          }
          if (fusionDraft) {
            onSelfFusionReady?.(updatedSnap, fusionDraft);
          }
        } else {
          const createdIds: string[] = Array.isArray(data.createdTraitIds)
            ? data.createdTraitIds
            : [];
          setPreviewSnapshot(updatedSnap);
          setPreviewExpanded(false);
          setBuiltResult({
            snapshotId: updatedSnap.id,
            createdTraitIds: createdIds,
            personaCautionNote: data.personaCautionNote || "",
            suggestedIcebreakers: Array.isArray(data.suggestedIcebreakers)
              ? data.suggestedIcebreakers
              : [],
          });
          await onRefreshBundle();
          if (controller.signal.aborted || activeOwnerKeyRef.current !== targetOwnerKey) {
            return;
          }
          onBuildSuccess?.(createdIds);
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          activeOwnerKeyRef.current !== targetOwnerKey ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : isSelf
              ? "生成画像融合建议失败"
              : "生成待验证印象失败";
        const isConfigError =
          msg.includes("DEEPSEEK_API_KEY") ||
          msg.includes("API Key") ||
          msg.includes("AiConfigError") ||
          msg.includes(".env.local");
        setBuildErrorIsConfig(isConfigError);
        setBuildError(msg);
        // Keep preview expanded so user never loses snapshot
        setPreviewSnapshot(targetSnapshot);
        setPreviewExpanded(true);
      } finally {
        if (
          buildAbortRef.current === controller &&
          !controller.signal.aborted &&
          activeOwnerKeyRef.current === targetOwnerKey
        ) {
          buildAbortRef.current = null;
          setBuilding(false);
          onRebuildingChange?.(null);
        }
      }
    },
    [ownerKey, ownerId, isSelf, onRefreshBundle, onBuildSuccess, onSelfFusionReady, onRebuildingChange]
  );

  // Restore job state on mount / owner switch
  useEffect(() => {
    const targetOwnerKey = ownerKey;
    setJob(null);
    setStartError(null);
    setActionError(null);
    setPreviewSnapshot(null);
    setPreviewExpanded(true);
    setOnlyDeepDive(false);
    setBuiltResult(null);
    setBuildError("");
    setBuildErrorIsConfig(false);
    setExcludedItemIds(new Set());
    setSupplementaryNote("");
    waitStartedAtRef.current = null;
    deepDiveStartedAtRef.current = null;

    let savedJobId = "";
    try {
      savedJobId = window.sessionStorage.getItem(jobStorageKey(targetOwnerKey)) || "";
    } catch {
      // ignore
    }

    const controller = new AbortController();
    onStatusSync({ browserChecking: true, browserStatusError: null });
    const url = `/api/social-collect/status?ownerType=${owner.type}&contactId=${encodeURIComponent(ownerId)}${
      savedJobId ? `&jobId=${encodeURIComponent(savedJobId)}` : ""
    }`;

    fetch(url, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("status_http_error"))))
      .then((data) => {
        if (controller.signal.aborted || activeOwnerKeyRef.current !== targetOwnerKey) {
          return;
        }
        onStatusSync({
          browser: data.browser ?? null,
          activeJob: data.activeJob || null,
          busyWithOtherContact: data.busyWithOtherContact || null,
          browserStatusError: null,
          browserChecking: false,
        });
        const restoredJob: SocialCollectJobState | null = data.job || null;
        if (!restoredJob) {
          if (savedJobId) {
            try {
              window.sessionStorage.removeItem(jobStorageKey(targetOwnerKey));
            } catch {
              // ignore
            }
          }
          return;
        }
        if (RUNNING_STATUSES.has(restoredJob.status)) {
          setJob(restoredJob);
          return;
        }
        if (savedJobId && restoredJob.jobId === savedJobId) {
          if (restoredJob.status === "completed" && restoredJob.snapshot) {
            try {
              window.sessionStorage.removeItem(jobStorageKey(targetOwnerKey));
            } catch {
              // ignore
            }
            loadSnapshotIntoPreview(restoredJob.snapshot, true);
            void onRefreshBundle();
          } else if (restoredJob.status === "failed") {
            // Keep failed job visible after refresh so Retry / Edit URL loop works
            setJob(restoredJob);
          } else {
            try {
              window.sessionStorage.removeItem(jobStorageKey(targetOwnerKey));
            } catch {
              // ignore
            }
          }
        }
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          activeOwnerKeyRef.current !== targetOwnerKey ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        onStatusSync({
          browserStatusError: "浏览器状态获取失败",
          browserChecking: false,
        });
      });

    return () => {
      controller.abort();
    };
  }, [ownerKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle job completion side effects (save snapshot refresh, preview, optional auto-build)
  const handleJobSnapshotReady = useCallback(
    (completedJob: SocialCollectJobState) => {
      const completedOwnerKey =
        completedJob.ownerType === "self" ? "self" : completedJob.contactId;
      if (activeOwnerKeyRef.current !== completedOwnerKey) return;
      try {
        window.sessionStorage.removeItem(jobStorageKey(completedOwnerKey));
      } catch {
        // ignore
      }
      const snap = completedJob.snapshot;
      if (!snap) return;
      loadSnapshotIntoPreview(snap, true);
      void onRefreshBundle();

      if (!isSelf && autoBuild && !autoBuiltIdsRef.current.has(snap.id)) {
        autoBuiltIdsRef.current.add(snap.id);
        const autoInclude = getSnapshotDefaultIncludes(snap);
        void runBuild(snap, {
          include: autoInclude,
          excludedIds: [],
          note: "",
          replace: false,
        });
      }
    },
    [autoBuild, isSelf, loadSnapshotIntoPreview, onRefreshBundle, runBuild]
  );

  // Polling when job is running OR another owner's job is active
  const isJobRunning = Boolean(job && RUNNING_STATUSES.has(job.status));
  const activeJobId = isJobRunning ? job?.jobId ?? null : null;
  const busyOtherKey = busyOtherContact
    ? `${busyOtherContact.ownerType}:${busyOtherContact.ownerId}`
    : null;

  useEffect(() => {
    if (!isJobRunning && !busyOtherKey) return;
    const targetOwnerKey = ownerKey;
    const intervalMs = isJobRunning ? 1200 : 2500;
    const controller = new AbortController();

    const timer = window.setInterval(async () => {
      if (controller.signal.aborted || activeOwnerKeyRef.current !== targetOwnerKey) {
        return;
      }
      try {
        const url = `/api/social-collect/status?ownerType=${owner.type}&contactId=${encodeURIComponent(
          ownerId
        )}${activeJobId ? `&jobId=${encodeURIComponent(activeJobId)}` : ""}`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return;
        const data = await res.json();
        if (controller.signal.aborted || activeOwnerKeyRef.current !== targetOwnerKey) {
          return;
        }
        onStatusSync({
          browser: data.browser ?? null,
          activeJob: data.activeJob || null,
          busyWithOtherContact: data.busyWithOtherContact || null,
          browserStatusError: null,
        });

        if (isJobRunning && data.job) {
          const nextJob: SocialCollectJobState = data.job;
          setJob(nextJob);
          if (!RUNNING_STATUSES.has(nextJob.status)) {
            setActionError(null);
            if (nextJob.status === "completed") {
              handleJobSnapshotReady(nextJob);
            } else if (nextJob.status === "cancelled") {
              try {
                window.sessionStorage.removeItem(jobStorageKey(targetOwnerKey));
              } catch {
                // ignore
              }
            }
          }
        }
      } catch {
        // Ignore transient network / abort poll error
      }
    }, intervalMs);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [
    isJobRunning,
    busyOtherKey,
    activeJobId,
    ownerKey,
    owner.type,
    ownerId,
    onStatusSync,
    handleJobSnapshotReady,
  ]);

  // Track deep dive phase elapsed time for anti-stall skip button
  const isInDeepDivePhase =
    isJobRunning &&
    (job?.phase === "selecting_media" || job?.phase === "capturing_media");
  useEffect(() => {
    if (isInDeepDivePhase) {
      if (deepDiveStartedAtRef.current === null) {
        deepDiveStartedAtRef.current = Date.now();
      }
    } else {
      deepDiveStartedAtRef.current = null;
    }
  }, [isInDeepDivePhase]);

  // Elapsed timer tick while running
  useEffect(() => {
    if (!isJobRunning) return;
    setNowTs(Date.now());
    const timer = window.setInterval(() => {
      setNowTs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isJobRunning]);

  // Waiting state side effects: wait timer + temporary document.title
  const isWaitingForUser = job?.status === "waiting_for_user";
  useEffect(() => {
    if (isWaitingForUser) {
      if (waitStartedAtRef.current === null) {
        waitStartedAtRef.current = Date.now();
      }
      if (originalTitleRef.current === null) {
        originalTitleRef.current = document.title;
      }
      document.title = "⏳ 需要你操作 · NewMeet";
    } else {
      waitStartedAtRef.current = null;
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
    }
  }, [isWaitingForUser]);

  useEffect(() => {
    return () => {
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
    };
  }, []);

  // Respond to external requests from SocialSnapshotHistory
  useEffect(() => {
    if (!externalPreviewRequest) return;
    loadSnapshotIntoPreview(externalPreviewRequest.snapshot, true);
    panelTopRef.current?.scrollIntoView({
      behavior: getScrollBehavior(),
      block: "nearest",
    });
  }, [externalPreviewRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!externalRebuildRequest) return;
    const snap = externalRebuildRequest.snapshot;
    loadSnapshotIntoPreview(snap, true);
    panelTopRef.current?.scrollIntoView({
      behavior: getScrollBehavior(),
      block: "start",
    });
    const rebuildInclude = getSnapshotDefaultIncludes(snap);
    void runBuild(snap, {
      include: rebuildInclude,
      excludedIds: [],
      note: snap.summary?.supplementaryNote || "",
      replace: externalRebuildRequest.replaceExisting,
    });
  }, [externalRebuildRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!externalFillUrlRequest) return;
    setInputText(externalFillUrlRequest.url);
    setSelectedIndex(0);
    setStartError(null);
    setActionError(null);
    setPreviewSnapshot(null);
    setBuiltResult(null);
    setJob(null);
    panelTopRef.current?.scrollIntoView({
      behavior: getScrollBehavior(),
      block: "start",
    });
    window.setTimeout(() => textareaRef.current?.focus(), 200);
  }, [externalFillUrlRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleStartCollect = async (overrideText?: string) => {
    const raw = (overrideText ?? inputText).trim();
    if (!raw || starting || isJobRunning || busyOtherContact) return;

    const currentParse = parseSocialInput(raw, overrideText ? 0 : selectedIndex);
    if (!currentParse.parsed) {
      setStartError({
        code: "invalid_url",
        message: currentParse.error || "请粘贴有效的抖音、小红书或微博主页链接。",
      });
      return;
    }

    if (overrideText && !inputText.trim()) {
      setInputText(raw);
    }

    const targetOwnerKey = ownerKey;
    setStarting(true);
    setStartError(null);
    setActionError(null);
    setPreviewSnapshot(null);
    setBuiltResult(null);
    setBuildError("");
    setBuildErrorIsConfig(false);

    const platform = currentParse.parsed.platform;
    const meta = SOCIAL_PLATFORM_META[platform];
    const reqSections: Record<SocialSectionKey, boolean> = {
      posts: sections.posts,
      recommends:
        meta.sections.recommends.supported && !meta.sections.recommends.hidden
          ? sections.recommends
          : false,
      likes: sections.likes,
      favorites:
        meta.sections.favorites.supported && !meta.sections.favorites.hidden
          ? sections.favorites
          : false,
    };

    try {
      const collectUrl = isSelf
        ? "/api/self-profile/social-collect"
        : `/api/contacts/${ownerId}/social-collect`;
      const res = await fetch(collectUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputText: raw,
          selectedIndex: overrideText ? 0 : currentParse.selectedIndex,
          sections: reqSections,
        }),
      });
      const data = await res.json();
      if (activeOwnerKeyRef.current !== targetOwnerKey) return;
      if (!res.ok) {
        setStartError({
          code: data.code,
          message: data.error || "启动采集任务失败",
        });
        onRefreshBrowser();
        return;
      }
      const nextJob: SocialCollectJobState = data.job;
      setJob(nextJob);
      try {
        window.sessionStorage.setItem(jobStorageKey(targetOwnerKey), nextJob.jobId);
      } catch {
        // ignore
      }
      if (browser) {
        onStatusSync({
          browser: { ...browser, windowOpen: true },
          activeJob: nextJob,
          busyWithOtherContact: null,
        });
      }
    } catch (err) {
      if (activeOwnerKeyRef.current !== targetOwnerKey) return;
      setStartError({
        message: err instanceof Error ? err.message : "网络请求失败，请稍后重试",
      });
    } finally {
      if (activeOwnerKeyRef.current === targetOwnerKey) {
        setStarting(false);
      }
    }
  };

  const handleJobAction = async (
    action: "resume" | "capture_current" | "cancel" | "skip_deep_dive"
  ) => {
    if (!job || actionPending) return;
    const targetOwnerKey = ownerKey;
    setActionPending(action);
    setActionError(null);
    setStartError(null);
    try {
      const res = await fetch(`/api/social-collect/${job.jobId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          contactId: ownerId,
          ownerType: owner.type,
        }),
      });
      const data = await res.json();
      if (activeOwnerKeyRef.current !== targetOwnerKey) return;
      if (!res.ok) {
        throw new Error(data.error || "操作失败，请重试");
      }
      const nextJob: SocialCollectJobState = data.job;
      setJob(nextJob);
      if (action === "cancel" || !RUNNING_STATUSES.has(nextJob.status)) {
        try {
          window.sessionStorage.removeItem(jobStorageKey(targetOwnerKey));
        } catch {
          // ignore
        }
        if (nextJob.status === "completed") {
          handleJobSnapshotReady(nextJob);
        }
      }
    } catch (err) {
      if (activeOwnerKeyRef.current !== targetOwnerKey) return;
      setActionError(err instanceof Error ? err.message : "发送指令失败");
    } finally {
      if (activeOwnerKeyRef.current === targetOwnerKey) {
        setActionPending(null);
      }
    }
  };

  const handleCloseBrowserAndRetry = async () => {
    const result = await onCloseBrowser();
    if (!result.ok) {
      setStartError({
        code: errorCode,
        message: result.error || "关闭内建浏览器失败，请手动关闭后重试",
      });
      return;
    }
    await handleStartCollect(inputText.trim() ? undefined : job?.inputUrl);
  };

  const handleUpdateNickname = async (nextNickname: string) => {
    if (!contactObj) return;
    const targetContactId = contactObj.id;
    const prevNickname = contactObj.nickname;
    setNicknameUpdating(true);
    try {
      const res = await fetch(`/api/contacts/${targetContactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nickname: nextNickname }),
      });
      if (!res.ok) throw new Error("更新昵称失败");
      if (activeOwnerKeyRef.current !== targetContactId) return;
      await onRefreshBundle();
      if (activeOwnerKeyRef.current !== targetContactId) return;
      showToast({
        message: `已将联系人名称更新为「${nextNickname}」`,
        contactId: targetContactId,
        previousNickname: prevNickname,
        appliedNickname: nextNickname,
      });
    } catch {
      if (activeOwnerKeyRef.current === targetContactId) {
        showToast({
          message: "更新联系人名称失败，请稍后重试",
          contactId: targetContactId,
        });
      }
    } finally {
      if (activeOwnerKeyRef.current === targetContactId) {
        setNicknameUpdating(false);
      }
    }
  };

  const handleUndoLocalNickname = async (toastData: {
    contactId: string;
    previousNickname: string;
  }) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setLocalToast(null);
    try {
      const res = await fetch(`/api/contacts/${toastData.contactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nickname: toastData.previousNickname }),
      });
      if (res.ok && activeOwnerKeyRef.current === toastData.contactId) {
        await onRefreshBundle();
        showToast({
          message: `已恢复为「${toastData.previousNickname}」`,
          contactId: toastData.contactId,
        });
      }
    } catch {
      // ignore
    }
  };

  const toggleExcludeItem = (itemId: string) => {
    setExcludedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  // Compute live inclusion summary for preview build bar
  const buildSummaryText = useMemo(() => {
    if (!previewSnapshot) return "";
    const meta = SOCIAL_PLATFORM_META[previewSnapshot.platform];
    const visibleKeys = getVisibleSectionKeys(previewSnapshot.platform);
    const parts: string[] = [];
    if (hasAnyProfileData(previewSnapshot)) parts.push("主页资料");
    let totalItems = 0;
    let deepDiveItemsCount = 0;
    for (const key of visibleKeys) {
      if (!includeSections[key]) continue;
      const keptItems = (previewSnapshot.sections[key]?.items || []).filter(
        (it) => !excludedItemIds.has(it.id)
      );
      if (keptItems.length > 0) {
        totalItems += keptItems.length;
        deepDiveItemsCount += keptItems.filter(
          (it) => it.media?.selectedForDeepDive
        ).length;
        parts.push(`${meta.sections[key].label} ${keptItems.length} 条`);
      }
    }
    if (!isSelf && supplementaryNote.trim()) parts.push("补充备注");
    if (parts.length === 0) {
      return isSelf
        ? "当前未勾选任何有效内容，请至少保留一项作品或主页资料"
        : "当前未勾选任何有效内容，请至少保留一项或填写补充备注";
    }
    const deepDiveSuffix =
      deepDiveItemsCount > 0 ? `，其中 ${deepDiveItemsCount} 条含视觉深挖` : "";
    if (isSelf) {
      return totalItems > 0
        ? `将基于 ${parts.join(" + ")} 生成融合建议（共 ${totalItems} 条内容${deepDiveSuffix}）`
        : `将基于 ${parts.join(" + ")} 生成融合建议`;
    }
    return totalItems > 0
      ? `将基于 ${parts.join(" + ")} 生成（共 ${totalItems} 条内容${deepDiveSuffix}），全部标记为待验证印象`
      : `将基于 ${parts.join(" + ")} 生成，全部标记为待验证印象`;
  }, [previewSnapshot, includeSections, excludedItemIds, supplementaryNote, isSelf]);

  const canSubmitBuild = useMemo(() => {
    if (!previewSnapshot || building) return false;
    if (hasAnyProfileData(previewSnapshot)) return true;
    if (supplementaryNote.trim()) return true;
    return getVisibleSectionKeys(previewSnapshot.platform).some(
      (k) =>
        includeSections[k] &&
        (previewSnapshot.sections[k]?.items || []).some(
          (it) => !excludedItemIds.has(it.id)
        )
    );
  }, [previewSnapshot, building, includeSections, excludedItemIds, supplementaryNote]);

  // Determine high-level view state
  const showErrorCard = Boolean(
    startError ||
      (job &&
        (job.status === "failed" || job.status === "cancelled") &&
        !previewSnapshot)
  );
  const errorCode = startError?.code ?? job?.errorCode;
  const errorMessage =
    startError?.message ?? job?.errorMessage ?? "采集未完成，请重试。";
  const errorMeta = getErrorMeta(errorCode);

  const latestSnapshot = snapshots[0] ?? null;
  const isBrowserUnavailable = Boolean(browser && !browser.available);

  const resetToIdle = () => {
    setJob(null);
    setStartError(null);
    setActionError(null);
    setPreviewSnapshot(null);
    setPreviewExpanded(true);
    setBuiltResult(null);
    setBuildError("");
    setBuildErrorIsConfig(false);
    window.setTimeout(() => textareaRef.current?.focus(), 100);
  };

  return (
    <div ref={panelTopRef} className="space-y-4">
      {/* 1. Running / Waiting State */}
      {job && RUNNING_STATUSES.has(job.status) ? (
        <div className="space-y-3 motion-safe:animate-fade-up">
          {/* Collapsed single-line target bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <PlatformBadge platform={job.platform} />
              <span
                className="max-w-[260px] truncate font-mono text-[11px] text-fg-secondary"
                title={job.resolvedUrl || job.inputUrl}
              >
                {job.resolvedUrl || job.inputUrl}
              </span>
              <span className="hidden text-[11px] text-fg-subtle sm:inline">
                {getVisibleSectionKeys(job.platform)
                  .filter((k) => job.requestedSections[k])
                  .map((k) => SOCIAL_PLATFORM_META[job.platform].sections[k].label)
                  .join(" / ") || "仅资料"}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="tabular-nums text-[11px] text-fg-muted"
              >
                已用时 {formatDuration(nowTs - job.startedAt)}
              </span>
              {job.status !== "waiting_for_user" && (
                <button
                  type="button"
                  disabled={actionPending === "cancel"}
                  onClick={() => handleJobAction("cancel")}
                  className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[11px] text-fg-muted transition-colors hover:border-danger-border hover:text-danger-fg disabled:opacity-50"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                  取消
                </button>
              )}
            </div>
          </div>

          {/* Dynamic step grid stepper (7 steps for Douyin, 6 for others) */}
          <CollectorStepper job={job} />

          {/* Waiting for user guide card */}
          {job.status === "waiting_for_user" ? (
            (() => {
              const waitMeta = getWaitMeta(job.waitReason);
              const WaitIcon = waitMeta.Icon;
              const waitedMs =
                waitStartedAtRef.current !== null
                  ? nowTs - waitStartedAtRef.current
                  : 0;
              const waitedTooLong = waitedMs > 5 * 60 * 1000;

              return (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-lg border border-line bg-surface p-4 text-xs motion-safe:animate-fade-up"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-fg-secondary">
                        <WaitIcon className="h-4 w-4" strokeWidth={1.75} />
                        <span
                          className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-warning-fg"
                          aria-hidden="true"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <div className="font-medium text-fg">
                          {waitMeta.title}
                        </div>
                        {job.waitMessage && (
                          <p className="text-[11px] leading-relaxed text-fg-muted">
                            {job.waitMessage}
                          </p>
                        )}
                        <ol className="list-inside list-decimal space-y-0.5 pt-0.5 text-[11px] leading-relaxed text-fg-secondary">
                          {waitMeta.steps.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    </div>
                    <div
                      aria-hidden="true"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[11px] tabular-nums text-fg-secondary"
                    >
                      <span className="size-1.5 rounded-full bg-warning-fg" aria-hidden="true" />
                      已等待 {formatDuration(waitedMs)}
                    </div>
                  </div>

                  {waitedTooLong && (
                    <div className="mt-3 rounded-md border border-line bg-surface-2/60 px-3 py-1.5 text-[11px] text-fg-secondary">
                      已等待超过 5 分钟，任务仍保持活跃不会自动超时中止；如果该页面无法继续，也可以直接点击「直接采集当前页面」。
                    </div>
                  )}

                  <div className="mt-3.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(actionPending)}
                      onClick={() => handleJobAction("resume")}
                      className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-on-accent transition-colors hover:bg-accent-strong disabled:opacity-50"
                    >
                      {actionPending === "resume" ? (
                        <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" strokeWidth={1.75} />
                      ) : (
                        <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                      我已完成，继续采集
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(actionPending)}
                      onClick={() => handleJobAction("capture_current")}
                      className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-hover-subtle px-3 py-2 text-xs font-medium text-fg-secondary transition-colors hover:bg-hover-strong disabled:opacity-50"
                    >
                      {actionPending === "capture_current" && (
                        <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" strokeWidth={1.75} />
                      )}
                      直接采集当前页面
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(actionPending)}
                      onClick={() => handleJobAction("cancel")}
                      className="ml-auto rounded-md px-3 py-2 text-xs text-fg-muted transition hover:text-danger-fg disabled:opacity-50"
                    >
                      取消任务
                    </button>
                  </div>
                </div>
              );
            })()
          ) : (
            (() => {
              const isDeepDive =
                job.phase === "selecting_media" || job.phase === "capturing_media";
              const mp = job.mediaCaptureProgress;
              const deepDiveElapsedMs =
                deepDiveStartedAtRef.current !== null
                  ? nowTs - deepDiveStartedAtRef.current
                  : 0;
              const canSkipDeepDive =
                isDeepDive &&
                (job.phase === "capturing_media" || deepDiveElapsedMs >= 20000);
              const progressPct =
                mp && mp.total > 0
                  ? Math.min(100, Math.round((mp.captured / mp.total) * 100))
                  : null;

              return (
                <div
                  className={`relative overflow-hidden rounded-lg border px-3.5 py-2.5 text-xs ${
                    isDeepDive
                      ? "border-accent/35 bg-accent/[0.08] text-accent-fg"
                      : "border-accent/25 bg-accent/[0.05] text-fg-secondary"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {isDeepDive ? (
                        <ScanEye className="h-3.5 w-3.5 shrink-0 text-accent-fg motion-safe:animate-pulse" strokeWidth={1.75} />
                      ) : (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 text-accent-fg motion-safe:animate-spin" strokeWidth={1.75} />
                      )}
                      <span className="truncate">
                        {getPhaseLabel(job.phase, job.platform)}
                      </span>
                      {isDeepDive && mp && mp.total > 0 && (
                        <span className="shrink-0 tabular-nums text-accent-fg/90">
                          （{mp.captured}/{mp.total} 条
                          {mp.framesCaptured > 0
                            ? ` · 已抓 ${mp.framesCaptured} 帧`
                            : ""}
                          ）
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isDeepDive && mp?.currentItemTitle && (
                        <span className="hidden max-w-[240px] truncate text-[11px] text-accent-fg/75 md:inline">
                          {mp.currentItemTitle}
                        </span>
                      )}
                      {!isDeepDive && job.logs.length > 0 && (
                        <span className="hidden max-w-[320px] truncate text-[11px] text-fg-muted md:inline">
                          {job.logs[job.logs.length - 1].text}
                        </span>
                      )}
                      {canSkipDeepDive && (
                        <button
                          type="button"
                          disabled={actionPending === "skip_deep_dive"}
                          onClick={() => handleJobAction("skip_deep_dive")}
                          className="rounded-md border border-accent/40 bg-accent/15 px-2.5 py-1 text-[11px] font-medium text-accent-fg transition-colors hover:bg-accent/25 disabled:opacity-50"
                        >
                          {actionPending === "skip_deep_dive"
                            ? "正在跳过…"
                            : "跳过深挖，直接完成"}
                        </button>
                      )}
                    </div>
                  </div>
                  {isDeepDive && (
                    <div
                      role="progressbar"
                      aria-label="视觉深挖进度"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressPct ?? undefined}
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-hover"
                    >
                      <div
                        className={`h-full bg-accent motion-safe:transition-[width] duration-500 ${
                          progressPct === null
                            ? "w-1/3 motion-safe:animate-pulse"
                            : ""
                        }`}
                        style={
                          progressPct !== null
                            ? { width: `${Math.max(8, progressPct)}%` }
                            : undefined
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })()
          )}

          {/* Inline action error visible during running / waiting states */}
          {(actionError || startError) && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-xs text-fg-secondary"
            >
              <div className="flex items-start gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-danger-fg" aria-hidden="true" />
                <span>{actionError || startError?.message}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  setStartError(null);
                }}
                aria-label="关闭错误提示"
                className="shrink-0 rounded p-0.5 text-fg-subtle transition hover:bg-hover hover:text-fg-secondary"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          )}

          {/* Collapsible real-time log stream */}
          {job.logs.length > 0 && (
            <details className="rounded-lg border border-line bg-surface-2/70 px-3 py-2 text-[11px]">
              <summary className="cursor-pointer select-none font-medium tabular-nums text-fg-muted hover:text-fg-secondary">
                实时采集日志（{job.logs.length} 条）
              </summary>
              <div className="mt-2 max-h-40 space-y-1 overflow-y-auto border-t border-line pt-2 font-mono text-[10px]">
                {job.logs.map((entry, idx) => (
                  <div
                    key={`${entry.ts}-${idx}`}
                    className={
                      entry.level === "error"
                        ? "text-danger-fg"
                        : entry.level === "warn"
                          ? "text-warning-fg"
                          : "text-fg-muted"
                    }
                  >
                    <span className="mr-2 tabular-nums text-fg-subtle">
                      {new Date(entry.ts).toLocaleTimeString("zh-CN", {
                        hour12: false,
                      })}
                    </span>
                    {entry.text}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      ) : previewSnapshot ? (
        /* 2. Preview / Building / Built State */
        <div className="space-y-4 motion-safe:animate-fade-up">
          {/* Built success bar */}
          {builtResult && !previewExpanded && (
            <div className="space-y-3">
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
                  isSelf
                    ? "border-accent/35 bg-accent/10 text-accent-fg"
                    : "border-success-border bg-success-bg text-success-fg"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <CheckCircle2
                    strokeWidth={1.75}
                    className={`h-4 w-4 shrink-0 ${
                      isSelf ? "text-accent-fg" : "text-success-fg"
                    }`}
                  />
                  <span className="font-medium tabular-nums">
                    {isSelf
                      ? `已生成 ${builtResult.selfFusionCount ?? 0} 条画像融合建议`
                      : `已生成 ${builtResult.createdTraitIds.length} 条待验证印象`}
                  </span>
                  {(() => {
                    const brief = formatSnapshotBrief(previewSnapshot);
                    return brief ? (
                      <span
                        className={`text-[11px] ${
                          isSelf ? "text-accent-fg/80" : "text-success-fg/80"
                        }`}
                      >
                        · {brief}
                      </span>
                    ) : null;
                  })()}
                  {onScrollToHypotheses && (
                    <button
                      type="button"
                      onClick={onScrollToHypotheses}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-opacity ${
                        isSelf
                          ? "bg-accent/20 text-accent-fg hover:bg-accent/30"
                          : "bg-success-bg text-success-fg hover:opacity-85"
                      }`}
                    >
                      {isSelf ? "去审阅" : "查看"} <ArrowDown className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewExpanded(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2/60 px-2.5 py-1 text-[11px] text-fg-secondary hover:bg-hover"
                  >
                    展开采集记录
                    <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={resetToIdle}
                    className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent/10 px-2.5 py-1 text-[11px] font-medium text-accent-fg hover:bg-accent/20"
                  >
                    <Link2 className="h-3 w-3" strokeWidth={1.75} />
                    再采集一个主页
                  </button>
                </div>
              </div>

              {!isSelf && (
                <ColdStartResultPanel
                  personaCautionNote={builtResult.personaCautionNote}
                  suggestedIcebreakers={builtResult.suggestedIcebreakers}
                />
              )}
            </div>
          )}

          {/* Expanded Snapshot Preview */}
          {previewExpanded && (
            <div className="space-y-4 rounded-lg border border-line bg-surface-2/60 p-4">
              {/* Account Header */}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  {/* First-char avatar (no remote hotlink images) */}
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-surface text-lg font-medium text-fg-secondary">
                    {(() => {
                      const displayName = (
                        previewSnapshot.profile.nickname ||
                        previewSnapshot.profile.handle ||
                        ""
                      ).trim();
                      if (!displayName) return "TA";
                      return (Array.from(displayName)[0] ?? "TA").toUpperCase();
                    })()}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-semibold text-fg">
                        {previewSnapshot.profile.nickname ||
                          previewSnapshot.profile.handle ||
                          "未识别昵称"}
                      </h3>
                      <PlatformBadge platform={previewSnapshot.platform} />
                      {previewSnapshot.profile.ipLocation && (
                        <span className="rounded bg-hover px-1.5 py-0.5 text-[10px] text-fg-muted">
                          {previewSnapshot.profile.ipLocation}
                        </span>
                      )}
                      {previewSnapshot.profile.verifiedText && (
                        <span className="rounded border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[10px] text-accent-fg">
                          {previewSnapshot.profile.verifiedText}
                        </span>
                      )}
                    </div>

                    {previewSnapshot.profile.handle &&
                      previewSnapshot.profile.handle !==
                        previewSnapshot.profile.nickname && (
                        <div className="text-[11px] text-fg-subtle">
                          {previewSnapshot.profile.handle}
                        </div>
                      )}

                    {previewSnapshot.profile.bio && (
                      <div className="text-xs leading-relaxed text-fg-secondary">
                        <p className={bioExpanded ? "" : "line-clamp-2"}>
                          {previewSnapshot.profile.bio}
                        </p>
                        {previewSnapshot.profile.bio.length > 72 && (
                          <button
                            type="button"
                            onClick={() => setBioExpanded((v) => !v)}
                            className="mt-0.5 text-[11px] text-accent-fg hover:opacity-80"
                          >
                            {bioExpanded ? "收起简介" : "展开全文"}
                          </button>
                        )}
                      </div>
                    )}

                    {previewSnapshot.profile.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {previewSnapshot.profile.tags.map((tag, i) => (
                          <span
                            key={i}
                            className="rounded-md bg-hover px-1.5 py-0.5 text-[10px] text-fg-secondary"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5 text-[11px] text-fg-subtle">
                  {isSafeHttpUrl(
                    previewSnapshot.resolvedUrl || previewSnapshot.sourceUrl
                  ) && (
                    <a
                      href={
                        previewSnapshot.resolvedUrl || previewSnapshot.sourceUrl
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-hover-subtle px-2.5 py-1 text-[11px] text-fg-secondary transition-colors hover:border-accent/45 hover:text-fg"
                    >
                      打开原主页
                      <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                    </a>
                  )}
                  <span className="tabular-nums">
                    采集于 {formatRelativeTime(previewSnapshot.createdAt)}
                  </span>
                </div>
              </div>

              {/* Nickname suggestion strip (contact mode only) */}
              {!isSelf &&
                contactObj &&
                previewSnapshot.profile.nickname?.trim() &&
                previewSnapshot.profile.nickname.trim() !==
                  contactObj.nickname.trim() &&
                !dismissedNicknameSnapIds.has(previewSnapshot.id) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/30 bg-accent/[0.06] px-3 py-2 text-xs text-fg-secondary">
                    <span>
                      联系人名称是「{contactObj.nickname}」，改为「
                      <span className="font-semibold text-fg">
                        {previewSnapshot.profile.nickname.trim()}
                      </span>
                      」？
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={nicknameUpdating}
                        onClick={() =>
                          handleUpdateNickname(
                            previewSnapshot.profile.nickname!.trim()
                          )
                        }
                        className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:bg-accent-strong disabled:opacity-50"
                      >
                        {nicknameUpdating ? "更新中…" : "使用"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDismissedNicknameSnapIds((prev) => {
                            const next = new Set(prev);
                            next.add(previewSnapshot.id);
                            return next;
                          })
                        }
                        className="rounded-md border border-line px-2.5 py-1 text-[11px] text-fg-muted hover:text-fg-secondary"
                      >
                        忽略
                      </button>
                    </div>
                  </div>
                )}

              {/* Stats tiles */}
              {previewSnapshot.profile.stats.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {previewSnapshot.profile.stats.map((st, idx) => (
                    <div
                      key={`${st.label}-${idx}`}
                      className="rounded-md border border-line bg-surface px-3 py-1.5"
                    >
                      <div className="text-[10px] text-fg-subtle">{st.label}</div>
                      <div className="text-xs font-semibold tabular-nums text-fg">
                        {st.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Warning banner ONLY for real errors / login_required (never for private or empty) */}
              {(() => {
                const warningSections = getVisibleSectionKeys(
                  previewSnapshot.platform
                )
                  .map((key) => ({
                    key,
                    label:
                      SOCIAL_PLATFORM_META[previewSnapshot.platform].sections[
                        key
                      ].label,
                    sec: previewSnapshot.sections[key],
                  }))
                  .filter(
                    ({ sec }) =>
                      sec &&
                      (sec.status === "failed" ||
                        sec.status === "login_required")
                  );
                if (warningSections.length === 0) return null;
                return (
                  <div className="flex items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[11px] text-fg-secondary">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                    <span>
                      部分板块没读到：
                      {warningSections
                        .map(
                          (w) =>
                            `${w.label}（${
                              w.sec.status === "login_required"
                                ? "需登录"
                                : "采集失败"
                            }）`
                        )
                        .join("、")}
                      ，可重新采集或先基于已读取内容整理印象。
                    </span>
                  </div>
                );
              })()}

              {/* Section Tabs & Controls (locked while building) */}
              <fieldset disabled={building} className="min-w-0 space-y-4">
              <div className="space-y-3">
                <div className="flex flex-nowrap gap-2 overflow-x-auto border-b border-line pb-2.5">
                  {getVisibleSectionKeys(previewSnapshot.platform).map((key) => {
                    const sec = previewSnapshot.sections[key];
                    const label =
                      SOCIAL_PLATFORM_META[previewSnapshot.platform].sections[
                        key
                      ].label;
                    const active = activeTab === key;
                    const allowInclude = canToggleSectionInclude(sec);
                    const keptCount = sec.items.filter(
                      (it) => !excludedItemIds.has(it.id)
                    ).length;

                    return (
                      <div
                        key={key}
                        className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                          active
                            ? "border-accent/50 bg-accent/15 text-fg"
                            : "border-line bg-surface text-fg-muted hover:text-fg-secondary"
                        }`}
                      >
                        {allowInclude && (
                          <input
                            type="checkbox"
                            checked={includeSections[key]}
                            onChange={(e) =>
                              setIncludeSections((prev) => ({
                                ...prev,
                                [key]: e.target.checked,
                              }))
                            }
                            aria-label={`纳入${label}参与整理印象`}
                            title="勾选后纳入待验证印象生成"
                            className="h-3.5 w-3.5 cursor-pointer rounded border-line-strong bg-surface-2 accent-accent disabled:cursor-not-allowed"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab(key);
                            setOnlyDeepDive(false);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          {key === "recommends" && (
                            <ThumbsUp className="h-3 w-3 shrink-0 text-accent-fg" strokeWidth={1.75} />
                          )}
                          <span className="font-medium">{label}</span>
                          <span className="tabular-nums text-[11px] opacity-75">
                            {keptCount !== sec.items.length
                              ? `${keptCount}/${sec.items.length}`
                              : sec.items.length}
                          </span>
                          <SectionStatusBadge
                            status={sec.status}
                            className={
                              sec.status === "collected"
                                ? "hidden sm:inline-flex"
                                : ""
                            }
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Active Section Signal Explanation & Content */}
                {(() => {
                  const visibleKeys = getVisibleSectionKeys(
                    previewSnapshot.platform
                  );
                  const safeActiveTab = visibleKeys.includes(activeTab)
                    ? activeTab
                    : "posts";
                  const sec = previewSnapshot.sections[safeActiveTab];
                  const isRecommend = safeActiveTab === "recommends";
                  const isPref =
                    safeActiveTab === "likes" || safeActiveTab === "favorites";
                  const secLabel =
                    SOCIAL_PLATFORM_META[previewSnapshot.platform].sections[
                      safeActiveTab
                    ].label;
                  const allowInclude = canToggleSectionInclude(sec);
                  const sectionExcludedFromBuild =
                    allowInclude && !includeSections[safeActiveTab];
                  const deepDiveInSection = sec.items.filter(
                    (it) => it.media?.selectedForDeepDive
                  ).length;
                  const filteredItems =
                    onlyDeepDive && deepDiveInSection > 0
                      ? sec.items.filter((it) => it.media?.selectedForDeepDive)
                      : sec.items;
                  const showAll = expandedTabs[safeActiveTab];
                  const visibleItems = showAll
                    ? filteredItems
                    : filteredItems.slice(0, 6);

                  return (
                    <div className="space-y-3">
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-[11px] ${
                          isRecommend
                            ? "border-accent/35 bg-accent/12 text-accent-fg"
                            : isPref
                              ? "border-accent/25 bg-accent/[0.06] text-accent-fg"
                              : "border-line bg-hover-subtle text-fg-muted"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {isRecommend ? (
                            <ThumbsUp className="h-3.5 w-3.5 shrink-0 text-accent-fg" strokeWidth={1.75} />
                          ) : safeActiveTab === "likes" ? (
                            <Heart className="h-3.5 w-3.5 shrink-0 text-accent-fg" strokeWidth={1.75} />
                          ) : safeActiveTab === "favorites" ? (
                            <Bookmark className="h-3.5 w-3.5 shrink-0 text-accent-fg" strokeWidth={1.75} />
                          ) : (
                            <Megaphone className="h-3.5 w-3.5 shrink-0 text-fg-muted" strokeWidth={1.75} />
                          )}
                          <span>
                            {isRecommend
                              ? "推荐 = 主动公开背书的作品，属于较强的兴趣与价值共鸣信号"
                              : isPref
                                ? `${secLabel} = 被动偏好与实用诉求信号，更接近真实兴趣`
                                : `${secLabel} = 公开展示面（可能经过人设包装）`}
                          </span>
                        </div>
                        {deepDiveInSection > 0 && (
                          <button
                            type="button"
                            aria-pressed={onlyDeepDive}
                            onClick={() => setOnlyDeepDive((v) => !v)}
                            className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium tabular-nums transition-colors ${
                              onlyDeepDive
                                ? "border-accent/50 bg-accent/20 text-accent-fg"
                                : "border-accent/30 bg-accent/10 text-accent-fg hover:bg-accent/15"
                            }`}
                          >
                            <ScanEye className="h-2.5 w-2.5 text-accent-fg" strokeWidth={1.75} />
                            仅看深挖 ({deepDiveInSection})
                          </button>
                        )}
                      </div>

                      {sectionExcludedFromBuild && (
                        <div className="flex items-center gap-2 rounded-md border border-dashed border-line-strong bg-hover-subtle px-3 py-1.5 text-[11px] text-fg-muted">
                          <EyeOff className="h-3.5 w-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} />
                          <span>此板块未纳入本次整理印象</span>
                        </div>
                      )}

                      {sec.items.length === 0 ? (
                        <div
                          className={`flex flex-col items-center justify-center rounded-lg border px-4 py-8 text-center text-xs text-fg-muted ${
                            sec.status === "private"
                              ? "border-line bg-hover-subtle"
                              : "border-dashed border-line"
                          }`}
                        >
                          {sec.status === "private" ? (
                            <Lock className="mb-2 h-5 w-5 text-fg-muted" strokeWidth={1.75} />
                          ) : sec.status === "login_required" ? (
                            <Lock className="mb-2 h-5 w-5 text-warning-fg/80" strokeWidth={1.75} />
                          ) : sec.status === "failed" ? (
                            <XCircle className="mb-2 h-5 w-5 text-danger-fg/80" strokeWidth={1.75} />
                          ) : (
                            <AlertCircle className="mb-2 h-5 w-5 text-fg-subtle" strokeWidth={1.75} />
                          )}
                          <div className="font-medium text-fg-secondary">
                            {sec.status === "private"
                              ? sec.statusMessage ||
                                `对方未公开「${secLabel}」列表（隐私设置不可见）`
                              : `${secLabel}：${
                                  sec.status === "unsupported"
                                    ? "该平台不支持查看此板块"
                                    : sec.status === "login_required"
                                      ? "需要登录后才能读取此板块"
                                      : sec.status === "skipped"
                                        ? "本次采集未勾选此板块"
                                        : sec.status === "failed"
                                          ? "读取该板块失败"
                                          : "暂未读取到内容"
                                }`}
                          </div>
                          {sec.status === "private" ? (
                            <p className="mt-1 max-w-md text-[11px] text-fg-subtle">
                              这属于对方的正常隐私设置，不是采集错误，不影响其他板块整理印象。
                            </p>
                          ) : (
                            sec.statusMessage && (
                              <p className="mt-1 max-w-md text-[11px] text-fg-subtle">
                                {sec.statusMessage}
                              </p>
                            )
                          )}
                        </div>
                      ) : (
                        <>
                          <div
                            className={`grid gap-2.5 transition-opacity sm:grid-cols-2 xl:grid-cols-3 ${
                              sectionExcludedFromBuild ? "opacity-50" : ""
                            }`}
                          >
                            {visibleItems.map((item) => {
                              const excluded = excludedItemIds.has(item.id);
                              const media = item.media;
                              const isDeepDiveItem = Boolean(
                                media?.selectedForDeepDive
                              );
                              const selectionReason =
                                media?.selectionReason ||
                                media?.selectionReasons?.[0];
                              const hasCapturedMedia = Boolean(
                                (media?.capturedMedia?.length ?? 0) > 0 ||
                                  (media?.capturedAssetIds?.length ?? 0) > 0
                              );
                              const insight =
                                previewSnapshot.visualInsights?.[item.id];

                              return (
                                <div
                                  key={item.id}
                                  className={`group relative flex flex-col justify-between gap-2 rounded-lg border p-3 text-xs transition-colors ${
                                    excluded
                                      ? "border-dashed border-line bg-hover-subtle"
                                      : isDeepDiveItem
                                        ? "border-accent/35 bg-accent/[0.04] hover:border-accent/55"
                                        : "border-line bg-surface hover:border-line-strong"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleExcludeItem(item.id)}
                                    title={
                                      excluded
                                        ? "恢复纳入整理印象"
                                        : "剔除此条噪声内容"
                                    }
                                    className={`absolute right-2 top-2 z-10 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition ${
                                      excluded
                                        ? "border-success-border bg-success-bg text-success-fg opacity-100 hover:opacity-85"
                                        : "border-line bg-surface-2/90 text-fg-muted opacity-100 hover:border-danger-border hover:text-danger-fg focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                                    }`}
                                  >
                                    {excluded ? (
                                      <>
                                        <Undo2 className="h-2.5 w-2.5" strokeWidth={1.75} />
                                        <span>恢复</span>
                                      </>
                                    ) : (
                                      <>
                                        <Trash2 className="h-2.5 w-2.5" strokeWidth={1.75} />
                                        <span>剔除</span>
                                      </>
                                    )}
                                  </button>

                                  <div
                                    className={`space-y-2 pr-12 ${
                                      excluded ? "opacity-45" : ""
                                    }`}
                                  >
                                    {isDeepDiveItem && (
                                      <div className="flex flex-wrap items-start gap-1.5">
                                        {selectionReason && (
                                          <DeepDiveBadge
                                            reason={selectionReason}
                                            reasonText={media?.selectionNote}
                                            disabled={excluded}
                                          />
                                        )}
                                        {media?.captureStatus ===
                                          "degraded_cover_only" && (
                                          <span className="inline-flex items-center rounded-md border border-warning-border bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium text-warning-fg">
                                            仅封面
                                          </span>
                                        )}
                                        {media?.captureStatus === "failed" && (
                                          <span className="inline-flex items-center rounded-md border border-danger-border bg-danger-bg px-1.5 py-0.5 text-[10px] font-medium text-danger-fg">
                                            抓图失败
                                          </span>
                                        )}
                                      </div>
                                    )}

                                    {item.title && (
                                      <div
                                        className={`line-clamp-2 font-medium ${
                                          excluded
                                            ? "text-fg-subtle line-through"
                                            : "text-fg"
                                        }`}
                                      >
                                        {item.title}
                                      </div>
                                    )}
                                    {item.text && item.text !== item.title && (
                                      <p
                                        className={`line-clamp-3 text-[11px] leading-relaxed ${
                                          excluded
                                            ? "text-fg-subtle line-through"
                                            : "text-fg-muted"
                                        }`}
                                      >
                                        {item.text}
                                      </p>
                                    )}
                                  </div>

                                  {hasCapturedMedia && (
                                    <MediaThumbStrip
                                      capturedMedia={media?.capturedMedia}
                                      capturedAssetIds={media?.capturedAssetIds}
                                      itemTitle={item.title || item.text}
                                      visualSummary={
                                        insight?.insight.visualSummary
                                      }
                                      max={4}
                                      size="sm"
                                      dimmed={excluded}
                                    />
                                  )}

                                  {!excluded && isDeepDiveItem && (
                                    <VisualSummaryBlock
                                      insight={insight}
                                      hasCapturedMedia={hasCapturedMedia}
                                      visionConfigured={visionConfigured}
                                    />
                                  )}

                                  {excluded && isDeepDiveItem && (
                                    <div className="text-[10px] text-fg-subtle">
                                      已剔除：不参与整理印象，也不会送去视觉分析
                                    </div>
                                  )}

                                  <div
                                    className={`mt-auto flex flex-wrap items-center justify-between gap-1.5 pt-0.5 text-[10px] text-fg-subtle ${
                                      excluded ? "opacity-45" : ""
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {item.isRepost && (
                                        <span className="rounded bg-hover px-1 py-0.5 text-fg-muted">
                                          转发
                                        </span>
                                      )}
                                      {item.publishedAt && (
                                        <span>{item.publishedAt}</span>
                                      )}
                                      {item.likesText && (
                                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                                          <Heart className="h-2.5 w-2.5" strokeWidth={1.75} />
                                          {item.likesText}
                                        </span>
                                      )}
                                    </div>
                                    {isSafeHttpUrl(item.url) && (
                                      <a
                                        href={item.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-fg-subtle hover:text-accent-fg"
                                        title="查看原内容"
                                        aria-label="查看原内容"
                                      >
                                        <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                                      </a>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {filteredItems.length > 6 && (
                            <div className="flex justify-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTabs((prev) => ({
                                    ...prev,
                                    [safeActiveTab]: !prev[safeActiveTab],
                                  }))
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-line bg-hover-subtle px-3 py-1.5 text-[11px] tabular-nums text-fg-secondary transition-colors hover:bg-hover"
                              >
                                {showAll ? (
                                  <>
                                    <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    收起列表
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    <span>
                                      展开全部{" "}
                                      <span className="tabular-nums">
                                        {filteredItems.length}
                                      </span>{" "}
                                      条
                                    </span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Building skeleton */}
              {building && (
                <div className="space-y-2.5 rounded-lg border border-line bg-surface p-3.5">
                  <div className="flex items-center gap-2 text-xs text-fg-secondary">
                    <Loader2 className="h-3.5 w-3.5 text-accent-fg motion-safe:animate-spin" strokeWidth={1.75} />
                    正在结合展示面与偏好信号整理待验证印象…
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[0, 1, 2].map((idx) => (
                      <div
                        key={idx}
                        className="h-14 rounded-lg bg-hover motion-safe:animate-pulse"
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Build error (keeps preview intact) */}
              {buildError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2.5 text-xs text-fg-secondary"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <span
                      className={`mt-1.5 size-1.5 shrink-0 rounded-full ${
                        buildErrorIsConfig ? "bg-warning-fg" : "bg-danger-fg"
                      }`}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="font-medium text-fg">
                        {buildErrorIsConfig
                          ? "尚未配置 AI 模型密钥（采集内容已安全保存）"
                          : "待验证印象生成失败（采集内容已安全保存）"}
                      </div>
                      <p className="mt-0.5 leading-relaxed text-fg-muted">
                        {buildError}
                      </p>
                    </div>
                  </div>
                  {buildErrorIsConfig && (
                    <button
                      type="button"
                      onClick={() => openSettings("deepseek")}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-line-strong bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-fg-secondary transition-colors hover:bg-hover-strong"
                    >
                      <span>去设置</span>
                      <ChevronRight className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              )}

              {/* Bottom Build Control Bar */}
              <div className="space-y-3 border-t border-line pt-3.5">
                {!isSelf && (
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative min-w-[220px] flex-1">
                      <input
                        type="text"
                        maxLength={120}
                        value={supplementaryNote}
                        onChange={(e) => setSupplementaryNote(e.target.value)}
                        placeholder="可选观察备注（最多 120 字），如：共同朋友提到她本人很慢热"
                        className="w-full rounded-md border border-line bg-surface px-3 py-2 pr-14 text-xs text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] tabular-nums text-fg-subtle">
                        {supplementaryNote.length}/120
                      </span>
                    </div>

                    {previewSnapshot.status === "built" && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-fg-secondary">
                        <input
                          type="checkbox"
                          checked={replaceExisting}
                          onChange={(e) => setReplaceExisting(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-line-strong bg-surface-2 accent-accent"
                        />
                        <span>替换此采集记录之前生成的待验证印象</span>
                      </label>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] tabular-nums text-fg-muted">
                    {buildSummaryText}
                  </span>

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (builtResult) {
                          setPreviewExpanded(false);
                        } else {
                          setPreviewSnapshot(null);
                        }
                      }}
                      className="rounded-md border border-line px-3 py-2 text-xs text-fg-muted transition-colors hover:text-fg-secondary disabled:opacity-40"
                    >
                      收起
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInputText(
                          previewSnapshot.resolvedUrl ||
                            previewSnapshot.sourceUrl
                        );
                        setSelectedIndex(0);
                        setPreviewSnapshot(null);
                        setBuiltResult(null);
                        setJob(null);
                        window.setTimeout(
                          () => textareaRef.current?.focus(),
                          100
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-hover-subtle px-3 py-2 text-xs text-fg-secondary transition-colors hover:bg-hover-strong disabled:opacity-40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      重新采集
                    </button>
                    <button
                      type="button"
                      disabled={!canSubmitBuild}
                      onClick={() =>
                        runBuild(previewSnapshot, {
                          include: includeSections,
                          excludedIds: Array.from(excludedItemIds),
                          note: supplementaryNote,
                          replace: replaceExisting,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-on-accent transition-colors hover:bg-accent-strong disabled:opacity-40"
                    >
                      {building ? (
                        <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" strokeWidth={1.75} />
                      ) : (
                        <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                      {building
                        ? isSelf
                          ? "生成融合建议中…"
                          : "生成印象中…"
                        : isSelf
                          ? "生成画像融合建议"
                          : "生成待验证印象"}
                    </button>
                  </div>
                </div>
              </div>
              </fieldset>
            </div>
          )}
        </div>
      ) : (
        /* 3. Idle / Error State */
        <div className="space-y-3">
          {/* Compact recap bar when snapshots exist */}
          {latestSnapshot && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px] text-fg-muted">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-fg-subtle">上次采集：</span>
                <PlatformBadge platform={latestSnapshot.platform} />
                <span className="truncate font-medium text-fg-secondary">
                  {latestSnapshot.profile.nickname ||
                    latestSnapshot.profile.handle ||
                    "未识别昵称"}
                </span>
                <span className="tabular-nums text-fg-subtle">
                  {formatRelativeTime(
                    latestSnapshot.updatedAt || latestSnapshot.createdAt
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadSnapshotIntoPreview(latestSnapshot, true)}
                  className="text-accent-fg transition-opacity hover:opacity-80"
                >
                  查看采集内容
                </button>
                <span className="text-fg-subtle">·</span>
                <button
                  type="button"
                  onClick={() => {
                    const url =
                      latestSnapshot.resolvedUrl || latestSnapshot.sourceUrl;
                    setInputText(url);
                    setSelectedIndex(0);
                    textareaRef.current?.focus();
                  }}
                  className="text-fg-secondary transition hover:text-fg"
                >
                  填入此链接
                </button>
              </div>
            </div>
          )}

          {/* Selective deep-dive policy strip */}
          <DeepDivePolicyStrip
            policy={deepDivePolicy}
            visionConfigured={visionConfigured}
          />

          {/* Input textarea */}
          <div className="space-y-2">
            {isSelf && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-fg-subtle">
                  快捷入口：
                  <span className="ml-1 text-fg-subtle">
                    （需已在内建浏览器登录抖音）
                  </span>
                </span>
                <button
                  type="button"
                  title="需已在内建浏览器登录抖音"
                  onClick={() => {
                    setInputText("https://www.douyin.com/user/self");
                    setSelectedIndex(0);
                    setStartError(null);
                    textareaRef.current?.focus();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-accent/35 bg-accent/10 px-2.5 py-1 text-[11px] font-medium text-accent-fg transition-colors hover:bg-accent/20"
                >
                  <UserCircle2 className="h-3 w-3 text-accent-fg" strokeWidth={1.75} />
                  填入我的抖音主页（/user/self）
                </button>
              </div>
            )}
            <div className="relative">
              <textarea
                ref={textareaRef}
                rows={3}
                value={inputText}
                onChange={(e) => {
                  setInputText(e.target.value);
                  if (startError) setStartError(null);
                  if (job && !RUNNING_STATUSES.has(job.status)) setJob(null);
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    void handleStartCollect();
                  }
                }}
                placeholder={
                  isSelf
                    ? "直接粘贴你自己的抖音、小红书或微博主页链接，或整段 App 分享口令（支持 Ctrl/⌘ + Enter 开始采集）…"
                    : "直接粘贴对方的抖音、小红书或微博主页链接，或整段 App 分享口令（支持 Ctrl/⌘ + Enter 开始采集）…"
                }
                className="w-full rounded-md border border-line bg-surface-2 px-3.5 py-2.5 pr-9 text-sm text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
              />
              {inputText && (
                <button
                  type="button"
                  onClick={() => {
                    setInputText("");
                    setSelectedIndex(0);
                    setStartError(null);
                    textareaRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-2.5 rounded-md p-1 text-fg-subtle transition hover:bg-hover hover:text-fg-secondary"
                  title="清空输入"
                  aria-label="清空输入"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>

            {/* Instant client-side parse feedback */}
            {parseResult && (
              <div className="space-y-2">
                {parseResult.parsed ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-2/80 px-3 py-2 text-[11px]">
                    <PlatformBadge platform={parseResult.parsed.platform} />
                    <span
                      className="max-w-[340px] truncate font-mono text-fg-secondary"
                      title={parseResult.parsed.cleanedUrl}
                    >
                      {parseResult.parsed.cleanedUrl}
                    </span>
                    {parseResult.parsed.extractedFromShareText && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-success-bg px-1.5 py-0.5 text-[10px] text-success-fg">
                        <Check className="h-2.5 w-2.5" strokeWidth={1.75} />
                        已从分享文案中提取
                      </span>
                    )}
                    {parseResult.parsed.removedTrackingParamsCount > 0 && (
                      <span className="rounded-md bg-hover px-1.5 py-0.5 text-[10px] tabular-nums text-fg-muted">
                        已清理 {parseResult.parsed.removedTrackingParamsCount}{" "}
                        个追踪参数
                      </span>
                    )}
                    {parseResult.parsed.isShortLink && (
                      <span className="rounded-md bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent-fg">
                        短链将在采集时自动跳转解析
                      </span>
                    )}
                    {parseResult.parsed.isSinglePostHint && (
                      <span className="rounded-md bg-warning-bg px-1.5 py-0.5 text-[10px] text-warning-fg">
                        疑似单条内容链接，稍后可能需点进作者主页
                      </span>
                    )}
                  </div>
                ) : (
                  parseResult.error && (
                    <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[11px] text-fg-secondary">
                      <span className="size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                      <span>{parseResult.error}</span>
                    </div>
                  )
                )}

                {/* Multi-URL switcher */}
                {parseResult.candidates.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="tabular-nums text-fg-subtle">
                      检测到 {parseResult.candidates.length} 个链接：
                    </span>
                    {parseResult.candidates.map((cand, idx) => (
                      <button
                        key={`${cand}-${idx}`}
                        type="button"
                        onClick={() => setSelectedIndex(idx)}
                        className={`max-w-[220px] truncate rounded-md border px-2 py-0.5 font-mono text-[10px] tabular-nums transition-colors ${
                          idx === parseResult.selectedIndex
                            ? "border-accent/50 bg-accent/15 text-accent-fg"
                            : "border-line bg-hover-subtle text-fg-muted hover:text-fg-secondary"
                        }`}
                        title={cand}
                      >
                        #{idx + 1} {cand.replace(/^https?:\/\//, "")}
                      </button>
                    ))}
                  </div>
                )}

                {/* Anti-mixup gentle warning */}
                {mixupWarning && (
                  <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[11px] text-fg-secondary">
                    <span className="size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                    <span>{mixupWarning}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Browser status fetch error banner (distinct from browser not installed) */}
          {!browser && browserStatusError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-xs text-fg-secondary">
              <div className="flex items-center gap-2">
                <span className="size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                <span>浏览器状态获取失败，无法确认本机内建浏览器是否就绪。</span>
              </div>
              <button
                type="button"
                onClick={onRefreshBrowser}
                disabled={browserChecking}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line-strong bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-fg-secondary hover:bg-hover-strong disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${browserChecking ? "motion-safe:animate-spin" : ""}`}
                  strokeWidth={1.75}
                />
                点此重试
              </button>
            </div>
          )}

          {/* No browser guide state */}
          {isBrowserUnavailable && (
            <div className="space-y-2.5 rounded-lg border border-line bg-surface p-4 text-xs text-fg-secondary">
              <div className="flex items-start gap-2.5">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                <div className="space-y-1.5">
                  <div className="font-medium text-fg">
                    暂未检测到可用的本地浏览器内核
                  </div>
                  <p className="text-[11px] leading-relaxed text-fg-muted">
                    内建浏览器采集会借用你本机已安装的 Chrome / Edge / Chromium
                    内核，并使用独立数据目录，不会读取或改动你的日常浏览器数据。
                  </p>
                  <div className="rounded-md border border-line bg-surface-2/60 p-2.5 text-[11px] leading-relaxed text-fg-secondary">
                    <div>配置方法：</div>
                    <ol className="mt-1 list-inside list-decimal space-y-0.5">
                      <li>安装 Google Chrome 或 Microsoft Edge</li>
                      <li>若安装在非默认路径，可在「环境与模型设置」中填写浏览器路径</li>
                      <li>保存后点击「重新检测」</li>
                    </ol>
                  </div>
                  {browser?.hint && (
                    <p className="text-[10px] text-fg-muted">{browser.hint}</p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-4">
                <button
                  type="button"
                  onClick={onRefreshBrowser}
                  disabled={browserChecking}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-3 py-1.5 text-[11px] font-medium text-fg-secondary hover:bg-hover-strong disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${browserChecking ? "motion-safe:animate-spin" : ""}`}
                    strokeWidth={1.75}
                  />
                  重新检测
                </button>
                <button
                  type="button"
                  onClick={() => openSettings("browser")}
                  className="inline-flex items-center gap-0.5 rounded-md border border-line-strong bg-surface-2 px-3 py-1.5 text-[11px] font-medium text-fg-secondary hover:bg-hover-strong"
                >
                  <span>去设置</span>
                  <ChevronRight className="h-3 w-3" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={onSwitchToManual}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-transparent px-3 py-1.5 text-[11px] text-fg-secondary hover:bg-hover"
                >
                  改用文案 / 截图录入
                </button>
              </div>
            </div>
          )}

          {/* Error Card */}
          {showErrorCard && (
            <div className="space-y-2.5 rounded-lg border border-line bg-surface p-3.5 text-xs text-fg-secondary">
              <div className="flex items-start gap-2.5">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-danger-fg" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-medium text-fg">
                    {errorMeta.title}
                  </div>
                  <p className="text-[11px] leading-relaxed text-fg-muted">
                    {errorMessage}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-4">
                {errorMeta.canCloseAndRetry && (
                  <button
                    type="button"
                    onClick={handleCloseBrowserAndRetry}
                    className="inline-flex items-center gap-1 rounded-md border border-danger-border bg-transparent px-3 py-1.5 text-[11px] font-medium text-danger-fg transition-colors hover:bg-danger-bg"
                  >
                    关闭内建浏览器并重试
                  </button>
                )}
                {errorMeta.canRetry && (
                  <button
                    type="button"
                    onClick={() =>
                      handleStartCollect(
                        inputText.trim() ? undefined : job?.inputUrl
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-surface-2 px-3 py-1.5 text-[11px] font-medium text-fg-secondary hover:bg-hover-strong"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    重试
                  </button>
                )}
                {errorMeta.canEditUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        window.sessionStorage.removeItem(
                          jobStorageKey(ownerKey)
                        );
                      } catch {
                        // ignore
                      }
                      if (!inputText.trim() && job?.inputUrl) {
                        setInputText(job.inputUrl);
                        setSelectedIndex(0);
                      }
                      setStartError(null);
                      setActionError(null);
                      setJob(null);
                      window.setTimeout(
                        () => textareaRef.current?.focus(),
                        0
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-hover-subtle px-3 py-1.5 text-[11px] text-fg-secondary hover:bg-hover-strong"
                  >
                    修改链接
                  </button>
                )}
                {errorCode === "busy" &&
                  busyOtherContact &&
                  (busyOtherContact.ownerType === "self"
                    ? onSelectSelf
                    : onSelectContact) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (busyOtherContact.ownerType === "self") {
                          onSelectSelf?.();
                        } else {
                          onSelectContact?.(busyOtherContact.contactId);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-surface-2 px-3 py-1.5 text-[11px] text-fg-secondary hover:bg-hover-strong"
                    >
                      查看「{busyOtherContact.contactNickname}」
                    </button>
                  )}
              </div>
            </div>
          )}

          {/* Section Chips + Auto-build + Start Button */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-fg-subtle">采集板块：</span>
              {getVisibleSectionKeys(detectedPlatform).map((key) => {
                const secMeta = detectedPlatform
                  ? SOCIAL_PLATFORM_META[detectedPlatform].sections[key]
                  : {
                      key,
                      label:
                        key === "posts"
                          ? "作品 / 动态"
                          : key === "likes"
                            ? "点赞 / 喜欢"
                            : "收藏",
                      supported: true,
                      note: undefined,
                    };
                const disabled = !secMeta.supported;
                const checked = !disabled && sections[key];
                const isRecommends = key === "recommends";
                const chipTitle = disabled
                  ? secMeta.note || "微博不公开展示他人收藏"
                  : isRecommends
                    ? "仅抖音支持：对方主动推荐的作品，是较强的兴趣与价值共鸣信号"
                    : secMeta.note;

                return (
                  <button
                    key={key}
                    type="button"
                    disabled={disabled}
                    aria-pressed={checked}
                    title={chipTitle}
                    onClick={() =>
                      setSections((prev) => ({ ...prev, [key]: !prev[key] }))
                    }
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors ${
                      disabled
                        ? "cursor-not-allowed border-line bg-hover-subtle text-fg-subtle line-through"
                        : checked
                          ? "border-accent/45 bg-accent/15 font-medium text-accent-fg"
                          : "border-line bg-hover-subtle text-fg-muted hover:border-line-strong hover:text-fg-secondary"
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                        disabled
                          ? "border-line"
                          : checked
                            ? "border-accent bg-accent text-on-accent"
                            : "border-line-strong bg-transparent"
                      }`}
                    >
                      {checked && <Check className="h-2.5 w-2.5" strokeWidth={2.25} />}
                    </span>
                    {isRecommends && (
                      <ThumbsUp className="h-3 w-3 shrink-0 text-accent-fg" strokeWidth={1.75} />
                    )}
                    <span>{secMeta.label}</span>
                  </button>
                );
              })}

              {!isSelf && (
                <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-fg-muted hover:text-fg-secondary">
                  <input
                    type="checkbox"
                    checked={autoBuild}
                    onChange={(e) => toggleAutoBuild(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-line-strong bg-surface-2 accent-accent"
                  />
                  <span>采集后自动整理印象</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {busyOtherContact && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] text-fg-secondary">
                  <span className="size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                  <span>
                    内建浏览器正在为「{busyOtherContact.contactNickname}」采集
                  </span>
                  {(busyOtherContact.ownerType === "self"
                    ? onSelectSelf
                    : onSelectContact) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (busyOtherContact.ownerType === "self") {
                          onSelectSelf?.();
                        } else {
                          onSelectContact?.(busyOtherContact.contactId);
                        }
                      }}
                      className="font-medium underline hover:text-fg"
                    >
                      查看
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={
                  starting ||
                  isBrowserUnavailable ||
                  Boolean(busyOtherContact) ||
                  !parseResult?.parsed
                }
                onClick={() => handleStartCollect()}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-on-accent transition-colors hover:bg-accent-strong disabled:opacity-40"
              >
                {starting ? (
                  <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" strokeWidth={1.75} />
                ) : (
                  <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {starting ? "正在打开浏览器…" : "打开内建浏览器采集"}
              </button>
            </div>
          </div>

          {/* Privacy footnote */}
          <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-fg-subtle">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} />
            <span>
              {isSelf
                ? "只读取你主页公开可见（或当前登录账号可见）的内容，原始数据与登录态仅保存在本机。"
                : "只读取对方公开可见（或你的账号可见）的内容，原始数据与登录态仅保存在本机。"}
            </span>
          </div>
        </div>
      )}

      {/* Local fallback Undo Toast (when rendered standalone without ContactProfileView host) */}
      {!onShowNicknameToast && localToast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2.5 rounded-lg border border-line-strong bg-surface-2 px-4 py-2.5 text-xs text-fg motion-safe:animate-fade-up sm:flex-nowrap sm:gap-3"
        >
          <span className="min-w-0 break-words">{localToast.message}</span>
          {localToast.previousNickname && (
            <button
              type="button"
              onClick={() =>
                handleUndoLocalNickname({
                  contactId: localToast.contactId,
                  previousNickname: localToast.previousNickname!,
                })
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-hover-strong px-2 py-0.5 font-medium text-accent-fg transition-opacity hover:opacity-85"
            >
              <Undo2 className="h-3 w-3" strokeWidth={1.75} />
              撤销
            </button>
          )}
          <button
            type="button"
            onClick={() => setLocalToast(null)}
            className="shrink-0 text-fg-subtle hover:text-fg-secondary"
            aria-label="关闭提示"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}
    </div>
  );
}
