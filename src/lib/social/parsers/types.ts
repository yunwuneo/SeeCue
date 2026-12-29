import type {
  SocialCollectOwnerType,
  SocialItemMediaType,
  SocialPlatform,
  SocialProfileCollection,
  SocialSectionKey,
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

export interface MobileCapturedApiResponse {
  url: string;
  status: number;
  bodyText: string;
  method?: string;
  postData?: string | null;
  pageUrl?: string | null;
  sectionHint?: SocialSectionKey | null;
}

export interface MobileCapturedSignals {
  hasLoginWall: boolean;
  hasCaptcha: boolean;
  isSinglePost: boolean;
}

export interface MobileCapturedDomProfile {
  nickname?: string;
  handle?: string;
  uid?: string;
  bio?: string;
  ipLocation?: string;
  gender?: string;
  verifiedText?: string;
  stats?: Array<{ label: string; value: string }>;
  tags?: string[];
}

export interface MobileCapturedDomCard {
  id?: string;
  title?: string;
  text: string;
  publishedAt?: string;
  likesText?: string;
  tags?: string[];
  url?: string;
  coverUrl?: string;
  sectionHint?: SocialSectionKey | null;
}

export interface MobileCapturedDomSnapshot {
  profile?: MobileCapturedDomProfile | null;
  cards?: MobileCapturedDomCard[];
  bodyTextSample?: string;
  isPrivateHint?: boolean;
  authorProfileUrl?: string | null;
}

export interface MobileCapturedPayload {
  apiResponses: MobileCapturedApiResponse[];
  ssrState?: Record<string, unknown> | null;
  domSnapshot?: MobileCapturedDomSnapshot | null;
  pageUrl: string;
  pageTitle: string;
  signals: MobileCapturedSignals;
}

export interface ParseSocialCaptureOptions {
  inputUrl?: string;
  ownerType?: SocialCollectOwnerType;
  selfSecUid?: string | null;
  selfUid?: string | null;
  maxItemsPerSection?: number | null;
}

export interface ParsedSocialCaptureResult {
  collection: SocialProfileCollection;
  ephemeralMedia: Map<string, EphemeralItemMedia>;
}

export function isSupportedSocialPlatform(value: string): value is SocialPlatform {
  return value === "douyin" || value === "xiaohongshu" || value === "weibo";
}
