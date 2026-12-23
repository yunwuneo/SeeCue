use crate::mobile::schema_sql::{
    DEFAULT_ANTI_PATTERNS_JSON, DEFAULT_CORE_PERSONA_JSON, DEFAULT_SELF_PROFILE_ID,
    DEFAULT_SELF_PROFILE_NAME, DEFAULT_SURFACE_STYLE_JSON, SCHEMA_DDL_STATEMENTS,
};
use crate::mobile::MobileState;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use rand::rngs::OsRng;
use rand::RngCore;
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{Map as JsonMap, Number as JsonNumber, Value as JsonValue};
use std::path::PathBuf;
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::State;

const TX_INACTIVITY_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_PRE_RESTORE_BACKUPS: usize = 3;

#[derive(Debug, Clone, Deserialize)]
pub struct BatchStatement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<JsonValue>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbRunResult {
    pub changes: usize,
    pub last_insert_rowid: i64,
}

enum DbCommand {
    Get {
        sql: String,
        params: Vec<JsonValue>,
        tx_id: Option<String>,
        reply: mpsc::Sender<Result<Option<JsonValue>, String>>,
    },
    All {
        sql: String,
        params: Vec<JsonValue>,
        tx_id: Option<String>,
        reply: mpsc::Sender<Result<Vec<JsonValue>, String>>,
    },
    Run {
        sql: String,
        params: Vec<JsonValue>,
        tx_id: Option<String>,
        reply: mpsc::Sender<Result<DbRunResult, String>>,
    },
    Exec {
        sql: String,
        tx_id: Option<String>,
        reply: mpsc::Sender<Result<(), String>>,
    },
    Batch {
        statements: Vec<BatchStatement>,
        tx_id: Option<String>,
        reply: mpsc::Sender<Result<(), String>>,
    },
    TxBegin {
        reply: mpsc::Sender<Result<String, String>>,
    },
    TxCommit {
        tx_id: String,
        reply: mpsc::Sender<Result<(), String>>,
    },
    TxRollback {
        tx_id: String,
        reply: mpsc::Sender<Result<(), String>>,
    },
    PreRestoreBackup {
        reply: mpsc::Sender<Result<Option<String>, String>>,
    },
    LookupMediaPath {
        asset_id: String,
        reply: mpsc::Sender<Result<Option<String>, String>>,
    },
    WithConnection {
        op: Box<dyn FnOnce(&Connection) -> Result<JsonValue, String> + Send>,
        reply: mpsc::Sender<Result<JsonValue, String>>,
    },
}

pub struct SqliteActor {
    sender: Sender<DbCommand>,
}

