import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initSchema } from "./schema";

declare global {
  // Preserve singleton across Next.js dev HMR reloads
  var __newMeetDb: DatabaseSync | undefined;
  var __newMeetDbPath: string | undefined;
}

function normalizePathForCompare(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function getDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim() || "./data/social-crm.db";
  return path.isAbsolute(configured)
    ? path.resolve(configured)
    : path.resolve(process.cwd(), configured);
}

export function getActiveDatabasePath(): string | null {
  return globalThis.__newMeetDbPath ?? null;
}

export function isDatabaseRestartRequired(): boolean {
  const active = getActiveDatabasePath();
  if (!active) return false;
  return normalizePathForCompare(active) !== normalizePathForCompare(getDatabasePath());
}

export function resolveUploadDirPath(): string {
  const configured = process.env.UPLOAD_DIR?.trim() || "./data/uploads";
  return path.isAbsolute(configured)
    ? path.resolve(configured)
    : path.resolve(process.cwd(), configured);
}

export function getUploadDir(): string {
  const resolved = resolveUploadDirPath();
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

export function resolveSocialBrowserDataDirPath(): string {
  const configured =
    process.env.SOCIAL_BROWSER_DATA_DIR?.trim() || "./data/social-browser";
  return path.isAbsolute(configured)
    ? path.resolve(configured)
    : path.resolve(process.cwd(), configured);
}

export function getSocialBrowserDataDir(): string {
  const resolved = resolveSocialBrowserDataDirPath();
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

export function getDb(): DatabaseSync {
  if (!globalThis.__newMeetDb) {
    const dbPath = getDatabasePath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    initSchema(db);
    globalThis.__newMeetDb = db;
    globalThis.__newMeetDbPath = dbPath;
  }
  return globalThis.__newMeetDb;
}
