import { invoke } from "@tauri-apps/api/core";
import type { DbAdapter, DbRunResult, SqlParam } from "@/db/adapter";
import { base64ToBytes, bytesToBase64 } from "@/lib/bytes";

type SerializedParam = string | number | null | { __bytes_b64__: string };

interface RustDbRunResult {
  changes: number;
  lastInsertRowid: number;
}

function serializeParam(param: SqlParam): SerializedParam {
  if (param === null || param === undefined) return null;
  if (typeof param === "bigint") return Number(param);
  if (param instanceof Uint8Array) {
    return { __bytes_b64__: bytesToBase64(param) };
  }
  return param;
}

function serializeParams(params?: SqlParam[]): SerializedParam[] {
  if (!params || params.length === 0) return [];
  return params.map(serializeParam);
}

function hydrateRow<T>(raw: unknown): T {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return raw as T;
  }
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).length === 1 &&
      "__bytes_b64__" in v &&
      typeof (v as { __bytes_b64__?: unknown }).__bytes_b64__ === "string"
    ) {
      out[k] = base64ToBytes((v as { __bytes_b64__: string }).__bytes_b64__);
    } else {
      out[k] = v;
    }
  }
  return out as T;
}

function createScopedTxAdapter(txId: string, depth: number): DbAdapter {
  const execNested = async <T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> => {
    const savepoint = `sp_nm_${depth}`;
    await invoke("mobile_db_exec", {
      sql: `SAVEPOINT ${savepoint};`,
      txId,
    });
    try {
      const result = await fn(createScopedTxAdapter(txId, depth + 1));
      await invoke("mobile_db_exec", {
        sql: `RELEASE SAVEPOINT ${savepoint};`,
        txId,
      });
      return result;
    } catch (err) {
      try {
        await invoke("mobile_db_exec", {
          sql: `ROLLBACK TO SAVEPOINT ${savepoint}; RELEASE SAVEPOINT ${savepoint};`,
          txId,
        });
      } catch {
        // Ignore rollback errors if savepoint/tx already expired
      }
      throw err;
    }
  };

  return {
    async get<T = Record<string, unknown>>(
      sql: string,
      params?: SqlParam[]
    ): Promise<T | undefined> {
      const row = await invoke<unknown | null>("mobile_db_get", {
        sql,
        params: serializeParams(params),
        txId,
      });
      return row === null || row === undefined ? undefined : hydrateRow<T>(row);
    },

    async all<T = Record<string, unknown>>(
      sql: string,
      params?: SqlParam[]
    ): Promise<T[]> {
      const rows = await invoke<unknown[]>("mobile_db_all", {
        sql,
        params: serializeParams(params),
        txId,
      });
      return rows.map((row) => hydrateRow<T>(row));
    },

    async run(sql: string, params?: SqlParam[]): Promise<DbRunResult> {
      const res = await invoke<RustDbRunResult>("mobile_db_run", {
        sql,
        params: serializeParams(params),
        txId,
      });
      return {
        changes: Number(res.changes ?? 0),
        lastInsertRowid: res.lastInsertRowid,
      };
    },

    async exec(sql: string): Promise<void> {
      await invoke("mobile_db_exec", { sql, txId });
    },

    async batch(
      statements: Array<{ sql: string; params?: SqlParam[] }>
    ): Promise<void> {
      await invoke("mobile_db_batch", {
        statements: statements.map((s) => ({
          sql: s.sql,
          params: serializeParams(s.params),
        })),
        txId,
      });
    },

    transaction: execNested,
  };
}

/**
 * Serialized SQLite adapter backed by Rust `rusqlite` actor over Tauri IPC.
 * Every top-level operation and transaction passes through a single FIFO queue
 * so concurrent async workers (e.g. visual analysis concurrency=2) never
 * collide with an active SQLite transaction.
 */
export class TauriSqliteAdapter implements DbAdapter {
  private queue: Promise<void> = Promise.resolve();

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.queue;
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.queue = previous.then(() => next);

    return previous.then(task).finally(() => {
      release();
    });
  }

  get<T = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[]
  ): Promise<T | undefined> {
    return this.enqueue(async () => {
      const row = await invoke<unknown | null>("mobile_db_get", {
        sql,
        params: serializeParams(params),
      });
      return row === null || row === undefined ? undefined : hydrateRow<T>(row);
    });
  }

  all<T = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[]
  ): Promise<T[]> {
    return this.enqueue(async () => {
      const rows = await invoke<unknown[]>("mobile_db_all", {
        sql,
        params: serializeParams(params),
      });
      return rows.map((row) => hydrateRow<T>(row));
    });
  }

  run(sql: string, params?: SqlParam[]): Promise<DbRunResult> {
    return this.enqueue(async () => {
      const res = await invoke<RustDbRunResult>("mobile_db_run", {
        sql,
        params: serializeParams(params),
      });
      return {
        changes: Number(res.changes ?? 0),
        lastInsertRowid: res.lastInsertRowid,
      };
    });
  }

  exec(sql: string): Promise<void> {
    return this.enqueue(async () => {
      await invoke("mobile_db_exec", { sql });
    });
  }

  batch(statements: Array<{ sql: string; params?: SqlParam[] }>): Promise<void> {
    return this.enqueue(async () => {
      await invoke("mobile_db_batch", {
        statements: statements.map((s) => ({
          sql: s.sql,
          params: serializeParams(s.params),
        })),
      });
    });
  }

  transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const txId = await invoke<string>("mobile_db_tx_begin");
      try {
        const result = await fn(createScopedTxAdapter(txId, 1));
        await invoke("mobile_db_tx_commit", { txId });
        return result;
      } catch (err) {
        try {
          await invoke("mobile_db_tx_rollback", { txId });
        } catch {
          // Ignore rollback failure if Rust watchdog already rolled back
        }
        throw err;
      }
    });
  }
  runPreRestoreBackup(): Promise<string | null> {
    return this.enqueue(() =>
      invoke<string | null>("mobile_db_pre_restore_backup")
    );
  }
  runVacuumAndTruncateWal(): Promise<void> {
    return this.enqueue(() =>
      invoke<void>("mobile_db_vacuum_truncate")
    );
  }
}

let activeSqliteAdapter: TauriSqliteAdapter | null = null;

export function registerActiveTauriSqliteAdapter(
  adapter: TauriSqliteAdapter
): void {
  activeSqliteAdapter = adapter;
}

export async function createMobilePreRestoreBackup(): Promise<string | null> {
  if (activeSqliteAdapter) {
    return activeSqliteAdapter.runPreRestoreBackup();
  }
  return invoke<string | null>("mobile_db_pre_restore_backup");
}

export async function vacuumAndTruncateMobileDb(): Promise<void> {
  if (activeSqliteAdapter) {
    return activeSqliteAdapter.runVacuumAndTruncateWal();
  }
  return invoke<void>("mobile_db_vacuum_truncate");
}

export async function clearMobileUploadsAll(): Promise<number> {
  return invoke<number>("mobile_media_clear_all");
}

export async function clearMobileBackupsAll(): Promise<number> {
  return invoke<number>("mobile_backups_clear_all");
}

export async function getMobileStorageStats(): Promise<{ usedBytes: number }> {
  return invoke<{ usedBytes: number }>("mobile_storage_stats");
}