impl SqliteActor {
    pub fn open(app_data_dir: PathBuf) -> Result<Self, String> {
        let db_path = app_data_dir.join("social-crm.db");
        let backups_dir = app_data_dir.join("backups");
        let (cmd_tx, cmd_rx) = mpsc::channel::<DbCommand>();
        let (init_tx, init_rx) = mpsc::channel::<Result<(), String>>();

        thread::Builder::new()
            .name("newmeet-sqlite-actor".to_string())
            .spawn(move || {
                let conn = match init_connection(&db_path) {
                    Ok(c) => {
                        let _ = init_tx.send(Ok(()));
                        c
                    }
                    Err(err) => {
                        let _ = init_tx.send(Err(err));
                        return;
                    }
                };

                let mut active_tx: Option<(String, Instant)> = None;

                loop {
                    let cmd = if active_tx.is_some() {
                        match cmd_rx.recv_timeout(TX_INACTIVITY_TIMEOUT) {
                            Ok(c) => c,
                            Err(mpsc::RecvTimeoutError::Timeout) => {
                                expire_tx_if_stale(&conn, &mut active_tx);
                                continue;
                            }
                            Err(mpsc::RecvTimeoutError::Disconnected) => break,
                        }
                    } else {
                        match cmd_rx.recv() {
                            Ok(c) => c,
                            Err(_) => break,
                        }
                    };
                    expire_tx_if_stale(&conn, &mut active_tx);
                    match cmd {
                        DbCommand::Get {
                            sql,
                            params,
                            tx_id,
                            reply,
                        } => {
                            let res = verify_and_touch_tx(&mut active_tx, tx_id.as_deref())
                                .and_then(|_| query_one(&conn, &sql, &params));
                            let _ = reply.send(res);
                        }
                        DbCommand::All {
                            sql,
                            params,
                            tx_id,
                            reply,
                        } => {
                            let res = verify_and_touch_tx(&mut active_tx, tx_id.as_deref())
                                .and_then(|_| query_all(&conn, &sql, &params));
                            let _ = reply.send(res);
                        }
                        DbCommand::Run {
                            sql,
                            params,
                            tx_id,
                            reply,
                        } => {
                            let res = verify_and_touch_tx(&mut active_tx, tx_id.as_deref())
                                .and_then(|_| run_stmt(&conn, &sql, &params));
                            let _ = reply.send(res);
                        }
                        DbCommand::Exec { sql, tx_id, reply } => {
                            let res = verify_and_touch_tx(&mut active_tx, tx_id.as_deref())
                                .and_then(|_| {
                                    conn.execute_batch(&sql)
                                        .map_err(|e| format!("SQLite exec failed: {e}"))
                                });
                            let _ = reply.send(res);
                        }
                        DbCommand::Batch {
                            statements,
                            tx_id,
                            reply,
                        } => {
                            let res = verify_and_touch_tx(&mut active_tx, tx_id.as_deref())
                                .and_then(|in_tx| run_batch(&conn, &statements, in_tx));
                            let _ = reply.send(res);
                        }
                        DbCommand::TxBegin { reply } => {
                            let res = if active_tx.is_some() {
                                Err("Another database transaction is already active".to_string())
                            } else {
                                conn.execute_batch("BEGIN IMMEDIATE;")
                                    .map_err(|e| format!("BEGIN IMMEDIATE failed: {e}"))
                                    .map(|_| {
                                        let id = new_tx_id();
                                        active_tx = Some((id.clone(), Instant::now()));
                                        id
                                    })
                            };
                            let _ = reply.send(res);
                        }
                        DbCommand::TxCommit { tx_id, reply } => {
                            let res = match active_tx.as_ref() {
                                Some((active_id, _)) if active_id == &tx_id => {
                                    active_tx = None;
                                    conn.execute_batch("COMMIT;")
                                        .map_err(|e| {
                                            let _ = conn.execute_batch("ROLLBACK;");
                                            format!("COMMIT failed: {e}")
                                        })
                                }
                                Some(_) => Err("Transaction ID mismatch on commit".to_string()),
                                None => Err("No active transaction to commit".to_string()),
                            };
                            let _ = reply.send(res);
                        }
                        DbCommand::TxRollback { tx_id, reply } => {
                            let res = match active_tx.as_ref() {
                                Some((active_id, _)) if active_id == &tx_id => {
                                    active_tx = None;
                                    let _ = conn.execute_batch("ROLLBACK;");
                                    Ok(())
                                }
                                Some(_) => Err("Transaction ID mismatch on rollback".to_string()),
                                None => Ok(()),
                            };
                            let _ = reply.send(res);
                        }
                        DbCommand::PreRestoreBackup { reply } => {
                            let res = if active_tx.is_some() {
                                Err("Cannot create pre-restore backup during an active transaction"
                                    .to_string())
                            } else {
                                create_pre_restore_backup(&conn, &backups_dir)
                            };
                            let _ = reply.send(res);
                        }
                        DbCommand::LookupMediaPath { asset_id, reply } => {
                            let res = conn
                                .query_row(
                                    "SELECT file_path FROM media_assets WHERE id = ?1",
                                    [asset_id],
                                    |row| row.get::<_, String>(0),
                                )
                                .map(Some)
                                .or_else(|e| match e {
                                    rusqlite::Error::QueryReturnedNoRows => Ok(None),
                                    other => Err(format!("SQLite media lookup failed: {other}")),
                                });
                            let _ = reply.send(res);
                        }
                        DbCommand::WithConnection { op, reply } => {
                            let res = if active_tx.is_some() {
                                Err("BACKUP_ERROR:409:busy:数据库正在执行其他事务，请稍后重试".to_string())
                            } else {
                                op(&conn)
                            };
                            let _ = reply.send(res);
                        }
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn SQLite actor thread: {e}"))?;

        init_rx
            .recv()
            .map_err(|_| "SQLite actor initialization channel closed".to_string())??;

        Ok(Self { sender: cmd_tx })
    }

    pub fn get_media_file_path(&self, asset_id: &str) -> Result<Option<String>, String> {
        let (tx, rx) = mpsc::channel();
        self.sender
            .send(DbCommand::LookupMediaPath {
                asset_id: asset_id.to_string(),
                reply: tx,
            })
            .map_err(|_| "SQLite actor thread stopped".to_string())?;
        rx.recv()
            .map_err(|_| "SQLite actor reply dropped".to_string())?
    }

    pub fn with_connection<F>(&self, f: F) -> Result<JsonValue, String>
    where
        F: FnOnce(&Connection) -> Result<JsonValue, String> + Send + 'static,
    {
        self.call(|reply| DbCommand::WithConnection {
            op: Box::new(f),
            reply,
        })
    }

    fn call<T>(
        &self,
        build: impl FnOnce(mpsc::Sender<Result<T, String>>) -> DbCommand,
    ) -> Result<T, String> {
        let (tx, rx) = mpsc::channel();
        self.sender
            .send(build(tx))
            .map_err(|_| "SQLite actor thread stopped".to_string())?;
        rx.recv()
            .map_err(|_| "SQLite actor reply dropped".to_string())?
    }
}

fn init_connection(db_path: &PathBuf) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create DB directory: {e}"))?;
    }

    let conn = Connection::open(db_path)
        .map_err(|e| format!("Failed to open SQLite database at {}: {e}", db_path.display()))?;

    conn.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
    )
    .map_err(|e| format!("Failed to apply SQLite pragmas: {e}"))?;

    for ddl in SCHEMA_DDL_STATEMENTS {
        conn.execute_batch(ddl)
            .map_err(|e| format!("Failed to execute schema DDL: {e}"))?;
    }

    // Verify FTS5 virtual table is functional
    conn.query_row("SELECT COUNT(*) FROM memory_facts_fts", [], |row| {
        row.get::<_, i64>(0)
    })
    .map_err(|e| format!("FTS5 verification failed (memory_facts_fts): {e}"))?;

    // Idempotent default self_profiles seed
    let existing_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM self_profiles", [], |row| row.get(0))
        .unwrap_or(0);
    if existing_count == 0 {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as i64;
        conn.execute(
            "INSERT INTO self_profiles (id, name, surface_style, core_persona, anti_patterns, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            rusqlite::params![
                DEFAULT_SELF_PROFILE_ID,
                DEFAULT_SELF_PROFILE_NAME,
                DEFAULT_SURFACE_STYLE_JSON,
                DEFAULT_CORE_PERSONA_JSON,
                DEFAULT_ANTI_PATTERNS_JSON,
                now_ms
            ],
        )
        .map_err(|e| format!("Failed to seed default self_profiles row: {e}"))?;
    }

