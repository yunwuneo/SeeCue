pub mod macos_glass;
pub mod sidecar;

use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

#[cfg(target_os = "macos")]
fn install_macos_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, SubmenuBuilder};

    let app_menu = SubmenuBuilder::new(app, "SeeCue")
        .about(None)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "编辑")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "窗口")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;

    let menu = MenuBuilder::new(app)
        .item(&app_menu)
        .item(&edit_menu)
        .item(&window_menu)
        .build()?;

    app.set_menu(menu)?;
    Ok(())
}

fn spawn_exit_shutdown(app_handle: &AppHandle) {
    let decision = {
        let state = app_handle.state::<sidecar::SidecarState>();
        state.request_exit()
    };
    if decision == sidecar::ExitDecision::StartShutdown {
        let handle = app_handle.clone();
        std::thread::spawn(move || {
            sidecar::shutdown_sidecar_blocking(&handle);
            handle
                .state::<sidecar::SidecarState>()
                .mark_ready_to_exit();
            handle.exit(0);
        });
    }
}

pub fn configure_builder(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .manage(sidecar::SidecarState::default())
        .invoke_handler(tauri::generate_handler![
            desktop_open_data_dir,
            desktop_restart_app,
            desktop_retry_sidecar,
            desktop_get_boot_status,
            desktop_get_glass_status,
            desktop_set_appearance
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            install_macos_menu(app)?;

            let app_handle = app.handle().clone();
            let _ = sidecar::ensure_app_data_dir(&app_handle)?;

            let nav_handle = app_handle.clone();
            let new_win_handle = app_handle.clone();

            let mut win_builder = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title("SeeCue")
            .inner_size(1280.0, 820.0)
            .min_inner_size(960.0, 640.0)
            .resizable(true)
            .center()
            .on_navigation(move |url| {
                let allowed = sidecar::is_allowed_navigation(&nav_handle, url);
                if !allowed && (url.scheme() == "http" || url.scheme() == "https") {
                    let _ = nav_handle.opener().open_url(url.as_str(), None::<&str>);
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
            });

            #[cfg(target_os = "macos")]
            {
                let glass_supported = macos_glass::is_supported();
                let os_major = macos_glass::os_major_version();
                let native_glass_mode = if glass_supported { "macos" } else { "none" };
                let init_script = format!(
                    r#"(function(){{
  window.__NEWMEET_NATIVE_SHELL__ = {{ platform: "macos", nativeGlass: "{native_glass_mode}", osMajor: {os_major} }};
  var apply = function() {{
    var el = document.documentElement;
    if (!el) return;
    el.dataset.platform = "macos";
    el.dataset.nativeGlass = "{native_glass_mode}";
  }};
  if (document.documentElement) apply();
  else document.addEventListener("DOMContentLoaded", apply, {{ once: true }});
}})();"#
                );
                if glass_supported {
                    win_builder = win_builder.transparent(true);
                }
                win_builder = win_builder.initialization_script(&init_script);
            }

            #[cfg(target_os = "windows")]
            {
                let init_script = r#"(function(){
  window.__NEWMEET_NATIVE_SHELL__ = { platform: "windows", nativeGlass: "none", osMajor: 0 };
  var apply = function() {
    var el = document.documentElement;
    if (!el) return;
    el.dataset.platform = "windows";
    el.dataset.nativeGlass = "none";
  };
  if (document.documentElement) apply();
  else document.addEventListener("DOMContentLoaded", apply, { once: true });
})();"#;
                win_builder = win_builder.initialization_script(init_script);
            }

            let window = win_builder.build()?;

            #[cfg(target_os = "macos")]
            if macos_glass::is_supported() {
                macos_glass::attach_glass(&window);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = window;

            sidecar::start_sidecar_async(app_handle);
            Ok(())
        })
}

pub fn handle_run_event(app_handle: &AppHandle, event: &RunEvent) {
    match event {
        RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::CloseRequested { api, .. },
            ..
        } if label == "main" => {
            api.prevent_close();
            if let Some(window) = app_handle.get_webview_window("main") {
                let _ = window.hide();
            }
            spawn_exit_shutdown(app_handle);
        }
        RunEvent::ExitRequested { api, .. } => {
            let decision = {
                let state = app_handle.state::<sidecar::SidecarState>();
                state.request_exit()
            };
            match decision {
                sidecar::ExitDecision::StartShutdown => {
                    api.prevent_exit();
                    let handle = app_handle.clone();
                    std::thread::spawn(move || {
                        sidecar::shutdown_sidecar_blocking(&handle);
                        handle
                            .state::<sidecar::SidecarState>()
                            .mark_ready_to_exit();
                        handle.exit(0);
                    });
                }
                sidecar::ExitDecision::WaitForShutdown => {
                    api.prevent_exit();
                }
                sidecar::ExitDecision::AllowExit => {}
            }
        }
        _ => {}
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
fn desktop_get_glass_status() -> macos_glass::GlassStatus {
    macos_glass::status()
}

#[tauri::command]
fn desktop_set_appearance(window: WebviewWindow, mode: String) -> Result<(), String> {
    let parsed = macos_glass::AppearanceMode::parse(&mode)?;
    #[cfg(target_os = "macos")]
    {
        let theme = match parsed {
            macos_glass::AppearanceMode::System => None,
            macos_glass::AppearanceMode::Light => Some(tauri::Theme::Light),
            macos_glass::AppearanceMode::Dark => Some(tauri::Theme::Dark),
        };
        let _ = window.set_theme(theme);
        macos_glass::set_appearance(&window, parsed)?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, parsed);
    }
    Ok(())
}

#[tauri::command]
fn desktop_restart_app(app: AppHandle) -> Result<(), String> {
    let decision = {
        let state = app.state::<sidecar::SidecarState>();
        state.request_exit()
    };
    if decision == sidecar::ExitDecision::StartShutdown {
        let handle = app.clone();
        std::thread::spawn(move || {
            sidecar::shutdown_sidecar_blocking(&handle);
            handle
                .state::<sidecar::SidecarState>()
                .mark_ready_to_exit();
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
