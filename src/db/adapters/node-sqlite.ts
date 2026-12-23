import type { DbAdapter, DbRunResult, SqlParam } from "../adapter";
import { getDb } from "../index";

function createScopedTxAdapter(depth: number): DbAdapter {
  const execNested = async <T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> => {
    const db = getDb();
    const savepointName = `sp_newmeet_${depth}`;
    db.exec(`SAVEPOINT ${savepointName};`);
    try {
      const result = await fn(createScopedTxAdapter(depth + 1));
      db.exec(`RELEASE SAVEPOINT ${savepointName};`);
      return result;
    } catch (err) {
      try {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepointName};`);
        db.exec(`RELEASE SAVEPOINT ${savepointName};`);
      } catch {
        // Ignore rollback errors if savepoint is no longer active
      }
      throw err;
    }
  };

  return {
    async get<T = Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = []
    ): Promise<T | undefined> {
      const db = getDb();
      return db.prepare(sql).get(...params) as T | undefined;
    },
    async all<T = Record<string, unknown>>(
      sql: string,
      params: SqlParam[] = []
    ): Promise<T[]> {
      const db = getDb();
      return db.prepare(sql).all(...params) as T[];
    },
    async run(sql: string, params: SqlParam[] = []): Promise<DbRunResult> {
      const db = getDb();
      const result = db.prepare(sql).run(...params);
      return {
        changes: Number(result.changes ?? 0),
        lastInsertRowid: result.lastInsertRowid,
      };
    },
    async exec(sql: string): Promise<void> {
      const db = getDb();
      db.exec(sql);
    },
    async batch(
      statements: Array<{ sql: string; params?: SqlParam[] }>
    ): Promise<void> {
      await execNested(async (nestedTx) => {
        for (const stmt of statements) {
          await nestedTx.run(stmt.sql, stmt.params ?? []);
        }
      });
    },
    transaction: execNested,
  };
}

export class NodeSqliteAdapter implements DbAdapter {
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
    params: SqlParam[] = []
  ): Promise<T | undefined> {
    return this.enqueue(async () => {
      const db = getDb();
      return db.prepare(sql).get(...params) as T | undefined;
    });
  }

  all<T = Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = []
  ): Promise<T[]> {
    return this.enqueue(async () => {
      const db = getDb();
      return db.prepare(sql).all(...params) as T[];
    });
  }

  run(sql: string, params: SqlParam[] = []): Promise<DbRunResult> {
    return this.enqueue(async () => {
      const db = getDb();
      const result = db.prepare(sql).run(...params);
      return {
        changes: Number(result.changes ?? 0),
        lastInsertRowid: result.lastInsertRowid,
      };
    });
  }

  exec(sql: string): Promise<void> {
    return this.enqueue(async () => {
      const db = getDb();
      db.exec(sql);
    });
  }

  batch(statements: Array<{ sql: string; params?: SqlParam[] }>): Promise<void> {
    return this.transaction(async (tx) => {
      for (const stmt of statements) {
        await tx.run(stmt.sql, stmt.params ?? []);
      }
    });
  }

  transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const db = getDb();
      db.exec("BEGIN IMMEDIATE;");
      try {
        const result = await fn(createScopedTxAdapter(1));
        db.exec("COMMIT;");
        return result;
      } catch (err) {
        try {
          db.exec("ROLLBACK;");
        } catch {
          // Ignore rollback errors if transaction is already closed
        }
        throw err;
      }
    });
  }
}
