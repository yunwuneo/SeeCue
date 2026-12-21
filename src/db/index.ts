import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initSchema } from "./schema";

declare global {
  // Preserve singleton across Next.js dev HMR reloads
  var __newMeetDb: DatabaseSync | undefined;
}

export function getDatabasePath(): string {
  const configured = process.env.DATABASE_PATH || "./data/social-crm.db";
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

export function getUploadDir(): string {
  const configured = process.env.UPLOAD_DIR || "./data/uploads";
  const resolved = path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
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
  }
  return globalThis.__newMeetDb;
}
