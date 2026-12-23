import { invoke } from "@tauri-apps/api/core";
import type { MediaStoreAdapter } from "@/db/adapter";
import { base64ToBytes, bytesToBase64 } from "@/lib/bytes";

interface RustMediaSaveResult {
  filePath: string;
  sha256: string;
  byteSize: number;
}

export class TauriMediaStoreAdapter implements MediaStoreAdapter {
  async saveBuffer(input: {
    buffer: Uint8Array;
    mimeType: string;
    ext: string;
  }): Promise<{ filePath: string; sha256: string; byteSize: number }> {
    const dataBase64 = bytesToBase64(input.buffer);
    const saved = await invoke<RustMediaSaveResult>("mobile_media_save", {
      dataBase64,
      mimeType: input.mimeType,
      ext: input.ext,
    });
    return {
      filePath: saved.filePath,
      sha256: saved.sha256,
      byteSize: Number(saved.byteSize),
    };
  }

  async readAsDataUrl(filePath: string, mimeType: string): Promise<string> {
    const base64 = await invoke<string>("mobile_media_read_base64", {
      filePath,
    });
    return `data:${mimeType};base64,${base64}`;
  }

  async readBuffer(filePath: string): Promise<Uint8Array> {
    const base64 = await invoke<string>("mobile_media_read_base64", {
      filePath,
    });
    return base64ToBytes(base64);
  }

  async deleteFile(filePath: string): Promise<void> {
    await invoke("mobile_media_delete", { filePath });
  }

  async clearAllFiles(): Promise<{ deletedFiles: number }> {
    return invoke<{ deletedFiles: number }>("mobile_media_clear_all");
  }

  getUploadDirLabel(): string {
    return "app_data/uploads";
  }
}
