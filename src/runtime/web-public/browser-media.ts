import type { MediaStoreAdapter } from "@/db/adapter";
import { getMediaAssetById } from "@/db/repositories";
import { detectSafeRasterMagic, isExtensionCompatibleWithDetected, sha256Hex } from "@/lib/backup/schema";
import { bytesToBase64 } from "@/lib/bytes";
import { BrowserStorageError, MEDIA_BLOBS, requestResult, useObjectStore } from "./browser-idb";

const MEDIA_KEY = /^browser-media\/[a-f0-9]{16}\.(jpg|png|webp|gif)$/;
const ASSET_ID = /^[a-zA-Z0-9_-]{1,80}$/;
interface StoredMedia {
  blob: Blob;
  sha256: string;
}

export class BrowserMediaStoreAdapter implements MediaStoreAdapter {
  private readonly urls = new Map<string, string>();
  private generation = 0;

  constructor(private readonly idb: IDBDatabase) {}

  async saveBuffer({ buffer, mimeType, ext }: { buffer: Uint8Array; mimeType: string; ext: string }) {
    const raster = detectSafeRasterMagic(buffer);
    if (!raster || !isExtensionCompatibleWithDetected(ext, raster) || mimeType !== raster.mime) {
      throw new BrowserStorageError("请选择有效的 JPG、PNG、WebP 或 GIF 图片。", 415);
    }
    const bytes = new Uint8Array(buffer);
    const sha256 = await sha256Hex(bytes);
    const filePath = `browser-media/${sha256.slice(0, 16)}.${raster.ext}`;
    const created = await useObjectStore(this.idb, MEDIA_BLOBS, "readwrite", async (store) => {
      const existing: StoredMedia | undefined = await requestResult(store.get(filePath));
      if (existing) {
        if (existing.sha256 !== sha256) throw new BrowserStorageError("图片编号冲突，请重新选择图片。", 409);
        return false;
      }
      await requestResult(store.add({ blob: new Blob([bytes], { type: raster.mime }), sha256 }, filePath));
      return true;
    });
    return { filePath, sha256, byteSize: bytes.byteLength, created };
  }

  private async readRaster(filePath: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string }> {
    if (!MEDIA_KEY.test(filePath)) throw new BrowserStorageError("图片文件不存在。", 404);
    const stored: StoredMedia | undefined = await useObjectStore(this.idb, MEDIA_BLOBS, "readonly", (store) =>
      requestResult(store.get(filePath))
    );
    if (!stored?.blob) throw new BrowserStorageError("图片文件不存在。", 404);
    const bytes = new Uint8Array(await stored.blob.arrayBuffer());
    const detected = detectSafeRasterMagic(bytes);
    if (!detected || stored.blob.type !== detected.mime || !filePath.endsWith(`.${detected.ext}`)) {
      throw new BrowserStorageError("图片格式无效。", 415);
    }
    return { bytes, mime: detected.mime };
  }

  async readBuffer(filePath: string): Promise<Uint8Array> {
    return (await this.readRaster(filePath)).bytes;
  }

  async readAsDataUrl(filePath: string, mimeType: string): Promise<string> {
    const { bytes, mime } = await this.readRaster(filePath);
    if (mime !== mimeType) throw new BrowserStorageError("图片格式无效。", 415);
    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  }

  async deleteFile(filePath: string): Promise<void> {
    if (!MEDIA_KEY.test(filePath)) return;
    await useObjectStore(this.idb, MEDIA_BLOBS, "readwrite", (store) => requestResult(store.delete(filePath)));
  }

  async clear(): Promise<number> {
    this.revokeAllObjectUrls();
    return useObjectStore(this.idb, MEDIA_BLOBS, "readwrite", async (store) => {
      const [count] = await Promise.all([requestResult(store.count()), requestResult(store.clear())]);
      return count;
    });
  }

  async loadObjectUrlByAssetId(assetId: string): Promise<string | null> {
    if (!ASSET_ID.test(assetId)) return null;
    const cached = this.urls.get(assetId);
    if (cached) return cached;
    const generation = this.generation;
    const asset = await getMediaAssetById(assetId);
    if (!asset) return null;
    const raster = await this.readRaster(asset.filePath).catch(() => null);
    if (!raster || generation !== this.generation) return null;
    const existing = this.urls.get(assetId);
    if (existing) return existing;
    const url = URL.createObjectURL(new Blob([raster.bytes], { type: raster.mime }));
    this.urls.set(assetId, url);
    return url;
  }

  revokeAllObjectUrls(): void {
    this.generation += 1;
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }

  getUploadDirLabel(): string {
    return "浏览器本地存储";
  }
}
