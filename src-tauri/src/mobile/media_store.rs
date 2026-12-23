use crate::mobile::MobileState;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Component, Path, PathBuf};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSaveResult {
    pub file_path: String,
    pub sha256: String,
    pub byte_size: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageStats {
    pub used_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearAllMediaResult {
    pub deleted_files: usize,
}

pub struct MediaStore {
    app_data_dir: PathBuf,
    uploads_dir: PathBuf,
    uploads_dir_canon: PathBuf,
}

impl MediaStore {
    pub fn new(app_data_dir: PathBuf) -> Result<Self, String> {
        let uploads_dir = app_data_dir.join("uploads");
        std::fs::create_dir_all(&uploads_dir)
            .map_err(|e| format!("Failed to create uploads directory: {e}"))?;
        let uploads_dir_canon = std::fs::canonicalize(&uploads_dir)
            .map_err(|e| format!("Failed to canonicalize uploads directory: {e}"))?;
        Ok(Self {
            app_data_dir,
            uploads_dir,
            uploads_dir_canon,
        })
    }

    fn normalize_allowed_ext(raw_ext: &str) -> Result<&'static str, String> {
        let cleaned = raw_ext
            .trim()
            .trim_start_matches('.')
            .to_ascii_lowercase();
        match cleaned.as_str() {
            "jpg" | "jpeg" => Ok("jpg"),
            "png" => Ok("png"),
            "webp" => Ok("webp"),
            "gif" => Ok("gif"),
            _ => Err(format!("Unsupported media file extension: {cleaned}")),
        }
    }

    fn ext_to_mime(ext: &str) -> Option<&'static str> {
        match ext.to_ascii_lowercase().as_str() {
            "jpg" | "jpeg" => Some("image/jpeg"),
            "png" => Some("image/png"),
            "webp" => Some("image/webp"),
            "gif" => Some("image/gif"),
            _ => None,
        }
    }

    fn resolve_contained_file(&self, raw_file_path: &str) -> Result<PathBuf, String> {
        if raw_file_path.contains('\0') {
            return Err("Invalid media file path".to_string());
        }
        let normalized = raw_file_path.trim().replace('\\', "/");
        if normalized.is_empty() || normalized.starts_with('/') {
            return Err("Media path must be relative".to_string());
        }

        // Accept either "uploads/<file>" or bare "<file>"
        let rel = normalized.strip_prefix("uploads/").unwrap_or(&normalized);
        let rel_path = Path::new(rel);

        for comp in rel_path.components() {
            match comp {
                Component::Normal(_) => {}
                _ => return Err("Media path traversal rejected".to_string()),
            }
        }

        let ext = rel_path
            .extension()
            .and_then(|s| s.to_str())
            .ok_or_else(|| "Media file missing extension".to_string())?;
        if Self::ext_to_mime(ext).is_none() {
            return Err("Media file extension not in raster allowlist".to_string());
        }

        let candidate = self.uploads_dir.join(rel_path);
        let canon = std::fs::canonicalize(&candidate)
            .map_err(|_| "Media file not found".to_string())?;
        if !canon.starts_with(&self.uploads_dir_canon) {
            return Err("Media path escapes uploads root".to_string());
        }
        Ok(canon)
    }

    pub fn save_base64(&self, data_base64: &str, ext: &str) -> Result<MediaSaveResult, String> {
        let safe_ext = Self::normalize_allowed_ext(ext)?;
        let cleaned_b64: String = data_base64.chars().filter(|c| !c.is_whitespace()).collect();
        let bytes = BASE64
            .decode(cleaned_b64)
            .map_err(|e| format!("Invalid base64 image data: {e}"))?;

        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let digest = hex::encode(hasher.finalize());
        let file_name = format!("{}.{}", &digest[..16], safe_ext);
        let rel_path = format!("uploads/{file_name}");
        let target_path = self.uploads_dir.join(&file_name);

        if !target_path.exists() {
            use rand::rngs::OsRng;
            use rand::RngCore;
            let mut rand_bytes = [0u8; 8];
            OsRng.fill_bytes(&mut rand_bytes);
            let tmp_path = self
                .uploads_dir
                .join(format!(".{file_name}.{}.tmp", hex::encode(rand_bytes)));
            if let Err(e) = std::fs::write(&tmp_path, &bytes) {
                let _ = std::fs::remove_file(&tmp_path);
                return Err(format!("Failed to write media temp file: {e}"));
            }
            if let Err(e) = std::fs::rename(&tmp_path, &target_path) {
                let _ = std::fs::remove_file(&tmp_path);
                if !target_path.exists() {
                    return Err(format!("Failed to commit media file: {e}"));
                }
            }
        }

        Ok(MediaSaveResult {
            file_path: rel_path,
            sha256: digest,
            byte_size: bytes.len(),
        })
    }

    pub fn read_bytes(&self, file_path: &str) -> Result<(Vec<u8>, &'static str), String> {
        let safe = self.resolve_contained_file(file_path)?;
        let ext = safe
            .extension()
            .and_then(|s| s.to_str())
            .ok_or_else(|| "Missing extension".to_string())?;
        let mime = Self::ext_to_mime(ext)
            .ok_or_else(|| "Unsupported media file type".to_string())?;
        let bytes = std::fs::read(&safe).map_err(|e| format!("Failed to read media file: {e}"))?;
        Ok((bytes, mime))
    }

    pub fn delete(&self, file_path: &str) -> Result<(), String> {
        if let Ok(safe) = self.resolve_contained_file(file_path) {
            let _ = std::fs::remove_file(safe);
        }
        Ok(())
    }

    pub fn clear_all(&self) -> ClearAllMediaResult {
        let mut deleted_files: usize = 0;
        let targets = [
            self.uploads_dir.clone(),
            self.app_data_dir.join("backups"),
            self.app_data_dir.join("tmp"),
        ];
        for dir in targets {
            deleted_files = deleted_files.saturating_add(clear_dir_contents(&dir));
        }
        ClearAllMediaResult { deleted_files }
    }

    pub fn storage_stats(&self) -> StorageStats {
        let mut used: u64 = 0;

        // Sum social-crm.db* files at app_data_dir root
        if let Ok(entries) = std::fs::read_dir(&self.app_data_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with("social-crm.db") {
                    if let Ok(meta) = entry.metadata() {
                        if meta.is_file() {
                            used = used.saturating_add(meta.len());
                        }
                    }
                }
            }
        }

        used = used.saturating_add(dir_size_bytes(&self.uploads_dir));
        used = used.saturating_add(dir_size_bytes(&self.app_data_dir.join("backups")));
        StorageStats { used_bytes: used }
    }
}

