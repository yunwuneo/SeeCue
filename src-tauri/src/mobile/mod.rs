pub mod ai_proxy;
pub mod backup_engine;
pub mod config_store;
pub mod media_store;
pub mod schema_sql;
pub mod sqlite_actor;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

pub struct MaintenanceLockGuard<'a> {
    lock: &'a AtomicBool,
}

impl Drop for MaintenanceLockGuard<'_> {
    fn drop(&mut self) {
        self.lock.store(false, Ordering::Release);
    }
}

pub struct MobileState {
    #[allow(dead_code)]
    pub app_data_dir: PathBuf,
    pub sqlite: sqlite_actor::SqliteActor,
    pub media: media_store::MediaStore,
    pub config: config_store::ConfigStore,
    pub ai_proxy: ai_proxy::AiProxyState,
    pub maintenance_lock: AtomicBool,
}

impl MobileState {
    pub fn try_acquire_maintenance_lock(&self) -> Result<MaintenanceLockGuard<'_>, String> {
        self.maintenance_lock
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map(|_| MaintenanceLockGuard {
                lock: &self.maintenance_lock,
            })
            .map_err(|_| {
                "BACKUP_ERROR:409:backup_busy:正在执行备份导出、恢复或数据清空任务，请稍候再试。"
                    .to_string()
            })
    }
}

fn is_allowed_mobile_navigation(url: &Url) -> bool {
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let scheme = url.scheme();
    let host = url.host_str().unwrap_or_default();

    if scheme == "tauri" && host.eq_ignore_ascii_case("localhost") && url.port().is_none() {
        return true;
    }
    if (scheme == "http" || scheme == "https")
        && host.eq_ignore_ascii_case("tauri.localhost")
        && url.port().is_none()
    {
        return true;
    }
    if cfg!(debug_assertions)
        && scheme == "http"
        && (host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1")
        && url.port() == Some(1420)
    {
        return true;
    }
    false
}

pub fn configure_builder(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .plugin(tauri_plugin_social_collector::init())
        .register_uri_scheme_protocol("nmmedia", |ctx, request| {
            media_store::handle_nmmedia_request(ctx.app_handle(), &request)
        })
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&app_data_dir)?;
            backup_engine::cleanup_stale_backup_temps(&app_data_dir);

            let sqlite = sqlite_actor::SqliteActor::open(app_data_dir.clone())
                .map_err(|e| format!("Failed to initialize mobile SQLite engine: {e}"))?;
            let media = media_store::MediaStore::new(app_data_dir.clone())
                .map_err(|e| format!("Failed to initialize mobile media store: {e}"))?;
            let config = config_store::ConfigStore::load(app_data_dir.clone())
                .map_err(|e| format!("Failed to initialize mobile config store: {e}"))?;
            let ai_proxy = ai_proxy::AiProxyState::default();

            app.manage(MobileState {
                app_data_dir,
                sqlite,
                media,
                config,
                ai_proxy,
                maintenance_lock: AtomicBool::new(false),
            });

            let nav_handle = app.handle().clone();
            let _window = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title("NewMeet")
            .on_navigation(move |url| {
                let allowed = is_allowed_mobile_navigation(url);
                if !allowed && (url.scheme() == "http" || url.scheme() == "https") {
                    let _ = nav_handle.opener().open_url(url.as_str(), None::<&str>);
                }
                allowed
            })
            .build()?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            sqlite_actor::mobile_db_get,
            sqlite_actor::mobile_db_all,
            sqlite_actor::mobile_db_run,
            sqlite_actor::mobile_db_exec,
            sqlite_actor::mobile_db_batch,
            sqlite_actor::mobile_db_tx_begin,
            sqlite_actor::mobile_db_tx_commit,
            sqlite_actor::mobile_db_tx_rollback,
            sqlite_actor::mobile_db_pre_restore_backup,
            media_store::mobile_media_save,
            media_store::mobile_media_read_base64,
            media_store::mobile_media_delete,
            media_store::mobile_media_clear_all,
            media_store::mobile_storage_stats,
            config_store::mobile_config_get_public,
            config_store::mobile_config_update,
            config_store::mobile_config_get_ai_status,
            config_store::mobile_config_reset,
            backup_engine::mobile_backup_export_to_temp,
            backup_engine::mobile_backup_prepare_import_temp,
            backup_engine::mobile_backup_inspect_file,
            backup_engine::mobile_backup_import_file,
            backup_engine::mobile_backup_cleanup_temp,
            ai_proxy::mobile_ai_proxy_request,
            ai_proxy::mobile_ai_proxy_cancel,
            ai_proxy::mobile_ai_test_connection,
        ])
}