    Ok(conn)
}

fn new_tx_id() -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    format!("tx_{}", hex::encode(bytes))
}

fn expire_tx_if_stale(conn: &Connection, active_tx: &mut Option<(String, Instant)>) {
    let is_expired = active_tx
        .as_ref()
        .map(|(_, last_used)| last_used.elapsed() >= TX_INACTIVITY_TIMEOUT)
        .unwrap_or(false);
    if is_expired {
        *active_tx = None;
        let _ = conn.execute_batch("ROLLBACK;");
    }
}

fn verify_and_touch_tx(
    active_tx: &mut Option<(String, Instant)>,
    tx_id: Option<&str>,
) -> Result<bool, String> {
    match (active_tx.as_mut(), tx_id) {
        (None, None) => Ok(false),
        (None, Some(_)) => Err("Transaction is no longer active (expired or rolled back)".to_string()),
        (Some((active_id, last_used)), Some(req_id)) if active_id == req_id => {
            *last_used = Instant::now();
            Ok(true)
        }
        (Some(_), Some(_)) => Err("Transaction ID mismatch".to_string()),
        (Some(_), None) => Err("A database transaction is active; missing txId".to_string()),
    }
}

fn json_to_sql_value(val: &JsonValue) -> Result<SqlValue, String> {
    match val {
        JsonValue::Null => Ok(SqlValue::Null),
        JsonValue::Bool(b) => Ok(SqlValue::Integer(if *b { 1 } else { 0 })),
        JsonValue::Number(n) => {
            if let Some(i) = n.as_i64() {
                Ok(SqlValue::Integer(i))
            } else if let Some(u) = n.as_u64() {
                Ok(SqlValue::Integer(u as i64))
            } else if let Some(f) = n.as_f64() {
                Ok(SqlValue::Real(f))
            } else {
                Err("Unsupported JSON number value".to_string())
            }
        }
        JsonValue::String(s) => Ok(SqlValue::Text(s.clone())),
        JsonValue::Object(map) => {
            if map.len() == 1 {
                if let Some(JsonValue::String(b64)) = map.get("__bytes_b64__") {
                    let bytes = BASE64
                        .decode(b64)
                        .map_err(|e| format!("Invalid base64 binary SQL param: {e}"))?;
                    return Ok(SqlValue::Blob(bytes));
                }
            }
            Ok(SqlValue::Text(val.to_string()))
        }
        JsonValue::Array(_) => Ok(SqlValue::Text(val.to_string())),
    }
}

