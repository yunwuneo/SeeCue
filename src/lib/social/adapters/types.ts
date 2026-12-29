import type { Page } from "playwright-core";
import type {
  SocialCollectOwnerType,
  SocialCollectPhase,
  SocialCollectWaitReason,
  SocialItemMediaType,
  SocialPlatform,
  SocialProfileCollection,
  SocialProfileInfo,
  SocialSectionItem,
  SocialSectionKey,
  SocialSectionResult,
  SocialSectionStatus,
} from "@/types/domain";

export interface EphemeralItemMedia {
  mediaType: SocialItemMediaType;
  coverUrl?: string;
  imageUrls?: string[];
  videoUrls?: string[];
  imageCount?: number;
  durationSec?: number;
  isPinned?: boolean;
  likesCount?: number;
}

export interface SocialSectionPaginationState {
  hasMore: boolean | null;
  emptyApiPages: number;
  lastApiAt: number;
}

export interface SocialAdapterStore {
  profile: SocialProfileInfo;
  sections: Record<SocialSectionKey, SocialSectionResult>;
  lastSignalAt: Record<SocialSectionKey, number>;
  pagination: Record<SocialSectionKey, SocialSectionPaginationState>;
}

export function createInitialAdapterStore(): SocialAdapterStore {
  return {
    profile: {
      stats: [],
      tags: [],
    },
    sections: {
      posts: { key: "posts", status: "skipped", items: [] },
      recommends: { key: "recommends", status: "skipped", items: [] },
      likes: { key: "likes", status: "skipped", items: [] },
      favorites: { key: "favorites", status: "skipped", items: [] },
    },
    lastSignalAt: {
      posts: 0,
      recommends: 0,
      likes: 0,
      favorites: 0,
    },
    pagination: {
      posts: { hasMore: null, emptyApiPages: 0, lastApiAt: 0 },
      recommends: { hasMore: null, emptyApiPages: 0, lastApiAt: 0 },
      likes: { hasMore: null, emptyApiPages: 0, lastApiAt: 0 },
      favorites: { hasMore: null, emptyApiPages: 0, lastApiAt: 0 },
    },
  };
}

export interface SocialWaitForUserResult {
  action: "resume" | "finish_early";
  trigger: "user_resume" | "window_closed" | "finish_early";
  deescalated: boolean;
}

export interface SocialAdapterContext {
  page: Page;
  platform: SocialPlatform;
  ownerType: SocialCollectOwnerType;
  ephemeralMedia: Map<string, EphemeralItemMedia>;
  inputUrl: string;
  resolvedUrl: string;
  requestedSections: Record<SocialSectionKey, boolean>;
  maxItemsPerSection: number | null;
  signal: AbortSignal;
  finishEarlySignal: AbortSignal;
  isFinishEarlyRequested: () => boolean;
  isRestoringNavigation: boolean;
  store: SocialAdapterStore;
  log: (level: "info" | "warn" | "error", text: string) => void;
  setPhase: (phase: SocialCollectPhase) => void;
  setSectionProgress: (
    key: SocialSectionKey,
    progress: {
      status: SocialSectionStatus | "pending" | "collecting";
      count: number;
      message?: string;
    }
  ) => void;
  updatePageInfo: (info: { currentUrl?: string; pageHint?: string }) => void;
  onSelfProfileDetected?: (info: {
    selfSecUid: string;
    allowExplicitSelf: boolean;
  }) => void;
  waitForUser: (
    reason: SocialCollectWaitReason,
    message: string,
    options?: { retryNotice?: string }
  ) => Promise<SocialWaitForUserResult>;
}

export interface SocialPlatformAdapter {
  platform: SocialPlatform;
  attachListeners: (ctx: SocialAdapterContext) => () => void;
  collect: (ctx: SocialAdapterContext) => Promise<SocialProfileCollection>;
  captureCurrent: (ctx: SocialAdapterContext) => Promise<SocialProfileCollection>;
}

export interface SafeJsonRequestMeta {
  method: string;
  postData: string | null;
  contentType: string;
  status: number;
  resourceType: string;
}

export type SafeJsonListenerEntry = {
  match: (url: string, meta?: SafeJsonRequestMeta) => boolean;
  onJson: (url: string, data: unknown, meta?: SafeJsonRequestMeta) => void;
  allowNonJsonContentType?: boolean;
};

export type SafeJsonListenerCleanup = (() => void) & {
  flushPending: (timeoutMs?: number) => Promise<void>;
};

export type SectionItemInput = Partial<SocialSectionItem> & { text: string };
