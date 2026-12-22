import type { SocialPlatform } from "@/types/domain";
import { douyinAdapter } from "./douyin";
import type { SocialPlatformAdapter } from "./types";
import { weiboAdapter } from "./weibo";
import { xiaohongshuAdapter } from "./xiaohongshu";

const ADAPTER_MAP: Record<SocialPlatform, SocialPlatformAdapter> = {
  douyin: douyinAdapter,
  xiaohongshu: xiaohongshuAdapter,
  weibo: weiboAdapter,
};

export function getSocialAdapter(platform: SocialPlatform): SocialPlatformAdapter {
  return ADAPTER_MAP[platform];
}
