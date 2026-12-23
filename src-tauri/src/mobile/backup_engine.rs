use crate::mobile::schema_sql::{
    DEFAULT_ANTI_PATTERNS_JSON, DEFAULT_CORE_PERSONA_JSON, DEFAULT_SELF_PROFILE_ID,
    DEFAULT_SELF_PROFILE_NAME, DEFAULT_SURFACE_STYLE_JSON,
};
use crate::mobile::sqlite_actor::{
    create_pre_restore_backup_for_conn, json_to_sql_value_pub, sql_value_ref_to_json_pub,
};
use crate::mobile::MobileState;
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use pbkdf2::pbkdf2_hmac;
use rand::rngs::OsRng;
use rand::RngCore;
use rusqlite::types::Value as SqlValue;
use rusqlite::{params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{Map as JsonMap, Value as JsonValue};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const BACKUP_FORMAT_VERSION: u32 = 1;
pub const CURRENT_SCHEMA_VERSION: u32 = 2;
pub const BACKUP_APP_VERSION: &str = env!("CARGO_PKG_VERSION");

pub const MAX_ARCHIVE_BYTES: u64 = 500 * 1024 * 1024;
pub const MAX_UNCOMPRESSED_BYTES: u64 = 1024 * 1024 * 1024;
pub const MAX_ENTRIES: usize = 5000;
pub const MAX_COMPRESSION_RATIO: f64 = 100.0;
pub const RATIO_CHECK_MIN_BYTES: u64 = 1024;
pub const MAX_MANIFEST_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_DATABASE_BYTES: u64 = 100 * 1024 * 1024;
pub const MAX_MEDIA_FILE_BYTES: u64 = 50 * 1024 * 1024;

const NME1_MAGIC: &[u8; 4] = b"NME1";
const NME1_VERSION: u8 = 0x01;
const NME1_KDF_PBKDF2_SHA256: u8 = 0x01;
const NME1_CIPHER_AES_256_GCM: u8 = 0x01;
const NME1_FLAGS_NONE: u8 = 0x00;
const NME1_HEADER_BYTES: usize = 40;
const NME1_TAG_BYTES: usize = 16;
const NME1_DEFAULT_ITERATIONS: u32 = 310_000;
const NME1_MIN_ITERATIONS: u32 = 100_000;
const NME1_MAX_ITERATIONS: u32 = 2_000_000;
const BACKUP_PASSWORD_MIN_LEN: usize = 4;
const BACKUP_PASSWORD_MAX_LEN: usize = 128;

const APP_SETTINGS_ALLOWLIST: &[&str] = &["social_media_analysis", "ui_preferences"];

const BACKUP_TABLES_IN_ORDER: &[(&str, &[&str])] = &[
    (
        "self_profiles",
        &[
            "id",
            "name",
            "surface_style",
            "core_persona",
            "anti_patterns",
            "life_profile",
            "updated_at",
        ],
    ),
    (
        "self_style_samples",
        &[
            "id",
            "profile_id",
            "scenario_tag",
            "context_prompt",
            "my_actual_reply",
            "why_it_works",
            "created_at",
        ],
    ),
    ("app_settings", &["key", "value_json", "updated_at"]),
    (
        "contacts",
        &[
            "id",
            "nickname",
            "avatar_asset_id",
            "relationship_stage",
            "current_goal",
            "summary_note",
            "created_at",
            "updated_at",
        ],
    ),
    (
        "contact_traits",
        &[
            "id",
            "contact_id",
            "category",
            "trait_key",
            "trait_value",
            "source_type",
            "confidence",
            "status",
            "evidence_ref",
            "supersedes_trait_id",
            "created_at",
            "updated_at",
        ],
    ),
    (
        "media_assets",
        &[
            "id",
            "contact_id",
            "asset_type",
            "file_path",
            "sha256",
            "vlm_raw_json",
            "created_at",
        ],
    ),
    (
        "chat_sessions",
        &[
            "id",
            "contact_id",
            "source",
            "title",
            "summary",
            "mood_arc",
            "occurred_at",
            "extraction_status",
            "created_at",
        ],
    ),
    (
        "chat_messages",
        &[
            "id",
            "session_id",
            "contact_id",
            "sender",
            "msg_type",
            "content",
            "quoted_content",
            "seq_order",
            "sent_at_label",
        ],
    ),
    (
        "memory_facts",
        &[
            "id",
            "contact_id",
            "category",
            "fact_text",
            "importance",
            "is_active",
            "source_session_id",
            "created_at",
        ],
    ),
    (
        "episodic_lessons",
        &[
            "id",
            "contact_id",
            "polarity",
            "scenario_tag",
            "trigger_action",
            "target_reaction",
            "actionable_rule",
            "evidence_count",
            "source_session_id",
            "created_at",
        ],
    ),
    (
        "profile_change_proposals",
        &[
            "id",
            "contact_id",
            "source_session_id",
            "action",
            "target_trait_id",
            "proposed_payload",
            "reasoning",
            "status",
            "created_at",
        ],
    ),
    (
        "simulations",
        &[
            "id",
            "contact_id",
            "mode",
            "stage_snapshot",
            "user_goal",
            "input_context",
            "retrieved_refs",
            "output_json",
            "selected_option_idx",
            "user_feedback",
            "feedback_note",
            "created_at",
        ],
    ),
    (
        "social_snapshots",
        &[
            "id",
            "owner_type",
            "contact_id",
            "self_profile_id",
            "platform",
            "source_url",
            "resolved_url",
            "profile_json",
            "sections_json",
            "summary_json",
            "visual_insights_json",
            "screenshot_asset_id",
            "status",
            "created_at",
            "updated_at",
        ],
    ),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupManifest {
    pub format_version: u32,
    pub schema_version: u32,
    pub app_version: String,
    pub source_platform: String,
    pub exported_at: String,
    pub include_media_assets: bool,
    pub counts: HashMap<String, u64>,
    pub total_media_bytes: u64,
    pub media_count: u64,
    pub database_sha256: String,
    pub media_checksums: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportTempResult {
    pub temp_file_id: String,
    pub source_path: String,
    pub filename: String,
    pub byte_size: u64,
    pub exported_at: String,
    pub encrypted: bool,
    pub skipped_media_count: u64,
    pub manifest: BackupManifest,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareImportTempResult {
    pub temp_file_id: String,
    pub dest_path: String,
    pub max_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInspectResult {
    pub valid: bool,
    pub encrypted: bool,
    pub manifest: BackupManifest,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub existing_counts: Option<HashMap<String, u64>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportResult {
    pub ok: bool,
    pub imported_at: String,
    pub mode: String,
    pub manifest: BackupManifest,
    pub counts: HashMap<String, u64>,
    pub restored_media_count: u64,
    pub missing_media_count: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safety_backup_path: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OkResult {
    pub ok: bool,
}

fn backup_err(status: u16, code: &str, message: &str) -> String {
    format!("BACKUP_ERROR:{status}:{code}:{message}")
}

fn now_iso_utc() -> (String, String) {
    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let total_secs = dur.as_secs() as i64;
    let millis = dur.subsec_millis();
    let days = total_secs.div_euclid(86_400);
    let secs_of_day = total_secs.rem_euclid(86_400);
    let hour = secs_of_day / 3600;
    let minute = (secs_of_day % 3600) / 60;
    let second = secs_of_day % 60;

    // Howard Hinnant's civil_from_days algorithm
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    let iso = format!("{year:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z");
    let date_part = format!("{year:04}-{m:02}-{d:02}");
    (iso, date_part)
}

fn new_temp_id() -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

fn is_safe_temp_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn export_temp_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("tmp").join("backup-export")
}

fn import_temp_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("tmp").join("backup-import")
}

pub fn cleanup_stale_backup_temps(app_data_dir: &Path) {
    for dir in [export_temp_dir(app_data_dir), import_temp_dir(app_data_dir)] {
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file() {
                    let _ = fs::remove_file(&p);
                } else if p.is_dir() {
                    let _ = fs::remove_dir_all(&p);
                }
            }
        }
    }
}

fn detect_safe_raster_magic(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() < 6 {
        return None;
    }
    if bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff {
        return Some(("image/jpeg", "jpg"));
    }
    if bytes.len() >= 8
        && bytes[0..8] == [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    {
        return Some(("image/png", "png"));
    }
    if bytes[0..3] == *b"GIF" && (bytes[3] == b'8') && (bytes[4] == b'7' || bytes[4] == b'9') && bytes[5] == b'a' {
        return Some(("image/gif", "gif"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    None
}

fn ext_compatible(ext: &str, detected_ext: &str) -> bool {
    let norm = ext.trim().trim_start_matches('.').to_ascii_lowercase();
    if detected_ext == "jpg" {
        norm == "jpg" || norm == "jpeg"
    } else {
        norm == detected_ext
    }
}

fn is_valid_media_basename(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let Some((stem, ext)) = lower.rsplit_once('.') else {
        return false;
    };
    if stem.len() < 16 || stem.len() > 64 || !stem.bytes().all(|b| b.is_ascii_hexdigit()) {
        return false;
    }
    matches!(ext, "jpg" | "jpeg" | "png" | "webp" | "gif")
}

fn extract_safe_media_basename(raw: &str) -> Option<String> {
    if raw.is_empty() || raw.contains("..") || raw.contains('\0') {
        return None;
    }
    let normalized = raw.replace('\\', "/");
    let base = normalized.rsplit('/').next()?.to_ascii_lowercase();
    if is_valid_media_basename(&base) {
        Some(base)
    } else {
        None
    }
}

fn validate_archive_entry_path(raw: &str) -> Result<String, String> {
    if raw.is_empty() {
        return Err(backup_err(400, "invalid_archive", "备份包包含空文件路径条目"));
    }
    if raw.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return Err(backup_err(400, "zip_slip", "备份包包含非法控制字符路径"));
    }
    if raw.starts_with('/') || raw.contains('\\') || raw.contains(':') || raw.ends_with('/') {
        return Err(backup_err(400, "zip_slip", "备份包包含不安全的路径条目"));
    }
    if raw.split('/').any(|s| s.is_empty() || s == "." || s == "..") {
        return Err(backup_err(400, "zip_slip", "备份包包含非法相对路径条目"));
    }
    if raw == "manifest.json" || raw == "database.json" {
        return Ok(raw.to_string());
    }
    if let Some(rest) = raw.strip_prefix("media/") {
        if !rest.contains('/') && is_valid_media_basename(rest) {
            return Ok(format!("media/{}", rest.to_ascii_lowercase()));
        }
    }
    Err(backup_err(400, "unexpected_entry", "备份包包含未允许的文件条目"))
}

fn file_starts_with_nme1(path: &Path) -> Result<bool, String> {
    let mut f = File::open(path).map_err(|_| backup_err(400, "invalid_archive", "无法打开备份临时文件"))?;
    let mut magic = [0u8; 4];
    match f.read_exact(&mut magic) {
        Ok(()) => Ok(&magic == NME1_MAGIC),
        Err(_) => Ok(false),
    }
}

fn validate_password_for_encrypt(password: &str) -> Result<(), String> {
    if password.trim().is_empty() {
        return Err(backup_err(400, "invalid_password", "备份密码不能全是空格"));
    }
    let len = password.chars().count();
    if len < BACKUP_PASSWORD_MIN_LEN || len > BACKUP_PASSWORD_MAX_LEN {
        return Err(backup_err(
            400,
            "invalid_password",
            "备份密码长度需在 4–128 个字符之间",
        ));
    }
    Ok(())
}

fn encrypt_zip_file_to_nme1(
    zip_path: &Path,
    out_path: &Path,
    password: &str,
) -> Result<(), String> {
    validate_password_for_encrypt(password)?;

    let plain = fs::read(zip_path)
        .map_err(|e| backup_err(500, "invalid_archive", &format!("读取待加密备份失败：{e}")))?;

    let mut header = [0u8; NME1_HEADER_BYTES];
    header[0..4].copy_from_slice(NME1_MAGIC);
    header[4] = NME1_VERSION;
    header[5] = NME1_KDF_PBKDF2_SHA256;
    header[6] = NME1_CIPHER_AES_256_GCM;
    header[7] = NME1_FLAGS_NONE;
    header[8..12].copy_from_slice(&NME1_DEFAULT_ITERATIONS.to_be_bytes());
    OsRng.fill_bytes(&mut header[12..28]); // salt
    OsRng.fill_bytes(&mut header[28..40]); // iv

    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(password.as_bytes(), &header[12..28], NME1_DEFAULT_ITERATIONS, &mut key);
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| backup_err(500, "unsupported_encryption", "无法初始化 AES-256-GCM 加密器"))?;
    let nonce = Nonce::from_slice(&header[28..40]);
    let ciphertext = cipher
        .encrypt(
            nonce,
            Payload {
                msg: &plain,
                aad: &header,
            },
        )
        .map_err(|_| backup_err(500, "unsupported_encryption", "加密备份文件失败"))?;

    let mut out = File::create(out_path)
        .map_err(|e| backup_err(500, "invalid_archive", &format!("创建加密备份文件失败：{e}")))?;
    out.write_all(&header)
        .and_then(|_| out.write_all(&ciphertext))
        .and_then(|_| out.sync_all())
        .map_err(|e| backup_err(500, "invalid_archive", &format!("写入加密备份文件失败：{e}")))?;
    Ok(())
}

fn decrypt_nme1_file_to_zip(
    enc_path: &Path,
    zip_out_path: &Path,
    password: Option<&str>,
) -> Result<(), String> {
    let pwd = match password {
        Some(p) if !p.is_empty() => p,
        _ => return Err(backup_err(401, "password_required", "此数据包已加密，请输入备份密码")),
    };

    let meta = fs::metadata(enc_path)
        .map_err(|_| backup_err(400, "invalid_archive", "加密备份文件不存在"))?;
    if meta.len() > MAX_ARCHIVE_BYTES {
        return Err(backup_err(413, "too_large", "备份文件过大（最大支持 500 MB）"));
    }

    let enc = fs::read(enc_path)
        .map_err(|_| backup_err(400, "invalid_archive", "无法读取加密备份文件"))?;
    if enc.len() < NME1_HEADER_BYTES + NME1_TAG_BYTES {
        return Err(backup_err(401, "invalid_password", "密码不正确或文件已损坏"));
    }

    let header = &enc[0..NME1_HEADER_BYTES];
    if &header[0..4] != NME1_MAGIC {
        return Err(backup_err(400, "invalid_archive", "文件不是 NME1 加密备份包"));
    }
    if header[4] != NME1_VERSION
        || header[5] != NME1_KDF_PBKDF2_SHA256
        || header[6] != NME1_CIPHER_AES_256_GCM
        || header[7] != NME1_FLAGS_NONE
    {
        return Err(backup_err(
            400,
            "unsupported_encryption",
            "不支持此加密备份格式版本，请升级应用后重试",
        ));
    }

    let iterations = u32::from_be_bytes([header[8], header[9], header[10], header[11]]);
    if !(NME1_MIN_ITERATIONS..=NME1_MAX_ITERATIONS).contains(&iterations) {
        return Err(backup_err(
            400,
            "unsupported_encryption",
            "加密参数超出安全范围或文件已损坏",
        ));
    }

    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(pwd.as_bytes(), &header[12..28], iterations, &mut key);
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| backup_err(500, "unsupported_encryption", "无法初始化 AES-256-GCM 解密器"))?;
    let nonce = Nonce::from_slice(&header[28..40]);
    let plain = cipher
        .decrypt(
            nonce,
            Payload {
                msg: &enc[NME1_HEADER_BYTES..],
                aad: header,
            },
        )
        .map_err(|_| backup_err(401, "invalid_password", "密码不正确或文件已损坏"))?;

    let mut out = File::create(zip_out_path)
        .map_err(|e| backup_err(500, "invalid_archive", &format!("创建临时解密文件失败：{e}")))?;
    out.write_all(&plain)
        .and_then(|_| out.flush())
        .map_err(|e| backup_err(500, "invalid_archive", &format!("写入临时解密文件失败：{e}")))?;
    Ok(())
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut f = File::open(path).map_err(|_| backup_err(400, "invalid_archive", "无法打开文件"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = f.read(&mut buf).map_err(|_| backup_err(400, "invalid_archive", "读取文件失败"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn compute_counts_from_tables(tables: &JsonMap<String, JsonValue>) -> HashMap<String, u64> {
    let mut counts = HashMap::new();
    for (table, _) in BACKUP_TABLES_IN_ORDER {
        let len = tables
            .get(*table)
            .and_then(|v| v.as_array())
            .map(|a| a.len() as u64)
            .unwrap_or(0);
        counts.insert((*table).to_string(), len);
    }
    let records = counts.get("chat_sessions").copied().unwrap_or(0)
        + counts.get("chat_messages").copied().unwrap_or(0)
        + counts.get("memory_facts").copied().unwrap_or(0)
        + counts.get("episodic_lessons").copied().unwrap_or(0)
        + counts.get("profile_change_proposals").copied().unwrap_or(0)
        + counts.get("simulations").copied().unwrap_or(0)
        + counts.get("social_snapshots").copied().unwrap_or(0);
    counts.insert("records".to_string(), records);
    counts
}

fn read_existing_counts(conn: &Connection) -> HashMap<String, u64> {
    let mut counts = HashMap::new();
    for (table, _) in BACKUP_TABLES_IN_ORDER {
        let sql = if *table == "app_settings" {
            "SELECT COUNT(*) FROM app_settings WHERE key IN ('social_media_analysis', 'ui_preferences')".to_string()
        } else {
            format!("SELECT COUNT(*) FROM {table}")
        };
        let cnt: i64 = conn.query_row(&sql, [], |row| row.get(0)).unwrap_or(0);
        counts.insert((*table).to_string(), cnt.max(0) as u64);
    }
    let records = counts.get("chat_sessions").copied().unwrap_or(0)
        + counts.get("chat_messages").copied().unwrap_or(0)
        + counts.get("memory_facts").copied().unwrap_or(0)
        + counts.get("episodic_lessons").copied().unwrap_or(0)
        + counts.get("profile_change_proposals").copied().unwrap_or(0)
        + counts.get("simulations").copied().unwrap_or(0)
        + counts.get("social_snapshots").copied().unwrap_or(0);
    counts.insert("records".to_string(), records);
    counts
}

fn verify_zip_archive(
    zip_path: &Path,
) -> Result<(BackupManifest, JsonValue, HashMap<String, (String, String, String)>, Vec<String>), String> {
    let meta = fs::metadata(zip_path)
        .map_err(|_| backup_err(400, "invalid_archive", "备份临时文件不存在"))?;
    let archive_bytes = meta.len();
    if archive_bytes == 0 {
        return Err(backup_err(400, "invalid_archive", "备份文件为空"));
    }
    if archive_bytes > MAX_ARCHIVE_BYTES {
        return Err(backup_err(413, "too_large", "备份文件过大（最大支持 500 MB）"));
    }

    let mut file = File::open(zip_path)
        .map_err(|_| backup_err(400, "invalid_archive", "无法打开备份文件"))?;
    let mut magic = [0u8; 2];
    if file.read_exact(&mut magic).is_err() || magic != [0x50, 0x4b] {
        return Err(backup_err(400, "invalid_archive", "文件不是有效的 .newmeet / ZIP 备份包"));
    }
    file.seek(SeekFrom::Start(0))
        .map_err(|_| backup_err(400, "invalid_archive", "读取备份文件失败"))?;

    let mut archive = ZipArchive::new(file)
        .map_err(|_| backup_err(400, "invalid_archive", "备份包结构损坏，无法解压"))?;

    if archive.len() > MAX_ENTRIES {
        return Err(backup_err(400, "zip_bomb", "备份包条目数量超过上限"));
    }

    let mut seen = HashSet::new();
    let mut total_uncompressed: u64 = 0;
    let mut manifest_bytes: Option<Vec<u8>> = None;
    let mut database_sha_actual: Option<String> = None;
    let mut database_json_bytes: Option<Vec<u8>> = None;
    let mut media_info: HashMap<String, (String, String, String)> = HashMap::new(); // normPath -> (rawName, sha256, detectedExt)

    let mut buf = vec![0u8; 64 * 1024];
    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|_| backup_err(400, "invalid_archive", "无法读取备份包条目"))?;
        let raw_name = entry.name().to_string();
        let norm_path = validate_archive_entry_path(&raw_name)?;
        if !seen.insert(norm_path.clone()) {
            return Err(backup_err(400, "duplicate_entry", "备份包存在重复文件条目"));
        }

        let entry_limit = if norm_path == "manifest.json" {
            MAX_MANIFEST_BYTES
        } else if norm_path == "database.json" {
            MAX_DATABASE_BYTES
        } else {
            MAX_MEDIA_FILE_BYTES
        };

        let declared_size = entry.size();
        let compressed_size = entry.compressed_size();
        if declared_size > entry_limit {
            return Err(backup_err(400, "zip_bomb", "备份包条目超出大小限制"));
        }
        if declared_size >= RATIO_CHECK_MIN_BYTES && compressed_size > 0 {
            if (declared_size as f64) / (compressed_size as f64) > MAX_COMPRESSION_RATIO {
                return Err(backup_err(400, "zip_bomb", "备份包文件压缩比异常（疑似炸弹文件）"));
            }
        }

        let mut hasher = Sha256::new();
        let mut entry_bytes: u64 = 0;
        let mut head = Vec::with_capacity(16);
        let mut collected = if norm_path == "manifest.json" || norm_path == "database.json" {
            Some(Vec::new())
        } else {
            None
        };

        loop {
            let n = entry
                .read(&mut buf)
                .map_err(|_| backup_err(400, "invalid_archive", "解压备份包条目失败"))?;
            if n == 0 {
                break;
            }
            entry_bytes = entry_bytes.saturating_add(n as u64);
            total_uncompressed = total_uncompressed.saturating_add(n as u64);
            if entry_bytes > entry_limit || total_uncompressed > MAX_UNCOMPRESSED_BYTES {
                return Err(backup_err(400, "zip_bomb", "备份包解压大小超出安全上限"));
            }
            if total_uncompressed >= RATIO_CHECK_MIN_BYTES
                && (total_uncompressed as f64) / (archive_bytes.max(1) as f64) > MAX_COMPRESSION_RATIO
            {
                return Err(backup_err(400, "zip_bomb", "备份包整体压缩比异常"));
            }
            if head.len() < 16 {
                let take = (16 - head.len()).min(n);
                head.extend_from_slice(&buf[..take]);
            }
            hasher.update(&buf[..n]);
            if let Some(ref mut v) = collected {
                v.extend_from_slice(&buf[..n]);
            }
        }

        let sha = hex::encode(hasher.finalize());
        if norm_path == "manifest.json" {
            manifest_bytes = collected;
        } else if norm_path == "database.json" {
            database_sha_actual = Some(sha);
            database_json_bytes = collected;
        } else {
            let Some((_, detected_ext)) = detect_safe_raster_magic(&head) else {
                return Err(backup_err(400, "invalid_media", "媒体文件不是受支持的位图格式"));
            };
            let ext = norm_path.rsplit('.').next().unwrap_or("");
            if !ext_compatible(ext, detected_ext) {
                return Err(backup_err(400, "invalid_media", "媒体文件扩展名与实际内容格式不匹配"));
            }
            media_info.insert(norm_path, (raw_name, sha, detected_ext.to_string()));
        }
    }

    let manifest_raw = manifest_bytes
        .ok_or_else(|| backup_err(400, "invalid_manifest", "备份包缺少 manifest.json 清单文件"))?;
    let db_raw = database_json_bytes
        .ok_or_else(|| backup_err(400, "invalid_database", "备份包缺少 database.json 数据文件"))?;
    let db_sha = database_sha_actual.unwrap_or_default();

    let manifest_json: JsonValue = serde_json::from_slice(&manifest_raw)
        .map_err(|_| backup_err(400, "invalid_manifest", "manifest.json 不是合法 JSON"))?;
    if let Some(ver) = manifest_json.get("schemaVersion").and_then(|v| v.as_u64()) {
        if ver > CURRENT_SCHEMA_VERSION as u64 {
            return Err(backup_err(409, "newer_version", "数据包来自更新的版本，请先升级应用"));
        }
    }
    let manifest: BackupManifest = serde_json::from_value(manifest_json)
        .map_err(|_| backup_err(400, "invalid_manifest", "manifest.json 校验失败"))?;
    if manifest.format_version != BACKUP_FORMAT_VERSION {
        return Err(backup_err(400, "invalid_manifest", "不支持的备份包格式版本"));
    }
    if manifest.schema_version > CURRENT_SCHEMA_VERSION {
        return Err(backup_err(409, "newer_version", "数据包来自更新的版本，请先升级应用"));
    }
    if db_sha != manifest.database_sha256.to_ascii_lowercase() {
        return Err(backup_err(400, "checksum_mismatch", "database.json SHA-256 校验失败"));
    }

    if media_info.len() != manifest.media_checksums.len() {
        return Err(backup_err(400, "checksum_mismatch", "备份包媒体文件数量与清单不一致"));
    }
    let mut norm_checksums = HashMap::new();
    for (k, v) in &manifest.media_checksums {
        let norm_k = validate_archive_entry_path(k)?;
        if !norm_k.starts_with("media/") {
            return Err(backup_err(400, "unexpected_entry", "manifest.json 包含非法媒体条目路径"));
        }
        if norm_checksums.insert(norm_k, v.to_ascii_lowercase()).is_some() {
            return Err(backup_err(400, "duplicate_entry", "manifest.json 包含大小写冲突的重复媒体条目"));
        }
    }
    for (entry_path, (_, actual_sha, _)) in &media_info {
        let Some(expected_sha) = norm_checksums.get(entry_path) else {
            return Err(backup_err(400, "checksum_mismatch", "备份包包含未在清单登记的媒体文件"));
        };
        if actual_sha != expected_sha {
            return Err(backup_err(400, "checksum_mismatch", "媒体文件 SHA-256 校验失败"));
        }
    }

    let dump_json: JsonValue = serde_json::from_slice(&db_raw)
        .map_err(|_| backup_err(400, "invalid_database", "database.json 不是合法 JSON"))?;
    let dump_format = dump_json
        .get("formatVersion")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    if dump_format != BACKUP_FORMAT_VERSION as u64 {
        return Err(backup_err(400, "invalid_database", "database.json 格式版本不受支持"));
    }
    let dump_schema = dump_json.get("schemaVersion").and_then(|v| v.as_u64()).unwrap_or(0);
    if dump_schema > CURRENT_SCHEMA_VERSION as u64 {
        return Err(backup_err(409, "newer_version", "数据包来自更新的版本，请先升级应用"));
    }
    if dump_schema != manifest.schema_version as u64 {
        return Err(backup_err(400, "invalid_manifest", "manifest.json 与 database.json 版本不一致"));
    }
    let Some(tables_obj) = dump_json.get("tables").and_then(|v| v.as_object()) else {
        return Err(backup_err(400, "invalid_database", "database.json 缺少 tables 对象"));
    };
    for (table, _) in BACKUP_TABLES_IN_ORDER {
        if !tables_obj.get(*table).map(|v| v.is_array()).unwrap_or(false) {
            return Err(backup_err(400, "invalid_database", "database.json 数据表结构不完整"));
        }
    }
    if let Some(app_settings_rows) = tables_obj.get("app_settings").and_then(|v| v.as_array()) {
        for row in app_settings_rows {
            let Some(key) = row.get("key").and_then(|v| v.as_str()) else {
                return Err(backup_err(400, "invalid_schema", "app_settings 包含缺少 key 的非法记录"));
            };
            if !APP_SETTINGS_ALLOWLIST.contains(&key) {
                return Err(backup_err(400, "invalid_schema", "app_settings 包含未允许的配置项"));
            }
        }
    }

    let mut warnings = Vec::new();
    let media_rows = tables_obj
        .get("media_assets")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    if !manifest.include_media_assets && !media_rows.is_empty() {
        warnings.push(format!(
            "此备份包未包含图片/视频帧文件（共 {} 条媒体记录仅保留元信息）。",
            media_rows.len()
        ));
    } else {
        let mut missing = 0usize;
        for row in &media_rows {
            let fp = row.get("file_path").and_then(|v| v.as_str()).unwrap_or("");
            let found = extract_safe_media_basename(fp)
                .map(|b| media_info.contains_key(&format!("media/{b}")))
                .unwrap_or(false);
            if !found {
                missing += 1;
            }
        }
        if missing > 0 {
            warnings.push(format!("有 {missing} 条媒体记录在备份包中缺少对应图片文件。"));
        }
    }

    Ok((manifest, dump_json, media_info, warnings))
}

#[tauri::command]
pub async fn mobile_backup_export_to_temp(
    state: State<'_, MobileState>,
    include_media: bool,
    password: Option<String>,
) -> Result<ExportTempResult, String> {
    let _guard = state.try_acquire_maintenance_lock()?;
    let app_data_dir = state.app_data_dir.clone();
    let uploads_dir = app_data_dir.join("uploads");
    let export_dir = export_temp_dir(&app_data_dir);
    fs::create_dir_all(&export_dir)
        .map_err(|e| backup_err(500, "invalid_archive", &format!("创建导出临时目录失败：{e}")))?;

    let trimmed_pwd = password.filter(|p| !p.is_empty());
    if let Some(ref p) = trimmed_pwd {
        validate_password_for_encrypt(p)?;
    }

    let (exported_at, date_part) = now_iso_utc();
    let temp_id = new_temp_id();
    let zip_path = export_dir.join(format!("{temp_id}.zip"));
    let final_path = export_dir.join(format!("{temp_id}.newmeet"));

    // Snapshot all 13 tables in a single read transaction via SqliteActor
    let tables_val = state.sqlite.with_connection(|conn| {
        let mut tables = JsonMap::new();
        for (table, cols) in BACKUP_TABLES_IN_ORDER {
            let col_list = cols.join(", ");
            let sql = if *table == "app_settings" {
                format!(
                    "SELECT {col_list} FROM app_settings WHERE key IN ('social_media_analysis', 'ui_preferences')"
                )
            } else {
                format!("SELECT {col_list} FROM {table}")
            };
            let mut stmt = conn
                .prepare(&sql)
                .map_err(|e| format!("Export prepare failed ({table}): {e}"))?;
            let col_names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
            let mut rows_out = Vec::new();
            let mut rows = stmt
                .query([])
                .map_err(|e| format!("Export query failed ({table}): {e}"))?;
            while let Some(row) = rows
                .next()
                .map_err(|e| format!("Export row read failed ({table}): {e}"))?
            {
                let mut map = JsonMap::with_capacity(col_names.len());
                for (i, name) in col_names.iter().enumerate() {
                    let val = row.get_ref(i).map_err(|e| format!("Column decode failed: {e}"))?;
                    map.insert(name.clone(), sql_value_ref_to_json_pub(val));
                }
                rows_out.push(JsonValue::Object(map));
            }
            tables.insert((*table).to_string(), JsonValue::Array(rows_out));
        }
        Ok(JsonValue::Object(tables))
    })?;

    let mut tables_map = tables_val
        .as_object()
        .cloned()
        .unwrap_or_default();

    // Stream ZIP to disk
    let mut media_checksums = HashMap::new();
    let mut packed_entries = HashSet::new();
    let mut media_to_pack: Vec<(String, PathBuf)> = Vec::new();
    let mut total_media_bytes: u64 = 0;
    let mut skipped_media_count: u64 = 0;

    if include_media {
        if let Some(JsonValue::Array(media_rows)) = tables_map.get_mut("media_assets") {
            let uploads_canon = fs::canonicalize(&uploads_dir).ok();
            for row in media_rows.iter_mut() {
                let raw_fp = row
                    .get("file_path")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let Some(base) = extract_safe_media_basename(&raw_fp) else {
                    skipped_media_count += 1;
                    continue;
                };
                let candidate = uploads_dir.join(&base);
                let Ok(canon) = fs::canonicalize(&candidate) else {
                    skipped_media_count += 1;
                    continue;
                };
                if let Some(ref uc) = uploads_canon {
                    if !canon.starts_with(uc) {
                        skipped_media_count += 1;
                        continue;
                    }
                }
                let mut f = match File::open(&canon) {
                    Ok(file) => file,
                    Err(_) => {
                        skipped_media_count += 1;
                        continue;
                    }
                };
                let mut head = [0u8; 16];
                let hn = f.read(&mut head).unwrap_or(0);
                let Some((_, detected_ext)) = detect_safe_raster_magic(&head[..hn]) else {
                    skipped_media_count += 1;
                    continue;
                };
                let Ok(digest) = sha256_file(&canon) else {
                    skipped_media_count += 1;
                    continue;
                };
                let entry_path = format!("media/{}.{detected_ext}", &digest[..16]);
                if packed_entries.insert(entry_path.clone()) {
                    let fsize = fs::metadata(&canon).map(|m| m.len()).unwrap_or(0);
                    total_media_bytes = total_media_bytes.saturating_add(fsize);
                    media_checksums.insert(entry_path.clone(), digest);
                    media_to_pack.push((entry_path.clone(), canon));
                }
                if let Some(obj) = row.as_object_mut() {
                    obj.insert("file_path".to_string(), JsonValue::String(entry_path));
                }
            }
        }
    }

    let counts = compute_counts_from_tables(&tables_map);
    let dump = serde_json::json!({
        "formatVersion": BACKUP_FORMAT_VERSION,
        "schemaVersion": CURRENT_SCHEMA_VERSION,
        "tables": tables_map,
    });
    let db_bytes = serde_json::to_vec(&dump)
        .map_err(|e| backup_err(500, "invalid_archive", &format!("序列化数据库失败：{e}")))?;
    let mut db_hasher = Sha256::new();
    db_hasher.update(&db_bytes);
    let database_sha256 = hex::encode(db_hasher.finalize());

    let manifest = BackupManifest {
        format_version: BACKUP_FORMAT_VERSION,
        schema_version: CURRENT_SCHEMA_VERSION,
        app_version: BACKUP_APP_VERSION.to_string(),
        source_platform: if cfg!(target_os = "ios") {
            "ios".to_string()
        } else {
            "android".to_string()
        },
        exported_at: exported_at.clone(),
        include_media_assets: include_media,
        counts,
        total_media_bytes,
        media_count: media_to_pack.len() as u64,
        database_sha256,
        media_checksums,
    };
    let manifest_bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|e| backup_err(500, "invalid_archive", &format!("序列化清单失败：{e}")))?;

    let target_zip = if trimmed_pwd.is_some() {
        &zip_path
    } else {
        &final_path
    };

    {
        let out_file = File::create(target_zip)
            .map_err(|e| backup_err(500, "invalid_archive", &format!("创建 ZIP 文件失败：{e}")))?;
        let mut zip = ZipWriter::new(out_file);
        let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        zip.start_file("manifest.json", deflated)
            .map_err(|e| backup_err(500, "invalid_archive", &format!("写入清单失败：{e}")))?;
        zip.write_all(&manifest_bytes)
            .map_err(|e| backup_err(500, "invalid_archive", &format!("写入清单失败：{e}")))?;

        zip.start_file("database.json", deflated)
            .map_err(|e| backup_err(500, "invalid_archive", &format!("写入数据失败：{e}")))?;
        zip.write_all(&db_bytes)
            .map_err(|e| backup_err(500, "invalid_archive", &format!("写入数据失败：{e}")))?;

        let mut copy_buf = vec![0u8; 64 * 1024];
        for (entry_path, src_path) in &media_to_pack {
            let mut src = match File::open(src_path) {
                Ok(f) => f,
                Err(_) => continue,
            };
            zip.start_file(entry_path, stored)
                .map_err(|e| backup_err(500, "invalid_archive", &format!("写入媒体条目失败：{e}")))?;
            loop {
                let n = src
                    .read(&mut copy_buf)
                    .map_err(|e| backup_err(500, "invalid_archive", &format!("读取媒体失败：{e}")))?;
                if n == 0 {
                    break;
                }
                zip.write_all(&copy_buf[..n])
                    .map_err(|e| backup_err(500, "invalid_archive", &format!("写入媒体失败：{e}")))?;
            }
        }
        zip.finish()
            .map_err(|e| backup_err(500, "invalid_archive", &format!("完成 ZIP 封装失败：{e}")))?;
    }

    let encrypted = if let Some(ref pwd) = trimmed_pwd {
        let res = encrypt_zip_file_to_nme1(&zip_path, &final_path, pwd);
        let _ = fs::remove_file(&zip_path);
        res?;
        true
    } else {
        false
    };

    let byte_size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
    let filename = format!("newmeet-backup-{date_part}.newmeet");

    Ok(ExportTempResult {
        temp_file_id: temp_id,
        source_path: final_path.to_string_lossy().to_string(),
        filename,
        byte_size,
        exported_at,
        encrypted,
        skipped_media_count,
        manifest,
    })
}

#[tauri::command]
pub async fn mobile_backup_prepare_import_temp(
    state: State<'_, MobileState>,
) -> Result<PrepareImportTempResult, String> {
    let import_dir = import_temp_dir(&state.app_data_dir);
    fs::create_dir_all(&import_dir)
        .map_err(|e| backup_err(500, "invalid_archive", &format!("创建导入临时目录失败：{e}")))?;
    let temp_id = new_temp_id();
    let dest_path = import_dir.join(format!("{temp_id}.newmeet"));
    Ok(PrepareImportTempResult {
        temp_file_id: temp_id,
        dest_path: dest_path.to_string_lossy().to_string(),
        max_bytes: MAX_ARCHIVE_BYTES,
    })
}

#[tauri::command]
pub async fn mobile_backup_inspect_file(
    state: State<'_, MobileState>,
    temp_file_id: String,
    password: Option<String>,
) -> Result<BackupInspectResult, String> {
    if !is_safe_temp_id(&temp_file_id) {
        return Err(backup_err(400, "invalid_archive", "无效的临时文件标识"));
    }
    let import_dir = import_temp_dir(&state.app_data_dir);
    let src_path = import_dir.join(format!("{temp_file_id}.newmeet"));
    if !src_path.is_file() {
        return Err(backup_err(400, "invalid_archive", "导入临时文件不存在或已过期"));
    }

    let encrypted = file_starts_with_nme1(&src_path)?;
    let dec_zip_path = import_dir.join(format!("{temp_file_id}.dec.zip"));
    let zip_to_read = if encrypted {
        if let Err(e) = decrypt_nme1_file_to_zip(&src_path, &dec_zip_path, password.as_deref()) {
            let _ = fs::remove_file(&dec_zip_path);
            return Err(e);
        }
        &dec_zip_path
    } else {
        &src_path
    };

    let verify_res = verify_zip_archive(zip_to_read);
    if encrypted {
        let _ = fs::remove_file(&dec_zip_path);
    }
    let (manifest, _dump, _media_info, warnings) = verify_res?;

    let existing_val = state.sqlite.with_connection(|conn| {
        let counts = read_existing_counts(conn);
        serde_json::to_value(counts).map_err(|e| format!("Serialize counts failed: {e}"))
    })?;
    let existing_counts: Option<HashMap<String, u64>> =
        serde_json::from_value(existing_val).ok();

    Ok(BackupInspectResult {
        valid: true,
        encrypted,
        manifest,
        warnings,
        existing_counts,
    })
}

#[tauri::command]
pub async fn mobile_backup_import_file(
    state: State<'_, MobileState>,
    temp_file_id: String,
    password: Option<String>,
) -> Result<BackupImportResult, String> {
    let _guard = state.try_acquire_maintenance_lock()?;
    if !is_safe_temp_id(&temp_file_id) {
        return Err(backup_err(400, "invalid_archive", "无效的临时文件标识"));
    }
    let app_data_dir = state.app_data_dir.clone();
    let import_dir = import_temp_dir(&app_data_dir);
    let uploads_dir = app_data_dir.join("uploads");
    let backups_dir = app_data_dir.join("backups");
    let src_path = import_dir.join(format!("{temp_file_id}.newmeet"));
    let dec_zip_path = import_dir.join(format!("{temp_file_id}.dec.zip"));

    if !src_path.is_file() {
        return Err(backup_err(400, "invalid_archive", "导入临时文件不存在或已过期"));
    }

    let result = (|| -> Result<BackupImportResult, String> {
        let encrypted = file_starts_with_nme1(&src_path)?;
        let zip_to_read = if encrypted {
            decrypt_nme1_file_to_zip(&src_path, &dec_zip_path, password.as_deref())?;
            &dec_zip_path
        } else {
            &src_path
        };

        // 1. Pre-validate archive
        let (manifest, dump_json, media_info, warnings) = verify_zip_archive(zip_to_read)?;

        // 2. Stream-extract media files directly into uploads/ (content-addressed, atomic)
        fs::create_dir_all(&uploads_dir)
            .map_err(|e| backup_err(500, "invalid_archive", &format!("创建媒体目录失败：{e}")))?;
        let mut restored_by_entry: HashMap<String, String> = HashMap::new();
        let mut restored_by_base: HashMap<String, String> = HashMap::new();
        let mut restored_media_count: u64 = 0;

        {
            let zip_file = File::open(zip_to_read)
                .map_err(|_| backup_err(400, "invalid_archive", "无法打开待解压备份包"))?;
            let mut archive = ZipArchive::new(zip_file)
                .map_err(|_| backup_err(400, "invalid_archive", "备份包结构损坏"))?;
            let mut buf = vec![0u8; 64 * 1024];

            for (entry_path, (raw_name, sha256, detected_ext)) in &media_info {
                let mut entry = archive
                    .by_name(raw_name)
                    .map_err(|_| backup_err(400, "invalid_archive", "无法读取媒体条目"))?;
                let file_name = format!("{}.{detected_ext}", &sha256[..16]);
                let rel_path = format!("uploads/{file_name}");
                let target_path = uploads_dir.join(&file_name);

                if !target_path.exists() {
                    let mut rand_bytes = [0u8; 8];
                    OsRng.fill_bytes(&mut rand_bytes);
                    let tmp_path = uploads_dir.join(format!(
                        ".{file_name}.{}.tmp",
                        hex::encode(rand_bytes)
                    ));
                    let copy_res = (|| -> Result<(), std::io::Error> {
                        let mut out = File::create(&tmp_path)?;
                        loop {
                            let n = entry.read(&mut buf)?;
                            if n == 0 {
                                break;
                            }
                            out.write_all(&buf[..n])?;
                        }
                        out.sync_all()?;
                        Ok(())
                    })();
                    if let Err(e) = copy_res {
                        let _ = fs::remove_file(&tmp_path);
                        return Err(backup_err(500, "invalid_archive", &format!("解压媒体失败：{e}")));
                    }
                    if let Err(e) = fs::rename(&tmp_path, &target_path) {
                        let _ = fs::remove_file(&tmp_path);
                        if !target_path.exists() {
                            return Err(backup_err(500, "invalid_archive", &format!("提交媒体文件失败：{e}")));
                        }
                    }
                }

                restored_by_entry.insert(entry_path.clone(), rel_path.clone());
                if let Some(base) = entry_path.strip_prefix("media/") {
                    restored_by_base.insert(base.to_ascii_lowercase(), rel_path);
                }
                restored_media_count += 1;
            }
        }

        // 3. Rewrite media_assets paths
        let mut tables_map = dump_json
            .get("tables")
            .and_then(|v| v.as_object())
            .cloned()
            .unwrap_or_default();
        let mut missing_media_count: u64 = 0;
        if let Some(JsonValue::Array(media_rows)) = tables_map.get_mut("media_assets") {
            for row in media_rows.iter_mut() {
                let raw_fp = row
                    .get("file_path")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let base = extract_safe_media_basename(&raw_fp);
                let mapped = restored_by_entry
                    .get(&raw_fp)
                    .or_else(|| base.as_ref().and_then(|b| restored_by_base.get(b)))
                    .cloned();
                let new_fp = match mapped {
                    Some(p) => p,
                    None => {
                        missing_media_count += 1;
                        base.map(|b| format!("uploads/{b}")).unwrap_or_default()
                    }
                };
                if let Some(obj) = row.as_object_mut() {
                    obj.insert("file_path".to_string(), JsonValue::String(new_fp));
                }
            }
        }

        let counts = compute_counts_from_tables(&tables_map);
        let tables_for_db = tables_map.clone();

        // 4. VACUUM INTO pre-restore backup + atomic single-transaction restore + FTS5 rebuild + FK check
        let db_res = state.sqlite.with_connection(move |conn| {
            let safety_path = create_pre_restore_backup_for_conn(conn, &backups_dir)?;

            conn.execute_batch("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys = ON;")
                .map_err(|e| format!("BEGIN restore transaction failed: {e}"))?;

            let tx_res = (|| -> Result<(), String> {
                for (table, _) in BACKUP_TABLES_IN_ORDER.iter().rev() {
                    if *table == "app_settings" {
                        let placeholders = APP_SETTINGS_ALLOWLIST
                            .iter()
                            .map(|_| "?")
                            .collect::<Vec<_>>()
                            .join(", ");
                        let params: Vec<SqlValue> = APP_SETTINGS_ALLOWLIST
                            .iter()
                            .map(|k| SqlValue::Text((*k).to_string()))
                            .collect();
                        conn.execute(
                            &format!("DELETE FROM app_settings WHERE key IN ({placeholders})"),
                            params_from_iter(params),
                        )
                        .map_err(|e| format!("Clear app_settings failed: {e}"))?;
                    } else {
                        conn.execute(&format!("DELETE FROM {table}"), [])
                            .map_err(|e| format!("Clear {table} failed: {e}"))?;
                        if *table == "memory_facts" {
                            conn.execute_batch("DELETE FROM memory_facts_fts;")
                                .map_err(|e| format!("Clear FTS failed: {e}"))?;
                        }
                    }
                }

                for (table, cols) in BACKUP_TABLES_IN_ORDER {
                    let Some(JsonValue::Array(rows)) = tables_for_db.get(*table) else {
                        continue;
                    };
                    if rows.is_empty() {
                        continue;
                    }
                    let col_list = cols.join(", ");
                    let placeholders = cols.iter().map(|_| "?").collect::<Vec<_>>().join(", ");
                    let sql = format!("INSERT INTO {table} ({col_list}) VALUES ({placeholders})");
                    let mut stmt = conn
                        .prepare(&sql)
                        .map_err(|e| format!("Prepare insert {table} failed: {e}"))?;
                    for row in rows {
                        if *table == "app_settings" {
                            let Some(key) = row.get("key").and_then(|v| v.as_str()) else {
                                return Err(backup_err(
                                    400,
                                    "invalid_schema",
                                    "app_settings 包含缺少 key 的非法记录",
                                ));
                            };
                            if !APP_SETTINGS_ALLOWLIST.contains(&key) {
                                return Err(backup_err(
                                    400,
                                    "invalid_schema",
                                    "app_settings 包含未允许的配置项",
                                ));
                            }
                        }
                        let mut params = Vec::with_capacity(cols.len());
                        for col in *cols {
                            let val = row.get(*col).unwrap_or(&JsonValue::Null);
                            params.push(json_to_sql_value_pub(val)?);
                        }
                        stmt.execute(params_from_iter(params))
                            .map_err(|e| format!("Insert {table} failed: {e}"))?;
                    }
                }

                let existing_self: i64 = conn
                    .query_row("SELECT COUNT(*) FROM self_profiles", [], |row| row.get(0))
                    .unwrap_or(0);
                if existing_self == 0 {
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
                    .map_err(|e| format!("Seed self_profiles failed: {e}"))?;
                }

                conn.execute_batch("INSERT INTO memory_facts_fts(memory_facts_fts) VALUES('rebuild');")
                    .map_err(|e| format!("Rebuild FTS5 failed: {e}"))?;

                let fk_count: i64 = conn
                    .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
                        row.get(0)
                    })
                    .unwrap_or(0);
                if fk_count > 0 {
                    return Err(backup_err(
                        400,
                        "fk_violation",
                        "数据包存在无效的外键引用关系，已自动回滚",
                    ));
                }

                Ok(())
            })();

            if let Err(err) = tx_res {
                let _ = conn.execute_batch("ROLLBACK;");
                return Err(err);
            }

            conn.execute_batch("COMMIT;").map_err(|e| {
                let _ = conn.execute_batch("ROLLBACK;");
                format!("COMMIT restore transaction failed: {e}")
            })?;

            Ok(JsonValue::String(safety_path.unwrap_or_default()))
        })?;

        let safety_backup_path = db_res
            .as_str()
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
        let (imported_at, _) = now_iso_utc();

        Ok(BackupImportResult {
            ok: true,
            imported_at,
            mode: "replace".to_string(),
            manifest,
            counts,
            restored_media_count,
            missing_media_count,
            safety_backup_path,
            warnings,
        })
    })();

    let _ = fs::remove_file(&dec_zip_path);
    if result.is_ok() {
        let _ = fs::remove_file(&src_path);
    }
    result
}

#[tauri::command]
pub async fn mobile_backup_cleanup_temp(
    state: State<'_, MobileState>,
    temp_file_id: Option<String>,
) -> Result<OkResult, String> {
    if let Some(id) = temp_file_id {
        if is_safe_temp_id(&id) {
            let exp_dir = export_temp_dir(&state.app_data_dir);
            let imp_dir = import_temp_dir(&state.app_data_dir);
            let _ = fs::remove_file(exp_dir.join(format!("{id}.zip")));
            let _ = fs::remove_file(exp_dir.join(format!("{id}.newmeet")));
            let _ = fs::remove_file(imp_dir.join(format!("{id}.newmeet")));
            let _ = fs::remove_file(imp_dir.join(format!("{id}.dec.zip")));
        }
    } else {
        cleanup_stale_backup_temps(&state.app_data_dir);
    }
    Ok(OkResult { ok: true })
}
