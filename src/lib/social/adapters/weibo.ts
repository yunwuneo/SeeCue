import type { SocialSectionItem, SocialSectionKey } from "@/types/domain";
import { detectSinglePostHint, isAllowedPlatformUrl } from "../url-client";
import {
  appendSectionItems,
  buildCollectionFromStore,
  clickSemanticTab,
  detectCommonPageSignals,
  extractGenericDomCards,
  finalizeCapturedSections,
  formatCountText,
  formatTimestamp,
  isTerminalSectionStatus,
  mergeProfileInfo,
  normalizeText,
  randomBetween,
  registerSafeJsonListeners,
  setSectionStatus,
  sleepAbortable,
  smoothScrollCollect,
  throwIfAborted,
} from "./common";
import type { SocialAdapterContext, SocialPlatformAdapter } from "./types";

function parseWeiboProfileInfo(raw: unknown, ctx: SocialAdapterContext): void {
  if (!raw || typeof raw !== "object") return;
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;
  const user =
    data.user && typeof data.user === "object"
      ? (data.user as Record<string, unknown>)
      : null;
  if (!user) return;

  const stats: Array<{ label: string; value: string }> = [];
  const pushStat = (label: string, val: unknown) => {
    const formatted = formatCountText(val);
    if (formatted) stats.push({ label, value: formatted });
  };
  pushStat("关注", user.friends_count);
  pushStat("粉丝", user.followers_count);
  pushStat("微博", user.statuses_count);

  const gender =
    user.gender === "m" ? "男" : user.gender === "f" ? "女" : undefined;

  mergeProfileInfo(ctx.store.profile, {
    nickname: user.screen_name ? String(user.screen_name) : undefined,
    handle: user.domain ? String(user.domain) : undefined,
    uid: user.idstr ? String(user.idstr) : user.id ? String(user.id) : undefined,
    bio: user.description ? String(user.description) : undefined,
    ipLocation: user.location ? String(user.location) : undefined,
    gender,
    verifiedText: user.verified_reason ? String(user.verified_reason) : undefined,
    stats,
  });
}

function parseWeiboProfileDetail(raw: unknown, ctx: SocialAdapterContext): void {
  if (!raw || typeof raw !== "object") return;
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;

  const tags: string[] = [];
  if (data.education && typeof data.education === "object") {
    const school = (data.education as Record<string, unknown>).school;
    if (school) tags.push(String(school));
  }
  if (data.career && typeof data.career === "object") {
    const company = (data.career as Record<string, unknown>).company;
    if (company) tags.push(String(company));
  }
  if (Array.isArray(data.label_desc)) {
    for (const item of data.label_desc) {
      if (item && typeof item === "object") {
        const name = (item as Record<string, unknown>).name;
        if (name) tags.push(String(name));
      }
    }
  }

  mergeProfileInfo(ctx.store.profile, {
    bio: data.description ? String(data.description) : undefined,
    ipLocation: data.ip_location
      ? String(data.ip_location).replace(/^IP属地[:：]\s*/i, "")
      : undefined,
    tags,
  });
}

