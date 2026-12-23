import "@/db/node-bootstrap";
import type { BrowserContext, Page } from "playwright-core";
import {
  MAX_TOTAL_ASSETS_PER_SNAPSHOT,
  saveMediaAssetBuffer,
} from "@/db/repositories";
import type {
  SocialCapturedMediaRef,
  SocialCollectOwnerType,
  SocialItemMediaMeta,
  SocialMediaAnalysisSettings,
  SocialPlatform,
  SocialSectionKey,
  SocialSectionResult,
} from "@/types/domain";
import type { EphemeralItemMedia } from "./adapters/types";
import {
  fetchSafePlatformImage,
  fetchSafePlatformVideo,
} from "./media-fetcher";
import type { SelectedMediaItem } from "./media-selector";

const TOTAL_PHASE_TIMEOUT_MS = 60_000;
const SINGLE_ITEM_TIMEOUT_MS = 18_000;
const MAX_IMAGE_LONG_EDGE = 960;
const JPEG_QUALITY = 0.82;
const RAW_FALLBACK_MAX_BYTES = 2 * 1024 * 1024;
const VIDEO_METADATA_TIMEOUT_MS = 3_000;
const VIDEO_SEEK_TIMEOUT_MS = 2_500;

const FRAME_RATIOS_BY_COUNT: Record<number, number[]> = {
  1: [0.35],
  2: [0.20, 0.72],
  3: [0.15, 0.50, 0.82],
  4: [0.12, 0.38, 0.65, 0.86],
};

export interface MediaCaptureProgressUpdate {
  total: number;
  captured: number;
  framesCaptured: number;
  degradedCount: number;
  failedCount: number;
  currentItemTitle?: string;
}

export interface MediaCaptureResult {
  captured: number;
  framesCaptured: number;
  degradedCount: number;
  failedCount: number;
  totalAssetsSaved: number;
  stoppedReason?: "user_skipped" | "phase_timeout" | "asset_limit";
}

function parseJpegDataUrl(dataUrl: string): Buffer {
  const match = dataUrl.match(/^data:image\/jpeg;base64,(.+)$/);
  if (!match || !match[1]) {
    throw new Error("画布转码未返回有效的 JPEG Data URL");
  }
  const buf = Buffer.from(match[1], "base64");
  if (buf.length === 0) {
    throw new Error("画布转码返回空图片");
  }
  return buf;
}

function getFrameRatios(maxFrames: number): number[] {
  const clamped = Math.min(4, Math.max(1, Math.trunc(maxFrames)));
  return FRAME_RATIOS_BY_COUNT[clamped] || FRAME_RATIOS_BY_COUNT[3];
}

function uniqueUrls(urls: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (!raw || typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function createCookieGetter(
  context: BrowserContext
): (url: URL) => Promise<string | undefined> {
  return async (url: URL) => {
    try {
      const cookies = await context.cookies([url.toString()]);
      if (!cookies || cookies.length === 0) return undefined;
      return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    } catch {
      return undefined;
    }
  };
}

function ensureItemMediaMeta(
  item: { media?: SocialItemMediaMeta },
  selected: SelectedMediaItem
): SocialItemMediaMeta {
  const existing: SocialItemMediaMeta = item.media
    ? { ...item.media }
    : {
        mediaType: selected.media.mediaType,
        ...(selected.media.imageCount !== undefined
          ? { imageCount: selected.media.imageCount }
          : {}),
        ...(selected.media.durationSec !== undefined
          ? { durationSec: selected.media.durationSec }
          : {}),
        ...(selected.media.isPinned ? { isPinned: true } : {}),
        selectedForDeepDive: true,
        captureStatus: "not_selected",
        capturedAssetIds: [],
      };
  existing.selectedForDeepDive = true;
  existing.selectionReason = selected.reason;
  existing.selectionReasons = selected.reasons;
  if (selected.note) {
    existing.selectionNote = selected.note;
  }
  existing.capturedAssetIds = [...(existing.capturedAssetIds || [])];
  existing.capturedMedia = existing.capturedMedia
    ? [...existing.capturedMedia]
    : [];
  item.media = existing;
  return existing;
}

function formatErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || "unknown");
  return raw.slice(0, 180);
}

