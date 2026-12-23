pub mod sidecar;

use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

pub fn configure_builder(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .manage(sidecar::SidecarState::default())
        .invoke_handler(tauri::generate_handler![
            desktop_open_data_dir,
            desktop_restart_app,
            desktop_retry_sidecar,
            desktop_get_boot_status
        ])
        .setup(|app| {
            let app_handle = app.handle().clone();
            let _ = sidecar::ensure_app_data_dir(&app_handle)?;

            let nav_handle = app_handle.clone();
            let new_win_handle = app_handle.clone();

            let _window = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title("NewMeet")
            .inner_size(1280.0, 820.0)
            .min_inner_size(960.0, 640.0)
            .resizable(true)
            .center()
            .on_navigation(move |url| {
                let allowed = sidecar::is_allowed_navigation(&nav_handle, url);
                if !allowed {
                    if url.scheme() == "http" || url.scheme() == "https" {
                        let _ = nav_handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                }
                allowed
            })
            .on_new_window(move |url, _features| {
                if url.scheme() == "http" || url.scheme() == "https" {
                    let _ = new_win_handle
                        .opener()
                        .open_url(url.as_str(), None::<&str>);
                }
                tauri::webview::NewWindowResponse::Deny
            })
            .build()?;

            sidecar::start_sidecar_async(app_handle);
            Ok(())
        })
}

pub fn handle_run_event(app_handle: &AppHandle, event: &RunEvent) {
    if let RunEvent::ExitRequested { api, .. } = event {
        let should_intercept = {
            let state = app_handle.state::<sidecar::SidecarState>();
            state.begin_exit_shutdown()
        };
        if should_intercept {
            api.prevent_exit();
            let handle = app_handle.clone();
            std::thread::spawn(move || {
                sidecar::shutdown_sidecar_blocking(&handle);
                handle.exit(0);
            });
        }
    }
}

#[tauri::command]
fn desktop_open_data_dir(app: AppHandle) -> Result<(), String> {
    let dir = sidecar::ensure_app_data_dir(&app).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn desktop_get_boot_status(app: AppHandle) -> sidecar::DesktopBootStatus {
    let state = app.state::<sidecar::SidecarState>();
    state.boot_status()
}

#[tauri::command]
fn desktop_restart_app(app: AppHandle) -> Result<(), String> {
    let should_shutdown = {
        let state = app.state::<sidecar::SidecarState>();
        state.begin_exit_shutdown()
    };
    if should_shutdown {
        let handle = app.clone();
        std::thread::spawn(move || {
            sidecar::shutdown_sidecar_blocking(&handle);
            handle.restart();
        });
    }
    Ok(())
}

#[tauri::command]
fn desktop_retry_sidecar(app: AppHandle) -> Result<(), String> {
    let state = app.state::<sidecar::SidecarState>();
    if state.is_busy_or_exiting() {
        return Ok(());
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        {
            let s = handle.state::<sidecar::SidecarState>();
            if s.is_busy_or_exiting() {
                return;
            }
        }
        sidecar::shutdown_sidecar_blocking(&handle);
        sidecar::start_sidecar_blocking(&handle);
    });
    Ok(())
}
