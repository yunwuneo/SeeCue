import { detectSafeRasterMagic } from "@/lib/backup/schema";

const MAX_IMAGE_DIMENSION = 1600;
const LONG_IMAGE_ASPECT_RATIO = 2.2;
const LONG_IMAGE_MAX_WIDTH = 1280;
const LONG_IMAGE_MAX_HEIGHT = 4096;
const COMPRESS_THRESHOLD_BYTES = 400 * 1024;
const JPEG_QUALITY = 0.84;

export const RASTER_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
const RASTER_MIME_TYPES = new Set(RASTER_IMAGE_ACCEPT.split(","));
const DATA_URL_PREFIX = /^data:(image\/(?:jpeg|png|webp|gif));base64,/i;
const UNSUPPORTED_IMAGE = "请选择 JPEG、PNG、WebP 或 GIF 图片。";
const UNREADABLE_IMAGE = "无法读取这张图片，请重新截图或另存为 PNG 后再试。";

function computeTargetDimensions(
  width: number,
  height: number
): { width: number; height: number; needsResize: boolean } {
  if (height > width * LONG_IMAGE_ASPECT_RATIO) {
    const scale = Math.min(
      1,
      LONG_IMAGE_MAX_WIDTH / width,
      LONG_IMAGE_MAX_HEIGHT / height
    );
    if (scale >= 1) {
      return { width, height, needsResize: false };
    }
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      needsResize: true,
    };
  }

  const maxSide = Math.max(width, height);
  if (maxSide <= MAX_IMAGE_DIMENSION) {
    return { width, height, needsResize: false };
  }
  const scale = MAX_IMAGE_DIMENSION / maxSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    needsResize: true,
  };
}

function processCanvasSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  originalDataUrl: string,
  originalBytes: number
): string {
  if (!width || !height) throw new Error(UNREADABLE_IMAGE);
  const target = computeTargetDimensions(width, height);
  if (
    !target.needsResize &&
    originalBytes <= COMPRESS_THRESHOLD_BYTES
  ) {
    return originalDataUrl;
  }

  const compressed = drawToJpegDataUrl(source, target.width, target.height);
  if (!compressed.startsWith("data:image/jpeg;base64,")) {
    throw new Error(UNREADABLE_IMAGE);
  }

  if (
    !target.needsResize &&
    compressed.length >= originalDataUrl.length
  ) {
    return originalDataUrl;
  }

  return compressed;
}

function drawToJpegDataUrl(
  source: CanvasImageSource,
  width: number,
  height: number
): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("canvas_context_unavailable");
  }
  // Fill white background so transparent PNGs stay readable as JPEG
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image_decode_failed"));
    img.src = dataUrl;
  });
}

export async function compressImageDataUrl(dataUrl: string): Promise<string> {
  const prefix = DATA_URL_PREFIX.exec(dataUrl);
  if (!prefix) throw new Error(UNSUPPORTED_IMAGE);

  try {
    const mime = prefix[1].toLowerCase();
    const binary = atob(dataUrl.slice(prefix[0].length));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (detectSafeRasterMagic(bytes)?.mime !== mime) {
      throw new Error(UNREADABLE_IMAGE);
    }

    const validatedDataUrl = `data:${mime};base64,${btoa(binary)}`;
    const blob = new Blob([bytes], { type: mime });
    const bitmap = typeof createImageBitmap === "function"
      ? await createImageBitmap(blob).catch(() => null)
      : null;
    if (bitmap) {
      try {
        return processCanvasSource(bitmap, bitmap.width, bitmap.height, validatedDataUrl, bytes.length);
      } finally {
        bitmap.close();
      }
    }

    const img = await loadImageElement(validatedDataUrl);
    return processCanvasSource(img, img.naturalWidth, img.naturalHeight, validatedDataUrl, bytes.length);
  } catch {
    throw new Error(UNREADABLE_IMAGE);
  }
}

export async function fileToDataUrl(file: File): Promise<string> {
  if (!RASTER_MIME_TYPES.has(file.type.toLowerCase())) throw new Error(UNSUPPORTED_IMAGE);
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reader.onabort = () => reject(new Error(UNREADABLE_IMAGE));
    reader.readAsDataURL(file);
  });
  return compressImageDataUrl(rawDataUrl);
}

export async function extractImagesFromClipboard(
  e: React.ClipboardEvent
): Promise<string[]> {
  const items = Array.from(e.clipboardData?.items || []);
  const imageFiles: File[] = [];
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) imageFiles.push(file);
    }
  }
  if (imageFiles.length === 0) return [];
  e.preventDefault();
  return Promise.all(imageFiles.map(fileToDataUrl));
}
