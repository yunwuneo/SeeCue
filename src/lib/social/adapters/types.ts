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

export interface SocialAdapterStore {
  profile: SocialProfileInfo;
  sections: Record<SocialSectionKey, SocialSectionResult>;
  lastSignalAt: Record<SocialSectionKey, number>;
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
  };
}

export interface SocialAdapterContext {
  page: Page;
  platform: SocialPlatform;
  ownerType: SocialCollectOwnerType;
  ephemeralMedia: Map<string, EphemeralItemMedia>;
  inputUrl: string;
  resolvedUrl: string;
  requestedSections: Record<SocialSectionKey, boolean>;
  signal: AbortSignal;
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
  waitForUser: (
    reason: SocialCollectWaitReason,
    message: string
  ) => Promise<"resume">;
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