async function transcodeImageInHelperPage(
  helperPage: Page,
  buffer: Buffer,
  mimeType: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  try {
    const base64 = buffer.toString("base64");
    const dataUrl = await helperPage.evaluate(
      async ({ b64, mime, maxEdge, quality }) => {
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: mime });
        const bitmap = await createImageBitmap(blob);
        try {
          const w = bitmap.width;
          const h = bitmap.height;
          if (!w || !h) {
            throw new Error("invalid image dimensions");
          }
          const longEdge = Math.max(w, h);
          const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;
          const targetW = Math.max(1, Math.round(w * scale));
          const targetH = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            throw new Error("canvas 2d context unavailable");
          }
          ctx.drawImage(bitmap, 0, 0, targetW, targetH);
          return canvas.toDataURL("image/jpeg", quality);
        } finally {
          bitmap.close();
        }
      },
      {
        b64: base64,
        mime: mimeType,
        maxEdge: MAX_IMAGE_LONG_EDGE,
        quality: JPEG_QUALITY,
      }
    );
    return {
      buffer: parseJpegDataUrl(dataUrl),
      mimeType: "image/jpeg",
    };
  } catch (err) {
    // Safe raw buffer fallback for already-small standard web raster images
    const isFallbackMime =
      mimeType === "image/jpeg" ||
      mimeType === "image/png" ||
      mimeType === "image/webp";
    if (isFallbackMime && buffer.length <= RAW_FALLBACK_MAX_BYTES) {
      return { buffer, mimeType };
    }
    throw err;
  }
}

interface ExtractedFrameData {
  dataUrl: string;
  timestampSec: number;
}

async function extractVideoFramesInHelperPage(
  helperPage: Page,
  videoBuffer: Buffer,
  videoMimeType: string,
  ratios: number[],
  fallbackDurationSec?: number
): Promise<ExtractedFrameData[]> {
  const base64 = videoBuffer.toString("base64");
  return helperPage.evaluate(
    async ({
      b64,
      mime,
      frameRatios,
      fallbackDuration,
      metaTimeoutMs,
      seekTimeoutMs,
      maxEdge,
      quality,
    }) => {
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mime || "video/mp4" });
      const objectUrl = URL.createObjectURL(blob);
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.src = objectUrl;

      const waitForEvent = (
        target: HTMLVideoElement,
        eventName: string,
        timeoutMs: number
      ) =>
        new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error(`video ${eventName} timeout`));
          }, timeoutMs);
          const onOk = () => {
            cleanup();
            resolve();
          };
          const onErr = () => {
            cleanup();
            reject(new Error("video decode error"));
          };
          const cleanup = () => {
            window.clearTimeout(timer);
            target.removeEventListener(eventName, onOk);
            target.removeEventListener("error", onErr);
          };
          target.addEventListener(eventName, onOk, { once: true });
          target.addEventListener("error", onErr, { once: true });
        });

      const seekTo = async (sec: number): Promise<void> => {
        if (Math.abs(video.currentTime - sec) < 0.05 && video.readyState >= 2) {
          return;
        }
        const seekPromise = waitForEvent(video, "seeked", seekTimeoutMs);
        video.currentTime = sec;
        await seekPromise;
      };

      const computeAverageLuma = (
        canvas: HTMLCanvasElement,
        ctx: CanvasRenderingContext2D
      ): number => {
        try {
          const sampleSize = 16;
          const probe = document.createElement("canvas");
          probe.width = sampleSize;
          probe.height = sampleSize;
          const pCtx = probe.getContext("2d");
          if (!pCtx) return 128;
          pCtx.drawImage(canvas, 0, 0, sampleSize, sampleSize);
          const data = pCtx.getImageData(0, 0, sampleSize, sampleSize).data;
          let sum = 0;
          const pixels = sampleSize * sampleSize;
          for (let i = 0; i < data.length; i += 4) {
            sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          }
          return pixels > 0 ? sum / pixels : 128;
        } catch {
          return 128;
        }
      };

      const drawCurrentFrame = (
        canvas: HTMLCanvasElement,
        ctx: CanvasRenderingContext2D
      ): { dataUrl: string; avgLuma: number } => {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) {
          throw new Error("video has zero dimensions");
        }
        const longEdge = Math.max(vw, vh);
        const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const avgLuma = computeAverageLuma(canvas, ctx);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        return { dataUrl, avgLuma };
      };

      const results: Array<{ dataUrl: string; timestampSec: number }> = [];
      try {
        await waitForEvent(video, "loadedmetadata", metaTimeoutMs);
        const rawDuration =
          Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : typeof fallbackDuration === "number" && fallbackDuration > 0
              ? fallbackDuration
              : 0;

        if (!rawDuration || rawDuration <= 0) {
          throw new Error("video duration unavailable");
        }

        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("canvas 2d context unavailable");
        }

        const maxSeek = Math.max(0.05, rawDuration - 0.1);
        for (const ratio of frameRatios) {
          let targetSec = Math.min(Math.max(0.05, rawDuration * ratio), maxSeek);
          await seekTo(targetSec);
          let frame = drawCurrentFrame(canvas, ctx);

          // Avoid pure-black / pure-white transition frames with 1 retry (+1.2s)
          if ((frame.avgLuma < 14 || frame.avgLuma > 245) && targetSec + 1.2 <= maxSeek) {
            const retrySec = Math.min(maxSeek, targetSec + 1.2);
            try {
              await seekTo(retrySec);
              const retryFrame = drawCurrentFrame(canvas, ctx);
              targetSec = retrySec;
              frame = retryFrame;
            } catch {
              // Keep initial frame if retry seek fails
            }
          }

          results.push({
            dataUrl: frame.dataUrl,
            timestampSec: Math.round(targetSec * 100) / 100,
          });
        }
      } finally {
        try {
          video.pause();
          video.removeAttribute("src");
          video.load();
        } catch {
          // Ignore teardown errors
        }
        URL.revokeObjectURL(objectUrl);
      }

      return results;
    },
    {
      b64: base64,
      mime: videoMimeType,
      frameRatios: ratios,
      fallbackDuration: fallbackDurationSec,
      metaTimeoutMs: VIDEO_METADATA_TIMEOUT_MS,
      seekTimeoutMs: VIDEO_SEEK_TIMEOUT_MS,
      maxEdge: MAX_IMAGE_LONG_EDGE,
      quality: JPEG_QUALITY,
    }
  );
}

