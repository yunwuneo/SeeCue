import type { DbAdapter, DbRunResult, SqlParam } from "@/db/adapter";
import {
  BrowserStorageError,
  SAFETY_BACKUPS,
  SNAPSHOTS,
  requestResult,
  useObjectStore,
} from "./browser-idb";
import type { SqliteWorkerOperation, SqliteWorkerResponse } from "./sqlite-worker";

const LOCK_NAME = "seecue-public-web-db-lock";
const MAIN_SNAPSHOT = "main";

export class MultiTabLockError extends Error {
  constructor() {
    super("已在另一个标签页打开");
    this.name = "MultiTabLockError";
  }
}

function holdWorkspaceLock(): Promise<() => void> {
  if (!navigator.locks) {
    return Promise.reject(new BrowserStorageError("请在支持本地存储锁的浏览器中，通过 HTTPS 或 localhost 打开 SeeCue。"));
  }

  return new Promise((resolve, reject) => {
    void navigator.locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) {
        reject(new MultiTabLockError());
        return;
      }
      await new Promise<void>((release) => resolve(release));
    }).catch(reject);
  });
}

type WorkerCall = <T = void>(operation: SqliteWorkerOperation) => Promise<T>;
type SqlStatement = { sql: string; params?: SqlParam[] };

interface RunBatch {
  ready: Promise<void>;
  seal: () => void;
  items: Array<SqlStatement & {
    resolve(result: DbRunResult): void;
    reject(error: unknown): void;
  }>;
}

export class BrowserSqliteAdapter implements DbAdapter {
  private tail: Promise<unknown> = Promise.resolve();
  private nextId = 0;
  private nextSavepoint = 0;
  private pending = new Map<number, { resolve(value: unknown): void; reject(reason: unknown): void }>();
  private failed: Error | undefined;
  private savedBytes: Uint8Array | undefined;
  private runBatch: RunBatch | undefined;

  private constructor(
    private readonly idb: IDBDatabase,
    private readonly worker: Worker,
    private readonly releaseLock: () => void
  ) {
    worker.onmessage = ({ data }: MessageEvent<SqliteWorkerResponse>) => {
      const request = this.pending.get(data.id);
      if (!request) return;
      this.pending.delete(data.id);
      if (data.ok) request.resolve(data.value);
      else request.reject(new Error(data.message));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.close();
    };
    worker.onmessageerror = () => this.close();
  }