fn dir_size_bytes(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            } else if meta.is_dir() {
                total = total.saturating_add(dir_size_bytes(&path));
            }
        }
    }
    total
}

fn is_safe_asset_id(id: &str) -> bool {
    let len = id.len();
    if len == 0 || len > 80 {
        return false;
    }
    id.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn empty_response(status: StatusCode, body: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(body.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

pub fn handle_nmmedia_request(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let raw_path = request.uri().path().trim_matches('/');
    if !is_safe_asset_id(raw_path) {
        return empty_response(StatusCode::BAD_REQUEST, "Invalid media asset id");
    }

    let Some(state) = app.try_state::<MobileState>() else {
        return empty_response(StatusCode::INTERNAL_SERVER_ERROR, "Mobile state unavailable");
    };

    let file_path = match state.sqlite.get_media_file_path(raw_path) {
        Ok(Some(p)) => p,
        Ok(None) => return empty_response(StatusCode::NOT_FOUND, "Media asset not found"),
        Err(_) => return empty_response(StatusCode::INTERNAL_SERVER_ERROR, "Media lookup failed"),
    };

    match state.media.read_bytes(&file_path) {
        Ok((bytes, mime)) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CACHE_CONTROL, "private, max-age=3600")
            .body(bytes)
            .unwrap_or_else(|_| empty_response(StatusCode::INTERNAL_SERVER_ERROR, "Response error")),
        Err(_) => empty_response(StatusCode::NOT_FOUND, "Media file not found"),
    }
}

#[tauri::command]
pub async fn mobile_media_save(
    state: State<'_, MobileState>,
    data_base64: String,
    #[allow(unused_variables)] mime_type: String,
    ext: String,
) -> Result<MediaSaveResult, String> {
    state.media.save_base64(&data_base64, &ext)
}

#[tauri::command]
pub async fn mobile_media_read_base64(
    state: State<'_, MobileState>,
    file_path: String,
) -> Result<String, String> {
    let (bytes, _) = state.media.read_bytes(&file_path)?;
    Ok(BASE64.encode(bytes))
}

#[tauri::command]
pub async fn mobile_media_delete(
    state: State<'_, MobileState>,
    file_path: String,
) -> Result<(), String> {
    state.media.delete(&file_path)
}

fn clear_dir_contents(dir: &Path) -> usize {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut deleted: usize = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if let Ok(meta) = entry.metadata() {
            if meta.is_dir() {
                deleted = deleted.saturating_add(clear_dir_contents(&path));
                let _ = std::fs::remove_dir(&path);
            } else if std::fs::remove_file(&path).is_ok() {
                deleted = deleted.saturating_add(1);
            }
        }
    }
    deleted
}

#[tauri::command]
pub async fn mobile_media_clear_all(
    state: State<'_, MobileState>,
) -> Result<ClearAllMediaResult, String> {
    let _guard = state.try_acquire_maintenance_lock()?;
    Ok(state.media.clear_all())
}

#[tauri::command]
pub async fn mobile_storage_stats(state: State<'_, MobileState>) -> Result<StorageStats, String> {
    Ok(state.media.storage_stats())
}
