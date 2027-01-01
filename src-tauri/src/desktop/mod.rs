pub mod capture;
pub mod hotkey;
pub mod pet;
pub mod sidecar;
pub mod tray;
pub mod win32_window;

use std::sync::Arc;
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

pub fn request_ordered_exit(app_handle: &AppHandle) {
    let decision = {
        let state = app_handle.state::<sidecar::SidecarState>();
        state.request_exit()
    };
    if decision == sidecar::ExitDecision::StartShutdown {
        let handle = app_handle.clone();
        std::thread::spawn(move || {
            // Ordered shutdown:
            // 1) wipe capture memory, 2) unhook mouse, 3) stop hotkey thread,
            // 4) remove tray icon, 5) destroy auxiliary windows, 6) stop sidecar
            pet::shutdown_pet_runtime(&handle);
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
        .manage(hotkey::HotkeyState::default())
        .manage(pet::DesktopPetState::default())
        .on_menu_event(|app, event| {
            tray::handle_menu_event(app, event.id().as_ref());
        })
        .invoke_handler(tauri::generate_handler![
            desktop_open_data_dir,
            desktop_restart_app,
            desktop_retry_sidecar,
            desktop_get_boot_status,
            desktop_set_appearance,
            pet::pet_get_state,
            pet::pet_set_visible,
            pet::pet_toggle_summon,
            pet::pet_summon_capture,
            pet::pet_read_clipboard_image,
            pet::pet_take_captured_image_data_url,
            pet::pet_clear_capture,
            pet::pet_hide_panel,
            pet::pet_resize_panel,
            pet::pet_set_panel_focusable,
            pet::pet_set_orb_mood,
            pet::pet_begin_orb_drag,
            pet::pet_move_orb_drag,
            pet::pet_end_orb_drag,
            pet::pet_open_consent_window,
            pet::pet_get_consent_context,
            pet::pet_finish_consent,
            pet::pet_revoke_desktop_capture,
            pet::pet_open_main_window,
            pet::pet_consume_main_handoff,
            pet::pet_broadcast_sync,
            pet::pet_show_orb_context_menu,
            pet::pet_set_privacy_locked,
            pet::pet_set_outside_dismiss
        ])
        .setup(|app| {
            let app_handle = app.handle().clone();
            let _ = sidecar::ensure_app_data_dir(&app_handle)?;

            // Windows single-instance guard (wakes existing main window on second launch)
            #[cfg(target_os = "windows")]
            {
                if let Some(guard) = win32_window::acquire_single_instance_or_wake() {
                    app.manage(guard);
                } else {
                    std::process::exit(0);
                }
            }

            pet::init_from_disk(&app_handle);
            let pet_visible = app_handle.state::<pet::DesktopPetState>().is_visible();

            let hotkey_registered = {
                let hk_state = app_handle.state::<hotkey::HotkeyState>();
                hotkey::start_hotkey_listener(&app_handle, &hk_state)
            };

            if let Err(err) = tray::setup_tray(&app_handle, hotkey_registered, pet_visible) {
                eprintln!("[seecue-tray] {err}");
            }

            let nav_handle = app_handle.clone();
            let new_win_handle = app_handle.clone();

            #[cfg_attr(not(target_os = "windows"), allow(unused_mut))]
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

            let main_window = win_builder.build()?;

            #[cfg(target_os = "windows")]
            {
                let wake_handle = app_handle.clone();
                win32_window::set_wake_main_callback(Arc::new(move || {
                    pet::open_main_window_internal(&wake_handle, None);
                }));
                if let Ok(hwnd) = main_window.hwnd() {
                    win32_window::install_main_wake_subclass(hwnd.0 as isize);
                }
            }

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
            // Non-Windows fallback still exits on close; Windows hides to tray keeping sidecar & pet alive
            #[cfg(not(target_os = "windows"))]
            request_ordered_exit(app_handle);
        }
        RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::CloseRequested { api, .. },
            ..
        } if label == pet::LABEL_ORB
            || label == pet::LABEL_PANEL
            || label == pet::LABEL_CONSENT =>
        {
            api.prevent_close();
            pet::handle_auxiliary_close_requested(app_handle, label);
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
                        pet::shutdown_pet_runtime(&handle);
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
fn desktop_set_appearance(window: WebviewWindow, mode: String) -> Result<(), String> {
    let theme = match mode.trim().to_ascii_lowercase().as_str() {
        "system" => None,
        "light" => Some(tauri::Theme::Light),
        "dark" => Some(tauri::Theme::Dark),
        other => return Err(format!("Unsupported appearance mode: {other}")),
    };
    let _ = window.set_theme(theme);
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
            pet::shutdown_pet_runtime(&handle);
            sidecar::shutdown_sidecar_blocking(&handle);
            handle
                .state::<sidecar::SidecarState>()
                .mark_ready_to_exit();
            // Release single-instance mutex BEFORE restarting so the new process doesn't self-exit
            #[cfg(target_os = "windows")]
            if let Some(guard) = handle.try_state::<win32_window::SingleInstanceGuard>() {
                guard.release();
            }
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