  static async open(idb: IDBDatabase): Promise<BrowserSqliteAdapter> {
    const releaseLock = await holdWorkspaceLock();
    let adapter: BrowserSqliteAdapter | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      adapter = new BrowserSqliteAdapter(idb, new Worker(new URL("./sqlite-worker.ts", import.meta.url), { type: "module" }), releaseLock);
      const bytes = await useObjectStore(idb, SNAPSHOTS, "readonly", (store) =>
        requestResult<Uint8Array | undefined>(store.get(MAIN_SNAPSHOT))
      );
      const initialize = adapter.call({ type: "replaceBytes", bytes });
      await Promise.race([initialize, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new BrowserStorageError("浏览器数据库启动超时，请重试。")), 30_000);
      })]);
      if (bytes) adapter.savedBytes = bytes;
      else await adapter.persist();
      return adapter;
    } catch (error) {
      if (adapter) adapter.close();
      else releaseLock();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  private call: WorkerCall = <T>(operation: SqliteWorkerOperation): Promise<T> => {
    if (this.failed) return Promise.reject(this.failed);
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject });
      try {
        this.worker.postMessage({ id, operation });
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  };

  close(): void {
    if (this.failed) return;
    this.failed = new BrowserStorageError("浏览器数据库已关闭，请刷新页面后重试。");
    this.worker.terminate();
    for (const request of this.pending.values()) request.reject(this.failed);
    this.pending.clear();
    this.releaseLock();
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation);
    this.tail = result.catch(() => {});
    return result;
  }

  private sealRunBatch(): void {
    this.runBatch?.seal();
  }

  private queue<T>(operation: () => Promise<T>): Promise<T> {
    this.sealRunBatch();
    return this.enqueue(operation);
  }

  private async persist(bytes?: Uint8Array): Promise<void> {
    const snapshot = bytes ?? await this.call<Uint8Array>({ type: "exportBytes" });
    await useObjectStore(this.idb, SNAPSHOTS, "readwrite", (store) => requestResult(store.put(snapshot, MAIN_SNAPSHOT)));
    this.savedBytes = snapshot;
  }

  private async durable<T>(mutate: () => Promise<T>, flush: (result: T) => Promise<void>): Promise<T> {
    try {
      const result = await mutate();
      await flush(result);
      return result;
    } catch (error) {
      try {
        await this.call({ type: "replaceBytes", bytes: this.savedBytes });
      } catch {
        this.close();
      }
      throw error;
    }
  }

  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined> {
    return this.queue(() => this.call({ type: "get", sql, params }));
  }

  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]> {
    return this.queue(() => this.call({ type: "all", sql, params }));
  }

  run(sql: string, params?: SqlParam[]): Promise<DbRunResult> {
    // Coalesce consecutive queued writes while preserving FIFO order around reads and transactions.
    const batch = this.runBatch ?? this.createRunBatch();
    return new Promise((resolve, reject) => batch.items.push({ sql, params, resolve, reject }));
  }

  private createRunBatch(): RunBatch {
    let release!: () => void;
    const batch: RunBatch = {
      ready: new Promise<void>((resolve) => { release = resolve; }),
      items: [],
      seal: () => {
        clearTimeout(timer);
        if (this.runBatch === batch) this.runBatch = undefined;
        release();
      },
    };
    const timer = setTimeout(batch.seal, 8);
    this.runBatch = batch;
    void this.enqueue(async () => {
      await batch.ready;
      try {
        const outcomes = await this.durable(async () => {
          const results: Array<{ result: DbRunResult } | { error: unknown }> = [];
          for (const item of batch.items) {
            try {
              const result = await this.call<DbRunResult>({ type: "run", sql: item.sql, params: item.params });
              results.push({ result });
            } catch (error) {
              results.push({ error });
            }
          }
          return results;
        }, async (results) => {
          if (results.some((result) => "result" in result)) await this.persist();
        });
        for (const [index, outcome] of outcomes.entries()) {
          if ("result" in outcome) batch.items[index].resolve(outcome.result);
          else batch.items[index].reject(outcome.error);
        }
      } catch (error) {
        for (const item of batch.items) item.reject(error);
      }
    });
    return batch;
  }

  exec(sql: string): Promise<void> {
    return this.queue(() => this.durable(() => this.call({ type: "exec", sql }), () => this.persist()));
  }

  batch(statements: SqlStatement[]): Promise<void> {
    return this.transaction((tx) => tx.batch(statements));
  }

  transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    return this.queue(() => this.durable(async () => {
      await this.call({ type: "exec", sql: "BEGIN IMMEDIATE" });
      const scope = this.createScope();
      try {
        const result = await scope.run(fn);
        await this.call({ type: "exec", sql: "COMMIT" });
        return { result, changed: scope.changed() };
      } catch (error) {
        await this.call({ type: "exec", sql: "ROLLBACK" }).catch(() => {});
        throw error;
      }
    }, async ({ changed }) => {
      if (changed) await this.persist();
    }).then(({ result }) => result));
  }

  private createScope() {
    let tail: Promise<unknown> = Promise.resolve();
    let active = true;
    let dirty = false;
    const queue = <T>(action: () => Promise<T>): Promise<T> => {
      if (!active) return Promise.reject(new Error("SQLite transaction has ended"));
      const result = tail.then(action);
      tail = result.catch(() => {});
      return result;
    };
    const write = <T = void>(operation: SqliteWorkerOperation): Promise<T> =>
      queue(async () => {
        dirty = true;
        return this.call<T>(operation);
      });

    const tx: DbAdapter = {
      get: (sql, params) => queue(() => this.call({ type: "get", sql, params })),
      all: (sql, params) => queue(() => this.call({ type: "all", sql, params })),
      run: (sql, params) => write({ type: "run", sql, params }),
      exec: (sql) => write({ type: "exec", sql }),
      batch: (statements) => write({ type: "batch", statements }),
      transaction: (fn) => queue(async () => {
        const savepoint = `browser_nested_${++this.nextSavepoint}`;
        await this.call({ type: "exec", sql: `SAVEPOINT ${savepoint}` });
        const nested = this.createScope();
        try {
          const result = await nested.run(fn);
          await this.call({ type: "exec", sql: `RELEASE ${savepoint}` });
          dirty ||= nested.changed();
          return result;
        } catch (error) {
          await this.call({ type: "exec", sql: `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}` });
          throw error;
        }
      }),
    };
    return {
      changed: () => dirty,
      async run<T>(fn: (adapter: DbAdapter) => Promise<T>): Promise<T> {
        try {
          return await fn(tx);
        } finally {
          active = false;
          await tail;
        }
      },
    };
  }

  exportBytes(): Promise<Uint8Array> {
    return this.queue(() => this.call({ type: "exportBytes" }));
  }

  compact(): Promise<void> {
    return this.queue(async () => {
      await this.durable(() => this.call<Uint8Array>({ type: "compact" }), (bytes) => this.persist(bytes));
    });
  }

  replaceBytes(bytes?: Uint8Array): Promise<void> {
    return this.queue(() => this.durable(() => this.call({ type: "replaceBytes", bytes }), () => this.persist()));
  }

  flush(): Promise<void> {
    return this.queue(async () => {});
  }

  createPreRestoreBackup(): Promise<string> {
    return this.queue(async () => {
      const snapshot = await this.call<Uint8Array>({ type: "exportBytes" });
      await useObjectStore(this.idb, SAFETY_BACKUPS, "readwrite", async (store) => {
        const existing = await requestResult(store.getAllKeys());
        const latest = Date.parse(String(existing.at(-1)).slice(0, 24));
        const key = new Date(Math.max(Date.now(), Number.isFinite(latest) ? latest + 1 : 0)).toISOString();
        // Keep the two most recent existing snapshots plus this one.
        const deletes = existing.slice(0, -2).map((oldKey) => requestResult(store.delete(oldKey)));
        await Promise.all([...deletes, requestResult(store.put(snapshot, key))]);
      });
      return "浏览器本地安全备份";
    });
  }

  clearSafetyBackups(): Promise<number> {
    return this.queue(() => useObjectStore(this.idb, SAFETY_BACKUPS, "readwrite", async (store) => {
      const [count] = await Promise.all([requestResult(store.count()), requestResult(store.clear())]);
      return count;
    }));
  }
}
