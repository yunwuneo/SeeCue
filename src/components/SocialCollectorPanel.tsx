"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  EyeOff,
  FilePlus2,
  Heart,
  Link2,
  Loader2,
  Lock,
  Megaphone,
  RefreshCw,
  RotateCcw,
  ScanEye,
  ShieldCheck,
  ThumbsUp,
  Trash2,
  Undo2,
  UserCircle2,
  X,
  XCircle,
} from "lucide-react";
import { apiFetch, getClientRuntimePlatform, isMobilePlatform } from "@/lib/api-client";
import { openExternalUrl } from "@/lib/external-url";
import {
  parseSocialInput,
  SOCIAL_PLATFORM_META,
  type SocialInputParseResult,
} from "@/lib/social/url-client";
import { openQuickKeyModal, openSettings } from "@/lib/settings-nav";
import {
  ALL_SOCIAL_SECTION_KEYS,
  type ContactRecord,
  type RuntimePlatform,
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
import { ActionMenu, Button, Drawer, type ActionMenuItem } from "./ui";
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
  debugMode?: boolean;
  runtimePlatform?: RuntimePlatform;
  isVisible?: boolean;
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

function formatWaitClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function getWaitMeta(
  reason: SocialCollectWaitReason | undefined,
  platform: SocialPlatform,
  runtimePlatform: RuntimePlatform
): {
  title: string;
  subline: string;
  openLabel: string;
  waitingLabel: string;
} {
  const platformName = SOCIAL_PLATFORM_META[platform].label;
  const surface = isMobilePlatform(runtimePlatform) ? "应用内网页" : "浏览器";
  if (reason === "login") {
    return {
      title: `需要先登录${platformName}`,
      subline: "登录信息只保存在这台设备上",
      openLabel: `打开${surface}登录`,
      waitingLabel: "等你完成登录…",
    };
  }
  if (reason === "captcha") {
    return {
      title: `${platformName}要求做一次安全验证`,
      subline: "完成后会自动继续",
      openLabel: `打开${surface}验证`,
      waitingLabel: "等你完成验证…",
    };
  }
  if (reason === "single_post") {
    return {
      title: "这是一条内容，不是主页",
      subline: "点进作者头像后会自动继续",
      openLabel: `打开${surface}调整`,
      waitingLabel: "等你点进作者主页…",
    };
  }
  return {
    title: `${platformName}需要你确认一下`,
    subline: "处理完会自动继续",
    openLabel: `打开${surface}查看`,
    waitingLabel: "等你完成确认…",
  };
}

function getErrorMeta(
  code?: string,
  platform?: RuntimePlatform
): {
  message: string;
  canCloseAndRetry: boolean;
  canRetry: boolean;
  canEditUrl: boolean;
  showSettingsLink: boolean;
} {
  const isMobile = isMobilePlatform(platform);
  switch (code) {
    case "invalid_url":
      return {
        message: "这个链接不太对，粘贴抖音、小红书或微博的主页链接试试",
        canCloseAndRetry: false,
        canRetry: false,
        canEditUrl: true,
        showSettingsLink: false,
      };
    case "browser_unavailable":
      return {
        message: "没找到 Chrome 或 Edge",
        canCloseAndRetry: false,
        canRetry: false,
        canEditUrl: false,
        showSettingsLink: !isMobile,
      };
    case "profile_locked":
    case "browser_launch_failed":
      return {
        message: "浏览器没打开，可能是上次没关干净",
        canCloseAndRetry: !isMobile,
        canRetry: true,
        canEditUrl: false,
        showSettingsLink: false,
      };
    case "window_closed":
      return {
        message: "窗口被关掉了，需要的话再试一次",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: false,
        showSettingsLink: false,
      };
    case "busy":
      return {
        message: "正在读取另一位联系人的主页，稍后再试",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: false,
        showSettingsLink: false,
      };
    case "navigation_timeout":
      return {
        message: "页面加载太慢，检查网络后再试",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: true,
        showSettingsLink: false,
      };
    case "disallowed_navigation":
      return {
        message: "页面跳到了其他网站，已先停下",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: true,
        showSettingsLink: false,
      };
    case "cancelled":
    case "browser_closed":
      return {
        message: "已取消",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: true,
        showSettingsLink: false,
      };
    default:
      return {
        message: "这次没读成功，稍后再试",
        canCloseAndRetry: false,
        canRetry: true,
        canEditUrl: true,
        showSettingsLink: false,
      };
  }
}

function getPhaseLabel(
  job: SocialCollectJobState,
  isSelf: boolean
): string {
  const meta = SOCIAL_PLATFORM_META[job.platform];
  switch (job.phase) {
    case "launching":
      return "正在准备…";
    case "navigating":
      return isSelf
        ? `正在打开你的${meta.label}主页`
        : `正在打开 TA 的${meta.label}主页`;
    case "profile":
      return "正在读取主页资料";
    case "posts":
      return `正在整理「${meta.sections.posts.label}」`;
    case "recommends":
      return `正在整理「${meta.sections.recommends.label}」`;
    case "likes":
      return `正在整理「${meta.sections.likes.label}」`;
    case "favorites":
      return `正在整理「${meta.sections.favorites.label}」`;
    case "selecting_media":
      return "正在挑选值得细看的作品";
    case "capturing_media": {
      const mp = job.mediaCaptureProgress;
      if (mp && mp.total > 0) {
        return `正在细看精选作品 ${mp.captured}/${mp.total}`;
      }
      return "正在细看精选作品";
    }
    default:
      return "正在读取…";
  }
}

function getPhaseProgressPct(job: SocialCollectJobState): number {
  if (job.status === "completed") return 100;
  switch (job.phase) {
    case "launching":
      return 10;
    case "navigating":
      return 22;
    case "profile":
      return 34;
    case "posts":
      return 48;
    case "recommends":
      return 58;
    case "likes":
      return 68;
    case "favorites":
      return 78;
    case "selecting_media":
      return 84;
    case "capturing_media": {
      const mp = job.mediaCaptureProgress;
      if (mp && mp.total > 0) {
        return Math.min(98, 84 + Math.round((mp.captured / mp.total) * 14));
      }
      return 90;
    }
    default:
      return 30;
  }
}

function formatLiveCountsLine(job: SocialCollectJobState): string {
  const meta = SOCIAL_PLATFORM_META[job.platform];
  const visibleKeys = getVisibleSectionKeys(job.platform);
  const parts: string[] = [];
  for (const key of visibleKeys) {
    const p = job.sectionProgress[key];
    if (!p) continue;
    if (p.count > 0) {
      parts.push(`${meta.sections[key].label} ${p.count}`);
    } else if (p.status === "private") {
      parts.push(`${meta.sections[key].label} 未公开`);
    }
  }
  return parts.join(" · ");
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
  debugMode = false,
  runtimePlatform: propRuntimePlatform,
  isVisible: panelVisible = true,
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
  const runtimePlatform = propRuntimePlatform ?? getClientRuntimePlatform();
  const isMobile = isMobilePlatform(runtimePlatform);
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
  const [detailsDrawerOpen, setDetailsDrawerOpen] = useState(false);
  const [logsCopied, setLogsCopied] = useState(false);
  const [openingDebugBrowser, setOpeningDebugBrowser] = useState(false);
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
    (snap: SocialSnapshotRecord, openDrawer = false) => {
      setPreviewSnapshot(snap);
      setDetailsDrawerOpen(openDrawer);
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

      if (snap.summary) {
        setBuiltResult({
          snapshotId: snap.id,
          createdTraitIds: snap.summary.createdTraitIds,
          personaCautionNote: snap.summary.personaCautionNote,
          suggestedIcebreakers: snap.summary.suggestedIcebreakers,
          selfFusionCount: snap.summary.selfFusion?.suggestions.length,
        });
      } else {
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

  // Notify parent when preview details drawer opens/closes
  useEffect(() => {
    onPreviewOpenChange?.(Boolean(previewSnapshot && detailsDrawerOpen));
  }, [previewSnapshot, detailsDrawerOpen, onPreviewOpenChange]);

  // Close portal details drawer when panel is hidden (keepMounted parent)
  useEffect(() => {
    if (!panelVisible) {
      setDetailsDrawerOpen(false);
    }
  }, [panelVisible]);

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
    return `该链接与上次读取的同平台主页「${prevName}」不同，请确认没有粘贴错账号。`;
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

        const res = await apiFetch(buildUrl, {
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
              (isSelf ? "整理合并到我的风格建议失败" : "整理待验证猜想失败")
          );
        }
        const updatedSnap: SocialSnapshotRecord =
          data.snapshot || targetSnapshot;

        if (isSelf) {
          const fusionDraft: SelfSocialFusionDraft | undefined =
            data.fusionDraft || updatedSnap.summary?.selfFusion;
          setPreviewSnapshot(updatedSnap);
          setDetailsDrawerOpen(false);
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
          setDetailsDrawerOpen(false);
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
              ? "整理合并到我的风格建议失败"
              : "整理待验证猜想失败";
        const isConfigError =
          msg.includes("DEEPSEEK_API_KEY") ||
          msg.includes("API Key") ||
          msg.includes("AiConfigError") ||
          msg.includes(".env.local") ||
          msg.includes("钥匙");
        setBuildErrorIsConfig(isConfigError);
        setBuildError(
          isConfigError
            ? "还没填写 AI 钥匙，读到的内容已经保存好了"
            : "生成失败，读到的内容已经保存好了"
        );
        // Keep snapshot accessible so user never loses it
        setPreviewSnapshot(targetSnapshot);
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
    setDetailsDrawerOpen(false);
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

    apiFetch(url, { signal: controller.signal })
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
            loadSnapshotIntoPreview(restoredJob.snapshot, false);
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
      loadSnapshotIntoPreview(snap, false);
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
        const res = await apiFetch(url, { signal: controller.signal });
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

  // Waiting state side effects: wait timer + temporary document.title + immediate refresh on focus/visibility
  const isWaitingForUser = job?.status === "waiting_for_user";
  const isWaitingVisible = Boolean(isWaitingForUser && job?.windowVisible);
  useEffect(() => {
    if (isWaitingForUser) {
      if (waitStartedAtRef.current === null) {
        waitStartedAtRef.current = Date.now();
      }
      if (originalTitleRef.current === null) {
        originalTitleRef.current = document.title;
      }
      document.title = "需要你确认 · SeeCue";
    } else {
      waitStartedAtRef.current = null;
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
    }
  }, [isWaitingForUser]);

  useEffect(() => {
    if (!isWaitingVisible || !activeJobId) return;
    const targetOwnerKey = ownerKey;
    const refreshNow = async () => {
      try {
        const url = `/api/social-collect/status?ownerType=${owner.type}&contactId=${encodeURIComponent(
          ownerId
        )}&jobId=${encodeURIComponent(activeJobId)}`;
        const res = await apiFetch(url);
        if (!res.ok) return;
        const data = await res.json();
        if (activeOwnerKeyRef.current !== targetOwnerKey) return;
        onStatusSync({
          browser: data.browser ?? null,
          activeJob: data.activeJob || null,
          busyWithOtherContact: data.busyWithOtherContact || null,
          browserStatusError: null,
        });
        if (data.job) {
          const nextJob: SocialCollectJobState = data.job;
          setJob(nextJob);
          if (!RUNNING_STATUSES.has(nextJob.status)) {
            setActionError(null);
            if (nextJob.status === "completed") {
              handleJobSnapshotReady(nextJob);
            }
          }
        }
      } catch {
        // ignore transient refresh errors
      }
    };
    const onFocus = () => {
      void refreshNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshNow();
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [
    isWaitingVisible,
    activeJobId,
    ownerKey,
    owner.type,
    ownerId,
    onStatusSync,
    handleJobSnapshotReady,
  ]);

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
      const res = await apiFetch(collectUrl, {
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
          message: data.error || "没能开始读取主页，稍后再试",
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
          browser: {
            ...browser,
            windowVisible: false,
            browserRunning: true,
            mode: "headless",
          },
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
    action: "open_visible" | "resume" | "capture_current" | "cancel" | "skip_deep_dive"
  ) => {
    if (!job || actionPending) return;
    const targetOwnerKey = ownerKey;
    setActionPending(action);
    setActionError(null);
    setStartError(null);
    try {
      const res = await apiFetch(`/api/social-collect/${job.jobId}/action`, {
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
        throw new Error(data.error || "操作没成功，稍后再试");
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
      setActionError(err instanceof Error ? err.message : "操作没成功，稍后再试");
    } finally {
      if (activeOwnerKeyRef.current === targetOwnerKey) {
        setActionPending(null);
      }
    }
  };

  const handleOpenDebugBrowser = async () => {
    if (job?.status === "waiting_for_user") {
      await handleJobAction("open_visible");
      return;
    }
    if (job && RUNNING_STATUSES.has(job.status)) {
      return;
    }
    if (openingDebugBrowser) return;
    setOpeningDebugBrowser(true);
    setActionError(null);
    try {
      const urlCandidate =
        parseResult?.parsed?.cleanedUrl ||
        previewSnapshot?.resolvedUrl ||
        previewSnapshot?.sourceUrl ||
        undefined;
      const res = await apiFetch("/api/social-collect/browser/open-debug", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(urlCandidate ? { url: urlCandidate } : {}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "打开调试窗口失败");
      }
      onRefreshBrowser();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "打开调试窗口失败");
    } finally {
      setOpeningDebugBrowser(false);
    }
  };

  const handleCopyLogs = async (logs: SocialCollectJobState["logs"]) => {
    const text = logs
      .map(
        (entry) =>
          `[${new Date(entry.ts).toLocaleTimeString("zh-CN", {
            hour12: false,
          })}] [${entry.level}] ${entry.text}`
      )
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setLogsCopied(true);
      window.setTimeout(() => setLogsCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCloseBrowserAndRetry = async () => {
    const result = await onCloseBrowser();
    if (!result.ok) {
      setStartError({
        code: errorCode,
        message: result.error || "没能关闭浏览器，请手动关闭后再试",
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
      const res = await apiFetch(`/api/contacts/${targetContactId}`, {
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
      const res = await apiFetch(`/api/contacts/${toastData.contactId}`, {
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
      deepDiveItemsCount > 0 ? `，其中 ${deepDiveItemsCount} 条已读懂作品配图` : "";
    if (isSelf) {
      return totalItems > 0
        ? `将基于 ${parts.join(" + ")} 整理合并到我的风格（共 ${totalItems} 条内容${deepDiveSuffix}）`
        : `将基于 ${parts.join(" + ")} 整理合并到我的风格`;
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
  const errorMeta = getErrorMeta(errorCode, runtimePlatform);

  const latestSnapshot = snapshots[0] ?? null;
  const isBrowserUnavailable = Boolean(browser && !browser.available);

  const resetToIdle = () => {
    setJob(null);
    setStartError(null);
    setActionError(null);
    setPreviewSnapshot(null);
    setDetailsDrawerOpen(false);
    setBuiltResult(null);
    setBuildError("");
    setBuildErrorIsConfig(false);
    window.setTimeout(() => textareaRef.current?.focus(), 100);
  };

  const renderDebugPanel = (activeJob: SocialCollectJobState | null) => {
    if (!debugMode) return null;
    const logs = activeJob?.logs ?? [];
    const targetUrl =
      activeJob?.resolvedUrl ||
      activeJob?.inputUrl ||
      previewSnapshot?.resolvedUrl ||
      previewSnapshot?.sourceUrl ||
      parseResult?.parsed?.cleanedUrl ||
      "";
    const openDebugLabel = isMobile ? "在应用内网页中查看" : "打开可见窗口调试";
    const isMidScroll = Boolean(
      activeJob &&
        (activeJob.status === "launching" ||
          activeJob.status === "navigating" ||
          activeJob.status === "collecting")
    );

    return (
      <div className="space-y-2.5 border-t border-line pt-3 text-[11px] text-fg-muted">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-fg-secondary">
            调试
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {!isMobile || activeJob ? (
              <Button
                variant="ghost"
                size="sm"
                loading={openingDebugBrowser || actionPending === "open_visible"}
                disabled={isMidScroll}
                title={isMidScroll ? "等待暂停或空闲时可打开" : undefined}
                onClick={() => void handleOpenDebugBrowser()}
              >
                {openDebugLabel}
              </Button>
            ) : null}
            {logs.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                icon={logsCopied ? Check : Copy}
                onClick={() => void handleCopyLogs(logs)}
              >
                {logsCopied ? "已复制" : "复制运行记录"}
              </Button>
            )}
          </div>
        </div>

        {targetUrl && (
          <div className="break-words font-mono text-[11px] text-fg-subtle [overflow-wrap:anywhere]">
            {targetUrl}
          </div>
        )}

        {activeJob && <CollectorStepper job={activeJob} />}

        {logs.length > 0 && (
          <details className="border-t border-line pt-2 text-[11px]">
            <summary className="cursor-pointer select-none font-medium tabular-nums text-fg-muted hover:text-fg-secondary">
              运行记录（{logs.length} 条）
            </summary>
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto font-mono text-[10px] tabular-nums">
              {logs.map((entry, idx) => (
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
    );
  };

  return (
    <div ref={panelTopRef} className="space-y-4">
      {/* 1. Running / Waiting State */}
      {job && RUNNING_STATUSES.has(job.status) ? (
        <div className="space-y-3 motion-safe:animate-fade-up">
          {job.status === "waiting_for_user" ? (
            (() => {
              const waitMeta = getWaitMeta(
                job.waitReason,
                job.platform,
                runtimePlatform
              );
              const waitedMs =
                waitStartedAtRef.current !== null
                  ? nowTs - waitStartedAtRef.current
                  : 0;
              const waitedTooLong = waitedMs > 5 * 60 * 1000;
              const isVisible = Boolean(job.windowVisible);
              const debugWaitItems: ActionMenuItem[] = debugMode
                ? [
                    {
                      key: "capture_current",
                      label: "直接读取当前页面",
                      disabled: Boolean(actionPending),
                      onSelect: () => void handleJobAction("capture_current"),
                    },
                  ]
                : [];

              return (
                <div
                  role="status"
                  aria-live="polite"
                  className="space-y-3 rounded-md border border-line bg-surface px-3.5 py-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span
                        className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning-fg"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[13px] font-medium text-fg">
                          {isVisible ? waitMeta.waitingLabel : waitMeta.title}
                        </div>
                        <p className="text-xs text-fg-muted">
                          {waitMeta.subline}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                      已等 {formatWaitClock(waitedMs)}
                    </span>
                  </div>

                  {waitedTooLong && (
                    <p className="border-t border-line pt-2 text-[11px] text-fg-muted">
                      等了有一会儿了，不着急，任务会一直等你。
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {!isVisible ? (
                      <Button
                        variant="primary"
                        loading={actionPending === "open_visible"}
                        disabled={Boolean(actionPending)}
                        onClick={() => void handleJobAction("open_visible")}
                      >
                        {waitMeta.openLabel}
                      </Button>
                    ) : (
                      <>
                        <Button
                          variant="primary"
                          icon={Check}
                          loading={actionPending === "resume"}
                          disabled={Boolean(actionPending)}
                          onClick={() => void handleJobAction("resume")}
                        >
                          我已完成，继续读取
                        </Button>
                        {!isMobile && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={Boolean(actionPending)}
                            onClick={() => void handleJobAction("open_visible")}
                          >
                            前置窗口
                          </Button>
                        )}
                      </>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={Boolean(actionPending)}
                      onClick={() => void handleJobAction("cancel")}
                    >
                      取消
                    </Button>
                    {debugWaitItems.length > 0 && (
                      <div className="ml-auto">
                        <ActionMenu label="调试操作" items={debugWaitItems} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            (() => {
              const isDeepDive =
                job.phase === "selecting_media" ||
                job.phase === "capturing_media";
              const deepDiveElapsedMs =
                deepDiveStartedAtRef.current !== null
                  ? nowTs - deepDiveStartedAtRef.current
                  : 0;
              const canSkipDeepDive =
                isDeepDive &&
                (job.phase === "capturing_media" || deepDiveElapsedMs >= 20000);
              const progressPct = getPhaseProgressPct(job);
              const countsLine = formatLiveCountsLine(job);

              return (
                <div className="space-y-2">
                  <div className="border-y border-line py-2.5 text-[13px] text-fg-secondary">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Loader2
                          className="size-3.5 shrink-0 text-fg-muted motion-safe:animate-spin"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {getPhaseLabel(job, isSelf)}
                        </span>
                        <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                          {formatDuration(nowTs - job.startedAt)}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {canSkipDeepDive && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={actionPending === "skip_deep_dive"}
                            onClick={() =>
                              void handleJobAction("skip_deep_dive")
                            }
                          >
                            {actionPending === "skip_deep_dive"
                              ? "正在跳过…"
                              : "跳过，直接完成"}
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={actionPending === "cancel"}
                          onClick={() => void handleJobAction("cancel")}
                        >
                          取消
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div
                    role="progressbar"
                    aria-label="读取进度"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progressPct}
                    className="h-[2px] w-full overflow-hidden bg-hover"
                  >
                    <div
                      className="h-full bg-accent duration-500 motion-safe:transition-[width]"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>

                  {countsLine && (
                    <p className="text-[11px] tabular-nums text-fg-subtle">
                      {countsLine}
                    </p>
                  )}
                </div>
              );
            })()
          )}

          {/* Inline action error visible during running / waiting states */}
          {(actionError || startError) && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2 text-xs text-fg-secondary"
            >
              <div className="flex items-start gap-2">
                <span
                  className="mt-1.5 size-1.5 shrink-0 rounded-full bg-danger-fg"
                  aria-hidden="true"
                />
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

          {renderDebugPanel(job)}
        </div>
      ) : previewSnapshot ? (
        /* 2. Quiet Result-First Summary + Details Drawer */
        <div className="space-y-4 motion-safe:animate-fade-up">
          {(() => {
            const platformLabel =
              SOCIAL_PLATFORM_META[previewSnapshot.platform].label;
            const handleText = previewSnapshot.profile.handle
              ? previewSnapshot.profile.handle.startsWith("@")
                ? previewSnapshot.profile.handle
                : `@${previewSnapshot.profile.handle}`
              : previewSnapshot.profile.nickname || "";
            const titleText = isSelf
              ? `我的${platformLabel}主页${handleText ? ` · ${handleText}` : ""}`
              : `TA 的${platformLabel}主页${handleText ? ` · ${handleText}` : ""}`;
            const brief = formatSnapshotBrief(previewSnapshot);
            const originalUrl =
              previewSnapshot.resolvedUrl || previewSnapshot.sourceUrl;
            const menuItems: ActionMenuItem[] = [
              {
                key: "new",
                label: "再读一个主页",
                icon: Link2,
                onSelect: resetToIdle,
              },
              {
                key: "rebuild",
                label: isSelf ? "重新生成合并建议" : "重新生成印象",
                icon: RotateCcw,
                disabled: !canSubmitBuild,
                onSelect: () => {
                  void runBuild(previewSnapshot, {
                    include: includeSections,
                    excludedIds: Array.from(excludedItemIds),
                    note: supplementaryNote,
                    replace: previewSnapshot.status === "built",
                  });
                },
              },
            ];
            if (isSafeHttpUrl(originalUrl)) {
              menuItems.push({
                key: "open",
                label: "打开原主页",
                icon: ExternalLink,
                onSelect: () => {
                  void openExternalUrl(originalUrl);
                },
              });
            }

            return (
              <div className="space-y-3 border-y border-line py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-fg">
                        {titleText}
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                        {formatRelativeTime(
                          previewSnapshot.updatedAt || previewSnapshot.createdAt
                        )}
                      </span>
                    </div>
                    {brief && (
                      <p className="text-xs tabular-nums text-fg-subtle">
                        {brief}
                      </p>
                    )}
                  </div>
                </div>

                {builtResult ? (
                  <p className="text-xs text-fg-secondary">
                    {isSelf ? (
                      <>
                        已生成{" "}
                        <span className="font-medium tabular-nums text-fg">
                          {builtResult.selfFusionCount ?? 0}
                        </span>{" "}
                        条可合并到我的风格的建议
                      </>
                    ) : (
                      <>
                        已生成{" "}
                        <span className="font-medium tabular-nums text-fg">
                          {builtResult.createdTraitIds.length}
                        </span>{" "}
                        条待验证印象 · 先当作猜测，聊天中再确认
                      </>
                    )}
                  </p>
                ) : building ? (
                  <div className="flex items-center gap-2 text-xs text-fg-secondary">
                    <Loader2
                      className="size-3.5 shrink-0 text-fg-muted motion-safe:animate-spin"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>
                      {isSelf
                        ? "正在整理可合并到我的风格的内容…"
                        : "正在整理待验证印象…"}
                    </span>
                  </div>
                ) : null}

                {/* Nickname suggestion strip (contact mode only) */}
                {!isSelf &&
                  contactObj &&
                  previewSnapshot.profile.nickname?.trim() &&
                  previewSnapshot.profile.nickname.trim() !==
                    contactObj.nickname.trim() &&
                  !dismissedNicknameSnapIds.has(previewSnapshot.id) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2 text-xs text-fg-secondary">
                      <span>
                        联系人名称是「{contactObj.nickname}」，改为「
                        <span className="font-medium text-fg">
                          {previewSnapshot.profile.nickname.trim()}
                        </span>
                        」？
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="subtle"
                          size="sm"
                          loading={nicknameUpdating}
                          onClick={() =>
                            void handleUpdateNickname(
                              previewSnapshot.profile.nickname!.trim()
                            )
                          }
                        >
                          使用
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setDismissedNicknameSnapIds((prev) => {
                              const next = new Set(prev);
                              next.add(previewSnapshot.id);
                              return next;
                            })
                          }
                        >
                          忽略
                        </Button>
                      </div>
                    </div>
                  )}

                {/* Build error */}
                {buildError && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2 text-xs text-fg-secondary"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`size-1.5 shrink-0 rounded-full ${
                          buildErrorIsConfig ? "bg-warning-fg" : "bg-danger-fg"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="break-words [overflow-wrap:anywhere]">{buildError}</span>
                    </div>
                    {buildErrorIsConfig && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openQuickKeyModal()}
                      >
                        填写 AI 钥匙
                      </Button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {builtResult && onScrollToHypotheses ? (
                    <Button variant="primary" onClick={onScrollToHypotheses}>
                      {isSelf ? "去审阅" : "查看印象"}
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      icon={FilePlus2}
                      loading={building}
                      disabled={!canSubmitBuild}
                      onClick={() =>
                        void runBuild(previewSnapshot, {
                          include: includeSections,
                          excludedIds: Array.from(excludedItemIds),
                          note: supplementaryNote,
                          replace: replaceExisting,
                        })
                      }
                    >
                      {building
                        ? "整理中…"
                        : isSelf
                          ? "合并到我的风格"
                          : "生成待验证印象"}
                    </Button>
                  )}

                  <Button
                    variant="ghost"
                    onClick={() => setDetailsDrawerOpen(true)}
                  >
                    查看整理记录
                  </Button>

                  <ActionMenu label="更多操作" items={menuItems} />
                </div>
              </div>
            );
          })()}

          {builtResult && !isSelf && (
            <ColdStartResultPanel
              personaCautionNote={builtResult.personaCautionNote}
              suggestedIcebreakers={builtResult.suggestedIcebreakers}
            />
          )}

          {renderDebugPanel(job)}

          {/* Snapshot Details Drawer */}
          <Drawer
            open={detailsDrawerOpen}
            onClose={() => setDetailsDrawerOpen(false)}
            title="整理记录明细"
            width="lg"
            mobile="fullscreen"
            footer={
              <>
                <Button
                  variant="ghost"
                  onClick={() => setDetailsDrawerOpen(false)}
                >
                  关闭
                </Button>
                <Button
                  variant="primary"
                  icon={FilePlus2}
                  loading={building}
                  disabled={!canSubmitBuild}
                  onClick={() =>
                    void runBuild(previewSnapshot, {
                      include: includeSections,
                      excludedIds: Array.from(excludedItemIds),
                      note: supplementaryNote,
                      replace: replaceExisting,
                    })
                  }
                >
                  {building
                    ? isSelf
                      ? "生成中…"
                      : "整理中…"
                    : previewSnapshot.status === "built"
                      ? isSelf
                        ? "重新生成建议"
                        : "重新生成印象"
                      : isSelf
                        ? "合并到我的风格"
                        : "生成待验证印象"}
                </Button>
              </>
            }
          >
            <div className="space-y-4">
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
                      onClick={(e) => {
                        e.preventDefault();
                        void openExternalUrl(
                          previewSnapshot.resolvedUrl || previewSnapshot.sourceUrl
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-hover-subtle px-2.5 py-1 text-[11px] text-fg-secondary transition-colors hover:border-accent/45 hover:text-fg"
                    >
                      打开原主页
                      <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                    </a>
                  )}
                  <span className="tabular-nums">
                    整理于 {formatRelativeTime(previewSnapshot.createdAt)}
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
                      <Button
                        variant="subtle"
                        size="sm"
                        loading={nicknameUpdating}
                        onClick={() =>
                          void handleUpdateNickname(
                            previewSnapshot.profile.nickname!.trim()
                          )
                        }
                      >
                        {nicknameUpdating ? "更新中…" : "使用"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setDismissedNicknameSnapIds((prev) => {
                            const next = new Set(prev);
                            next.add(previewSnapshot.id);
                            return next;
                          })
                        }
                      >
                        忽略
                      </Button>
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
                                : "读取失败"
                            }）`
                        )
                        .join("、")}
                      ，可重新读取或先用已读到的内容整理印象。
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
                            仅看已读图 ({deepDiveInSection})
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
                                        ? "本次未勾选此板块"
                                        : sec.status === "failed"
                                          ? "读取该板块失败"
                                          : "暂未读取到内容"
                                }`}
                          </div>
                          {sec.status === "private" ? (
                            <p className="mt-1 max-w-md text-[11px] text-fg-subtle">
                              这属于对方的正常隐私设置，不是读取错误，不影响其他板块整理印象。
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
                                      已跳过：不参与整理印象，也不会去读配图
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
                                        <span className="tabular-nums">{item.publishedAt}</span>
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
                                        onClick={(e) => {
                                          e.preventDefault();
                                          if (item.url) void openExternalUrl(item.url);
                                        }}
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
                          ? "还没填写 AI 钥匙（读到的内容已保存）"
                          : "整理失败（读到的内容已保存）"}
                      </div>
                      <p className="mt-0.5 leading-relaxed text-fg-muted">
                        {buildError}
                      </p>
                    </div>
                  </div>
                  {buildErrorIsConfig && (
                    <button
                      type="button"
                      onClick={() => openQuickKeyModal()}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-line-strong bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-fg-secondary transition-colors hover:bg-hover-strong"
                    >
                      <span>填写 AI 钥匙</span>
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
                        className="w-full rounded-md border border-line bg-surface px-3 py-2 pr-14 text-xs max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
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
                        <span>替换这份整理记录之前生成的待验证印象</span>
                      </label>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] tabular-nums text-fg-muted">
                    {buildSummaryText}
                  </span>
                </div>
              </div>
              </fieldset>
            </div>
          </Drawer>
        </div>
      ) : (
        /* 3. Idle / Error State */
        <div className="space-y-3">
          {/* Compact recap bar when snapshots exist */}
          {latestSnapshot && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px] text-fg-muted">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-fg-subtle">上次整理：</span>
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
                  查看整理记录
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
                    （需已在{isMobile ? "应用内网页" : "浏览器"}登录抖音）
                  </span>
                </span>
                <button
                  type="button"
                  title={`需已在${isMobile ? "应用内网页" : "浏览器"}登录抖音`}
                  onClick={() => {
                    setInputText("https://www.douyin.com/user/self");
                    setSelectedIndex(0);
                    setStartError(null);
                    textareaRef.current?.focus();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-accent/35 bg-accent/10 px-2.5 py-1 text-[11px] font-medium text-accent-fg transition-colors hover:bg-accent/20"
                >
                  <UserCircle2 className="h-3 w-3 text-accent-fg" strokeWidth={1.75} />
                  填入我的抖音主页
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
                    ? isMobile
                      ? "直接粘贴你自己的抖音、小红书或微博主页链接，或整段 App 分享口令…"
                      : "直接粘贴你自己的抖音、小红书或微博主页链接，或整段 App 分享口令（支持 Ctrl/⌘ + Enter 开始读取）…"
                    : isMobile
                      ? "直接粘贴对方的抖音、小红书或微博主页链接，或整段 App 分享口令…"
                      : "直接粘贴对方的抖音、小红书或微博主页链接，或整段 App 分享口令（支持 Ctrl/⌘ + Enter 开始读取）…"
                }
                className="w-full rounded-md border border-line bg-surface-2 px-3.5 py-2.5 pr-9 text-sm max-md:text-base text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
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
                    {debugMode ? (
                      <span
                        className="min-w-0 max-w-full truncate font-mono text-fg-secondary sm:max-w-[340px]"
                        title={parseResult.parsed.cleanedUrl}
                      >
                        {parseResult.parsed.cleanedUrl}
                      </span>
                    ) : (
                      <span className="min-w-0 text-fg-secondary">
                        已识别主页链接
                      </span>
                    )}
                    {parseResult.parsed.extractedFromShareText && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-success-bg px-1.5 py-0.5 text-[10px] text-success-fg">
                        <Check className="h-2.5 w-2.5" strokeWidth={1.75} />
                        已从分享文案中提取
                      </span>
                    )}
                    {debugMode &&
                      parseResult.parsed.removedTrackingParamsCount > 0 && (
                        <span className="rounded-md bg-hover px-1.5 py-0.5 text-[10px] tabular-nums text-fg-muted">
                          已清理 {parseResult.parsed.removedTrackingParamsCount}{" "}
                          个追踪参数
                        </span>
                      )}
                    {parseResult.parsed.isShortLink && (
                      <span className="rounded-md bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent-fg">
                        短链将在读取时自动跳转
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
                <span>{isMobile ? "应用内网页暂时没准备好，稍后再试" : "没检测到浏览器状态，点一下重试"}</span>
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
          {isBrowserUnavailable && !isMobile && (
            <div className="space-y-2.5 rounded-md border border-line bg-surface px-3.5 py-3 text-xs text-fg-secondary">
              <div className="flex items-start gap-2.5">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                <div className="space-y-1">
                  <div className="font-medium text-fg">没找到 Chrome 或 Edge</div>
                  <p className="text-[11px] leading-relaxed text-fg-muted">
                    安装其中一个后点「重新检测」即可，登录信息只保存在这台设备上。
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-4">
                <Button
                  variant="subtle"
                  size="sm"
                  icon={RefreshCw}
                  loading={browserChecking}
                  onClick={onRefreshBrowser}
                >
                  重新检测
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openSettings("collector")}
                >
                  去设置
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onSwitchToManual}
                >
                  改用文案 / 截图录入
                </Button>
              </div>
            </div>
          )}

          {/* Error Card */}
          {showErrorCard && (
            <div className="space-y-2.5 rounded-md border border-line bg-surface px-3.5 py-3 text-xs text-fg-secondary">
              <div className="flex items-center gap-2">
                <span className="size-1.5 shrink-0 rounded-full bg-danger-fg" aria-hidden="true" />
                <span className="font-medium text-fg">{errorMeta.message}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-3.5">
                {errorMeta.showSettingsLink && (
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => openSettings("collector")}
                  >
                    去设置
                  </Button>
                )}
                {errorMeta.canCloseAndRetry && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => void handleCloseBrowserAndRetry()}
                  >
                    关闭浏览器并重试
                  </Button>
                )}
                {errorMeta.canRetry && (
                  <Button
                    variant="subtle"
                    size="sm"
                    icon={RotateCcw}
                    onClick={() =>
                      void handleStartCollect(
                        inputText.trim() ? undefined : job?.inputUrl
                      )
                    }
                  >
                    重试
                  </Button>
                )}
                {errorMeta.canEditUrl && (
                  <Button
                    variant="ghost"
                    size="sm"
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
                  >
                    修改链接
                  </Button>
                )}
                {errorCode === "busy" &&
                  busyOtherContact &&
                  (busyOtherContact.ownerType === "self"
                    ? onSelectSelf
                    : onSelectContact) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (busyOtherContact.ownerType === "self") {
                          onSelectSelf?.();
                        } else {
                          onSelectContact?.(busyOtherContact.contactId);
                        }
                      }}
                    >
                      查看「{busyOtherContact.contactNickname}」
                    </Button>
                  )}
              </div>
            </div>
          )}

          {/* Section Chips + Auto-build + Start Button */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-fg-subtle">读取板块：</span>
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
                  <span>读完后自动整理印象</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {busyOtherContact && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] text-fg-secondary">
                  <span className="size-1.5 shrink-0 rounded-full bg-warning-fg" aria-hidden="true" />
                  <span>
                    正在为「{busyOtherContact.contactNickname}」读取主页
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

              <Button
                variant="primary"
                icon={Link2}
                loading={starting}
                disabled={
                  starting ||
                  isBrowserUnavailable ||
                  Boolean(busyOtherContact) ||
                  !parseResult?.parsed
                }
                onClick={() => handleStartCollect()}
              >
                {starting ? "正在准备…" : "开始读取主页"}
              </Button>
            </div>
          </div>

          {/* Privacy footnote */}
          <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-fg-subtle">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} />
            <span>
              {isSelf
                ? "只读取你主页公开可见（或当前登录账号可见）的内容，数据只保存在这台设备上。"
                : "只读取对方公开可见（或你的账号可见）的内容，数据只保存在这台设备上。"}
            </span>
          </div>

          {renderDebugPanel(job)}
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
