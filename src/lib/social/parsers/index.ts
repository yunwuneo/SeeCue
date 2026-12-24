import type { SocialPlatform, SocialSectionKey } from "@/types/domain";
import { parseDouyinCapture } from "./douyin";
import type {
  MobileCapturedPayload,
  ParsedSocialCaptureResult,
  ParseSocialCaptureOptions,
} from "./types";
import { parseWeiboCapture } from "./weibo";
import { parseXiaohongshuCapture } from "./xiaohongshu";

export * from "./types";
export { parseDouyinCapture, extractDouyinSecUid } from "./douyin";
export { parseXiaohongshuCapture, extractXhsUserId } from "./xiaohongshu";
export { parseWeiboCapture, extractWeiboUid } from "./weibo";
export { DEFAULT_MAX_ITEMS_PER_SECTION, parseCountNumber } from "./common";

export function parseCapturedSocialData(
  platform: SocialPlatform,
  targetUrl: string,
  captured: MobileCapturedPayload,
  requestedSections: Record<SocialSectionKey, boolean>,
  options?: ParseSocialCaptureOptions
): ParsedSocialCaptureResult {
  if (platform === "douyin") {
    return parseDouyinCapture(targetUrl, captured, requestedSections, options);
  }
  if (platform === "xiaohongshu") {
    return parseXiaohongshuCapture(targetUrl, captured, requestedSections, options);
  }
  return parseWeiboCapture(targetUrl, captured, requestedSections, options);
}
