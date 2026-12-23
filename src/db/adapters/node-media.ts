import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { MediaAssetRecord } from "@/types/domain";
import type { MediaStoreAdapter } from "../adapter";
import { getDataRootDir, getUploadDir } from "../index";

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);

function isStrictlyInside(parentReal: string, childReal: string): boolean {
  const rel = path.relative(parentReal, childReal);
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

function toCanonicalStoredPath(fullPath: string): string {
  const resolvedFull = path.resolve(fullPath);
  const dataRoot = path.resolve(getDataRootDir());
  if (isStrictlyInside(dataRoot, resolvedFull)) {
    return path.relative(dataRoot, resolvedFull).replaceAll(path.sep, "/");
  }
  const cwd = path.resolve(process.cwd());
  if (isStrictlyInside(cwd, resolvedFull)) {
    return path.relative(cwd, resolvedFull).replaceAll(path.sep, "/");
  }
  return resolvedFull;
}

function resolveCandidateFilePaths(rawFilePath: string): string[] {
  if (path.isAbsolute(rawFilePath)) {
    return [path.resolve(rawFilePath)];
  }
  const normalized = rawFilePath.replaceAll("\\", "/").replace(/^\/+/, "");
  const candidates: string[] = [];

  // 1. Canonical path relative to data root (e.g. "uploads/<sha16>.png")
  candidates.push(path.resolve(getDataRootDir(), normalized));

  // 2. Legacy relative path from cwd (e.g. "data/uploads/<sha16>.png")
  candidates.push(path.resolve(process.cwd(), rawFilePath));

  // 3. Fallback if stored as bare filename inside upload dir
  if (!normalized.includes("/")) {
    candidates.push(path.resolve(getUploadDir(), normalized));
  }

  // Deduplicate while preserving order
  return Array.from(new Set(candidates));
}

export function resolveMediaAssetSafePath(
  asset: Pick<MediaAssetRecord, "filePath">
): string | null {
  if (!asset.filePath || typeof asset.filePath !== "string") return null;
  const uploadDir = getUploadDir();
  if (!fs.existsSync(uploadDir)) return null;

  let realUploadDir: string;
  try {
    realUploadDir = fs.realpathSync(uploadDir);
  } catch {
    return null;
  }

  for (const candidate of resolveCandidateFilePaths(asset.filePath)) {
    if (!fs.existsSync(candidate)) continue;
    let realCandidate: string;
    try {
      realCandidate = fs.realpathSync(candidate);
    } catch {
      continue;
    }
    if (!isStrictlyInside(realUploadDir, realCandidate)) {
      continue;
    }
    try {
      const stat = fs.statSync(realCandidate);
      if (stat.isFile()) {
        return realCandidate;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export class NodeMediaAdapter implements MediaStoreAdapter {
  async saveBuffer(input: {
    buffer: Uint8Array;
    mimeType: string;
    ext: string;
  }): Promise<{ filePath: string; sha256: string; byteSize: number }> {
    const cleanExt = input.ext.trim().toLowerCase().replace(/^\./, "");
    const safeExt = ALLOWED_EXTENSIONS.has(cleanExt)
      ? cleanExt === "jpeg"
        ? "jpg"
        : cleanExt
      : "png";
    const sha256 = crypto
      .createHash("sha256")
      .update(input.buffer)
      .digest("hex");
    const uploadDir = getUploadDir();
    const fileName = `${sha256.slice(0, 16)}.${safeExt}`;
    const fullPath = path.join(uploadDir, fileName);
    if (!fs.existsSync(fullPath)) {
      fs.writeFileSync(fullPath, input.buffer);
    }
    return {
      filePath: toCanonicalStoredPath(fullPath),
      sha256,
      byteSize: input.buffer.byteLength,
    };
  }

  async readBuffer(filePath: string): Promise<Uint8Array> {
    const safePath = resolveMediaAssetSafePath({ filePath });
    if (!safePath) {
      throw new Error("媒体文件不存在或不可访问");
    }
    const buf = fs.readFileSync(safePath);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  async readAsDataUrl(filePath: string, mimeType: string): Promise<string> {
    const bytes = await this.readBuffer(filePath);
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return `data:${mimeType};base64,${buf.toString("base64")}`;
  }

  async deleteFile(filePath: string): Promise<void> {
    const safePath = resolveMediaAssetSafePath({ filePath });
    if (!safePath) return;
    try {
      fs.unlinkSync(safePath);
    } catch {
      // Ignore ENOENT
    }
  }

  async clearAllFiles(): Promise<{ deletedFiles: number }> {
    const uploadDir = getUploadDir();
    let deletedFiles = 0;
    const clearDir = (dir: string) => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        try {
          if (entry.isDirectory()) {
            clearDir(fullPath);
            fs.rmdirSync(fullPath);
          } else {
            fs.unlinkSync(fullPath);
            deletedFiles += 1;
          }
        } catch {
          // Ignore single-file unlink errors (e.g. ENOENT / busy)
        }
      }
    };
    clearDir(uploadDir);
    return { deletedFiles };
  }

  getUploadDirLabel(): string {
    return getUploadDir();
  }
}
