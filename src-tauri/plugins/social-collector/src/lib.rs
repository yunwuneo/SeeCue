mod media_fetch;
mod models;
mod url_resolver;

use models::{
    ClearSessionRequest, CollectorStatusResponse, FetchMediaImageRequest, FetchMediaImageResponse,
    GetCookiesRequest, GetCookiesResponse, JobIdRequest, OkResponse, OpenVisibleRequest,
    PickBackupFileRequest, PickBackupFileResponse, ResolveUrlRequest, ResolveUrlResponse,
    SaveBackupFileRequest, SaveBackupFileResponse, SaveBackupFromPathRequest,
    SetPrivacyScreenRequest, StartSessionRequest,
};
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime};

#[cfg(target_os = "android")]
use tauri::plugin::PluginHandle;

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.newmeet.socialcollector";

pub struct SocialCollectorState<R: Runtime> {
    #[cfg(target_os = "android")]
    handle: PluginHandle<R>,
    #[cfg(not(target_os = "android"))]
    _marker: std::marker::PhantomData<fn() -> R>,
}

#[tauri::command]
async fn resolve_url(request: ResolveUrlRequest) -> Result<ResolveUrlResponse, String> {
    url_resolver::resolve_url_impl(request).await
}

#[tauri::command]
async fn fetch_media_image(
    request: FetchMediaImageRequest,
) -> Result<FetchMediaImageResponse, String> {
    media_fetch::fetch_media_image_impl(request).await
}

#[tauri::command]
async fn get_status<R: Runtime>(app: AppHandle<R>) -> Result<CollectorStatusResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<CollectorStatusResponse>("getStatus", serde_json::json!({}))
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "get_status task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(CollectorStatusResponse {
            available: false,
            webview_version: None,
            browser_running: false,
            window_visible: false,
        })
    }
}

#[tauri::command]
async fn start_session<R: Runtime>(
    app: AppHandle<R>,
    request: StartSessionRequest,
) -> Result<OkResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<OkResponse>("startSession", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "start_session task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Err("social-collector WebView is only available on Android".to_string())
    }
}

#[tauri::command]
async fn open_visible<R: Runtime>(
    app: AppHandle<R>,
    request: OpenVisibleRequest,
) -> Result<OkResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<OkResponse>("openVisible", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "open_visible task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Err("social-collector WebView is only available on Android".to_string())
    }
}

#[tauri::command]
async fn hide_visible<R: Runtime>(
    app: AppHandle<R>,
    request: JobIdRequest,
) -> Result<OkResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<OkResponse>("hideVisible", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "hide_visible task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Err("social-collector WebView is only available on Android".to_string())
    }
}

#[tauri::command]
async fn trigger_capture<R: Runtime>(
    app: AppHandle<R>,
    request: JobIdRequest,
) -> Result<OkResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<OkResponse>("triggerCapture", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "trigger_capture task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Err("social-collector WebView is only available on Android".to_string())
    }
}

#[tauri::command]
async fn get_cookies<R: Runtime>(
    app: AppHandle<R>,
    request: GetCookiesRequest,
) -> Result<GetCookiesResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<GetCookiesResponse>("getCookies", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "get_cookies task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Ok(GetCookiesResponse {
            cookies: String::new(),
        })
    }
}

#[tauri::command]
async fn stop_session<R: Runtime>(
    app: AppHandle<R>,
    request: JobIdRequest,
) -> Result<OkResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<OkResponse>("stopSession", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "stop_session task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Ok(OkResponse {
            ok: true,
            message: None,
        })
    }
}

#[tauri::command]
async fn clear_session<R: Runtime>(
    app: AppHandle<R>,
    request: ClearSessionRequest,
) -> Result<OkResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<OkResponse>("clearSession", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "clear_session task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Ok(OkResponse {
            ok: true,
            message: None,
        })
    }
}

#[tauri::command]
async fn save_backup_file<R: Runtime>(
    app: AppHandle<R>,
    request: SaveBackupFileRequest,
) -> Result<SaveBackupFileResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<SaveBackupFileResponse>("saveBackupFile", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "save_backup_file task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Err("save_backup_file is only available on Android".to_string())
    }
}

#[tauri::command]
async fn save_backup_from_path<R: Runtime>(
    app: AppHandle<R>,
    request: SaveBackupFromPathRequest,
) -> Result<SaveBackupFileResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<SaveBackupFileResponse>("saveBackupFromPath", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "save_backup_from_path task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Err("save_backup_from_path is only available on Android".to_string())
    }
}

#[tauri::command]
async fn pick_backup_file<R: Runtime>(
    app: AppHandle<R>,
    request: PickBackupFileRequest,
) -> Result<PickBackupFileResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<PickBackupFileResponse>("pickBackupFile", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "pick_backup_file task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Err("pick_backup_file is only available on Android".to_string())
    }
}

#[tauri::command]
async fn set_privacy_screen<R: Runtime>(
    app: AppHandle<R>,
    request: SetPrivacyScreenRequest,
) -> Result<OkResponse, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<SocialCollectorState<R>>().handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            handle
                .run_mobile_plugin::<OkResponse>("setPrivacyScreen", request)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|_| "set_privacy_screen task failed".to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, request);
        Ok(OkResponse {
            ok: true,
            message: None,
        })
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("social-collector")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "SocialCollectorPlugin")?;
            #[cfg(not(target_os = "android"))]
            let _ = api;

            app.manage(SocialCollectorState::<R> {
                #[cfg(target_os = "android")]
                handle,
                #[cfg(not(target_os = "android"))]
                _marker: std::marker::PhantomData,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            resolve_url,
            fetch_media_image,
            get_status,
            start_session,
            open_visible,
            hide_visible,
            trigger_capture,
            get_cookies,
            stop_session,
            clear_session,
            save_backup_file,
            save_backup_from_path,
            pick_backup_file,
            set_privacy_screen,
        ])
        .build()
}
