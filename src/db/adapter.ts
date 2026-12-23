/**
 * Async database and media storage adapter interfaces with zero `node:*` imports.
 * Node.js server entrypoints register `NodeSqliteAdapter` / `NodeMediaAdapter` via
 * `@/db/node-bootstrap`, while future mobile/desktop bundles register Tauri adapters.
 */

export type SqlParam = string | number | bigint | Uint8Array | null;

export interface DbRunResult {
  changes: number;
  lastInsertRowid?: number | bigint;
}

export interface DbAdapter {
  get<T = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[]
  ): Promise<T | undefined>;
  all<T = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[]
  ): Promise<T[]>;
  run(sql: string, params?: SqlParam[]): Promise<DbRunResult>;
  exec(sql: string): Promise<void>;
  batch(statements: Array<{ sql: string; params?: SqlParam[] }>): Promise<void>;
  transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T>;
}

export interface MediaStoreAdapter {
  saveBuffer(input: {
    buffer: Uint8Array;
    mimeType: string;
    ext: string;
  }): Promise<{ filePath: string; sha256: string; byteSize: number }>;
  readAsDataUrl(filePath: string, mimeType: string): Promise<string>;
  readBuffer(filePath: string): Promise<Uint8Array>;
  deleteFile(filePath: string): Promise<void>;
  clearAllFiles(): Promise<{ deletedFiles: number }>;
  getUploadDirLabel(): string;
}

declare global {
  var __newMeetDbAdapter: DbAdapter | undefined;
  var __newMeetMediaStoreAdapter: MediaStoreAdapter | undefined;
}

export function hasDefaultDbAdapter(): boolean {
  return Boolean(globalThis.__newMeetDbAdapter);
}

export function setDefaultDbAdapter(adapter: DbAdapter): void {
  globalThis.__newMeetDbAdapter = adapter;
}

export function getDefaultDbAdapter(): DbAdapter {
  const adapter = globalThis.__newMeetDbAdapter;
  if (!adapter) {
    throw new Error(
      "DbAdapter has not been registered. Import '@/db/node-bootstrap' in Node.js entrypoints or call setDefaultDbAdapter() at boot."
    );
  }
  return adapter;
}

export function hasDefaultMediaStoreAdapter(): boolean {
  return Boolean(globalThis.__newMeetMediaStoreAdapter);
}

export function setDefaultMediaStoreAdapter(adapter: MediaStoreAdapter): void {
  globalThis.__newMeetMediaStoreAdapter = adapter;
}

export function getDefaultMediaStoreAdapter(): MediaStoreAdapter {
  const adapter = globalThis.__newMeetMediaStoreAdapter;
  if (!adapter) {
    throw new Error(
      "MediaStoreAdapter has not been registered. Import '@/db/node-bootstrap' in Node.js entrypoints or call setDefaultMediaStoreAdapter() at boot."
    );
  }
  return adapter;
}