async function runWithItemDeadline<T>(
  promise: Promise<T>,
  remainingMs: number,
  signal?: AbortSignal
): Promise<T> {
  // Absorb late rejection if deadline or abort wins the race
  promise.catch(() => {});
  if (remainingMs <= 0) {
    throw new Error("单作品处理已超时");
  }
  if (signal?.aborted) {
    throw new Error("媒体抓取已中止");
  }
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("单作品处理超时")), remainingMs);
        if (signal) {
          onAbort = () => reject(new Error("媒体抓取已中止"));
          signal.addEventListener("abort", onAbort, { once: true });
        }
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

export async function captureSelectedSocialMedia(params: {
  context: BrowserContext;
  platform: SocialPlatform;
  ownerType: SocialCollectOwnerType;
  contactId?: string | null;
  sections: Record<SocialSectionKey, SocialSectionResult>;
  ephemeralMedia: Map<string, EphemeralItemMedia>;
  selectedItems: SelectedMediaItem[];
  settings: SocialMediaAnalysisSettings;
  signal?: AbortSignal;
  isSkippedOrCancelled: () => boolean;
  onProgress?: (progress: MediaCaptureProgressUpdate) => void;
  log?: (level: "info" | "warn" | "error", text: string) => void;
}): Promise<MediaCaptureResult> {
  const {
    context,
    platform,
    ownerType,
    sections,
    ephemeralMedia,
    selectedItems,
    settings,
    signal,
    isSkippedOrCancelled,
    onProgress,
    log,
  } = params;

  const assetContactId = ownerType === "contact" ? params.contactId || null : null;
  const total = selectedItems.length;
  let captured = 0;
  let framesCaptured = 0;
  let degradedCount = 0;
  let failedCount = 0;
  let totalAssetsSaved = 0;
  let stoppedReason: MediaCaptureResult["stoppedReason"];

  const report = (currentItemTitle?: string) => {
    onProgress?.({
      total,
      captured,
      framesCaptured,
      degradedCount,
      failedCount,
      ...(currentItemTitle ? { currentItemTitle } : {}),
    });
  };

  if (total === 0) {
    return {
      captured: 0,
      framesCaptured: 0,
      degradedCount: 0,
      failedCount: 0,
      totalAssetsSaved: 0,
    };
  }

  const phaseDeadline = Date.now() + TOTAL_PHASE_TIMEOUT_MS;
  const getCookiesForUrl = createCookieGetter(context);
  let helperPage: Page | null = null;

  const ensureHelperPage = async (): Promise<Page> => {
    if (helperPage && !helperPage.isClosed()) {
      return helperPage;
    }
    helperPage = await context.newPage();
    await helperPage.goto("about:blank");
    return helperPage;
  };

  const findSectionItem = (section: SocialSectionKey, itemId: string) =>
    sections[section]?.items.find((it) => it.id === itemId);

  const downloadAndSaveImage = async (
    url: string,
    kind: "image" | "cover",
    itemAbort: AbortController,
    timeoutMs: number
  ): Promise<SocialCapturedMediaRef> => {
    const assertActive = () => {
      if (itemAbort.signal.aborted || isSkippedOrCancelled()) {
        throw new Error("媒体抓取已中止");
      }
    };
    assertActive();
    const fetched = await fetchSafePlatformImage({
      url,
      platform,
      getCookiesForUrl,
      signal: itemAbort.signal,
      timeoutMs: Math.min(8_000, Math.max(1_500, timeoutMs)),
    });
    assertActive();
    const page = await ensureHelperPage();
    assertActive();
    const transcoded = await transcodeImageInHelperPage(
      page,
      fetched.buffer,
      fetched.mimeType
    );
    assertActive();
    const saved = await saveMediaAssetBuffer({
      contactId: assetContactId,
      assetType: "social_item_image",
      buffer: transcoded.buffer,
      mimeType: transcoded.mimeType,
    });
    return { assetId: saved.id, kind };
  };

  try {
    for (const selected of selectedItems) {
      if (signal?.aborted || isSkippedOrCancelled()) {
        stoppedReason = "user_skipped";
        log?.("info", "已收到跳过/取消指令，停止后续媒体深挖并保留已抓取内容");
        break;
      }

      const remainingPhaseMs = phaseDeadline - Date.now();
      if (remainingPhaseMs <= 1_000) {
        stoppedReason = "phase_timeout";
        log?.("warn", "媒体深挖总耗时达到 60 秒上限，提前结束并保留已完成作品");
        break;
      }

      if (totalAssetsSaved >= MAX_TOTAL_ASSETS_PER_SNAPSHOT) {
        stoppedReason = "asset_limit";
        log?.(
          "warn",
          `已达到单快照媒体资产上限（${MAX_TOTAL_ASSETS_PER_SNAPSHOT}），停止继续抓取`
        );
        break;
      }

      const item = findSectionItem(selected.section, selected.itemId);
      const ephemeral = ephemeralMedia.get(selected.itemId) || selected.media;
      if (!item || !ephemeral) {
        continue;
      }

      const meta = ensureItemMediaMeta(item, selected);
      const displayTitle = (item.title || item.text || "无文案作品").slice(0, 32);
      report(displayTitle);

      const itemDeadline = Math.min(
        phaseDeadline,
        Date.now() + SINGLE_ITEM_TIMEOUT_MS
      );
      const itemAbort = new AbortController();
      let timedOut = false;
      const itemTimer = setTimeout(() => {
        timedOut = true;
        itemAbort.abort("item_timeout");
      }, Math.max(1_000, itemDeadline - Date.now()));

      const onExternalAbort = () => {
        itemAbort.abort("user_skipped_or_cancelled");
      };
      if (signal) {
        if (signal.aborted) {
          itemAbort.abort("user_skipped_or_cancelled");
        } else {
          signal.addEventListener("abort", onExternalAbort, { once: true });
        }
      }

      const refs: SocialCapturedMediaRef[] = [];
      let itemStatus: SocialItemMediaMeta["captureStatus"] = "failed";
      let itemError: string | undefined;

      try {
        await runWithItemDeadline(
          (async () => {
            if (ephemeral.mediaType === "video") {
              const canTryVideoFrames =
                settings.enableVideoFrameCapture &&
                platform !== "xiaohongshu" &&
                Boolean(ephemeral.videoUrls && ephemeral.videoUrls.length > 0);

              let videoFrameRefs: SocialCapturedMediaRef[] = [];
              let lastVideoErr: string | undefined;

              if (canTryVideoFrames) {
                const videoCandidates = uniqueUrls(ephemeral.videoUrls || []).slice(0, 2);
                const ratios = getFrameRatios(settings.maxFramesPerVideo);
                const remainingAssets =
                  MAX_TOTAL_ASSETS_PER_SNAPSHOT - totalAssetsSaved;
                const cappedRatios = ratios.slice(0, Math.max(1, remainingAssets));

                for (const videoUrl of videoCandidates) {
                  if (itemAbort.signal.aborted || isSkippedOrCancelled()) break;
                  const rem = itemDeadline - Date.now();
                  if (rem < 2_500) {
                    lastVideoErr = "剩余时间不足以完成视频抽帧";
                    break;
                  }
                  try {
                    const fetchedVideo = await fetchSafePlatformVideo({
                      url: videoUrl,
                      platform,
                      getCookiesForUrl,
                      signal: itemAbort.signal,
                      timeoutMs: Math.min(12_000, Math.max(2_000, rem - 1_500)),
                    });
                    if (itemAbort.signal.aborted || isSkippedOrCancelled()) break;
                    const page = await ensureHelperPage();
                    if (itemAbort.signal.aborted || isSkippedOrCancelled()) break;
                    const extractedFrames = await extractVideoFramesInHelperPage(
                      page,
                      fetchedVideo.buffer,
                      fetchedVideo.mimeType,
                      cappedRatios,
                      ephemeral.durationSec
                    );
                    if (itemAbort.signal.aborted || isSkippedOrCancelled()) break;

                    // Parse all frames in memory before persisting to avoid partial/orphan writes
                    const candidateBuffers: Array<{
                      buffer: Buffer;
                      timestampSec: number;
                    }> = [];
                    for (const frame of extractedFrames) {
                      if (
                        totalAssetsSaved + candidateBuffers.length >=
                        MAX_TOTAL_ASSETS_PER_SNAPSHOT
                      ) {
                        break;
                      }
                      candidateBuffers.push({
                        buffer: parseJpegDataUrl(frame.dataUrl),
                        timestampSec: frame.timestampSec,
                      });
                    }

                    // Reset per-candidate frame refs so fallback attempts never accumulate across URLs
                    const candidateRefs: SocialCapturedMediaRef[] = [];
                    for (const parsedFrame of candidateBuffers) {
                      if (itemAbort.signal.aborted || isSkippedOrCancelled()) break;
                      if (
                        totalAssetsSaved + candidateRefs.length >=
                        MAX_TOTAL_ASSETS_PER_SNAPSHOT
                      ) {
                        break;
                      }
                      const saved = await saveMediaAssetBuffer({
                        contactId: assetContactId,
                        assetType: "social_video_frame",
                        buffer: parsedFrame.buffer,
                        mimeType: "image/jpeg",
                      });
                      candidateRefs.push({
                        assetId: saved.id,
                        kind: "video_frame",
                        timestampSec: parsedFrame.timestampSec,
                      });
                    }
                    if (
                      candidateRefs.length > 0 &&
                      !itemAbort.signal.aborted &&
                      !isSkippedOrCancelled()
                    ) {
                      videoFrameRefs = candidateRefs;
                      break;
                    }
                  } catch (err) {
                    lastVideoErr = formatErrorMessage(err);
                  }
                }
              }

              if (
                videoFrameRefs.length > 0 &&
                !itemAbort.signal.aborted &&
                !isSkippedOrCancelled()
              ) {
                refs.push(...videoFrameRefs);
                framesCaptured += videoFrameRefs.length;
                itemStatus = "captured";
                return;
              }

              // Degrade gracefully to cover image
              if (
                ephemeral.coverUrl &&
                !itemAbort.signal.aborted &&
                !isSkippedOrCancelled() &&
                totalAssetsSaved < MAX_TOTAL_ASSETS_PER_SNAPSHOT
              ) {
                try {
                  const coverRef = await downloadAndSaveImage(
                    ephemeral.coverUrl,
                    "cover",
                    itemAbort,
                    itemDeadline - Date.now()
                  );
                  if (!itemAbort.signal.aborted && !isSkippedOrCancelled()) {
                    refs.push(coverRef);
                    itemStatus = "degraded_cover_only";
                    itemError = lastVideoErr
                      ? `视频抽帧失败已降级封面：${lastVideoErr}`
                      : platform === "xiaohongshu"
                        ? "小红书视频默认采集封面"
                        : !settings.enableVideoFrameCapture
                          ? "已关闭视频抽帧，仅采集封面"
                          : "未获取到可用视频直链，已降级封面";
                  }
                  return;
                } catch (coverErr) {
                  itemStatus = "failed";
                  itemError = `封面降级失败：${formatErrorMessage(coverErr)}`;
                  return;
                }
              }

              itemStatus = "failed";
              itemError = lastVideoErr || "未找到可用的视频或封面地址";
              return;
            }

            // image / image_set items
            const maxImages = Math.max(1, settings.maxImagesPerItem);
            const primaryUrls = uniqueUrls(ephemeral.imageUrls || []).slice(0, maxImages);
            const hasPrimaryList = primaryUrls.length > 0;
            const urlsToTry: Array<{ url: string; kind: "image" | "cover" }> =
              hasPrimaryList
                ? primaryUrls.map((url) => ({
                    url,
                    kind:
                      primaryUrls.length === 1 && url === ephemeral.coverUrl
                        ? ("cover" as const)
                        : ("image" as const),
                  }))
                : ephemeral.coverUrl
                  ? [{ url: ephemeral.coverUrl, kind: "cover" as const }]
                  : [];

            let lastImgErr: string | undefined;
            for (const target of urlsToTry) {
              if (itemAbort.signal.aborted || isSkippedOrCancelled()) break;
              if (totalAssetsSaved + refs.length >= MAX_TOTAL_ASSETS_PER_SNAPSHOT) {
                break;
              }
              const rem = itemDeadline - Date.now();
              if (rem < 1_500) {
                lastImgErr = "剩余时间不足";
                break;
              }
              try {
                const ref = await downloadAndSaveImage(
                  target.url,
                  target.kind,
                  itemAbort,
                  rem
                );
                if (!itemAbort.signal.aborted && !isSkippedOrCancelled()) {
                  refs.push(ref);
                }
              } catch (err) {
                lastImgErr = formatErrorMessage(err);
              }
            }

            // Fallback to coverUrl if primary imageUrls all failed
            if (
              refs.length === 0 &&
              hasPrimaryList &&
              ephemeral.coverUrl &&
              !primaryUrls.includes(ephemeral.coverUrl) &&
              !itemAbort.signal.aborted &&
              !isSkippedOrCancelled() &&
              totalAssetsSaved < MAX_TOTAL_ASSETS_PER_SNAPSHOT
            ) {
              try {
                const ref = await downloadAndSaveImage(
                  ephemeral.coverUrl,
                  "cover",
                  itemAbort,
                  itemDeadline - Date.now()
                );
                if (!itemAbort.signal.aborted && !isSkippedOrCancelled()) {
                  refs.push(ref);
                }
              } catch (err) {
                lastImgErr = formatErrorMessage(err);
              }
            }

            if (refs.length > 0) {
              itemStatus = "captured";
            } else {
              itemStatus = "failed";
              itemError = lastImgErr || "未找到可用的图片地址";
            }
          })(),
          Math.max(1_000, itemDeadline - Date.now()),
          itemAbort.signal
        );
      } catch (err) {
        if (timedOut) {
          const stuckPage = helperPage as Page | null;
          if (stuckPage) {
            helperPage = null;
            await stuckPage.close().catch(() => {});
          }
        }
        if (refs.length > 0) {
          itemStatus =
            refs.some((r) => r.kind === "cover") && ephemeral.mediaType === "video"
              ? "degraded_cover_only"
              : "captured";
          itemError = formatErrorMessage(err);
        } else {
          itemStatus = "failed";
          itemError = formatErrorMessage(err);
        }
      } finally {
        clearTimeout(itemTimer);
        if (signal) {
          signal.removeEventListener("abort", onExternalAbort);
        }
      }

      if (refs.length > 0) {
        totalAssetsSaved += refs.length;
        meta.capturedAssetIds = Array.from(
          new Set([...meta.capturedAssetIds, ...refs.map((r) => r.assetId)])
        );
        meta.capturedMedia = refs;
        captured += 1;
        if (itemStatus === "degraded_cover_only") {
          degradedCount += 1;
        }
      } else if (!isSkippedOrCancelled() && !signal?.aborted) {
        failedCount += 1;
      }

      if (refs.length > 0 || (!isSkippedOrCancelled() && !signal?.aborted)) {
        meta.captureStatus = itemStatus;
        if (itemError) {
          meta.captureError = itemError;
        } else {
          delete meta.captureError;
        }
      }
      report(displayTitle);

      if (signal?.aborted || isSkippedOrCancelled()) {
        stoppedReason = "user_skipped";
        log?.("info", "已收到跳过/取消指令，停止后续媒体深挖并保留已抓取内容");
        break;
      }
    }
  } finally {
    const pageToClose = helperPage as Page | null;
    if (pageToClose) {
      await pageToClose.close().catch(() => {});
      helperPage = null;
    }
  }

  return {
    captured,
    framesCaptured,
    degradedCount,
    failedCount,
    totalAssetsSaved,
    ...(stoppedReason ? { stoppedReason } : {}),
  };
}
