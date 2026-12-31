import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type { DbRunResult, SqlParam } from "@/db/adapter";
import { CURRENT_SCHEMA_VERSION, DEFAULT_SELF_PROFILE_SEED, SCHEMA_DDL_STATEMENTS } from "@/db/schema-sql";

type SQLite = Awaited<ReturnType<typeof sqlite3InitModule>>;
type Database = InstanceType<SQLite["oo1"]["DB"]>;
type Statement = { sql: string; params?: SqlParam[] };

export type SqliteWorkerOperation =
  | { type: "get" | "all" | "run" | "exec"; sql: string; params?: SqlParam[] }
  | { type: "batch"; statements: Statement[] }
  | { type: "replaceBytes"; bytes?: Uint8Array }
  | { type: "exportBytes" | "compact" };

export type SqliteWorkerResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; message: string };

const sqliteReady = sqlite3InitModule();
void sqliteReady.catch(() => {});
let db: Database | undefined;

function openDb(sqlite: SQLite, bytes?: Uint8Array): Database {
  const next = new sqlite.oo1.DB(":memory:", "c");
  try {
    const { capi, wasm } = sqlite;
    if (bytes) {
      const pointer = wasm.allocFromTypedArray(bytes);
      // SQLite owns the allocation, including on deserialize failure.
      next.checkRc(capi.sqlite3_deserialize(
        next.pointer!, "main", pointer, bytes.byteLength, bytes.byteLength,
        capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE
      ));
      if (next.selectValue("PRAGMA user_version") !== CURRENT_SCHEMA_VERSION) {
        throw new Error("浏览器数据库版本不受支持");
      }
    }
    next.exec("PRAGMA foreign_keys = ON;");
    if (!bytes) {
      const seed = DEFAULT_SELF_PROFILE_SEED;
      for (const sql of SCHEMA_DDL_STATEMENTS) next.exec(sql);
      next.exec({
        sql: "INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        bind: [seed.id, seed.name, JSON.stringify(seed.surfaceStyle), JSON.stringify(seed.corePersona), JSON.stringify(seed.antiPatterns), Date.now()],
      });
      next.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);
    }
    next.exec("CREATE VIRTUAL TABLE temp.trigram_check USING fts5(content, tokenize='trigram');");
    next.exec("INSERT INTO temp.trigram_check (content) VALUES ('abcdef');");
    if (next.selectValue("SELECT count(*) FROM temp.trigram_check WHERE trigram_check MATCH 'bcd'") !== 1) {
      throw new Error("FTS5 trigram verification failed");
    }
    next.exec("DROP TABLE temp.trigram_check;");
    return next;
  } catch (error) {
    next.close();
    throw error;
  }
}

function safeInteger(value: unknown): unknown {
  if (typeof value !== "bigint") return value;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value.toString();
}

function rows(database: Database, sql: string, params?: SqlParam[]) {
  return database.selectObjects(sql, params).map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, safeInteger(value)]))
  );
}

function execute(sqlite: SQLite, operation: SqliteWorkerOperation): unknown {
  if (operation.type === "replaceBytes") {
    const next = openDb(sqlite, operation.bytes);
    db?.close();
    db = next;
    return;
  }
  if (!db) throw new Error("SQLite workspace is not open");
  switch (operation.type) {
    case "get":
      return rows(db, operation.sql, operation.params)[0];
    case "all":
      return rows(db, operation.sql, operation.params);
    case "run": {
      db.exec({ sql: operation.sql, bind: operation.params });
      const lastId = sqlite.capi.sqlite3_last_insert_rowid(db.pointer!);
      return {
        changes: Number(db.changes()),
        lastInsertRowid: Number.isSafeInteger(Number(lastId)) ? Number(lastId) : lastId,
      } satisfies DbRunResult;
    }
    case "exec":
      db.exec(operation.sql);
      return;
    case "batch":
      for (const statement of operation.statements) db.exec({ sql: statement.sql, bind: statement.params });
      return;
    case "compact":
      db.exec("VACUUM;");
      return sqlite.capi.sqlite3_js_db_export(db.pointer!);
    case "exportBytes":
      return sqlite.capi.sqlite3_js_db_export(db.pointer!);
  }
}

const worker = globalThis as unknown as {
  onmessage: ((event: MessageEvent<{ id: number; operation: SqliteWorkerOperation }>) => void) | null;
  postMessage(message: SqliteWorkerResponse, transfer?: Transferable[]): void;
};

worker.onmessage = async ({ data: { id, operation } }) => {
  try {
    const value = execute(await sqliteReady, operation);
    worker.postMessage({ id, ok: true, value }, value instanceof Uint8Array ? [value.buffer as ArrayBuffer] : []);
  } catch (error) {
    worker.postMessage({ id, ok: false, message: error instanceof Error ? error.message : "SQLite operation failed" });
  }
};
