pub mod ai_proxy;
pub mod config_store;
pub mod media_store;
pub mod schema_sql;
pub mod sqlite_actor;

use std::path::PathBuf;
use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

pub struct MobileState {
    #[allow(dead_code)]
    pub app_data_dir: PathBuf,
    pub sqlite: sqlite_actor::SqliteActor,
    pub media: media_store::MediaStore,
    pub config: config_store::ConfigStore,
    pub ai_proxy: ai_proxy::AiProxyState,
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

#[cfg(target_os = "ios")]
const MOBILE_OS_INIT_SCRIPT: &str = r#"(function(){window.__NEWMEET_MOBILE_OS__="ios";if(document.documentElement){document.documentElement.dataset.platform="ios";}else{document.addEventListener("DOMContentLoaded",function(){if(document.documentElement){document.documentElement.dataset.platform="ios";}},{once:true});}})();"#;
#[cfg(target_os = "android")]
const MOBILE_OS_INIT_SCRIPT: &str = r#"(function(){window.__NEWMEET_MOBILE_OS__="android";if(document.documentElement){document.documentElement.dataset.platform="android";}else{document.addEventListener("DOMContentLoaded",function(){if(document.documentElement){document.documentElement.dataset.platform="android";}},{once:true});}})();"#;

pub fn configure_builder(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .plugin(tauri_plugin_social_collector::init())
        .register_asynchronous_uri_scheme_protocol("nmmedia", |ctx, request, responder| {
            let app_handle = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let response = media_store::handle_nmmedia_request(&app_handle, &request);
                responder.respond(response);
            });
        })
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&app_data_dir)?;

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
            });

            let nav_handle = app.handle().clone();
            let _window = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title("SeeCue")
            .initialization_script(MOBILE_OS_INIT_SCRIPT)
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
            media_store::mobile_storage_stats,
            config_store::mobile_config_get_public,
            config_store::mobile_config_update,
            config_store::mobile_config_get_ai_status,
            ai_proxy::mobile_ai_proxy_request,
            ai_proxy::mobile_ai_test_connection,
        ])
}
