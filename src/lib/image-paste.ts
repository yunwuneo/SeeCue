const MAX_IMAGE_DIMENSION = 1600;
const LONG_IMAGE_ASPECT_RATIO = 2.2;
const LONG_IMAGE_MAX_WIDTH = 1280;
const LONG_IMAGE_MAX_HEIGHT = 4096;
const COMPRESS_THRESHOLD_BYTES = 400 * 1024;
const JPEG_QUALITY = 0.84;

const SERVER_ALLOWED_MIME_RE = /^data:image\/(?:jpeg|png|webp|gif);base64,/i;

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return dataUrl.length;
  const payload = dataUrl.slice(commaIdx + 1);
  let padding = 0;
  if (payload.endsWith("==")) padding = 2;
  else if (payload.endsWith("=")) padding = 1;
  return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
}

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
  originalBytes: number,
  hasAllowedMime: boolean
): string {
  if (!width || !height) {
    return originalDataUrl;
  }
  const target = computeTargetDimensions(width, height);
  if (
    hasAllowedMime &&
    !target.needsResize &&
    originalBytes <= COMPRESS_THRESHOLD_BYTES
  ) {
    return originalDataUrl;
  }

  const compressed = drawToJpegDataUrl(source, target.width, target.height);
  if (!compressed.startsWith("data:image/jpeg;base64,")) {
    return originalDataUrl;
  }

  if (
    hasAllowedMime &&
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
  if (typeof window === "undefined" || typeof document === "undefined") {
    return dataUrl;
  }
  if (!dataUrl.startsWith("data:image/")) {
    return dataUrl;
  }

  const originalBytes = estimateDataUrlBytes(dataUrl);
  const hasAllowedMime = SERVER_ALLOWED_MIME_RE.test(dataUrl);

  try {
    if (typeof createImageBitmap === "function") {
      let bitmap: ImageBitmap | null = null;
      try {
        const response = await fetch(dataUrl);
        const blob = await response.blob();
        bitmap = await createImageBitmap(blob);
      } catch {
        bitmap = null;
      }

      if (bitmap) {
        try {
          return processCanvasSource(
            bitmap,
            bitmap.width,
            bitmap.height,
            dataUrl,
            originalBytes,
            hasAllowedMime
          );
        } finally {
          bitmap.close();
        }
      }
    }

    const img = await loadImageElement(dataUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    return processCanvasSource(
      img,
      width,
      height,
      dataUrl,
      originalBytes,
      hasAllowedMime
    );
  } catch {
    return dataUrl;
  }
}

export async function fileToDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
  if (file.type.startsWith("image/")) {
    return compressImageDataUrl(rawDataUrl);
  }
  return rawDataUrl;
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
  return Promise.all(imageFiles.map(fileToDataUrl));
}
