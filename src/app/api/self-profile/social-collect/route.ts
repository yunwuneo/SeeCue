import { NextResponse } from "next/server";
import { z } from "zod";
import { assertPrivacyPolicyAccepted } from "@/lib/compliance";
import { AppHttpError, handleApiError } from "@/lib/http";
import { assertSettingsWriteAllowed } from "@/lib/settings-guard";
import { startSocialCollectJob } from "@/lib/social/browser-manager";
import { parseSocialInput } from "@/lib/social/url-client";
import type { SocialSectionKey } from "@/types/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SectionKeyEnum = z.enum(["posts", "recommends", "likes", "favorites"]);

const SelfSocialCollectSchema = z
  .object({
    url: z.string().min(1).max(4000).optional(),
    inputText: z.string().min(1).max(4000).optional(),
    platform: z.enum(["douyin", "xiaohongshu", "weibo"]).optional(),
    selectedIndex: z.number().int().min(0).max(20).optional(),
    sections: z
      .union([
        z.array(SectionKeyEnum),
        z.object({
          posts: z.boolean().optional(),
          recommends: z.boolean().optional(),
          likes: z.boolean().optional(),
          favorites: z.boolean().optional(),
        }),
      ])
      .optional(),
    forceVisible: z.boolean().optional(),
    maxItemsPerSection: z.union([z.number().int().min(1).safe(), z.null()]).optional(),
  })
  .refine((data) => Boolean(data.url?.trim() || data.inputText?.trim()), {
    message: "请粘贴你的社交媒体主页链接（如抖音、小红书或微博主页）",
  });

function normalizeSelfSections(
  raw:
    | SocialSectionKey[]
    | Partial<Record<SocialSectionKey, boolean>>
    | undefined
): Record<SocialSectionKey, boolean> {
  if (!raw) {
    return {
      posts: true,
      recommends: false,
      likes: false,
      favorites: false,
    };
  }
  if (Array.isArray(raw)) {
    const selected = new Set<SocialSectionKey>(raw);
    return {
      posts: selected.has("posts"),
      recommends: selected.has("recommends"),
      likes: selected.has("likes"),
      favorites: selected.has("favorites"),
    };
  }
  return {
    posts: raw.posts ?? true,
    recommends: raw.recommends ?? false,
    likes: raw.likes ?? false,
    favorites: raw.favorites ?? false,
  };
}

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    await assertPrivacyPolicyAccepted();
    const body = await request.json();
    const parsed = SelfSocialCollectSchema.parse(body);
    const inputText = (parsed.url ?? parsed.inputText ?? "").trim();

    const urlCheck = parseSocialInput(inputText, parsed.selectedIndex ?? 0);
    if (!urlCheck.parsed) {
      throw new AppHttpError(
        400,
        urlCheck.error || "无效的社交媒体主页链接",
        "invalid_url"
      );
    }

    if (parsed.platform && urlCheck.parsed.platform !== parsed.platform) {
      throw new AppHttpError(
        400,
        `链接识别为 ${urlCheck.parsed.platform}，与所选平台 ${parsed.platform} 不一致`,
        "platform_mismatch"
      );
    }

    const sections = normalizeSelfSections(parsed.sections);
    const job = await startSocialCollectJob({
      ownerType: "self",
      selfProfileId: "default",
      ownerLabel: "我的画像",
      inputText,
      selectedIndex: parsed.selectedIndex,
      sections,
      forceVisible: parsed.forceVisible,
      maxItemsPerSection: parsed.maxItemsPerSection,
    });

    return NextResponse.json({ job }, { status: 202 });
  } catch (err) {
    return handleApiError(err);
  }
}