function parseWeiboStatuses(raw: unknown): SocialSectionItem[] {
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  const data =
    obj.data && typeof obj.data === "object"
      ? (obj.data as Record<string, unknown>)
      : obj;
  const list = Array.isArray(data.list) ? data.list : [];
  const items: SocialSectionItem[] = [];

  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const s = entry as Record<string, unknown>;
    const id = s.idstr ? String(s.idstr) : s.id ? String(s.id) : "";
    const isRepost = Boolean(s.retweeted_status);
    let body = normalizeText(s.text_raw || s.text || "");
    if (isRepost && s.retweeted_status && typeof s.retweeted_status === "object") {
      const rt = s.retweeted_status as Record<string, unknown>;
      const rtText = normalizeText(rt.text_raw || rt.text || "", 120);
      if (rtText) {
        body = body ? `${body} // ${rtText}` : rtText;
      }
      if (!body.startsWith("[转发]")) {
        body = `[转发] ${body}`;
      }
    }
    if (!body) continue;

    // Extract #topic# tags
    const tags: string[] = [];
    const topicMatches = body.match(/#([^#\n]{1,24})#/g) || [];
    for (const tm of topicMatches) {
      tags.push(tm.replace(/#/g, "").trim());
    }

    const user =
      s.user && typeof s.user === "object"
        ? (s.user as Record<string, unknown>)
        : null;
    const userId = user?.idstr ? String(user.idstr) : user?.id ? String(user.id) : "";
    const mblogid = s.mblogid ? String(s.mblogid) : "";
    const url =
      userId && mblogid
        ? `https://weibo.com/${encodeURIComponent(userId)}/${encodeURIComponent(mblogid)}`
        : undefined;

    items.push({
      id: id ? `wb_${id}` : "",
      text: normalizeText(body, 240),
      publishedAt: formatTimestamp(s.created_at),
      likesText: formatCountText(s.attitudes_count),
      tags: tags.slice(0, 6),
      ...(isRepost ? { isRepost: true } : {}),
      ...(url ? { url } : {}),
    });
  }

  return items;
}

async function extractWeiboProfileFromDom(ctx: SocialAdapterContext): Promise<void> {
  try {
    const domProfile = await ctx.page.evaluate(() => {
      const pick = (selectors: string[]) => {
        for (const s of selectors) {
          const el = document.querySelector(s);
          const t = el?.textContent?.replace(/\s+/g, " ").trim();
          if (t) return t;
        }
        return undefined;
      };
      const nickname = pick([
        '[class*="ProfileHeader_name"]',
        ".profile-name",
        "h1",
      ]);
      const bio = pick([
        '[class*="ProfileHeader_intro"]',
        '[class*="ProfileHeader_desc"]',
        ".profile-desc",
      ]);
      const bodyText = document.body?.innerText || "";
      const ipMatch = bodyText.match(/IP属地[:：]\s*([^\s\n]+)/);
      const stats: Array<{ label: string; value: string }> = [];
      for (const label of ["粉丝", "关注", "微博"]) {
        const re = new RegExp(`([0-9.]+[万wWkK]?)\\s*${label}`);
        const m = bodyText.match(re);
        if (m?.[1]) stats.push({ label, value: m[1] });
      }
      return {
        nickname,
        bio,
        ipLocation: ipMatch?.[1],
        stats,
      };
    });
    mergeProfileInfo(ctx.store.profile, domProfile);
  } catch {
    // Ignore DOM read failure
  }
}

async function collectWeiboSection(
  ctx: SocialAdapterContext,
  key: SocialSectionKey
): Promise<void> {
  throwIfAborted(ctx.signal);

  if (key === "recommends") {
    setSectionStatus(ctx, "recommends", "unsupported", "微博不支持「推荐」板块");
    return;
  }

  ctx.setPhase(key);

  if (key === "favorites") {
    setSectionStatus(
      ctx,
      "favorites",
      "unsupported",
      "微博个人主页不支持查看他人收藏列表"
    );
    return;
  }

  if (!ctx.requestedSections[key]) {
    setSectionStatus(ctx, key, "skipped", "未勾选采集");
    return;
  }

  ctx.setSectionProgress(key, {
    status: "collecting",
    count: ctx.store.sections[key].items.length,
  });

  if (key === "posts") {
    // Switch from "精选" to "微博" tab if available
    const clicked = await clickSemanticTab(ctx.page, [/^微博$/]);
    if (clicked === "clicked") {
      await sleepAbortable(randomBetween(1100, 1600), ctx.signal);
    }
  } else if (key === "likes") {
    const clicked = await clickSemanticTab(ctx.page, [/^赞$/, /^点赞$/]);
    if (clicked === "not_found") {
      setSectionStatus(ctx, "likes", "unsupported", "当前微博主页未展示「赞」Tab");
      return;
    }
    await sleepAbortable(randomBetween(1200, 1800), ctx.signal);
  }

  const label = key === "posts" ? "微博" : "赞";
  const signals = await detectCommonPageSignals(ctx.page);
  if (signals.hasCaptcha) {
    await ctx.waitForUser(
      "captcha",
      `采集微博「${label}」时触发安全验证，请在浏览器窗口完成后点击“我已处理，继续”。`
    );
    await sleepAbortable(1000, ctx.signal);
  }

  await smoothScrollCollect(
    ctx.page,
    ctx.signal,
    () => ctx.store.sections[key].items.length
  );

  // DOM fallback
  if (ctx.store.sections[key].items.length === 0) {
    const domItems = await extractGenericDomCards(
      ctx.page,
      [
        "article",
        '[class*="Feed_body"]',
        '[class*="detail_wbtext"]',
        ".wb-text",
      ],
      `wb_${key}`,
      undefined,
      ctx.platform
    );
    if (domItems.length > 0) {
      appendSectionItems(ctx, key, domItems);
    }
  }

  const count = ctx.store.sections[key].items.length;
  if (count > 0) {
    setSectionStatus(ctx, key, "collected", `已采集 ${count} 条${label}`);
    ctx.log("info", `微博「${label}」采集完成，共 ${count} 条`);
  } else {
    const isPrivate = await ctx.page
      .evaluate(() =>
        /仅自己可见|暂无内容|对方已设置|没有权限|全部可见范围|登录后查看/.test(
          (document.body?.innerText || "").slice(0, 3000)
        )
      )
      .catch(() => false);
    if (isPrivate) {
      setSectionStatus(ctx, key, "private", `「${label}」内容暂不可见或需权限`);
    } else {
      setSectionStatus(ctx, key, "empty", `未采集到公开${label}内容`);
    }
  }
}

export const weiboAdapter: SocialPlatformAdapter = {
  platform: "weibo",

  attachListeners(ctx) {
    return registerSafeJsonListeners(
      ctx.page,
      ctx.signal,
      [
        {
          match: (url) => url.includes("/ajax/profile/info"),
          onJson: (_url, data) => parseWeiboProfileInfo(data, ctx),
        },
        {
          match: (url) => url.includes("/ajax/profile/detail"),
          onJson: (_url, data) => parseWeiboProfileDetail(data, ctx),
        },
        {
          match: (url) => url.includes("/ajax/statuses/mymblog"),
          onJson: (_url, data) => {
            if (!ctx.requestedSections.posts) return;
            const items = parseWeiboStatuses(data);
            if (items.length > 0) {
              const added = appendSectionItems(ctx, "posts", items);
              if (added > 0 && !isTerminalSectionStatus(ctx.store.sections.posts.status)) {
                ctx.setSectionProgress("posts", {
                  status: "collecting",
                  count: ctx.store.sections.posts.items.length,
                });
              }
            }
          },
        },
        {
          match: (url) => url.includes("/ajax/statuses/likelist"),
          onJson: (_url, data) => {
            if (!ctx.requestedSections.likes) return;
            const items = parseWeiboStatuses(data);
            if (items.length > 0) {
              const added = appendSectionItems(ctx, "likes", items);
              if (added > 0 && !isTerminalSectionStatus(ctx.store.sections.likes.status)) {
                ctx.setSectionProgress("likes", {
                  status: "collecting",
                  count: ctx.store.sections.likes.items.length,
                });
              }
            }
          },
        },
      ],
      ctx.log
    );
  },

  async collect(ctx) {
    throwIfAborted(ctx.signal);
    ctx.setPhase("navigating");
    ctx.log("info", `正在打开微博页面：${ctx.resolvedUrl}`);

    await ctx.page.goto(ctx.resolvedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleepAbortable(randomBetween(2000, 3000), ctx.signal);
    ctx.updatePageInfo({ currentUrl: ctx.page.url() });

    // Weibo visitor / passport login redirect is allowed in allowlist
    let signals = await detectCommonPageSignals(ctx.page);
    if (
      /passport\.weibo\.com|login\.sina\.com\.cn/i.test(ctx.page.url()) ||
      signals.hasLoginWall
    ) {
      await extractWeiboProfileFromDom(ctx);
      if (!ctx.store.profile.nickname && ctx.store.sections.posts.items.length === 0) {
        await ctx.waitForUser(
          "login",
          "微博需要访客验证或登录后查看主页，请在浏览器窗口完成后点击“我已处理，继续”。"
        );
        await sleepAbortable(1600, ctx.signal);
        signals = await detectCommonPageSignals(ctx.page);
      }
    }

    if (signals.hasCaptcha) {
      await ctx.waitForUser(
        "captcha",
        "微博触发了安全验证，请在浏览器窗口完成后点击“我已处理，继续”。"
      );
      await sleepAbortable(1200, ctx.signal);
    }

    // Single post redirect handling
    if (detectSinglePostHint(ctx.page.url(), "weibo")) {
      const authorUrl = await ctx.page
        .evaluate(() => {
          const link = document.querySelector(
            'header a[href*="weibo.com/u/"], a[href*="/u/"]'
          ) as HTMLAnchorElement | null;
          return link?.href || null;
        })
        .catch(() => null);

      if (authorUrl && isAllowedPlatformUrl(authorUrl, "weibo")) {
        await ctx.page.goto(authorUrl, {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        });
        await sleepAbortable(randomBetween(1500, 2200), ctx.signal);
        if (isAllowedPlatformUrl(ctx.page.url(), "weibo")) {
          ctx.resolvedUrl = ctx.page.url();
        }
      } else {
        await ctx.waitForUser(
          "single_post",
          "当前打开的是单条微博，请在浏览器窗口点击作者头像进入主页后，再点击“我已处理，继续”。"
        );
        if (isAllowedPlatformUrl(ctx.page.url(), "weibo")) {
          ctx.resolvedUrl = ctx.page.url();
        }
      }
    }

    ctx.setPhase("profile");
    if (isAllowedPlatformUrl(ctx.page.url(), "weibo")) {
      ctx.resolvedUrl = ctx.page.url();
    }
    await extractWeiboProfileFromDom(ctx);
    ctx.updatePageInfo({
      currentUrl: ctx.page.url(),
      pageHint: ctx.store.profile.nickname
        ? `已识别主页：${ctx.store.profile.nickname}`
        : undefined,
    });

    setSectionStatus(ctx, "recommends", "unsupported", "微博不支持「推荐」板块");
    await collectWeiboSection(ctx, "posts");
    await collectWeiboSection(ctx, "likes");
    await collectWeiboSection(ctx, "favorites");

    return buildCollectionFromStore(ctx);
  },

  async captureCurrent(ctx) {
    await extractWeiboProfileFromDom(ctx);
    if (ctx.store.sections.posts.items.length === 0) {
      const domItems = await extractGenericDomCards(
        ctx.page,
        ["article", '[class*="Feed_body"]', ".wb-text"],
        "wb_cap",
        undefined,
        ctx.platform
      );
      if (domItems.length > 0) {
        appendSectionItems(ctx, "posts", domItems);
        setSectionStatus(ctx, "posts", "partial", `手动抓取当前页 ${domItems.length} 条`);
      }
    }
    setSectionStatus(ctx, "recommends", "unsupported", "微博不支持「推荐」板块");
    setSectionStatus(
      ctx,
      "favorites",
      "unsupported",
      "微博个人主页不支持查看他人收藏列表"
    );
    finalizeCapturedSections(ctx.store, ctx.requestedSections, ctx.setSectionProgress);
    return buildCollectionFromStore(ctx);
  },
};