fn sql_value_ref_to_json(val: ValueRef<'_>) -> JsonValue {
    match val {
        ValueRef::Null => JsonValue::Null,
        ValueRef::Integer(i) => JsonValue::Number(JsonNumber::from(i)),
        ValueRef::Real(f) => JsonNumber::from_f64(f)
            .map(JsonValue::Number)
            .unwrap_or(JsonValue::Null),
        ValueRef::Text(bytes) => JsonValue::String(String::from_utf8_lossy(bytes).into_owned()),
        ValueRef::Blob(bytes) => {
            let mut obj = JsonMap::new();
            obj.insert(
                "__bytes_b64__".to_string(),
                JsonValue::String(BASE64.encode(bytes)),
            );
            JsonValue::Object(obj)
        }
    }
}

fn row_to_json(row: &rusqlite::Row<'_>, col_names: &[String]) -> rusqlite::Result<JsonValue> {
    let mut map = JsonMap::with_capacity(col_names.len());
    for (idx, name) in col_names.iter().enumerate() {
        let value = row.get_ref(idx)?;
        map.insert(name.clone(), sql_value_ref_to_json(value));
    }
    Ok(JsonValue::Object(map))
}

fn query_one(conn: &Connection, sql: &str, params: &[JsonValue]) -> Result<Option<JsonValue>, String> {
    let bound: Vec<SqlValue> = params
        .iter()
        .map(json_to_sql_value)
        .collect::<Result<_, _>>()?;
    let mut stmt = conn
        .prepare(sql)
        .map_err(|e| format!("SQLite prepare failed: {e}"))?;
    let col_names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let mut rows = stmt
        .query(params_from_iter(bound))
        .map_err(|e| format!("SQLite query failed: {e}"))?;
    if let Some(row) = rows
        .next()
        .map_err(|e| format!("SQLite row read failed: {e}"))?
    {
        Ok(Some(
            row_to_json(row, &col_names).map_err(|e| format!("Row decode failed: {e}"))?,
        ))
    } else {
        Ok(None)
    }
}

