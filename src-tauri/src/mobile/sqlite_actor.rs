use crate::mobile::schema_sql::{
    CURRENT_SCHEMA_VERSION, DEFAULT_ANTI_PATTERNS_JSON, DEFAULT_CORE_PERSONA_JSON,
    DEFAULT_SELF_PROFILE_ID, DEFAULT_SELF_PROFILE_NAME, DEFAULT_SURFACE_STYLE_JSON,
    SCHEMA_DDL_STATEMENTS,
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
    VacuumTruncate {
        reply: mpsc::Sender<Result<(), String>>,
    },
    LookupMediaPath {
        asset_id: String,
        reply: mpsc::Sender<Result<Option<String>, String>>,
    },
    LookupAppSetting {
        key: String,
        reply: mpsc::Sender<Result<Option<String>, String>>,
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
                                    conn.execute_batch("COMMIT;").map_err(|e| {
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
                                Err(
                                    "Cannot create pre-restore backup during an active transaction"
                                        .to_string(),
                                )
                            } else {
                                create_pre_restore_backup(&conn, &backups_dir)
                            };
                            let _ = reply.send(res);
                        }
                        DbCommand::VacuumTruncate { reply } => {
                            let res = if active_tx.is_some() {
                                Err("Cannot run VACUUM during an active transaction".to_string())
                            } else {
                                conn.execute_batch("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);")
                                    .map_err(|e| {
                                        format!("VACUUM / wal_checkpoint(TRUNCATE) failed: {e}")
                                    })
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
                        DbCommand::LookupAppSetting { key, reply } => {
                            let res = conn
                                .query_row(
                                    "SELECT value_json FROM app_settings WHERE key = ?1",
                                    [key],
                                    |row| row.get::<_, String>(0),
                                )
                                .map(Some)
                                .or_else(|e| match e {
                                    rusqlite::Error::QueryReturnedNoRows => Ok(None),
                                    other => {
                                        Err(format!("SQLite app_settings lookup failed: {other}"))
                                    }
                                });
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

    pub fn get_app_setting(&self, key: &str) -> Result<Option<String>, String> {
        let (tx, rx) = mpsc::channel();
        self.sender
            .send(DbCommand::LookupAppSetting {
                key: key.to_string(),
                reply: tx,
            })
            .map_err(|_| "SQLite actor thread stopped".to_string())?;
        rx.recv()
            .map_err(|_| "SQLite actor reply dropped".to_string())?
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

    let conn = Connection::open(db_path).map_err(|e| {
        format!(
            "Failed to open SQLite database at {}: {e}",
            db_path.display()
        )
    })?;

    conn.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
    )
    .map_err(|e| format!("Failed to apply SQLite pragmas: {e}"))?;

    for ddl in SCHEMA_DDL_STATEMENTS {
        // Defer owner_type index until after legacy social_snapshots migration
        if ddl.contains("idx_social_snapshots_owner") {
            continue;
        }
        conn.execute_batch(ddl)
            .map_err(|e| format!("Failed to execute schema DDL: {e}"))?;
    }

    // Idempotent migration: add life_profile column to self_profiles
    let has_life_profile = {
        let mut stmt = conn
            .prepare("PRAGMA table_info(self_profiles)")
            .map_err(|e| format!("Failed to inspect self_profiles schema: {e}"))?;
        let mut rows = stmt
            .query([])
            .map_err(|e| format!("Failed to read self_profiles table_info: {e}"))?;
        let mut found = false;
        while let Some(row) = rows
            .next()
            .map_err(|e| format!("Failed to iterate self_profiles table_info: {e}"))?
        {
            if let Ok(name) = row.get::<_, String>(1) {
                if name == "life_profile" {
                    found = true;
                }
            }
        }
        found
    };
    if !has_life_profile {
        conn.execute_batch("ALTER TABLE self_profiles ADD COLUMN life_profile TEXT;")
            .map_err(|e| format!("Failed to add life_profile column to self_profiles: {e}"))?;
    }

    // Idempotent migration for social_snapshots (owner_type / nullable contact_id / self_profile_id / visual_insights_json / archive_digest_json)
    let (
        has_owner_type,
        has_self_profile_id,
        has_visual_insights,
        has_archive_digest,
        contact_id_not_null,
    ) = {
        let mut stmt = conn
            .prepare("PRAGMA table_info(social_snapshots)")
            .map_err(|e| format!("Failed to inspect social_snapshots schema: {e}"))?;
        let mut rows = stmt
            .query([])
            .map_err(|e| format!("Failed to read social_snapshots table_info: {e}"))?;
        let mut owner_type = false;
        let mut self_profile_id = false;
        let mut visual_insights = false;
        let mut archive_digest = false;
        let mut contact_not_null = false;
        while let Some(row) = rows
            .next()
            .map_err(|e| format!("Failed to iterate social_snapshots table_info: {e}"))?
        {
            let name: String = row.get(1).unwrap_or_default();
            let notnull: i64 = row.get(3).unwrap_or(0);
            match name.as_str() {
                "owner_type" => owner_type = true,
                "self_profile_id" => self_profile_id = true,
                "visual_insights_json" => visual_insights = true,
                "archive_digest_json" => archive_digest = true,
                "contact_id" => contact_not_null = notnull == 1,
                _ => {}
            }
        }
        (
            owner_type,
            self_profile_id,
            visual_insights,
            archive_digest,
            contact_not_null,
        )
    };

    if !has_owner_type || !has_self_profile_id || contact_id_not_null {
        conn.execute_batch("PRAGMA foreign_keys = OFF;")
            .map_err(|e| format!("Failed to disable foreign keys for migration: {e}"))?;
        let migration_res = (|| -> Result<(), String> {
            conn.execute_batch("BEGIN IMMEDIATE;").map_err(|e| {
                format!("BEGIN IMMEDIATE failed for social_snapshots migration: {e}")
            })?;
            conn.execute_batch("DROP TABLE IF EXISTS social_snapshots_v2_tmp;")
                .map_err(|e| format!("Failed to drop temp social_snapshots table: {e}"))?;
            conn.execute_batch(
                r#"CREATE TABLE social_snapshots_v2_tmp (
  id                   TEXT PRIMARY KEY,
  owner_type           TEXT NOT NULL DEFAULT 'contact' CHECK (owner_type IN ('contact', 'self')),
  contact_id           TEXT REFERENCES contacts(id) ON DELETE CASCADE,
  self_profile_id      TEXT REFERENCES self_profiles(id) ON DELETE CASCADE,
  platform             TEXT NOT NULL,
  source_url           TEXT NOT NULL,
  resolved_url         TEXT NOT NULL,
  profile_json         TEXT NOT NULL,
  sections_json        TEXT NOT NULL,
  summary_json         TEXT,
  visual_insights_json TEXT,
  archive_digest_json  TEXT,
  screenshot_asset_id  TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  status               TEXT NOT NULL DEFAULT 'collected',
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  CHECK (
    (owner_type = 'contact' AND contact_id IS NOT NULL AND self_profile_id IS NULL) OR
    (owner_type = 'self' AND contact_id IS NULL AND self_profile_id IS NOT NULL)
  )
);"#,
            )
            .map_err(|e| format!("Failed to create social_snapshots_v2_tmp: {e}"))?;

            let owner_expr = if has_owner_type {
                "owner_type"
            } else {
                "'contact'"
            };
            let self_profile_expr = if has_self_profile_id {
                "self_profile_id"
            } else {
                "NULL"
            };
            let visual_expr = if has_visual_insights {
                "visual_insights_json"
            } else {
                "NULL"
            };
            let digest_expr = if has_archive_digest {
                "archive_digest_json"
            } else {
                "NULL"
            };
            let copy_sql = format!(
                r#"INSERT INTO social_snapshots_v2_tmp (
  id, owner_type, contact_id, self_profile_id, platform, source_url, resolved_url,
  profile_json, sections_json, summary_json, visual_insights_json, archive_digest_json,
  screenshot_asset_id, status, created_at, updated_at
)
SELECT
  id, {owner_expr}, contact_id, {self_profile_expr}, platform, source_url, resolved_url,
  profile_json, sections_json, summary_json, {visual_expr}, {digest_expr},
  screenshot_asset_id, status, created_at, updated_at
FROM social_snapshots;"#
            );
            conn.execute_batch(&copy_sql)
                .map_err(|e| format!("Failed to copy social_snapshots rows: {e}"))?;
            conn.execute_batch("DROP TABLE social_snapshots;")
                .map_err(|e| format!("Failed to drop legacy social_snapshots: {e}"))?;
            conn.execute_batch("ALTER TABLE social_snapshots_v2_tmp RENAME TO social_snapshots;")
                .map_err(|e| format!("Failed to rename social_snapshots_v2_tmp: {e}"))?;
            conn.execute_batch(
                r#"CREATE INDEX IF NOT EXISTS idx_social_snapshots_contact
  ON social_snapshots(contact_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_snapshots_owner
  ON social_snapshots(owner_type, self_profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_snapshots_created
  ON social_snapshots(created_at DESC);"#,
            )
            .map_err(|e| format!("Failed to recreate social_snapshots indexes: {e}"))?;

            let fk_issue_count: i64 = {
                let mut fk_stmt = conn
                    .prepare("PRAGMA foreign_key_check(social_snapshots)")
                    .map_err(|e| format!("Failed to run foreign_key_check: {e}"))?;
                let mut fk_rows = fk_stmt
                    .query([])
                    .map_err(|e| format!("Failed to query foreign_key_check: {e}"))?;
                let mut count = 0i64;
                while fk_rows
                    .next()
                    .map_err(|e| format!("Failed to iterate foreign_key_check: {e}"))?
                    .is_some()
                {
                    count += 1;
                }
                count
            };
            if fk_issue_count > 0 {
                return Err(format!(
                    "social_snapshots migration foreign key check failed ({fk_issue_count} issues)"
                ));
            }
            conn.execute_batch("COMMIT;")
                .map_err(|e| format!("COMMIT failed for social_snapshots migration: {e}"))?;
            Ok(())
        })();
        if let Err(err) = migration_res {
            let _ = conn.execute_batch("ROLLBACK;");
            let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
            return Err(err);
        }
        conn.execute_batch("PRAGMA foreign_keys = ON;")
            .map_err(|e| format!("Failed to re-enable foreign keys after migration: {e}"))?;
    } else {
        if !has_visual_insights {
            conn.execute_batch(
                "ALTER TABLE social_snapshots ADD COLUMN visual_insights_json TEXT;",
            )
            .map_err(|e| format!("Failed to add visual_insights_json column: {e}"))?;
        }
        if !has_archive_digest {
            conn.execute_batch("ALTER TABLE social_snapshots ADD COLUMN archive_digest_json TEXT;")
                .map_err(|e| format!("Failed to add archive_digest_json column: {e}"))?;
        }
        conn.execute_batch(
            r#"CREATE INDEX IF NOT EXISTS idx_social_snapshots_contact
  ON social_snapshots(contact_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_snapshots_owner
  ON social_snapshots(owner_type, self_profile_id, created_at DESC);"#,
        )
        .map_err(|e| format!("Failed to ensure social_snapshots indexes: {e}"))?;
    }

    conn.execute_batch(&format!("PRAGMA user_version = {CURRENT_SCHEMA_VERSION};"))
        .map_err(|e| format!("Failed to set SQLite user_version: {e}"))?;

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
        (None, Some(_)) => {
            Err("Transaction is no longer active (expired or rolled back)".to_string())
        }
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

fn query_one(
    conn: &Connection,
    sql: &str,
    params: &[JsonValue],
) -> Result<Option<JsonValue>, String> {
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

fn run_batch(conn: &Connection, statements: &[BatchStatement], in_tx: bool) -> Result<(), String> {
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

#[tauri::command]
pub async fn mobile_db_vacuum_truncate(state: State<'_, MobileState>) -> Result<(), String> {
    state
        .sqlite
        .call(|reply| DbCommand::VacuumTruncate { reply })
}