fn query_all(conn: &Connection, sql: &str, params: &[JsonValue]) -> Result<Vec<JsonValue>, String> {
    let bound: Vec<SqlValue> = params
        .iter()
        .map(json_to_sql_value)
        .collect::<Result<_, _>>()?;
    let mut stmt = conn
        .prepare(sql)
        .map_err(|e| format!("SQLite prepare failed: {e}"))?;
    let col_names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let mut rows = stmt
        .query(params_from_iter(bound))
        .map_err(|e| format!("SQLite query failed: {e}"))?;
    let mut out = Vec::new();
    while let Some(row) = rows
        .next()
        .map_err(|e| format!("SQLite row read failed: {e}"))?
    {
        out.push(row_to_json(row, &col_names).map_err(|e| format!("Row decode failed: {e}"))?);
    }
    Ok(out)
}

fn run_stmt(conn: &Connection, sql: &str, params: &[JsonValue]) -> Result<DbRunResult, String> {
    let bound: Vec<SqlValue> = params
        .iter()
        .map(json_to_sql_value)
        .collect::<Result<_, _>>()?;
    let changes = conn
        .execute(sql, params_from_iter(bound))
        .map_err(|e| format!("SQLite run failed: {e}"))?;
    let last_insert_rowid = conn.last_insert_rowid();
    Ok(DbRunResult {
        changes,
        last_insert_rowid,
    })
}

fn run_batch(
    conn: &Connection,
    statements: &[BatchStatement],
    in_tx: bool,
) -> Result<(), String> {
    if statements.is_empty() {
        return Ok(());
    }

    if in_tx {
        conn.execute_batch("SAVEPOINT nm_batch_sp;")
            .map_err(|e| format!("SAVEPOINT failed: {e}"))?;
        for stmt in statements {
            if let Err(err) = run_stmt(conn, &stmt.sql, &stmt.params) {
                let _ = conn.execute_batch(
                    "ROLLBACK TO SAVEPOINT nm_batch_sp; RELEASE SAVEPOINT nm_batch_sp;",
                );
                return Err(err);
            }
        }
        conn.execute_batch("RELEASE SAVEPOINT nm_batch_sp;")
            .map_err(|e| format!("RELEASE SAVEPOINT failed: {e}"))?;
        Ok(())
    } else {
        conn.execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| format!("BEGIN IMMEDIATE failed: {e}"))?;
        for stmt in statements {
            if let Err(err) = run_stmt(conn, &stmt.sql, &stmt.params) {
                let _ = conn.execute_batch("ROLLBACK;");
                return Err(err);
            }
        }
        conn.execute_batch("COMMIT;").map_err(|e| {
            let _ = conn.execute_batch("ROLLBACK;");
            format!("COMMIT failed: {e}")
        })?;
        Ok(())
    }
}

pub fn create_pre_restore_backup_for_conn(
    conn: &Connection,
    backups_dir: &PathBuf,
) -> Result<Option<String>, String> {
    create_pre_restore_backup(conn, backups_dir)
}

pub fn json_to_sql_value_pub(val: &JsonValue) -> Result<SqlValue, String> {
    json_to_sql_value(val)
}

pub fn sql_value_ref_to_json_pub(val: ValueRef<'_>) -> JsonValue {
    sql_value_ref_to_json(val)
}

fn create_pre_restore_backup(
    conn: &Connection,
    backups_dir: &PathBuf,
) -> Result<Option<String>, String> {
    std::fs::create_dir_all(backups_dir)
        .map_err(|e| format!("Failed to create backups dir: {e}"))?;
    let ts_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let file_name = format!("pre-restore-{ts_ms}.db");
    let target_path = backups_dir.join(&file_name);
    let escaped = target_path.to_string_lossy().replace('\'', "''");
    conn.execute_batch(&format!("VACUUM INTO '{escaped}';"))
        .map_err(|e| format!("VACUUM INTO pre-restore backup failed: {e}"))?;

    prune_old_backups(backups_dir);
    Ok(Some(target_path.to_string_lossy().to_string()))
}

fn prune_old_backups(backups_dir: &PathBuf) {
    let Ok(read_dir) = std::fs::read_dir(backups_dir) else {
        return;
    };
    let mut files: Vec<String> = read_dir
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with("pre-restore-") && name.ends_with(".db") {
                Some(name)
            } else {
                None
            }
        })
        .collect();
    files.sort();
    files.reverse();
    for stale in files.into_iter().skip(MAX_PRE_RESTORE_BACKUPS) {
        let _ = std::fs::remove_file(backups_dir.join(stale));
    }
}

#[tauri::command]
pub async fn mobile_db_get(
    state: State<'_, MobileState>,
    sql: String,
    params: Option<Vec<JsonValue>>,
    tx_id: Option<String>,
) -> Result<Option<JsonValue>, String> {
    state.sqlite.call(|reply| DbCommand::Get {
        sql,
        params: params.unwrap_or_default(),
        tx_id,
        reply,
    })
}

#[tauri::command]
pub async fn mobile_db_all(
    state: State<'_, MobileState>,
    sql: String,
    params: Option<Vec<JsonValue>>,
    tx_id: Option<String>,
) -> Result<Vec<JsonValue>, String> {
    state.sqlite.call(|reply| DbCommand::All {
        sql,
        params: params.unwrap_or_default(),
        tx_id,
        reply,
    })
}

#[tauri::command]
pub async fn mobile_db_run(
    state: State<'_, MobileState>,
    sql: String,
    params: Option<Vec<JsonValue>>,
    tx_id: Option<String>,
) -> Result<DbRunResult, String> {
    state.sqlite.call(|reply| DbCommand::Run {
        sql,
        params: params.unwrap_or_default(),
        tx_id,
        reply,
    })
}

#[tauri::command]
pub async fn mobile_db_exec(
    state: State<'_, MobileState>,
    sql: String,
    tx_id: Option<String>,
) -> Result<(), String> {
    state
        .sqlite
        .call(|reply| DbCommand::Exec { sql, tx_id, reply })
}

#[tauri::command]
pub async fn mobile_db_batch(
    state: State<'_, MobileState>,
    statements: Vec<BatchStatement>,
    tx_id: Option<String>,
) -> Result<(), String> {
    state.sqlite.call(|reply| DbCommand::Batch {
        statements,
        tx_id,
        reply,
    })
}

#[tauri::command]
pub async fn mobile_db_tx_begin(state: State<'_, MobileState>) -> Result<String, String> {
    state.sqlite.call(|reply| DbCommand::TxBegin { reply })
}

#[tauri::command]
pub async fn mobile_db_tx_commit(
    state: State<'_, MobileState>,
    tx_id: String,
) -> Result<(), String> {
    state
        .sqlite
        .call(|reply| DbCommand::TxCommit { tx_id, reply })
}

#[tauri::command]
pub async fn mobile_db_tx_rollback(
    state: State<'_, MobileState>,
    tx_id: String,
) -> Result<(), String> {
    state
        .sqlite
        .call(|reply| DbCommand::TxRollback { tx_id, reply })
}

#[tauri::command]
pub async fn mobile_db_pre_restore_backup(
    state: State<'_, MobileState>,
) -> Result<Option<String>, String> {
    state
        .sqlite
        .call(|reply| DbCommand::PreRestoreBackup { reply })
}
